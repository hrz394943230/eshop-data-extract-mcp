/**
 * evaluate.ts 的单测：fixture 模拟 session 返回的 CDP client，
 * 验证 callMtop 把 lib.mtop 响应正确走 classifyMtopResult 分类路径。
 *
 * 不起真实 CDP / Chrome / 网络。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaobaoError } from '../taobao/api/errors.js';

// 按 vitest 规范：先 vi.mock，再 await import 被测模块
const runtimeEvaluate = vi.fn();
const getCookies = vi.fn();
const verifyIdentity = vi.fn();
vi.mock('../cookie/managed-chrome.js', () => ({ withBuyerBrowserRead: (run: () => unknown) => run() }));
vi.mock('./session.js', () => ({
  ensureWorkerTab: async () => ({
    client: {
      Runtime: { evaluate: runtimeEvaluate },
      Network: { getCookies },
    },
    targetId: 'fake', verifyIdentity,
  }),
  disposeWorkerTab: async () => {},
}));

const { callMtop, openWorkerMtopSession } = await import('./evaluate.js');

function mockMtopEvalResult(raw: { ret?: string[]; data?: unknown }) {
  runtimeEvaluate.mockResolvedValue({
    result: { value: { ok: true, raw } },
  });
}

beforeEach(() => {
  runtimeEvaluate.mockReset();
  verifyIdentity.mockReset().mockResolvedValue(undefined);
  getCookies.mockReset().mockResolvedValue({ cookies: [] });
});

it('问答使用当前工作会话且只在回答接口范围有唯一买家时提供身份', async () => {
  const session = await openWorkerMtopSession();
  getCookies.mockResolvedValueOnce({ cookies: [{ name: 'unb', value: '100' }] })
    .mockResolvedValueOnce({ cookies: [{ name: 'unb', value: '100' }, { name: 'unb', value: '200' }] });
  await expect(session.getUserId()).resolves.toBe('100');
  expect(getCookies).toHaveBeenCalledWith({
    urls: ['https://h5api.m.taobao.com/h5/mtop.taobao.social.ugc.post.detail/2.0/'],
  });
  await expect(session.getUserId()).resolves.toBe('');
});

describe('callMtop', () => {
  it('在详情工作页投影后从浏览器侧限制结果大小', async () => {
    runtimeEvaluate.mockResolvedValue({ result: { value: { tooLarge: true } } });
    await expect(callMtop('mtop.taobao.detail.getdetail', '6.0', {}))
      .rejects.toMatchObject({ code: 'PAGE_RESULT_TOO_LARGE' });
    const { expression } = runtimeEvaluate.mock.calls[0][0];
    expect(expression).toContain('project');
    expect(expression).toContain('> 2000000 ? { tooLarge: true }');
  });

  it('SUCCESS → 返回响应对象', async () => {
    mockMtopEvalResult({
      ret: ['SUCCESS::调用成功'],
      data: { hello: 'world' },
    });

    const r = await callMtop('mtop.any', '1.0', { foo: 'bar' });
    expect(r.data).toEqual({ hello: 'world' });
    expect(runtimeEvaluate).toHaveBeenCalledOnce();

    const call = runtimeEvaluate.mock.calls[0][0];
    expect(call.awaitPromise).toBe(true);
    expect(call.returnByValue).toBe(true);
    expect(call.expression).toContain('"mtop.any"');
    expect(call.expression).toContain('"1.0"');
    expect(call.expression).toContain('"foo":"bar"');
    expect(call.expression).toContain('Promise.race');
    expect(call.expression).toContain('setTimeout');
    // 关键：不能注入 type: 'json'（那是 HTTP 方法字段，会触发 UNEXCEPT_REQUEST）
    expect(call.expression).not.toMatch(/type:\s*['"]json['"]/);
  });

  it('ret 为 FAIL_BIZ_ITEM_NOT_FOUND → 抛 ITEM_NOT_FOUND', async () => {
    mockMtopEvalResult({ ret: ['FAIL_BIZ_ITEM_NOT_FOUND::商品不存在'] });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(TaobaoError);
      expect((e as TaobaoError).code).toBe('ITEM_NOT_FOUND');
    }
  });

  it('ret 为 TOKEN_EXOIRED → 抛 AUTH_EXPIRED', async () => {
    mockMtopEvalResult({ ret: ['FAIL_SYS_TOKEN_EXOIRED::令牌过期'] });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('AUTH_EXPIRED');
    }
  });

  it('凭据轮换时剔除回包及错误文案中的实际 Cookie', async () => {
    const initial = 'taobao-original-session';
    const rotated = 'taobao-rotated-session';
    const existing = { cookies: [{ name: '_m_h5_tk', value: initial }] };
    const current = { cookies: [{ name: '_m_h5_tk', value: rotated }] };
    getCookies.mockResolvedValueOnce(existing).mockResolvedValueOnce(current);
    mockMtopEvalResult({ ret: ['SUCCESS'], data: { title: `样本 ${initial} ${rotated}`, _m_h5_tk: rotated } });
    await expect(callMtop('mtop.any', '1.0', {})).resolves.toMatchObject({ data: { title: '样本 [redacted] [redacted]' } });
    getCookies.mockResolvedValueOnce(existing).mockResolvedValueOnce(current);
    mockMtopEvalResult({ ret: [`FAIL_SYS_SESSION_EXPIRED::标记 ${rotated}`] });
    await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({
      code: 'AUTH_EXPIRED', retCode: 'FAIL_SYS_SESSION_EXPIRED::标记 [redacted]',
    });
    getCookies.mockResolvedValueOnce(existing).mockResolvedValueOnce(current);
    runtimeEvaluate.mockRejectedValueOnce(new Error(`CDP failed ${rotated}`));
    await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({
      code: 'API_ERROR', message: 'Runtime.evaluate 调用失败: CDP failed [redacted]',
    });
  });

  it('ret 为 FAIL_SYS_TRAFFIC → 抛 RATE_LIMITED', async () => {
    mockMtopEvalResult({ ret: ['FAIL_SYS_TRAFFIC::限流'] });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('RATE_LIMITED');
    }
  });

  it('页面异常（exceptionDetails）→ 抛 API_ERROR', async () => {
    runtimeEvaluate.mockResolvedValue({
      exceptionDetails: { exception: { description: 'ReferenceError: lib is not defined' } },
    });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('API_ERROR');
      expect((e as TaobaoError).message).toContain('lib is not defined');
    }
  });

  it('截取页面异常前清除跨过长度上限的续发 Cookie', async () => {
    const rotated = 'taobao-rotated-session-'.repeat(8);
    const prefix = 'x'.repeat(290);
    getCookies.mockResolvedValueOnce({ cookies: [] })
      .mockResolvedValueOnce({ cookies: [{ name: '_m_h5_tk', value: rotated }] });
    runtimeEvaluate.mockResolvedValue({
      exceptionDetails: { exception: { description: `${prefix}${rotated} ${'x'.repeat(80)}` } },
    });

    await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({
      code: 'API_ERROR', message: `页面异常: ${prefix}[redacted] ${'x'.repeat(80)}`.slice(0, 320),
    });
  });

  it('Runtime.evaluate 本身 reject → 抛 API_ERROR', async () => {
    runtimeEvaluate.mockRejectedValue(new Error('CDP connection lost'));

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('API_ERROR');
      expect((e as TaobaoError).message).toContain('CDP connection lost');
    }
  });

  it('result.value 为 undefined → 抛 API_ERROR', async () => {
    runtimeEvaluate.mockResolvedValue({ result: {} });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('API_ERROR');
    }
  });

  it('页面内 mtop 超时 → 抛 NETWORK，避免 Inspector 一直等待', async () => {
    runtimeEvaluate.mockResolvedValue({
      result: { value: { ok: false, timeout: true } },
    });

    try {
      await callMtop('mtop.any', '1.0', {});
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).code).toBe('NETWORK');
      expect((e as TaobaoError).message).toContain('lib.mtop 请求超时');
    }
  });
});

 it('接口响应期间买家身份改变时拒绝返回业务数据', async () => {
   const { CdpPageError } = await import('../cdp/page-errors.js');
   mockMtopEvalResult({ ret: ['SUCCESS'], data: { title: '新买家数据' } });
   verifyIdentity.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new CdpPageError('IDENTITY_MISMATCH'));
   await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
   expect(verifyIdentity).toHaveBeenCalledTimes(2);
 });

it('可降级的接口错误不能掩盖读取期间的买家身份变化', async () => {
  const { CdpPageError } = await import('../cdp/page-errors.js');
  mockMtopEvalResult({ ret: ['FAIL_SYS_TRAFFIC'] });
  verifyIdentity.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new CdpPageError('IDENTITY_MISMATCH'));
  await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
});
it('人工验证返回后不追加身份请求', async () => {
  mockMtopEvalResult({ ret: ['USER_VALIDATE'] });
  await expect(callMtop('mtop.any', '1.0', {})).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
  expect(verifyIdentity).toHaveBeenCalledOnce();
});

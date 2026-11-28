import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadLatestTaobaoBuyerCookie = vi.fn();
const saveCookieIfUnchanged = vi.fn();

vi.mock('../../cookie/manager.js', () => ({
  loadLatestTaobaoBuyerCookie,
  saveCookieIfUnchanged,
}));

const { mtopRequest, resetTokenCache } = await import('./mtop.js');
const { getItemQa } = await import('./qa.js');

function buyerSnapshot(userId: string) {
  return {
    platformId: 'taobao',
    accountId: `buyer-${userId}`,
    authSource: 'tb_login',
    cookieString: `unb=${userId}; _m_h5_tk=token${userId}_1999999999999`,
    csrfId: '',
    tokens: { _m_h5_tk: `token${userId}_1999999999999` },
    cookies: [],
    updatedAt: new Date().toISOString(),
  };
}

function mtopResponse(data: unknown, ret = 'SUCCESS::调用成功', token?: string) {
  return new Response(JSON.stringify({ ret: [ret], data }), {
    headers: token ? { 'Set-Cookie': `_m_h5_tk=${token}; Path=/` } : undefined,
  });
}

beforeEach(() => {
  resetTokenCache();
  loadLatestTaobaoBuyerCookie.mockReset();
  saveCookieIfUnchanged.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ret: ['SUCCESS::调用成功'], data: { ok: true } })),
    ),
  );
});

describe('mtopRequest auth', () => {
  it('只使用 tb_login 保存的淘宝买家 cookie 发起请求', async () => {
    loadLatestTaobaoBuyerCookie.mockResolvedValue({
      platformId: 'taobao',
      accountId: 'buyer',
      authSource: 'tb_login',
      cookieString: 'unb=buyer; _m_h5_tk=abcdef1234567890_1999999999999',
      csrfId: '',
      tokens: { _m_h5_tk: 'abcdef1234567890_1999999999999' },
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    await mtopRequest('mtop.test.api', '1.0', { itemId: '1037963340271' });

    expect(loadLatestTaobaoBuyerCookie).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/mtop.test.api/1.0/'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: 'unb=buyer; _m_h5_tk=abcdef1234567890_1999999999999',
        }),
      }),
    );
  });

  it('没有明确的买家 cookie 时不发起 mtop 请求', async () => {
    loadLatestTaobaoBuyerCookie.mockResolvedValue(null);

    await expect(mtopRequest('mtop.test.api', '1.0', {})).rejects.toThrow(
      /TAOBAO_NO_BUYER_COOKIE/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('在问答翻页时切换账号，当前问答沿用起始账号，后续调用使用新账号', async () => {
    const first = buyerSnapshot('100');
    const second = buyerSnapshot('200');
    loadLatestTaobaoBuyerCookie.mockResolvedValue(first);
    const transport = vi.mocked(fetch);
    transport.mockImplementationOnce(async () => {
      loadLatestTaobaoBuyerCookie.mockResolvedValue(second);
      return mtopResponse({ questionList: [{
        questionId: 'question-1', questionTitle: '有多大？', answerCount: 2,
        topAnswerList: [{ answerId: '1', answerTitle: '正常' }],
      }] });
    });
    transport.mockResolvedValueOnce(mtopResponse({ list: { isEnd: 'y', list: [{ id: '2', title: '偏小' }] } }));
    transport.mockResolvedValueOnce(mtopResponse({}));

    const result = await getItemQa({ item_id: '123', include_all_answers: true });
    await mtopRequest('mtop.test.api', '1.0', {});

    expect(result.questions[0].answer_coverage).toBe('complete');
    expect(transport.mock.calls.map(([, opts]) => (opts?.headers as Record<string, string>).Cookie))
      .toEqual([first.cookieString, first.cookieString, second.cookieString]);
    const answerData = new URL(String(transport.mock.calls[1][0])).searchParams.get('data');
    expect(JSON.parse(answerData ?? '{}').userId).toBe(100);
  });

  it('旧账号迟到的刷新响应不会覆盖新账号的快照', async () => {
    const first = buyerSnapshot('100');
    const second = buyerSnapshot('200');
    loadLatestTaobaoBuyerCookie.mockResolvedValue(first);
    const transport = vi.mocked(fetch);
    transport.mockImplementationOnce(async () => {
      loadLatestTaobaoBuyerCookie.mockResolvedValue(second);
      return mtopResponse({}, 'FAIL_SYS_TOKEN_EXOIRED', 'updated100_1999999999999');
    });
    transport.mockResolvedValueOnce(mtopResponse({})).mockResolvedValueOnce(mtopResponse({}));

    await mtopRequest('mtop.test.api', '1.0', {});
    await mtopRequest('mtop.test.api', '1.0', {});

    expect(transport.mock.calls.map(([, opts]) => (opts?.headers as Record<string, string>).Cookie))
      .toEqual([first.cookieString, 'unb=100; _m_h5_tk=updated100_1999999999999', second.cookieString]);
    expect(saveCookieIfUnchanged).not.toHaveBeenCalled();
  });
});

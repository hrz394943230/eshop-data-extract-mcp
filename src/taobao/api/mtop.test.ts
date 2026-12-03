import { describe, it, expect } from 'vitest';
import { classifyMtopResult } from './mtop.js';
import { TaobaoError } from './errors.js';

// ── classifyMtopResult 分类 ─────────────────────────────

describe('classifyMtopResult', () => {
  const api = 'mtop.test.api';

  it('SUCCESS 不抛', () => {
    expect(() =>
      classifyMtopResult({ ret: ['SUCCESS::接口调用成功'] }, api),
    ).not.toThrow();
  });

  it('空 ret 归类为 API_ERROR', () => {
    try {
      classifyMtopResult({ ret: [] }, api);
      expect.fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(TaobaoError);
      expect((e as TaobaoError).code).toBe('API_ERROR');
    }
  });

  it('ITEM_NOT_FOUND 系列', () => {
    const cases = [
      'FAIL_BIZ_ITEM_NOT_FOUND::商品不存在',
      'FAIL_BIZ_ITEM_DELETED::已下架',
      'ITEM_IS_OFFLINE::下架',
    ];
    for (const ret of cases) {
      try {
        classifyMtopResult({ ret: [ret] }, api);
        expect.fail(`should throw for ${ret}`);
      } catch (e) {
        expect(e).toBeInstanceOf(TaobaoError);
        expect((e as TaobaoError).code).toBe('ITEM_NOT_FOUND');
        expect((e as TaobaoError).retCode).toBe(ret);
      }
    }
  });

  it('AUTH_EXPIRED 系列（含 TOKEN_EXOIRED 拼写）', () => {
    const cases = [
      'FAIL_SYS_TOKEN_EXOIRED::令牌过期',
      'FAIL_SYS_TOKEN_EXPIRED::令牌过期',
    ];
    for (const ret of cases) {
      try {
        classifyMtopResult({ ret: [ret] }, api);
        expect.fail(`should throw for ${ret}`);
      } catch (e) {
        expect(e).toBeInstanceOf(TaobaoError);
        expect((e as TaobaoError).code).toBe('AUTH_EXPIRED');
      }
    }
  });

  it('任一返回码要求人工验证时停止并省略平台返回的原文', () => {
    const read = () => classifyMtopResult({ ret:['SUCCESS','FAIL_SYS_USER_VALIDATE::fixture-secret'] }, api);
    expect(read).toThrow(expect.objectContaining({code:'PLATFORM_VERIFICATION'}));
    expect(read).not.toThrow(/fixture-secret/);
  });

  it('RATE_LIMITED 系列', () => {
    const cases = [
      'FAIL_SYS_TRAFFIC_LIMIT::限流',
      'FAIL_SYS_FLOWLIMIT::限流',
      'FAIL_SYS_HSF_THROTTLE::节流',
    ];
    for (const ret of cases) {
      try {
        classifyMtopResult({ ret: [ret] }, api);
        expect.fail(`should throw for ${ret}`);
      } catch (e) {
        expect(e).toBeInstanceOf(TaobaoError);
        expect((e as TaobaoError).code).toBe('RATE_LIMITED');
      }
    }
  });

  it('未匹配的 FAIL 归类为 API_ERROR 并保留 ret', () => {
    try {
      classifyMtopResult({ ret: ['FAIL_BIZ_UNKNOWN::未知错误'] }, api);
      expect.fail('should throw');
    } catch (e) {
      // FAIL_BIZ_UNKNOWN 命中 FAIL_BIZ_ITEM 正则吗？
      // 不命中，因为正则是 FAIL_BIZ_ITEM（没有 _ITEM 之外的通配）
      // 所以归类 API_ERROR，retCode 保留原始值
      expect(e).toBeInstanceOf(TaobaoError);
      const te = e as TaobaoError;
      // FAIL_BIZ_UNKNOWN 不包含 ITEM/TOKEN/TRAFFIC → 归类 API_ERROR
      expect(te.code).toBe('API_ERROR');
      expect(te.retCode).toBe('FAIL_BIZ_UNKNOWN::未知错误');
    }
  });

  it('retCode 始终保留在错误对象上便于排查', () => {
    try {
      classifyMtopResult({ ret: ['FAIL_BIZ_ITEM_NOT_FOUND::x'] }, api);
      expect.fail('should throw');
    } catch (e) {
      expect((e as TaobaoError).retCode).toBe('FAIL_BIZ_ITEM_NOT_FOUND::x');
      expect((e as TaobaoError).name).toBe('TaobaoError');
    }
  });
});

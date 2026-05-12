import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadLatestTaobaoBuyerCookie = vi.fn();
const saveCookie = vi.fn();

vi.mock('../../cookie/manager.js', () => ({
  loadLatestTaobaoBuyerCookie,
  saveCookie,
}));

const { mtopRequest, resetTokenCache } = await import('./mtop.js');

beforeEach(() => {
  resetTokenCache();
  loadLatestTaobaoBuyerCookie.mockReset();
  saveCookie.mockReset();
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
});

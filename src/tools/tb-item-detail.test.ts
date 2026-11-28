import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CdpPageError } from '../cdp/page-errors.js';
import { tbItemDetailTool } from './tb-item-detail.js';

const { legacyDetail, readAuthorizedPage } = vi.hoisted(() => ({
  legacyDetail: vi.fn(),
  readAuthorizedPage: vi.fn<(
    definition: unknown, selection: { onSourceAuthorized?: () => void },
  ) => Promise<unknown>>(),
}));

vi.mock('../taobao/backend.js', () => ({ TAOBAO_BACKEND: 'cdp' }));
vi.mock('../taobao-cdp/index.js', () => ({ getItemDetail: legacyDetail }));
vi.mock('../cookie/manager.js', () => ({
  loadLatestTaobaoBuyerCookie: async () => ({ accountId: 'buyer' }),
}));
vi.mock('../cdp/page-session.js', () => ({
  listSupportedPages: async () => [{ targetId: 'product', url: 'https://item.taobao.com/item.htm?id=123' }],
  readAuthorizedPage,
}));

beforeEach(() => {
  readAuthorizedPage.mockReset();
  legacyDetail.mockReset().mockResolvedValue({ item_id: '123' });
});

describe('淘宝商品 ID 读取', () => {
  it.each(['AUTH_EXPIRED', 'PLATFORM_VERIFICATION'] as const)(
    '候选标签预检返回 %s 时沿用已有买家会话',
    async code => {
      readAuthorizedPage.mockRejectedValue(new CdpPageError(code));
      await expect(tbItemDetailTool({ item_id: '123' })).resolves.toEqual({ item_id: '123' });
      expect(legacyDetail).toHaveBeenCalledOnce();
    },
  );

  it('已确认来源账号后保留工作页的平台验证状态', async () => {
    readAuthorizedPage.mockImplementation(async (_definition, selection) => {
      selection.onSourceAuthorized?.();
      throw new CdpPageError('PLATFORM_VERIFICATION');
    });
    await expect(tbItemDetailTool({ item_id: '123' })).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(legacyDetail).not.toHaveBeenCalled();
  });
});

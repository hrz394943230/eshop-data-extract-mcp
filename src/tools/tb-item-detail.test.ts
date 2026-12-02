import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CdpPageError } from '../cdp/page-errors.js';
import { tbItemDetailTool } from './tb-item-detail.js';

const { legacyDetail, readAuthorizedPage } = vi.hoisted(() => ({
  legacyDetail: vi.fn(),
  readAuthorizedPage: vi.fn<(
    definition: unknown, selection: { onSourceAuthorized?: () => void },
  ) => Promise<unknown>>(),
}));

vi.mock('../taobao-cdp/api/detail.js', () => ({ getItemDetail: legacyDetail }));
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
  it('候选标签登录过期时沿用已有买家会话', async () => {
    readAuthorizedPage.mockRejectedValue(new CdpPageError('AUTH_EXPIRED'));
    await expect(tbItemDetailTool({ item_id:'123' })).resolves.toEqual({ item_id:'123' });
    expect(legacyDetail).toHaveBeenCalledOnce();
  });

  it('候选标签预检要求验证时停止访问', async () => {
    readAuthorizedPage.mockRejectedValue(new CdpPageError('PLATFORM_VERIFICATION'));
    await expect(tbItemDetailTool({ item_id:'123' })).rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(legacyDetail).not.toHaveBeenCalled();
  });

  it('已确认来源账号后保留工作页的平台验证状态', async () => {
    readAuthorizedPage.mockImplementation(async (_definition, selection) => {
      selection.onSourceAuthorized?.();
      throw new CdpPageError('PLATFORM_VERIFICATION');
    });
    await expect(tbItemDetailTool({ item_id: '123' })).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(legacyDetail).not.toHaveBeenCalled();
  });
});

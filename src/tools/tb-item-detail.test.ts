import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { tbItemDetailSchema, tbItemDetailTool } from './tb-item-detail.js';

const { detail } = vi.hoisted(() => ({ detail: vi.fn() }));
vi.mock('../taobao-cdp/api/detail.js', () => ({ getItemDetail: detail }));
vi.mock('../cdp/page-session.js', () => ({
  listSupportedPages: () => { throw new Error('Business tools must not select user pages'); },
  readAuthorizedPage: () => { throw new Error('Business tools must not select user pages'); },
}));

beforeEach(() => { detail.mockReset().mockResolvedValue({ item_id: '123' }); });

describe('淘宝商品详情接口契约', () => {
  it('商品 ID 必填且不接受浏览器标签参数', () => {
    const schema = z.strictObject(tbItemDetailSchema);
    for (const input of [{}, { item_id: '' }, { item_id: 'abc' }, { item_id: '123', tab_id: 'old-tab' }]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it('按业务 ID 查询，完全不枚举或读取用户标签', async () => {
    await expect(tbItemDetailTool({ item_id: ' 123 ' })).resolves.toEqual({ item_id: '123' });
    expect(detail).toHaveBeenCalledExactlyOnceWith('123');
  });

  it('平台验证直接终止调用，不尝试其他页面', async () => {
    detail.mockRejectedValue(new CdpPageError('PLATFORM_VERIFICATION'));
    await expect(tbItemDetailTool({ item_id: '123' })).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(detail).toHaveBeenCalledOnce();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaobaoError } from './errors.js';

// Mock mtop.js 所在的完整模块路径
const mtopRequestMock = vi.fn();
vi.mock('./mtop.js', () => ({
  mtopRequest: (...args: unknown[]) => mtopRequestMock(...args),
}));

// 导入被测函数（在 mock 之后）
const { verifyItemId, parseItemDetail, assertUsableItemDetail } = await import('./detail.js');

beforeEach(() => {
  mtopRequestMock.mockReset();
});

describe('verifyItemId', () => {
  it('商品存在 → mtopRequest 成功 → 函数正常返回', async () => {
    mtopRequestMock.mockResolvedValue({
      ret: ['SUCCESS::接口调用成功'],
      data: { item: { itemId: '123' } },
    });

    await expect(verifyItemId('123')).resolves.toBeUndefined();
    expect(mtopRequestMock).toHaveBeenCalledOnce();
    expect(mtopRequestMock).toHaveBeenCalledWith(
      'mtop.taobao.detail.getdetail',
      '6.0',
      expect.objectContaining({ itemNumId: '123' }),
    );
  });

  it('商品不存在 → mtopRequest 抛 ITEM_NOT_FOUND → 冒泡', async () => {
    mtopRequestMock.mockRejectedValue(
      new TaobaoError('ITEM_NOT_FOUND', '商品不存在或已下架', 'FAIL_BIZ_ITEM_NOT_FOUND'),
    );

    await expect(verifyItemId('bad-id')).rejects.toMatchObject({
      name: 'TaobaoError',
      code: 'ITEM_NOT_FOUND',
    });
  });

  it('cookie 失效 → 抛 AUTH_EXPIRED 冒泡', async () => {
    mtopRequestMock.mockRejectedValue(
      new TaobaoError('AUTH_EXPIRED', '登录态失效', 'FAIL_SYS_TOKEN_EXOIRED'),
    );

    await expect(verifyItemId('123')).rejects.toMatchObject({
      code: 'AUTH_EXPIRED',
    });
  });
});

describe('parseItemDetail', () => {
  it('getdetail 老字段为空时，从 pcdetail 补标题、价格、图片和类目', () => {
    const detail = parseItemDetail(
      { data: {} },
      null,
      {
        data: {
          item: {
            itemId: '1037963340271',
            title: '灰色直筒男士工装裤',
            categoryId: '50011123',
            images: ['//img.alicdn.com/a.jpg'],
          },
          skuCore: {
            sku2info: {
              0: {
                price: { priceText: '39.9' },
              },
            },
          },
        },
      },
      '1037963340271',
    );

    expect(detail.item_id).toBe('1037963340271');
    expect(detail.title).toBe('灰色直筒男士工装裤');
    expect(detail.price).toBe('39.9');
    expect(detail.images).toEqual(['https://img.alicdn.com/a.jpg']);
    expect(detail.category_id).toBe('50011123');
  });
});

describe('assertUsableItemDetail', () => {
  it('详情接口均为空时抛出明确错误，而不是返回空详情', () => {
    const detail = parseItemDetail({ data: {} }, null, null, '1037963340271');

    expect(() => assertUsableItemDetail(detail)).toThrow(/淘宝详情接口返回空数据/);
  });
});

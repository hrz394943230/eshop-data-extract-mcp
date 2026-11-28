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
    expect(detail.source_status).toEqual({ images: 'available', description: 'unavailable', sku: 'unavailable', videos: 'unavailable' });
    expect(detail.shop).toBeNull();
    expect(detail.sales_text).toBeNull();
  });

  it('嵌套价格为空时保留同层价格，只有卖家 ID 不代表提供描述', () => {
    const detail = parseItemDetail({
      data: { apiStack: [{ value: JSON.stringify({ price: { price: { priceText: '' }, priceText: '19.90' } }) }] },
    }, { data: { sellerId: '99' } }, null, '123');
    expect(detail).toMatchObject({
      price: '19.90', seller_id: '99', desc_images: [], source_status: { description: 'unavailable' },
    });
  });

  it('区分明确没有视频和提供了无法使用的视频地址', () => {
    const parse = (videos: unknown[]) => parseItemDetail({ data: { item: { videos } } }, null, null, '123');
    expect(parse([])).toMatchObject({ videos: [], source_status: { videos: 'available' } });
    expect(parse([{ videoUrl: 'https://other.example/video.mp4' }]))
      .toMatchObject({ videos: [], source_status: { videos: 'partial' } });
  });

  it('保留可用图片并标记平台传回但不可使用的图片', () => {
    const detail = parseItemDetail({ data: { item: { images: ['//img.alicdn.com/a.jpg', 'https://other.example/a.jpg'] } } },
      { data: { descImages: [null, '//img.alicdn.com/b.jpg'] } }, null, '123');
    expect(detail).toMatchObject({ images: ['https://img.alicdn.com/a.jpg'], desc_images: ['https://img.alicdn.com/b.jpg'],
      source_status: { images: 'partial', description: 'partial' } });
  });

  it('有价格的 SKU 缺规格值或规格图时仍标记部分结果', () => {
    const data = {
      skuBase: { skus: [{ skuId: '101', propPath: '1:2;1:3' }], props: [
        { pid: '1', name: '颜色', values: [{ vid: '2', name: '蓝', image: 'https://other.example/a.jpg' }] },
      ] }, skuCore: { sku2info: { '101': { price: { priceText: '19.90' } } } },
    };
    const detail = parseItemDetail(null, null, { data }, '123');
    expect(detail).toMatchObject({ skus: [{ price: '19.90', options: [{ value: '蓝', image: null }] }],
      source_status: { sku: 'partial' } });
  });

  it('补齐后仍能标记缺少 ID 或规格路径的 SKU', () => {
    const desktop = { skuBase: { props: [{ pid: '1', name: '颜色' }], skus: [{}] } };
    const data = { skuBase: { skus: [{ skuId: '101' }] }, skuCore: { sku2info: { '101': { price: { priceText: '19.90' } } } } };
    expect(parseItemDetail(null, null, { data }, '123', desktop)).toMatchObject({
      skus: [{ sku_id: '101', price: '19.90' }], source_status: { sku: 'partial' },
    });
  });
});

describe('assertUsableItemDetail', () => {
  it('详情接口均为空时抛出明确错误，而不是返回空详情', () => {
    const detail = parseItemDetail({ data: {} }, null, null, '1037963340271');

    expect(() => assertUsableItemDetail(detail)).toThrow(/淘宝详情接口返回空数据/);
  });
});

import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { CdpPageError } from '../../cdp/page-errors.js';
import { TaobaoError } from '../../taobao/api/errors.js';
import { getItemDetail } from './detail.js';
import { projectItemMtopResult } from './detail-projection.js';
import type { callMtop } from '../evaluate.js';

const project = runInNewContext(`(${projectItemMtopResult})`, {
  URL, location: { href: 'https://www.taobao.com/' },
  // No window/document/page state is available to the response projection.
}) as (raw: unknown, api: string) => { data: Record<string, unknown> };

const nativePc = {
  item: { itemId: '123', title: '接口商品', categoryName: '箱包', sellCount: '已售 100+' },
  seller: { pcShopUrl: 'https://shop77.taobao.com/', shopName: '接口店铺' },
  componentsVO: {
    headImageVO: { videos: [{ videoUrl: 'https://cloud.video.taobao.com/video.mp4?token=hidden' }] },
    priceVO: { price: { priceText: '19.90' } },
  },
  skuBase: { props: [{ pid: '1', name: '颜色', values: [{ vid: '2', name: '蓝色', image: '//img.alicdn.com/blue.jpg' }] }],
    skus: [{ skuId: '101', propPath: '1:2' }] },
  skuCore: { sku2info: { '101': { price: { priceText: '19.90' }, quantity: 7 } } },
};

function response(data: unknown) { return { ret: ['SUCCESS'], data }; }

function fixtureRequest(pcData: unknown = nativePc) {
  return vi.fn(async (api: string) => {
    const data = api === 'mtop.taobao.pcdetail.data.get' ? pcData : api === 'mtop.taobao.detail.getdesc'
      ? { itemId: '123', sellerId: '99', pcDescContent: '<img src="https://img.alicdn.com/desc.jpg">',
        itemProperties: [{ name: '材质', value: '帆布' }] }
      : { item: { itemId: '123', title: '基础标题' } };
    return project(response(data), api);
  });
}

describe('商品详情仅组合原生接口', () => {
  it('没有页面状态时仍保留店铺、媒体、规格、库存和描述能力', async () => {
    const request = fixtureRequest();
    const detail = await getItemDetail('123', request as unknown as typeof callMtop);
    expect(request.mock.calls.map(([api]) => api)).toEqual([
      'mtop.taobao.detail.getdesc', 'mtop.taobao.pcdetail.data.get',
    ]);
    expect(detail).toMatchObject({ item_id: '123', title: '接口商品', price: '19.90', category_name: '箱包',
      shop: { id: '77', name: '接口店铺' }, sales_text: '已售 100+',
      videos: [{ url: 'https://cloud.video.taobao.com/video.mp4', cover_url: null }],
      desc_images: ['https://img.alicdn.com/desc.jpg'], properties: [{ name: '材质', value: '帆布' }],
      skus: [{ sku_id: '101', price: '19.90', quantity: 7, options: [{ name: '颜色', value: '蓝色' }] }],
    });
  });

  it('PC 扩展成功时不再请求已失效的主详情接口', async () => {
    const request = fixtureRequest();
    await getItemDetail('123', request as unknown as typeof callMtop);
    expect(request.mock.calls.some(([api]) => api === 'mtop.taobao.detail.getdetail')).toBe(false);
  });

  it('不同商品的补充接口响应拒绝合并', async () => {
    const request = fixtureRequest({ ...nativePc, item: { ...nativePc.item, itemId: '456' } });
    await expect(getItemDetail('123', request as unknown as typeof callMtop)).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
  });

  it('PC 扩展接口要求人工验证时立即终止', async () => {
    const request = fixtureRequest();
    request.mockResolvedValueOnce(project(response({ pcDescContent: '', itemProperties: [] }), 'mtop.taobao.detail.getdesc'))
      .mockRejectedValueOnce(new CdpPageError('PLATFORM_VERIFICATION'));
    await expect(getItemDetail('123', request as unknown as typeof callMtop)).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('图文接口会话失效时拒绝返回伪成功', async () => {
    const request = fixtureRequest();
    request.mockRejectedValueOnce(new TaobaoError('AUTH_EXPIRED', '失效'));
    await expect(getItemDetail('123', request as unknown as typeof callMtop)).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('PC 扩展限流回退主详情并标记 SKU 来源缺失', async () => {
    const request = fixtureRequest();
    request.mockImplementation(async api => {
      if (api === 'mtop.taobao.pcdetail.data.get') throw new TaobaoError('RATE_LIMITED', '限流');
      if (api === 'mtop.taobao.detail.getdesc') return project(response({ pcDescContent: '', itemProperties: [] }), api);
      return project(response({ item: { itemId: '123', title: '基础标题' } }), api);
    });
    await expect(getItemDetail('123', request as unknown as typeof callMtop)).resolves.toMatchObject({
      title: '基础标题', source_status: { sku: 'rate_limited', videos: 'rate_limited' },
    });
    expect(request.mock.calls.map(([api]) => api)).toEqual([
      'mtop.taobao.detail.getdesc', 'mtop.taobao.pcdetail.data.get', 'mtop.taobao.detail.getdetail',
    ]);
  });

  it('回退主详情时授权失效立即冒泡', async () => {
    const request = fixtureRequest();
    request.mockImplementation(async api => {
      if (api === 'mtop.taobao.pcdetail.data.get') throw new TaobaoError('RATE_LIMITED', '限流');
      if (api === 'mtop.taobao.detail.getdesc') return project(response({ pcDescContent: '', itemProperties: [] }), api);
      throw new TaobaoError('AUTH_EXPIRED', '失效');
    });
    await expect(getItemDetail('123', request as unknown as typeof callMtop)).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
    expect(request).toHaveBeenCalledTimes(3);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildSearchRequestData, parseSearchResponse, SEARCH_APP_ID, SEARCH_API, SEARCH_API_VERSION,
} from './search.js';

describe('淘宝移动 H5 搜索契约', () => {
  it('把排序、页码和价格区间映射为移动搜索参数', () => {
    const request = buildSearchRequestData({
      keyword: '灯具', sort: 'sales', price_min: 100, price_max: 500, page: 2,
    });
    expect(SEARCH_API).toBe('mtop.relationrecommend.WirelessRecommend.recommend');
    expect(SEARCH_API_VERSION).toBe('2.0');
    expect(request.appId).toBe(SEARCH_APP_ID);
    expect(JSON.parse(request.params)).toMatchObject({
      q: '灯具', page: 2, n: '10', m: 'h5', sort: '_sale',
      startPrice: '100', endPrice: '500', start_price: '100', end_price: '500',
    });
  });

  it('翻页时把上一页商品 ID 放进 itemIds，不是只递增 page', () => {
    const request = buildSearchRequestData({ keyword: '灯具', page: 2 }, ['1', '2', '3']);
    expect(JSON.parse(request.params)).toMatchObject({
      page: 2, itemIds: '1,2,3', itemS: 3,
    });
    expect(JSON.parse(buildSearchRequestData({ keyword: '灯具', page: 1 }).params))
      .not.toHaveProperty('itemIds');
  });

  it('解析 itemsArray 并读取店铺、图片和分页信息', () => {
    const result = parseSearchResponse({
      totalResults: '105510',
      totalPage: '200',
      itemsArray: [{
        item_id: '603417463316',
        title: '<em>米家</em>全光谱吸顶灯',
        price: '229.00',
        priceShowWithIcon: { price: '194.00' },
        realSales: '2万+人付款',
        utLogMap: { provcity: '北京', saleText: '2万+人付款' },
        isB2c: '1',
        shopInfo: { shopInfoList: ['小米官方旗舰店', '进店'] },
        imageInfo: [{ imageUrl: 'http://g.search2.alicdn.com/img/sample.png' }],
      }],
    }, 1);

    expect(result).toEqual({
      items: [{
        item_id: '603417463316',
        title: '米家全光谱吸顶灯',
        price: '194.00',
        sales: '2万+人付款',
        shop_name: '小米官方旗舰店',
        location: '北京',
        is_tmall: true,
        pic_url: 'http://g.search2.alicdn.com/img/sample.png',
      }],
      totalResults: 105510,
      currentPage: 1,
      hasMore: true,
    });
  });

  it('末页按 totalPage 返回 hasMore=false', () => {
    expect(parseSearchResponse({
      totalPage: '2',
      itemsArray: [{ item_id: '1', title: '商品' }],
    }, 2).hasMore).toBe(false);
  });

  it('淘宝 C 店优先读取 structuredShopInfo 店名，不把“进店”当店名', () => {
    const result = parseSearchResponse({
      itemsArray: [{
        item_id: '818153629927',
        title: '寄居蟹原创吉他猫磁吸手机壳',
        price: '102.00',
        priceShow: { price: '60.60' },
        isB2c: '0',
        utLogMap: { provcity: '广东 佛山', saleText: '全网7000+人付款' },
        shopInfo: { shopInfoList: ['进店'] },
        structuredShopInfo: { infoList: [{ sourceType: 'shop_name', text: '三口一画 创意体验店' }] },
      }],
    }, 1).items[0];

    expect(result).toMatchObject({
      price: '60.60',
      sales: '全网7000+人付款',
      shop_name: '三口一画 创意体验店',
      location: '广东 佛山',
      is_tmall: false,
    });
  });
});

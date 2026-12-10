/**
 * 淘宝搜索 API
 *
 * 使用淘宝官方移动搜索页（`main.m.taobao.com` / `s.m.taobao.com/h5`）
 * 自身使用的推荐接口。PC 搜索页主接口在部分登录态下会返回 RGV587 并要求
 * 滑块验证；移动端同源调用走移动请求参数，实测无需读取搜索页 DOM。
 *
 * 分页不是简单的 `page=2`：平台在翻页时会把上一页商品 ID 放在
 * `itemIds`，数量放在 `itemS`，接口据此返回下一页。只传 page 会重复第一页。
 */

import type { SearchResult, SearchItem } from './types.js';

export const SEARCH_API = 'mtop.relationrecommend.WirelessRecommend.recommend';
export const SEARCH_API_VERSION = '2.0';

export const SEARCH_APP_ID = '29859';

/** 移动 H5 搜索接口默认每页返回 10 条商品。 */
const DEFAULT_PAGE_ITEMS = 10;

// 排序方式映射
const SORT_MAP: Record<string, string> = {
  default: '_coefp',       // 综合排序
  sales: '_sale',          // 销量排序
  price_asc: '_price',     // 价格升序
  price_desc: '_rPrice',   // 价格降序
};

export interface SearchParams {
  keyword: string;
  sort?: string;
  price_min?: number;
  price_max?: number;
  page?: number;
}

/**
 * 构建移动搜索接口参数。
 *
 * previousItemIds 是上一页返回的商品 ID；传空表示第一页。平台只在带
 * itemIds/itemS 时返回后续页，单独递增 page 会重复第一页。
 */
export function buildSearchRequestData(
  params: SearchParams,
  previousItemIds: string[] = [],
): { appId: string; params: string } {
  const { keyword, sort = 'default', price_min, price_max, page = 1 } = params;
  const sortValue = SORT_MAP[sort] ?? SORT_MAP.default;
  const innerParams: Record<string, unknown> = {
    isBeta: 'false',
    grayHair: 'false',
    appId: SEARCH_APP_ID,
    from: '',
    brand: 'HUAWEI',
    info: 'wifi',
    index: '4',
    ttid: '600000@taobao_android_10.7.0',
    needTabs: 'true',
    rainbow: '',
    areaCode: 'CN',
    vm: 'nw',
    schemaType: 'auction',
    elderHome: 'false',
    device: 'HMA-AL00',
    isEnterSrpSearch: 'true',
    newSearch: 'false',
    network: 'wifi',
    subtype: '',
    hasPreposeFilter: 'false',
    client_os: 'Android',
    gpsEnabled: 'false',
    searchDoorFrom: 'srp',
    debug_rerankNewOpenCard: 'false',
    homePageVersion: 'v7',
    searchElderHomeOpen: 'false',
    style: 'wf',
    q: keyword,
    n: String(DEFAULT_PAGE_ITEMS),
    page,
    sort: sortValue,
    search_action: 'initiative',
    sugg: '_4_1',
    m: 'h5',
    sversion: '21.7',
    prepositionVersion: 'v2',
    tab: 'all',
    channelSrp: '',
    tagSearchKeyword: null,
    filterTag: '',
    prop: '',
    item_id: '',
    ...(price_min !== undefined ? { startPrice: String(price_min), start_price: String(price_min) } : {}),
    ...(price_max !== undefined ? { endPrice: String(price_max), end_price: String(price_max) } : {}),
    ...(previousItemIds.length ? { itemIds: previousItemIds.join(','), itemS: previousItemIds.length } : {}),
  };
  return { appId: SEARCH_APP_ID, params: JSON.stringify(innerParams) };
}

/**
 * 从 mtop 响应的 data 字段解析出标准 SearchResult。
 * 输入已经是 ret=SUCCESS 的 data，不再做 ret 分类。
 */
export function parseSearchResponse(
  resultData: Record<string, unknown>,
  page: number,
): SearchResult {
  const rawItems = extractItemList(resultData);
  const totalResults = extractTotalResults(resultData);

  const validItems = rawItems.filter((raw: Record<string, unknown>) => {
    const id = raw.item_id || raw.nid || raw.itemId;
    return id && String(id) !== '' && String(id) !== '0';
  });

  const totalPage = extractTotalPage(resultData);
  const items: SearchItem[] = validItems.map((raw: Record<string, unknown>) => {
    const shopInfo = raw.shopInfo as Record<string, unknown> | undefined;
    const shopList = Array.isArray(shopInfo?.shopInfoList) ? shopInfo.shopInfoList : [];
    const imageInfo = Array.isArray(raw.imageInfo) ? raw.imageInfo[0] as Record<string, unknown> | undefined : undefined;
    const priceShow = raw.priceShowWithIcon as Record<string, unknown> | undefined;
    const basePriceShow = raw.priceShow as Record<string, unknown> | undefined;
    const utLogMap = raw.utLogMap as Record<string, unknown> | undefined;
    return {
      item_id: String(raw.item_id || raw.nid || raw.itemId || ''),
      title: stripHtml(String(raw.title || raw.raw_title || '')),
      // 推荐接口的 price 是划线原价，搜索卡片实际展示的是
      // priceShowWithIcon.price（如“券后价”“补贴后”）。
      price: firstText(priceShow?.price, basePriceShow?.price, raw.price, raw.priceWithRate, raw.view_price),
      // 平台按不同商品返回 365 天付款人数、热销人数等口径，realSales 是
      // 页面直接展示的文案，不承诺固定为“月销量”。
      sales: firstText(raw.realSales, utLogMap?.saleText, raw.view_sales, raw.sold, raw.sales),
      shop_name: extractShopName(raw, shopInfo, shopList),
      location: firstText(utLogMap?.provcity, raw.procity, raw.item_loc, raw.location),
      is_tmall: isTmallItem(raw, shopInfo),
      pic_url: normalizePicUrl(String(
        imageInfo?.imageUrl || raw.pic_path || raw.pic_url || raw.img || '',
      )),
    };
  });

  const hasMore = totalPage > 0 ? page < totalPage : items.length >= DEFAULT_PAGE_ITEMS;

  return {
    items,
    totalResults,
    currentPage: page,
    hasMore,
  };
}

// ─── 辅助函数 ───

const SHOP_ACTION_LABELS = new Set(['进店', '进店逛逛']);

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

function extractShopName(
  raw: Record<string, unknown>,
  shopInfo: Record<string, unknown> | undefined,
  shopList: unknown[],
): string {
  const structured = raw.structuredShopInfo as Record<string, unknown> | undefined;
  const infoList = Array.isArray(structured?.infoList) ? structured.infoList : [];
  for (const entry of infoList) {
    if (!entry || typeof entry !== 'object') continue;
    const info = entry as Record<string, unknown>;
    if (info.sourceType === 'shop_name') {
      const name = firstText(info.text);
      if (name) return name;
    }
  }

  for (const entry of shopList) {
    const name = firstText(entry);
    if (name && !SHOP_ACTION_LABELS.has(name)) return name;
  }
  return firstText(raw.nick, shopInfo?.title, raw.shopName);
}

function isTmallItem(
  raw: Record<string, unknown>,
  shopInfo: Record<string, unknown> | undefined,
): boolean {
  // appsearch 没有稳定的 isTmall 字段；isB2c=1 对应天猫店铺，
  // isB2c=0 对应淘宝 C 店。保留其他字段作为兼容回退。
  return raw.isTmall === true || raw.is_tmall === true || shopInfo?.isTmall === true ||
    raw.isB2c === 1 || raw.isB2c === '1';
}

function extractItemList(data: Record<string, unknown>): Record<string, unknown>[] {
  if (Array.isArray(data.itemsArray)) return data.itemsArray;
  if (Array.isArray(data.listItem)) return data.listItem;
  if (Array.isArray(data.resultList)) return data.resultList;

  for (const key of Object.keys(data)) {
    const val = data[key];
    if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      const inner = val as Record<string, unknown>;
      if (Array.isArray(inner.itemsArray)) return inner.itemsArray;
      if (Array.isArray(inner.listItem)) return inner.listItem;
      if (Array.isArray(inner.items)) return inner.items;
    }
  }

  return [];
}

function extractTotalResults(data: Record<string, unknown>): number {
  // mainInfo.totalResults 是最常见的路径
  const mainInfo = data.mainInfo as Record<string, unknown> | undefined;
  if (mainInfo) {
    if (typeof mainInfo.totalResults === 'number') return mainInfo.totalResults;
    if (typeof mainInfo.totalResults === 'string') return parseInt(mainInfo.totalResults, 10) || 0;
  }

  if (typeof data.totalResults === 'number') return data.totalResults;
  if (typeof data.totalResults === 'string') return parseInt(data.totalResults, 10) || 0;

  for (const key of Object.keys(data)) {
    const val = data[key];
    if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      const inner = val as Record<string, unknown>;
      if (typeof inner.totalResults === 'number') return inner.totalResults;
      if (typeof inner.totalResults === 'string') return parseInt(inner.totalResults, 10) || 0;
    }
  }

  return 0;
}

function extractTotalPage(data: Record<string, unknown>): number {
  const value = data.totalPage;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return parseInt(value, 10) || 0;
  return 0;
}

function stripHtml(str: string): string {
  return str.replace(/<[^>]+>/g, '');
}

function normalizePicUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}

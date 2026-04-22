/**
 * 淘宝搜索 API
 *
 * 通过 mtop.relationrecommend.WirelessRecommend.recommend 接口实现。
 * 参数格式: { appId: "34385", params: JSON.stringify({...}) }
 */

import { mtopRequest } from './mtop.js';
import type { SearchResult, SearchItem } from './types.js';

/** PC 搜索应用 ID */
const SEARCH_APP_ID = '34385';

/** 每页商品数 */
const PAGE_SIZE = 44;

// 排序方式映射
const SORT_MAP: Record<string, string> = {
  default: '',             // 综合排序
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

export async function searchItems(params: SearchParams): Promise<SearchResult> {
  const { page = 1 } = params;
  const data = buildSearchRequestData(params);

  const response = await mtopRequest<Record<string, unknown>>(
    'mtop.relationrecommend.WirelessRecommend.recommend',
    '2.0',
    data,
  );

  return parseSearchResponse(response?.data ?? {}, page);
}

/**
 * 构建搜索 mtop 请求的 data 字段。供 Node 直连 / CDP backend 共用。
 */
export function buildSearchRequestData(params: SearchParams): { appId: string; params: string } {
  const { keyword, sort = 'default', price_min, price_max, page = 1 } = params;
  const sortValue = SORT_MAP[sort] ?? '';
  const innerParams: Record<string, unknown> = {
    device: 'HMA-AL00',
    displayCount: PAGE_SIZE,
    itemStartIndex: (page - 1) * PAGE_SIZE,
    q: keyword,
    searchDoorway: 'bySearch',
    clickTrackInfo: '',
    ...(sortValue ? { sort: sortValue } : {}),
    ...(price_min !== undefined ? { start_price: String(price_min) } : {}),
    ...(price_max !== undefined ? { end_price: String(price_max) } : {}),
    exParams: JSON.stringify({
      searchDoorway: 'bySearch',
      pc_search: 'true',
      ...(sortValue ? { sort: sortValue } : {}),
      ...(price_min !== undefined ? { start_price: String(price_min) } : {}),
      ...(price_max !== undefined ? { end_price: String(price_max) } : {}),
    }),
  };
  return {
    appId: SEARCH_APP_ID,
    params: JSON.stringify(innerParams),
  };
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

  const items: SearchItem[] = validItems.map((raw: Record<string, unknown>) => ({
    item_id: String(raw.item_id || raw.nid || raw.itemId || ''),
    title: stripHtml(String(raw.title || raw.raw_title || '')),
    price: String(raw.price || raw.view_price || ''),
    sales: String(raw.realSales || raw.view_sales || raw.sold || raw.sales || ''),
    shop_name: String(
      raw.nick || (raw.shopInfo as Record<string, unknown>)?.title || raw.shopName || '',
    ),
    location: String(raw.procity || raw.item_loc || raw.location || ''),
    is_tmall: Boolean(
      (raw.shopInfo as Record<string, unknown>)?.isTmall || raw.isTmall || raw.is_tmall,
    ),
    pic_url: normalizePicUrl(String(raw.pic_path || raw.pic_url || raw.img || '')),
  }));

  const hasMore = items.length >= PAGE_SIZE;

  return {
    items,
    totalResults,
    currentPage: page,
    hasMore,
  };
}

// ─── 辅助函数 ───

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

function stripHtml(str: string): string {
  return str.replace(/<[^>]+>/g, '');
}

function normalizePicUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}

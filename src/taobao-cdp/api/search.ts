/**
 * 搜索（CDP backend）：复用 Node 直连版的构参 + 解析，
 * 只把"发请求"的部分换成 callMtop（页面内 lib.mtop）。
 */

import {
  buildSearchRequestData,
  parseSearchResponse,
  type SearchParams,
} from '../../taobao/api/search.js';
import type { SearchResult } from '../../taobao/api/types.js';
import { callMtop } from '../evaluate.js';

export async function searchItems(params: SearchParams): Promise<SearchResult> {
  const { page = 1 } = params;
  const data = buildSearchRequestData(params);

  const response = await callMtop<Record<string, unknown>>(
    'mtop.relationrecommend.WirelessRecommend.recommend',
    '2.0',
    data,
  );

  return parseSearchResponse(response?.data ?? {}, page);
}

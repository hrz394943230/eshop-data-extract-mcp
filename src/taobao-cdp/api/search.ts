/**
 * 使用页面内 lib.mtop 搜索，复用请求参数和响应解析逻辑。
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

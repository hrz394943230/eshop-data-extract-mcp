import { z } from 'zod';
import { searchItems } from '../taobao-cdp/api/search.js';
import { trimString } from './params.js';

export const tbSearchSchema = {
  keyword: z.string().trim().describe('搜索关键词'),
  sort: z
    .enum(['default', 'sales', 'price_asc', 'price_desc'])
    .optional()
    .describe('排序方式: default(综合) / sales(销量) / price_asc(价格升) / price_desc(价格降)'),
  price_min: z.number().optional().describe('最低价格筛选'),
  price_max: z.number().optional().describe('最高价格筛选'),
  page: z.number().optional().describe('页码（1-based），默认 1'),
};

export async function tbSearchTool(params: {
  keyword: string;
  sort?: string;
  price_min?: number;
  price_max?: number;
  page?: number;
}) {
  return await searchItems({
    keyword: trimString(params.keyword),
    sort: params.sort,
    price_min: params.price_min,
    price_max: params.price_max,
    page: params.page,
  });
}

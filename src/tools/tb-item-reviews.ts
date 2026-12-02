import { z } from 'zod';
import { getItemReviews } from '../taobao-cdp/api/reviews.js';
import { trimString } from './params.js';

export const tbItemReviewsSchema = {
  item_id: z.string().trim().describe('商品 ID'),
  max_count: z.number().optional().describe('最大抓取条数，默认 50，硬上限 100'),
  filter: z
    .enum(['all', 'good', 'neutral', 'bad', 'with_pic'])
    .optional()
    .describe('筛选类型: all(全部) / good(好评) / neutral(中评) / bad(差评) / with_pic(有图)'),
  page: z.number().optional().describe('起始页码，默认 1'),
};

export async function tbItemReviewsTool(params: {
  item_id: string;
  max_count?: number;
  filter?: string;
  page?: number;
}) {
  return await getItemReviews({
    item_id: trimString(params.item_id),
    max_count: params.max_count,
    filter: params.filter,
    page: params.page,
  });
}

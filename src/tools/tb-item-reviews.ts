import { z } from 'zod';
import type { ReviewsParams, ReviewsResult } from '../taobao/api/reviews.js';
import { TAOBAO_BACKEND } from '../taobao/backend.js';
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

const getItemReviewsPromise: Promise<(p: ReviewsParams) => Promise<ReviewsResult>> =
  TAOBAO_BACKEND === 'cdp'
    ? import('../taobao-cdp/index.js').then((m) => m.getItemReviews)
    : import('../taobao/api/reviews.js').then((m) => m.getItemReviews);

export async function tbItemReviewsTool(params: {
  item_id: string;
  max_count?: number;
  filter?: string;
  page?: number;
}) {
  const getItemReviews = await getItemReviewsPromise;
  return await getItemReviews({
    item_id: trimString(params.item_id),
    max_count: params.max_count,
    filter: params.filter,
    page: params.page,
  });
}

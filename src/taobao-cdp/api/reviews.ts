/**
 * 商品评价（CDP backend）
 *
 * 复用评价请求参数、响应解析与分页逻辑。通过页面内 lib.mtop
 * 发起淘宝 PC 评价面板当前使用的 MTop v6 请求。
 */

import {
  buildPcReviewRequestData,
  collectItemReviews,
  parsePcReviewPage,
  PC_REVIEW_API,
  PC_REVIEW_VERSION,
  type ReviewsParams,
  type ReviewsResult,
} from '../../taobao/api/reviews.js';
import { openWorkerMtopSession } from '../evaluate.js';
import { verifyItemId } from './detail.js';

export async function getItemReviews(params: ReviewsParams): Promise<ReviewsResult> {
  const { request } = await openWorkerMtopSession();
  return collectItemReviews(
    params,
    async (itemId, page, filter) => {
      const response = await request(
        PC_REVIEW_API,
        PC_REVIEW_VERSION,
        buildPcReviewRequestData(itemId, page, filter),
      );
      return parsePcReviewPage(response.data);
    },
    undefined,
    id => verifyItemId(id, request),
  );
}

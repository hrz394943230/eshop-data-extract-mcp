/**
 * 商品评论（CDP backend）：
 * - rate.taobao.com / rate.tmall.com 不是 mtop，是普通 JSONP。
 * - 用 fetchRaw（in-page fetch(no-cors) + CDP getResponseBody）读响应体。
 * - 淘宝端点 total=0 时切天猫端点；都空再用 CDP 的 verifyItemId 判断商品是否存在。
 *
 * 翻页 + 随机延迟与 Node 直连版保持一致。
 */

import {
  buildTaobaoReviewUrl,
  buildTmallReviewUrl,
  parseJsonpResponse,
  parseTmallResponse,
  parseComment,
  parseTmallComment,
  MAX_REVIEW_HARD_LIMIT,
  type ReviewsParams,
  type ReviewsResult,
  type ReviewItem,
} from '../../taobao/api/reviews.js';
import { fetchRaw } from '../evaluate.js';
import { verifyItemId } from './detail.js';

const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

export async function getItemReviews(params: ReviewsParams): Promise<ReviewsResult> {
  const { item_id, max_count = 50, filter = 'all', page = 1 } = params;
  const effectiveMax = Math.min(max_count, MAX_REVIEW_HARD_LIMIT);

  const allReviews: ReviewItem[] = [];
  let total = 0;
  let totalFuzzy = '';
  let maxPage = 1;
  let currentPage = page;

  let useTmall = false;
  let firstPageData = parseJsonpResponse(
    await fetchRaw(buildTaobaoReviewUrl(item_id, page, filter)),
  );
  if (firstPageData.total === 0) {
    const tmallFirst = parseTmallResponse(
      await fetchRaw(buildTmallReviewUrl(item_id, page, filter)),
    );
    if (tmallFirst.total > 0) {
      useTmall = true;
      firstPageData = tmallFirst;
    } else {
      // 两端都空：用 getdetail 判断商品是否存在（不存在 → 抛 ITEM_NOT_FOUND 冒泡）
      await verifyItemId(item_id);
    }
  }

  total = firstPageData.total;
  totalFuzzy = firstPageData.totalFuzzy;
  maxPage = firstPageData.maxPage;

  for (const comment of firstPageData.comments) {
    if (allReviews.length >= effectiveMax) break;
    allReviews.push(useTmall ? parseTmallComment(comment) : parseComment(comment));
  }
  currentPage++;

  while (allReviews.length < effectiveMax && currentPage <= maxPage) {
    await randomDelay();

    let data;
    try {
      const url = useTmall
        ? buildTmallReviewUrl(item_id, currentPage, filter)
        : buildTaobaoReviewUrl(item_id, currentPage, filter);
      const body = await fetchRaw(url);
      data = useTmall ? parseTmallResponse(body) : parseJsonpResponse(body);
    } catch {
      break;
    }

    if (!data.comments || data.comments.length === 0) break;

    for (const comment of data.comments) {
      if (allReviews.length >= effectiveMax) break;
      allReviews.push(useTmall ? parseTmallComment(comment) : parseComment(comment));
    }

    currentPage++;
  }

  return {
    reviews: allReviews,
    total,
    total_fuzzy: totalFuzzy,
    current_page: page,
    max_page: maxPage,
    fetched_count: allReviews.length,
  };
}

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((r) => setTimeout(r, ms));
}

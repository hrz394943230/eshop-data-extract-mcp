/**
 * 淘宝商品评价 API
 *
 * 淘宝 PC 商品页当前通过 mtop.taobao.rate.detaillist.get v6 获取评价。
 * 本文件集中维护请求参数、响应解析和分页；Node/CDP backend 只负责各自的传输。
 */

import { verifyItemId } from './detail.js';
import { TaobaoError } from './errors.js';
import { openMtopBuyerSession } from './mtop.js';

export const PC_REVIEW_API = 'mtop.taobao.rate.detaillist.get';
export const PC_REVIEW_VERSION = '6.0';
export const REVIEW_PAGE_SIZE = 20;
export const MAX_REVIEW_HARD_LIMIT = 100;

const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

/** 淘宝 PC 评价面板实际使用的 rateType。 */
const FILTER_MAP: Record<string, string> = {
  all: '',
  good: '1',
  neutral: '0',
  bad: '-1',
  with_pic: '7',
};

export interface ReviewsParams {
  item_id: string;
  max_count?: number;
  filter?: string;
  page?: number;
}

export interface ReviewItem {
  /** 评论 ID */
  rate_id: string;
  /** 评论内容 */
  content: string;
  /** 评论时间 */
  date: string;
  /** 评论者昵称 */
  user_nick: string;
  /** 评论图片 URL 列表 */
  photos: string[];
  /** 购买的 SKU 属性 */
  sku: string;
  /** 追评内容 */
  append_content: string;
  /** 追评图片 */
  append_photos: string[];
  /** 确认收货后天数 */
  days_after_confirm: number;
}

export interface ReviewsResult {
  /** 评论列表 */
  reviews: ReviewItem[];
  /** 评论总数 */
  total: number;
  /** 总数模糊值 */
  total_fuzzy: string;
  /** 当前页码 */
  current_page: number;
  /** 最大页码 */
  max_page: number;
  max_page_known: boolean;
  /** 实际获取条数 */
  fetched_count: number;
  stop_reason: 'limit' | 'end' | 'empty_page' | 'out_of_range' | 'page_error' | 'repeated_page';
}

export interface ReviewPage {
  total: number;
  totalFuzzy: string;
  maxPage: number;
  maxPageKnown?: boolean;
  reviews: ReviewItem[];
}

export type ReviewPageFetcher = (
  itemId: string,
  page: number,
  filter: string,
) => Promise<ReviewPage>;

/**
 * 构造淘宝 PC 评价面板的 MTop data 参数。
 * searchImpr=-8 是“全部”标签的曝光上下文；筛选本身由 rateType 控制。
 */
export function buildPcReviewRequestData(
  itemId: string,
  page: number,
  filter: string,
): Record<string, unknown> {
  return {
    auctionNumId: itemId,
    expression: '',
    foldFlag: '0',
    orderType: '',
    pageNo: page,
    pageSize: REVIEW_PAGE_SIZE,
    rateSrc: 'pc_rate_list',
    rateType: FILTER_MAP[filter] ?? '',
    searchImpr: '-8',
    showTrueCount: false,
    skuVids: '',
  };
}

/** 解析一页 mtop.taobao.rate.detaillist.get v6 的 data。 */
export function parsePcReviewPage(raw: unknown): ReviewPage {
  const data = asRecord(raw);
  if (
    !Object.hasOwn(data, 'total')
    && !Object.hasOwn(data, 'totalPage')
    && !Object.hasOwn(data, 'rateList')
  ) {
    throw new TaobaoError('API_ERROR', '评价接口响应结构异常：缺少 total、totalPage 和 rateList');
  }
  const total = toNonNegativeNumber(data.total);
  const totalFuzzy = String(data.totalFuzzy ?? data.total ?? '0');
  const rateList = Array.isArray(data.rateList) ? data.rateList : [];
  const reportedPages = toNonNegativeNumber(data.totalPage);
  const exactTotal = (typeof data.total === 'number' || typeof data.total === 'string') &&
    /^\d+$/.test(String(data.total).trim()) && total >= rateList.length &&
    (data.totalFuzzy == null || String(data.totalFuzzy).trim() === String(total));
  const maxPage = Math.max(1, reportedPages || Math.ceil(total / REVIEW_PAGE_SIZE));

  return {
    total,
    totalFuzzy,
    maxPage,
    maxPageKnown: reportedPages > 0 || exactTotal,
    reviews: rateList.map(parsePcReviewItem),
  };
}

/** 将 PC 评价列表项映射为 MCP 的稳定输出结构。 */
export function parsePcReviewItem(raw: unknown): ReviewItem {
  const rate = asRecord(raw);
  const append = asRecord(rate.appendedFeed ?? rate.appendComment);

  const photos = mediaUrls(rate.feedPicList, rate.feedPicPathList, rate.pics);
  const appendPhotos = mediaUrls(
    rate.appendFeedPicList,
    rate.appendFeedPicPathList,
    append.appendFeedPicList,
    append.appendFeedPicPathList,
    append.feedPicList,
    append.feedPicPathList,
    append.photos,
  );

  return {
    rate_id: String(rate.id ?? rate.rateId ?? ''),
    content: String(rate.feedback ?? rate.content ?? ''),
    date: String(rate.feedbackDate ?? rate.createTime ?? rate.date ?? ''),
    // 优先返回淘宝已经脱敏的昵称。
    user_nick: String(rate.reduceUserNick ?? rate.displayUserNick ?? rate.userNick ?? ''),
    photos,
    sku: normalizeText(rate.skuValueStr ?? rate.auctionSku ?? ''),
    append_content: String(
      rate.appendFeedback
      ?? append.appendedFeedback
      ?? append.feedback
      ?? append.content
      ?? '',
    ),
    append_photos: appendPhotos,
    days_after_confirm: toNonNegativeNumber(
      rate.daysAfterConfirm
      ?? rate.dayAfterConfirm
      ?? append.daysAfterConfirm
      ?? append.intervalDay,
    ),
  };
}

/**
 * 共享分页器。第一页的 total/totalFuzzy/totalPage 是评价面板的稳定统计基准，
 * 后续页偶尔会返回漂移的模糊统计，因此不能覆盖它们。
 */
export async function collectItemReviews(
  params: ReviewsParams,
  fetchPage: ReviewPageFetcher,
  delay: () => Promise<void> = randomDelay,
  verifyItem: (itemId: string) => Promise<void> = verifyItemId,
): Promise<ReviewsResult> {
  const {
    item_id,
    max_count = 50,
    filter = 'all',
    page = 1,
  } = params;
  const effectiveMax = Math.max(0, Math.min(Math.floor(max_count), MAX_REVIEW_HARD_LIMIT));

  const metadataPage = await fetchPage(item_id, 1, filter);
  const pageBound = metadataPage.maxPageKnown === false ? undefined : metadataPage.maxPage;
  if (metadataPage.total === 0 && metadataPage.reviews.length === 0) {
    // 评价接口对无效商品也可能返回空成功响应，需要详情接口消除歧义。
    await verifyItem(item_id);
  }

  let requestedPage = metadataPage;
  if (page !== 1) {
    if (pageBound === undefined || page <= pageBound) {
      await delay();
      // 请求的起始页失败应冒泡，不能伪装成成功的空/部分结果。
      requestedPage = await fetchPage(item_id, page, filter);
    } else {
      requestedPage = { ...metadataPage, reviews: [] };
    }
  }

  const seen = new Set<string>();
  function newReviews(rows: ReviewItem[]): ReviewItem[] {
    return rows.filter(row => {
      if (!row.rate_id) return true;
      if (seen.has(row.rate_id)) return false;
      seen.add(row.rate_id);
      return true;
    });
  }

  const initial = newReviews(requestedPage.reviews);
  const reviews = initial.slice(0, effectiveMax);
  let nextPage = page + 1;
  let latestPage = requestedPage;
  let lastPopulatedPage = requestedPage.reviews.length ? page : 1;
  const canAdvance = () => pageBound === undefined ? latestPage.reviews.length >= REVIEW_PAGE_SIZE : nextPage <= pageBound;
  let stopReason: ReviewsResult['stop_reason'] = pageBound !== undefined && page > pageBound ? 'out_of_range'
    : initial.length === 0 && !canAdvance() ? 'empty_page' : 'end';

  while (stopReason === 'end' && reviews.length < effectiveMax && canAdvance()) {
    await delay();

    let next: ReviewPage;
    try {
      next = await fetchPage(item_id, nextPage, filter);
    } catch {
      // 与既有行为一致：第一页失败冒泡；后续页失败时返回已经获得的数据。
      stopReason = 'page_error';
      break;
    }
    const fresh = newReviews(next.reviews);
    if (fresh.length === 0) {
      stopReason = next.reviews.length === 0 ? 'empty_page' : 'repeated_page';
      break;
    }
    const remaining = effectiveMax - reviews.length;
    reviews.push(...fresh.slice(0, remaining));
    if (fresh.length > remaining) stopReason = 'limit';
    latestPage = next;
    lastPopulatedPage = nextPage;
    nextPage++;
  }
  if (stopReason === 'end' && reviews.length >= effectiveMax &&
      (initial.length > effectiveMax || canAdvance())) stopReason = 'limit';

  return {
    reviews,
    total: metadataPage.total,
    total_fuzzy: metadataPage.totalFuzzy,
    current_page: page,
    max_page: pageBound ?? lastPopulatedPage,
    max_page_known: pageBound !== undefined,
    fetched_count: reviews.length,
    stop_reason: stopReason,
  };
}

/** Node backend：用本地 cookie 对 MTop 请求签名。 */
export async function getItemReviews(params: ReviewsParams): Promise<ReviewsResult> {
  const { request } = await openMtopBuyerSession();
  return collectItemReviews(params, async (itemId, page, filter) => {
    const response = await request(
      PC_REVIEW_API,
      PC_REVIEW_VERSION,
      buildPcReviewRequestData(itemId, page, filter),
      { extraParams: { ecode: '1' } },
    );
    return parsePcReviewPage(response.data);
  }, undefined, id => verifyItemId(id, request));
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : {};
}

function toNonNegativeNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .replace(/&nbsp;?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mediaUrls(...sources: unknown[]): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const media of source) {
      const url = normalizeMediaUrl(media);
      if (url && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    }
  }
  return urls;
}

function normalizeMediaUrl(media: unknown): string {
  let value = '';
  if (typeof media === 'string') {
    value = media;
  } else {
    const item = asRecord(media);
    value = String(
      item.url
      ?? item.coverUrl
      ?? item.picUrl
      ?? item.thumbnail
      ?? item.thumbnailUrl
      ?? item.path
      ?? '',
    );
  }

  if (value.startsWith('//')) return `https:${value}`;
  return value;
}

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

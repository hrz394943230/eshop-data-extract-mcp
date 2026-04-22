/**
 * 淘宝商品评论 API
 *
 * 使用 rate.taobao.com/feedRateList.htm 接口。
 * 支持评论筛选（好/中/差评、有图）和自动翻页。
 */

import { REQUEST_TIMEOUT } from '../../config.js';
import { getValidCookie } from '../../cookie/manager.js';
import { TaobaoError } from './errors.js';
import { verifyItemId } from './detail.js';

/** 筛选类型到 rateType 参数值映射 */
const FILTER_MAP: Record<string, string> = {
  all: '',
  good: '1',      // 好评
  neutral: '0',   // 中评
  bad: '-1',      // 差评
  with_pic: '',    // 有图（通过 hasContent=1&hasPicture=true 筛选）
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
  /** 实际获取条数 */
  fetched_count: number;
}

export const REVIEW_PAGE_SIZE = 20;
export const MAX_REVIEW_HARD_LIMIT = 100;
const PAGE_SIZE = REVIEW_PAGE_SIZE;
const MAX_HARD_LIMIT = MAX_REVIEW_HARD_LIMIT;
const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

export async function getItemReviews(params: ReviewsParams): Promise<ReviewsResult> {
  const { item_id, max_count = 50, filter = 'all', page = 1 } = params;
  const effectiveMax = Math.min(max_count, MAX_HARD_LIMIT);

  const cookie = await getValidCookie('taobao');
  const allReviews: ReviewItem[] = [];
  let total = 0;
  let totalFuzzy = '';
  let maxPage = 1;
  let currentPage = page;

  // 用第一页探测：先试淘宝端点（错误冒泡给 LLM），total=0 则切天猫端点
  let useTmall = false;
  let firstPageData = await fetchReviewPage(item_id, page, filter, cookie.cookieString);
  if (firstPageData.total === 0) {
    const tmallFirst = await fetchTmallReviewPage(item_id, page, filter, cookie.cookieString);
    if (tmallFirst.total > 0) {
      useTmall = true;
      firstPageData = tmallFirst;
    } else {
      // 两端点都 total=0：feedRateList 对无效 ID 返回合法的空 JSON，
      // 无法从响应区分"无效商品" vs "真实无评论"。走一次 getdetail 做存在性校验：
      // - 商品不存在 → mtop 抛 TaobaoError('ITEM_NOT_FOUND') 冒泡
      // - 商品存在但无评论 → 继续返回空数组
      await verifyItemId(item_id);
    }
  }

  // 处理第一页
  total = firstPageData.total;
  totalFuzzy = firstPageData.totalFuzzy;
  maxPage = firstPageData.maxPage;

  for (const comment of firstPageData.comments) {
    if (allReviews.length >= effectiveMax) break;
    allReviews.push(useTmall ? parseTmallComment(comment) : parseComment(comment));
  }
  currentPage++;

  // 后续翻页
  while (allReviews.length < effectiveMax && currentPage <= maxPage) {
    await randomDelay();

    let data;
    try {
      data = useTmall
        ? await fetchTmallReviewPage(item_id, currentPage, filter, cookie.cookieString)
        : await fetchReviewPage(item_id, currentPage, filter, cookie.cookieString);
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

/** 构造淘宝评论 JSONP URL（CDP backend 也用这个） */
export function buildTaobaoReviewUrl(itemId: string, pageNum: number, filter: string): string {
  const params = new URLSearchParams({
    auctionNumId: itemId,
    currentPageNum: String(pageNum),
    pageSize: String(PAGE_SIZE),
    orderType: 'feedbackdate',
    folded: 'false',
  });
  if (filter === 'with_pic') {
    params.set('hasContent', '1');
    params.set('hasPicture', 'true');
  } else {
    const rateType = FILTER_MAP[filter] ?? '';
    if (rateType) params.set('rateType', rateType);
  }
  return `https://rate.taobao.com/feedRateList.htm?${params}`;
}

/** 构造天猫评论 JSONP URL */
export function buildTmallReviewUrl(itemId: string, pageNum: number, filter: string): string {
  const params = new URLSearchParams({
    itemId,
    currentPage: String(pageNum),
    pageSize: String(PAGE_SIZE),
    order: '3',
    append: '0',
    content: '1',
  });
  if (filter === 'with_pic') params.set('picture', '1');
  return `https://rate.tmall.com/list_detail_rate.htm?${params}`;
}

async function fetchReviewPage(
  itemId: string,
  pageNum: number,
  filter: string,
  cookieString: string,
): Promise<{ total: number; totalFuzzy: string; maxPage: number; comments: unknown[] }> {
  const url = buildTaobaoReviewUrl(itemId, pageNum, filter);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await fetch(url, {
      headers: {
        'Referer': `https://item.taobao.com/item.htm?id=${itemId}`,
        'Cookie': cookieString,
      },
      signal: controller.signal,
    });

    if (!res.ok) throw new TaobaoError('NETWORK', `HTTP ${res.status}`);

    const text = await res.text();
    return parseJsonpResponse(text);
  } finally {
    clearTimeout(timer);
  }
}

export function parseJsonpResponse(text: string): { total: number; totalFuzzy: string; maxPage: number; comments: unknown[] } {
  const trimmed = text.trim();

  // 检测非 JSON 响应
  if (trimmed.startsWith('<!') || trimmed.startsWith('<html') || trimmed === 'url') {
    throw new TaobaoError('AUTH_EXPIRED', '评论接口返回非 JSON 响应，可能需要重新登录');
  }

  // 检测反爬拦截
  if (trimmed.includes('rgv587_flag')) {
    throw new TaobaoError('RATE_LIMITED', '评论接口触发反爬验证，请稍后再试');
  }

  let json: Record<string, unknown>;

  try {
    if (trimmed.startsWith('{')) {
      json = JSON.parse(trimmed);
    } else {
      // JSONP: callback_name({...})
      const startIdx = trimmed.indexOf('(');
      const endIdx = trimmed.lastIndexOf(')');
      if (startIdx < 0 || endIdx <= startIdx) {
        throw new TaobaoError('API_ERROR', '无法解析评论响应');
      }
      json = JSON.parse(trimmed.substring(startIdx + 1, endIdx));
    }
  } catch (e) {
    if (e instanceof SyntaxError) {
      throw new TaobaoError('API_ERROR', `评论接口返回无效数据: ${trimmed.substring(0, 100)}`);
    }
    throw e;
  }

  return {
    total: Number(json.total) || 0,
    totalFuzzy: String(json.totalFuzzy || json.total || '0'),
    maxPage: Number(json.maxPage) || 1,
    comments: Array.isArray(json.comments) ? json.comments : [],
  };
}

export function parseComment(raw: unknown): ReviewItem {
  const c = raw as Record<string, unknown>;

  // 主评图片
  const rawPhotos = Array.isArray(c.photos) ? c.photos : [];
  const photos = rawPhotos.map((p: unknown) => {
    if (typeof p === 'string') return p;
    if (typeof p === 'object' && p !== null && 'url' in p) return String((p as Record<string, unknown>).url);
    return '';
  }).filter(Boolean);

  // 追评
  let appendContent = '';
  const appendPhotos: string[] = [];
  if (c.appendComment && typeof c.appendComment === 'object') {
    const ac = c.appendComment as Record<string, unknown>;
    appendContent = String(ac.content || '');
    if (Array.isArray(ac.photos)) {
      for (const p of ac.photos) {
        const url = typeof p === 'string' ? p : typeof p === 'object' && p && 'url' in p ? String((p as Record<string, unknown>).url) : '';
        if (url) appendPhotos.push(url);
      }
    }
  }
  // appendList 也可能有追评
  if (!appendContent && Array.isArray(c.appendList)) {
    for (const a of c.appendList) {
      if (typeof a === 'object' && a !== null) {
        const al = a as Record<string, unknown>;
        if (al.content) appendContent = String(al.content);
      }
    }
  }

  // SKU
  let sku = '';
  if (c.auction && typeof c.auction === 'object') {
    const auction = c.auction as Record<string, unknown>;
    sku = String(auction.sku || '').replace(/&nbsp;?/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // 用户昵称
  let userNick = '';
  if (c.user && typeof c.user === 'object') {
    userNick = String((c.user as Record<string, unknown>).nick || '');
  }
  if (!userNick) userNick = String(c.displayUserNick || '');

  return {
    rate_id: String(c.rateId || ''),
    content: String(c.content || ''),
    date: String(c.date || ''),
    user_nick: userNick,
    photos,
    sku,
    append_content: appendContent,
    append_photos: appendPhotos,
    days_after_confirm: Number(c.dayAfterConfirm) || 0,
  };
}

// ─── 天猫评论端点 (rate.tmall.com) ───

async function fetchTmallReviewPage(
  itemId: string,
  pageNum: number,
  filter: string,
  cookieString: string,
): Promise<{ total: number; totalFuzzy: string; maxPage: number; comments: unknown[] }> {
  const url = buildTmallReviewUrl(itemId, pageNum, filter);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await fetch(url, {
      headers: {
        'Referer': `https://detail.tmall.com/item.htm?id=${itemId}`,
        'Cookie': cookieString,
      },
      signal: controller.signal,
    });

    if (!res.ok) throw new TaobaoError('NETWORK', `HTTP ${res.status}`);

    const text = await res.text();
    return parseTmallResponse(text);
  } finally {
    clearTimeout(timer);
  }
}

export function parseTmallResponse(text: string): { total: number; totalFuzzy: string; maxPage: number; comments: unknown[] } {
  const trimmed = text.trim();

  if (trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    throw new TaobaoError('AUTH_EXPIRED', '天猫评论接口返回非 JSON 响应，可能需要重新登录');
  }

  if (trimmed.includes('rgv587_flag')) {
    throw new TaobaoError('RATE_LIMITED', '天猫评论接口触发反爬验证，请稍后再试');
  }

  let json: Record<string, unknown>;
  try {
    if (trimmed.startsWith('{')) {
      json = JSON.parse(trimmed);
    } else {
      const startIdx = trimmed.indexOf('(');
      const endIdx = trimmed.lastIndexOf(')');
      if (startIdx < 0 || endIdx <= startIdx) throw new TaobaoError('API_ERROR', '无法解析天猫评论响应');
      json = JSON.parse(trimmed.substring(startIdx + 1, endIdx));
    }
  } catch (e) {
    if (e instanceof SyntaxError) throw new TaobaoError('API_ERROR', `天猫评论返回无效数据: ${trimmed.substring(0, 100)}`);
    throw e;
  }

  const rd = (json.rateDetail || {}) as Record<string, unknown>;
  const rc = (rd.rateCount || {}) as Record<string, unknown>;
  const total = Number(rc.total) || 0;
  const paginator = (rd.paginator || {}) as Record<string, unknown>;
  const maxPage = Number(paginator.lastPage) || Math.ceil(total / PAGE_SIZE) || 1;

  return {
    total,
    totalFuzzy: String(rc.totalFuzzy || total),
    maxPage,
    comments: Array.isArray(rd.rateList) ? rd.rateList : [],
  };
}

export function parseTmallComment(raw: unknown): ReviewItem {
  const c = raw as Record<string, unknown>;

  const rawPics = Array.isArray(c.pics) ? c.pics : [];
  const photos = rawPics.map((p: unknown) => {
    if (typeof p === 'string') return p;
    if (typeof p === 'object' && p !== null && 'url' in p) return String((p as Record<string, unknown>).url);
    return '';
  }).filter(Boolean);

  let appendContent = '';
  const appendPhotos: string[] = [];
  if (c.appendComment && typeof c.appendComment === 'object') {
    const ac = c.appendComment as Record<string, unknown>;
    appendContent = String(ac.content || '');
  }

  return {
    rate_id: String(c.id || ''),
    content: String(c.rateContent || ''),
    date: String(c.rateDate || ''),
    user_nick: String(c.displayUserNick || ''),
    photos,
    sku: String(c.auctionSku || '').replace(/&nbsp;?/g, ' ').replace(/\s+/g, ' ').trim(),
    append_content: appendContent,
    append_photos: appendPhotos,
    days_after_confirm: 0,
  };
}

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((r) => setTimeout(r, ms));
}

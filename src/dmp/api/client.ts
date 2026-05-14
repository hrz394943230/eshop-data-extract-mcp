/**
 * 达摩盘 API 客户端
 *
 * 两个域名：
 *   - DMP_API_BASE (dmp.taobao.com)       → api_2/* 端点
 *   - DMP_GW_BASE  (dmp.advgateway.taobao.com) → api/* 端点
 *
 * 认证：Cookie + _tb_token_ + csrfId（从 loginuserinfo 动态获取）
 */

import { REQUEST_TIMEOUT, MAX_CONCURRENCY } from '../../config.js';
import {
  DMP_API_BASE,
  DMP_GW_BASE,
  DMP_HEADERS_BASE,
} from '../config.js';
import { RateLimiter } from '../../wxt/api/rate-limiter.js';
import { getValidCookie } from '../../cookie/manager.js';
import type {
  DmpResponse,
  DmpUserInfo,
  ShopCategory1,
  ShopItemsPage,
  ItemInfo,
  ItemLabelsData,
  BenchmarkListData,
  LatestDateData,
  DateRangeData,
  AssetOverviewData,
  GrowDiagnoseData,
  StrategyDiagnoseData,
  StrategyDiagnoseRaw,
  StrategyDiagnoseParsed,
  StrategyModuleData,
  GrowSuccessItemsData,
  CompeteSubjectsData,
  CompeteDiagnoseData,
} from './types.js';

const limiter = new RateLimiter(MAX_CONCURRENCY);

// ─── csrfId 缓存（进程内单例） ───

let cachedCsrfId: string | null = null;

/**
 * 获取 DMP cookie + ensureAuth（确保 csrfId 已获取）。
 * 返回 { cookieString, tbToken, csrfId }
 */
export async function getDmpAuth(): Promise<{
  cookieString: string;
  tbToken: string;
  csrfId: string;
  xsrfToken: string;
}> {
  const cookie = await getValidCookie('dmp');
  const tbToken = cookie.tokens?.tbToken ?? '';
  const xsrfToken = cookie.csrfId ?? '';

  if (!cachedCsrfId) {
    // 首次请求：从 loginuserinfo 获取 csrfId
    const params = new URLSearchParams({ bizCode: 'dmp' });
    if (tbToken) params.set('_tb_token_', tbToken);
    const url = `${DMP_API_BASE}/api_2/login/loginuserinfo?${params}`;

    const res = await fetch(url, {
      headers: {
        ...DMP_HEADERS_BASE,
        'X-XSRF-TOKEN': xsrfToken,
        Cookie: cookie.cookieString,
      },
    });
    if (!res.ok) throw new Error(`DMP loginuserinfo HTTP ${res.status}`);
    const json = (await res.json()) as DmpResponse<DmpUserInfo>;
    if (!json.data?.csrfId) {
      throw new Error('DMP loginuserinfo: 无法获取 csrfId，登录态可能已失效');
    }
    cachedCsrfId = json.data.csrfId;
  }

  return {
    cookieString: cookie.cookieString,
    tbToken,
    csrfId: cachedCsrfId,
    xsrfToken,
  };
}

/** 重置认证缓存（cookie 刷新后调用） */
export function resetCsrfCache(): void {
  cachedCsrfId = null;
  cachedMaxDate = null;
}

// ─── 通用请求 ───

function buildAuthParams(tbToken: string, csrfId: string): Record<string, string> {
  const p: Record<string, string> = { bizCode: 'dmp' };
  if (tbToken) p._tb_token_ = tbToken;
  if (csrfId) {
    p._csrf = csrfId;
    p.csrfId = csrfId;
  }
  return p;
}

export async function apiGet<T>(
  base: string,
  path: string,
  extraParams: Record<string, string | number> = {},
): Promise<T> {
  const { cookieString, tbToken, csrfId, xsrfToken } = await getDmpAuth();
  const authParams = buildAuthParams(tbToken, csrfId);
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries({ ...authParams, ...extraParams }).map(([k, v]) => [k, String(v)]),
    ),
  );
  const url = `${base}${path}?${params}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await limiter.run(() =>
      fetch(url, {
        headers: {
          ...DMP_HEADERS_BASE,
          'X-XSRF-TOKEN': xsrfToken,
          Cookie: cookieString,
        },
        signal: controller.signal,
      }),
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const json = (await res.json()) as DmpResponse<T>;
    if (json.info && json.info.ok === false) {
      throw new Error(
        `DMP API error: ${json.info.message || json.info.code || 'unknown'} (${path})`,
      );
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function apiPost<T>(
  base: string,
  path: string,
  body: Record<string, unknown>,
  extraParams: Record<string, string | number> = {},
): Promise<T> {
  const { cookieString, tbToken, csrfId, xsrfToken } = await getDmpAuth();
  const authParams = buildAuthParams(tbToken, csrfId);
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries({ ...authParams, ...extraParams }).map(([k, v]) => [k, String(v)]),
    ),
  );
  const url = `${base}${path}?${params}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await limiter.run(() =>
      fetch(url, {
        method: 'POST',
        headers: {
          ...DMP_HEADERS_BASE,
          'Content-Type': 'application/json',
          'X-XSRF-TOKEN': xsrfToken,
          Cookie: cookieString,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      }),
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const json = (await res.json()) as DmpResponse<T>;
    if (json.info && json.info.ok === false) {
      throw new Error(
        `DMP API error: ${json.info.message || json.info.code || 'unknown'} (${path})`,
      );
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
  }
}

// ─── 店铺 API ───

export async function listShopCategories(): Promise<ShopCategory1[]> {
  return apiGet<ShopCategory1[]>(DMP_GW_BASE, '/api/dmp/shop/std/cate', {
    cateModel: 2,
    filterModel: 0,
  });
}

export async function listShopItems(opts: {
  cate1Id?: number;
  cate2Id?: number;
  leafCateId?: number;
  keyword?: string;
  lifeStageCodes?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
  order?: 'asc' | 'desc';
  beginDate?: string;
  endDate?: string;
} = {}): Promise<ShopItemsPage> {
  const endDate = opts.endDate || await resolveEndDate();
  const beginDate = opts.beginDate || (() => {
    const d = new Date(endDate);
    d.setDate(d.getDate() - 180);
    return d.toISOString().split('T')[0];
  })();

  const params: Record<string, string | number> = {
    page: opts.page ?? 1,
    pageSize: opts.pageSize ?? 20,
    type: 1,
    beginDate,
    endDate,
  };
  if (opts.cate1Id) params.cate1Id = opts.cate1Id;
  if (opts.cate2Id) params.cate2Id = opts.cate2Id;
  if (opts.leafCateId) params.leafCateId = opts.leafCateId;
  if (opts.keyword) params.keyword = opts.keyword;
  if (opts.lifeStageCodes) params.lifeStageCodes = opts.lifeStageCodes;
  if (opts.sort) params.sort = opts.sort;
  if (opts.order) params.order = opts.order;
  return apiGet<ShopItemsPage>(DMP_GW_BASE, '/api/goods/shop/item/list', params);
}

// ─── 商品 API ───

export async function getItemInfo(itemId?: string): Promise<ItemInfo> {
  const params: Record<string, string | number> = { scene: 1 };
  if (itemId) params.itemId = itemId;
  return apiGet<ItemInfo>(DMP_GW_BASE, '/api/goods/item/info', params);
}

export async function getItemLabels(itemId: string): Promise<ItemLabelsData> {
  return apiGet<ItemLabelsData>(DMP_GW_BASE, '/api/goods/analysis/label', { itemId });
}

export async function getBenchmarkList(itemId: string): Promise<BenchmarkListData> {
  return apiGet<BenchmarkListData>(DMP_API_BASE, '/api_2/goods/benchmark/list', { itemId });
}

// ─── 元数据 API ───

export async function getLatestDate(sceneCode = 'goodsSpuCompete'): Promise<LatestDateData> {
  return apiGet<LatestDateData>(DMP_API_BASE, '/api_2/latestDay', { sceneCode });
}

/** 缓存最新可用日期（避免每次 API 调用都请求一次） */
let cachedMaxDate: string | null = null;

/**
 * 获取最新可用数据日期（有缓存）。
 * DMP 数据有 T+1 延迟，直接用今天会返回空数据。
 */
export async function resolveEndDate(endDate?: string): Promise<string> {
  if (endDate) return endDate;
  if (cachedMaxDate) return cachedMaxDate;
  try {
    const res = await getLatestDate();
    cachedMaxDate = (res as any).maxDate || (res as any).latestDate || null;
  } catch {
    // fallback: 昨天
  }
  if (!cachedMaxDate) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    cachedMaxDate = d.toISOString().split('T')[0];
  }
  return cachedMaxDate;
}

export async function getDateRange(): Promise<DateRangeData> {
  return apiGet<DateRangeData>(DMP_API_BASE, '/api_2/goods/view/dateRange');
}

// ─── 单品洞察 API ───

export async function getAssetOverview(
  itemId: string,
  endDate: string,
  benchmarkId?: number,
): Promise<AssetOverviewData> {
  const params: Record<string, string | number> = {
    subjectType: 1,
    subjectId: itemId,
    endDate,
  };
  if (benchmarkId) params.benchmarkId = benchmarkId;
  return apiGet<AssetOverviewData>(DMP_GW_BASE, '/api/goods/analysis/overview/v2', params);
}

export async function getGrowDiagnose(
  itemId: string,
  benchmarkId: number,
): Promise<GrowDiagnoseData> {
  return apiGet<GrowDiagnoseData>(DMP_GW_BASE, '/api/goods/analysis/grow/diagnose', {
    itemId,
    benchmarkId,
  });
}

export async function getStrategyDiagnose(
  itemId: string,
  deliverIds: number[] = [163],
  moduleId = '20',
): Promise<StrategyDiagnoseData> {
  return apiPost<StrategyDiagnoseData>(DMP_GW_BASE, '/api/dmp/strategy/diagnose', {
    deliverIds,
    moduleId,
    contextParams: { itemId },
  });
}

// ─── 策略诊断解析 ───

function safeJsonParse<T>(str: string | undefined | null): T | null {
  if (!str) return null;
  try {
    return JSON.parse(str) as T;
  } catch {
    return null;
  }
}

export function parseStrategyDiagnose(raw: StrategyDiagnoseRaw): StrategyDiagnoseParsed | null {
  const first = raw.result?.[0];
  if (!first) return null;

  const moduleValuesStr =
    first.actionData?.moduleValues ||
    first.pidLogDTO?.valueMap?.moduleValues;

  const mod = safeJsonParse<StrategyModuleData>(moduleValuesStr);
  if (!mod?.data?.strategys?.[0]) return null;

  const group = mod.data.strategys[0];
  const firstItem = group.list?.[0];

  let bidType = '';
  let promoScene = '';
  for (const s of group.suggestions ?? []) {
    if (s.title?.includes('出价方式') || s.title?.includes('优化目标')) {
      bidType = s.suggestion ?? '';
    }
    if (s.title?.includes('投放场景')) {
      promoScene = s.suggestion ?? '';
    }
  }

  return {
    deliverId: first.deliverId ?? 0,
    moduleId: first.moduleId ?? 0,
    strategyCenterId: first.strategyCenterId ?? 0,
    bidType,
    promoScene,
    suggestions: group.suggestions ?? [],
    strategyText: firstItem?.text ?? '',
  };
}

// ─── 打爆路径：成功品 API ───

/** 单页请求 */
async function fetchSuccessPage(itemId: string, page: number, cateId?: number): Promise<GrowSuccessItemsData> {
  const params: Record<string, string | number> = {
    itemId,
    pageSize: 10,
    page,
  };
  if (cateId) params.cateId = cateId;
  return apiGet<GrowSuccessItemsData>(DMP_GW_BASE, '/api/goods/grow/define/success/item/list', params);
}

/** 自动翻页直到凑够 maxCount 条（默认 20） */
export async function getGrowSuccessItems(itemId: string, maxCount = 20, cateId?: number): Promise<GrowSuccessItemsData> {
  const first = await fetchSuccessPage(itemId, 1, cateId);
  const list = first.list ?? [];
  const total = first.pager?.total ?? list.length;

  let page = 1;
  while (list.length < maxCount && list.length < total) {
    page++;
    const next = await fetchSuccessPage(itemId, page, cateId);
    const rows = next.list ?? [];
    if (rows.length === 0) break;
    list.push(...rows);
  }

  return { list: list.slice(0, maxCount), pager: { ...first.pager, total } };
}

// ─── 竞争分析 API ───

export async function getCompeteSubjects(
  itemId: string,
  opts: {
    transferType?: number;
    statusId?: number;
    period?: number;
    endDate?: string;
  } = {},
): Promise<CompeteSubjectsData> {
  const endDate = await resolveEndDate(opts.endDate);
  return apiGet<CompeteSubjectsData>(
    DMP_API_BASE,
    '/api_2/goods/view/compete/subject/list',
    {
      subjectType: 1,
      subjectId: itemId,
      endDate,
      period: opts.period ?? 30,
      statusId: opts.statusId ?? 0,
      transferType: opts.transferType ?? 1,
    },
  );
}

export async function getCompeteDiagnose(
  itemId: string,
  benchmarkId: number,
  opts: { period?: number; endDate?: string } = {},
): Promise<CompeteDiagnoseData> {
  const endDate = await resolveEndDate(opts.endDate);
  return apiGet<CompeteDiagnoseData>(DMP_API_BASE, '/api_2/goods/compete/diagnose', {
    itemId,
    benchmarkId,
    period: opts.period ?? 30,
    endDate,
  });
}

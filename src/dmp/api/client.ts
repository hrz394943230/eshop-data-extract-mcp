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
}> {
  const cookie = await getValidCookie('dmp');
  const tbToken = cookie.tokens?.tbToken ?? '';

  if (!cachedCsrfId) {
    // 首次请求：从 loginuserinfo 获取 csrfId
    const params = new URLSearchParams({ bizCode: 'dmp' });
    if (tbToken) params.set('_tb_token_', tbToken);
    const url = `${DMP_API_BASE}/api_2/login/loginuserinfo?${params}`;

    const res = await fetch(url, {
      headers: { ...DMP_HEADERS_BASE, Cookie: cookie.cookieString },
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
  const { cookieString, tbToken, csrfId } = await getDmpAuth();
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
        headers: { ...DMP_HEADERS_BASE, Cookie: cookieString },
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
  const { cookieString, tbToken, csrfId } = await getDmpAuth();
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
} = {}): Promise<ShopItemsPage> {
  const params: Record<string, string | number> = {
    page: opts.page ?? 1,
    pageSize: opts.pageSize ?? 20,
  };
  if (opts.cate1Id) params.cate1Id = opts.cate1Id;
  if (opts.cate2Id) params.cate2Id = opts.cate2Id;
  if (opts.leafCateId) params.leafCateId = opts.leafCateId;
  if (opts.keyword) params.keyword = opts.keyword;
  if (opts.lifeStageCodes) params.lifeStageCodes = opts.lifeStageCodes;
  return apiGet<ShopItemsPage>(DMP_GW_BASE, '/api/goods/analysis/item/list', params);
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
  return apiGet<LatestDateData>(DMP_API_BASE, '/api_2/latestDay/dateRange', { sceneCode });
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
  return apiGet<AssetOverviewData>(DMP_API_BASE, '/api_2/goods/view/overview/v2', params);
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

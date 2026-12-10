/**
 * 达摩盘 API 客户端
 *
 * 两个域名：
 *   - DMP_API_BASE (dmp.taobao.com)       → api_2/* 端点
 *   - DMP_GW_BASE  (dmp.advgateway.taobao.com) → api/* 端点
 *
 * 认证：Cookie + _tb_token_ + csrfId（从 loginuserinfo 动态获取）
 */

import {
  DMP_API_BASE,
  DMP_GW_BASE,
} from '../config.js';
import { cdpDmpGet, cdpDmpPost } from './cdp-proxy.js';
import { fetchDmpPage } from './cdp-session.js';
import { projectShopCategories, projectShopItemsPage } from './shop-projection.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import { assertDmpReportScopeId, readDmpReportDate, readSpuReportId } from './report-values.js';
import type {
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

export function apiGet<T>(
  base: string,
  path: string,
  extraParams: Record<string, string | number> = {},
): Promise<T> {
  return cdpDmpGet<T>(base, path, extraParams);
}

export function apiPost<T>(
  base: string,
  path: string,
  body: Record<string, unknown>,
  extraParams: Record<string, string | number> = {},
): Promise<T> {
  return cdpDmpPost<T>(base, path, body, extraParams);
}

// ─── 店铺 API ───

function getReportLatestDate(base: string, path: string): Promise<[reported: unknown, iso: unknown]> {
  return fetchDmpPage({ base, path, method: 'GET',
    projectData(data) {
      const reported = data && typeof data === 'object' && 'maxDate' in data ? data.maxDate : null;
      const date = typeof reported === 'string' ? reported : Number.isSafeInteger(reported) ? String(reported) : null;
      const iso = date?.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') ?? null;
      return [date, iso];
    },
  });
}

export function getShopOverviewLatestDate() {
  return getReportLatestDate(DMP_GW_BASE, '/api/goods/shop/dateRange');
}

export function getShopLeafCategoryLatestDate() {
  return getReportLatestDate(DMP_API_BASE, '/api_2/goods/line/dateRange');
}

const shopOverviewFields = [
  'itemCount', 'gmv', 'ipv', 'paidCvr', 'itemCountGrowthRate', 'gmvGrowthRate', 'ipvGrowthRate', 'paidCvrGrowthRate',
  'newCount', 'newGmvContriRate', 'potentialCount', 'potentialGmvContriRate',
  'hotCount', 'hotGmvContriRate', 'tailCount', 'tailGmvContriRate',
] as const;

type ShopOverviewData = [empty: boolean, metrics: Record<string, unknown>] | null;

function assertShopReportScope(report: Record<string, unknown>, endDate: string, period: number, storeId?: string) {
  if (storeId !== undefined) {
    const expectedStoreId = readSpuReportId(storeId) ?? storeId;
    assertDmpReportScopeId(report.shopId, expectedStoreId);
    assertDmpReportScopeId(report.storeId, expectedStoreId);
  }
  if ((report.endDate != null && String(report.endDate).replaceAll('-', '') !== endDate.replaceAll('-', '')) ||
      (report.period != null && String(report.period) !== String(period))) throw new CdpPageError('REPORT_FILTER_INVALID');
}

export function getShopOverview(endDate: string, period: number, storeId: string, peer = false): Promise<ShopOverviewData> {
  return fetchDmpPage({ base: DMP_GW_BASE, path: '/api/goods/shop/v3/overview', method: 'GET',
    params: { endDate, period, benchmark: peer ? 1 : 0 },
    projectData(data): ShopOverviewData {
      if (data === null) return null;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
      const report = data as Record<string, unknown>;
      assertShopReportScope(report, endDate, period, peer ? undefined : storeId);
      // Select the displayed peer value before filtering credentials, so a redaction cannot trigger a fallback to the exact value.
      const metrics = peer ? { itemCount: report.itemCount, ipv: report.generalizedIpv ?? report.ipv,
        paidCvr: report.generalizedPaidCvr ?? report.paidCvr }
        : Object.fromEntries(shopOverviewFields.map(key => [key, report[key]]));
      return [Object.keys(report).length === 0, metrics];
    },
  });
}

export function getShopLeafCategoryPage(params: {
  endDate: string;
  period: number;
  page: number;
  pageSize: number;
  orderIndicator?: string;
  orderType?: 'asc' | 'desc';
}, storeId: string): Promise<[list: unknown[] | null, total: number | null]> {
  return fetchDmpPage({ base: DMP_GW_BASE, path: '/api/goods/cate/list', method: 'GET', params,
    projectData(data) {
      if (data === null) return [null, null];
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
      const report = data as Record<string, unknown>;
      const { list = null, pager = null } = report;
      if (list !== null && !Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
      if (pager !== null && (typeof pager !== 'object' || Array.isArray(pager))) throw new CdpPageError('PAGE_READ_FAILED');
      const pageEchoes = pager ? [report, pager as Record<string, unknown>] : [report];
      const expected = { page: params.page, currentPage: params.page, pageSize: params.pageSize,
        orderIndicator: params.orderIndicator, orderType: params.orderType };
      for (const echo of pageEchoes) {
        assertShopReportScope(echo, params.endDate, params.period, storeId);
        for (const [key, value] of Object.entries(expected)) {
          if (value !== undefined && echo[key] != null && String(echo[key]) !== String(value)) {
            throw new CdpPageError('REPORT_FILTER_INVALID');
          }
        }
      }
      const total = pager && 'total' in pager ? pager.total : null;
      if (total !== null && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0)) {
        throw new CdpPageError('PAGE_READ_FAILED');
      }
      return [list, total];
    },
  });
}

type LeafCategoryScope = { cateId: string; endDate: string; period: number };

function assertLeafCategoryScope(report: Record<string, unknown>, scope: LeafCategoryScope, storeId: string) {
  const expectedCategory = readSpuReportId(scope.cateId) ?? scope.cateId;
  for (const value of [report.cateId, report.leafCateId, report.categoryId]) assertDmpReportScopeId(value, expectedCategory);
  assertShopReportScope(report, scope.endDate, scope.period, storeId);
}

export function getLeafCategoryOverview(scope: LeafCategoryScope, storeId: string): Promise<ShopOverviewData> {
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/goods/cate/overview', method: 'GET', params: scope,
    projectData(data): ShopOverviewData {
      if (data === null) return null;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
      const report = data as Record<string, unknown>;
      assertLeafCategoryScope(report, scope, storeId);
      return [Object.keys(report).length === 0, report];
    },
  });
}

export function getLeafCategoryPriceBands(categoryId: string): Promise<unknown> {
  return apiGet(DMP_API_BASE, '/api_2/goods/shop/cate/priceLevel', { leafCateId: categoryId });
}

export function getLeafCategoryGrowthStages(scope: LeafCategoryScope, priceLevels: string[], storeId: string): Promise<unknown> {
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/goods/cate/growStage/list', method: 'GET',
    params: { ...scope, priceLevels: priceLevels.join(',') }, includeEmptyParams: true,
    projectData(data) {
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        assertLeafCategoryScope(data as Record<string, unknown>, scope, storeId);
      }
      return data;
    },
  });
}

export function getLeafCategoryPriceTrend(scope: LeafCategoryScope, indicatorType: 1 | 2, storeId: string): Promise<unknown> {
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/goods/cate/priceLevel/trend', method: 'GET',
    params: { leafCateId: scope.cateId, endDate: scope.endDate, period: scope.period, indicatorType },
    projectData(data) {
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const report = data as Record<string, unknown>;
        assertLeafCategoryScope(report, scope, storeId);
        if (report.indicatorType != null && String(report.indicatorType) !== String(indicatorType)) {
          throw new CdpPageError('REPORT_FILTER_INVALID');
        }
      }
      return data;
    },
  });
}

export function getLeafCategoryChannelAnalysis(scope: {
  categoryId: string;
  startDate: string;
  endDate: string;
  attributionModel: 1 | 2;
  attributionDays: 1 | 3 | 7 | 15 | 30;
}): Promise<Array<Record<string, unknown> | null> | null> {
  const fields = ['product', 'cost', 'impression', 'click', 'cart_rate', 'dl_rate', 'roi', 'cart_cost', 'click_cost'];
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/shop/mta/member/value/diff', method: 'GET',
    params: { sceneLevel: 1, diffType: 2, diffValue: scope.categoryId, startDate: scope.startDate, endDate: scope.endDate,
      attrModel: scope.attributionModel, effDays: scope.attributionDays },
    projectData(data) {
      if (data === null) return null;
      if (!Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
      return data.map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
        return Object.fromEntries(fields.map(field => [field, row[field]]));
      });
    },
  });
}

export function listShopCategories(): Promise<ShopCategory1[]>;
export function listShopCategories<T>(projectData: (data: unknown) => T): Promise<T>;
export function listShopCategories<T = ShopCategory1[]>(projectData?: (data: unknown) => T): Promise<T> {
  return fetchDmpPage({ base: DMP_GW_BASE, path: '/api/dmp/shop/std/cate', method: 'GET',
    params: { cateModel: 2, filterModel: 0 }, projectData: projectData ?? (data => projectShopCategories(data) as T) });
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
    const d = new Date(readDmpReportDate(endDate)?.date ?? endDate);
    if (!Number.isFinite(d.getTime())) throw new CdpPageError('REPORT_FILTER_INVALID');
    d.setUTCDate(d.getUTCDate() - 180);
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
  const page = opts.page ?? 1;
  const raw = await apiGet<unknown>(DMP_GW_BASE, '/api/goods/shop/item/list', params);
  const categories = await listShopCategories();
  return projectShopItemsPage(raw, page, categories);
}

// ─── 商品 API ───

export function readDmpItemCard<T>(itemId?: string, expectedItemId?: string, projectData?: (data: unknown) => unknown): Promise<T> {
  const params: Record<string, string | number> = { scene: 1 };
  if (itemId) params.itemId = itemId;
  return fetchDmpPage<T>({ base: DMP_GW_BASE, path: '/api/goods/item/info', method: 'GET', params, expectedItemId,
    projectData(data) {
      const expected = itemId && readSpuReportId(itemId);
      if (expected && data && typeof data === 'object' && !Array.isArray(data)) {
        const row = data as Record<string, unknown>;
        assertDmpReportScopeId(row.id, expected);
        assertDmpReportScopeId(row.itemId, expected);
      }
      return projectData ? projectData(data) : data;
    },
  });
}

export function getItemInfo(itemId?: string): Promise<ItemInfo> {
  return readDmpItemCard(itemId);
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

/** 数据可用日期随店铺会话变化，避免进程级日期缓存跨账号复用。 */
export async function resolveEndDate(endDate?: string): Promise<string> {
  if (endDate) return endDate;
  try {
    const result = await getLatestDate();
    const latest = readDmpReportDate(result) ?? readDmpReportDate(result?.maxDate) ?? readDmpReportDate(result?.latestDate);
    if (latest) return latest.reported;
  } catch (error) {
    if (error instanceof CdpPageError && error.code !== 'PAGE_READ_FAILED') throw error;
  }
  const yesterday = new Date();
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return yesterday.toISOString().split('T')[0];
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

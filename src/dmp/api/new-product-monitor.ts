import { CdpPageError } from '../../cdp/page-errors.js';
import { DMP_API_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';
import { assertDmpReportScopeId } from './spu-asset-flow.js';

type Row = Record<string, unknown>;
type MonitorScope = { storeId: string; endDate: string; period: number };
const basePath = '/api_2/goods/newProduct';
export const newProductMetrics = {
  new_item_count: 'itemCount', paid_amount: 'gmv', cold_start_success_rate: 'coldBootRatio',
  hit_product_rate: 'explodeRatio', ad_spend: 'charge',
} as const;
export const newProductCategoryMetrics = {
  ...newProductMetrics, new_item_share: 'itemCountProportion', paid_amount_share: 'gmvProportion', ad_spend_share: 'chargeProportion',
} as const;
export const newProductGrowthMetrics = {
  new_item_count: 1, paid_amount: 2, detail_page_views: 3, ad_spend: 4,
  add_to_cart_count: 5, favorite_count: 6, favorite_or_cart_rate: 7, paid_conversion_rate: 8,
} as const;
export const newProductGrowthIntervals = { day: '1', month: '2' } as const;

function asRow(value: unknown): Row | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined;
}

function asReport(value: unknown): Row | null {
  if (value == null) return null;
  const row = asRow(value);
  if (!row) throw new CdpPageError('PAGE_READ_FAILED');
  return row;
}

function calendarDay(value: unknown) {
  return (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
}

function assertMonitorScope(row: Row, scope: MonitorScope) {
  assertDmpReportScopeId(row.shopId, scope.storeId);
  assertDmpReportScopeId(row.storeId, scope.storeId);
  if ((row.endDate != null && calendarDay(row.endDate) !== calendarDay(scope.endDate)) ||
      (row.period != null && String(row.period) !== String(scope.period))) throw new CdpPageError('REPORT_FILTER_INVALID');
}

const overviewFields = ['value', 'proportion', 'growthRatio', 'lastYearValue', 'lastYearProportion', 'benchmarkValue', 'benchmarkProportion'] as const;
type OverviewField = typeof overviewFields[number];
type MonitorMetric = keyof typeof newProductMetrics;
type MonitorOverview = { empty: boolean; metrics: Array<{ metric: MonitorMetric; cells: Record<OverviewField, unknown> }> };

export function getNewProductMonitorOverview(scope: MonitorScope) {
  return fetchDmpPage<MonitorOverview | null>({ base: DMP_API_BASE, path: basePath + '/overview', method: 'GET',
    params: { endDate: scope.endDate, period: scope.period },
    projectData(value): MonitorOverview | null {
      const data = asReport(value);
      if (data === null) return null;
      assertMonitorScope(data, scope);
      const fields = Object.entries(newProductMetrics) as [MonitorMetric, string][];
      const metrics = fields.map(([metric, field]) => {
        const row = asReport(data[field]);
        if (row) assertMonitorScope(row, scope);
        const cells = Object.fromEntries(overviewFields.map(key => [key, row?.[key]])) as Record<OverviewField, unknown>;
        return { metric, cells };
      });
      return { empty: Object.keys(data).length === 0, metrics };
    },
  });
}

const sortFields = { new_item_count: 'itemCount', paid_amount: 'gmv', ad_spend: 'charge' } as const;
export type NewProductCategorySort = keyof typeof sortFields;
type CategoryMetric = keyof typeof newProductCategoryMetrics;
interface CategoryRow {
  id: unknown;
  name: unknown;
  metrics: Array<{ metric: CategoryMetric; value: unknown; lastYear: unknown }>;
}
type CategoryPage = { rows: Array<CategoryRow | null> | null; total: number | null };

export function getNewProductMonitorCategoryPage(scope: MonitorScope, page: number, pageSize: number,
  sortBy?: NewProductCategorySort, order?: 'asc' | 'desc') {
  return fetchDmpPage<CategoryPage | null>({ base: DMP_API_BASE, path: basePath + '/cate/list', method: 'GET',
    params: { endDate: scope.endDate, period: scope.period, page, pageSize, orderIndicator: sortBy ? sortFields[sortBy] : undefined, orderType: order },
    projectData(value): CategoryPage | null {
      const data = asReport(value);
      if (data === null) return null;
      assertMonitorScope(data, scope);
      const pager = asReport(data.pager);
      for (const scopeEcho of pager ? [data, pager] : [data]) {
        if ((scopeEcho.page != null && String(scopeEcho.page) !== String(page)) ||
            (scopeEcho.currentPage != null && String(scopeEcho.currentPage) !== String(page)) ||
            (scopeEcho.pageSize != null && String(scopeEcho.pageSize) !== String(pageSize)) ||
            (sortBy && scopeEcho.orderIndicator != null && scopeEcho.orderIndicator !== sortFields[sortBy]) ||
            (order && scopeEcho.orderType != null && scopeEcho.orderType !== order)) {
          throw new CdpPageError('REPORT_FILTER_INVALID');
        }
      }
      const rawTotal = pager?.total;
      const total = typeof rawTotal === 'string' && /^\d+$/.test(rawTotal) ? Number(rawTotal) : rawTotal;
      if (total != null && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0)) {
        throw new CdpPageError('PAGE_READ_FAILED');
      }
      const { list } = data;
      if (list == null) return { rows: null, total: total ?? null };
      if (!Array.isArray(list) || list.length > pageSize ||
          (total != null && list.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)))) {
        throw new CdpPageError('PAGE_READ_FAILED');
      }
      const fields = Object.entries(newProductCategoryMetrics) as [CategoryMetric, string][];
      const rows = list.map(raw => {
        const row = asRow(raw);
        if (!row) return null;
        assertMonitorScope(row, scope);
        return { id: row.cateId, name: row.cateName,
          metrics: fields.map(([metric, field]) => ({ metric, value: row[field], lastYear: row[field + 'LastYear'] })) };
      });
      return { rows, total: total ?? null };
    },
  });
}

type Insights = Array<{ id: unknown; tips: unknown } | null>;

export function showsNewProductGrowthPeers(metric: keyof typeof newProductGrowthMetrics) {
  return ![2, 3, 4].includes(newProductGrowthMetrics[metric]);
}

type TrendPoint = { label: unknown; value: unknown; lastYear: unknown; peer: unknown; peerLastYear: unknown };

export function getNewProductGrowthTrend(storeId: string, metric: keyof typeof newProductGrowthMetrics, interval: keyof typeof newProductGrowthIntervals) {
  const indicatorType = newProductGrowthMetrics[metric];
  const timeModel = newProductGrowthIntervals[interval];
  const includePeers = showsNewProductGrowthPeers(metric);
  function checkScope(row: Row) {
    assertDmpReportScopeId(row.shopId, storeId);
    assertDmpReportScopeId(row.storeId, storeId);
    if ((row.indicatorType != null && String(row.indicatorType) !== String(indicatorType)) ||
        (row.timeModel != null && String(row.timeModel) !== timeModel)) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  return fetchDmpPage<Array<TrendPoint | null> | null>({ base: DMP_API_BASE, path: basePath + '/grow/line', method: 'GET',
    params: { indicatorType, timeModel },
    projectData(value) {
      const data = asReport(value);
      if (!data) return null;
      checkScope(data);
      const { list } = data;
      if (list == null) return null;
      if (!Array.isArray(list) || list.length > 1000) throw new CdpPageError('PAGE_READ_FAILED');
      return list.map(raw => {
        const row = asRow(raw);
        if (!row) return null;
        checkScope(row);
        return { label: row.logdate, value: row.value, lastYear: row.lastYearValue,
          peer: includePeers ? row.benchmarkValue : null, peerLastYear: includePeers ? row.benchmarkLastYeayValue : null };
      });
    },
  });
}

export function getNewProductGrowthInsights(storeId: string) {
  return fetchDmpPage<Insights | null>({ base: DMP_API_BASE, path: basePath + '/grow/interpret', method: 'GET',
    projectData(value): Insights | null {
      if (value == null) return null;
      if (!Array.isArray(value) || value.length > 500) throw new CdpPageError('PAGE_READ_FAILED');
      return value.map(raw => {
        const row = asRow(raw);
        if (!row) return null;
        assertDmpReportScopeId(row.shopId, storeId);
        assertDmpReportScopeId(row.storeId, storeId);
        return { id: row.cateId, tips: row.tips };
      });
    },
  });
}

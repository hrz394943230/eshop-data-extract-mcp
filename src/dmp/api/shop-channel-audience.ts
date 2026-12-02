import { CdpPageError } from '../../cdp/page-errors.js';
import { DMP_API_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';
import { assertDmpReportScopeId, readSpuReportId } from './spu-asset-flow.js';

type WireRow = Record<string, unknown>;
export type ShopChannelAudienceScope = { storeId: string; categoryId: string; period: 7 | 30 };
const strategyPath = '/api_2/channelStrategy';

function object(value: unknown): WireRow | null {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  return value as WireRow;
}

function list(value: unknown): unknown[] | null {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length > 1000) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function assertShop(row: WireRow, storeId: string) {
  assertDmpReportScopeId(row.shopId, storeId);
  assertDmpReportScopeId(row.storeId, storeId);
}

export function readDmpChannelCode(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && /^-?[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(text) ? text : null;
}

function assertScope(row: WireRow, scope: ShopChannelAudienceScope) {
  assertShop(row, scope.storeId);
  if (row.period != null && String(row.period) !== String(scope.period)) throw new CdpPageError('REPORT_FILTER_INVALID');
  for (const candidate of [row.cateId, row.categoryId]) {
    if (candidate == null) continue;
    const observed = String(candidate) === '-1' ? '-1' : readSpuReportId(candidate);
    if (observed !== scope.categoryId) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
}

function params(scope: ShopChannelAudienceScope) {
  return { cateId: scope.categoryId, period: scope.period };
}

type Category = { firstId: unknown; firstName: unknown; secondId: unknown; secondName: unknown };
export function getShopChannelAudienceCategories(storeId: string) {
  return fetchDmpPage<Array<Category | null> | null>({ base: DMP_API_BASE, path: '/api_2/shop/std/cate', method: 'GET', params: { cateModel: 1 },
    projectData(value) {
      return list(value)?.map(raw => {
        const row = object(raw);
        if (row === null) return null;
        assertShop(row, storeId);
        return { firstId: row.cate1Id, firstName: row.cate1Name, secondId: row.cate2Id, secondName: row.cate2Name };
      }) ?? null;
    },
  });
}

type Overview = { code: unknown; name: unknown; tips: unknown; value: unknown };
export function getShopChannelAudienceOverview(scope: ShopChannelAudienceScope) {
  return fetchDmpPage<Array<Overview | null> | null>({ base: DMP_API_BASE, path: strategyPath + '/overview', method: 'GET', params: params(scope),
    projectData(value) {
      const report = object(value);
      if (!report) return null;
      assertScope(report, scope);
      return list(report.list)?.map(raw => {
        const row = object(raw);
        if (!row) return null;
        assertScope(row, scope);
        return { code: row.key, name: row.name, tips: row.tips, value: row.value };
      }) ?? null;
    },
  });
}

type DistributionRow = { id: unknown; name: unknown; tips: unknown; indicator: Overview | null; conversion: Overview | null };
function projectMetric(row: WireRow | null): Overview | null {
  return row && { code: row.key, name: row.name, tips: row.tips, value: row.value };
}

export function getShopChannelAudienceDistribution(scope: ShopChannelAudienceScope, indicator: string, channelId: string) {
  return fetchDmpPage<{ description: unknown; rows: Array<DistributionRow | null> | null } | null>({
    base: DMP_API_BASE, path: strategyPath + '/distribution', method: 'GET', params: { ...params(scope), indicator, channelId },
    projectData(value) {
      const report = object(value);
      if (!report) return null;
      assertScope(report, scope);
      if ((report.channelId != null && readDmpChannelCode(report.channelId) !== channelId) ||
          (report.indicatorKey != null && readDmpChannelCode(report.indicatorKey) !== indicator)) {
        throw new CdpPageError('REPORT_FILTER_INVALID');
      }
      const rows = list(report.list)?.map(raw => {
        const row = object(raw);
        if (!row) return null;
        assertScope(row, scope);
        if (row.parentChannelId != null && readDmpChannelCode(row.parentChannelId) !== channelId) {
          throw new CdpPageError('REPORT_FILTER_INVALID');
        }
        return { id: row.id, name: row.name, tips: row.tips, indicator: projectMetric(object(row.indicator)), conversion: projectMetric(object(row.conversion)) };
      }) ?? null;
      return { description: report.desc, rows };
    },
  });
}

type FunnelRow = { code: unknown; name: unknown; value: unknown; peerValue: unknown; portionName: unknown; portion: unknown; peerPortion: unknown };
type Funnel = { rows: Array<FunnelRow | null> | null; optimization: { channel: unknown; reachedUnconverted: unknown } | null };

export function getShopChannelAudienceFunnel(scope: ShopChannelAudienceScope, channelId: string, includePeer: boolean) {
  return fetchDmpPage<Funnel | null>({ base: DMP_API_BASE, path: strategyPath + '/funnel', method: 'GET',
    params: { ...params(scope), channelId, needPeer: String(includePeer) },
    projectData(value) {
      const report = object(value);
      if (!report) return null;
      assertScope(report, scope);
      if ((report.channelId != null && readDmpChannelCode(report.channelId) !== channelId) ||
          (report.needPeer != null && String(report.needPeer) !== String(includePeer))) throw new CdpPageError('REPORT_FILTER_INVALID');
      const rows = list(report.list)?.map(raw => {
        const row = object(raw);
        if (!row) return null;
        assertScope(row, scope);
        if (row.channelId != null && readDmpChannelCode(row.channelId) !== channelId) throw new CdpPageError('REPORT_FILTER_INVALID');
        return { code: row.key, name: row.name, value: row.value, peerValue: includePeer ? row.peerValue : undefined,
          portionName: row.portionName, portion: row.portion, peerPortion: includePeer ? row.peerPortion : undefined };
      }) ?? null;
      const optimization = object(report.deliverOptimization);
      if (optimization) assertScope(optimization, scope);
      return { rows, optimization: optimization && { channel: optimization.analysisChannel, reachedUnconverted: optimization.reachUndealUv } };
    },
  });
}

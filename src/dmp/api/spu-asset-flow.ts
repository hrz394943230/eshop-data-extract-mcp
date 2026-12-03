import { CdpPageError, isCdpPermissionDenied } from '../../cdp/page-errors.js';
import { reportDayLabel } from '../../cdp/report-period.js';
import { DMP_API_BASE, DMP_GW_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';
import { fetchAssetTransferOverview, fetchAssetTransferChannels, fetchAssetTransferSubjects } from './asset-transfer.js';
import { assertDmpReportScopeId, readDmpReportDate, readSpuReportId } from './report-values.js';

export { assertDmpReportScopeId, readSpuReportId } from './report-values.js';

const spuPath = '/api_2/goods/spu';

function reportObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function reportEnvelope(value: unknown) {
  const data = reportObject(value);
  if (!data && value !== null) throw new CdpPageError('PAGE_READ_FAILED');
  return data;
}

function reportList(value: unknown): unknown[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function envelopeList(value: unknown) {
  return reportList(reportEnvelope(value)?.list);
}

function readSpuDate(value: unknown) {
  const date = readDmpReportDate(value);
  if (!date) throw new CdpPageError('PAGE_READ_FAILED');
  return date;
}

async function getSpuDateRange(base: string, path: string, params?: Record<string, string>) {
  const [rawMin, rawMax, hasMinimum] = await fetchDmpPage<[unknown, unknown, boolean]>({
    base, path, method: 'GET', params,
    projectData: data => {
      const report = reportEnvelope(data);
      const min = report?.minDate ?? null;
      const max = readSpuDate(report?.maxDate).reported;
      return [min === null ? null : readSpuDate(min).reported, max, min !== null];
    },
  });
  const minimum = hasMinimum ? readSpuDate(rawMin).date : null;
  const maximum = readSpuDate(rawMax);
  if (minimum !== null && minimum > maximum.date) throw new CdpPageError('PAGE_READ_FAILED');
  return { start: minimum, end: maximum };
}

function getSpuDates(sceneCode: 'goodsSpu' | 'goodsSpuCompete') {
  return getSpuDateRange(DMP_API_BASE, '/api_2/latestDay/dateRange', { sceneCode });
}

export function getSpuItemsDates() {
  return getSpuDateRange(DMP_GW_BASE, '/api/goods/shop/dateRange');
}

export function resolveSpuReportDate({ start, end }: Awaited<ReturnType<typeof getSpuDateRange>>, requested?: string) {
  if (requested && (requested > end.date || (start !== null && requested < start))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  return { endDate: requested ?? end.date, wireEndDate: requested ?? end.reported,
    endDateSource: requested ? 'requested' as const : 'platform' as const };
}

function assertSpuIdentity(data: Record<string, unknown> | null, expected: string): asserts data is Record<string, unknown> {
  if (!data || readSpuReportId(data.id) !== expected ||
      (Object.hasOwn(data, 'spuId') && readSpuReportId(data.spuId) !== expected)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
}

export async function getSpuSubject(spuId: string) {
  const id = readSpuReportId(spuId);
  if (!id) throw new CdpPageError('REPORT_FILTER_INVALID');
  const identityDates = await getSpuDates('goodsSpu');
  const info = await fetchDmpPage<Record<string, unknown>>({
    base: DMP_API_BASE, path: spuPath + '/info', method: 'GET', params: { id, endDate: identityDates.end.reported },
    projectData(data) {
      const row = reportObject(data);
      assertSpuIdentity(row, id);
      return { id: row.id, ...(Object.hasOwn(row, 'spuId') ? { spuId: row.spuId } : {}),
        name: row.name, cateName: row.cateName, cateId: readSpuReportId(row.cateId) ? row.cateId : null };
    },
  });
  assertSpuIdentity(info, id);
  return { id, name: info.name, category: info.cateName, categoryId: readSpuReportId(info.cateId), identityDates };
}

export async function getSpuAssetFlowSubject(spuId: string) {
  const subject = await getSpuSubject(spuId);
  return { ...subject, flowDates: await getSpuDates('goodsSpuCompete') };
}

type SpuRow = Record<string, unknown> | null;
function selectFields(row: unknown, fields: readonly string[]): SpuRow {
  const source = reportObject(row);
  return source && Object.fromEntries(fields.map(field => [field, source[field]]));
}

function selectIdentifiedFields(row: unknown, field: string, fields: readonly string[]): SpuRow {
  const result = selectFields(row, [field, ...fields]);
  return result && { ...result, [field]: readSpuReportId(result[field]) ? result[field] : null };
}

function readSpuListTotal(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const total = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) throw new CdpPageError('PAGE_READ_FAILED');
  return total;
}

function assertSpuSubjectEcho(report: SpuRow, expectedId: string) {
  assertDmpReportScopeId(report?.spuId, expectedId);
  assertDmpReportScopeId(report?.subjectId, expectedId);
}

function fetchSpuList<Row>(path: string, params: Record<string, string | number | undefined>, projectRow: (row: unknown) => Row) {
  return fetchDmpPage<{ list: Row[] | null; total: number | null }>({
    base: DMP_API_BASE, path: spuPath + path, method: 'GET', params,
    projectData(data) {
      const report = reportEnvelope(data);
      const pager = reportEnvelope(report?.pager ?? null);
      const { spuId, page, pageSize, endDate, period, orderIndicator, orderType } = params;
      const fields = { page, currentPage: page, pageSize, period, orderIndicator, orderType };
      for (const echo of [report, pager]) {
        if (!echo) continue;
        if (typeof spuId === 'string') assertSpuSubjectEcho(echo, spuId);
        if (typeof endDate === 'string' && echo.endDate != null && readSpuDate(echo.endDate).date !== readSpuDate(endDate).date) {
          throw new CdpPageError('REPORT_FILTER_INVALID');
        }
        for (const [key, expected] of Object.entries(fields)) {
          if (expected !== undefined && echo[key] != null && String(echo[key]) !== String(expected)) {
            throw new CdpPageError('REPORT_FILTER_INVALID');
          }
        }
      }
      return { list: reportList(report?.list)?.map(projectRow) ?? null, total: readSpuListTotal(pager?.total) };
    },
  });
}

export function listShopSpus(params: {
  page: number; pageSize: number; keyword?: string; cate1Id?: string; cate2Id?: string; leafCateId?: string;
}) {
  return fetchSpuList('/list', params, row => selectIdentifiedFields(row, 'id', ['name', 'cateName']));
}

export function readSpuAssetSection<T>(read: () => Promise<T>) {
  return read().then(data => ({ data, permissionDenied: false } as const)).catch(error => {
    if (!isCdpPermissionDenied(error)) throw error;
    return { data: null, permissionDenied: true } as const;
  });
}

export function getSpuAssetBenchmarks({ id: spuId, categoryId }: Pick<Awaited<ReturnType<typeof getSpuSubject>>, 'id' | 'categoryId'>) {
  return readSpuAssetSection(() => fetchDmpPage<SpuRow[] | null>({
    base: DMP_API_BASE, path: spuPath + '/benchmark/list', method: 'GET', params: { spuId },
    projectData(data) {
      const report = reportEnvelope(data);
      assertDmpReportScopeId(report?.spuId, spuId);
      if (categoryId) assertDmpReportScopeId(report?.cateId, categoryId);
      return reportList(report?.list)?.map(row => {
        if (categoryId) assertDmpReportScopeId(reportObject(row)?.cateId, categoryId);
        return selectIdentifiedFields(row, 'benchmarkId', ['benchmarkName']);
      }) ?? null;
    },
  }));
}

export type SpuAssetFlowSubject = Awaited<ReturnType<typeof getSpuAssetFlowSubject>>;

export function spuAssetFlowRequest(subject: SpuAssetFlowSubject, period: number, endDate?: string) {
  const reportDate = resolveSpuReportDate(subject.flowDates, endDate);
  return {
    scope: { subjectType: 2 as const, subjectId: subject.id, period, endDate: reportDate.wireEndDate },
    endDate: reportDate.endDate, endDateSource: reportDate.endDateSource,
  };
}

type SpuFlowScope = ReturnType<typeof spuAssetFlowRequest>['scope'];
const overviewValues = ['inflowUv', 'inflowUvRate', 'outflowUv', 'outflowUvRate', 'deepenUv', 'deepenRate'];
const channelValues = ['viewUv', 'v1Uv', 'v2Uv', 'iUv', 'eUv'];

export function getSpuAssetFlowOverview(scope: SpuFlowScope, benchmarkId?: string) {
  return readSpuAssetSection(() => fetchAssetTransferOverview({ ...scope, benchmarkId },
    data => envelopeList(data)?.map(row => selectFields(row, ['statusId', 'statusName', ...overviewValues])) ?? null));
}

type RawChannel = { path: SpuRow[]; measures: SpuRow };

function flattenChannels(data: unknown): RawChannel[] | null {
  const list = envelopeList(data);
  if (!list) return null;
  const rows: RawChannel[] = [];
  function visit(level: unknown[], ancestors: SpuRow[]) {
    for (const entry of level) {
      const path = [...ancestors, selectFields(entry, ['key', 'name'])];
      rows.push({ path, measures: selectFields(entry, channelValues) });
      const children = reportList(reportObject(entry)?.subChannelList);
      if (children) visit(children, path);
    }
  }
  visit(list, []);
  return rows;
}

export function getSpuAssetTransferChannels(scope: SpuFlowScope, transferType: 1 | 2 | 3, benchmarkId?: string) {
  return readSpuAssetSection(() => fetchAssetTransferChannels({ ...scope, transferType, benchmarkId }, flattenChannels));
}

export function getSpuPeerAssetTransfers(scope: SpuFlowScope, transferType: 1 | 2, statusId: number) {
  return readSpuAssetSection(() => fetchAssetTransferSubjects({ ...scope, transferType, statusId },
    data => envelopeList(data)?.map(row => selectIdentifiedFields(row, 'subjectId', ['name', ...channelValues])) ?? null));
}

export function getSpuAssetDistribution(spuId: string, endDate: string, benchmarkId?: string) {
  const scope = { subjectId: spuId, endDate, benchmarkId };
  return readSpuAssetSection(() => fetchDmpPage<SpuRow[] | null>({
    base: DMP_API_BASE, path: '/api_2/goods/view/overview/v2', method: 'GET',
    params: { ...scope, subjectType: 2 },
    projectData(data) {
      const report = reportEnvelope(data);
      assertSpuAssetScope(report, scope);
      return reportList(report?.list)?.map(row => {
        const fields = selectFields(row, ['statusId', 'statusName', 'laminationKey', 'laminationName', 'uv', 'arpu', 'cateArpu',
          ...(benchmarkId === undefined ? ['uvGrowthRate'] : [])]);
        if (!fields) return null;
        const statusId = fields.statusId;
        return { ...fields, statusId: statusId === 0 || statusId === '0' ? '0' : readSpuReportId(statusId) };
      }) ?? null;
    },
  }));
}

type SpuAssetChartScope = { subjectId: string; endDate: string; statusId: number; benchmarkId?: string };
type SpuAssetScope = Omit<SpuAssetChartScope, 'statusId'> & { statusId?: number; beginDate?: string; channelId?: string };

function assertSpuAssetScope(report: SpuRow | null, scope: SpuAssetScope) {
  if (!report) return;
  assertSpuSubjectEcho(report, scope.subjectId);
  if (report.subjectType != null && String(report.subjectType) !== '2') throw new CdpPageError('REPORT_FILTER_INVALID');
  if (report.benchmarkId != null && (scope.benchmarkId === undefined
    ? report.benchmarkId !== 0 && report.benchmarkId !== '0' && report.benchmarkId !== ''
    : !readSpuReportId(report.benchmarkId) || String(report.benchmarkId) !== scope.benchmarkId)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  for (const field of ['endDate', 'beginDate'] as const) {
    const requested = scope[field];
    if (requested !== undefined && report[field] != null && readSpuDate(report[field]).date !== readSpuDate(requested).date) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
  }
  for (const field of ['statusId', 'channelId'] as const) {
    if (scope[field] !== undefined && report[field] != null && String(report[field]) !== String(scope[field])) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
  }
}

function fetchSpuAssetChart<Row>(
  route: 'trend/v2' | 'distribution', scope: SpuAssetChartScope & Record<string, string | number | undefined>,
  projectRow: (value: unknown) => Row,
) {
  return readSpuAssetSection(() => fetchDmpPage<{ rows: Row[] | null; title: unknown }>({
    base: DMP_API_BASE, path: '/api_2/goods/view/' + route, method: 'GET',
    params: { ...scope, subjectType: 2 },
    projectData(data) {
      const report = reportEnvelope(data);
      assertSpuAssetScope(report, scope);
      return { rows: reportList(report?.list)?.map(projectRow) ?? null, title: report?.title ?? null };
    },
  }));
}

export function getSpuAssetTrend(scope: SpuAssetChartScope & { beginDate: string }) {
  return fetchSpuAssetChart('trend/v2', scope, value => {
    const row = reportObject(value);
    const date = Number.isSafeInteger(row?.date) ? String(row?.date) : row?.date;
    return row && reportDayLabel.safeParse(date).success
      ? { date, uv: row.uv, benchmarkUv: scope.benchmarkId === undefined ? null : row.benchmarkUv } : null;
  });
}

export const spuTouchpointId = /^(?!0+$)[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export function readSpuTouchpointId(value: unknown): string | null {
  const id = Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && spuTouchpointId.test(id) ? id : null;
}

export function getSpuActiveTouchpoints(scope: SpuAssetChartScope & { channelId: string }) {
  return fetchSpuAssetChart('distribution', scope, value => {
    const row = reportObject(value);
    return row && { channelId: readSpuTouchpointId(row.channelId), channelName: row.channelName,
      uv: row.uv, benchmarkUv: scope.benchmarkId === undefined ? null : row.benchmarkUv };
  });
}

export function getSpuAudienceOpportunity(spuId: string) {
  return readSpuAssetSection(() => fetchDmpPage<{
    empty: boolean; total?: unknown; peerSimilarItems?: unknown; sameBrand?: unknown; lapsedBuyers?: unknown;
  } | null>({
    base: DMP_API_BASE, path: spuPath + '/crowd/overview', method: 'GET', params: { id: spuId },
    projectData(data) {
      const report = reportEnvelope(data);
      assertSpuSubjectEcho(report, spuId);
      return report && {
        empty: Object.keys(report).length === 0,
        total: report.opportunityCrowdCoverage,
        peerSimilarItems: report.peerSimilarItemCrowdCoverage,
        sameBrand: report.brandCrowdCoverage,
        lapsedBuyers: report.notPurchaseRecentlyCrowdCoverage,
      };
    },
  }));
}

export const spuItemIndicatorKey = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

function selectIndicator(row: unknown, fields: readonly string[]) {
  const record = selectFields(row, ['key', ...fields]);
  return record && typeof record.key === 'string' && spuItemIndicatorKey.test(record.key) ? record : null;
}

export function getSpuItemIndicators() {
  return readSpuAssetSection(() => fetchDmpPage<SpuRow[] | null>({
    base: DMP_GW_BASE, path: '/api/goods/shop/item/indicators', method: 'GET', params: { type: 1 },
    projectData: data => reportList(data)?.map(row => {
      const indicator = selectIndicator(row, ['name', 'parentKey', 'valueType', 'default', 'sortable', 'tips']);
      if (!indicator) return null;
      const { default: visible, sortable, valueType } = indicator;
      return { ...indicator, default: visible === true || visible === 1 || visible === '1',
        sortable: sortable === true || sortable === 1 || sortable === '1',
        valueType: valueType === '0' || valueType === '1' || valueType === '2' ? Number(valueType) : valueType };
    }) ?? null,
  }));
}

export function readSpuReportDays(value: unknown, minimum = 0) {
  const days = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  return typeof days === 'number' && Number.isSafeInteger(days) && days >= minimum ? days : null;
}

function selectLinkedItemDays(value: unknown, minimum: number) {
  const days = readSpuReportDays(value, minimum);
  return days !== null && typeof value === 'string' ? value : days;
}

function projectLinkedItem(row: unknown, spuId: string) {
  const item = reportObject(row);
  const id = readSpuReportId(item?.id);
  if (!item || !id || (item.itemId != null && readSpuReportId(item.itemId) !== id)) return null;
  if (item.spuId != null && readSpuReportId(item.spuId) !== spuId) throw new CdpPageError('PAGE_READ_FAILED');
  return {
    id: item.id, name: item.name, reservePrice: item.reservePrice, lifeCycleDiffWithAvg: item.lifeCycleDiffWithAvg,
    onlineDays: selectLinkedItemDays(item.onlineDays, -1),
    lifeCycleDays: selectLinkedItemDays(item.lifeCycleDays, 0),
    itemLabels: item.itemLabels == null ? null : reportList(item.itemLabels)?.filter(label => typeof label === 'string'),
    lifeCycleList: reportList(item.lifeCycleList)?.map(entry => selectFields(entry, ['type', 'lifeCycleDesc'])) ?? null,
    indicators: reportList(item.indicators)?.map(entry => selectIndicator(entry, ['value', 'growthRate'])) ?? null,
  };
}

export type SpuLinkedItemRow = ReturnType<typeof projectLinkedItem>;

export function listSpuItems(params: {
  spuId: string; page: number; pageSize: number; endDate: string; period: number; keyword?: string;
  orderIndicator?: string; orderType?: 'asc' | 'desc';
}) {
  return readSpuAssetSection(() => fetchSpuList('/item/list', params, row => projectLinkedItem(row, params.spuId)));
}

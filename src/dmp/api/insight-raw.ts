import { z } from 'zod';
import { DMP_API_BASE, DMP_GW_BASE } from '../config.js';
import { CdpPageError, isCdpSessionFailure } from '../../cdp/page-errors.js';
import { cdpDmpGet, cdpDmpPost } from './cdp-proxy.js';
import { readDmpItemCard } from './client.js';
import { fetchDmpPage, getDmpReportIdentity, withDmpReportPage } from './cdp-session.js';
import { fetchAssetTransferOverview, fetchAssetTransferChannels, fetchAssetTransferSubjects } from './asset-transfer.js';
import { assertDmpReportScopeId, readDmpReportFlag, readSpuReportId } from './report-values.js';
import type { CompeteSubjectsData } from './types.js';
import { getLeafAudienceSelection } from './leaf-audience.js';

type JsonObject = Record<string, unknown>;
type InsightBenchmarkId = string | number;
type InsightBenchmarkOption = { id: InsightBenchmarkId; disabled: boolean };

export interface InsightDateParams {
  itemId: string;
  benchmarkId?: InsightBenchmarkId;
  endDate?: string;
  period?: number;
}

export interface InsightReportParams extends InsightDateParams {
  startDate?: string;
  page?: number;
  pageSize?: number;
  sceneId?: string;
  keyword?: string;
}

function compactParams(params: Record<string, string | number | undefined>) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ) as Record<string, string | number>;
}

function toYmd(date: Date): string {
  return date.toISOString().split('T')[0];
}

function normalizeDate(date: string): string {
  return date.replaceAll('-', '');
}

function projectItemReport(itemId: string | number, filters: JsonObject, checkRows = false) {
  const expectedId = readSpuReportId(itemId) ?? String(itemId);
  const scopeFields = ['channelId', 'channelMode', 'channelType', 'subjectType', 'period', 'benchmarkId', 'statusId',
    'page', 'pageSize', 'type', 'recommendType', 'deliverType', 'diffType', 'sceneLevel', 'effDays', 'attrModel'] as const;
  function checkScope(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const report = value as JsonObject;
    assertDmpReportScopeId(report.itemId, expectedId);
    assertDmpReportScopeId(report.subjectId, expectedId);
    for (const field of scopeFields) {
      if (filters[field] !== undefined && report[field] != null && String(report[field]) !== String(filters[field])) {
        throw new CdpPageError('REPORT_FILTER_INVALID');
      }
    }
    if (filters.page !== undefined && report.currentPage != null && String(report.currentPage) !== String(filters.page)) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
    for (const field of ['startDate', 'beginDate', 'endDate'] as const) {
      if (typeof filters[field] === 'string' && report[field] != null && normalizeDate(String(report[field])) !== normalizeDate(filters[field])) {
        throw new CdpPageError('REPORT_FILTER_INVALID');
      }
    }
  }
  return (data: unknown) => {
    checkScope(data);
    const report = data as JsonObject | null;
    if (filters.page !== undefined) checkScope(report?.pager);
    if (checkRows) {
      const list = Array.isArray(data) ? data : report?.list;
      if (Array.isArray(list)) for (const row of list) checkScope(row);
    }
    return data;
  };
}

function fetchItemReport(base: string, path: string, params: Record<string, string | number | undefined>, checkRows = false) {
  const itemId = params.itemId ?? params.subjectId ?? params.diffValue;
  if (itemId === undefined) throw new CdpPageError('REPORT_FILTER_INVALID');
  return fetchDmpPage<unknown>({ base, path, method: 'GET', params, projectData: projectItemReport(itemId, params, checkRows) });
}

function defaultStartDate(endDate: string, period = 30): string {
  const d = new Date(endDate);
  d.setUTCDate(d.getUTCDate() - Math.max(1, period) + 1);
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) {
    throw new Error('分析周期超出可查询的公历日期范围');
  }
  return toYmd(d);
}

async function resolveInsightReportDate(endDate?: string) {
  if (endDate) return { endDate, endDateSource: 'requested' as const };
  const data = await cdpDmpGet<string | { maxDate?: string; latestDate?: string } | null>(DMP_API_BASE, '/api_2/latestDay/dateRange', {
    sceneCode: 'goodsSpuCompete',
  });
  const dates = typeof data === 'string' ? [data] : [data?.maxDate, data?.latestDate];
  for (const date of dates) {
    if (typeof date !== 'string') continue;
    const ymd = /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}` : date;
    const value = new Date(ymd);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd) && value.getUTCFullYear() >= 1 && toYmd(value) === ymd) {
      return { endDate: ymd, endDateSource: 'platform' as const };
    }
  }
  return { endDate: toYmd(new Date(Date.now() - 86_400_000)), endDateSource: 'fallback' as const };
}

async function resolveInsightEndDate(endDate?: string): Promise<string> {
  return (await resolveInsightReportDate(endDate)).endDate;
}

function assertInsightDateRange(startDate: string, endDate: string) {
  if (normalizeDate(startDate) > normalizeDate(endDate)) throw new CdpPageError('REPORT_FILTER_INVALID');
}

async function resolveInsightReportRange(params: InsightReportParams) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const startDate = params.startDate || defaultStartDate(endDate, params.period);
  assertInsightDateRange(startDate, endDate);
  return { startDate, endDate };
}

function readBenchmarkList(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && 'list' in data && Array.isArray(data.list)) return data.list;
  return [];
}

function readBenchmarkEntry(entry: unknown) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
  const row = entry as JsonObject;
  const key = row.benchmarkId != null ? 'benchmarkId' : row.id != null ? 'id' : 'value';
  const id = row[key];
  if ((typeof id === 'number' || typeof id === 'string') && readSpuReportId(id)) return { key, id };
}

function selectInsightBenchmarkId(options: InsightBenchmarkOption[], benchmarkId?: InsightBenchmarkId): InsightBenchmarkId {
  if (benchmarkId != null && !readSpuReportId(benchmarkId)) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (typeof benchmarkId === 'number') return benchmarkId;
  if (typeof benchmarkId === 'string') {
    if (!options.some(({ id }) => String(id) === benchmarkId)) throw new CdpPageError('REPORT_FILTER_INVALID');
    return benchmarkId;
  }
  const first = options.find(option => !option.disabled)?.id;
  if (first === undefined) throw new CdpPageError('REPORT_FILTER_INVALID');
  const numeric = Number(first);
  // Keep the legacy number output when conversion preserves the exact report ID.
  return Number.isSafeInteger(numeric) && String(numeric) === String(first) ? numeric : first;
}

async function resolveInsightBenchmarkId(itemId: string, benchmarkId?: InsightBenchmarkId) {
  const options = typeof benchmarkId === 'number' ? [] : (await readInsightBenchmarkCatalog(itemId)).options;
  return selectInsightBenchmarkId(options, benchmarkId);
}

function reportFilter(datasetId: number, itemId: string, startDate: string, endDate: string) {
  const start = normalizeDate(startDate);
  const end = normalizeDate(endDate);
  if (datasetId === 156) {
    return [
      { datasetId, fieldId: 6794, expression: 'thedate', values: [start, end], dataType: 'date', displayType: 'DATE_RANGE', name: 'thedate', type: 'dim', shown: 'Y', conditionRequired: 1 },
      { datasetId, fieldId: 6797, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 1 },
    ];
  }
  if (datasetId === 160) {
    return [
      { datasetId, fieldId: 6902, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 0 },
      { datasetId, fieldId: 6914, expression: 'ds', values: [start, end], dataType: 'date', displayType: 'DATE_RANGE', name: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, displayRules: '{"range":400}' },
    ];
  }
  return [
    { datasetId, fieldId: 7460, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '商品ID', type: 'dim', shown: 'Y', conditionRequired: 0 },
    { datasetId, fieldId: 7463, expression: 'ds', values: [start, end], dataType: 'string', displayType: 'DATE_RANGE', name: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, displayRules: '{"range":600}' },
  ];
}

async function queryRawReport(body: JsonObject): Promise<unknown> {
  return cdpDmpPost(DMP_GW_BASE, '/dataplatform/dataset/report/query.json', body);
}

async function optionalRaw<T>(fn: () => Promise<T>): Promise<T | { error: string; code?: string }> {
  try {
    return await fn();
  } catch (err) {
    if (isCdpSessionFailure(err)) throw err;
    return {
      error: err instanceof Error ? err.message : String(err),
      ...(err instanceof CdpPageError && { code: err.code }),
    };
  }
}

async function queryReport156(params: InsightReportParams) {
  const { startDate, endDate } = await resolveInsightReportRange(params);
  return queryRawReport({
    datasetId: 156,
    type: 'INDEX_CARD',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      fuzzyConfig: { compare: Boolean(params.benchmarkId) },
      displayTotal: true,
      mergeRowCell: false,
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 6794 }, { fieldId: 6797 }],
      indexList: [
        { aggr: 'SUM', fieldId: 6813, format: '', fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6894, fuzzy: 'fineGrainedDataGeneralization', format: null },
        { aggr: 'SUM', fieldId: 6893, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { fieldId: '6986', aggr: 'SUM', format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6896, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6895, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6897, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [],
      userPageSize: params.pageSize ?? 10,
    }),
    filterCondition: JSON.stringify(reportFilter(156, params.itemId, startDate, endDate)),
  });
}

async function queryReport160(params: InsightReportParams, rows: Array<Record<string, unknown>>, extraFilter: Array<Record<string, unknown>> = []) {
  const { startDate, endDate } = await resolveInsightReportRange(params);
  const filters: Array<Record<string, unknown>> = reportFilter(160, params.itemId, startDate, endDate);
  filters.push(...extraFilter);
  return queryRawReport({
    datasetId: 160,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: true },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: filters.map((f) => ({ fieldId: f.fieldId })),
      indexList: [
        { aggr: 'SUM', fieldId: 6911, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6985, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6910, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6909, format: 'ROUND_OFF_1', fuzzy: 'smallScaleDataGeneralization' },
        { aggr: 'SUM', fieldId: 6984, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6908, format: 'ROUND_OFF_2', fuzzy: 'smallScaleDataGeneralization' },
      ],
      rowList: rows,
      userPageSize: params.pageSize ?? 50,
    }),
    filterCondition: JSON.stringify(filters),
  });
}

async function queryReport175(params: InsightReportParams) {
  const { startDate, endDate } = await resolveInsightReportRange(params);
  return queryRawReport({
    datasetId: 175,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: false },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 7460 }, { fieldId: 7463 }],
      indexList: [
        { aggr: 'SUM', fieldId: 7469, format: null, fuzzy: 'coarseGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7468, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7465, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 7464, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [{ fieldId: 7459, format: null }],
      userPageSize: params.pageSize ?? 50,
    }),
    filterCondition: JSON.stringify(reportFilter(175, params.itemId, startDate, endDate)),
  });
}

export async function getInsightContext(params: InsightDateParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const itemId = readSpuReportId(params.itemId);
    if (!itemId) throw new CdpPageError('REPORT_FILTER_INVALID');
    const itemInfo = await getVerifiedInsightItemInfo(itemId);
    const endDate = await resolveInsightEndDate(params.endDate);
    const { catalog: benchmarkList, options } = await readInsightBenchmarkCatalog(itemId);
    const benchmarkId = selectInsightBenchmarkId(options, params.benchmarkId);
    const assetOverview = await fetchInsightAssetOverview(itemId, benchmarkId, endDate);
    return { endDate, benchmarkId, itemInfo, benchmarkList, assetOverview };
  });
}

export function getInsightItemInfo(itemId: string): Promise<unknown> {
  return readDmpItemCard(itemId);
}

export function getVerifiedInsightItemInfo(itemId: string, projectData?: (data: unknown) => unknown): Promise<JsonObject> {
  return readDmpItemCard(itemId, itemId, projectData);
}

async function readInsightBenchmarkCatalog(itemId: string) {
  const [data, originalOptions] = await fetchDmpPage<[unknown, Array<[unknown, boolean]>]>({
    base: DMP_API_BASE, path: '/api_2/goods/benchmark/list', method: 'GET', params: { itemId },
    projectData(data) {
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        assertDmpReportScopeId((data as JsonObject).itemId, readSpuReportId(itemId) ?? itemId);
      }
      const options = readBenchmarkList(data).map(row => {
        const entry = readBenchmarkEntry(row);
        const disabled = entry && (row as JsonObject).disable;
        return entry ? [{ [entry.key]: entry.id }, readDmpReportFlag(disabled) ?? Boolean(disabled)] : [null, false];
      });
      return [data, options];
    },
  });
  const options: InsightBenchmarkOption[] = [];
  const rows = readBenchmarkList(data).map((row, index) => {
    const [original, disabled] = originalOptions[index];
    const before = readBenchmarkEntry(original);
    const after = readBenchmarkEntry(row);
    if (!after) return row;
    if (before?.key !== after.key || before.id !== after.id) {
      // Credential filtering can remove a suffix or unmask a fallback identifier.
      return { ...row as JsonObject, [after.key]: '[redacted]' };
    }
    options.push({ id: after.id, disabled });
    return row;
  });
  const catalog = Array.isArray(data) ? rows : data && typeof data === 'object' && Array.isArray((data as JsonObject).list)
    ? { ...data, list: rows } : data;
  return { options, catalog };
}

export async function getInsightBenchmarkList(itemId: string): Promise<unknown> {
  return (await readInsightBenchmarkCatalog(itemId)).catalog;
}

export async function getInsightGrowthPath(params: InsightDateParams): Promise<unknown> {
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return fetchItemReport(DMP_GW_BASE, '/api/goods/analysis/grow/diagnose', {
    itemId: params.itemId,
    benchmarkId,
  });
}

export async function getInsightLabels(itemId: string): Promise<unknown> {
  return fetchItemReport(DMP_GW_BASE, '/api/goods/analysis/label', { itemId });
}

export async function getInsightStrategyDiagnose(params: {
  itemId: string;
  deliverIds?: number[];
  moduleId?: string;
}): Promise<unknown> {
  return fetchDmpPage({ base: DMP_GW_BASE, path: '/api/dmp/strategy/diagnose', method: 'POST',
    body: { deliverIds: params.deliverIds ?? [163], moduleId: params.moduleId ?? '20', contextParams: { itemId: params.itemId } },
    projectData: projectItemReport(params.itemId, {}),
  });
}

export async function getInsightAssetOverview(params: InsightDateParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return fetchInsightAssetOverview(params.itemId, benchmarkId, endDate);
}

function fetchInsightAssetOverview(itemId: string, benchmarkId: InsightBenchmarkId, endDate: string) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/view/overview/v2', compactParams({
    subjectType: 1,
    subjectId: itemId,
    benchmarkId,
    endDate,
  }));
}

export const dmpAssetFlowDiagnoseText = z.object({
  list: z.array(z.object({ name: z.string().nullish(), desc: z.string().nullish() })).nullable(),
}).nullable();
export const dmpAssetFlowOverviewText = z.object({
  list: z.array(z.object({
    statusName: z.string().nullish(),
    inflowUv: z.union([z.number(), z.string()]).nullish(), inflowUvRate: z.union([z.number(), z.string()]).nullish(),
    outflowUv: z.union([z.number(), z.string()]).nullish(), outflowUvRate: z.union([z.number(), z.string()]).nullish(),
  })).nullable(),
}).nullable();

export async function getInsightAssetFlowDiagnose(params: InsightDateParams) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  const report = dmpAssetFlowDiagnoseText.safeParse(await fetchInsightAssetFlowDiagnose(params.itemId, benchmarkId, endDate, params.period ?? 30));
  if (!report.success) throw new CdpPageError('PAGE_READ_FAILED');
  return report.data;
}

function fetchInsightAssetFlowDiagnose(itemId: string, benchmarkId: InsightBenchmarkId, endDate: string, period: number) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/compete/diagnose', compactParams({
    itemId,
    benchmarkId,
    period,
    endDate,
  }));
}

export async function getInsightAssetFlowOverview(params: InsightReportParams) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const report = dmpAssetFlowOverviewText.safeParse(await fetchInsightAssetFlowOverview(params.itemId, endDate, params.period ?? 30));
  if (!report.success) throw new CdpPageError('PAGE_READ_FAILED');
  return report.data;
}

export async function getInsightAssetFlowBenchmarkOverview(params: InsightReportParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return fetchInsightAssetFlowOverview(params.itemId, endDate, params.period ?? 30, benchmarkId);
}

function fetchInsightAssetFlowOverview(itemId: string, endDate: string, period: number, benchmarkId?: InsightBenchmarkId) {
  return fetchAssetTransferOverview({
    subjectType: 1,
    subjectId: itemId,
    benchmarkId,
    period,
    endDate,
  });
}

function compareAssetReports(params: InsightDateParams, read: typeof fetchInsightAssetFlowOverview) {
  return withDmpReportPage(async () => {
    if (!getDmpReportIdentity().storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const [date, benchmarkId] = await Promise.all([
      resolveInsightReportDate(params.endDate), resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
    ]);
    const period = params.period ?? 30;
    const [item, benchmark] = await Promise.all([
      read(params.itemId, date.endDate, period), read(params.itemId, date.endDate, period, benchmarkId),
    ]);
    return { ...date, benchmarkId, period, item, benchmark };
  });
}

export function getInsightAssetFlowComparison(params: InsightDateParams) {
  return compareAssetReports(params, fetchInsightAssetFlowOverview);
}

function fetchInsightAssetTransferChannel(itemId: string, transferType: 1 | 2 | 3, endDate: string, period: number, benchmarkId?: InsightBenchmarkId) {
  return fetchAssetTransferChannels({
    transferType, subjectType: 1, subjectId: itemId, benchmarkId, period, endDate,
  });
}

async function getInsightAssetTransferChannelByType(
  params: InsightReportParams,
  transferType: 1 | 2 | 3,
  withBenchmark: boolean,
) {
  const date = await resolveInsightReportDate(params.endDate);
  const benchmarkId = withBenchmark
    ? await resolveInsightBenchmarkId(params.itemId, params.benchmarkId)
    : undefined;
  const period = params.period ?? 30;
  const report = await fetchInsightAssetTransferChannel(params.itemId, transferType, date.endDate, period, benchmarkId);
  return { ...date, benchmarkId, period, report };
}

const assetTransferTypes = { inflow: 1, deepen: 3, outflow: 2 } as const;

export function getInsightAssetTransferChannels(params: InsightDateParams & {
  direction: keyof typeof assetTransferTypes;
  scope: 'item' | 'benchmark';
}) {
  return getInsightAssetTransferChannelByType(params, assetTransferTypes[params.direction], params.scope === 'benchmark');
}

export function getInsightAssetTransferChannelComparison(params: InsightDateParams & {
  direction: keyof typeof assetTransferTypes;
}) {
  const type = assetTransferTypes[params.direction];
  return compareAssetReports(params, (itemId, endDate, period, benchmarkId) =>
    fetchInsightAssetTransferChannel(itemId, type, endDate, period, benchmarkId));
}

export async function getInsightAssetTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 1, false)).report;
}

export async function getInsightAssetBenchmarkTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 1, true)).report;
}

export async function getInsightAssetDeepenTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 3, false)).report;
}

export async function getInsightAssetBenchmarkDeepenTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 3, true)).report;
}

export async function getInsightAssetOutflowTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 2, false)).report;
}

export async function getInsightAssetBenchmarkOutflowTransferChannel(params: InsightReportParams): Promise<unknown> {
  return (await getInsightAssetTransferChannelByType(params, 2, true)).report;
}

async function getInsightPeerAssetTransfer(params: InsightDateParams & { page?: number; pageSize?: number }, transferType: number) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  const data = await fetchInsightPeerAssetTransfer(params, transferType, benchmarkId, endDate);
  return { data, endDate, benchmarkId };
}

function fetchInsightPeerAssetTransfer(params: InsightReportParams, transferType: number, benchmarkId: InsightBenchmarkId, endDate: string) {
  return fetchAssetTransferSubjects<CompeteSubjectsData>({
    subjectType: 1,
    subjectId: params.itemId,
    benchmarkId,
    endDate,
    period: params.period ?? 30,
    statusId: 0,
    transferType,
    page: params.page,
    pageSize: params.pageSize,
  });
}

export async function getInsightAssetChannelContribution(params: InsightReportParams): Promise<unknown> {
  return queryReport160(params, [{ fieldId: 6907, format: null }]);
}

export async function getInsightPeerAssetInflow(params: InsightDateParams & { page?: number; pageSize?: number }): Promise<unknown> {
  return (await getInsightPeerAssetTransfer(params, 1)).data;
}

export async function getInsightPeerAssetOutflow(params: InsightDateParams & { page?: number; pageSize?: number }): Promise<unknown> {
  return (await getInsightPeerAssetTransfer(params, 2)).data;
}

export async function listInsightPeerAssetTransfers(
  params: InsightDateParams & { page: number; pageSize: number; direction: 'inflow' | 'outflow' },
) {
  const { data, endDate, benchmarkId } = await getInsightPeerAssetTransfer(params, params.direction === 'inflow' ? 1 : 2);
  if (!Array.isArray(data?.list)) throw new CdpPageError('PAGE_READ_FAILED');
  const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
  const id = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : text(value);
  const rows = data.list.map(row => ({
    item_id: id(row?.itemId), subject_id: id(row?.subjectId),
    title: text(row?.itemTitle) ?? text(row?.subjectName), shop_name: text(row?.shopName),
    transfer_value: typeof row?.transferValue === 'number' && Number.isFinite(row.transferValue)
      ? row.transferValue : text(row?.transferValue),
    rank: typeof row?.rank === 'number' && Number.isFinite(row.rank) ? row.rank : null,
  }));
  return {
    item_id: params.itemId, direction: params.direction, benchmark_id: benchmarkId, end_date: endDate,
    period: params.period ?? 30, page: params.page, page_size: params.pageSize,
    next_page: rows.length >= params.pageSize ? params.page + 1 : null,
    rows,
  };
}

export async function getInsightAssetFlowAnalysis(params: InsightReportParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const { itemId, period = 30 } = params;
    const endDate = await resolveInsightEndDate(params.endDate);
    const benchmarkId = await resolveInsightBenchmarkId(itemId, params.benchmarkId);
    const [
      competeDiagnose,
      flowOverview,
      benchmarkFlowOverview,
      inflowTransferChannel,
      benchmarkInflowTransferChannel,
      deepenTransferChannel,
      benchmarkDeepenTransferChannel,
      outflowTransferChannel,
      benchmarkOutflowTransferChannel,
      channelContribution,
      peerInflow,
      peerOutflow,
    ] = await Promise.all([
      fetchInsightAssetFlowDiagnose(itemId, benchmarkId, endDate, period),
      fetchInsightAssetFlowOverview(itemId, endDate, period),
      fetchInsightAssetFlowOverview(itemId, endDate, period, benchmarkId),
      fetchInsightAssetTransferChannel(itemId, 1, endDate, period),
      fetchInsightAssetTransferChannel(itemId, 1, endDate, period, benchmarkId),
      fetchInsightAssetTransferChannel(itemId, 3, endDate, period),
      fetchInsightAssetTransferChannel(itemId, 3, endDate, period, benchmarkId),
      fetchInsightAssetTransferChannel(itemId, 2, endDate, period),
      fetchInsightAssetTransferChannel(itemId, 2, endDate, period, benchmarkId),
      getInsightAssetChannelContribution({ ...params, endDate }),
      fetchInsightPeerAssetTransfer(params, 1, benchmarkId, endDate),
      fetchInsightPeerAssetTransfer(params, 2, benchmarkId, endDate),
    ]);
    return {
      competeDiagnose,
      flowOverview,
      benchmarkFlowOverview,
      inflowTransferChannel,
      benchmarkInflowTransferChannel,
      deepenTransferChannel,
      benchmarkDeepenTransferChannel,
      outflowTransferChannel,
      benchmarkOutflowTransferChannel,
      // Backward-compatible aliases for the original inflow tab fields.
      transferChannel: inflowTransferChannel,
      benchmarkTransferChannel: benchmarkInflowTransferChannel,
      channelContribution,
      peerInflow,
      peerOutflow,
    };
  });
}

export async function getInsightTrafficAnalysis(params: InsightReportParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
    const [indicators, trend, channels] = await Promise.all([
      getInsightTrafficSeries(params.itemId, 'indicators'),
      getInsightTrafficSeries(params.itemId, 'trend'),
      fetchInsightTrafficChannels(params.itemId, benchmarkId, params.period ?? 1),
    ]);
    return { indicators: indicators.report, trend: trend.report, channel: channels };
  });
}

export async function getInsightTrafficSeries(itemId: string, view: 'indicators' | 'trend') {
  const channelMode = 1 as const;
  const path = view === 'indicators' ? '/api_2/goods/analysis/flow/indicators' : '/api_2/goods/analysis/flow/trend';
  const report = await fetchItemReport(DMP_API_BASE, path, { itemId, channelMode }, true);
  return { channelMode, report };
}

export async function getInsightTrafficChannels({ itemId, benchmarkId, period = 1 }: Omit<InsightDateParams, 'endDate'>) {
  const selectedBenchmarkId = await resolveInsightBenchmarkId(itemId, benchmarkId);
  const report = await fetchInsightTrafficChannels(itemId, selectedBenchmarkId, period);
  return { benchmarkId: selectedBenchmarkId, channelType: trafficChannelType, period, report };
}

const trafficChannelType = 2;

function fetchInsightTrafficChannels(itemId: string, benchmarkId: InsightBenchmarkId, period: number) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/analysis/flow/channel', {
    itemId, channelType: trafficChannelType, period, benchmarkId,
  });
}

export async function getInsightChannelAnalysis(params: InsightReportParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const { endDate, startDate } = await resolveInsightReportRange(params);
    const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
    const distributionParams = { benchmarkId, itemId: params.itemId, endDate };
    const [distribution, distributionAd, distributionBrandAd, memberValueDiff] = await Promise.all([
      fetchInsightChannelDistribution(distributionParams, 'all'),
      fetchInsightChannelDistribution(distributionParams, 'advertising'),
      fetchInsightChannelDistribution(distributionParams, 'brand_advertising'),
      fetchInsightMemberValueDifference(params.itemId, startDate, endDate),
    ]);
    return { distribution, distributionAd, distributionBrandAd, memberValueDiff };
  });
}

const distributionChannels = { all: 0, advertising: 'ad', brand_advertising: 'ad_brand' } as const;
type DistributionChannel = keyof typeof distributionChannels;

function fetchInsightChannelDistribution(
  { itemId, benchmarkId, endDate }: { itemId: string; benchmarkId: InsightBenchmarkId; endDate: string },
  channel: DistributionChannel,
) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/view/distribution', {
    benchmarkId, subjectId: itemId, subjectType: 1, endDate, statusId: 8001, channelId: distributionChannels[channel],
  });
}

export async function getInsightChannelDistribution(params: Pick<InsightDateParams, 'itemId' | 'benchmarkId' | 'endDate'> & {
  channel: DistributionChannel;
}) {
  return withDmpReportPage(async () => {
    const [date, benchmarkId] = await Promise.all([
      resolveInsightReportDate(params.endDate),
      resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
    ]);
    const report = await fetchInsightChannelDistribution({ ...date, benchmarkId, itemId: params.itemId }, params.channel);
    return { ...date, benchmarkId, report };
  });
}

function fetchInsightMemberValueDifference(itemId: string, startDate: string, endDate: string) {
  return fetchItemReport(DMP_API_BASE, '/api_2/shop/mta/member/value/diff', {
    sceneLevel: 1, startDate, endDate, effDays: 1, attrModel: 1, diffType: 5, diffValue: itemId,
  });
}

export async function getInsightMemberValueDifference(params: Omit<InsightDateParams, 'benchmarkId'> & { startDate?: string }) {
  const date = await resolveInsightReportDate(params.endDate);
  const startDate = params.startDate ?? defaultStartDate(date.endDate, params.period);
  assertInsightDateRange(startDate, date.endDate);
  const report = await fetchInsightMemberValueDifference(params.itemId, startDate, date.endDate);
  return { ...date, startDate, report };
}

export async function getInsightCrowdAnalysis(params: InsightReportParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const period = params.period ?? 1;
    const [portraitLatestDay, featureLatestDay, portraitChannels, compareChannels, crowd, coverage, feature] = await Promise.all([
      optionalRaw(() => getInsightAudienceDate('detail_view')),
      optionalRaw(() => getInsightAudienceDate('features')),
      optionalRaw(() => cdpDmpGet(DMP_API_BASE, '/api_2/goods/insight/portrait/channel', { type: 4 })),
      optionalRaw(() => cdpDmpGet(DMP_API_BASE, '/api_2/goods/insight/portrait/channel', { type: 3 })),
      optionalRaw(() => fetchDetailViewCrowd(numericAudienceSubjectId(params.itemId), period)),
      optionalRaw(async () => {
        const selection = await getLeafAudienceSelection({ kind: 'item', id: numericAudienceSubjectId(params.itemId) }, period, [
          { channelValue: 0, channelName: '全部渠道', behaviorValue: 2, behaviorName: '商详浏览' },
        ]);
        if (!selection) throw new CdpPageError('PAGE_READ_FAILED');
        return cdpDmpPost(DMP_API_BASE, '/api_2/goods/insight/portrait/coverage', { selectTagOptionSet: selection });
      }),
      optionalRaw(() => fetchAudienceFeatures(params.itemId, params.period ?? 30)),
    ]);
    return { portraitLatestDay, featureLatestDay, portraitChannels, compareChannels, crowd, coverage, feature };
  });
}

type AudienceView = 'detail_view' | 'features';

function numericAudienceSubjectId(itemId: string) {
  const value = Number(itemId);
  if (!/^\d+$/.test(itemId) || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error('商详浏览画像需要可精确表示的数字商品 ID');
  }
  return value;
}

function getInsightAudienceDate(view: AudienceView) {
  return cdpDmpGet<unknown>(DMP_GW_BASE, '/api/latestDay', {
    sceneCode: view === 'detail_view' ? 'goodsPortrait' : 'goodsCrowdFeature',
  });
}

function fetchDetailViewCrowd(subjectId: number, period: number) {
  const channelBehaviorList = [
    {
      channelValue: 0,
      channelName: '全部渠道',
      behaviorValue: 2,
      behaviorName: '商详浏览',
      text: '全部渠道-商详浏览',
      value: '0-2',
    },
  ];
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/goods/insight/portrait/crowd', method: 'POST',
    body: { type: '3', subjectId, channelBehaviorList, period: String(period) },
    projectData: projectItemReport(subjectId, { type: '3', period }),
  });
}

function fetchAudienceFeatures(itemId: string, period: number) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/insight/crowd/feature', {
    type: 3, subjectId: itemId, deliverType: 0, period,
  });
}

export async function getInsightAudienceReport(params: { itemId: string; view: AudienceView; period?: number }) {
  return withDmpReportPage(async () => {
    const detailView = params.view === 'detail_view';
    const subjectId = detailView ? numericAudienceSubjectId(params.itemId) : undefined;
    const period = params.period ?? (detailView ? 1 : 30);
    const [date, report] = await Promise.all([
      getInsightAudienceDate(params.view),
      subjectId !== undefined ? fetchDetailViewCrowd(subjectId, period) : fetchAudienceFeatures(params.itemId, period),
    ]);
    return { date, period, report };
  });
}

async function readRelatedAudience(kind: 'item' | 'cate', itemId: string) {
  try {
    const data = await fetchDmpPage<unknown>({
      base: DMP_API_BASE, path: `/api_2/goods/new/insight/distribute/${kind}`, method: 'GET', params: { itemId },
      projectData(raw) {
        const rows = Array.isArray(raw) ? raw : [raw];
        if (rows.some(row => row && typeof row === 'object' && Object.hasOwn(row, 'itemId') &&
            readSpuReportId((row as JsonObject).itemId) !== itemId)) throw new CdpPageError('IDENTITY_MISMATCH');
        return raw;
      },
    });
    return { data, permissionDenied: false };
  } catch (error) {
    if (!(error instanceof CdpPageError) || error.code !== 'PERMISSION_DENIED') throw error;
    return { data: null, permissionDenied: true };
  }
}

export async function getInsightRelatedAudience(requestedItemId: string) {
  const itemId = readSpuReportId(requestedItemId.trim());
  if (!itemId) throw new CdpPageError('REPORT_FILTER_INVALID');
  return withDmpReportPage(async () => {
    await getVerifiedInsightItemInfo(itemId);
    const audience = await readRelatedAudience('item', itemId);
    const categories = await readRelatedAudience('cate', itemId);
    return { itemId, audience, categories };
  });
}

export async function getInsightKeywordAnalysis(params: InsightReportParams): Promise<unknown> {
  return withDmpReportPage(async () => {
    const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 5;
    const [dateRange, deliveredKeywords, undeliveredKeywords, deliveredItems, overview] = await Promise.all([
      getInsightKeywordDateRange(),
      fetchInsightKeywordReportPage(params.itemId, 'delivered_keywords', page, pageSize),
      fetchInsightKeywordReportPage(params.itemId, 'undelivered_keywords', page, pageSize),
      fetchInsightKeywordReportPage(params.itemId, 'delivered_items', page, pageSize),
      fetchInsightKeywordOverview(params.itemId, benchmarkId),
    ]);
    return { dateRange, deliveredKeywords, undeliveredKeywords, deliveredItems, overview };
  });
}

function fetchInsightKeywordOverview(itemId: string, benchmarkId: InsightBenchmarkId) {
  return fetchItemReport(DMP_API_BASE, '/api_2/goods/keyword/overview', { benchmarkId, itemId });
}

export async function getInsightKeywordOverview(params: Pick<InsightDateParams, 'itemId' | 'benchmarkId'>) {
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  const report = await fetchInsightKeywordOverview(params.itemId, benchmarkId);
  return { benchmarkId, report };
}

const keywordReportTypes = { delivered_keywords: 1, undelivered_keywords: undefined, delivered_items: 2 } as const;
type KeywordReportKind = keyof typeof keywordReportTypes;

function getInsightKeywordDateRange() {
  return cdpDmpGet<unknown>(DMP_API_BASE, '/api_2/goods/dateRange', { sceneCode: 'goodsKeyword' });
}

function fetchInsightKeywordReportPage(itemId: string, kind: KeywordReportKind, page: number, pageSize: number) {
  const type = keywordReportTypes[kind];
  const path = type === undefined ? '/api_2/goods/keyword/undelivered' : '/api_2/goods/keyword/delivered';
  return fetchItemReport(DMP_API_BASE, path, compactParams({ type, itemId, recommendType: 203, page, pageSize }));
}

export async function getInsightKeywordReportPage(params: {
  itemId: string; kind: KeywordReportKind; page: number; pageSize: number;
}) {
  return withDmpReportPage(async () => {
    const [dateRange, report] = await Promise.all([
      getInsightKeywordDateRange(),
      fetchInsightKeywordReportPage(params.itemId, params.kind, params.page, params.pageSize),
    ]);
    return { dateRange, report };
  });
}

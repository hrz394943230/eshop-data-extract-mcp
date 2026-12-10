import { z } from 'zod';
import {
  getInsightContext,
  getInsightItemInfo,
  getVerifiedInsightItemInfo,
  getInsightBenchmarkList,
  getInsightGrowthPath,
  getInsightLabels,
  getInsightStrategyDiagnose,
  getInsightAssetOverview,
  getInsightAssetFlowDiagnose,
  getInsightAssetFlowOverview,
  getInsightAssetFlowComparison,
  getInsightAssetTransferChannels,
  getInsightAssetTransferChannelComparison,
  getInsightAssetChannelContribution,
  getInsightPeerAssetInflow,
  listInsightPeerAssetTransfers,
  getInsightAssetFlowAnalysis,
  getInsightTrafficAnalysis,
  getInsightTrafficSeries,
  getInsightTrafficChannels,
  getInsightChannelAnalysis,
  getInsightChannelDistribution,
  getInsightMemberValueDifference,
  getInsightCrowdAnalysis,
  getInsightAudienceReport,
  getInsightRelatedAudience,
  getInsightKeywordAnalysis,
  getInsightKeywordOverview,
  getInsightKeywordReportPage,
  getDmpReportIdentity,
  readDmpReportValue,
  readSpuReportId,
} from '../dmp/index.js';
import { trimOptionalString, trimString } from './params.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { reportDayLabel } from '../cdp/report-period.js';
import { readDmpReportDate } from '../dmp/api/report-values.js';

const itemId = z.string().trim().describe('商品ID（必填）');
const benchmarkIdValue = z.union([z.int().positive(), z.string().regex(/^(?!0+$)\d{1,32}$/)]);
type BenchmarkId = z.infer<typeof benchmarkIdValue>;
const benchmarkId = benchmarkIdValue.optional().describe('标杆 ID，可用正安全整数或平台原始数字字符串，省略时取首个可用标杆');
const endDate = z.string().trim().optional().describe('截止日期 YYYY-MM-DD；不传则取 DMP 最新可用日期');
const startDate = z.string().trim().optional().describe('开始日期 YYYY-MM-DD；报表类工具不传则按 period 自动计算');
const period = z.number().optional().describe('分析周期天数，默认 30');
const page = z.number().optional().describe('页码（可选）');
const pageSize = z.number().optional().describe('每页数量（可选）');
const reportDate = z.iso.date().refine(value => !value.startsWith('0000-'), '公历年份必须大于 0');
const assetFlowInput = {
  item_id: z.string().trim().regex(/^\d{1,32}$/).describe('本品商品 ID'),
  end_date: reportDate.optional().describe('结束日期，省略时取达摩盘最新可用日期'),
  period: z.int().positive().optional().describe('分析周期天数，默认 30'),
};
const positiveItemId = itemId.regex(/^(?!0+$)\d{1,32}$/, '商品 ID 必须为正十进制数字字符串')
  .describe('本品商品 ID，1 至 32 位正十进制数字字符串');

function reportIdentity() {
  const identity = getDmpReportIdentity();
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { tab_id: identity.tabId, account_id: identity.accountId, store_id: identity.storeId };
}

function readReport<T>(schema: z.ZodType<T>, report: unknown): T {
  const result = schema.safeParse(report);
  if (!result.success) throw new CdpPageError('PAGE_READ_FAILED');
  return result.data;
}

const reportValue = z.union([z.number(), z.string()]).nullable();
const optionalValue = reportValue.optional();
const optionalLabel = z.string().nullish();
const itemReportIdentity = { tab_id: z.string(), account_id: z.string(), store_id: z.string(), item_id: z.string() };
const dateSource = z.enum(['requested', 'platform', 'fallback']);

function optionalMetrics<Names extends readonly string[]>(names: Names) {
  return Object.fromEntries(names.map(name => [name, optionalValue])) as Record<Names[number], typeof optionalValue>;
}

function listReport<Row extends z.ZodType>(row: Row) {
  return z.object({ list: z.array(row).nullable() }).nullable();
}

function readListReport<Row>(schema: z.ZodType<Row>, report: unknown): Row {
  return readReport(schema, Array.isArray(report) ? { list: report } : report);
}

export const dmpInsightContextSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
};

export async function dmpInsightContextTool(params: {
  item_id: string;
  benchmark_id?: BenchmarkId;
  end_date?: string;
}) {
  return getInsightContext({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
  });
}

export const dmpInsightItemInfoRawSchema = { item_id: positiveItemId };

export async function dmpInsightItemInfoRawTool(params: { item_id: string }) {
  const item_id = params.item_id.replace(/^0+/, '');
  const product = await getVerifiedInsightItemInfo(item_id);
  return { ...reportIdentity(), item_id, product, new_product: projectNewProduct(product) };
}

export const dmpInsightNewProductProfileSchema = { item_id: positiveItemId };

const nonnegativeCount = z.int().nonnegative().nullable();
export const dmpNewProductProfileOutputSchema = z.strictObject({
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), item_id: z.string(),
  item_name: z.string().nullable(),
  is_new: z.boolean().nullable(), is_brand_new: z.boolean().nullable(),
  new_item_label: nonnegativeCount, online_days: nonnegativeCount, stage_days: nonnegativeCount,
  life_stage_code: nonnegativeCount, life_stage: z.string().nullable(), potential_level: z.string().nullable(),
  support_rights: z.array(z.string().min(1)).nullable(),
});

function readNewProductFlag(value: unknown): boolean | null {
  if (value === 1 || value === true) return true;
  if (value === 0 || value === false) return false;
  return null;
}

function readNonnegativeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function readSupportRights(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const rights = value.map(readReportLabel);
  return rights.every(right => right !== null) ? rights : null;
}

export async function dmpInsightNewProductProfileTool({ item_id }: { item_id: string }) {
  const identity = reportIdentity();
  const expectedId = item_id.replace(/^0+/, '');
  const product = await getVerifiedInsightItemInfo(expectedId);
  return { ...identity, item_id: expectedId, ...projectNewProduct(product) };
}

function projectNewProduct(product: Record<string, unknown>) {
  const extension = product.extension && typeof product.extension === 'object' && !Array.isArray(product.extension)
    ? product.extension as Record<string, unknown> : undefined;
  return {
    item_name: readReportLabel(product.name),
    is_new: readNewProductFlag(product.isNew), is_brand_new: readNewProductFlag(product.isBrandNew),
    new_item_label: readNonnegativeCount(product.newItemLabel), online_days: readNonnegativeCount(product.onlineDays),
    stage_days: readNonnegativeCount(product.curStageDays), life_stage_code: readNonnegativeCount(product.lifeStageCode),
    life_stage: readReportLabel(product.lifeStage), potential_level: readReportLabel(extension?.newProductPotentialLevel),
    support_rights: readSupportRights(extension?.newProductSupportRights),
  };
}

export const dmpInsightBenchmarkListRawSchema = { item_id: itemId };

export async function dmpInsightBenchmarkListRawTool(params: { item_id: string }) {
  return getInsightBenchmarkList(trimString(params.item_id));
}

export const dmpInsightGrowthPathSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
};

export async function dmpInsightGrowthPathTool(params: {
  item_id: string;
  benchmark_id?: BenchmarkId;
}) {
  return getInsightGrowthPath({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
  });
}

export const dmpInsightLabelsRawSchema = { item_id: itemId };

export async function dmpInsightLabelsRawTool(params: { item_id: string }) {
  return getInsightLabels(trimString(params.item_id));
}

export const dmpInsightStrategyDiagnoseRawSchema = {
  item_id: itemId,
  deliver_ids: z.array(z.number()).optional().describe('投放渠道ID列表，默认 [163]'),
  module_id: z.string().trim().optional().describe('模块ID，默认 "20"'),
};

export async function dmpInsightStrategyDiagnoseRawTool(params: {
  item_id: string;
  deliver_ids?: number[];
  module_id?: string;
}) {
  return getInsightStrategyDiagnose({
    itemId: trimString(params.item_id),
    deliverIds: params.deliver_ids,
    moduleId: trimOptionalString(params.module_id),
  });
}

export const dmpInsightAssetOverviewRawSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
};

export async function dmpInsightAssetOverviewRawTool(params: {
  item_id: string;
  benchmark_id?: BenchmarkId;
  end_date?: string;
}) {
  return getInsightAssetOverview({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
  });
}

export const dmpInsightAssetFlowDiagnoseSchema = {
  ...assetFlowInput,
  benchmark_id: benchmarkId,
};

export async function dmpInsightAssetFlowDiagnoseTool(params: {
  item_id: string;
  benchmark_id?: BenchmarkId;
  end_date?: string;
  period?: number;
}) {
  return getInsightAssetFlowDiagnose({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
    period: params.period,
  });
}

const reportSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  start_date: startDate,
  end_date: endDate,
  period,
  page,
  page_size: pageSize,
};

const assetFlowAnalysisSchema = {
  ...assetFlowInput, benchmark_id: benchmarkId,
  sections: z.array(z.enum(['diagnosis', 'overview', 'channels'])).min(1).max(3).refine(values => new Set(values).size === values.length).optional().describe('默认仅 overview；同行明细和渠道贡献请使用对应分页工具'),
  direction: z.enum(['inflow', 'deepen', 'outflow']).optional().describe('channels 的流动方向，默认 inflow'),
};

function reportParams(params: {
  item_id: string;
  benchmark_id?: BenchmarkId;
  start_date?: string;
  end_date?: string;
  period?: number;
  page?: number;
  page_size?: number;
  scene_id?: string;
}) {
  return {
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    startDate: trimOptionalString(params.start_date),
    endDate: trimOptionalString(params.end_date),
    period: params.period,
    page: params.page,
    pageSize: params.page_size,
    sceneId: trimOptionalString(params.scene_id),
  };
}

export const dmpInsightAssetFlowOverviewSchema = assetFlowInput;

export async function dmpInsightAssetFlowOverviewTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightAssetFlowOverview(reportParams(params));
}

export const dmpInsightAssetFlowComparisonSchema = {
  ...assetFlowInput,
  item_id: positiveItemId,
  benchmark_id: benchmarkId,
};

const assetCohortFields = {
  status: z.enum(['results', 'empty', 'unavailable']),
  skipped_rows: z.int().nonnegative(),
};

const flowCohort = z.strictObject({
  ...assetCohortFields,
  rows: z.array(z.strictObject({
    status_name: z.string().min(1),
    inflow_uv: z.union([z.int().nonnegative(), z.string()]).nullable(),
  })),
});

const assetComparisonFields = {
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), item_id: z.string(), benchmark_id: benchmarkIdValue,
  end_date: reportDate, end_date_source: z.enum(['requested', 'platform', 'fallback']), period: z.int().positive(),
};

export const dmpAssetFlowComparisonOutputSchema = z.strictObject({
  ...assetComparisonFields,
  item: flowCohort, benchmark: flowCohort,
});

function inflowCount(value: unknown): number | string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const count = Number(text);
    return Number.isSafeInteger(count) ? count : text;
  }
  return /^(?:[<>]=?|[≤≥])\s*\d+$|^\d+\s*[-–—~～]\s*\d+$/.test(text) ? text : null;
}

function readAssetCohort<T>(payload: unknown, readRow: (entry: Record<string, unknown>) => T | null): {
  status: z.infer<typeof assetCohortFields.status>; skipped_rows: number; rows: T[];
} {
  const list = payload && typeof payload === 'object' && 'list' in payload ? payload.list : payload;
  if (list === null) return { status: 'unavailable', rows: [], skipped_rows: 0 };
  if (!Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
  const rows = list.flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const row = readRow(entry);
    return row === null ? [] : [row];
  });
  return { status: rows.length ? 'results' : list.length ? 'unavailable' : 'empty', rows, skipped_rows: list.length - rows.length };
}

function readReportLabel(value: unknown): string | null {
  const label = typeof value === 'string' ? value.trim() : '';
  return label && label !== '[redacted]' ? label : null;
}

function readFlowRow(entry: Record<string, unknown>) {
  const status_name = readReportLabel(entry.statusName);
  return status_name ? { status_name, inflow_uv: inflowCount(entry.inflowUv) } : null;
}

export async function dmpInsightAssetFlowComparisonTool(params: z.infer<z.ZodObject<typeof dmpInsightAssetFlowComparisonSchema>>) {
  const identity = reportIdentity();
  const result = await getInsightAssetFlowComparison(reportParams(params));
  return { ...identity, item_id: params.item_id, benchmark_id: result.benchmarkId, end_date: result.endDate,
    end_date_source: result.endDateSource, period: result.period,
    item: readAssetCohort(result.item, readFlowRow), benchmark: readAssetCohort(result.benchmark, readFlowRow) };
}

const assetTransferDirection = z.enum(['inflow', 'deepen', 'outflow']).describe('资产流入、加深、流出');

export const dmpInsightAssetTransferChannelsSchema = {
  ...assetFlowInput,
  direction: assetTransferDirection,
  scope: z.enum(['item', 'benchmark']).optional().describe('本品或标杆。传入标杆 ID 时默认标杆，其余默认本品'),
  benchmark_id: benchmarkId,
};

export const dmpInsightAssetTransferChannelComparisonSchema = {
  ...dmpInsightAssetFlowComparisonSchema,
  direction: assetTransferDirection,
};

const assetTransferChannelCohort = z.strictObject({
  ...assetCohortFields,
  rows: z.array(z.strictObject({ channel_name: z.string().min(1), value: z.union([z.number(), z.string()]).nullable() })),
});
const assetTransferChannelReport = listReport(z.object({ channelName: z.string(), value: optionalValue }));
const assetTransferChannelOutput = z.object({
  ...assetComparisonFields, benchmark_id: benchmarkIdValue.nullable(), direction: assetTransferDirection,
  scope: z.enum(['item', 'benchmark']), report: assetTransferChannelReport,
});

export const dmpAssetTransferChannelComparisonOutputSchema = z.strictObject({
  ...assetComparisonFields, direction: assetTransferDirection,
  item: assetTransferChannelCohort, benchmark: assetTransferChannelCohort,
});

function readAssetChannelRow(entry: Record<string, unknown>) {
  const channel_name = readReportLabel(entry.channelName);
  return channel_name ? { channel_name, value: readDmpReportValue(entry.value) } : null;
}

export async function dmpInsightAssetTransferChannelComparisonTool(
  params: z.infer<z.ZodObject<typeof dmpInsightAssetTransferChannelComparisonSchema>>,
) {
  const identity = reportIdentity();
  const result = await getInsightAssetTransferChannelComparison({ ...reportParams(params), direction: params.direction });
  return { ...identity, item_id: params.item_id, direction: params.direction, benchmark_id: result.benchmarkId,
    end_date: result.endDate, end_date_source: result.endDateSource, period: result.period,
    item: readAssetCohort(result.item, readAssetChannelRow), benchmark: readAssetCohort(result.benchmark, readAssetChannelRow) };
}

export async function dmpInsightAssetTransferChannelsTool(params: {
  item_id: string; end_date?: string; period?: number; benchmark_id?: BenchmarkId;
  direction: 'inflow' | 'deepen' | 'outflow'; scope?: 'item' | 'benchmark';
}) {
  const scope = params.scope ?? (params.benchmark_id === undefined ? 'item' : 'benchmark');
  if (scope === 'item' && params.benchmark_id !== undefined) throw new Error('本品渠道无需标杆 ID');
  const identity = reportIdentity();
  const result = await getInsightAssetTransferChannels({ ...reportParams(params), direction: params.direction, scope });
  return {
    ...identity, item_id: params.item_id, direction: params.direction, scope,
    benchmark_id: result.benchmarkId ?? null, period: result.period, end_date: result.endDate,
    end_date_source: result.endDateSource, report: readListReport(assetTransferChannelReport, result.report),
  };
}

export const dmpInsightAssetChannelContributionSchema = {
  ...assetFlowInput,
  start_date: reportDate.optional().describe('开始日期，省略时由结束日期和周期计算'),
  page_size: z.int().min(1).max(100).optional().describe('报表行数，默认 50'),
};

const contributionReport = z.object({
  TABLE: z.object({
    columns: z.array(z.object({ cells: z.array(z.object({
      field: z.object({ id: z.int(), name: optionalLabel }).nullish(), value: optionalValue,
    })) })),
    rows: z.array(z.object({ cells: z.array(z.object({ value: optionalValue })) })),
    values: z.array(z.array(z.object({ value: optionalValue, c_value: optionalValue }).nullable())),
  }).nullable(),
}).nullable();

export async function dmpInsightAssetChannelContributionTool(params: Parameters<typeof reportParams>[0]) {
  if (params.start_date && params.end_date && params.start_date > params.end_date) {
    throw new Error('开始日期不能晚于结束日期');
  }
  return readReport(contributionReport, await getInsightAssetChannelContribution(reportParams(params)));
}

export const dmpInsightPeerAssetInflowSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
  period,
  page,
  page_size: pageSize,
};

export async function dmpInsightPeerAssetInflowTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightPeerAssetInflow(reportParams(params));
}

export const dmpInsightTrafficAnalysisSchema = { item_id: positiveItemId, benchmark_id: benchmarkId, period: z.int().positive().optional().describe('仅渠道分析周期；趋势使用平台原生时间范围') };

export async function dmpInsightTrafficAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightTrafficAnalysis(reportParams(params));
}

export const dmpInsightTrafficSeriesSchema = { item_id: assetFlowInput.item_id };

export async function dmpInsightTrafficSeriesTool({ item_id }: { item_id: string }, view: 'indicators' | 'trend') {
  const identity = reportIdentity();
  const indicators = await getInsightTrafficSeries(item_id, 'indicators');
  const definitions = readTrafficMetrics(indicators.report);
  const scope = { ...identity, item_id, channel_mode: indicators.channelMode };
  if (view === 'indicators') return { ...scope, ...definitions };
  const trend = await getInsightTrafficSeries(item_id, 'trend');
  return { ...scope, ...definitions, ...readTrafficTrend(trend.report, definitions.metrics) };
}

const trafficMetric = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  name: z.string().min(1),
  display_format: z.enum(['number', 'decimal', 'rate']).nullable(),
});

export const dmpInsightTrafficChartSchema = { item_id: positiveItemId };

const trafficIndicatorsOutput = z.strictObject({
  ...itemReportIdentity, channel_mode: z.literal(1), metrics: z.array(trafficMetric), skipped_metrics: z.int().nonnegative(),
});
const trafficTrendOutput = trafficIndicatorsOutput.extend({
  status: assetCohortFields.status, skipped_points: z.int().nonnegative(),
  points: z.array(z.strictObject({
    date: reportDayLabel, values: z.record(trafficMetric.shape.key, reportValue),
  })),
});
export const dmpTrafficChartOutputSchema = trafficTrendOutput.extend({ item_id: z.string().regex(/^[1-9]\d{0,31}$/) });

function trafficDisplayFormat(value: unknown): z.infer<typeof trafficMetric>['display_format'] {
  switch (value) {
    case 0: case '0': return 'number';
    case 1: case '1': return 'decimal';
    case 2: case '2': return 'rate';
    default: return null;
  }
}

export function normalizeTrafficMetricKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (!normalized) return null;
  const withPrefix = /^[a-z]/.test(normalized) ? normalized : `m_${normalized}`;
  return withPrefix.slice(0, 64).replace(/_+$/g, '') || null;
}

function readTrafficMetrics(report: unknown) {
  if (report === null) return { metrics: [], skipped_metrics: 0 };
  if (!Array.isArray(report)) throw new CdpPageError('PAGE_READ_FAILED');
  const byKey = new Map<string, z.infer<typeof trafficMetric> | null>();
  for (const entry of report) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const name = readReportLabel(entry.name);
    const key = normalizeTrafficMetricKey(entry.key);
    const parsed = trafficMetric.shape.key.safeParse(key);
    if (!name || !parsed.success || parsed.data === 'date') continue;
    byKey.set(parsed.data, byKey.has(parsed.data) ? null : { key: parsed.data, name, display_format: trafficDisplayFormat(entry.valueType) });
  }
  const metrics = [...byKey.values()].filter(metric => metric !== null);
  return { metrics, skipped_metrics: report.length - metrics.length };
}

function trafficTrendList(report: unknown): unknown[] | null {
  if (report === null) return null;
  if (!report || typeof report !== 'object' || Array.isArray(report)) throw new CdpPageError('PAGE_READ_FAILED');
  const list = 'list' in report ? report.list : null;
  if (list !== null && !Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
  return list;
}

function readTrafficTrend(report: unknown, metrics: z.infer<typeof trafficMetric>[]) {
  const metricKeys = new Set(metrics.map(metric => metric.key));
  const trend = readAssetCohort(trafficTrendList(report), row => {
    const rawDate = typeof row.date === 'number' && Number.isSafeInteger(row.date) ? String(row.date) : row.date;
    const parsed = reportDayLabel.safeParse(readReportLabel(rawDate));
    if (!parsed.success) return null;
    const values = Object.fromEntries(Object.entries(row).flatMap(([key, value]) => {
      const normalized = normalizeTrafficMetricKey(key);
      return normalized && metricKeys.has(normalized) ? [[normalized, readDmpReportValue(value)]] : [];
    }));
    return { date: parsed.data, values };
  });
  const hasValues = trend.rows.some(point => Object.values(point.values).some(value => value !== null));
  const status = trend.status === 'results' && !hasValues ? 'unavailable' : trend.status;
  return { status, points: trend.rows, skipped_points: trend.skipped_rows };
}

export async function dmpInsightTrafficChartTool({ item_id }: { item_id: string }) {
  const itemId = item_id.replace(/^0+/, '');
  await getVerifiedInsightItemInfo(itemId);
  return dmpInsightTrafficSeriesTool({ item_id: itemId }, 'trend');
}

export const dmpInsightTrafficChannelsSchema = {
  ...dmpInsightTrafficSeriesSchema,
  benchmark_id: benchmarkId,
  period: z.int().positive().optional().describe('渠道分析周期天数，默认 1'),
};

const trafficChannelReport = listReport(z.object({
  channelName: z.string(), indicators: z.array(z.object({
    name: z.string(), value: optionalValue, valueType: optionalValue, growthRate: optionalValue,
    leafCateAvgComparison: optionalLabel, leafCateAvgComparisonCode: optionalValue,
  })).nullish(),
}));
const trafficChannelOutput = z.object({
  ...itemReportIdentity, benchmark_id: benchmarkIdValue, period: z.int().positive(), channel_type: z.literal(2),
  report: trafficChannelReport,
});

export async function dmpInsightTrafficChannelsTool(params: { item_id: string; benchmark_id?: BenchmarkId; period?: number }) {
  const identity = reportIdentity();
  const result = await getInsightTrafficChannels(reportParams(params));
  return { ...identity, item_id: params.item_id, benchmark_id: result.benchmarkId, channel_type: result.channelType,
    period: result.period, report: readListReport(trafficChannelReport, result.report) };
}

export const dmpInsightAssetFlowAnalysisSchema = assetFlowAnalysisSchema;

export async function dmpInsightAssetFlowAnalysisTool(params: z.infer<z.ZodObject<typeof assetFlowAnalysisSchema>>) {
  return getInsightAssetFlowAnalysis({ ...reportParams(params), sections: params.sections, direction: params.direction });
}

export const dmpInsightChannelAnalysisSchema = { item_id: positiveItemId, benchmark_id: benchmarkId, start_date: reportDate.optional(), end_date: reportDate.optional(), period: z.int().positive().optional() };

export async function dmpInsightChannelAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightChannelAnalysis(reportParams(params));
}

export const dmpInsightChannelDistributionSchema = {
  item_id: assetFlowInput.item_id,
  benchmark_id: benchmarkId,
  end_date: assetFlowInput.end_date,
  channel: z.enum(['all', 'advertising', 'brand_advertising']).optional().describe('全部、广告或品牌广告，默认 all'),
};

const distributionChannel = z.enum(['all', 'advertising', 'brand_advertising']);
const channelDistributionReport = listReport(z.object({
  channelName: z.string(), channelId: optionalValue, uv: optionalValue, benchmarkUv: optionalValue,
}));
const channelDistributionOutput = z.object({
  ...itemReportIdentity, benchmark_id: benchmarkIdValue, channel: distributionChannel,
  end_date: reportDate, end_date_source: dateSource, report: channelDistributionReport,
});

export async function dmpInsightChannelDistributionTool(params: {
  item_id: string; benchmark_id?: BenchmarkId; end_date?: string; channel?: 'all' | 'advertising' | 'brand_advertising';
}) {
  const channel = params.channel ?? 'all';
  const identity = reportIdentity();
  const result = await getInsightChannelDistribution({ ...reportParams(params), channel });
  return {
    ...identity, item_id: params.item_id, channel, benchmark_id: result.benchmarkId,
    end_date: result.endDate, end_date_source: result.endDateSource, report: readListReport(channelDistributionReport, result.report),
  };
}

export const dmpInsightMemberValueDifferenceSchema = {
  ...assetFlowInput,
  start_date: reportDate.optional().describe('开始日期，省略时由结束日期和周期计算'),
};

const memberValueReport = listReport(z.object({
  product: z.string(),
  ...optionalMetrics(['cost', 'impression', 'click', 'cart_rate', 'dl_rate', 'roi', 'cart_cost', 'click_cost',
    'imp_uv_add_cost', 'interest_add_cost', 'first_pay_add_cost', 'repeat_pay_add_cost'] as const),
}));
const memberValueOutput = z.object({
  ...itemReportIdentity, start_date: reportDate, end_date: reportDate, end_date_source: dateSource,
  effective_days: z.literal(1), attribution_model_id: z.literal(1), report: memberValueReport,
});

export async function dmpInsightMemberValueDifferenceTool(params: {
  item_id: string; start_date?: string; end_date?: string; period?: number;
}) {
  const identity = reportIdentity();
  const result = await getInsightMemberValueDifference(reportParams(params));
  return {
    ...identity, item_id: params.item_id, start_date: result.startDate,
    end_date: result.endDate, end_date_source: result.endDateSource,
    effective_days: 1, attribution_model_id: 1, report: readListReport(memberValueReport, result.report),
  };
}

export const dmpInsightCrowdAnalysisSchema = { item_id: positiveItemId, period: z.int().positive().default(30).describe('画像及特征统一分析周期天数；实际可用日期分别返回') };

export async function dmpInsightCrowdAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightCrowdAnalysis(reportParams(params));
}

export const dmpInsightAudienceReportSchema = {
  item_id: assetFlowInput.item_id,
  view: z.enum(['detail_view', 'features']).describe('商详浏览画像或商品人群特征'),
  period: z.int().positive().optional().describe('分析周期天数，商详浏览默认 1，人群特征默认 30'),
};

const audienceSelection = z.object({ id: optionalValue, name: optionalLabel });
const detailAudienceReport = z.object({
  list: z.array(audienceSelection).nullish(),
  selectTagOptionSet: z.unknown().nullish(),
}).nullable();
// The live detail-view crowd is a nested selection tree whose leaves carry
// tag ids, option group ids and display names. Keep those business fields but
// drop unbounded or credential-like keys instead of collapsing nodes to {}.
function boundedAudienceNode(value: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 200).map(item => boundedAudienceNode(item, depth + 1));
  if (typeof value === 'string') return value.slice(0, 512);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 40)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) ||
        /cookie|token|auth|csrf|credential|password|secret/i.test(key)) continue;
    out[key] = boundedAudienceNode(item, depth + 1);
  }
  return out;
}
const crowdFeatureReport = listReport(z.object({
  crowdName: z.string(), ...optionalMetrics(['ctr', 'cvr', 'coverage', 'coverageRate', 'portion'] as const),
}));
const audienceDate = z.object({ latestDate: reportDate }).nullable();
const audienceReportScope = { ...itemReportIdentity, period: z.int().positive(), date: audienceDate };
const audienceReportOutput = z.discriminatedUnion('view', [
  z.object({ ...audienceReportScope, view: z.literal('detail_view'), report: detailAudienceReport }),
  z.object({ ...audienceReportScope, view: z.literal('features'), report: crowdFeatureReport }),
]);

export async function dmpInsightAudienceReportTool(params: {
  item_id: string; view: 'detail_view' | 'features'; period?: number;
}) {
  const identity = reportIdentity();
  const result = await getInsightAudienceReport({ itemId: params.item_id, view: params.view, period: params.period });
  const date = readDmpReportDate(result.date && typeof result.date === 'object' && 'latestDate' in result.date
    ? result.date.latestDate : result.date);
  const report = params.view === 'detail_view'
    ? projectDetailAudienceReport(readReport(detailAudienceReport, result.report)) : readListReport(crowdFeatureReport, result.report);
  return {
    ...identity, item_id: params.item_id, view: params.view, period: result.period,
    date: date && { latestDate: date.date }, report,
  };
}

function projectDetailAudienceReport(report: { list?: Array<{ id?: unknown; name?: unknown }> | null;
  selectTagOptionSet?: unknown } | null) {
  if (!report) return null;
  const projected: { list?: Array<{ id?: unknown; name?: unknown }>; selectTagOptionSet?: unknown } = {};
  if (report.list) projected.list = report.list;
  if (report.selectTagOptionSet !== undefined && report.selectTagOptionSet !== null) {
    projected.selectTagOptionSet = boundedAudienceNode(report.selectTagOptionSet);
  }
  return projected;
}

export const dmpInsightRelatedAudienceInput = { item_id: positiveItemId };
const audiencePercent = z.number().min(0).max(100).nullable();
export const dmpInsightRelatedAudienceOutput = z.strictObject({
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), item_id: positiveItemId,
  related_audience: z.strictObject({
    status: z.enum(['results', 'unavailable', 'permission_denied']),
    metrics: z.strictObject({
      returning_product_customer_percent: audiencePercent,
      new_product_returning_store_customer_percent: audiencePercent,
      new_store_returning_category_customer_percent: audiencePercent,
      new_category_customer_percent: audiencePercent,
    }),
  }),
  category_interests: z.strictObject({
    status: z.enum(['results', 'empty', 'unavailable', 'permission_denied']),
    skipped_rows: z.int().nonnegative(),
    rows: z.array(z.strictObject({ position: z.int().positive(), category_id: positiveItemId, category_name: z.string().nullable(),
      interest_rate: z.number().min(0).max(1).nullable() })),
  }),
});

function readAudienceRate(value: unknown, maximum: number) {
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const numeric = typeof value === 'string' && decimal.test(value.trim()) ? Number(value) : value;
  return typeof numeric === 'number' && Number.isFinite(numeric) && numeric >= 0 && numeric <= maximum ? numeric : null;
}

function relatedAudienceRecord(data: unknown): Record<string, unknown> | null {
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

export async function dmpInsightRelatedAudienceTool(
  args: z.infer<z.ZodObject<typeof dmpInsightRelatedAudienceInput>>,
): Promise<z.infer<typeof dmpInsightRelatedAudienceOutput>> {
  const identity = reportIdentity();
  const { itemId, audience, categories } = await getInsightRelatedAudience(args.item_id);
  const audienceRecord = relatedAudienceRecord(audience.data);
  const metrics = {
    returning_product_customer_percent: readAudienceRate(audienceRecord?.itemOldUv, 100),
    new_product_returning_store_customer_percent: readAudienceRate(audienceRecord?.itemNewShopOldUv, 100),
    new_store_returning_category_customer_percent: readAudienceRate(audienceRecord?.shopNewIndustryOldUv, 100),
    new_category_customer_percent: readAudienceRate(audienceRecord?.industryNewUv, 100),
  };
  const related = Object.values(metrics).some(value => value !== null);
  const list = Array.isArray(categories.data) ? categories.data : null;
  const rows = (list ?? []).flatMap((data, index) => {
    const row = relatedAudienceRecord(data);
    const categoryId = readSpuReportId(row?.cate2Id);
    if (!row || !categoryId) return [];
    const categoryName = readDmpReportValue(row.cate2Name);
    return [{ position: index + 1, category_id: categoryId,
      category_name: typeof categoryName === 'string' ? categoryName.trim() : null,
      interest_rate: readAudienceRate(row.rate, 1) }];
  });
  return { ...identity, item_id: itemId,
    related_audience: { status: audience.permissionDenied ? 'permission_denied' : related ? 'results' : 'unavailable', metrics },
    category_interests: { status: categories.permissionDenied ? 'permission_denied' : rows.length ? 'results' :
      list?.length === 0 ? 'empty' : 'unavailable', skipped_rows: (list?.length ?? 0) - rows.length, rows },
  };
}

export const dmpInsightKeywordAnalysisSchema = {
  item_id: positiveItemId, benchmark_id: benchmarkId, page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
};

export async function dmpInsightKeywordAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightKeywordAnalysis(reportParams(params));
}

export const dmpInsightKeywordOverviewSchema = {
  item_id: assetFlowInput.item_id,
  benchmark_id: benchmarkId,
};

const keywordMetrics = ['wordCnt', 'charge', 'pv', 'click', 'ppc', 'alipayAmt', 'roi'] as const;
const keywordOverviewReport = z.object({
  ...optionalMetrics(keywordMetrics),
  ...optionalMetrics(keywordMetrics.map(name => `${name}ComparisonCode` as const)),
}).nullable();
const keywordOverviewOutput = z.object({ ...itemReportIdentity, benchmark_id: benchmarkIdValue, report: keywordOverviewReport });

export async function dmpInsightKeywordOverviewTool(params: { item_id: string; benchmark_id?: BenchmarkId }) {
  const identity = reportIdentity();
  const { benchmarkId, report } = await getInsightKeywordOverview({ itemId: params.item_id, benchmarkId: params.benchmark_id });
  return { ...identity, item_id: params.item_id, benchmark_id: benchmarkId, report: readReport(keywordOverviewReport, report) };
}

const keywordReportKind = z.enum(['delivered_keywords', 'undelivered_keywords']);
export const dmpInsightKeywordReportPageSchema = {
  item_id: assetFlowInput.item_id,
  kind: keywordReportKind.describe('已投放或未投放关键词'),
  page: z.int().min(1).optional().describe('页码，默认 1'),
  page_size: z.int().min(1).max(100).optional().describe('每页条数，默认 5'),
};

const keywordPageReport = z.object({
  list: z.array(z.object({ name: z.string(), ...optionalMetrics(['reachedRate', 'ctr', 'paidCvr', 'paidUv'] as const) })).nullable(),
  pager: z.object({ total: z.union([z.int().nonnegative(), z.string().regex(/^\d+$/)]).nullish() }).nullish(),
}).nullable();
const keywordDateRange = z.object({ minDate: reportDate.nullable(), maxDate: reportDate.nullable() }).nullable();
const keywordPageOutput = z.object({
  ...itemReportIdentity, kind: keywordReportKind, page: z.int().positive(), page_size: z.int().min(1).max(100),
  date_range: keywordDateRange, report: keywordPageReport,
});

export async function dmpInsightKeywordReportPageTool(params: {
  item_id: string; kind: 'delivered_keywords' | 'undelivered_keywords';
  page?: number; page_size?: number;
}) {
  const page = params.page ?? 1;
  const pageSize = params.page_size ?? 5;
  const identity = reportIdentity();
  const result = await getInsightKeywordReportPage({ itemId: params.item_id, kind: params.kind, page, pageSize });
  const range = result.dateRange;
  const dateRange = range && typeof range === 'object' ? {
    minDate: readDmpReportDate('minDate' in range && range.minDate)?.date ?? null,
    maxDate: readDmpReportDate('maxDate' in range && range.maxDate)?.date ?? null,
  } : null;
  return {
    ...identity, item_id: params.item_id, kind: params.kind, page, page_size: pageSize,
    date_range: dateRange, report: readReport(keywordPageReport, result.report),
  };
}

export const dmpInsightStandaloneTextSchemas = {
  dmp_insight_get_asset_transfer_channels: assetTransferChannelOutput,
  dmp_insight_get_asset_channel_contribution: contributionReport,
  dmp_insight_get_channel_distribution: channelDistributionOutput,
  dmp_insight_get_member_value_difference: memberValueOutput,
  dmp_insight_get_audience_report: audienceReportOutput,
  dmp_insight_get_keyword_report_page: keywordPageOutput,
  dmp_insight_get_traffic_indicators: trafficIndicatorsOutput,
  dmp_insight_get_traffic_trend: trafficTrendOutput,
  dmp_insight_get_traffic_channels: trafficChannelOutput,
  dmp_insight_get_keyword_overview: keywordOverviewOutput,
};

export const dmpInsightPeerTransfersSchema = {
  ...assetFlowInput,
  direction: z.enum(['inflow', 'outflow']).describe('同行资产流入或流出'),
  benchmark_id: benchmarkId,
  page: z.int().min(1).max(Number.MAX_SAFE_INTEGER - 1).optional().describe('起始页，默认 1'),
  page_size: z.int().min(1).max(100).optional().describe('单页条数，默认 20'),
};

export async function dmpInsightPeerTransfersTool(params: {
  item_id: string; direction: 'inflow' | 'outflow'; benchmark_id?: BenchmarkId; end_date?: string;
  period?: number; page?: number; page_size?: number;
}) {
  return listInsightPeerAssetTransfers({
    ...reportParams(params), direction: params.direction, page: params.page ?? 1, pageSize: params.page_size ?? 20,
  });
}

export const dmpInsightPromotedItemsSchema = { item_id: positiveItemId, page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional() };
export async function dmpInsightPromotedItemsTool(params: { item_id: string; page?: number; page_size?: number }) {
  const page = params.page ?? 1, pageSize = params.page_size ?? 5;
  const result = await getInsightKeywordReportPage({ itemId: params.item_id, kind: 'delivered_items', page, pageSize });
  return { ...reportIdentity(), item_id: params.item_id, page, page_size: pageSize, date_range: result.dateRange, report: result.report };
}

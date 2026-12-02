import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { reportDayLabel } from '../cdp/report-period.js';
import {
  getDmpReportIdentity, getSpuAssetBenchmarks, getSpuAssetFlowOverview, getSpuAssetFlowSubject, getSpuAssetTransferChannels,
  getSpuPeerAssetTransfers, listShopSpus, readDmpReportValue, readSpuReportId, spuAssetFlowRequest, type SpuAssetFlowSubject,
  getSpuSubject, resolveSpuReportDate, getSpuAssetDistribution, getSpuItemsDates, getSpuItemIndicators, listSpuItems,
  spuItemIndicatorKey, readSpuReportDays, type SpuLinkedItemRow,
  getSpuAudienceSelection, getLeafAudienceCoverage, getLeafAudienceTagCharts,
  getSpuAssetTrend, getSpuActiveTouchpoints, readSpuTouchpointId, spuTouchpointId,
  getSpuAudienceOpportunity,
  getDmpBenchmarkPools,
} from '../dmp/index.js';
import {
  audienceBucket, audienceTag, tagChartStatus, matchAudienceRows, readAudienceChart, readAudienceReport, readAudienceTags,
  type AudienceChart,
} from './dmp-audience-report.js';

const catalogId = z.string().trim().regex(/^(?!0+$)\d{1,32}$/);
const date = z.iso.date().refine(day => !day.startsWith('0000-'));
const period = z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(15), z.literal(30)]);
const direction = z.enum(['inflow', 'deepen', 'outflow']);
const transferType = { inflow: 1, deepen: 3, outflow: 2 } as const;
const reportStatus = z.enum(['results', 'empty', 'unavailable', 'permission_denied']);
const nullableMetric = z.union([z.number(), z.string()]).nullable();
const identityFields = { tab_id: z.string(), account_id: z.string(), store_id: z.string() };
const scopeFields = { spu_id: catalogId, spu_name: z.string().nullable(), category_name: z.string().nullable() };
const dateRange = z.strictObject({ min_date: date.nullable(), max_date: date });
const benchmarkEntry = z.strictObject({ benchmark_id: catalogId, name: z.string().nullable() });
const poolType = z.enum(['item', 'spu']);
const poolInteger = z.int().nonnegative().nullable();
const poolEntry = benchmarkEntry.extend({
  category_name: z.string().nullable(), type_code: poolInteger, type_label: z.enum(['系统预设', '自定义']).nullable(),
  created_at_text: z.string().nullable(), disabled: z.boolean().nullable(), locked: z.boolean().nullable(),
});

function spuIdentity() {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { tab_id: tabId, account_id: accountId, store_id: storeId };
}

function reportLabel(value: unknown): string | null {
  return typeof value === 'string' && readDmpReportValue(value) !== null ? value.trim() : null;
}

function cohortShape<Row extends z.ZodType>(row: Row) {
  return z.strictObject({ status: reportStatus, skipped_rows: z.int().nonnegative(), rows: z.array(row) });
}

function reportCohort<Raw, Row>(data: Raw[] | null, permissionDenied: boolean, read: (entry: Raw) => Row | null) {
  const rows = (data ?? []).map(read).filter(row => row !== null);
  const status: z.infer<typeof reportStatus> = permissionDenied ? 'permission_denied'
    : rows.length > 0 ? 'results' : data?.length === 0 ? 'empty' : 'unavailable';
  return { status, skipped_rows: (data?.length ?? 0) - rows.length, rows };
}

export const dmpBenchmarkPoolsInput = {
  subject_type: poolType.describe('标杆池主体，item 为商品，spu 为 SPU'),
  subject_id: catalogId.describe('当前会话可访问的商品或 SPU 编号'),
};
export const dmpBenchmarkPoolsOutput = z.strictObject({
  ...identityFields, subject_type: poolType, subject_id: catalogId, category_id: catalogId,
  ...cohortShape(poolEntry).shape,
  quota: z.strictObject({ used: poolInteger, total: poolInteger, remaining: poolInteger }),
});

export async function dmpBenchmarkPoolsTool(
  args: z.infer<z.ZodObject<typeof dmpBenchmarkPoolsInput>>,
): Promise<z.infer<typeof dmpBenchmarkPoolsOutput>> {
  const identity = spuIdentity();
  const { subject_type } = args;
  const { subjectId, categoryId, catalog, permissionDenied } = await getDmpBenchmarkPools(subject_type, args.subject_id);
  const report = reportCohort(catalog?.list ?? null, permissionDenied, (row): z.infer<typeof poolEntry> | null => {
    if (!row || !readSpuReportId(row.benchmarkId)) return null;
    const type_code = row.type ?? null;
    const type_label = type_code === 1 || type_code === 11 ? '系统预设'
      : type_code === 2 || (subject_type === 'item' && type_code === 21) ? '自定义' : null;
    const createdAt = readDmpReportValue(row.createtime);
    return { benchmark_id: String(row.benchmarkId), name: reportLabel(row.benchmarkName), category_name: reportLabel(row.cateName),
      type_code, type_label, created_at_text: createdAt === null ? null : String(createdAt).trim(),
      disabled: row.disable ?? null, locked: row.locked ?? null };
  });
  return { ...identity, subject_type, subject_id: subjectId, category_id: categoryId, ...report,
    quota: { used: catalog?.quota?.used ?? null, total: catalog?.quota?.total ?? null, remaining: catalog?.quota?.remaining ?? null } };
}

const categoryField = { level1: 'cate1Id', level2: 'cate2Id', leaf: 'leafCateId' } as const;
const categoryFilter = z.strictObject({ level: z.enum(['level1', 'level2', 'leaf']), id: catalogId });

export const dmpShopSpuListInput = {
  page: z.int().positive().optional().describe('页码，默认 1，每页 10 条'),
  keyword: z.string().trim().min(1).max(256).optional().describe('平台 SPU 搜索关键词'),
  category: categoryFilter.optional().describe('按指定层级的店铺类目筛选'),
};
export const dmpShopSpuListOutput = z.strictObject({
  ...identityFields, ...cohortShape(z.strictObject(scopeFields)).shape,
  page: z.int().positive(), page_size: z.literal(10), total_count: z.int().nonnegative().nullable(),
  next_page: z.int().positive().nullable(),
});

function spuPagination(page: number, page_size: 10, rows: unknown[] | null, total_count: number | null) {
  const count = rows?.length ?? 0;
  if (count > page_size || (total_count !== null && count > 0 && (page - 1) * page_size + count > total_count)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return { page, page_size, total_count, next_page: count > 0 && total_count !== null && page * page_size < total_count ? page + 1 : null };
}

export async function dmpShopSpuListTool(args: z.infer<z.ZodObject<typeof dmpShopSpuListInput>>) {
  const identity = spuIdentity();
  const page = args.page ?? 1;
  const page_size = 10 as const;
  const filters = args.category ? { [categoryField[args.category.level]]: args.category.id } : {};
  const data = await listShopSpus({ page, pageSize: page_size, keyword: args.keyword, ...filters });
  const report = reportCohort(data.list, false, row => {
    const id = readSpuReportId(row?.id);
    return id ? { spu_id: id, spu_name: reportLabel(row?.name), category_name: reportLabel(row?.cateName) } : null;
  });
  return { ...identity, ...report, ...spuPagination(page, page_size, data.list, data.total) };
}

const spuReference = { spu_id: catalogId.describe('当前账号可访问的 SPU ID，可从 dmp_list_shop_spus 获取') };
const benchmarkSelector = { benchmark_id: catalogId.optional().describe('标杆 ID，省略时使用平台目录首项') };

export const dmpSpuFlowContextInput = { ...spuReference, ...benchmarkSelector };
export const dmpSpuFlowContextOutput = z.strictObject({
  ...identityFields, ...scopeFields, identity_date_range: dateRange, flow_date_range: dateRange, ...cohortShape(benchmarkEntry).shape,
  selected_benchmark: benchmarkEntry.nullable(),
});

function summarizeRange(range: SpuAssetFlowSubject['flowDates']) {
  return { min_date: range.start, max_date: range.end.date };
}

function subjectFields(subject: Awaited<ReturnType<typeof getSpuSubject>>) {
  return { spu_id: subject.id, spu_name: reportLabel(subject.name), category_name: reportLabel(subject.category) };
}

async function readVerifiedBenchmarks(subject: Parameters<typeof getSpuAssetBenchmarks>[0], requested?: string) {
  const { data, permissionDenied } = await getSpuAssetBenchmarks(subject);
  const read = (row: Record<string, unknown> | null) => {
    return row && readSpuReportId(row.benchmarkId) ? { benchmark_id: String(row.benchmarkId), name: reportLabel(row.benchmarkName) } : null;
  };
  const options = reportCohort(data, permissionDenied, read);
  if (requested === undefined) return { ...options, selected_benchmark: read(data?.[0] ?? null) };
  if (permissionDenied) throw new CdpPageError('PERMISSION_DENIED');
  const matches = options.rows.filter(row => row.benchmark_id === requested);
  const selected_benchmark = matches[0];
  if (!selected_benchmark || matches.some(row => row.name !== selected_benchmark.name)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  return { ...options, selected_benchmark };
}

export async function dmpSpuFlowContextTool(args: z.infer<z.ZodObject<typeof dmpSpuFlowContextInput>>) {
  const identity = spuIdentity();
  const subject = await getSpuAssetFlowSubject(args.spu_id);
  const benchmarks = await readVerifiedBenchmarks(subject, args.benchmark_id);
  return { ...identity, ...subjectFields(subject), identity_date_range: summarizeRange(subject.identityDates),
    flow_date_range: summarizeRange(subject.flowDates), ...benchmarks };
}

const reportOptions = {
  ...spuReference, end_date: date.optional().describe('资产流动截止日期，省略时取该报表最新日期'),
  period: period.optional().describe('近 1、3、7、15 或 30 天，默认 30'),
};
const reportScope = {
  ...identityFields, ...scopeFields, spu_info_date: date, flow_date_range: dateRange,
  end_date: date, end_date_source: z.enum(['platform', 'requested']), period,
};
const benchmarkFields = { benchmark_status: reportStatus, selected_benchmark: benchmarkEntry.nullable() };

async function prepareSpuReport(args: z.infer<z.ZodObject<typeof reportOptions>>) {
  const identity = spuIdentity();
  const subject = await getSpuAssetFlowSubject(args.spu_id);
  const request = spuAssetFlowRequest(subject, args.period ?? 30, args.end_date);
  return {
    subject,
    meta: { ...identity, ...subjectFields(subject), spu_info_date: subject.identityDates.end.date,
      flow_date_range: summarizeRange(subject.flowDates), end_date: request.endDate, end_date_source: request.endDateSource,
      period: request.scope.period },
    scope: request.scope,
  };
}

async function readSpuComparison<Meta, Row, Result>(
  { subject, meta }: { subject: Parameters<typeof getSpuAssetBenchmarks>[0]; meta: Meta },
  benchmarkId: string | undefined,
  read: (benchmarkId?: string) => Promise<{ data: Row[] | null; permissionDenied: boolean }>,
  project: (row: Row) => Result | null,
) {
  const { status, selected_benchmark } = await readVerifiedBenchmarks(subject, benchmarkId);
  const own = await read();
  const peer = selected_benchmark ? await read(selected_benchmark.benchmark_id) : null;
  return { ...meta, benchmark_status: status, selected_benchmark,
    own: reportCohort(own.data, own.permissionDenied, project),
    benchmark: peer ? reportCohort(peer.data, peer.permissionDenied, project) : null };
}

export const dmpSpuFlowOverviewInput = { ...reportOptions, ...benchmarkSelector };
const overviewRow = z.strictObject({
  status_id: catalogId.nullable(), status_name: z.string().nullable(),
  inflow_uv: nullableMetric, inflow_rate: nullableMetric, outflow_uv: nullableMetric, outflow_rate: nullableMetric,
  deepen_uv: nullableMetric, deepen_rate: nullableMetric,
});
const overviewCohort = cohortShape(overviewRow);
export const dmpSpuFlowOverviewOutput = z.strictObject({
  ...reportScope, ...benchmarkFields, own: overviewCohort, benchmark: overviewCohort.nullable(),
});

export async function dmpSpuFlowOverviewTool(args: z.infer<z.ZodObject<typeof dmpSpuFlowOverviewInput>>) {
  const prepared = await prepareSpuReport(args);
  return readSpuComparison(prepared, args.benchmark_id, id => getSpuAssetFlowOverview(prepared.scope, id), row => {
    if (!row) return null;
    const status_id = readSpuReportId(row.statusId);
    const status_name = reportLabel(row.statusName);
    return status_id || status_name ? { status_id, status_name, inflow_uv: readDmpReportValue(row.inflowUv),
      inflow_rate: readDmpReportValue(row.inflowUvRate), outflow_uv: readDmpReportValue(row.outflowUv),
      outflow_rate: readDmpReportValue(row.outflowUvRate), deepen_uv: readDmpReportValue(row.deepenUv),
      deepen_rate: readDmpReportValue(row.deepenRate) } : null;
  });
}

const transferMetrics = { total_uv: nullableMetric, v1_uv: nullableMetric, v2_uv: nullableMetric, i_uv: nullableMetric, e_uv: nullableMetric };
function readTransferMetrics(raw: Record<string, unknown>, includeV1 = true) {
  return { total_uv: readDmpReportValue(raw.viewUv), v1_uv: includeV1 ? readDmpReportValue(raw.v1Uv) : null,
    v2_uv: readDmpReportValue(raw.v2Uv), i_uv: readDmpReportValue(raw.iUv), e_uv: readDmpReportValue(raw.eUv) };
}

const channelReference = z.strictObject({ key: z.string().nullable(), name: z.string().nullable() });
const channelCohort = cohortShape(z.strictObject({ path: z.array(channelReference).min(1), ...transferMetrics }));
export const dmpSpuTransferChannelsInput = {
  ...dmpSpuFlowOverviewInput,
  direction: direction.optional().describe('默认流入。页面提供流入和加深渠道，流出为共用接口扩展，实际覆盖待授权账号对账'),
};
export const dmpSpuTransferChannelsOutput = z.strictObject({
  ...reportScope, ...benchmarkFields, direction, own: channelCohort, benchmark: channelCohort.nullable(),
});

export async function dmpSpuTransferChannelsTool(args: z.infer<z.ZodObject<typeof dmpSpuTransferChannelsInput>>) {
  const prepared = await prepareSpuReport(args);
  const direction = args.direction ?? 'inflow';
  const report = await readSpuComparison(prepared, args.benchmark_id,
    id => getSpuAssetTransferChannels(prepared.scope, transferType[direction], id), row => {
      const path = row.path.map(node => {
        const rawKey = readDmpReportValue(node?.key);
        return { key: rawKey === null ? null : String(rawKey), name: reportLabel(node?.name) };
      });
      const node = path.at(-1);
      return row.measures && (node?.key || node?.name)
        ? { path, ...readTransferMetrics(row.measures, direction !== 'deepen') } : null;
    });
  return { ...report, direction };
}

const detailDirections = z.enum(['inflow', 'outflow']);
const statusFilter = z.union([z.literal(0), z.literal(8001), z.literal(8002), z.literal(8003), z.literal(8004)]);
const detailRow = z.strictObject({ subject_id: catalogId.nullable(), name: z.string().nullable(), ...transferMetrics });
export const dmpSpuPeerTransfersInput = {
  ...reportOptions, direction: detailDirections.optional().describe('流入或流出，默认流入'),
  status_id: statusFilter.optional().describe('流入按同行资产状态筛选，流出按本品资产状态筛选。0 为总体及默认值'),
};
export const dmpSpuPeerTransfersOutput = z.strictObject({
  ...reportScope, direction: detailDirections, status_id: statusFilter, ...cohortShape(detailRow).shape,
});

export async function dmpSpuPeerTransfersTool(args: z.infer<z.ZodObject<typeof dmpSpuPeerTransfersInput>>) {
  const { meta, scope } = await prepareSpuReport(args);
  const direction = args.direction ?? 'inflow';
  const status_id = args.status_id ?? 0;
  const result = await getSpuPeerAssetTransfers(scope, transferType[direction], status_id);
  const report = reportCohort(result.data, result.permissionDenied, row => {
    if (!row) return null;
    const subject_id = readSpuReportId(row.subjectId);
    const name = reportLabel(row.name);
    return subject_id || name ? { subject_id, name, ...readTransferMetrics(row) } : null;
  });
  return { ...meta, ...report, direction, status_id };
}

const spuDateSelector = { ...spuReference, end_date: date.optional().describe('报表截止日期，省略时使用该报表的最新日期') };
const endDateFields = { spu_info_date: date, end_date: date, end_date_source: z.enum(['platform', 'requested']) };
const distributionRow = z.strictObject({
  status_id: z.union([z.literal('0'), catalogId]), status_name: z.string().nullable(),
  layer_key: z.string().nullable(), layer_name: z.string().nullable(),
  uv: nullableMetric, uv_growth_rate: nullableMetric, product_arpu_yuan: nullableMetric, category_arpu_yuan: nullableMetric,
});
const distributionCohort = cohortShape(distributionRow);

export const dmpSpuAssetDistributionInput = { ...spuDateSelector, ...benchmarkSelector };
const assetOverviewFields = { ...identityFields, ...scopeFields, ...endDateFields, asset_date_range: dateRange };
export const dmpSpuAssetDistributionOutput = z.strictObject({
  ...assetOverviewFields,
  ...benchmarkFields, own: distributionCohort, benchmark: distributionCohort.nullable(),
});

async function prepareSpuAssetOverview(args: z.infer<z.ZodObject<typeof spuDateSelector>>) {
  const identity = spuIdentity();
  const subject = await getSpuSubject(args.spu_id);
  const { endDate, wireEndDate, endDateSource } = resolveSpuReportDate(subject.identityDates, args.end_date);
  const meta = { ...identity, ...subjectFields(subject), spu_info_date: subject.identityDates.end.date,
    asset_date_range: summarizeRange(subject.identityDates), end_date: endDate, end_date_source: endDateSource };
  return { subject, meta, scope: { subjectId: subject.id, endDate: wireEndDate } };
}

export async function dmpSpuAssetDistributionTool(args: z.infer<z.ZodObject<typeof dmpSpuAssetDistributionInput>>) {
  const prepared = await prepareSpuAssetOverview(args);
  const { subjectId, endDate } = prepared.scope;
  return readSpuComparison(prepared, args.benchmark_id, id => getSpuAssetDistribution(subjectId, endDate, id), row => {
    const statusId = row?.statusId === '0' ? '0' : readSpuReportId(row?.statusId);
    if (!row || !statusId) return null;
    return {
      status_id: statusId, status_name: reportLabel(row.statusName),
      layer_key: reportLabel(row.laminationKey), layer_name: reportLabel(row.laminationName),
      uv: readDmpReportValue(row.uv), uv_growth_rate: readDmpReportValue(row.uvGrowthRate),
      product_arpu_yuan: readDmpReportValue(row.arpu), category_arpu_yuan: readDmpReportValue(row.cateArpu),
    };
  });
}

const overviewStatusId = z.literal([0, 8001, 8002, 8003, 8004, 8005]);
const benchmarkReadStatus = z.enum(['not_selected', 'included', 'permission_denied']);
const chartInput = { ...dmpSpuAssetDistributionInput,
  status_id: overviewStatusId.optional().describe('资产层 0、8001 至 8005，默认 0 总体') };
const chartFields = { ...assetOverviewFields, ...benchmarkFields, benchmark_read_status: benchmarkReadStatus, status_id: overviewStatusId };
const chartMeasures = { own_uv: nullableMetric, benchmark_uv: nullableMetric };

async function readSpuBenchmarkChart<T>(benchmarkId: string | undefined, read: (id?: string) => Promise<{
  data: T | null; permissionDenied: boolean;
}>) {
  const paired = await read(benchmarkId);
  const benchmark_read_status: z.infer<typeof benchmarkReadStatus> = benchmarkId === undefined ? 'not_selected'
    : paired.permissionDenied ? 'permission_denied' : 'included';
  const result = benchmark_read_status === 'permission_denied' ? await read() : paired;
  return { ...result, benchmark_read_status };
}

function previousCalendarMonth(endDate: string) {
  const target = new Date(endDate);
  const day = target.getUTCDate();
  // Day zero moves to the last day of the previous month before applying the original day.
  target.setUTCDate(0);
  if (target.getUTCFullYear() < 1) throw new CdpPageError('REPORT_FILTER_INVALID');
  target.setUTCDate(Math.min(day, target.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

function resolveTrendDay(value: unknown, startDate: string, endDate: string) {
  const parsed = reportDayLabel.safeParse(value);
  if (!parsed.success) return null;
  const label = parsed.data;
  const years = new Set([startDate.slice(0, 4), endDate.slice(0, 4)]);
  const days = label.length === 5 ? [...years].map(year => year + '-' + label)
    : [label.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')];
  const candidates = days.filter(day => date.safeParse(day).success && day >= startDate && day <= endDate);
  return candidates.length === 1 ? candidates[0] : null;
}

export const dmpSpuAssetTrendInput = chartInput;
export const dmpSpuAssetTrendOutput = z.strictObject({
  ...chartFields, begin_date: date, title: z.string().nullable(),
  ...cohortShape(z.strictObject({ date, ...chartMeasures })).shape,
});

export async function dmpSpuAssetTrendTool(args: z.infer<z.ZodObject<typeof dmpSpuAssetTrendInput>>) {
  const { subject, meta, scope } = await prepareSpuAssetOverview(args);
  const begin_date = previousCalendarMonth(meta.end_date);
  const status_id = args.status_id ?? 0;
  const benchmarks = await readVerifiedBenchmarks(subject, args.benchmark_id);
  const { status, selected_benchmark } = benchmarks;
  const chart = await readSpuBenchmarkChart(selected_benchmark?.benchmark_id,
    benchmarkId => getSpuAssetTrend({ ...scope, beginDate: begin_date, statusId: status_id, benchmarkId }));
  const report = reportCohort(chart.data?.rows ?? null, chart.permissionDenied, row => {
    const day = resolveTrendDay(row?.date, begin_date, meta.end_date);
    return row && day ? { date: day, own_uv: readDmpReportValue(row.uv), benchmark_uv: readDmpReportValue(row.benchmarkUv) } : null;
  });
  return { ...meta, status_id, begin_date, title: reportLabel(chart.data?.title), benchmark_status: status, selected_benchmark,
    benchmark_read_status: chart.benchmark_read_status, ...report };
}

const touchpointId = z.string().regex(spuTouchpointId);
const touchpointReference = z.strictObject({ channel_id: touchpointId, name: z.string().nullable() });
const touchpointRow = z.strictObject({ ...touchpointReference.shape, channel_id: touchpointId.nullable(), ...chartMeasures });
export const dmpSpuActiveTouchpointsInput = {
  ...chartInput, channel_path: z.array(touchpointId).max(2).optional().describe('按一级、二级顺序提供父渠道 ID，下钻到下一级'),
};
export const dmpSpuActiveTouchpointsOutput = z.strictObject({
  ...chartFields, channel_path: z.array(touchpointReference).max(2), channel_level: z.literal([1, 2, 3]),
  touchpoint_window_days: z.literal(15), ...cohortShape(touchpointRow).shape,
});

export async function dmpSpuActiveTouchpointsTool(args: z.infer<z.ZodObject<typeof dmpSpuActiveTouchpointsInput>>) {
  const { subject, meta, scope } = await prepareSpuAssetOverview(args);
  const status_id = args.status_id ?? 0;
  const { status, selected_benchmark } = await readVerifiedBenchmarks(subject, args.benchmark_id);
  const readChannel = (channelId: string) => readSpuBenchmarkChart(selected_benchmark?.benchmark_id,
    benchmarkId => getSpuActiveTouchpoints({ ...scope, statusId: status_id, channelId, benchmarkId }));
  const channel_path: Array<z.infer<typeof touchpointReference>> = [];
  let chart = await readChannel('0');
  for (const channelId of args.channel_path ?? []) {
    if (chart.permissionDenied) throw new CdpPageError('PERMISSION_DENIED');
    if (!chart.data?.rows) throw new CdpPageError('PAGE_READ_FAILED');
    const matches = chart.data.rows.filter(row => row?.channelId === channelId);
    if (matches.length !== 1 || !matches[0]) throw new CdpPageError('REPORT_FILTER_INVALID');
    channel_path.push({ channel_id: channelId, name: reportLabel(matches[0].channelName) });
    chart = await readChannel(channelId);
  }
  const report = reportCohort(chart.data?.rows ?? null, chart.permissionDenied, row => {
    if (!row) return null;
    const channel_id = readSpuTouchpointId(row.channelId);
    const name = reportLabel(row.channelName);
    return channel_id || name
      ? { channel_id, name, own_uv: readDmpReportValue(row.uv), benchmark_uv: readDmpReportValue(row.benchmarkUv) } : null;
  });
  return { ...meta, status_id, channel_path, channel_level: ([1, 2, 3] as const)[channel_path.length],
    touchpoint_window_days: 15 as const, benchmark_status: status, selected_benchmark,
    benchmark_read_status: chart.benchmark_read_status, ...report };
}

const linkedPeriod = z.union([z.literal(1), z.literal(7), z.literal(30)]);
const indicatorKey = z.string().regex(spuItemIndicatorKey);
const sortOrder = z.enum(['asc', 'desc']);
const linkedSort = z.strictObject({ indicator_key: indicatorKey, order: sortOrder });
const itemIndicator = z.strictObject({
  key: indicatorKey, name: z.string().nullable(), group: z.string().nullable(), definition: z.string().nullable(),
  value_kind: z.enum(['number', 'decimal', 'ratio']).nullable(), default_visible: z.boolean(), sortable: z.boolean(),
});
const linkedItemRow = z.strictObject({
  item_id: catalogId, name: z.string().nullable(), reserve_price_yuan: nullableMetric,
  listing_status: z.enum(['listed', 'offline', 'unknown']), online_days: z.int().nonnegative().nullable(),
  life_cycle_days: z.int().nonnegative().nullable(), life_cycle_difference: z.string().nullable(),
  life_stages: z.array(z.strictObject({ type: nullableMetric, name: z.string().nullable() })),
  labels: z.array(z.string()),
  metrics: z.array(z.strictObject({ key: indicatorKey, value: nullableMetric, growth_rate: nullableMetric })),
});

export const dmpSpuItemsInput = {
  ...spuDateSelector,
  period: linkedPeriod.optional().describe('关联商品统计周期为 1、7 或 30 天，默认 30'),
  page: dmpShopSpuListInput.page,
  keyword: z.string().trim().min(1).max(256).optional().describe('按关联商品搜索词筛选'),
  sort: linkedSort.optional().describe('按指标目录中的可排序字段升序或降序排列'),
};
export const dmpSpuItemsOutput = z.strictObject({
  ...identityFields, ...scopeFields, ...endDateFields, shop_date_range: dateRange,
  period: linkedPeriod, page: z.int().positive(), page_size: z.literal(10), total_count: z.int().nonnegative().nullable(),
  next_page: z.int().positive().nullable(), sort: linkedSort.nullable(),
  indicator_catalog: cohortShape(itemIndicator), ...cohortShape(linkedItemRow).shape,
});

function projectItemIndicator(row: Record<string, unknown> | null): z.infer<typeof itemIndicator> | null {
  if (!row || typeof row.key !== 'string' || !spuItemIndicatorKey.test(row.key)) return null;
  const valueKind = row.valueType === 0 ? 'number' : row.valueType === 1 ? 'decimal' : row.valueType === 2 ? 'ratio' : null;
  return { key: row.key, name: reportLabel(row.name), group: reportLabel(row.parentKey), definition: reportLabel(row.tips),
    value_kind: valueKind, default_visible: row.default === true, sortable: row.sortable === true };
}

function projectSpuItem(row: SpuLinkedItemRow, allowedMetrics: ReadonlySet<string>): z.infer<typeof linkedItemRow> | null {
  const itemId = readSpuReportId(row?.id);
  if (!row || !itemId) return null;
  const onlineDays = readSpuReportDays(row.onlineDays, -1);
  const cells = new Map<string, z.infer<typeof linkedItemRow>['metrics'][number]>();
  for (const metric of row.indicators ?? []) {
    if (!metric || typeof metric.key !== 'string' || !allowedMetrics.has(metric.key) || cells.has(metric.key)) continue;
    cells.set(metric.key, { key: metric.key, value: readDmpReportValue(metric.value), growth_rate: readDmpReportValue(metric.growthRate) });
  }
  const labels = (row.itemLabels ?? []).map(reportLabel).filter(label => label !== null);
  const lifeStages = (row.lifeCycleList ?? []).flatMap(stage => {
    const type = readDmpReportValue(stage?.type);
    const name = reportLabel(stage?.lifeCycleDesc);
    return type !== null || name !== null ? [{ type, name }] : [];
  });
  return { item_id: itemId, name: reportLabel(row.name), reserve_price_yuan: readDmpReportValue(row.reservePrice),
    listing_status: onlineDays === -1 ? 'offline' : onlineDays !== null ? 'listed' : 'unknown',
    online_days: onlineDays === -1 ? null : onlineDays,
    life_cycle_days: readSpuReportDays(row.lifeCycleDays), life_cycle_difference: reportLabel(row.lifeCycleDiffWithAvg),
    life_stages: lifeStages, labels, metrics: [...cells.values()] };
}

export async function dmpSpuItemsTool(args: z.infer<z.ZodObject<typeof dmpSpuItemsInput>>) {
  const identity = spuIdentity();
  const subject = await getSpuSubject(args.spu_id);
  const shopDates = await getSpuItemsDates();
  const { endDate, wireEndDate, endDateSource } = resolveSpuReportDate(shopDates, args.end_date);
  const indicators = await getSpuItemIndicators();
  const catalog = reportCohort(indicators.data, indicators.permissionDenied, projectItemIndicator);
  const sort = args.sort ?? null;
  if (sort) {
    if (indicators.permissionDenied) throw new CdpPageError('PERMISSION_DENIED');
    const matches = catalog.rows.filter(indicator => indicator.key === sort.indicator_key);
    if (matches.length !== 1 || !matches[0].sortable) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const page = args.page ?? 1;
  const period = args.period ?? 30;
  const pageSize = 10 as const;
  const items = await listSpuItems({ spuId: subject.id, page, pageSize, endDate: wireEndDate, period, keyword: args.keyword,
    orderIndicator: sort?.indicator_key, orderType: sort?.order });
  const metrics = new Set(catalog.rows.map(indicator => indicator.key));
  const report = reportCohort(items.data?.list ?? null, items.permissionDenied, row => projectSpuItem(row, metrics));
  return { ...identity, ...subjectFields(subject), spu_info_date: subject.identityDates.end.date,
    shop_date_range: summarizeRange(shopDates), end_date: endDate, end_date_source: endDateSource, period, sort,
    ...spuPagination(page, pageSize, items.data?.list ?? null, items.data?.total ?? null), indicator_catalog: catalog, ...report };
}

const spuAudienceLayers = z.array(z.literal([8001, 8002, 8003, 8004, 8005])).min(1).max(5)
  .refine(values => new Set(values).size === values.length, '同一组资产层不能重复');
const spuAudienceCoverage = z.strictObject({
  status: z.enum(['results', 'suppressed', 'unavailable', 'permission_denied']),
  value: nullableMetric, chart_available: z.boolean().nullable(), notice: z.string().nullable(),
});
const audienceScope = { ...identityFields, ...scopeFields, spu_info_date: date };
const audienceChartMeta = z.strictObject({
  status: z.enum([...tagChartStatus.options, 'permission_denied']),
  skipped_rows: z.int().nonnegative(), notice: z.string().nullable(),
});
const chartTagId = catalogId.optional().describe('画像目录中的标签 ID，省略时查询可用标签');

export const dmpSpuAudienceProfileInput = {
  ...spuReference,
  status_ids: spuAudienceLayers.optional().describe('选择 8001 至 8005 中一个或多个资产层，默认 [8001]'),
  tag_id: chartTagId,
};
export const dmpSpuAudienceProfileOutput = z.strictObject({
  ...audienceScope, status_ids: spuAudienceLayers, coverage: spuAudienceCoverage,
  tag_status: reportStatus, tags: z.array(audienceTag),
  chart: audienceTag.extend({ ...audienceChartMeta.shape, rows: z.array(audienceBucket) }).nullable(),
});

async function prepareSpuAudience(spuId: string) {
  const identity = spuIdentity();
  const subject = await getSpuSubject(spuId);
  return { ...identity, ...subjectFields(subject), spu_info_date: subject.identityDates.end.date };
}

export const dmpSpuAudienceOpportunityInput = spuReference;
export const dmpSpuAudienceOpportunityOutput = z.strictObject({
  ...audienceScope, status: reportStatus,
  coverage: z.strictObject({ total: nullableMetric, peer_similar_items: nullableMetric,
    same_brand: nullableMetric, lapsed_buyers: nullableMetric }),
});

export async function dmpSpuAudienceOpportunityTool(args: z.infer<z.ZodObject<typeof dmpSpuAudienceOpportunityInput>>) {
  const scope = await prepareSpuAudience(args.spu_id);
  const { data, permissionDenied } = await getSpuAudienceOpportunity(scope.spu_id);
  const coverage = { total: readDmpReportValue(data?.total), peer_similar_items: readDmpReportValue(data?.peerSimilarItems),
    same_brand: readDmpReportValue(data?.sameBrand), lapsed_buyers: readDmpReportValue(data?.lapsedBuyers) };
  const status: z.infer<typeof reportStatus> = permissionDenied ? 'permission_denied' : data?.empty ? 'empty'
    : Object.values(coverage).some(value => value !== null) ? 'results' : 'unavailable';
  return { ...scope, status, coverage };
}

type SpuAudienceLayers = z.infer<typeof spuAudienceLayers>;
type SpuAudienceCoverage = z.infer<typeof spuAudienceCoverage>;

async function readSpuAudienceSide(spuId: string, statusIds: SpuAudienceLayers) {
  const selected = await readAudienceReport(() => getSpuAudienceSelection(spuId, statusIds), true);
  const seed = selected.data;
  const report = seed ? await readAudienceReport(() => getLeafAudienceCoverage(seed), true) : null;
  const data = report?.data;
  const value = readDmpReportValue(data?.coverage);
  const chartAvailable = typeof data?.showChart === 'boolean' ? data.showChart : null;
  const status: SpuAudienceCoverage['status'] = selected.permissionDenied || report?.permissionDenied ? 'permission_denied'
    : data?.suppressed ? 'suppressed' : value === null ? 'unavailable' : 'results';
  const coverage: SpuAudienceCoverage = { status, value, chart_available: chartAvailable, notice: reportLabel(data?.hint) };
  return { status_ids: statusIds, coverage, seed: chartAvailable === true ? seed : null };
}

async function readSpuAudienceCatalog(seed: Record<string, unknown> | null) {
  if (!seed) return { tag_status: 'unavailable', tags: [] } as const;
  const { data, permissionDenied } = await readAudienceReport(() => readAudienceTags(seed), true);
  return { tag_status: permissionDenied ? 'permission_denied' as const : data?.tag_status ?? 'unavailable',
    tags: data?.tags ?? [] };
}

function summarizeSpuAudienceChart(chart: AudienceChart): z.infer<typeof audienceChartMeta> {
  return { status: chart.permissionDenied ? 'permission_denied' : chart.status, skipped_rows: chart.skipped_rows, notice: chart.notice };
}

export async function dmpSpuAudienceProfileTool(args: z.infer<z.ZodObject<typeof dmpSpuAudienceProfileInput>>) {
  const scope = await prepareSpuAudience(args.spu_id);
  const side = await readSpuAudienceSide(scope.spu_id, args.status_ids ?? [8001]);
  const catalog = await readSpuAudienceCatalog(side.seed);
  const result = { ...scope, status_ids: side.status_ids, coverage: side.coverage, ...catalog };
  if (!args.tag_id || !side.seed || catalog.tag_status === 'permission_denied' || catalog.tag_status === 'unavailable') {
    return { ...result, chart: null };
  }
  const tag = catalog.tags.find(tag => tag.id === args.tag_id);
  if (!tag) throw new CdpPageError('REPORT_FILTER_INVALID');
  const [payload] = await getLeafAudienceTagCharts(tag.id, [{ selection: side.seed, isComparison: false }]);
  const chart = readAudienceChart(payload);
  return { ...result, chart: { ...tag, ...summarizeSpuAudienceChart(chart), rows: chart.rows } };
}

export const dmpSpuAudienceComparisonInput = {
  ...spuReference, status_ids: dmpSpuAudienceProfileInput.status_ids,
  comparison_status_ids: spuAudienceLayers.optional().describe('比较组资产层，默认 [8002]'),
  tag_id: catalogId.optional().describe('指定标签比较占比分布，省略时只比较覆盖量'),
};
const spuComparisonSide = z.strictObject({
  status_ids: spuAudienceLayers, coverage: spuAudienceCoverage,
  tag_status: reportStatus.nullable(), tag_available: z.boolean().nullable(), chart: audienceChartMeta.nullable(),
});
export const dmpSpuAudienceComparisonOutput = z.strictObject({
  ...audienceScope, analysis: spuComparisonSide, comparison: spuComparisonSide,
  tag: z.strictObject({ id: catalogId, name: z.string().nullable() }).nullable(),
  rows: z.array(z.strictObject({ analysis: audienceBucket.nullable(), comparison: audienceBucket.nullable(), tgi: z.number().nullable() })),
});

export async function dmpSpuAudienceComparisonTool(args: z.infer<z.ZodObject<typeof dmpSpuAudienceComparisonInput>>) {
  const scope = await prepareSpuAudience(args.spu_id);
  const main = await readSpuAudienceSide(scope.spu_id, args.status_ids ?? [8001]);
  const other = await readSpuAudienceSide(scope.spu_id, args.comparison_status_ids ?? [8002]);
  const sides = [main, other] as const;
  const tagId = args.tag_id;
  const catalogs = tagId ? [await readSpuAudienceCatalog(main.seed), await readSpuAudienceCatalog(other.seed)] : [];
  const tags = catalogs.map(catalog => catalog.tags.find(tag => tag.id === tagId) ?? null);
  const requests = sides.flatMap(({ seed }, index) => seed && tags[index]
    ? [{ index, selection: seed, isComparison: index === 1 }] : []);
  const charts: Array<AudienceChart | null> = [null, null];
  if (tagId) {
    const payloads = await getLeafAudienceTagCharts(tagId, requests);
    requests.forEach(({ index }, offset) => { charts[index] = readAudienceChart(payloads[offset]); });
  }
  const summarizeSide = (index: 0 | 1) => {
    const { status_ids, coverage } = sides[index];
    const tagStatus = catalogs[index]?.tag_status ?? null;
    const chart = charts[index];
    return { status_ids, coverage, tag_status: tagStatus,
      tag_available: tagStatus === 'results' || tagStatus === 'empty' ? Boolean(tags[index]) : null,
      chart: chart ? summarizeSpuAudienceChart(chart) : null };
  };
  return { ...scope, analysis: summarizeSide(0), comparison: summarizeSide(1),
    tag: tagId ? { id: tagId, name: tags[0]?.name ?? tags[1]?.name ?? null } : null,
    rows: matchAudienceRows(charts[0], charts[1]) };
}

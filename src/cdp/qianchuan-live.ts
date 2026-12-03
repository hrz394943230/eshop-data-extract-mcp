import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import {
  condition, dimensionId, entries, exactPageTotal, hasComparisonMetricValue, isQianchuanMetricCode, metricConfiguration, numeric, object,
  parseQianchuanBeijingTime, qianchuanAnchorPresentation, qianchuanDimensionImage, qianchuanTimeBucket,
  readComparisonMetrics, readMetrics, readTimeCell, reportDisplay,
  request, requestStats, requireQianchuanDataset,
  roi2CommonParameters, roi2DimensionsText, roi2Features, roi2MetricConfig, roi2Publication, scopedData, text,
  unpackRow, verifyPagedReport, verifyReportBindings,
} from './qianchuan-material.js';
import type { Clean, RecordValue, Scope } from './qianchuan-material.js';

const frame = '7405161354203512859';
const roomModule = '7405153070042054682';
const anchorModule = '7491227135600803849';
const coreModule = '7438883700923744307';
const funnelModule = '7438883700923760691';
const anchorSource = 'roi2Aweme';
const roomSource = 'roi2_live_list';
const currentRoomSource = 'topLivingCardRoi2';
const coreSource = 'roi2analysisCore';
const trendSource = 'roi2analysisCoreRealTrend';
const funnelSource = 'roi2Funnel';
const reportName = 'qianchuan_roi2_live_analysis_report';
const anchorSort = 'stat_cost_for_roi2';
const roomDefaultSort = 'room_start_time';
const finished = '4';
const ongoing = '2';
const currentRoomLimit = 200;
const liveFlags = ['inSmartInstallmentWhiteList', 'isHitLiveCofundedAdWhiteList', 'hitCommissionFreeUpgrade',
  'inOverallMarketingWhiteList', 'inStarOrAllianceWhiteList', 'inFrozenStarWhiteList', 'Hit24PurPayROI',
  'inGoodsPaymentQcpx', 'uni_net_roi'];
const shanghaiOffset = 8 * 3_600_000;
const dayMs = 86_400_000;
const calendarDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);
export const qianchuanLivePeriods = ['last_7_days', 'yesterday', 'today'] as const;
export const qianchuanLiveTrendGranularities = ['day', 'hour', 'five_minute'] as const;
const trendDimensions = { day: 'stat_time_day', hour: 'stat_time_hour', five_minute: 'stat_time_5_minute' } as const;

type LiveDate = { period?: typeof qianchuanLivePeriods[number]; start_date?: string; end_date?: string };
type LiveList = LiveDate & { page?: number; page_size?: number };
type AnchorArgs = LiveList & { keyword?: string };
type RoomArgs = LiveList & { anchor_id: string; sort_metric?: string; sort_order?: 'asc' | 'desc' };
type AnalysisArgs = LiveDate & { anchor_id: string };
type CoreArgs = AnalysisArgs & { metric_codes?: string[] };
type Granularity = typeof qianchuanLiveTrendGranularities[number];
type TrendArgs = CoreArgs & { granularity?: Granularity };
type Binding = ReadonlyArray<readonly [string, string]>;

async function liveWindow(page: PageProbe, scope: Scope, args: LiveDate, context: 'list' | 'analysis' = 'list') {
  const timestamp = await roi2Publication(page, scope, reportName, 'live');
  const now = Date.now() + shanghaiOffset;
  const today = calendarDay(now);
  const yesterday = calendarDay(now - dayMs);
  const raw = timestamp == null ? 0 : numeric(timestamp);
  if (raw === null || !Number.isSafeInteger(raw) || raw < 0) throw new CdpPageError('PAGE_READ_FAILED');
  const publication = (raw < 1e10 ? raw * 1_000 : raw) + shanghaiOffset;
  if (publication >= Date.parse(today) + dayMs) throw new CdpPageError('PAGE_READ_FAILED');
  const latest_available_date = raw ? calendarDay(publication) : null;
  const producedThrough = latest_available_date ?? yesterday;
  const dateLimit = context === 'analysis' ? producedThrough : today;
  const singleDay = args.period === 'today' ? today : args.period === 'yesterday' ? yesterday : undefined;
  const end_date = args.end_date ?? singleDay ?? producedThrough;
  const start_date = args.start_date ?? singleDay ?? calendarDay(Date.parse(end_date) - 6 * dayMs);
  const hasExplicitWindow = args.start_date !== undefined || singleDay !== undefined;
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (start_date > end_date || end_date > dateLimit ||
      (hasExplicitWindow && start_date < calendarDay(Date.parse(dateLimit) - 89 * dayMs)) ||
      Date.parse(end_date) - Date.parse(start_date) > 6 * dayMs) throw new CdpPageError('REPORT_FILTER_INVALID');
  return { dates: { start_date, end_date, latest_available_date, timezone: 'Asia/Shanghai' as const },
    wire: { StartTime: `${start_date} 00:00:00`, EndTime: `${end_date} 23:59:59` } };
}

function paginationFor(args: LiveList) {
  const page = args.page ?? 1;
  const page_size = args.page_size ?? 10;
  const offset = (page - 1) * page_size;
  if (!Number.isSafeInteger(offset + page_size)) throw new CdpPageError('REPORT_FILTER_INVALID');
  return { page, page_size, offset, wire: { Offset: String(offset), Limit: String(page_size) } };
}

async function liveRows(page: PageProbe, scope: Scope, window: Awaited<ReturnType<typeof liveWindow>>,
  pagination: ReturnType<typeof paginationFor>, bindings: Binding, body: RecordValue & { DataSetKey: string }, source: string) {
  const verify = (context: RecordValue, cells?: RecordValue) => {
    verifyPagedReport(context, body.DataSetKey, window.wire, pagination.wire);
    verifyReportBindings(context, bindings, cells);
  };
  const { stats, rows, summary } = await requestStats(page, scope, window.wire, { ...body, PageParams: {
    Offset: pagination.offset, Limit: pagination.page_size,
  } }, source, 'live', verify);
  const total_count = exactPageTotal(stats, rows, pagination.offset, pagination.page_size);
  const records = rows.map(raw => {
    const result = unpackRow(raw, scope);
    verify(result.row, result.dimensions);
    return result;
  });
  return { report: { ...window.dates, marketing_goal: 'live' as const, page: pagination.page, page_size: pagination.page_size,
    total_count, has_more: pagination.offset + pagination.page_size < total_count,
    status: records.length ? 'results' as const : 'empty' as const }, records, summary };
}

function uniqueId(row: RecordValue, cells: RecordValue, key: string, clean: Clean, seen: Set<string>) {
  const id = dimensionId(cells, key, clean);
  if (row[key] !== undefined && row[key] !== id) throw new CdpPageError('IDENTITY_MISMATCH');
  if (seen.has(id)) throw new CdpPageError('PAGE_CHANGED');
  seen.add(id);
  return id;
}

export async function readQianchuanRoi2LiveAnchors(page: PageProbe, scope: Scope, clean: Clean, args: AnchorArgs) {
  const keyword = args.keyword ?? '';
  if (clean(keyword) !== keyword) throw new CdpPageError('REPORT_FILTER_INVALID');
  const pagination = paginationFor(args);
  const window = await liveWindow(page, scope, args);
  const config = scopedData(await request(page, 'config', scope.advertiserId, { ModuleId: anchorModule }, {}, 'live'), scope);
  const info = object(config.ModuleInfo);
  if (info?.ModuleId !== undefined && info.ModuleId !== anchorModule) throw new CdpPageError('PAGE_READ_FAILED');
  const dataset = requireQianchuanDataset(object(info?.DataSetInfo)?.Identifier, clean);
  const { report, records } = await liveRows(page, scope, window, pagination,
    [['marketing_goal', '2'], ['marketingGoal', '2'], ['adlab_mode_fork', '1']], {
      DataSetKey: dataset, Dimensions: ['anchor_id', 'anchor_name', 'anchor_icon', 'anchor_auth_type', 'anchor_show_id'],
      Metrics: [anchorSort], OrderBy: [{ Field: anchorSort, Type: 2 }], refer: `ecp,${frame},${roomModule},${dataset}`,
      Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
        condition('adlab_mode_fork', '1'), condition('marketing_goal', '2'), condition('anchor_name', keyword),
      ] },
    }, anchorSource);
  const seen = new Set<string>();
  const anchors = records.map(({ row, dimensions: cells }) => ({
    anchor_id: uniqueId(row, cells, 'anchor_id', clean, seen), ...qianchuanAnchorPresentation(cells, clean),
  }));
  return { ...report, sort_metric: anchorSort, anchors };
}

async function liveParameters(page: PageProbe, scope: Scope) {
  const { flags, ab } = await roi2Features(page, scope, liveFlags, 'live');
  const params = roi2CommonParameters(flags, 'live');
  if (flags.inGoodsPaymentQcpx) {
    params.qcpx_smart_coupon_spe = ['1'];
    params.qcpx_smart_coupon_shop = ['1'];
    params.qcpx_smart_coupon_desc = ['1'];
  }
  if (!flags.uni_net_roi) params.pure_settle = ['1'];
  if (!ab.assist_pure_roi_allcut) params.pure_roi_sub = ['1'];
  return params;
}

export async function readQianchuanRoi2LiveSessions(page: PageProbe, scope: Scope, clean: Clean, args: RoomArgs) {
  const { anchor_id } = args;
  if (clean(anchor_id) !== anchor_id || (args.sort_order && !args.sort_metric) ||
      (args.sort_metric && clean(args.sort_metric) !== args.sort_metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const pagination = paginationFor(args);
  const window = await liveWindow(page, scope, args);
  const params = await liveParameters(page, scope);
  const { catalog, dataset } = await roi2MetricConfig(page, scope, clean, roomModule, roomSource, params, 'live');
  const sort_metric = args.sort_metric ?? roomDefaultSort;
  if (sort_metric !== roomDefaultSort && !catalog.some(metric => metric.code === sort_metric && metric.sortable)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const sort_order = args.sort_order ?? 'desc';
  const { report, records, summary } = await liveRows(page, scope, window, pagination,
    [['anchor_id', anchor_id], ['room_status', finished], ['marketing_goal', '2'], ['marketingGoal', '2']], {
      DataSetKey: dataset, Dimensions: ['room_icon', 'room_name', 'room_start_time', 'room_end_time', 'room_id',
        'room_with_anchor_show_id', 'room_status'],
      Metrics: catalog.map(metric => metric.code), OrderBy: [{ Field: sort_metric, Type: sort_order === 'asc' ? 1 : 2 }],
      refer: `ecp,${frame},${roomModule}`, reqFrom: roomSource,
      Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
        condition('room_status', finished), condition('anchor_id', anchor_id),
      ] },
    }, roomSource);
  const seen = new Set<string>();
  const metricsFor = (values: RecordValue) => readMetrics(values, catalog, clean)
    .map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) }));
  const sessions = records.map(({ row, dimensions: cells, metrics }) => {
    const dim = (key: string) => reportDisplay(roi2DimensionsText(cells, key, clean));
    return { room_id: uniqueId(row, cells, 'room_id', clean, seen), name: dim('room_name'),
      anchor_display_id: dim('room_with_anchor_show_id'), started_at_text: dim('room_start_time'), ended_at_text: dim('room_end_time'),
      room_status_code: dim('room_status'), cover_url: qianchuanDimensionImage(cells, 'room_icon', clean), metrics: metricsFor(metrics) };
  });
  const totals = summary ? metricsFor(summary) : [];
  return { ...report, anchor_id, sort_metric, sort_order, sessions,
    summary_metrics: totals.some(metric => metric.value !== null || metric.value_text !== null) ? totals : null };
}

const analysisPage = { Offset: '0', Limit: '-1' };
const comparisonFilter = { ConditionRelationshipType: 1, Conditions: [condition('room_type', 'roi2')] };

async function liveAnalysisContext(page: PageProbe, scope: Scope, clean: Clean, args: CoreArgs, module = coreModule) {
  const { anchor_id, metric_codes } = args;
  const requested = metric_codes ? new Set(metric_codes) : undefined;
  if (clean(anchor_id) !== anchor_id || (metric_codes && (requested?.size !== metric_codes.length ||
      metric_codes.some(code => !isQianchuanMetricCode(code) || clean(code) !== code)))) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await liveWindow(page, scope, args, 'analysis');
  const params = await liveParameters(page, scope);
  const { catalog, dataset } = await roi2MetricConfig(page, scope, clean, module, undefined, params, 'live',
    module === funnelModule ? 'all' : requested);
  const fixed = [condition('advertiser_id', scope.advertiserId), condition('offline_time', 'true')];
  const anchor = condition('anchor_id', anchor_id);
  const report = { ...window.dates, marketing_goal: 'live' as const, anchor_id };
  const verify = (context: RecordValue, dimensions?: RecordValue, wire = window.wire) => {
    verifyPagedReport(context, dataset, wire, analysisPage);
    verifyReportBindings(context, [['anchor_id', anchor_id], ['marketing_goal', '2'], ['marketingGoal', '2']], dimensions);
  };
  const body = { DataSetKey: dataset, refer: `ecp,${frame},${module}`, PageParams: { Offset: 0, Limit: -1 } };
  return { window, catalog, report, verify, body, fixed, anchor };
}

function unpackAnalysisRow(raw: unknown, scope: Scope) {
  const row = object(raw);
  if (!row) throw new CdpPageError('PAGE_READ_FAILED');
  return unpackRow({ ...row, Dimensions: row.Dimensions ?? {} }, scope);
}

function metricAttribute(attributes: unknown, key: string) {
  return entries(attributes).map(object).find(attr => attr?.Key === key)?.Value;
}

export async function readQianchuanRoi2LiveCore(page: PageProbe, scope: Scope, clean: Clean, args: CoreArgs) {
  const { window, catalog, report, verify, body, fixed, anchor } = await liveAnalysisContext(page, scope, clean, args);
  const start = Date.parse(report.start_date);
  const days = (Date.parse(report.end_date) - start) / dayMs + 1;
  const compare_start_date = calendarDay(start - days * dayMs);
  const compare_end_date = calendarDay(start - dayMs);
  const comparison = { RatioStartTime: `${compare_start_date} 00:00:00`, RatioEndTime: `${compare_end_date} 23:59:59` };
  function verifyCore(context: RecordValue, dimensions?: RecordValue) {
    verify(context, dimensions);
    if (context.ComparisonParams === undefined) return;
    const echoed = object(context.ComparisonParams);
    if (!echoed || Object.entries(comparison).some(([key, expected]) => echoed[key] !== undefined && echoed[key] !== expected)) {
      throw new CdpPageError('PAGE_CHANGED');
    }
    if (echoed.Filters === undefined) return;
    const filters = object(echoed.Filters);
    const conditions = entries(filters?.Conditions).map(object);
    const rule = conditions[0];
    if (filters?.ConditionRelationshipType !== 1 || conditions.length !== 1 || rule?.Field !== 'room_type' ||
        rule.Operator !== 7 || JSON.stringify(rule.Values) !== '["roi2"]') throw new CdpPageError('PAGE_CHANGED');
  }
  const { rows, summary } = await requestStats(page, scope, window.wire, {
    ...body, Metrics: catalog.map(metric => metric.code), Dimensions: [], reqFrom: coreSource,
    Filters: { ConditionRelationshipType: 1, Conditions: [...fixed, anchor] },
    ComparisonParams: { ...comparison, Filters: comparisonFilter },
  }, coreSource, 'live', verifyCore);
  for (const raw of rows) {
    const { row, dimensions } = unpackAnalysisRow(raw, scope);
    verifyCore(row, dimensions);
  }
  const values = summary ? readComparisonMetrics(summary, catalog, clean) : [];
  const totals = values.some(hasComparisonMetricValue) ? values : null;
  return { ...report, compare_start_date, compare_end_date, totals, status: totals ? 'results' as const : 'empty' as const };
}

function currentRoomStart(value: string | null) {
  return value && !/^\d{1,9}$/.test(value.trim()) ? parseQianchuanBeijingTime(value, true) : null;
}

export async function readQianchuanRoi2CurrentLiveSessions(page: PageProbe, scope: Scope, clean: Clean) {
  const snapshot = Math.floor(Date.now() / 1_000) * 1_000 + shanghaiOffset;
  const as_of = new Date(snapshot).toISOString().slice(0, 19).replace('T', ' ');
  const wire = { StartTime: `${as_of.slice(0, 10)} 00:00:00`, EndTime: as_of };
  const config = scopedData(await request(page, 'config', scope.advertiserId, { ModuleId: roomModule },
    { reqFrom: currentRoomSource }, 'live'), scope);
  const { candidates, dataset } = metricConfiguration(config, { module: roomModule }, clean,
    { selectedOnly: false, useFrozen: true, authoritative: true, selection: 'all' });
  const datasetKey = requireQianchuanDataset(dataset, clean);
  if (!candidates.length) throw new CdpPageError('PERMISSION_DENIED');
  const saved = metricConfiguration(config, { module: roomModule }, clean,
    { selectedOnly: true, useFrozen: true }).candidates.filter(metric => !metric.dimension);
  if (!saved.length) throw new CdpPageError('PERMISSION_DENIED');
  const base = candidates.find(metric => !metric.dimension && entries(metric.attributes).some(attr => object(attr)?.Key === 'default_metric'));
  const selected = base ? [base] : saved;
  const pageParams = { Offset: '0', Limit: String(currentRoomLimit) };
  const bindings = [['room_status', ongoing], ['marketing_goal', '2'], ['marketingGoal', '2']] as const;
  const verify = (context: RecordValue, dimensions?: RecordValue) => {
    verifyPagedReport(context, datasetKey, wire, pageParams);
    verifyReportBindings(context, bindings, dimensions);
  };
  const { rows, stats } = await requestStats(page, scope, wire, {
    DataSetKey: datasetKey, refer: `ecp,${frame},${roomModule}`, reqFrom: currentRoomSource,
    Dimensions: ['room_icon', 'room_name', 'room_start_time', 'room_end_time', 'room_id', 'room_with_anchor_show_id'],
    Metrics: selected.map(metric => metric.code),
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId), condition('room_status', ongoing)] },
    OrderBy: [{ Field: roomDefaultSort, Type: 1 }], PageParams: { Offset: 0, Limit: currentRoomLimit },
  }, currentRoomSource, 'live', verify);
  if (rows.length > currentRoomLimit) throw new CdpPageError('PAGE_READ_FAILED');
  const total_count = stats.TotalCount == null ? null : exactPageTotal(stats, rows, 0, currentRoomLimit);
  const seen = new Set<string>();
  const sessions = rows.map(raw => {
    const { row, dimensions } = unpackRow(raw, scope);
    verify(row, dimensions);
    const display = (field: string) => reportDisplay(roi2DimensionsText(dimensions, field, clean));
    const platformStart = display('room_start_time');
    const value = object(dimensions.room_start_time)?.Value;
    const rawTime = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
    const start = currentRoomStart(platformStart) ?? currentRoomStart(text(rawTime, clean));
    const started = start?.getTime();
    if (started !== undefined && started > snapshot) throw new CdpPageError('PAGE_CHANGED');
    const displayTime = platformStart && !/^\d+$/.test(platformStart.trim()) ? platformStart : null;
    const started_at_text = displayTime ?? start?.toISOString().slice(0, 19).replace('T', ' ') ?? null;
    return { room_id: uniqueId(row, dimensions, 'room_id', clean, seen), name: display('room_name'),
      anchor_display_id: display('room_with_anchor_show_id'), started_at_text, cover_url: qianchuanDimensionImage(dimensions, 'room_icon', clean),
      duration_minutes: started === undefined ? null : Math.max(1, Math.floor((snapshot - started) / 60_000)) };
  });
  const truncated = total_count === null ? (sessions.length === currentRoomLimit ? null : false) : total_count > currentRoomLimit;
  return { marketing_goal: 'live' as const, timezone: 'Asia/Shanghai' as const, as_of, total_count, truncated, sessions,
    status: sessions.length ? 'results' as const : 'empty' as const };
}

export async function readQianchuanRoi2LiveCoreTrend(page: PageProbe, scope: Scope, clean: Clean, args: TrendArgs) {
  const { catalog, report, verify, body, fixed, anchor } = await liveAnalysisContext(page, scope, clean, args);
  const granularity = args.granularity ?? 'day';
  const dimension = trendDimensions[granularity];
  const attribute = granularity === 'five_minute' ? 'realTrendMetric5Minute' : 'trend_metric';
  const metric_mapping = catalog.map(metric => {
    const mapped = metricAttribute(metric.attributes, attribute);
    const source_code = mapped == null || mapped === '' ? metric.code : mapped;
    if (typeof source_code !== 'string' || !isQianchuanMetricCode(source_code) || clean(source_code) !== source_code) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    return { code: metric.code, source_code };
  });
  const query = {
    ...body, Dimensions: [dimension], reqFrom: trendSource,
    Filters: { ConditionRelationshipType: 1, Conditions: [...fixed, condition('trend', 'true'), condition('room_id_fill_zero', 'true'), anchor] },
    OrderBy: [{ Field: dimension, Type: 1 }],
  };

  async function readSegment(start: string, end: string, codes: string[]): Promise<Map<string, RecordValue>> {
    const wire = { StartTime: `${start} 00:00:00`, EndTime: `${end} 23:59:59` };
    let rows: unknown[];
    try {
      const segment = await requestStats(page, scope, wire, { ...query, Metrics: codes }, trendSource, 'live',
        (context, dimensions) => verify(context, dimensions, wire));
      rows = segment.rows;
      if (segment.stats.TotalCount != null) exactPageTotal(segment.stats, rows, 0, Number.MAX_SAFE_INTEGER);
    } catch (error) {
      if (!(error instanceof CdpPageError) || error.code !== 'PAGE_RESULT_TOO_LARGE') throw error;
      if (start !== end) {
        const startTime = Date.parse(start);
        const days = (Date.parse(end) - startTime) / dayMs;
        const middle = startTime + Math.floor(days / 2) * dayMs;
        const first = await readSegment(start, calendarDay(middle), codes);
        const second = await readSegment(calendarDay(middle + dayMs), end, codes);
        return new Map([...first, ...second]);
      }
      if (codes.length < 2) throw error;
      const mid = Math.ceil(codes.length / 2);
      const first = await readSegment(start, end, codes.slice(0, mid));
      const second = await readSegment(start, end, codes.slice(mid));
      const times = [...new Set([...first.keys(), ...second.keys()])].sort();
      return new Map(times.map(time => [time, { ...first.get(time), ...second.get(time) }]));
    }
    let previous = '';
    return new Map(rows.map(raw => {
      const { row, dimensions, metrics } = unpackRow(raw, scope);
      verify(row, dimensions, wire);
      const time = readTimeCell(dimensions[dimension], clean, value => qianchuanTimeBucket(value, granularity));
      const day = time.slice(0, 10);
      if (day < start || day > end || time <= previous) throw new CdpPageError('PAGE_CHANGED');
      previous = time;
      return [time, Object.fromEntries(codes.filter(code => Object.hasOwn(metrics, code)).map(code => [code, metrics[code]]))];
    }));
  }

  const codes = [...new Set(metric_mapping.map(metric => metric.source_code))];
  const valuesByTime = await readSegment(report.start_date, report.end_date, codes);
  const points = [...valuesByTime].map(([time, metrics]) => {
    const values = Object.fromEntries(metric_mapping.map(metric => [metric.code, Object.hasOwn(metrics, metric.source_code) ? metrics[metric.source_code] : undefined]));
    return { time, metrics: readMetrics(values, catalog, clean).map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) })) };
  });
  const hasResults = points.some(point => point.metrics.some(metric => metric.value !== null || metric.value_text !== null));
  return { ...report, granularity, metric_mapping, status: hasResults ? 'results' as const : 'empty' as const, points: hasResults ? points : [] };
}

function funnelLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 1_024) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const [from_code, to_code] = parsed.map(String).filter(Boolean);
    if (from_code && to_code) return { from_code, to_code };
  } catch { /* A metric without a usable link does not appear in the chart. */ }
  return null;
}

export async function readQianchuanRoi2LiveFunnel(page: PageProbe, scope: Scope, clean: Clean, args: AnalysisArgs) {
  const { window, catalog, report, verify, body, fixed, anchor } = await liveAnalysisContext(page, scope, clean, args, funnelModule);
  const definitions = catalog.filter(metric => metric.definitionType === 1).map(metric => {
    const fromTo = metricAttribute(metric.attributes, 'fromTo');
    return { metric, fromTo, isStage: fromTo === undefined || fromTo === '' };
  });
  const stages = definitions.filter(definition => definition.isStage).map(({ metric }) => {
    const sort = metricAttribute(metric.attributes, 'sort');
    const order = typeof sort === 'number' || typeof sort === 'string' ? Number(sort) : 0;
    return { metric, order: Number.isFinite(order) ? order : 0 };
  }).sort((left, right) => left.order - right.order).map(({ metric }) => metric);
  if (!stages.length) return { ...report, stats_source: null, stage_metrics: [], conversion_rates: [], status: 'empty' as const };
  const rates = definitions.filter(definition => !definition.isStage);
  const positions = new Map(stages.map((metric, index) => [metric.code, index]));
  const chartRates = rates.flatMap(({ metric, fromTo }) => {
    const link = funnelLink(fromTo);
    if (!link) return [];
    const from = positions.get(link.from_code);
    const to = positions.get(link.to_code);
    return from !== undefined && to !== undefined && to > from ? [{ metric, ...link }] : [];
  });

  const { rows, stats, summary } = await requestStats(page, scope, window.wire, {
    ...body, Dimensions: [], Metrics: [...stages.map(metric => metric.code), ...rates.map(({ metric }) => metric.code)],
    Filters: { ConditionRelationshipType: 1, Conditions: [...fixed, anchor] }, reqFrom: funnelSource,
  }, funnelSource, 'live', verify);
  if (stats.TotalCount != null) exactPageTotal(stats, rows, 0, Number.MAX_SAFE_INTEGER);
  const records = rows.map(raw => {
    const result = unpackAnalysisRow(raw, scope);
    verify(result.row, result.dimensions);
    return result.metrics;
  });
  const stats_source = records.length ? 'row' as const : summary ? 'totals' as const : null;
  const values = records[0] ?? summary ?? {};
  const stage_metrics = readMetrics(values, stages, clean).map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) }));
  const byStage = new Map(stage_metrics.map(metric => [metric.code, metric.value]));
  const conversion_rates = readMetrics(values, chartRates.map(({ metric }) => metric), clean).map((observed, index) => {
    const { from_code, to_code } = chartRates[index];
    const value_text = reportDisplay(observed.value_text);
    if (observed.value !== null) {
      return { ...observed, value_text, from_code, to_code, value_source: 'platform' as const };
    }
    const from = byStage.get(from_code);
    const to = byStage.get(to_code);
    const ratio = typeof from === 'number' && from > 0 && typeof to === 'number' && to >= 0 ? to / from : null;
    if (ratio !== null && Number.isFinite(100 * ratio)) {
      return { ...observed, value: ratio, value_text: `${(100 * ratio).toFixed(2)}%`, from_code, to_code, value_source: 'derived' as const };
    }
    return { ...observed, value_text, from_code, to_code, value_source: value_text === null ? null : 'platform' as const };
  });
  const hasResults = [...stage_metrics, ...conversion_rates].some(metric => metric.value !== null || metric.value_text !== null);
  return { ...report, stats_source, stage_metrics, conversion_rates, status: hasResults ? 'results' as const : 'empty' as const };
}

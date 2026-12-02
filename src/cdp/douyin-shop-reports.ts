import { compassIdentifier, isCompassProductDetailPage, readCompassBusinessReport } from './douyin-compass.js';
import { visibleFunctions } from './merchant-page.js';
import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';

type CleanText = (text: string) => string;
const presets = { last_day: [20, 1], last_7_days: [21, 7], last_30_days: [23, 30] } as const;
export const compassReportPresets = ['last_day', 'last_7_days', 'last_30_days'] as const;
export const compassOperateTypes = ['all', 'self_operated', 'partner'] as const;
const operateTypeCodes = { all: '0', self_operated: '1', partner: '2' } as const;
export const compassMetricCode = /^[a-z][a-z0-9_]{0,63}$/;
type PeriodArgs = { period?: keyof typeof presets; start_date?: string; end_date?: string };
type Report = 'transactions' | 'traffic';
const dashboards = {
  v2: { dateType: 'homepage_core_data_qianchuan', indexScene: 'homepage_core_data_qianchuan', additionalPeriods: false,
    route: 'shopTransactions', indexParam: 'selected_index', module: 'core_data' },
  v3: { dateType: 'shop_transaction_overview_v3', indexScene: 'homepage_shop_trade_overview_v3', additionalPeriods: false,
    route: 'shopTransactionsV3', indexParam: 'index_selected', module: 'homepage_core_index' },
} as const;
const trafficReport = { dateType: 'product_flow_analysis', indexScene: 'product_flow_overview', additionalPeriods: true };
const trafficSourceViews = {
  all: { code: '1', scene: 'product_flow_source_all', paged: false },
  self_live: { code: '2', scene: 'product_flow_source_live', paged: true },
  self_product_card: { code: '6', scene: 'product_flow_source_product_card', paged: false },
  self_short_video: { code: '4', scene: 'product_flow_source_video', paged: true },
  partner_creator: { code: '5', scene: 'product_flow_source_cooperate_author', paged: true },
} as const;
export const compassTrafficSources = ['all', 'self_live', 'self_product_card', 'self_short_video', 'partner_creator'] as const;
export const compassTrafficSplits = ['promotion', 'channel'] as const;
export const compassTrafficDrilldownSources = ['self_live', 'self_product_card', 'self_short_video', 'partner_creator'] as const;
export const compassTrafficDeliveryPeriods = ['all', 'no_delivery', 'all_delivery', 'standard_delivery'] as const;
export const compassTrafficFilterId = /^[A-Za-z0-9_.:-]{1,96}$/;
export const compassProductSales = ['all', 'self', 'partner'] as const;
export const compassProductContent = ['all', 'live', 'short_video', 'product_card', 'graphic'] as const;
export const compassProductTerminals = ['all', 'douyin', 'douyin_lite', 'douyin_mall', 'hongguo', 'doubao', 'other'] as const;
export const compassProductStates = ['on_sale', 'blocked', 'off_shelf', 'deleted', 'unknown'] as const;
export const compassProductSalesGroups = ['sku', 'channel'] as const;
export const compassProductSalesPageSizes = [10, 30, 50] as const;
const productDetailContentCodes = { all: '0', live: '1', short_video: '2', product_card: '3', graphic: '5' } as const;
export const compassLiveStates = ['not_started', 'live', 'ended', 'paused'] as const;
export const compassLivePageSizes = [6, 8, 10] as const;
export const compassLiveAccountTypes = ['all', 'self', 'partner'] as const;
type LiveAccountType = typeof compassLiveAccountTypes[number];
export const compassVideoViews = ['self', 'partner'] as const;
export const compassVideoRanges = ['all', 'published_in_period', 'published_before_period'] as const;
export const compassVideoCarts = ['cart', 'non_cart'] as const;
export const compassVideoAds = ['all', 'advertised', 'unadvertised'] as const;
type VideoView = typeof compassVideoViews[number];
const productMetricKey = 'shop_product_list#ecom.compass.product_service#GetProductList';
const productListReport = { dateType: 'shop_product_list', additionalPeriods: false };
const productDetailMetricKey = 'shop_product_detail#product_service#ShopProductDetailCoreDataIndexData';
const productDetailReport = { dateType: 'single_product_detail_long_term', additionalPeriods: false };
const shortVideoReport = { dateType: 'video_rebuild', additionalPeriods: true };
const liveOverviewReport = { dateType: 'live_overview_core_data', additionalPeriods: true };
const liveRoomReport = { dateType: 'live_overview_live_list', additionalPeriods: true };
type TrafficSource = typeof compassTrafficSources[number];
type TrafficSplit = typeof compassTrafficSplits[number];
type TrafficSourceArgs = PeriodArgs & { source?: TrafficSource; split?: TrafficSplit };
type ConversionArgs = PeriodArgs & { source?: TrafficSource; delivery_period?: typeof compassTrafficDeliveryPeriods[number] };
const chineseDayOffset = 8 * 60 * 60;
const secondsPerDay = 86_400;

const transactionIndicators: Record<string, string> = {
  pay_amt: '用户支付金额', pay_cnt: '成交订单数', pay_ucnt: '成交人数', per_usr_pay_amt: '客单价',
  product_show_ucnt: '商品曝光人数', product_click_ucnt: '商品点击人数',
  refund_amt: '成交退款金额(退款时间)', refund_amt_pay_time: '退款金额(支付时间)',
  rfndsuc_amt: '退款金额(退款时间)', rfndsuc_amt_pay_time: '退款金额(支付时间)',
  refund_order_cnt: '退款订单数(退款时间)', refund_order_cnt_pay_time: '退款订单数(支付时间)',
  income_amt: '成交金额', pay_qc_plat_coupon_amt: '千川智能优惠券金额', pay_plat_cost_amt: '电商平台补贴金额',
  deposit_pay_amt: '预售定金', refund_amt_rate: '退款率(支付时间)', refund_cnt: '退款订单数(退款时间)',
  product_click_show_ratio: '商品点击率(次数)', product_pay_click_ratio: '商品点击-成交转化率(次数)',
  saling_refund_amt_rate: '发货前退款率', saled_and_return_refund_amt_rate: '发货后退款率',
};

export const compassMetricUnits = ['currency_fen', 'number', 'ratio', 'text', 'time'] as const;
type MetricUnit = typeof compassMetricUnits[number];
const units: Readonly<Record<string, MetricUnit>> = {
  '1': 'text', '2': 'time', '3': 'currency_fen', '4': 'ratio', '5': 'number',
  str: 'text', time: 'time', price: 'currency_fen', ratio: 'ratio', percent: 'ratio', number: 'number',
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function list(value: unknown): unknown[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function number(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && Math.abs(parsed) <= Number.MAX_SAFE_INTEGER ? parsed : null;
}

function safeText(value: unknown, clean: CleanText, cap = 120): string | null {
  if (typeof value !== 'string' || value.length > cap || clean(value) !== value) return null;
  return value.trim() || null;
}

function day(value: unknown): number | null {
  const timestamp = number(value);
  if (timestamp === null || !Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > 253402271999) return null;
  return Math.floor((timestamp + chineseDayOffset) / secondsPerDay) * secondsPerDay - chineseDayOffset;
}

const isoDate = (midnight: number) => new Date((midnight + chineseDayOffset) * 1000).toISOString().slice(0, 10);
const midnight = (date: string) => Date.parse(`${date}T00:00:00+08:00`) / 1000;
const reportDate = (timestamp: number) => `${isoDate(timestamp).replaceAll('-', '/')} 00:00:00`;

async function reportPeriod(page: PageProbe, report: { dateType: string; additionalPeriods: boolean }, shopId: string, args: PeriodArgs) {
  const path = await page.evaluate('location.pathname');
  if (typeof path !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const response = await readCompassBusinessReport(page, 'reportDates', { data_type: report.dateType, path });
  verifyReport(response, shopId);
  const config = record(response.data);
  const latest = day(config?.max_date);
  if (latest === null || !config) throw new CdpPageError('PAGE_READ_FAILED');
  const modes = new Set([...list(config.common_use_type), ...(report.additionalPeriods ? list(config.no_common_use_type) : [])].map(number));
  const dates = record(config.data_range_map);
  const explicit = args.start_date !== undefined && args.end_date !== undefined
    ? { first: midnight(args.start_date), last: midnight(args.end_date) } : null;
  const preset = args.period ?? 'last_day';
  const [presetCode, days] = presets[preset];
  const mode = !explicit ? presetCode : args.start_date === args.end_date && modes.has(2) ? 2 : 999;
  if (!modes.has(mode)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const limits = record(dates?.[String(mode)]);
  const maxDay = day(limits?.max_date);
  const minDay = day(limits?.min_date);
  const presetRange = minDay !== null && maxDay !== null ? { first: minDay, last: maxDay } :
    { first: latest - (days - 1) * secondsPerDay, last: latest };
  const { first, last } = explicit ?? presetRange;
  const maxRange = mode === 999 ? number(limits?.max_range) || 31 : mode === 2 ? 1 : null;
  const earliest = (mode === 999 ? day(record(dates?.['2'])?.min_date) : minDay) ?? 0;
  const latestForMode = mode === 999 ? latest : Math.min(maxDay ?? latest, latest);
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last || first < earliest || last > latestForMode ||
      (maxRange !== null && (last - first) / secondsPerDay + 1 > maxRange)) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (first <= 0 || last <= 0) throw new CdpPageError('REPORT_FILTER_INVALID');
  const period_type = !explicit ? preset : mode === 2 ? 'day' as const : 'custom' as const;
  return { query: { begin_date: reportDate(first), end_date: reportDate(last), date_type: String(mode), activity_id: '' },
    period: { start_date: isoDate(first), end_date: isoDate(last), latest_available_date: isoDate(latest), period_type, timezone: 'Asia/Shanghai' as const } };
}

function verifyReport(envelope: Record<string, unknown>, shopId: string, query?: Record<string, string>) {
  for (const scope of [envelope, record(envelope.data)]) {
    if (!scope) continue;
    if (Object.hasOwn(scope, 'shop_id')) {
      const raw = scope.shop_id;
      if (!((typeof raw === 'string' && compassIdentifier.test(raw)) || (typeof raw === 'number' && Number.isSafeInteger(raw))) ||
          String(raw) !== shopId) throw new CdpPageError('IDENTITY_MISMATCH');
    }
    if (!query) continue;
    if (query.product_id !== undefined && Object.hasOwn(scope, 'product_id')) {
      const value = scope.product_id;
      const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
      if (id !== query.product_id) throw new CdpPageError('IDENTITY_MISMATCH');
    }
    for (const key of ['begin_date', 'end_date', 'date_type', 'operate_type', 'content_type', 'flow_split',
      'page_no', 'page_size', 'sort_field', 'is_asc', 'category_id_selected', 'ad_delivery_type', 'sug_id', 'sug_content',
      'sale_type', 'terminal_type', 'key_word', 'metric_config_key', 'product_tab', 'account_type', 'author_id', 'cart_type',
      'ad_type', 'range_type', 'search_info', 'user_type', 'a_type', 'keyword', 'index_selected', 'selected_index', 'sales_volume_type',
      'sku_id', 'index_compare'] as const) {
      if (!Object.hasOwn(query, key) || !Object.hasOwn(scope, key)) continue;
      const timestamp = key.endsWith('_date') ? day(scope[key]) : null;
      const actual = timestamp === null ? String(scope[key]) : reportDate(timestamp);
      if (actual !== query[key]) throw new CdpPageError('PAGE_CHANGED');
    }
  }
}

type Indicator = { code: string; label: string };
function indicators(items: unknown[], clean: CleanText, source: 'config' | Report = 'config', configured: readonly Indicator[] = []): Indicator[] {
  const unique = new Map<string, string>();
  for (const item of items) {
    const entry = record(item);
    const code = safeText(source === 'config' ? entry?.index_code : source === 'transactions'
      ? entry?.data_key ?? entry?.index_name : entry?.index_name, clean, 64);
    const label = safeText(source === 'config' ? entry?.index_name : entry?.index_display, clean) ??
      (source === 'transactions' && code && Object.hasOwn(transactionIndicators, code) ? transactionIndicators[code] : null) ??
      // Some report metadata only names the code. Reuse this scene's verified selected label,
      // but never replace an explicitly supplied invalid or redacted report label.
      (source !== 'config' && entry?.index_display === undefined && code
        ? safeText(configured.find(metric => metric.code === code)?.label, clean) : null);
    if (code && label && compassMetricCode.test(code) && !unique.has(code)) unique.set(code, label);
  }
  if (unique.size > 80) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  return [...unique].map(([code, label]) => ({ code, label }));
}

async function readIndicators(page: PageProbe, scene: string, shopId: string, clean: CleanText, includeGroups = false) {
  const envelope = await readCompassBusinessReport(page, 'reportIndicators', { scene_identity: scene });
  verifyReport(envelope, shopId);
  const data = record(envelope.data);
  if (!data && envelope.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  const selected = [...list(data?.selected_index_list)];
  const queue = includeGroups ? [...list(data?.index_group_list)] : [];
  for (let i = 0; i < queue.length; i++) {
    if (i >= 200) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    const group = record(queue[i]);
    if (group?.is_leaf) selected.push(...list(group.index_list));
    else queue.push(...list(group?.index_group_list));
  }
  return indicators(selected, clean);
}

function metricValue(raw: unknown, clean: CleanText) {
  const data = record(raw);
  const reportedUnit = typeof data?.unit === 'string' || typeof data?.unit === 'number' ? String(data.unit) : '';
  const unit = Object.hasOwn(units, reportedUnit) ? units[reportedUnit] : null;
  // Platform NAN marks an unavailable placeholder, including zero-filled rows.
  if (reportedUnit === 'nan' || reportedUnit === '6') return { unit: null, value: null, value_text: null };
  const parsed = unit === 'text' ? null : number(data?.value);
  const value = parsed !== null && clean(String(data?.value)) === String(data?.value) && clean(String(parsed)) === String(parsed) ? parsed : null;
  const value_text = value === null ? safeText(data?.value_str, clean, 160) : null;
  return { unit, value, value_text };
}

function trafficIndex(row: Record<string, unknown>, code: string) {
  const cell = record(record(row.cell_info)?.[code]);
  const index = record(cell?.[`${code}_index_values`]) ?? cell;
  const cellType = number(index?.cell_type);
  return cellType === 2 ? record(index?.index_values)?.value : cellType === 1 ? index?.value : undefined;
}

function reportMetrics(available: Indicator[], row: Record<string, unknown>, clean: CleanText, source: Report) {
  return available.flatMap(metric => {
    const { code } = metric;
    const value = source === 'transactions' ? record(record(row[code])?.index_value)?.value : trafficIndex(row, code);
    return value === undefined || value === null ? [] : [{ ...metric, ...metricValue(value, clean) }];
  });
}

function firstReportRow(data: unknown) {
  if (data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const first = list(data)[0];
  const row = record(first);
  if (first != null && !row) throw new CdpPageError('PAGE_READ_FAILED');
  return row;
}

function availableMetrics<T extends { value: number | null; value_text: string | null }>(metrics: T[]) {
  return metrics.some(metric => metric.value !== null || metric.value_text !== null) ? metrics : [];
}

function shopDashboard(page: PageProbe) {
  return page.evaluate(`(() => {
    ${visibleFunctions}
    const attribute = 'data-dynamic-module-component';
    const selector = '[data-dynamic-module-component="main_data_dashboard_v1"], [data-dynamic-module-component="main_data_dashboard_v3"]';
    const dashboards = [...document.querySelectorAll(selector)].filter(visible);
    if (dashboards.length !== 1) return null;
    return dashboards[0].getAttribute(attribute) === 'main_data_dashboard_v1' ? 'v2' : 'v3';
  })()`);
}

export async function readCompassShopTransactions(page: PageProbe, shopId: string, clean: CleanText,
  args: PeriodArgs & { operate_type?: typeof compassOperateTypes[number] }) {
  const variant = await shopDashboard(page);
  if (variant !== 'v2' && variant !== 'v3') throw new CdpPageError('PAGE_READ_FAILED');
  const dashboard = dashboards[variant];
  const { query, period } = await reportPeriod(page, dashboard, shopId, args);
  const available = (await readIndicators(page, dashboard.indexScene, shopId, clean, variant === 'v2'))
    .filter(({ code }) => Object.hasOwn(transactionIndicators, code));
  const operate_type = args.operate_type ?? 'all';
  const metrics = available.length ? await readTransactionMetrics(page, dashboard, shopId, clean, available, {
    ...query, [dashboard.indexParam]: available.map(metric => metric.code).join(','), operate_type: operateTypeCodes[operate_type],
  }) : [];
  if (await shopDashboard(page) !== variant) throw new CdpPageError('PAGE_CHANGED');
  return { ...period, operate_type, status: metrics.length ? 'results' as const : 'empty' as const, metrics };
}

async function readTransactionMetrics(page: PageProbe, dashboard: typeof dashboards[keyof typeof dashboards], shopId: string,
  clean: CleanText, available: Indicator[], params: Record<string, string>) {
  const result = await readCompassBusinessReport(page, dashboard.route, params);
  verifyReport(result, shopId, params);
  const modules = reportPart(record(result.data)?.module_data, shopId, params);
  const module = reportPart(modules?.[dashboard.module], shopId, params);
  const cards = reportPart(module?.compass_general_multi_index_card_value, shopId, params);
  if (!cards && result.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  const row = firstReportRow(result.data === null ? null : cards?.data);
  if (row) verifyReport(row, shopId, params);
  const meta = indicators(list(cards?.meta), clean, 'transactions');
  const effective = (meta.length ? meta : indicators(list(cards?.basic_meta), clean, 'transactions'))
    .filter(metric => available.some(config => config.code === metric.code));
  if (row && !Array.isArray(cards?.meta) && !Array.isArray(cards?.basic_meta)) throw new CdpPageError('PAGE_READ_FAILED');
  return row ? availableMetrics(reportMetrics(effective, row, clean, 'transactions')) : [];
}

async function trafficCards(page: PageProbe, shopId: string, clean: CleanText, query: Record<string, string>) {
  const available = await readIndicators(page, trafficReport.indexScene, shopId, clean);
  if (!available.length) return { effective: [], row: undefined };
  const params = { ...query, is_activity: 'false', index_selected: available.map(metric => metric.code).join(',') };
  const result = await readCompassBusinessReport(page, 'trafficOverview', params);
  verifyReport(result, shopId, params);
  const row = firstReportRow(result.data);
  if (row) verifyReport(row, shopId, params);
  if (row && !Array.isArray(result.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  return { effective: indicators(list(result.meta), clean, 'traffic'), row };
}

export async function readCompassProductTraffic(page: PageProbe, shopId: string, clean: CleanText, args: PeriodArgs) {
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const { effective, row } = await trafficCards(page, shopId, clean, query);
  const metrics = row ? availableMetrics(reportMetrics(effective, row, clean, 'traffic')) : [];
  return { ...period, status: metrics.length ? 'results' as const : 'empty' as const, metrics, trend_metrics: effective };
}

export async function readCompassProductTrafficTrend(page: PageProbe, shopId: string, clean: CleanText,
  args: PeriodArgs & { metric_codes?: string[] }) {
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const { effective } = await trafficCards(page, shopId, clean, query);
  const requested = args.metric_codes?.map(code => effective.find(metric => metric.code === code)) ?? effective.slice(0, 2);
  if (requested.some(metric => metric === undefined)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const chosen = requested.filter((metric): metric is Indicator => metric !== undefined);
  if (!chosen.length) return { ...period, status: 'empty' as const, series: [] };
  const params = { ...query, is_activity: 'false', index_selected: chosen.map(metric => metric.code).join(',') };
  const result = await readCompassBusinessReport(page, 'trafficTrend', params);
  verifyReport(result, shopId, params);
  const row = firstReportRow(result.data);
  if (row) verifyReport(row, shopId, params);
  const chart = record(record(record(row?.cell_info)?.trend_col)?.trend_col_chart)?.chart;
  if (row != null && !record(chart)) throw new CdpPageError('PAGE_READ_FAILED');
  const axis = record(chart);
  const points = record(axis?.axis_data);
  const chartMetrics = new Set(list(axis?.axis_config).map(item => record(item)?.index_name));
  const series = chosen.flatMap(metric => {
    if (!chartMetrics.has(metric.code)) return [];
    const data = list(points?.[metric.code]);
    if (data.length > 366) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    if (!data.length) return [];
    const unit = record(axis?.unit_type)?.[metric.code];
    return [{ ...metric, points: availableMetrics(data.flatMap(item => {
      const point = record(item);
      const label = safeText(point?.x_str, clean, 48);
      return label ? [{ label, ...metricValue({ unit, value: point?.y }, clean) }] : [];
    })) }];
  }).filter(series => series.points.length);
  return { ...period, status: series.length ? 'results' as const : 'empty' as const, series };
}

function trafficSourceFilters({ source = 'all', split }: TrafficSourceArgs) {
  if (split && source !== 'self_product_card') throw new CdpPageError('REPORT_FILTER_INVALID');
  const selectedSplit = source === 'self_product_card' ? split ?? 'promotion' : null;
  const view = trafficSourceViews[source];
  const request = { content_type: view.code, ...(selectedSplit && { flow_split: selectedSplit === 'promotion' ? 'promote' : 'channel' }) };
  const scene = selectedSplit === 'promotion' ? 'product_flow_source_product_card_promote' : view.scene;
  return { report: { source, split: selectedSplit }, request, scene, paged: view.paged };
}

export async function readCompassTrafficSourceFunnel(page: PageProbe, shopId: string, clean: CleanText, args: TrafficSourceArgs) {
  const source = trafficSourceFilters(args);
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const params = { ...query, ...source.request };
  const response = await readCompassBusinessReport(page, 'trafficSourceFunnel', params);
  verifyReport(response, shopId, params);
  const row = firstReportRow(response.data);
  if (row) verifyReport(row, shopId, params);
  if (row && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const meta = list(response.meta);
  const stages = row ? reportMetrics(indicators(meta.slice(0, 3), clean, 'traffic'), row, clean, 'traffic') : [];
  const conversions = row ? reportMetrics(indicators(meta.slice(3, 6), clean, 'traffic'), row, clean, 'traffic') : [];
  return { ...period, ...source.report, status: availableMetrics([...stages, ...conversions]).length ? 'results' as const : 'empty' as const,
    stages, conversions };
}

const sourceEntities = {
  self_live: ['live_info', 'live_id', 'live_name', 'live_start_time'],
  self_short_video: ['video_info', 'video_id', 'video_title', 'video_publish_time'],
  partner_creator: ['author_info', 'author_id', 'author_name', undefined],
} as const;

function cleanIdentifier(value: unknown, clean: CleanText) {
  const parsed = safeText(typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value, clean, 32);
  return parsed && compassIdentifier.test(parsed) ? parsed : null;
}

function trafficCellTextValue(value: unknown) {
  const raw = record(value);
  return raw?.value_str ?? raw?.value ?? value;
}

function sourceEntity(cells: Record<string, unknown> | undefined, source: TrafficSource, clean: CleanText) {
  if (source === 'all' || source === 'self_product_card') return null;
  const [group, idField, titleField, timeField] = sourceEntities[source];
  const entity = record(cells?.[group]);
  if (!entity) return null;
  const id = cleanIdentifier(trafficCellTextValue(record(entity[idField])?.value), clean);
  const title = safeText(trafficCellTextValue(record(entity[titleField])?.value), clean, 240);
  const time = timeField ? record(entity[timeField])?.value : null;
  const timeText = safeText(trafficCellTextValue(time), clean, 48);
  return id || title || timeText ? { id, title, time_text: timeText } : null;
}

type TrafficSourceRow = {
  channel_path: string[];
  entity: ReturnType<typeof sourceEntity>;
  metrics: ReturnType<typeof reportMetrics>;
};

function trafficSourceRows(data: unknown[], source: TrafficSource, shopId: string, params: Record<string, string>,
  metrics: Indicator[], clean: CleanText) {
  const rows: TrafficSourceRow[] = [];
  let visited = 0;
  function readRows(items: unknown[], path: string[], depth: number) {
    if (depth > 4 && items.length) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    for (const item of items) {
      if (++visited > 250) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
      const row = record(item);
      if (!row) throw new CdpPageError('PAGE_READ_FAILED');
      verifyReport(row, shopId, params);
      const cells = record(row.cell_info);
      const entrance = record(cells?.compass_entrance_prd_show_name);
      const name = record(entrance?.compass_entrance_prd_show_name_value)?.value ?? record(record(cells?.flow_source)?.flow_source_value)?.value;
      const label = safeText(trafficCellTextValue(name), clean);
      const channel_path = label ? [...path, label] : path;
      const entity = sourceEntity(cells, source, clean);
      const values = reportMetrics(metrics, row, clean, 'traffic');
      if (label || entity || values.length) rows.push({ channel_path, entity, metrics: values });
      if (source === 'self_product_card') readRows(list(record(entrance?.child_compass_entrance)?.children), channel_path, depth + 1);
    }
  }
  readRows(data, [], 1);
  return rows;
}

export async function readCompassTrafficSourceDetail(page: PageProbe, shopId: string, clean: CleanText,
  args: TrafficSourceArgs & { page?: number; sort_metric?: string; sort_direction?: 'ascending' | 'descending' }) {
  const source = trafficSourceFilters(args);
  if (!source.paged && args.page !== undefined) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const available = await readIndicators(page, source.scene, shopId, clean);
  const sortMetric = args.sort_metric ?? available[0]?.code;
  if (args.sort_metric && !available.some(metric => metric.code === args.sort_metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const pageNumber = args.page ?? 1;
  const pageSize = 5;
  const pagination = source.paged ? { page: pageNumber, page_size: pageSize, total_rows: null, has_next: null } : null;
  const direction = args.sort_direction ?? 'descending';
  const scope = { ...period, ...source.report, sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (!sortMetric) return { ...scope, status: 'empty' as const, pagination, rows: [] };
  const params = { ...query, ...source.request, page_no: String(pageNumber), page_size: String(pageSize),
    sort_field: sortMetric, is_asc: String(direction === 'ascending'), index_selected: available.map(metric => metric.code).join(',') };
  const response = await readCompassBusinessReport(page, 'trafficSourceDetail', params);
  verifyReport(response, shopId, params);
  const unpagedEcho = !source.paged ? record(response.page_result) : undefined;
  if (unpagedEcho) verifyReport(unpagedEcho, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const data = list(response.data);
  if (data.length && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const effective = indicators(list(response.meta), clean, 'traffic').filter(metric => available.some(config => config.code === metric.code));
  const rows = trafficSourceRows(data, source.report.source, shopId, params, effective, clean);
  return { ...scope, status: rows.length ? 'results' as const : 'empty' as const, rows,
    pagination: pagination && readReportPagination(response, data.length, shopId, params, pageNumber, pageSize) };
}

function readReportPagination(response: Record<string, unknown>, count: number, shopId: string, params: Record<string, string>,
  page: number, page_size: number) {
  const resultPage = record(response.page_result);
  if (resultPage) verifyReport(resultPage, shopId, params);
  const total = number(resultPage?.total);
  const total_rows = total !== null && Number.isSafeInteger(total) && total >= 0 ? total : null;
  if (count > page_size || (count && total_rows !== null && total_rows < (page - 1) * page_size + count)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  return { page, page_size, total_rows, has_next: total_rows === null ? (count ? null : false) : page * page_size < total_rows };
}

export async function readCompassTrafficLossSummary(page: PageProbe, shopId: string, clean: CleanText, args: PeriodArgs) {
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const response = await readCompassBusinessReport(page, 'trafficLossSummary', query);
  verifyReport(response, shopId, query);
  const row = firstReportRow(response.data);
  if (row) verifyReport(row, shopId, query);
  const entry = record(list(response.meta)[0]);
  const [indicator] = indicators(entry ? [entry] : [], clean, 'traffic');
  if (row && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const metric = row && indicator ? reportMetrics([indicator], row, clean, 'traffic')[0] ?? null : null;
  const cell = row && indicator ? record(record(row.cell_info)?.[indicator.code]) : undefined;
  const comparison = record(record(cell?.[`${indicator?.code}_index_values`])?.index_values)?.out_period_ratio;
  const change_from_previous = comparison ? metricValue(comparison, clean) : null;
  const hint = safeText(entry?.index_tip, clean, 500);
  const values = [metric, change_from_previous].filter(data => data !== null);
  return { ...period, status: availableMetrics(values).length ? 'results' as const : 'empty' as const,
    metric, change_from_previous, hint };
}

type LossCategory = { id: string; name: string; parent_id: string | null };

async function listTrafficLossCategories(page: PageProbe, shopId: string, query: Record<string, string>, clean: CleanText) {
  const response = await readCompassBusinessReport(page, 'trafficLossCategories', query);
  verifyReport(response, shopId, query);
  const data = record(response.data);
  if (!data && response.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  const categories: LossCategory[] = [];
  let visited = 0;
  function visit(items: unknown[], parent_id: string | null, depth: number) {
    if (depth > 8 && items.length) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    for (const item of items) {
      if (++visited > 500) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
      const row = record(item);
      if (!row) throw new CdpPageError('PAGE_READ_FAILED');
      verifyReport(row, shopId, query);
      const id = cleanIdentifier(row.category_id, clean);
      const name = safeText(row.category_name, clean);
      if (row.category_id === 0 || row.category_id === '0') {
        visit(list(row.child_category_list), parent_id, depth + 1);
      } else if (id && name) {
        categories.push({ id, name, parent_id });
        visit(list(row.child_category_list), id, depth + 1);
      }
    }
  }
  visit(list(data?.category_info_list), null, 1);
  return categories;
}

export async function readCompassTrafficLossCategories(page: PageProbe, shopId: string, clean: CleanText, args: PeriodArgs) {
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const categories = await listTrafficLossCategories(page, shopId, query, clean);
  return { ...period, status: categories.length ? 'results' as const : 'empty' as const, categories };
}

function productCell(info: Record<string, unknown> | undefined, key: string) {
  return record(info?.[key] ?? info?.[`${key}_value`])?.value;
}

function trafficProduct(info: Record<string, unknown> | undefined, clean: CleanText) {
  if (!info) return null;
  const id = cleanIdentifier(trafficCellTextValue(productCell(info, 'product_id')), clean);
  const title = safeText(trafficCellTextValue(productCell(info, 'product_name')), clean, 240);
  if (!id && !title) return null;
  const price = productCell(info, 'product_price');
  const value = metricValue(price, clean);
  return { id, title, price_fen: value.unit === 'currency_fen' && value.value != null && Number.isSafeInteger(value.value) ? value.value : null,
    price_text: value.value_text ?? safeText(price, clean, 80) };
}

export async function readCompassTrafficLossProducts(page: PageProbe, shopId: string, clean: CleanText,
  args: PeriodArgs & { page?: number; category_ids?: string[]; sort_direction?: 'ascending' | 'descending' }) {
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const category_ids = args.category_ids ?? [];
  if (category_ids.length) {
    const allowed = await listTrafficLossCategories(page, shopId, query, clean);
    if (category_ids.some(id => !allowed.some(category => category.id === id))) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const pageNumber = args.page ?? 1;
  const sort_direction = args.sort_direction ?? 'descending';
  const params = { ...query, page_no: String(pageNumber), page_size: '5', sort_field: 'flow_out_ucnt',
    is_asc: String(sort_direction === 'ascending'), ...(category_ids.length ? { category_id_selected: category_ids.join(',') } : {}) };
  const response = await readCompassBusinessReport(page, 'trafficLossProducts', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const data = list(response.data);
  const pagination = readReportPagination(response, data.length, shopId, params, pageNumber, 5);
  const meta = indicators(list(response.meta), clean, 'traffic').filter(({ code }) => code === 'flow_out_ucnt');
  if (data.length && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const rows = data.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const cells = record(row.cell_info);
    const product = trafficProduct(record(cells?.product_info), clean);
    const own = record(record(cells?.same_category_product_info)?.info_list);
    const same_category_products = list(own?.children).slice(0, 5).flatMap(child => {
      const childRow = record(child);
      if (!childRow) throw new CdpPageError('PAGE_READ_FAILED');
      verifyReport(childRow, shopId, params);
      const related = trafficProduct(record(record(childRow.cell_info)?.product_info), clean);
      return related ? [related] : [];
    });
    const loss = reportMetrics(meta, row, clean, 'traffic')[0] ?? null;
    return product || loss || same_category_products.length ? [{ product, loss, same_category_products }] : [];
  });
  return { ...period, category_ids, sort_direction, status: rows.length ? 'results' as const : 'empty' as const, pagination, rows };
}

function trafficConversionScope({ source = 'all', delivery_period = 'all' }: ConversionArgs) {
  if (delivery_period !== 'all' && source !== 'self_product_card') throw new CdpPageError('REPORT_FILTER_INVALID');
  return { source, delivery_period, request: { content_type: trafficSourceViews[source].code, ad_delivery_type: delivery_period } };
}

async function trafficConversionFilters(page: PageProbe, shopId: string, query: Record<string, string>, clean: CleanText) {
  const response = await readCompassBusinessReport(page, 'trafficConversionFilters', query);
  verifyReport(response, shopId, query);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const rows = list(response.data);
  if (rows.length > 200) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  return rows.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, query);
    const cells = record(row.cell_info);
    function textCell(code: string, max: number) {
      const value = record(record(cells?.[code])?.[`${code}_value`])?.value;
      const raw = trafficCellTextValue(value);
      return safeText(typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw) : raw, clean, max);
    }
    const id = textCell('sug_id', 96);
    const label = textCell('sug_result', 240);
    return id && compassTrafficFilterId.test(id) && label ? [{ id, label, detail: textCell('sug_extra_info', 120) }] : [];
  });
}

function conversionFilterQuery(query: Record<string, string>, source: ReturnType<typeof trafficConversionScope>, keyword?: string) {
  return { ...query, content_type: source.request.content_type,
    ...(source.delivery_period === 'no_delivery' && { ad_delivery_type: source.delivery_period }), ...(keyword && { sug_content: keyword }) };
}

export async function listCompassTrafficConversionFilters(page: PageProbe, shopId: string, clean: CleanText,
  args: ConversionArgs & { keyword?: string }) {
  const scope = trafficConversionScope(args);
  const { source, delivery_period } = scope;
  const card = source === 'self_product_card';
  if (source === 'all' || (card && (args.keyword !== undefined || !['all', 'no_delivery'].includes(delivery_period))) ||
      (!card && (!args.keyword || clean(args.keyword) !== args.keyword))) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  const filters = await trafficConversionFilters(page, shopId, conversionFilterQuery(query, scope, args.keyword), clean);
  return { ...period, source, delivery_period, status: filters.length ? 'results' as const : 'empty' as const, filters };
}

export async function listCompassTrafficConversionProducts(page: PageProbe, shopId: string, clean: CleanText,
  args: ConversionArgs & { page?: number; filter_id?: string; sort_metric?: string; sort_direction?: 'ascending' | 'descending' }) {
  const conversion = trafficConversionScope(args);
  const { source, delivery_period, request } = conversion;
  const filter_id = args.filter_id ?? null;
  if (filter_id && (source === 'all' || (source === 'self_product_card' && !['all', 'no_delivery'].includes(delivery_period)) ||
      clean(filter_id) !== filter_id)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { query, period } = await reportPeriod(page, trafficReport, shopId, args);
  if (filter_id) {
    const filterQuery = conversionFilterQuery(query, conversion, source === 'self_product_card' ? undefined : filter_id);
    const filters = await trafficConversionFilters(page, shopId, filterQuery, clean);
    if (!filters.some(filter => filter.id === filter_id)) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const available = await readIndicators(page, 'product_flow_conversion', shopId, clean);
  const sortMetric = args.sort_metric;
  if (sortMetric && !available.some(metric => metric.code === sortMetric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const direction = args.sort_direction ?? 'descending';
  const pageNumber = args.page ?? 1;
  const scope = { ...period, source, delivery_period, filter_id, sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (!available.length) {
    return { ...scope, status: 'empty' as const, pagination: readReportPagination({}, 0, shopId, {}, pageNumber, 5), rows: [] };
  }
  const params = { ...query, ...request, page_no: String(pageNumber), page_size: '5', is_asc: String(direction === 'ascending'),
    ...(sortMetric && { sort_field: sortMetric }), ...(filter_id && { sug_id: filter_id }), index_selected: available.map(metric => metric.code).join(',') };
  const response = await readCompassBusinessReport(page, 'trafficConversionProducts', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const data = list(response.data);
  if (data.length && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const metrics = indicators(list(response.meta), clean, 'traffic').filter(metric => available.some(config => config.code === metric.code));
  const pagination = readReportPagination(response, data.length, shopId, params, pageNumber, 5);
  const rows = data.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const product = trafficProduct(record(record(row.cell_info)?.product_info), clean);
    const values = reportMetrics(metrics, row, clean, 'traffic');
    return product || values.length ? [{ product, metrics: values }] : [];
  });
  return { ...scope, status: rows.length ? 'results' as const : 'empty' as const, pagination, rows };
}

async function productIndicators(page: PageProbe, shopId: string, clean: CleanText, metricKey: string, dimensions: Record<string, string>) {
  const params = { metric_config_key: dimensions.terminal_type === '0' ? metricKey : `${metricKey}-0` };
  const response = await readCompassBusinessReport(page, 'productMetricConfig', params);
  verifyReport(response, shopId, params);
  const config = record(response.data);
  if (!config) throw new CdpPageError('PAGE_READ_FAILED');
  const groups = [...list(config.metric_group_list)];
  const catalog = new Map<string, Record<string, unknown>>();
  for (let index = 0; index < groups.length; index++) {
    if (index >= 200) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    const group = record(groups[index]);
    groups.push(...list(group?.metric_group_list));
    for (const item of list(group?.metric_list)) {
      const metric = record(item);
      const code = safeText(metric?.metric_code, clean, 64);
      if (!code || !compassMetricCode.test(code) || !metric) continue;
      const unsupported = list(metric.unsupported_dimension_list).some(value => {
        const rule = record(value);
        const dimension = rule?.dimension_code;
        return typeof dimension === 'string' && Object.hasOwn(dimensions, dimension) &&
          Object.values(record(rule?.enums) ?? {}).some(option => String(option) === dimensions[dimension]);
      });
      if (!unsupported && !catalog.has(code)) catalog.set(code, metric);
    }
  }
  const selected = list(config.selected_metric_list).map(item => record(item)?.metric_code);
  const mandatory = [...catalog].filter(([, metric]) => [1, 4].includes(number(metric.metric_type) ?? 0)).map(([code]) => code);
  return indicators([...new Set([...selected, ...mandatory])].flatMap(code => {
    const metric = typeof code === 'string' ? catalog.get(code) : undefined;
    return metric ? [{ index_code: code, index_name: metric.metric_name }] : [];
  }), clean);
}

export async function listCompassProducts(page: PageProbe, shopId: string, clean: CleanText, args: PeriodArgs & {
  sale?: typeof compassProductSales[number]; content?: typeof compassProductContent[number]; terminal?: typeof compassProductTerminals[number];
  page?: number; keyword?: string; sort_metric?: string; sort_direction?: 'ascending' | 'descending';
}) {
  const { sale = 'all', content = 'all', terminal = 'all' } = args;
  if (content !== 'all' && terminal !== 'all' || args.keyword && clean(args.keyword) !== args.keyword) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const requestPeriod = !args.start_date && !args.period ? { ...args, period: 'last_7_days' as const } : args;
  const { query, period } = await reportPeriod(page, productListReport, shopId, requestPeriod);
  const dimensions = { sale_type: String(compassProductSales.indexOf(sale) + 1),
    content_type: String(compassProductContent.indexOf(content) + 1), terminal_type: String(compassProductTerminals.indexOf(terminal)) };
  const available = await productIndicators(page, shopId, clean, productMetricKey, dimensions);
  const sortMetric = args.sort_metric ?? available.find(metric => metric.code === 'trans_amt')?.code ??
    available.find(metric => metric.code === 'pay_amt')?.code ?? available[0]?.code;
  if (args.sort_metric && !available.some(metric => metric.code === args.sort_metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const direction = args.sort_direction ?? 'descending';
  const pageNumber = args.page ?? 1;
  const scope = { ...period, sale, content, terminal, keyword: args.keyword ?? null, sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (!sortMetric) return { ...scope, status: 'empty' as const, pagination: readReportPagination({}, 0, shopId, {}, pageNumber, 10), rows: [] };
  const params = { ...query, ...dimensions, page_no: String(pageNumber), page_size: '10', sort_field: sortMetric,
    is_asc: String(direction === 'ascending'), key_word: args.keyword ?? '', index_selected: available.map(metric => metric.code).join(','),
    cate_ids: '', cate_ids_original: '', product_tab: '0', only_abnormal: 'false', new_version: 'true' };
  const response = await readCompassBusinessReport(page, 'productList', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const data = list(response.data);
  if (data.length && !Array.isArray(response.meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const metrics = indicators(list(response.meta), clean, 'traffic').filter(metric => available.some(config => config.code === metric.code));
  const pagination = readReportPagination(response, data.length, shopId, params, pageNumber, 10);
  const rows = data.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const info = record(record(row.cell_info)?.product_info);
    const product = trafficProduct(info, clean);
    const seller_shop_id = cleanIdentifier(trafficCellTextValue(productCell(info, 'shop_id')), clean);
    if (seller_shop_id && sale === 'self' && seller_shop_id !== shopId) throw new CdpPageError('IDENTITY_MISMATCH');
    return product ? [{ ...product, seller_shop_id, metrics: reportMetrics(metrics, row, clean, 'traffic') }] : [];
  });
  return { ...scope, status: rows.length ? 'results' as const : 'empty' as const, pagination, rows };
}

async function productDetailPageId(page: PageProbe) {
  const href = await page.evaluate('location.href');
  if (typeof href !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const url = new URL(href);
  if (!isCompassProductDetailPage(url)) throw new CdpPageError('PAGE_UNSUPPORTED');
  const ids = url.searchParams.getAll('product_id');
  if (ids.length !== 1 || !compassIdentifier.test(ids[0])) throw new CdpPageError('REPORT_FILTER_INVALID');
  return ids[0];
}

async function checkedProductId(page: PageProbe, clean: CleanText, requested?: string) {
  const id = await productDetailPageId(page);
  if (clean(id) !== id) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (requested !== undefined && requested !== id) throw new CdpPageError('IDENTITY_MISMATCH');
  return id;
}

function safeProductCover(value: unknown, clean: CleanText) {
  const text = safeText(value, clean, 2048);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && clean(url.href) === url.href
      ? url.href : null;
  } catch { return null; }
}

export async function readCompassProductDetails(page: PageProbe, shopId: string, clean: CleanText, requested?: string) {
  const product_id = await checkedProductId(page, clean, requested);
  const params = { product_id };
  const response = await readCompassBusinessReport(page, 'productBase', params);
  verifyReport(response, shopId, params);
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  const data = record(response.data);
  if (!data && response.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  if (!data) return { product_id, status: 'empty' as const, product: null };
  const categories = list(data.cid_info);
  if (categories.length > 20) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const category_path = categories.flatMap(raw => {
    const label = safeText(raw, clean);
    return label ? [label] : [];
  });
  const code = number(data.product_status);
  return { product_id, status: 'results' as const, product: {
    title: safeText(data.product_name, clean, 240), state: code === null ? null : compassProductStates[code] ?? null,
    category_path, first_listed_at_text: safeText(data.first_on_shelf_time, clean, 80), cover_url: safeProductCover(data.product_cover, clean),
  } };
}

type ProductCoreArgs = PeriodArgs & {
  product_id?: string; content?: typeof compassProductContent[number]; terminal?: typeof compassProductTerminals[number];
  metric_codes?: string[];
};

async function productReportScope(page: PageProbe, shopId: string, clean: CleanText, args: ProductCoreArgs) {
  const { content = 'all', terminal = 'all' } = args;
  if (content !== 'all' && terminal !== 'all') throw new CdpPageError('REPORT_FILTER_INVALID');
  const product_id = await checkedProductId(page, clean, args.product_id);
  const requestPeriod = !args.start_date && !args.period ? { ...args, period: 'last_7_days' as const } : args;
  const { query, period } = await reportPeriod(page, productDetailReport, shopId, requestPeriod);
  const dimensions = { content_type: productDetailContentCodes[content], terminal_type: String(compassProductTerminals.indexOf(terminal)),
    sale_type: '0', user_type: '0', author_id: '', date_type: query.date_type };
  return { query, dimensions, scope: { ...period, product_id, content, terminal } };
}

export async function readCompassProductCore(page: PageProbe, shopId: string, clean: CleanText, args: ProductCoreArgs) {
  const { query, dimensions, scope } = await productReportScope(page, shopId, clean, args);
  const { product_id } = scope;
  const available = await productIndicators(page, shopId, clean, productDetailMetricKey, dimensions);
  const requested = args.metric_codes ?? available.map(metric => metric.code);
  if (requested.some(code => !available.some(metric => metric.code === code))) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  if (!requested.length) return { ...scope, status: 'empty' as const, metrics: [] };
  const params = { ...query, ...dimensions, product_id, index_selected: requested.join(',') };
  const response = await readCompassBusinessReport(page, 'productCore', params);
  verifyReport(response, shopId, params);
  const row = firstReportRow(response.data);
  if (row) verifyReport(row, shopId, params);
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  if (row && !Array.isArray(response.attributes)) throw new CdpPageError('PAGE_READ_FAILED');
  const metrics = record(row?.metrics);
  const metadata = indicators(list(response.attributes), clean, 'traffic');
  const cells = requested.flatMap(code => {
    const cell = record(metrics?.[code]);
    const label = metadata.find(metric => metric.code === code)?.label ?? available.find(metric => metric.code === code)?.label;
    if (!cell || !label) return [];
    const change = cell.out_period_ratio;
    const benchmark = cell.benchmark;
    return [{ code, label, ...metricValue(cell.value, clean), change_from_previous: change == null ? null : metricValue(change, clean),
      peer_benchmark: benchmark == null ? null : metricValue(benchmark, clean) }];
  });
  const hasValues = cells.some(cell => [cell, cell.change_from_previous, cell.peer_benchmark]
    .some(value => value !== null && (value.value !== null || value.value_text !== null)));
  return { ...scope, status: hasValues ? 'results' as const : 'empty' as const, metrics: cells };
}

export async function listCompassProductSalesBreakdown(page: PageProbe, shopId: string, clean: CleanText,
  args: Omit<ProductCoreArgs, 'terminal'> & { group?: typeof compassProductSalesGroups[number]; page?: number;
    page_size?: typeof compassProductSalesPageSizes[number]; sort_metric?: string; sort_direction?: 'ascending' | 'descending' }) {
  const group = args.group ?? 'sku';
  if (group === 'channel' && args.content && args.content !== 'all') throw new CdpPageError('REPORT_FILTER_INVALID');
  const { query, dimensions, scope } = await productReportScope(page, shopId, clean, args);
  const { product_id } = scope;
  if (group === 'channel' && scope.period_type === 'custom') throw new CdpPageError('REPORT_FILTER_INVALID');
  const catalog = await readIndicators(page, 'compass_shop_product_detail_core_data_sku_list', shopId, clean);
  const selected = args.metric_codes ? args.metric_codes.map(code => catalog.find(metric => metric.code === code)) : catalog;
  if (selected.some(metric => !metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const metrics = selected.filter((metric): metric is Indicator => metric !== undefined);
  const sortMetric = args.sort_metric ?? metrics[0]?.code;
  if (args.sort_metric && !metrics.some(metric => metric.code === args.sort_metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const direction = args.sort_direction ?? 'descending';
  const pageNumber = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const output = { ...scope, group, sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  if (!sortMetric) return { ...output, status: 'empty' as const, pagination: readReportPagination({}, 0, shopId, {}, pageNumber, pageSize), rows: [] };
  const params = { ...query, content_type: dimensions.content_type, sale_type: dimensions.sale_type,
    user_type: dimensions.user_type, author_id: dimensions.author_id, product_id, sales_volume_type: group === 'sku' ? '0' : '1',
    page_no: String(pageNumber), page_size: String(pageSize), index_selected: metrics.map(metric => metric.code).join(','),
    sort_field: sortMetric, is_asc: String(direction === 'ascending'), add_ratio: 'true' };
  const response = await readCompassBusinessReport(page, 'productSalesBreakdown', params);
  verifyReport(response, shopId, params);
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const items = list(response.data);
  const pagination = readReportPagination(response, items.length, shopId, params, pageNumber, pageSize);
  const rows = items.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const base = record(row.base_info);
    const entry = record(group === 'sku' ? base?.product_sku_info : base?.product_base_info);
    if (!entry) return [];
    verifyReport(entry, shopId, params);
    const id = cleanIdentifier(group === 'sku' ? entry.sku_id : entry.channel_id, clean);
    if (!id) return [];
    const name = safeText(group === 'sku' ? entry.sku_name : entry.name, clean, 240);
    const channel_type = group === 'channel' ? number(entry.channel_type) : null;
    const contributors = group === 'channel' ? list(record(base?.extra_base_info)?.author_info) : [];
    if (contributors.length > 100) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    const authors = contributors.flatMap(value => {
      const author = record(record(value)?.author_base_info);
      const id = cleanIdentifier(author?.author_id, clean);
      const nickname = safeText(author?.author_nick_name, clean, 120);
      return id || nickname ? [{ id, nickname }] : [];
    });
    const values = record(row.metrics);
    const rowMetrics = metrics.flatMap(metric => {
      const cell = record(values?.[metric.code]);
      if (!cell) return [];
      const share = cell.value_ratio;
      return [{ ...metric, ...metricValue(cell.value, clean), share: share == null ? null : metricValue(share, clean) }];
    });
    return [{ id, name, channel_type: channel_type !== null && Number.isSafeInteger(channel_type) ? channel_type : null,
      authors, metrics: rowMetrics }];
  });
  return { ...output, status: rows.length ? 'results' as const : 'empty' as const, pagination, rows };
}

export async function readCompassProductSkuTrend(page: PageProbe, shopId: string, clean: CleanText,
  args: Omit<ProductCoreArgs, 'terminal'> & { sku_id: string }) {
  const { sku_id } = args;
  if (clean(sku_id) !== sku_id) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { query, dimensions, scope } = await productReportScope(page, shopId, clean, args);
  const { product_id } = scope;
  const catalog = await readIndicators(page, 'compass_shop_product_detail_core_data_sku_list', shopId, clean);
  const codes = args.metric_codes ?? catalog.slice(0, 1).map(metric => metric.code);
  if (codes.some(code => !catalog.some(metric => metric.code === code))) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  const output = { ...scope, sku_id, metric_codes: codes };
  if (!codes.length) return { ...output, status: 'empty' as const, series: [] };
  const params = { ...query, content_type: dimensions.content_type, sale_type: dimensions.sale_type,
    user_type: dimensions.user_type, author_id: dimensions.author_id, product_id, sku_id, sales_volume_type: '0',
    index_selected: codes[0], ...(codes[1] ? { index_compare: codes[1] } : {}) };
  const response = await readCompassBusinessReport(page, 'productSkuTrend', params);
  verifyReport(response, shopId, params);
  if (await productDetailPageId(page) !== product_id) throw new CdpPageError('PAGE_CHANGED');
  const data = record(response.data);
  if (!data && response.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  const chart = record(data?.trend);
  if (chart) verifyReport(chart, shopId, params);
  const result = record(chart?.data_result);
  const displays = record(result?.display);
  const chartUnits = record(result?.unit);
  const values = list(result?.value);
  if (values.length > 366) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const series = codes.flatMap(code => {
    const label = safeText(displays?.[code], clean);
    if (!label) return [];
    const points = values.flatMap(value => {
      const point = record(value);
      const axisLabel = safeText(point?.x, clean, 48);
      const cell = record(point?.y)?.[code];
      return axisLabel ? [{ label: axisLabel, ...metricValue({ unit: chartUnits?.[code], value: cell, value_str: cell }, clean) }] : [];
    });
    return availableMetrics(points).length ? [{ code, label, points }] : [];
  });
  return { ...output, status: series.length ? 'results' as const : 'empty' as const, series };
}

const liveMetrics = [
  { code: 'pay_amt', label: '用户支付金额', unit: 'price' },
  { code: 'watch_cnt', label: '观看次数', unit: 'number' },
  { code: 'gpm', label: '千次观看用户支付金额', unit: 'price' },
] as const;

function liveSeconds(value: unknown, clean: CleanText) {
  const seconds = number(value);
  return seconds !== null && Number.isSafeInteger(seconds) && seconds >= 0 && clean(String(value)) === String(value) &&
    clean(String(seconds)) === String(seconds) ? seconds : null;
}

function liveTime(value: unknown, clean: CleanText) {
  const seconds = liveSeconds(value, clean);
  return seconds && seconds <= 253402300799 ? new Date(seconds * 1000).toISOString() : null;
}

function liveAuthor(author: Record<string, unknown> | undefined, clean: CleanText, isCurrent: boolean) {
  const id = cleanIdentifier(author?.author_id, clean);
  const display_id = safeText(isCurrent ? author?.author_aweme_id : author?.short_id, clean, 80);
  const nickname = safeText(isCurrent ? author?.author_nick_name : author?.nick_name, clean, 120);
  return id || display_id || nickname ? { id, display_id, nickname } : null;
}

function reportPart(value: unknown, shopId: string, params?: Record<string, string>) {
  const part = record(value);
  if (part) verifyReport(part, shopId, params);
  return part;
}

function reportModule(response: Record<string, unknown>, name: string, format: string, shopId: string, params?: Record<string, string>) {
  const modules = reportPart(record(response.data)?.module_data, shopId, params);
  const module = reportPart(modules?.[name], shopId, params);
  return reportPart(module?.[format], shopId, params) ?? module;
}

function liveAccountCode(accountType: LiveAccountType) {
  return String(compassLiveAccountTypes.indexOf(accountType));
}

function liveAccountScope(author: Record<string, unknown> | undefined) {
  switch (author?.operate_type) {
    case 'self_employed': return 'self' as const;
    case 'bring_goods': return 'partner' as const;
    default: return null;
  }
}

function historicalLiveRoom(cells: Record<string, unknown> | undefined, shopId: string, clean: CleanText) {
  // Both published table schemas wrap the same room entity under one explicit cell.
  const containers = [cells?.room_info, cells?.room].filter(value => value !== undefined);
  if (containers.length > 1) throw new CdpPageError('PAGE_READ_FAILED');
  const info = reportPart(containers[0], shopId);
  const room = reportPart(info?.room, shopId);
  if (!room) return null;
  const id = cleanIdentifier(room.live_room_id, clean);
  if (!id) return null;
  const state = liveSeconds(room.live_status, clean);
  return { id, title: safeText(room.live_room_title, clean, 240), state: state === null ? null : compassLiveStates[state] ?? null,
    author: liveAuthor(record(room.author), clean, false), start_at: liveTime(room.live_start_ts, clean),
    end_at: liveTime(room.live_end_ts, clean), duration_seconds: liveSeconds(room.live_duration, clean) };
}

export async function listCompassLiveAuthors(page: PageProbe, shopId: string, clean: CleanText,
  args: { account_type?: LiveAccountType; keyword?: string }) {
  const { account_type = 'all', keyword } = args;
  if (keyword && clean(keyword) !== keyword) throw new CdpPageError('REPORT_FILTER_INVALID');
  const params = { account_type: liveAccountCode(account_type), ...(keyword ? { keyword } : {}) };
  const response = await readCompassBusinessReport(page, 'liveAuthors', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const table = reportModule(response, 'author_data', 'compass_general_table_value', shopId, params);
  const candidates = list(table?.data);
  if (candidates.length > 250) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const authors = candidates.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const cells = reportPart(row.cell_info, shopId);
    const author = record(reportPart(cells?.author_info, shopId)?.author);
    const info = liveAuthor(author, clean, false);
    const scope = liveAccountScope(author);
    if (scope && account_type !== 'all' && scope !== account_type) throw new CdpPageError('IDENTITY_MISMATCH');
    return info?.id ? [{ ...info, id: info.id, account_type: scope }] : [];
  });
  return { account_type, keyword: keyword ?? null, status: authors.length ? 'results' as const : 'empty' as const, authors };
}

export async function listCompassCurrentLiveRooms(page: PageProbe, shopId: string, clean: CleanText,
  args: { page?: number; page_size?: typeof compassLivePageSizes[number] }) {
  const pageNumber = args.page ?? 1;
  const pageSize = args.page_size ?? 8;
  const params = { page_no: String(pageNumber), page_size: String(pageSize) };
  const response = await readCompassBusinessReport(page, 'liveCurrent', params);
  verifyReport(response, shopId, params);
  const data = record(response.data);
  if (!data && response.data !== null) throw new CdpPageError('PAGE_READ_FAILED');
  const cards = list(data?.card_list);
  const pagination = readReportPagination(data ?? {}, cards.length, shopId, params, pageNumber, pageSize);
  const rooms = cards.flatMap(item => {
    const card = record(item);
    if (!card) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(card, shopId, params);
    const id = cleanIdentifier(card.live_room_id, clean);
    if (!id) return [];
    const metrics = liveMetrics.flatMap(({ code, label, unit }) => {
      const value = card[code];
      if (value == null) return [];
      return [{ code, label, ...metricValue(record(value) ?? { unit, value, value_str: value }, clean) }];
    });
    return [{ id, author: liveAuthor(record(card.author), clean, true), start_at: liveTime(card.live_room_start_time, clean), metrics }];
  });
  return { status: rooms.length ? 'results' as const : 'empty' as const, pagination, rooms };
}

export async function readCompassRecentLiveRoom(page: PageProbe, shopId: string, clean: CleanText) {
  const response = await readCompassBusinessReport(page, 'liveRecent', {});
  verifyReport(response, shopId);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const table = reportModule(response, 'room_data', 'compass_general_table_value', shopId);
  const row = firstReportRow(table?.data ?? null);
  if (!row) return { status: 'empty' as const, room: null };
  verifyReport(row, shopId);
  const cells = reportPart(row.cell_info, shopId);
  const room = historicalLiveRoom(cells, shopId, clean);
  if (!room) throw new CdpPageError('PAGE_READ_FAILED');
  const metrics = liveMetrics.flatMap(({ code, label }) => {
    const value = record(record(cells?.[code])?.index_values)?.value;
    return value == null ? [] : [{ code, label, ...metricValue(value, clean) }];
  });
  return { status: 'results' as const, room: { ...room, metrics } };
}

type LiveOverviewArgs = PeriodArgs & { account_type?: LiveAccountType; author_id?: string };

async function verifyLiveAuthor(page: PageProbe, shopId: string, clean: CleanText, account_type: LiveAccountType, author_id?: string) {
  if (!author_id) return;
  if (clean(author_id) !== author_id) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { authors } = await listCompassLiveAuthors(page, shopId, clean, { account_type, keyword: author_id });
  if (!authors.some(author => author.id === author_id)) throw new CdpPageError('REPORT_FILTER_INVALID');
}

async function liveOverviewMetrics(page: PageProbe, shopId: string, clean: CleanText, params: Record<string, string>) {
  const response = await readCompassBusinessReport(page, 'liveOverview', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const cards = reportModule(response, 'code_index', 'compass_general_multi_index_card_value', shopId, params);
  const row = firstReportRow(cards?.data ?? null);
  if (row) verifyReport(row, shopId, params);
  const available = indicators(list(cards?.basic_meta ?? cards?.meta), clean, 'transactions');
  return { available, metrics: row ? reportMetrics(available, row, clean, 'transactions') : [] };
}

async function liveOverviewScope(page: PageProbe, shopId: string, clean: CleanText, args: LiveOverviewArgs,
  report: typeof liveOverviewReport | typeof liveRoomReport) {
  const { account_type = 'all', author_id } = args;
  const requestPeriod = !args.start_date && !args.period ? { ...args, period: 'last_7_days' as const } : args;
  const { query, period } = await reportPeriod(page, report, shopId, requestPeriod);
  await verifyLiveAuthor(page, shopId, clean, account_type, author_id);
  return { query, scope: { ...period, account_type, author_id: author_id ?? null } };
}

export async function readCompassLiveOverview(page: PageProbe, shopId: string, clean: CleanText, args: LiveOverviewArgs) {
  const { query, scope } = await liveOverviewScope(page, shopId, clean, args, liveOverviewReport);
  const params = { ...query, account_type: liveAccountCode(scope.account_type), author_id: scope.author_id ?? '' };
  const { available, metrics } = await liveOverviewMetrics(page, shopId, clean, params);
  return { ...scope, status: availableMetrics(metrics).length ? 'results' as const : 'empty' as const, metrics, trend_metrics: available };
}

export async function readCompassLiveOverviewTrend(page: PageProbe, shopId: string, clean: CleanText,
  args: LiveOverviewArgs & { metric_code?: string }) {
  const { query, scope } = await liveOverviewScope(page, shopId, clean, args, liveOverviewReport);
  const params = { ...query, account_type: liveAccountCode(scope.account_type), author_id: scope.author_id ?? '' };
  const { available } = await liveOverviewMetrics(page, shopId, clean, params);
  const selected = args.metric_code ?? available[0]?.code ?? null;
  if (!selected) return { ...scope, status: 'empty' as const, metric_code: null, series: [] };
  if (!available.some(metric => metric.code === selected)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const trendParams = { ...params, index_selected: selected };
  const response = await readCompassBusinessReport(page, 'liveOverviewTrend', trendParams);
  verifyReport(response, shopId, trendParams);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const chart = reportModule(response, 'index_trend', 'unify_chart_info', shopId, trendParams);
  const input = indicators(list(chart?.axis_config), clean, 'traffic');
  const data = record(chart?.axis_data);
  const units = record(chart?.unit_type);
  const series = input.flatMap(metric => {
    const values = list(data?.[metric.code]);
    if (values.length > 366) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    const points = values.flatMap(value => {
      const point = record(value);
      const label = safeText(point?.x_str, clean, 48);
      return label ? [{ label, ...metricValue({ unit: units?.[metric.code], value: point?.y, value_str: point?.y_str }, clean) }] : [];
    });
    return availableMetrics(points).length ? [{ ...metric, points }] : [];
  });
  if (series.length > 8) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  return { ...scope, status: series.length ? 'results' as const : 'empty' as const, metric_code: selected, series };
}

export async function readCompassLiveAccountDistribution(page: PageProbe, shopId: string, clean: CleanText,
  args: PeriodArgs & { metric_code?: string }) {
  const { query, scope } = await liveOverviewScope(page, shopId, clean, args, liveOverviewReport);
  const params = { ...query, account_type: '0', author_id: '' };
  const { available } = await liveOverviewMetrics(page, shopId, clean, params);
  const code = args.metric_code ?? available[0]?.code;
  const selected = available.find(metric => metric.code === code);
  if (code && !selected) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (!selected) return { ...scope, status: 'empty' as const, metric: null, groups: [] };
  const reportParams = { ...params, index_selected: selected.code };
  const response = await readCompassBusinessReport(page, 'liveAccountDistribution', reportParams);
  verifyReport(response, shopId, reportParams);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const cards = reportModule(response, 'code_index', 'compass_general_multi_index_card_value', shopId, reportParams);
  const row = firstReportRow(cards?.data ?? null);
  if (row) verifyReport(row, shopId, reportParams);
  const groups = ([['partner', 'bring_goods'], ['self', 'self_employed']] as const).flatMap(([account_type, suffix]) => {
    const cell = record(record(row?.[`${selected.code}_${suffix}`])?.index_value);
    return cell ? [{ account_type, ...metricValue(cell.value, clean), reportedShare: record(cell.value_ratio) }] : [];
  });
  const [first, second] = groups;
  const firstValue = first?.value;
  const secondValue = second?.value;
  const total = firstValue != null && secondValue != null && firstValue >= 0 && secondValue >= 0 &&
    first.unit !== null && first.unit === second.unit ? firstValue + secondValue : 0;
  const output = groups.map(({ reportedShare, ...value }) => {
    const wireShare = metricValue(reportedShare && { ...reportedShare, unit: reportedShare.unit ?? 'ratio' }, clean);
    const known = wireShare.value !== null || wireShare.value_text !== null;
    const derived = total > 0 && value.value !== null ? value.value / total : null;
    const share = known ? wireShare : derived !== null ? { unit: 'ratio' as const, value: derived, value_text: null } : null;
    return { ...value, share, share_source: known ? 'platform' as const : derived !== null ? 'derived' as const : null };
  });
  return { ...scope, status: availableMetrics(output).length || output.some(group => group.share) ? 'results' as const : 'empty' as const,
    metric: selected, groups: output };
}

export async function listCompassLiveRoomReports(page: PageProbe, shopId: string, clean: CleanText, args: LiveOverviewArgs & {
  page?: number; sort_metric?: string; sort_direction?: 'ascending' | 'descending';
}) {
  const { query, scope } = await liveOverviewScope(page, shopId, clean, args, liveRoomReport);
  const available = await readIndicators(page, 'live_overview_live_list', shopId, clean);
  const sortMetric = args.sort_metric;
  if (sortMetric && sortMetric !== 'live_start_ts' && !available.some(metric => metric.code === sortMetric)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const direction = args.sort_direction ?? 'descending';
  const pageNumber = args.page ?? 1;
  const output = { ...scope, sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (!available.length) return { ...output, status: 'empty' as const, pagination: readReportPagination({}, 0, shopId, {}, pageNumber, 10), rooms: [] };
  const params = { ...query, a_type: String(Number(liveAccountCode(scope.account_type)) - 1), author_id: scope.author_id ?? '',
    index_selected: available.map(metric => metric.code).join(','), page_no: String(pageNumber), page_size: '10',
    ...(sortMetric && { sort_field: sortMetric, is_asc: String(direction === 'ascending') }) };
  const response = await readCompassBusinessReport(page, 'liveRoomReports', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const table = reportModule(response, 'shop_live_list_room_detail', 'compass_general_table_value', shopId, params);
  const items = list(table?.data);
  const meta = table?.basic_meta ?? table?.meta;
  if (items.length && !Array.isArray(meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const effective = indicators(list(meta), clean, 'traffic', available).filter(metric => available.some(config => config.code === metric.code));
  const pagination = readReportPagination({ page_result: table?.page_result ?? record(response.data)?.page_result ?? response.page_result },
    items.length, shopId, params, pageNumber, 10);
  const rooms = items.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const cells = reportPart(row.cell_info, shopId);
    const room = historicalLiveRoom(cells, shopId, clean);
    // Nonempty source rows with unknown identities are schema failures, not an empty report.
    if (!room) throw new CdpPageError('PAGE_READ_FAILED');
    if (scope.author_id && room.author?.id && room.author.id !== scope.author_id) throw new CdpPageError('IDENTITY_MISMATCH');
    return [{ ...room, metrics: reportMetrics(effective, row, clean, 'traffic') }];
  });
  return { ...output, status: rooms.length ? 'results' as const : 'empty' as const, pagination, rooms };
}

export async function listCompassShortVideos(page: PageProbe, shopId: string, clean: CleanText, args: PeriodArgs & {
  view?: VideoView; publication?: typeof compassVideoRanges[number]; cart?: typeof compassVideoCarts[number];
  ad_type?: typeof compassVideoAds[number]; keyword?: string; page?: number;
  sort_metric?: string; sort_direction?: 'ascending' | 'descending';
}) {
  const { view = 'self', publication = 'all', cart = 'cart', ad_type = 'all' } = args;
  if (args.keyword && clean(args.keyword) !== args.keyword) throw new CdpPageError('REPORT_FILTER_INVALID');
  const requestPeriod = !args.start_date && !args.period ? { ...args, period: 'last_7_days' as const } : args;
  const { query, period } = await reportPeriod(page, shortVideoReport, shopId, requestPeriod);
  const scene = `shop_video_${cart === 'cart' ? 'ecom' : 'unecom'}_list_${view === 'self' ? 'self_employed' : 'bring_goods'}_offline`;
  const available = await readIndicators(page, scene, shopId, clean);
  const sortMetric = args.sort_metric;
  if (sortMetric && sortMetric !== 'publish_ts' && !available.some(metric => metric.code === sortMetric)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const direction = args.sort_direction ?? 'descending';
  const pageNumber = args.page ?? 1;
  const scope = { ...period, view, publication, cart, ad_type, keyword: args.keyword ?? null,
    sort: sortMetric ? { metric: sortMetric, direction } : null };
  if (!available.length) return { ...scope, status: 'empty' as const, pagination: readReportPagination({}, 0, shopId, {}, pageNumber, 10), rows: [] };
  const params = { ...query, account_type: view === 'self' ? '1' : '2', author_id: '', range_type: String(compassVideoRanges.indexOf(publication)),
    cart_type: cart === 'cart' ? '1' : '0', ad_type: String(compassVideoAds.indexOf(ad_type)), search_info: args.keyword ?? '',
    page_no: String(pageNumber), page_size: '10', is_asc: String(direction === 'ascending'),
    ...(sortMetric && { sort_field: sortMetric }), index_selected: available.map(metric => metric.code).join(',') };
  const response = await readCompassBusinessReport(page, 'videoList', params);
  verifyReport(response, shopId, params);
  if (response.data === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  const data = record(response.data);
  const table = reportModule(response, 'core_data_0', 'compass_general_table_value', shopId, params);
  const items = list(table?.data);
  const meta = table?.basic_meta ?? table?.meta;
  if (items.length && !Array.isArray(meta)) throw new CdpPageError('PAGE_READ_FAILED');
  const metrics = indicators(list(meta), clean, 'traffic').filter(metric => available.some(config => config.code === metric.code));
  const pagination = readReportPagination({ page_result: table?.page_result ?? data?.page_result ?? response.page_result },
    items.length, shopId, params, pageNumber, 10);
  const rows = items.flatMap(item => {
    const row = record(item);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyReport(row, shopId, params);
    const cells = reportPart(row.cell_info, shopId);
    const video = reportPart(reportPart(cells?.video, shopId)?.video, shopId);
    const id = cleanIdentifier(video?.video_id, clean);
    if (!id) return [];
    const title = safeText(video?.video_title, clean, 240);
    const publishCell = record(cells?.publish_ts);
    const published = publishCell?.value ?? record(publishCell?.publish_ts_value)?.value ?? video?.publish_ts;
    const published_at = liveTime(trafficCellTextValue(published), clean);
    const product = record(record(cells?.product)?.product);
    const product_id = cleanIdentifier(product?.product_id, clean);
    return [{ id, title, published_at, author: liveAuthor(record(video?.author), clean, false), product_id,
      metrics: reportMetrics(metrics, row, clean, 'traffic') }];
  });
  return { ...scope, status: rows.length ? 'results' as const : 'empty' as const, pagination, rows };
}

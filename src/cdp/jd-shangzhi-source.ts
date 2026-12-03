import {
  readShangzhiSourcePayload, shangzhiDecimal, shangzhiReportContext, shangzhiReportStatus, shangzhiReportText,
  sourceHierarchy, sourceMaterial, type SourceMode,
} from './jd-shangzhi.js';
import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';

const sourceMetrics = [
  ['introduced_visitors', '引入商详访客数', 'people', 'jdr_sch_traffic_brow_sku_cnt_jd_unified_attribution_sz', 'jdr_sch_traffic_brow_sku_cnt_attribution_jdsz'],
  ['visitor_share', '访客数占比', 'ratio', 'jdr_sch_traffic_brow_sku_cnt_jd_unified_attribution_sz/jdr_sch_traffic_brow_sku__page_cnt_traffic_plat_item_di_sz_bsg##customProportion',
    'jdr_sch_traffic_brow_sku_cnt_attribution_jdsz/jdr_sch_traffic_brow_sku__page_cnt_traffic_plat_item_di_sz_bsg##customProportion', true],
  ['introduced_views', '引入商详浏览量', 'times', 'jdr_sch_traffic_brow_sku_qtty_jd_unified_attribution_sz', 'jdr_sch_traffic_brow_sku_qtty_attribution_jdsz'],
  ['views_per_visitor', '人均浏览量', 'times_per_person', 'fo_jdr_sch_traffic_per_pv_jd_unified_attribution_sz', 'fo_jdr_sch_traffic_per_pv_jd_unified_attribution_jdsz', true],
  ['average_stay', '商品平均停留时长', 'platform_duration', 'fo_jdr_sch__item_detail_view_avg_stay_duration_per_jd_unified_attribution_sz',
    'fo_jdr_sch_item_detail_view_avg_stay_duration_per_jd_unified_attribution_jdsz', true],
  ['visitor_value', 'UV价值', 'CNY_per_person', 'fo_jdr_sch_traffic_uv_value_jd_unified_attribution_sz', 'fo_jdr_sch_traffic_uv_value_jd_unified_attribution_jdsz'],
  ['amount_per_customer', '客单价', 'CNY_per_person', 'fo_jdr_sch_traffic_arpu_jd_unified_attribution_sz', 'fo_jdr_sch_traffic_arpu_jd_unified_attribution_jdsz'],
  ['introduced_customers', '引入成交客户数', 'people', 'jdr_sch_traffic_intr_ord_ord_cnt_jd_unified_attribution_trade_deal_snapshot_sz',
    'jdr_sch_traffic_intr_ord_ord_cnt_attribution_deal_snapshot_jdsz'],
  ['introduced_amount', '引入成交金额', 'CNY', 'jdr_sch_traffic_intr_ord_ord_amt_jd_unified_attribution_trade_deal_snapshot_sz',
    'jdr_sch_traffic_intr_ord_ord_amt_attribution_deal_snapshot_jdsz'],
  ['introduced_units', '引入成交商品件数', 'items', 'jdr_sch_traffic_intr_ord_sku_qtty_jd_unified_attribution_trade_deal_snapshot_sz',
    'jdr_sch_traffic_intr_ord_sku_qtty_attribution_deal_snapshot_jdsz'],
  ['introduced_orders', '引入成交单量', 'orders', 'jdr_sch_traffic_intr_ord_ord_qtty_jd_unified_attribution_trade_deal_snapshot_sz',
    'jdr_sch_traffic_intr_ord_ord_dis_qtty_attribution_deal_snapshot_jdsz'],
  ['visitor_conversion', '访客-成交转化率', 'ratio', 'fo_jdr_sch_fo_jdr_sch_traffic_intr_ord_cvr_deal_sz', 'fo_jdr_sch_traffic_intr_ord_cvr_deal_jdsz'],
  ['view_conversion', '浏览-成交转化率', 'ratio', 'fo_jdr_sch_traffic_intr_ord_cvr_deal_pv_sz', 'fo_jdr_sch_traffic_intr_ord_cvr_deal_pv_jdsz'],
] as const;

export const sourceMetricCodes = sourceMetrics.map(([code]) => code);
export type SourceMetricCode = typeof sourceMetricCodes[number];
export const shangzhiSourceId = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,127}$/u;
type Clean = (value: string) => string;
type Dict = Record<string, unknown>;

export function shangzhiSourceMetricDefinitions(view: SourceMode) {
  return sourceMetrics.map(([code, label, unit, channel, material, historical]) => {
    const field = view === 'last_field' ? channel : material;
    const suffix = code === 'visitor_share' ? 'Compare' : '##compare';
    return { code, label, unit, field, compare: field + suffix, compareValue: field + suffix + 'Value', historical };
  });
}

function pathKey(path: string[]) { return JSON.stringify(path); }

function requireId(value: unknown, clean: Clean) {
  if (typeof value !== 'string' || !shangzhiSourceId.test(value) || clean(value) !== value) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function catalog(payload: Dict, clean: Clean) {
  if (!Array.isArray(payload.catalog)) throw new CdpPageError('PAGE_READ_FAILED');
  const result = new Map<string, { path: string[]; name: string | null; has_children: boolean }>();
  for (const raw of payload.catalog) {
    if (!Array.isArray(raw?.path) || !raw.path.length || raw.path.length > sourceHierarchy.length) throw new CdpPageError('PAGE_READ_FAILED');
    const path = raw.path.map((id: unknown) => requireId(id, clean));
    const key = pathKey(path);
    if (result.has(key)) throw new CdpPageError('PAGE_READ_FAILED');
    result.set(key, { path, name: shangzhiReportText(raw.name, clean), has_children: raw.has_children === true });
  }
  return result;
}

export async function listShangzhiSourceChannels(page: PageProbe, clean: Clean) {
  const reply = await readShangzhiSourcePayload(page, { view: 'last_field', operation: 'catalog', source: [], metrics: [] });
  return { channels: [...catalog(reply, clean).values()] };
}

export function shangzhiSourceMetricValues(row: Dict, metrics: ReturnType<typeof shangzhiSourceMetricDefinitions>, clean: Clean) {
  return metrics.map(({ code, label, unit, field, compare, compareValue }) => ({
    code, label, unit, value: shangzhiDecimal(row[field], clean), compare_value: shangzhiDecimal(row[compareValue], clean),
    change_ratio: shangzhiDecimal(row[compare], clean),
  }));
}

export function hasShangzhiSourceMetrics(rows: Array<{ metrics: ReturnType<typeof shangzhiSourceMetricValues> }>) {
  return rows.some(row => row.metrics.some(entry => entry.value !== null || entry.compare_value !== null || entry.change_ratio !== null));
}

function checkParents(row: Dict, path: string[]) {
  if (path.some((id, index) => row[sourceHierarchy[index]] != null && row[sourceHierarchy[index]] !== id)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
}

export async function listShangzhiTrafficSources(page: PageProbe, view: SourceMode, parent: string[], clean: Clean) {
  if ((view === 'material' && parent.length) || parent.length >= sourceHierarchy.length || parent.some(id => clean(id) !== id)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const metrics = shangzhiSourceMetricDefinitions(view);
  const reply = await readShangzhiSourcePayload(page, { view, source: parent, operation: 'table', metrics });
  const context = shangzhiReportContext(reply, clean);
  if (!Array.isArray(reply.rows) || reply.rows.length > 100) throw new CdpPageError('PAGE_READ_FAILED');
  const channels = catalog(reply, clean);
  const visibleMetrics = metrics.filter(metric => !context.realtime || !metric.historical);
  const distinct = new Set<string>();
  const rows = reply.rows.map((row: Dict) => {
    if (view === 'last_field') checkParents(row, parent);
    const field = view === 'material' ? sourceMaterial : sourceHierarchy[parent.length];
    const id = requireId(row[field], clean);
    const path = [...parent, id];
    if (distinct.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
    distinct.add(id);
    const node = channels.get(pathKey(path));
    const otherHome = pathKey(path) === '["2","2007","0"]';
    return {
      path,
      name: view === 'material' ? shangzhiReportText(row[sourceMaterial + '_name'], clean) : node?.name ?? (otherHome ? '首页-其他' : null),
      has_children: view === 'material' || otherHome ? false : node?.has_children ?? null,
      metrics: shangzhiSourceMetricValues(row, visibleMetrics, clean),
    };
  });
  return { ...context, view, parent_path: parent, status: shangzhiReportStatus(reply.issue, hasShangzhiSourceMetrics(rows)),
    page_size: 100 as const, limit_reached: rows.length === 100, rows };
}

export async function getShangzhiSourceTrend(page: PageProbe, view: SourceMode, source: string[], codes: SourceMetricCode[], clean: Clean) {
  if (!source.length || (view === 'material' && source.length !== 1) || source.length > sourceHierarchy.length ||
      source.some(id => clean(id) !== id) || new Set(codes).size !== codes.length) throw new CdpPageError('REPORT_FILTER_INVALID');
  const metrics = shangzhiSourceMetricDefinitions(view);
  const selected = codes.map(code => metrics.find(metric => metric.code === code)!);
  const reply = await readShangzhiSourcePayload(page, { operation: 'trend', view, source, metrics, selected: selected.map(metric => metric.field) });
  const context = shangzhiReportContext(reply, clean);
  if (!Array.isArray(reply.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  const nodes = catalog(reply, clean);
  const rows = reply.rows.map((row: Dict) => {
    if (view === 'last_field') checkParents(row, source);
    if (view === 'material' && row[sourceMaterial] != null && row[sourceMaterial] !== source[0]) throw new CdpPageError('REPORT_FILTER_INVALID');
    const time = shangzhiReportText(row.dt, clean);
    if (!time) throw new CdpPageError('PAGE_READ_FAILED');
    return { time, metrics: shangzhiSourceMetricValues(row, selected, clean) };
  });
  const status = shangzhiReportStatus(reply.issue, hasShangzhiSourceMetrics(rows));
  return { ...context, view, source_path: source, name: view === 'last_field' ? nodes.get(pathKey(source))?.name ??
    (pathKey(source) === '["2","2007","0"]' ? '首页-其他' : null) : null, status, rows: status === 'empty' ? [] : rows };
}

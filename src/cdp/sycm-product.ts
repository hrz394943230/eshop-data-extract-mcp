import type { PageIdentity, PageProbe } from './page-session.js';
import { evaluateSycmReport, readSycmProductWindow, sycmDailyMetrics, sycmListFunctions, sycmNativeFunctions,
  sycmProductPaths, sycmRankingMetrics, sycmTrendLimit, type SycmPeriod, type SycmWindow } from './sycm-native.js';

const cartPeople = { field: 'cart_people', unit: 'count' } as const;
export const sycmProductTrendMetrics = {
  payAmt: sycmDailyMetrics.payAmt, payItmCnt: sycmDailyMetrics.payItmCnt, payByrCnt: sycmDailyMetrics.payByrCnt,
  itmUv: sycmRankingMetrics.itmUv, payRate: sycmDailyMetrics.payRate, itemCartByrCnt: cartPeople,
} as const;
export const sycmProductOverviewMetrics = {
  ...sycmProductTrendMetrics,
  itmPv: sycmRankingMetrics.itmPv, crtAmt: sycmRankingMetrics.crtAmt, crtByrCnt: sycmRankingMetrics.crtByrCnt,
  crtItmQty: { field: 'order_items', unit: 'count' }, crtRate: { field: 'order_conversion_rate', unit: 'ratio' },
  itemCartCnt: sycmRankingMetrics.itemCartCnt, visitCartRate: { field: 'visit_to_cart_rate', unit: 'ratio' },
  itemCltByrCnt: sycmRankingMetrics.itemCltByrCnt, visitCltRate: { field: 'visit_to_collection_rate', unit: 'ratio' },
  newPayByrCnt: { field: 'new_paid_buyers', unit: 'count' }, payOldByrCnt: { field: 'returning_paid_buyers', unit: 'count' },
  olderPayAmt: sycmDailyMetrics.olderPayAmt, rfdSucAmt: sycmDailyMetrics.rfdSucAmt, uvAvgValue: sycmRankingMetrics.uvAvgValue,
  itmBounceRate: sycmRankingMetrics.itmBounceRate, itmStayTime: sycmRankingMetrics.itmStayTime,
  fCharge: { field: 'promotion_spend', unit: 'currency' }, pDROI: { field: 'direct_promotion_roi', unit: 'number' },
  wwConsultPayRate: { field: 'consultation_payment_conversion_rate', unit: 'ratio' },
  itmVstPayByrRate: { field: 'silent_payment_conversion_rate', unit: 'ratio' }, descScore: { field: 'description_score', unit: 'number' },
} as const;
export const sycmSkuMetrics = {
  payAmt: sycmDailyMetrics.payAmt, payItmCnt: sycmDailyMetrics.payItmCnt, payByrCnt: sycmDailyMetrics.payByrCnt,
  cartCnt: sycmRankingMetrics.itemCartCnt,
} as const;

type Store = PageIdentity & { storeId: string };
type Measurements<T> = Record<keyof T, string | null>;
type Overview = { hasFields: boolean; metrics: Measurements<typeof sycmProductOverviewMetrics> };
type TrendPoint = { date: string | null; metrics: Measurements<typeof sycmProductTrendMetrics> };
type SkuRow = { id: string; name: string | null; metrics: Measurements<typeof sycmSkuMetrics> };
const units = (fields: Record<string, { unit: string }>) => Object.entries(fields).map(([key, config]) => [key, config.unit]);

const productExpression = ({ accountId, storeId }: Store, window: SycmWindow, itemId: string,
  mode: 'overview' | 'trend' | 'sku', page = 1, pageSize = 20) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { dateType, start, end, itemId, mode, page, pageSize } = ${JSON.stringify({ dateType: window.period,
    start: window.start, end: window.end, itemId, mode, page, pageSize })};
  const scope = { dateType, dateRange: start + '|' + end, device: 0, itemId };
  const filters = mode === 'trend' ? { indexCode: 'itmUv' } : mode === 'sku'
    ? { page, pageSize, order: 'desc', orderBy: 'payAmt', indexCode: 'cartCnt,payAmt,payByrCnt,payItmCnt' } : {};
  const reply = await read(${JSON.stringify(sycmProductPaths[mode])}, { ...scope, ...filters }, { expectedItem: itemId, checkPaging: mode === 'sku' });
  if (reply.failure) return reply;
  const report = reply.data;
  if (!itemMatches(report, itemId)) return { failure: 'IDENTITY_MISMATCH' };
  if (!periodMatches(report, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
  const fields = ${JSON.stringify(units(mode === 'overview' ? sycmProductOverviewMetrics : mode === 'trend' ? sycmProductTrendMetrics : sycmSkuMetrics))};
  if (mode === 'overview') {
    return { hasFields: fields.some(([key]) => report[key] != null), metrics: metricsFor(fields, report) };
  }
  if (mode === 'trend') {
    const columns = fields.flatMap(([key]) => report[key] == null ? [] : [report[key]]);
    if (columns.some(column => !Array.isArray(column) || column.length > ${sycmTrendLimit})) return { failure: 'PAGE_READ_FAILED' };
    const axis = report.statDate;
    if (axis != null && (!Array.isArray(axis) || axis.length > ${sycmTrendLimit})) return { failure: 'PAGE_READ_FAILED' };
    const count = axis?.length ?? columns[0]?.length ?? 0;
    if (columns.some(column => column.length !== count)) return { failure: 'PAGE_READ_FAILED' };
    const dates = (axis ?? []).map(shanghaiDay);
    if (dates.some((date, index) => !date || date.includes(token) || date < start || date > end || (index > 0 && date <= dates[index - 1]))) {
      return { failure: 'PAGE_READ_FAILED' };
    }
    return { dateAlignment: dates.length ? 'explicit' : 'sequence', points: Array.from({ length: count }, (_, index) => ({
      date: dates[index] ?? null, metrics: Object.fromEntries(fields.map(([key, unit]) => [key, valueOf(report[key]?.[index], unit)])),
    })) };
  }
  if (!Array.isArray(report.data) || report.data.length > pageSize ||
      (Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(page)) ||
      (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(pageSize)) ||
      (Object.hasOwn(report, 'order') && report.order !== 'desc') ||
      (Object.hasOwn(report, 'orderBy') && report.orderBy !== 'payAmt')) return { failure: 'PAGE_READ_FAILED' };
  const total = report.recordCount == null ? null : valueOf(report.recordCount, 'count');
  if (total !== null && report.data.length && BigInt(total) < BigInt((page - 1) * pageSize + report.data.length)) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  const rows = [];
  const seen = new Set();
  for (const row of report.data) {
    if (!hasObject(row)) continue;
    if (!matchesStore(row) || !itemMatches(row, itemId)) return { failure: 'IDENTITY_MISMATCH' };
    if (!periodMatches(row, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
    const id = allowedText(row.skuId, 32);
    if (id && idPattern.test(id)) {
      if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
      seen.add(id);
      rows.push({ id, name: allowedText(row.skuName, 200), metrics: metricsFor(fields, row) });
    }
  }
  return { total, rows, rawCount: report.data.length };
})()`;

export async function readSycmProductOverview(page: PageProbe, identity: Store, period: SycmPeriod, endDate: string | undefined,
  itemId: string, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmProductWindow(page, identity, period, endDate, itemId, confirmCookieScope);
  const result = await evaluateSycmReport<Overview>(page, productExpression(identity, window, itemId, 'overview'));
  return { latest: window.latest, start: window.start, end: window.end, ...result };
}

export async function readSycmProductTrend(page: PageProbe, identity: Store, endDate: string | undefined,
  itemId: string, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmProductWindow(page, identity, 'recent30', endDate, itemId, confirmCookieScope);
  const result = await evaluateSycmReport<{ dateAlignment: 'explicit' | 'sequence'; points: TrendPoint[] }>(page,
    productExpression(identity, window, itemId, 'trend'));
  return { latest: window.latest, start: window.start, end: window.end, ...result };
}

export async function readSycmProductSkus(page: PageProbe, identity: Store, period: SycmPeriod, endDate: string | undefined,
  itemId: string, pageNumber: number, pageSize: number, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmProductWindow(page, identity, period, endDate, itemId, confirmCookieScope);
  const result = await evaluateSycmReport<{ total: string | null; rows: SkuRow[]; rawCount: number }>(page,
    productExpression(identity, window, itemId, 'sku', pageNumber, pageSize));
  return { latest: window.latest, start: window.start, end: window.end, ...result };
}

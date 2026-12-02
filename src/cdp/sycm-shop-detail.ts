import type { PageIdentity, PageProbe } from './page-session.js';
import { evaluateSycmReport, readSycmWindow, sycmDailyMetrics, sycmListFunctions, sycmNativeFunctions, sycmShopDetailPaths,
  type SycmPeriod, type SycmWindow } from './sycm-native.js';

export const sycmShopDailyCoreMetrics = {
  uv: sycmDailyMetrics.uv,
  pv: sycmDailyMetrics.pv,
  payAmt: sycmDailyMetrics.payAmt,
  payByrCnt: sycmDailyMetrics.payByrCnt,
  payRate: sycmDailyMetrics.payRate,
  payPct: sycmDailyMetrics.payPct,
  payItmCnt: sycmDailyMetrics.payItmCnt,
  payOrdCnt: { field: 'paid_suborders', unit: 'count' },
  netPaymentAmount: sycmDailyMetrics.netPaymentAmount,
  rfdSucAmt: sycmDailyMetrics.rfdSucAmt,
  payShopRfdAmt: { field: 'refund_amount_by_payment_date', unit: 'currency' },
  sucRefundRate: { field: 'successful_refund_rate', unit: 'ratio' },
  payAmtRfdRate: { field: 'paid_amount_refund_rate', unit: 'ratio' },
  ordRfdRate: { field: 'order_refund_rate', unit: 'ratio' },
  olderPayAmt: sycmDailyMetrics.olderPayAmt,
  rePurchasePayAmount: { field: 'repeat_purchase_amount', unit: 'currency' },
  hasPurchasedUbyCnt: { field: 'repeat_buyers', unit: 'count' },
  consultRate: { field: 'consultation_rate', unit: 'ratio' },
  cartByrCnt: sycmDailyMetrics.cartByrCnt,
  cartCnt: { field: 'cart_items', unit: 'count' },
  shopCustomer: { field: 'shop_customers', unit: 'count' },
  admCostFamtQzt: { field: 'sitewide_promotion_spend', unit: 'currency' },
  tkExpendAmt: { field: 'affiliate_commission', unit: 'currency' },
  wwGoodCstEvaRate: { field: 'wangwang_positive_rating_rate', unit: 'ratio' },
  rfdFinshDur: { field: 'refund_processing_days', unit: 'number' },
  avgSignTimeHh: { field: 'delivery_hours', unit: 'number' },
  gotInTime24hRate: { field: 'pickup_within_24h_rate', unit: 'ratio' },
} as const;

export const sycmShopPromotionMetrics = {
  totalPromoSpend: { field: 'promotion_spend', unit: 'currency' },
  clicks: { field: 'promotion_clicks', unit: 'count' },
  tROI: { field: 'promotion_roi', unit: 'number' },
  newPortalAdPayAmt: { field: 'advertising_attributed_paid_amount', unit: 'currency' },
} as const;

export const sycmSearchWordMetrics = {
  uv: sycmDailyMetrics.uv,
  goodsCartByrCnt: sycmDailyMetrics.cartByrCnt,
  goodsCltByrCnt: { field: 'product_collectors', unit: 'count' },
  payOrderUserCnt: sycmDailyMetrics.payByrCnt,
  payAmt: sycmDailyMetrics.payAmt,
  payConvertRate: sycmDailyMetrics.payRate,
  perByrAmt: sycmDailyMetrics.payPct,
  uvValue: { field: 'paid_per_visitor', unit: 'currency' },
} as const;
export const sycmSearchWordSort = {
  visitor_count: 'uv', paid_buyers: 'payOrderUserCnt', cart_people: 'goodsCartByrCnt', product_collectors: 'goodsCltByrCnt',
} as const;
export type SycmSearchWordSort = keyof typeof sycmSearchWordSort;

type StoreIdentity = PageIdentity & { storeId: string };
type Definitions = Record<string, { field: string; unit: string }>;
type Measurements<T extends Definitions> = Record<keyof T, string | null>;
type Overview<T extends Definitions> = { hasFields: boolean; metrics: Measurements<T> };
type SearchWordRows = { rawCount: number; total: string | null; rows: Array<{ keyword: string; metrics: Measurements<typeof sycmSearchWordMetrics> }> };

const windowQuery = ({ period, start, end }: SycmWindow) => ({ dateType: period, start, end });
const metricUnits = (fields: Definitions) => Object.entries(fields).map(([key, config]) => [key, config.unit]);

const shopMetricExpression = ({ accountId, storeId }: StoreIdentity, window: SycmWindow, component: 'daily' | 'promotion') => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { dateType, start, end } = ${JSON.stringify(windowQuery(window))};
  const reply = await read(${JSON.stringify(sycmShopDetailPaths[component])}, { dateType, dateRange: start + '|' + end,
    device: ${component === 'daily' ? 0 : 2} });
  if (reply.failure) return reply;
  const { data } = reply;
  const report = data.self;
  if (!hasObject(report) || !periodMatches(data, dateType, start, end) || !periodMatches(report, dateType, start, end) ||
      (report.statDate != null && dateType === 'day' && shanghaiDay(report.statDate) !== end)) return { failure: 'PAGE_READ_FAILED' };
  if (!matchesStore(report)) return { failure: 'IDENTITY_MISMATCH' };
  const fields = ${JSON.stringify(metricUnits(component === 'daily' ? sycmShopDailyCoreMetrics : sycmShopPromotionMetrics))};
  return { hasFields: fields.some(([field]) => report[field] != null), metrics: metricsFor(fields, report) };
})()`;

const searchWordExpression = ({ accountId, storeId }: StoreIdentity, window: SycmWindow, sort: SycmSearchWordSort,
  page: number, pageSize: number) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { dateType, start, end } = ${JSON.stringify(windowQuery(window))};
  const orderBy = ${JSON.stringify(sycmSearchWordSort[sort])};
  const page = ${page};
  const pageSize = ${pageSize};
  const reply = await read(${JSON.stringify(sycmShopDetailPaths.search)}, { dateType, dateRange: start + '|' + end,
    device: 2, kwType: 'se_keyword', page, pageSize, order: 'desc', orderBy,
    indexCode: 'uv,goodsCartByrCnt,goodsCltByrCnt,payOrderUserCnt' }, { checkPaging: true });
  if (reply.failure) return reply;
  const report = reply.data;
  if (!periodMatches(report, dateType, start, end) || !Array.isArray(report.data) || report.data.length > pageSize ||
      (Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(page)) ||
      (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(pageSize)) ||
      (Object.hasOwn(report, 'order') && report.order !== 'desc') ||
      (Object.hasOwn(report, 'orderBy') && report.orderBy !== orderBy)) return { failure: 'PAGE_READ_FAILED' };
  const total = report.recordCount == null ? null : valueOf(report.recordCount, 'count');
  if (total !== null && report.data.length && BigInt(total) < BigInt((page - 1) * pageSize + report.data.length)) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  const fields = ${JSON.stringify(metricUnits(sycmSearchWordMetrics))};
  const rows = [];
  for (const row of report.data) {
    if (!hasObject(row)) continue;
    if (!matchesStore(row)) return { failure: 'IDENTITY_MISMATCH' };
    if (!periodMatches(row, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
    const keyword = allowedText(row.seKeyword, 180);
    if (keyword) rows.push({ keyword, metrics: metricsFor(fields, row) });
  }
  return { rawCount: report.data.length, total, rows };
})()`;

export async function readSycmShopDailyCore(page: PageProbe, identity: StoreIdentity, endDate: string | undefined,
  confirmCookieScope: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, 'day', endDate, confirmCookieScope);
  const report = await evaluateSycmReport<Overview<typeof sycmShopDailyCoreMetrics>>(page, shopMetricExpression(identity, window, 'daily'));
  return { latest: window.latest, start: window.start, end: window.end, ...report };
}

export async function readSycmShopPromotion(page: PageProbe, identity: StoreIdentity, period: SycmPeriod, endDate: string | undefined,
  confirmCookieScope: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, period, endDate, confirmCookieScope);
  const report = await evaluateSycmReport<Overview<typeof sycmShopPromotionMetrics>>(page, shopMetricExpression(identity, window, 'promotion'));
  return { latest: window.latest, start: window.start, end: window.end, ...report };
}

export async function readSycmShopSearchWords(page: PageProbe, identity: StoreIdentity, period: SycmPeriod, endDate: string | undefined,
  sort: SycmSearchWordSort, pageNumber: number, pageSize: number, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, period, endDate, confirmCookieScope);
  const report = await evaluateSycmReport<SearchWordRows>(page, searchWordExpression(identity, window, sort, pageNumber, pageSize));
  return { latest: window.latest, start: window.start, end: window.end, ...report };
}

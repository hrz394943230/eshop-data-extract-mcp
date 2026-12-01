import type { PageProbe } from './page-session.js';
import type { SycmMarketStore } from './sycm-market.js';
import { evaluateSycmReport, readSycmWindow, sycmBenchmarkPaths, sycmDailyMetrics, sycmListFunctions, sycmNativeFunctions, sycmTrendLimit,
  type SycmWindow } from './sycm-native.js';

export const sycmPeerTrendMetrics = { payAmt: sycmDailyMetrics.payAmt, payByrCnt: sycmDailyMetrics.payByrCnt, uv: sycmDailyMetrics.uv } as const;
export const sycmPeerDayMetrics = {
  ...sycmPeerTrendMetrics, payRate: sycmDailyMetrics.payRate, payPct: sycmDailyMetrics.payPct, pv: sycmDailyMetrics.pv,
  cartByrCnt: sycmDailyMetrics.cartByrCnt, sucRefundRate: { field: 'successful_refund_rate', unit: 'ratio' },
  consultRate: { field: 'consultation_rate', unit: 'ratio' },
} as const;

type Metrics<T> = Record<keyof T, string | null>;
type Benchmarks<T> = { self: Metrics<T>; peerMean: Metrics<T>; peerHigh: Metrics<T> };
type TrendPoint = Benchmarks<typeof sycmPeerTrendMetrics> & { date: string };

const profileExpression = ({ accountId, storeId }: SycmMarketStore) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  const reply = await read(${JSON.stringify(sycmBenchmarkPaths.profile)}, {});
  if (reply.failure) return reply;
  const data = reply.data;
  const id = allowedText(data.cateLevel1Id, 32);
  return { shopType: data.bcSeller === '1' ? 'tmall' : data.bcSeller === '0' ? 'taobao' : null,
    categoryId: id && idPattern.test(id) ? id : null, categoryName: allowedText(data.cateLevel1Name, 160),
    hasFields: ['bcSeller', 'cateLevel1Id', 'cateLevel1Name'].some(key => data[key] != null) };
})()`;

const benchmarkExpression = ({ accountId, storeId }: SycmMarketStore, window: SycmWindow, mode: 'day' | 'trend') => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const end = ${JSON.stringify(window.end)};
  const reply = await read(${JSON.stringify(sycmBenchmarkPaths[mode])}, { dateType: 'day', dateRange: end + '|' + end, device: 0 });
  if (reply.failure) return reply;
  const views = [reply.data.self, reply.data.rivalAvg, reply.data.rivalGood];
  if (views.some(view => view != null && !hasObject(view))) return { failure: 'PAGE_READ_FAILED' };
  if (views.some(view => view && !matchesStore(view))) return { failure: 'IDENTITY_MISMATCH' };
  if (views.some(view => view && !periodMatches(view, 'day', end, end))) return { failure: 'PAGE_READ_FAILED' };
  const fields = ${JSON.stringify(Object.entries(mode === 'day' ? sycmPeerDayMetrics : sycmPeerTrendMetrics)
    .map(([key, definition]) => [key, definition.unit]))};
  const sets = (pick) => {
    const entries = views.map((view,index) => Object.fromEntries(fields.map(([key, unit]) =>
      [key, valueOf(view ? pick(view, key) : null, index > 0 && unit === 'count' ? 'number' : unit)])));
    return { self: entries[0], peerMean: entries[1], peerHigh: entries[2] };
  };
  if (${JSON.stringify(mode)} === 'day') {
    if (views.some(view => view?.statDate != null && shanghaiDay(view.statDate) !== end)) return { failure: 'PAGE_READ_FAILED' };
    return { ...sets((view,key) => view[key]), hasFields: views.some(view => view && fields.some(([key]) => view[key] != null)) };
  }
  const mainAxis = scalar(views[0]?.statDate);
  if (!Array.isArray(mainAxis) || mainAxis.length > ${sycmTrendLimit}) return { failure: 'PAGE_READ_FAILED' };
  const dates = mainAxis.map(shanghaiDay);
  const earliest = Date.parse(end) - (${sycmTrendLimit} - 1) * 86_400_000;
  if ((dates.length && dates.at(-1) !== end) || dates.some((date,index) => !date || date.includes(token) || Date.parse(date) < earliest ||
      (index > 0 && date <= dates[index - 1]))) return { failure: 'PAGE_READ_FAILED' };
  const arrays = views.map(view => view ? {
    dates: scalar(view.statDate),
    metrics: Object.fromEntries(fields.map(([key]) => [key, scalar(view[key])])),
  } : null);
  if (arrays.some(view => view && ((view.dates != null && (!Array.isArray(view.dates) || view.dates.length !== dates.length ||
      view.dates.some((date,index) => shanghaiDay(date) !== dates[index]))) || Object.values(view.metrics).some(values =>
      values != null && (!Array.isArray(values) || values.length !== dates.length))))) return { failure: 'PAGE_READ_FAILED' };
  return { points: dates.map((date,index) => ({ date, ...sets((view,key) => scalar(view[key])?.[index]) })) };
})()`;

export async function readSycmShopProfile(page: PageProbe, identity: SycmMarketStore) {
  return evaluateSycmReport<{ shopType: 'taobao' | 'tmall' | null; categoryId: string | null; categoryName: string | null; hasFields: boolean }>(page,
    profileExpression(identity));
}

export async function readSycmPeerDay(page: PageProbe, identity: SycmMarketStore, endDate: string | undefined, checkCookies: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, 'day', endDate, checkCookies);
  const result = await evaluateSycmReport<Benchmarks<typeof sycmPeerDayMetrics> & { hasFields: boolean }>(page,
    benchmarkExpression(identity, window, 'day'));
  return { latest: window.latest, start: window.start, end: window.end, ...result };
}

export async function readSycmPeerTrend(page: PageProbe, identity: SycmMarketStore, endDate: string | undefined, checkCookies: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, 'day', endDate, checkCookies);
  const result = await evaluateSycmReport<{ points: TrendPoint[] }>(page, benchmarkExpression(identity, window, 'trend'));
  return { latest: window.latest, requestedEnd: window.end, ...result };
}

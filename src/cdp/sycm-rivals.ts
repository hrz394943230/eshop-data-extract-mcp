import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import { marketValueFunction, readSycmAuthorizedMarketWindow, type SycmMarketStore } from './sycm-market.js';
import { evaluateSycmReport, readSycmWindow, sycmListFunctions, sycmNativeFunctions, sycmRivalPaths, sycmTrendLimit,
  type SycmPeriod, type SycmWindow } from './sycm-native.js';

export const sycmRivalMetrics = {
  visitor_count: { code: 'uv', unit: 'count' }, paid_buyers: { code: 'payByrCnt', unit: 'count' },
  payment_conversion_rate: { code: 'payRate', unit: 'ratio' }, cart_people: { code: 'cartByrCnt', unit: 'count' },
  collectors: { code: 'cltByrCnt', unit: 'count' },
} as const;
export type SycmRivalMetric = keyof typeof sycmRivalMetrics;
export type SycmRivalTopMetric = 'visitor_count' | 'paid_buyers';
type MetricValues = Record<SycmRivalMetric, string | null>;
type Monitored = { key: string; name: string; is_tmall: boolean | null };
type ShopSummary = { name: string; is_tmall: boolean | null; paid_buyer_index: string | null; paid_buyer_index_change: string | null;
  visitor_index: string | null; visitor_index_change: string | null; tags: string[] };
type TopItem = { item_id: string; item_name: string | null; value: string | null; change: string | null };
type LossItem = { item_id: string; item_name: string | null; lost_paid_amount: string | null; lost_buyers: string | null;
  loss_rate: string | null; lost_collectors: string | null; lost_cart_people: string | null;
  destination_items: string | null; destination_shops: string | null };
type LossItemTarget = { item_id: string; item_name: string | null; loss_index: string | null };
type LossShopTarget = { shop_name: string; is_tmall: boolean | null; loss_index: string | null };
type WindowFilters = { period: SycmPeriod; endDate?: string };
type Paging = { page: number; pageSize: number };
type Rows<T> = { rows: T[]; rawCount: number };
type Paged<T> = Rows<T> & { total: string | null };
type Text = (value: string) => string;
type CheckCookies = () => Promise<void>;

const describeWindow = ({ latest, start, end }: SycmWindow) => ({ latest, start, end });
const knownMetrics = JSON.stringify(Object.entries(sycmRivalMetrics));

const rivalKeyFunctions = String.raw`
  function protectRivalKeys(rivalKeys) {
    const magnitude = value => decimalParts(value.replace(/^[+-]|[,\s]/g, ''))?.canonical;
    const numericKeys = new Set(rivalKeys.map(magnitude).filter(key => key !== undefined));
    const integerKeys = rivalKeys.filter(key => /^\d+$/.test(key));
    return value => {
      if (!value) return true;
      if (rivalKeys.some(key => includesSecret(value, key))) return false;
      if (!numericKeys.size) return true;
      const display = decodeValue(value);
      const ungrouped = display.replace(/[,\s]/g, '');
      if (integerKeys.some(key => ungrouped.includes(key))) return false;
      // A hyphen can be a sign or a range delimiter. Compare the digits on each side.
      const numbers = display.match(/[+-]?(?:\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? [];
      return !numbers.some(number => numericKeys.has(magnitude(number)));
    };
  }
`;

const monitoredExpression = ({ accountId, storeId }: SycmMarketStore, expectedFingerprint?: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  ${rivalKeyFunctions}
  const expected = ${JSON.stringify(expectedFingerprint ?? null)};
  if (expected && await fingerprint() !== expected) return { failure: 'AUTH_UNVERIFIED' };
  const reply = await read(${JSON.stringify(sycmRivalPaths.monitored)}, { marketVersion: 'free' }, { allowArray: true, allowNull: true });
  if (reply.failure) return reply;
  const data = reply.data === null ? [] : Array.isArray(reply.data) ? reply.data : reply.data.data;
  if (!Array.isArray(data) || data.length > 200) return { failure: 'PAGE_READ_FAILED' };
  const candidates = [];
  const seen = new Set();
  for (const row of data) {
    if (!hasObject(row)) continue;
    // A monitored row describes a rival shop, so its shopId is not the current store.
    if (Object.hasOwn(row, 'storeId') && row.storeId !== requestedStore) return { failure: 'IDENTITY_MISMATCH' };
    const key = allowedText(row.userId, 240);
    const name = allowedText(row.name, 180);
    if (!key || !/^[A-Za-z0-9_+\-/=.%]{1,240}$/.test(key)) continue;
    if (seen.has(key)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(key);
    if (name) candidates.push({ key, name, is_tmall: typeof row.b2CShop === 'boolean' ? row.b2CShop : null });
  }
  const rivalKeys = [...seen];
  const safeForRivals = protectRivalKeys(rivalKeys);
  const rows = candidates.filter(row => safeForRivals(row.name));
  return { rows, rawCount: data.length, rivalKeys };
})()`;

const competitionFunctions = String.raw`
  const flags = value => typeof value === 'boolean' ? value : null;
  function itemOf(row) {
    const item = hasObject(row.item) ? row.item : {};
    const primary = scalar(row.itemId);
    const alternate = scalar(item.itemId);
    if (primary != null && alternate != null && primary !== alternate) return { conflict: true };
    const id = allowedText(primary ?? alternate, 32);
    return { id: id && idPattern.test(id) ? id : null, name: allowedText(item.title, 300), item };
  }
  function matchesRival(data, rival) {
    return ['rivalUserId', 'rivalSellerId', 'userId'].every(key => !Object.hasOwn(data, key) || scalar(data[key]) === rival.key) &&
      (!Object.hasOwn(data, 'shopName') || scalar(data.shopName) === rival.name);
  }
`;

function competitionExpression({ accountId, storeId }: SycmMarketStore, window: SycmWindow,
  mode: 'performance' | 'metrics' | 'trend' | 'top' | 'activity' | 'lossItems' | 'lossTargets',
  selection: { rivals?: Monitored[]; rivalKeys?: string[]; metric?: SycmRivalMetric; page?: Paging; categoryId?: string } = {}) {
  return String.raw`(async () => {
    ${sycmNativeFunctions(accountId, storeId)}
    ${sycmListFunctions}
    ${marketValueFunction}
    ${competitionFunctions}
    ${rivalKeyFunctions}
    const { dateType, start, end, tokenFingerprint } = ${JSON.stringify({ dateType: window.period, start: window.start, end: window.end,
      tokenFingerprint: window.tokenFingerprint })};
    if (await fingerprint() !== tokenFingerprint) return { failure: 'AUTH_UNVERIFIED' };
    const { rivals = [], rivalKeys = [], metric, page: paging, categoryId } = ${JSON.stringify(selection)};
    const mode = ${JSON.stringify(mode)};
    const allowedMetrics = ${knownMetrics};
    const [, metricSpec] = allowedMetrics.find(([name]) => name === metric) ?? [];
    const common = { dateType, dateRange: start + '|' + end, marketVersion: 'free' };
    const pagingParams = paging ? { page: paging.page, pageSize: paging.pageSize, order: 'desc' } : {};
    let extra;
    if (mode === 'performance') extra = { ...pagingParams, sellerType: -1, orderBy: 'payByrCntIndexFree',
      indexCode: 'payByrCntIndexFree,payByrCntCycleCrc,uvIndexFree,uvCycleCrc' };
    if (mode === 'metrics' || mode === 'trend') extra = { rivalUser1Id: rivals[0].key, rivalUser2Id: rivals[1]?.key ?? '',
      ...(mode === 'trend' ? { indexCode: metricSpec.code } : {}) };
    if (mode === 'top') extra = { rivalUserId: rivals[0].key, orderBy: metricSpec.code, indexCode: metricSpec.code,
      topType: metric === 'visitor_count' ? 'uv' : 'trade' };
    if (mode === 'activity') extra = { rivalSellerId: rivals[0].key };
    if (mode === 'lossItems') extra = { ...pagingParams, cateId: categoryId, orderBy: 'payLostAmt',
      indexCode: 'payLostAmt,losByrCnt,losRate,cltLosByrCnt,cartLosByrCnt' };
    const params = { ...common, ...extra };
    const reply = await read(${JSON.stringify(sycmRivalPaths[mode])}, params,
      { allowArray: mode === 'top', allowNull: mode === 'activity', checkPaging: Boolean(paging) });
    if (reply.failure) return reply;
    const report = reply.data;
    const periodOK = value => periodMatches(value, dateType, start, end);
    const safeForRivals = protectRivalKeys(rivalKeys);
    const guardedValue = value => safeForRivals(value) ? value : null;
    const rivalValue = raw => guardedValue(marketValue(raw));
    if (mode === 'activity') {
      if (report && !matchesRival(report, rivals[0])) return { failure: 'IDENTITY_MISMATCH' };
      const info = allowedText(report?.info, 500);
      return { hasInfo: report?.info != null, activity: guardedValue(info) };
    }
    if (mode === 'metrics' || mode === 'trend') {
      const self = report.selfShop;
      const other = rivals.map((_rival, index) => report['rivalShop' + (index + 1)]);
      if (self != null && !hasObject(self) || other.some(row => row != null && !hasObject(row)) ||
          (rivals.length === 1 && report.rivalShop2 != null)) return { failure: 'PAGE_READ_FAILED' };
      if ((self && !matchesStore(self)) || other.some((row,index) => row && !matchesRival(row, rivals[index]))) {
        return { failure: 'IDENTITY_MISMATCH' };
      }
      if ([self,...other].some(row => row && !periodOK(row))) return { failure: 'PAGE_READ_FAILED' };
      if (mode === 'metrics') {
        const metrics = (row, isSelf) => Object.fromEntries(allowedMetrics.map(([name, definition]) =>
          [name, row ? (isSelf ? guardedValue(valueOf(row[definition.code], definition.unit)) : rivalValue(row[definition.code])) : null]));
        return { self: metrics(self, true), rivals: other.map(row => metrics(row, false)),
          hasFields: [self,...other].some(row => row && allowedMetrics.some(([, definition]) => row[definition.code] != null)) };
      }
      const series = [self, ...other].map(row => {
        if (!row) return { dates: null, values: null };
        const dateAxis = scalar(row.statDate);
        const metricValues = scalar(row[metricSpec.code]);
        if ((dateAxis != null && !Array.isArray(dateAxis)) || (metricValues != null && !Array.isArray(metricValues))) return null;
        return { dates: dateAxis?.map(shanghaiDay) ?? null, values: metricValues ?? null };
      });
      if (series.some(row => !row)) return { failure: 'PAGE_READ_FAILED' };
      const dates = series.find(row => row.dates?.length)?.dates ?? [];
      if (dates.length > ${sycmTrendLimit} || dates.some((date,index) => !date || date.includes(token) || !safeForRivals(date) || date < start || date > end ||
          (index > 0 && date <= dates[index - 1])) || series.some(row => row.dates &&
            (row.dates.length !== dates.length || row.dates.some((date,index) => date !== dates[index]))) ||
          series.some(row => row.values && row.values.length !== dates.length)) return { failure: 'PAGE_READ_FAILED' };
      return { points: dates.map((date,index) => ({ date,
        self: guardedValue(valueOf(series[0].values?.[index], metricSpec.unit)), rivals: series.slice(1).map(row => rivalValue(row.values?.[index])),
      })) };
    }
    if (mode === 'lossTargets') {
      const { top5ItemResult: items, top5ShopResult: shops } = report;
      if ((items != null && (!Array.isArray(items) || items.length > 5)) || (shops != null && (!Array.isArray(shops) || shops.length > 5))) {
        return { failure: 'PAGE_READ_FAILED' };
      }
      const keptItems = [];
      const keptShops = [];
      for (const row of items ?? []) {
        if (!hasObject(row)) continue;
        if (!periodOK(row)) return { failure: 'PAGE_READ_FAILED' };
        const { id, name, conflict } = itemOf(row);
        if (conflict) return { failure: 'PAGE_READ_FAILED' };
        if (id) keptItems.push({ item_id: id, item_name: name, loss_index: marketValue(row.lostIndex) });
      }
      for (const row of shops ?? []) {
        if (!hasObject(row)) continue;
        if (!periodOK(row)) return { failure: 'PAGE_READ_FAILED' };
        const name = allowedText(row.shop?.title, 180);
        if (name) keptShops.push({ shop_name: name, is_tmall: flags(row.shop?.b2CShop), loss_index: marketValue(row.lostIndex) });
      }
      return { mainCategory: allowedText(report.mainCateName, 160), items: keptItems, shops: keptShops,
        rawCount: (items?.length ?? 0) + (shops?.length ?? 0) };
    }
    if (mode === 'top' && !Array.isArray(report) && !matchesRival(report, rivals[0])) return { failure: 'IDENTITY_MISMATCH' };
    const data = Array.isArray(report) ? report : report.data;
    if (!Array.isArray(data) || data.length > (mode === 'top' ? 100 : paging.pageSize)) return { failure: 'PAGE_READ_FAILED' };
    if (paging && ((Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(paging.page)) ||
        (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(paging.pageSize)))) return { failure: 'PAGE_READ_FAILED' };
    const total = report.recordCount == null ? null : valueOf(report.recordCount, 'count');
    if (paging && total !== null && data.length && BigInt(total) < BigInt((paging.page - 1) * paging.pageSize + data.length)) {
      return { failure: 'PAGE_READ_FAILED' };
    }
    const rows = [];
    for (const row of data) {
      if (!hasObject(row)) continue;
      if (!periodOK(row) || !filtersMatch(row, params, ['cateId'])) return { failure: 'PAGE_READ_FAILED' };
      if (mode === 'performance') {
        const name = allowedText(row.shop?.title, 180);
        if (!name || !safeForRivals(name)) continue;
        const tags = (Array.isArray(row.tagList) ? row.tagList.slice(0, 20) : []).flatMap(tag => {
          const value = allowedText(tag?.tagName, 80);
          return value && safeForRivals(value) ? [value] : [];
        });
        rows.push({ name, is_tmall: flags(row.shop?.b2CShop), paid_buyer_index: rivalValue(row.payByrCntIndexFree),
          paid_buyer_index_change: rivalValue(row.payByrCntIndexFree?.cycleCrc ?? row.payByrCntCycleCrc),
          visitor_index: rivalValue(row.uvIndexFree), visitor_index_change: rivalValue(row.uvIndexFree?.cycleCrc ?? row.uvCycleCrc), tags });
        continue;
      }
      const { id, name, item, conflict } = itemOf(row);
      if (conflict) return { failure: 'PAGE_READ_FAILED' };
      if (mode === 'top' && !matchesRival(row, rivals[0])) return { failure: 'IDENTITY_MISMATCH' };
      if (mode === 'lossItems' && (!matchesStore(row) || (item && !matchesStore(item)))) return { failure: 'IDENTITY_MISMATCH' };
      if (!id || !safeForRivals(id)) continue;
      if (mode === 'top') rows.push({ item_id: id, item_name: safeForRivals(name) ? name : null,
        value: rivalValue(row[metricSpec.code]), change: rivalValue(row[metricSpec.code]?.cycleCrc) });
      else rows.push({ item_id: id, item_name: name, lost_paid_amount: marketCurrency(row.payLostAmt),
        lost_buyers: marketValue(row.losByrCnt), loss_rate: marketValue(row.losRate), lost_collectors: marketValue(row.cltLosByrCnt),
        lost_cart_people: marketValue(row.cartLosByrCnt), destination_items: marketValue(row.losItmCnt), destination_shops: marketValue(row.losShopCnt) });
    }
    return { rows, rawCount: data.length, total: guardedValue(total) };
  })()`;
}

export async function readSycmMonitoredShops(page: PageProbe, identity: SycmMarketStore, expectedFingerprint?: string) {
  return evaluateSycmReport<Rows<Monitored> & { rivalKeys: string[] }>(page, monitoredExpression(identity, expectedFingerprint));
}

async function monitoredContext(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters, names: string[],
  text: Text, checkCookies: CheckCookies) {
  if (names.some(name => text(name) !== name)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await readSycmWindow(page, identity, filters.period, filters.endDate, checkCookies);
  const { rows, rivalKeys } = await readSycmMonitoredShops(page, identity, window.tokenFingerprint);
  const rivals = names.map(name => {
    const matches = rows.filter(row => row.name === name && text(row.key) === row.key);
    if (matches.length > 1) throw new CdpPageError('REPORT_FILTER_INVALID');
    if (!matches.length) throw new CdpPageError('PERMISSION_DENIED');
    return matches[0];
  });
  await checkCookies();
  return { window, rivals, rivalKeys };
}

export async function readSycmRivalPerformance(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  paging: Paging, checkCookies: CheckCookies) {
  const window = await readSycmWindow(page, identity, filters.period, filters.endDate, checkCookies);
  const { rivalKeys } = await readSycmMonitoredShops(page, identity, window.tokenFingerprint);
  await checkCookies();
  const result = await evaluateSycmReport<Paged<ShopSummary>>(page,
    competitionExpression(identity, window, 'performance', { page: paging, rivalKeys }));
  return { ...describeWindow(window), ...result };
}

export async function readSycmRivalMetrics(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters, names: string[],
  text: Text, checkCookies: CheckCookies) {
  const { window, rivals, rivalKeys } = await monitoredContext(page, identity, filters, names, text, checkCookies);
  const result = await evaluateSycmReport<{ self: MetricValues; rivals: MetricValues[]; hasFields: boolean }>(page,
    competitionExpression(identity, window, 'metrics', { rivals, rivalKeys }));
  return { ...describeWindow(window), ...result };
}

export async function readSycmRivalTrend(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters, names: string[],
  metric: SycmRivalMetric, text: Text, checkCookies: CheckCookies) {
  const { window, rivals, rivalKeys } = await monitoredContext(page, identity, filters, names, text, checkCookies);
  const result = await evaluateSycmReport<{ points: Array<{ date: string; self: string | null; rivals: Array<string | null> }> }>(page,
    competitionExpression(identity, window, 'trend', { rivals, rivalKeys, metric }));
  return { ...describeWindow(window), ...result };
}

export async function readSycmRivalTopItems(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  name: string, metric: SycmRivalTopMetric, text: Text, checkCookies: CheckCookies) {
  const { window, rivals, rivalKeys } = await monitoredContext(page, identity, filters, [name], text, checkCookies);
  const result = await evaluateSycmReport<Rows<TopItem>>(page, competitionExpression(identity, window, 'top', { rivals, rivalKeys, metric }));
  return { ...describeWindow(window), ...result };
}

export async function readSycmRivalActivity(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  name: string, text: Text, checkCookies: CheckCookies) {
  const { window, rivals, rivalKeys } = await monitoredContext(page, identity, filters, [name], text, checkCookies);
  const result = await evaluateSycmReport<{ activity: string | null; hasInfo: boolean }>(page,
    competitionExpression(identity, window, 'activity', { rivals, rivalKeys }));
  return { ...describeWindow(window), ...result };
}

export async function readSycmLossItems(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  categoryId: string, paging: Paging, text: Text, checkCookies: CheckCookies) {
  const { window, category } = await readSycmAuthorizedMarketWindow(page, identity, filters.period, filters.endDate, categoryId, text, checkCookies);
  const result = await evaluateSycmReport<Paged<LossItem>>(page, competitionExpression(identity, window, 'lossItems', { page: paging, categoryId }));
  return { ...describeWindow(window), categoryName: category.name, ...result };
}

export async function readSycmLossTargets(page: PageProbe, identity: SycmMarketStore, endDate: string | undefined, checkCookies: CheckCookies) {
  const window = await readSycmWindow(page, identity, 'day', endDate, checkCookies);
  const result = await evaluateSycmReport<{ mainCategory: string | null; items: LossItemTarget[]; shops: LossShopTarget[]; rawCount: number }>(page,
    competitionExpression(identity, window, 'lossTargets'));
  return { ...describeWindow(window), ...result };
}

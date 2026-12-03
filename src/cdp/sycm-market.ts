import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import {
  evaluateSycmReport, readSycmWindow, sycmListFunctions, sycmMarketCategoriesPath, sycmMarketOverviewPath, sycmNativeFunctions,
  type SycmPeriod, type SycmWindow,
} from './sycm-native.js';

const marketCategoryLimit = 5000;
export const sycmMarketCategoryId = /^[1-9]\d{0,31}$/;
export const sycmMarketOverviewMetrics = {
  payByrCnt: 'paid_buyers', payOrdAmtRate: 'payment_amount_share', payAmtGrowRate: 'payment_amount_growth_rate',
  supplyDemandRate: 'supply_demand_ratio',
} as const;

export type SycmMarketStore = PageIdentity & { storeId: string };
export type SycmMarketCategory = { id: string; parentId: string | null; name: string; flag: '0' | '1' | '2'; leaf: boolean };
type MarketOverview = { category: string; hasFields: boolean; values: Record<keyof typeof sycmMarketOverviewMetrics, string | null> };

const marketCategoriesExpression = ({ accountId, storeId }: SycmMarketStore, fingerprintValue?: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  const expectedFingerprint = ${JSON.stringify(fingerprintValue ?? null)};
  if (expectedFingerprint && await fingerprint() !== expectedFingerprint) return { failure: 'AUTH_UNVERIFIED' };
  const reply = await read(${JSON.stringify(sycmMarketCategoriesPath)}, { marketVersion: 'free' }, { allowArray: true });
  if (reply.failure) return reply;
  const raw = reply.data;
  if (!Array.isArray(raw)) return { failure: 'PAGE_READ_FAILED' };
  if (raw.length > ${marketCategoryLimit}) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  const rows = [];
  const seen = new Set();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [parentId, id, name, flag, , leaf] = row.slice(0, 6).map(value => allowedText(value, 160));
    if (!idPattern.test(id) || !name || !['0', '1', '2'].includes(flag) || !['Y', 'N'].includes(leaf) ||
        (parentId !== '0' && !idPattern.test(parentId)) || parentId === id) continue;
    if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(id);
    rows.push({ id, parentId: parentId === '0' ? null : parentId, name, flag, leaf: leaf === 'Y' });
  }
  const tokenFingerprint = expectedFingerprint ?? await fingerprint();
  return (await currentPageFailure()) ?? { rows, rawCount: raw.length, tokenFingerprint };
})()`;

export const marketValueFunction = String.raw`
  function marketValue(raw) {
    const value = allowedText(raw, 64);
    // The free edition can report ranges and thresholds in Chinese display units.
    return value && /\d/.test(value) && /^[\d+.,eE%\s~～—–至><=≤≥万千万亿人-]+$/.test(value) ? value : null;
  }
  function marketCurrency(raw) {
    const value = allowedText(raw, 64);
    return value && !/[%人]/.test(value) && marketValue(value.replace(/[¥￥元]/g, '').trim()) !== null ? value : null;
  }
`;

const marketOverviewExpression = ({ accountId, storeId }: SycmMarketStore, window: SycmWindow, category: SycmMarketCategory) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  ${marketValueFunction}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { start, end, period: dateType } = ${JSON.stringify({ start: window.start, end: window.end, period: window.period })};
  const category = ${JSON.stringify({ id: category.id, name: category.name })};
  const reply = await read(${JSON.stringify(sycmMarketOverviewPath)}, { dateType, dateRange: start + '|' + end, page: 1,
    pageSize: 10, order: 'desc', orderBy: 'payByrCnt', indType: 'pay_ord_amt', cateId: category.id, sellerType: -1,
    indexCode: 'payByrCnt,payOrdAmtRate,payAmtGrowRate,supplyDemandRate', marketVersion: 'free' });
  if (reply.failure) return reply;
  const result = reply.data;
  if (!periodMatches(result, dateType, start, end) || !Array.isArray(result.data) || result.data.length > 10 ||
      (Object.hasOwn(result, 'cateId') && scalar(result.cateId) !== category.id)) return { failure: 'PAGE_READ_FAILED' };
  if (result.data.some(row => !hasObject(row) || !periodMatches(row, dateType, start, end))) return { failure: 'PAGE_READ_FAILED' };
  if (result.data.some(row => !matchesStore(row))) return { failure: 'IDENTITY_MISMATCH' };
  const matched = result.data.filter(row => Object.hasOwn(row, 'cateId') ? scalar(row.cateId) === category.id :
    allowedText(row.cateName, 160) === category.name);
  const inferred = result.data.length === 1 && !Object.hasOwn(result.data[0], 'cateId') && !Object.hasOwn(result.data[0], 'cateName');
  const row = matched[0] ?? (inferred ? result.data[0] : null);
  if (matched.length > 1 || (result.data.length && !row) ||
      (row?.cateName != null && allowedText(row.cateName, 160) !== category.name)) return { failure: 'PAGE_READ_FAILED' };
  const fields = ${JSON.stringify(Object.keys(sycmMarketOverviewMetrics))};
  const values = Object.fromEntries(fields.map(key => [key, marketValue(row?.[key])]));
  return { category: category.name, hasFields: fields.some(key => row?.[key] != null), values };
})()`;

export async function readSycmMarketCategories(page: PageProbe, identity: SycmMarketStore, fingerprint?: string) {
  return evaluateSycmReport<{ rows: SycmMarketCategory[]; rawCount: number; tokenFingerprint: string }>(page,
    marketCategoriesExpression(identity, fingerprint));
}

export async function readSycmAuthorizedMarketCategory(page: PageProbe, identity: SycmMarketStore, categoryId: string,
  safeText: (value: string) => string, confirmCookieScope: () => Promise<void>, fingerprint?: string, allowFirstLevel = true) {
  if (safeText(categoryId) !== categoryId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { rows, tokenFingerprint } = await readSycmMarketCategories(page, identity, fingerprint);
  const category = rows.find(entry => entry.id === categoryId && safeText(entry.name) === entry.name);
  if (!category) throw new CdpPageError('PERMISSION_DENIED');
  if (!allowFirstLevel && category.flag === '1') throw new CdpPageError('REPORT_FILTER_INVALID');
  await confirmCookieScope();
  return { category, tokenFingerprint };
}

export async function readSycmAuthorizedMarketWindow(page: PageProbe, identity: SycmMarketStore, period: SycmPeriod,
  endDate: string | undefined, categoryId: string, safeText: (value: string) => string, confirmCookieScope: () => Promise<void>,
  allowFirstLevel = true) {
  if (safeText(categoryId) !== categoryId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await readSycmWindow(page, identity, period, endDate, confirmCookieScope);
  const { category } = await readSycmAuthorizedMarketCategory(page, identity, categoryId, safeText, confirmCookieScope,
    window.tokenFingerprint, allowFirstLevel);
  return { window, category };
}

export async function readSycmMarketOverview(page: PageProbe, identity: SycmMarketStore, period: SycmPeriod, endDate: string | undefined,
  categoryId: string, safeText: (value: string) => string, confirmCookieScope: () => Promise<void>) {
  const { window, category } = await readSycmAuthorizedMarketWindow(page, identity, period, endDate, categoryId, safeText, confirmCookieScope, false);
  const overview = await evaluateSycmReport<MarketOverview>(page, marketOverviewExpression(identity, window, category));
  return { latest: window.latest, start: window.start, end: window.end, ...overview };
}

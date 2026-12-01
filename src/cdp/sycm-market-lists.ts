import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import { marketValueFunction, readSycmAuthorizedMarketWindow, type SycmMarketCategory, type SycmMarketStore } from './sycm-market.js';
import { evaluateSycmReport, sycmListFunctions, sycmMarketListPaths, sycmNativeFunctions, type SycmPeriod, type SycmWindow } from './sycm-native.js';

export const marketRankKinds = {
  paid_buyers: { code: 'gmv', path: 'items', fields: 'payByrCnt,uv' },
  growth: { code: 'growth', path: 'items', fields: 'payByrCnt,uv' },
  visitors: { code: 'flow', path: 'itemTraffic', fields: 'uv,searchUv' },
  cart_and_collection: { code: 'add', path: 'itemCart', fields: 'cartByrCnt,cltByrCnt,uv' },
  new_items: { code: 'newitm_ipv', path: 'items', fields: 'uv,payByrCnt,cartByrCnt' },
} as const;
export type SycmMarketRankKind = keyof typeof marketRankKinds;
export type MarketRankRow = {
  rank: string | null; rank_change: string | null; shop_name: string | null; is_tmall: boolean | null;
  paid_buyers: string | null; visitors: string | null;
  item_id: string | null; item_name: string | null; search_visitors: string | null;
  cart_people: string | null; collectors: string | null; sale_items: string | null; is_current: boolean | null;
};
type KeywordRow = { rank: string | null; keyword: string; popularity: string | null; click_rate: string | null;
  payment_rate: string | null; rise: string | null };
type PriceSegment = { id: string; label: string };
type List<T> = { rows: T[]; total: string | null; rawCount: number };
type MarketContext = Awaited<ReturnType<typeof readSycmAuthorizedMarketWindow>>;
type MarketPaging = { page: number; pageSize: number };
type MarketKeywordFilters = MarketPaging & { rankType: 'hot' | 'soar'; wordType: 'search' | 'core'; query?: string };

const categoryScope = (window: SycmWindow, category: SycmMarketCategory) => JSON.stringify({ dateType: window.period,
  start: window.start, end: window.end, categoryId: category.id });
const listValidation = String.raw`
  const report = reply.data;
  if (!periodMatches(report, dateType, start, end) || (Object.hasOwn(report, 'cateId') && scalar(report.cateId) !== categoryId)) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  const data = Array.isArray(report) ? report : report.data;
  if (!Array.isArray(data) || data.length > pageSize || (Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(page)) ||
      (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(pageSize))) return { failure: 'PAGE_READ_FAILED' };
  const total = report.recordCount == null ? (Array.isArray(report) && page === 1 && data.length === 0 ? '0' : null)
    : valueOf(report.recordCount, 'count');
  if (total !== null && data.length && BigInt(total) < BigInt((page - 1) * pageSize + data.length)) return { failure: 'PAGE_READ_FAILED' };
`;

const marketPriceSegmentsExpression = ({ accountId, storeId }: SycmMarketStore, { category, window }: MarketContext) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { dateType, start, end, categoryId } = ${categoryScope(window, category)};
  const reply = await read(${JSON.stringify(sycmMarketListPaths.priceSegments)}, { dateType, dateRange: start + '|' + end,
    cateId: categoryId, sellerType: 0, marketVersion: 'free' }, { allowArray: true });
  if (reply.failure) return reply;
  if (!Array.isArray(reply.data) || reply.data.length > 200) return { failure: 'PAGE_READ_FAILED' };
  const rows = [];
  const seen = new Set();
  for (const row of reply.data) {
    if (!hasObject(row)) continue;
    if (!matchesStore(row)) return { failure: 'IDENTITY_MISMATCH' };
    if (!periodMatches(row, dateType, start, end) || (Object.hasOwn(row, 'cateId') && scalar(row.cateId) !== categoryId)) {
      return { failure: 'PAGE_READ_FAILED' };
    }
    const id = allowedText(row.priceSegId, 32);
    const label = allowedText(row.priceSegName, 100);
    if (!id || !/^\d{1,32}$/.test(id) || !label) continue;
    if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(id);
    rows.push({ id, label });
  }
  return { rows, rawCount: reply.data.length };
})()`;

const marketRankingExpression = ({ accountId, storeId }: SycmMarketStore, { category, window }: MarketContext,
  type: 'items' | 'shops', kind: SycmMarketRankKind, { page, pageSize }: MarketPaging, priceSegmentId?: string) => {
  const { code, path, fields } = marketRankKinds[kind];
  return String.raw`(async () => {
    ${sycmNativeFunctions(accountId, storeId)}
    ${sycmListFunctions}
    ${marketValueFunction}
    if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
    const { dateType, start, end, categoryId } = ${categoryScope(window, category)};
    const { page, pageSize, type, rankType, sorted, indexCode, priceSeg, cateFlag } = ${JSON.stringify({ page, pageSize, type,
      rankType: code, sorted: path !== 'items', indexCode: fields, priceSeg: priceSegmentId ?? '', cateFlag: category.flag })};
    const common = { dateType, dateRange: start + '|' + end, pageSize, page, cateId: categoryId, rankType, sellerType: -1,
      cateFlag, keyWord: '', priceSeg, marketVersion: 'free' };
    const filters = type === 'shops' ? common : { ...common, ...(sorted ? { order: '', orderBy: '' } : {}), minPrice: '', maxPrice: '', indexCode };
    const reply = await read(${JSON.stringify(sycmMarketListPaths[type === 'shops' ? 'shops' : path])}, filters,
      { allowArray: true, checkPaging: true });
    if (reply.failure) return reply;
    ${listValidation}
    if ((Object.hasOwn(report, 'rankType') && scalar(report.rankType) !== rankType) ||
      (Object.hasOwn(report, 'priceSeg') && scalar(report.priceSeg) !== priceSeg)) return { failure: 'PAGE_READ_FAILED' };
    const rows = [];
    for (const row of data) {
      if (!hasObject(row)) continue;
      if (!periodMatches(row, dateType, start, end) || !filtersMatch(row, common, ['cateId', 'rankType', 'priceSeg'])) {
        return { failure: 'PAGE_READ_FAILED' };
      }
      const item = hasObject(row.item) ? row.item : {};
      const shop = hasObject(row.shop) ? row.shop : {};
      const firstId = scalar(row.itemId);
      const secondId = scalar(item.itemId);
      if (type === 'items' && firstId != null && secondId != null && firstId !== secondId) return { failure: 'PAGE_READ_FAILED' };
      const id = allowedText(firstId ?? secondId, 32);
      const shopName = allowedText(shop.title, 180);
      if (type === 'items' ? !id || !idPattern.test(id) : !shopName) continue;
      const current = scalar(type === 'items' ? row.isSelfItem : row.isSelfShop);
      rows.push({ rank: valueOf(row.cateRankId, 'count'), rank_change: marketValue(row.cateRankId?.cycleCqc),
        shop_name: shopName, is_tmall: typeof shop.b2CShop === 'boolean' ? shop.b2CShop : null,
        paid_buyers: marketValue(row.payByrCnt), visitors: marketValue(row.uv),
        item_id: id, item_name: allowedText(item.title, 300), search_visitors: marketValue(row.searchUv), cart_people: marketValue(row.cartByrCnt),
        collectors: marketValue(row.cltByrCnt), sale_items: marketValue(row.saleItemCnt), is_current: typeof current === 'boolean' ? current : null });
    }
    return { rows, rawCount: data.length, total };
  })()`;
};

const marketKeywordExpression = ({ accountId, storeId }: SycmMarketStore, { category, window }: MarketContext,
  filters: MarketKeywordFilters) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  ${marketValueFunction}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { dateType, start, end, categoryId } = ${categoryScope(window, category)};
  const { page, pageSize, rankType, wordType, query } = ${JSON.stringify(filters)};
  if (query && allowedText(query, 120) !== query) return { failure: 'REPORT_FILTER_INVALID' };
  const reply = await read(${JSON.stringify(sycmMarketListPaths.keywords)}, { dateType, dateRange: start + '|' + end,
    pageSize, page, order: 'desc', orderBy: 'seIpvUvHits', kwType: wordType, rankType, cateId: categoryId, keyWord: query ?? '',
    device: 0, marketVersion: 'free' }, { checkPaging: true });
  if (reply.failure) return reply;
  ${listValidation}
  if ((Object.hasOwn(report, 'rankType') && scalar(report.rankType) !== rankType) ||
      (Object.hasOwn(report, 'kwType') && scalar(report.kwType) !== wordType)) return { failure: 'PAGE_READ_FAILED' };
  const rows = [];
  for (const row of data) {
    if (!hasObject(row)) continue;
    if (!periodMatches(row, dateType, start, end) ||
        !filtersMatch(row, { cateId: categoryId, rankType, kwType: wordType, keyWord: query ?? '' }, ['cateId', 'rankType', 'kwType', 'keyWord'])) {
      return { failure: 'PAGE_READ_FAILED' };
    }
    const keyword = allowedText(row.searchWord, 180);
    if (keyword) rows.push({ keyword, rank: valueOf(row.rn, 'count'), popularity: marketValue(row.seIpvUvHits),
      click_rate: marketValue(row.clickThroughRate), payment_rate: marketValue(row.payRate), rise: marketValue(row.seUvEx) });
  }
  return { rows, rawCount: data.length, total };
})()`;

type MarketFilters = { period: SycmPeriod; endDate?: string; categoryId: string };
type Text = (value: string) => string;
const readContext = (page: PageProbe, identity: SycmMarketStore, { period, endDate, categoryId }: MarketFilters,
  safeText: Text, checkCookies: () => Promise<void>) => readSycmAuthorizedMarketWindow(page, identity, period, endDate, categoryId, safeText, checkCookies);
const marketMetadata = ({ window, category }: MarketContext) => ({ latest: window.latest, start: window.start, end: window.end, categoryName: category.name });

export async function readSycmMarketPriceSegments(page: PageProbe, identity: SycmMarketStore, filters: MarketFilters,
  safeText: Text, checkCookies: () => Promise<void>) {
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  const result = await evaluateSycmReport<{ rows: PriceSegment[]; rawCount: number }>(page, marketPriceSegmentsExpression(identity, context));
  return { ...marketMetadata(context), ...result };
}

export async function readSycmMarketRanking(page: PageProbe, identity: SycmMarketStore, filters: MarketFilters,
  type: 'items' | 'shops', kind: SycmMarketRankKind, paging: MarketPaging, priceSegmentId: string | undefined,
  safeText: Text, checkCookies: () => Promise<void>) {
  if (priceSegmentId && safeText(priceSegmentId) !== priceSegmentId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  if (priceSegmentId) {
    const { rows } = await evaluateSycmReport<{ rows: PriceSegment[] }>(page, marketPriceSegmentsExpression(identity, context));
    if (!rows.some(row => row.id === priceSegmentId && safeText(row.label) === row.label)) throw new CdpPageError('REPORT_FILTER_INVALID');
    await checkCookies();
  }
  const result = await evaluateSycmReport<List<MarketRankRow>>(page, marketRankingExpression(identity, context, type, kind, paging, priceSegmentId));
  return { ...marketMetadata(context), ...result };
}

export async function readSycmMarketKeywords(page: PageProbe, identity: SycmMarketStore, filters: MarketFilters,
  keywordFilters: MarketKeywordFilters, safeText: Text, checkCookies: () => Promise<void>) {
  if (keywordFilters.query && safeText(keywordFilters.query) !== keywordFilters.query) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  const result = await evaluateSycmReport<List<KeywordRow>>(page, marketKeywordExpression(identity, context, keywordFilters));
  return { ...marketMetadata(context), ...result };
}

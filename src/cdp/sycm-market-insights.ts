import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import { marketValueFunction, readSycmAuthorizedMarketCategory, readSycmAuthorizedMarketWindow, type SycmMarketStore } from './sycm-market.js';
import { evaluateSycmReport, sycmListFunctions, sycmMarketInsightPaths, sycmNativeFunctions, type SycmPeriod } from './sycm-native.js';

export const sycmBandQuadrants = { HgHp: 'high_growth_high_sales', HgLp: 'high_growth_low_sales',
  LgHp: 'low_growth_high_sales', LgLp: 'low_growth_low_sales' } as const;
export const sycmAttributeValueId = /^[0-9][0-9,:|;_#-]{0,95}$/;

type WindowFilters = { categoryId: string; period: SycmPeriod; endDate?: string };
type Context = Awaited<ReturnType<typeof readSycmAuthorizedMarketWindow>>;
type Text = (value: string) => string;
type CheckCookies = () => Promise<void>;
type Rows<T> = { rows: T[]; rawCount: number };
type Band = { band_id: string; label: string; quadrant: typeof sycmBandQuadrants[keyof typeof sycmBandQuadrants]; paid_buyers: string | null };
type Attribute = { attribute_id: string; name: string };
type AttributeValue = { label: string; value_ids: string | null; paid_buyers: string | null; payment_amount_share: string | null;
  payment_amount_growth_rate: string | null; active_item_growth_rate: string | null };
type HotItem = { item_id: string; item_name: string | null; is_tmall: boolean | null; payment_orders: string | null;
  unit_paid_price: string | null; paid_amount: string | null };
type Paging = { page: number; pageSize: number };

const scope = ({ window, category }: Context) => ({ tokenFingerprint: window.tokenFingerprint, categoryId: category.id,
  dateType: window.period, start: window.start, end: window.end });
const windowFields = ({ window, category }: Context) => ({ latest: window.latest, start: window.start, end: window.end, categoryName: category.name });

const attributeExpression = ({ accountId, storeId }: SycmMarketStore, categoryId: string, tokenFingerprint: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const cateId = ${JSON.stringify(categoryId)};
  const reply = await read(${JSON.stringify(sycmMarketInsightPaths.attributes)}, { cateId, marketVersion: 'free' }, { allowArray: true });
  if (reply.failure) return reply;
  if (!Array.isArray(reply.data) || reply.data.length > 200) return { failure: 'PAGE_READ_FAILED' };
  const rows = [];
  const seen = new Set();
  for (const value of reply.data) {
    if (!hasObject(value)) continue;
    if (!matchesStore(value)) return { failure: 'IDENTITY_MISMATCH' };
    if (!filtersMatch(value, { cateId }, ['cateId'])) return { failure: 'PAGE_READ_FAILED' };
    const id = allowedText(value.id, 32);
    const name = allowedText(value.name, 150);
    if (!id || !idPattern.test(id) || !name) continue;
    if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(id);
    rows.push({ attribute_id: id, name });
  }
  return { rows, rawCount: reply.data.length };
})()`;

const insightExpression = ({ accountId, storeId }: SycmMarketStore, context: Context, mode: 'bands' | 'bandItems' | 'values' | 'attributeItems',
  selection: { bandId?: string; attributes?: string[]; valueIds?: string; paging?: Paging } = {}) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  ${marketValueFunction}
  const { categoryId: cateId, dateType, start, end, tokenFingerprint } = ${JSON.stringify(scope(context))};
  if (await fingerprint() !== tokenFingerprint) return { failure: 'AUTH_UNVERIFIED' };
  const { bandId, attributes, valueIds, paging } = ${JSON.stringify(selection)};
  const mode = ${JSON.stringify(mode)};
  const params = { cateId, dateType, dateRange: start + '|' + end, sellerType: -1, indType: 'pay_ord_amt', marketVersion: 'free' };
  if (mode === 'bandItems' || mode === 'attributeItems') Object.assign(params, { page: 1, pageSize: 10, order: 'desc',
    orderBy: 'payMentVolume', indexCode: 'payMentVolume,perItemAmt' });
  if (attributes) params.propIds = attributes.join(',');
  if (bandId !== undefined) params.priceRangeId = bandId;
  if (valueIds !== undefined) params.valueIds = valueIds;
  if (mode === 'values') Object.assign(params, { page: paging.page, pageSize: paging.pageSize, order: 'desc', orderBy: 'payByrCnt',
    indexCode: 'payByrCnt,payOrdAmtRate,payAmtGrowRate,dynamicPctSaleRate' });
  const reply = await read(${JSON.stringify(sycmMarketInsightPaths[mode])}, params,
    { allowArray: mode !== 'values', allowNull: mode === 'bands', checkPaging: mode !== 'bands' });
  if (reply.failure) return reply;
  const report = reply.data;
  const scoped = (value, keys) => periodMatches(value, dateType, start, end) && filtersMatch(value, params, keys);
  if (mode === 'bands') {
    if (report === null || (Array.isArray(report) && !report.length)) return { rows: [], rawCount: 0 };
    if (!hasObject(report)) return { failure: 'PAGE_READ_FAILED' };
    const groups = ${JSON.stringify(sycmBandQuadrants)};
    const rows = [];
    const seen = new Set();
    let rawCount = 0;
    for (const [key, quadrant] of Object.entries(groups)) {
      const group = report[key];
      if (group == null) continue;
      if (!Array.isArray(group)) return { failure: 'PAGE_READ_FAILED' };
      rawCount += group.length;
      if (rawCount > 200) return { failure: 'PAGE_RESULT_TOO_LARGE' };
      for (const row of group) {
        if (!hasObject(row)) continue;
        if (!matchesStore(row)) return { failure: 'IDENTITY_MISMATCH' };
        if (!scoped(row, ['cateId'])) return { failure: 'PAGE_READ_FAILED' };
        const id = allowedText(row.priceRangeId, 32);
        const label = allowedText(row.priceRangeName, 100);
        if (!id || !/^\d{1,32}$/.test(id) || !label) continue;
        if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
        seen.add(id);
        rows.push({ band_id: id, label, quadrant, paid_buyers: marketValue(row.payByrCnt) });
      }
    }
    const metadata = ['shopId', 'storeId', 'cateId', 'dateType', 'dateRange', 'startDate', 'endDate'];
    if (Object.keys(report).some(key => !Object.hasOwn(groups, key) && !metadata.includes(key))) return { failure: 'PAGE_READ_FAILED' };
    rows.sort((a, b) => BigInt(a.band_id) < BigInt(b.band_id) ? -1 : BigInt(a.band_id) > BigInt(b.band_id) ? 1 : 0);
    return { rows, rawCount };
  }
  const data = Array.isArray(report) ? report : report.data;
  if (!Array.isArray(data) || data.length > (mode === 'values' ? paging.pageSize : 50)) return { failure: 'PAGE_READ_FAILED' };
  const rows = [];
  if (mode === 'values') {
    if ((Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(paging.page)) ||
        (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(paging.pageSize))) return { failure: 'PAGE_READ_FAILED' };
    const total = report.recordCount == null ? null : valueOf(report.recordCount, 'count');
    if (total !== null && data.length && BigInt(total) < BigInt((paging.page - 1) * paging.pageSize + data.length)) return { failure: 'PAGE_READ_FAILED' };
    const keyPattern = ${sycmAttributeValueId};
    for (const row of data) {
      if (!hasObject(row)) continue;
      if (!matchesStore(row)) return { failure: 'IDENTITY_MISMATCH' };
      if (!scoped(row, ['cateId', 'propIds'])) return { failure: 'PAGE_READ_FAILED' };
      const label = allowedText(row.valueName, 180);
      const id = allowedText(row.valueIds, 96);
      if (!label) continue;
      rows.push({ label, value_ids: id && keyPattern.test(id) ? id : null, paid_buyers: marketValue(row.payByrCnt),
        payment_amount_share: marketValue(row.payOrdAmtRate), payment_amount_growth_rate: marketValue(row.payAmtGrowRate),
        active_item_growth_rate: marketValue(row.dynamicPctSaleRate) });
    }
    return { rows, total, rawCount: data.length };
  }
  const seen = new Set();
  for (const row of data) {
    if (!hasObject(row)) continue;
    if (!matchesStore(row)) return { failure: 'IDENTITY_MISMATCH' };
    if (!scoped(row, ['cateId', 'propIds', 'priceRangeId', 'valueIds'])) return { failure: 'PAGE_READ_FAILED' };
    const item = hasObject(row.item) ? row.item : {};
    const outerId = scalar(row.itemId);
    const innerId = scalar(item.itemId);
    if (outerId != null && innerId != null && outerId !== innerId) return { failure: 'PAGE_READ_FAILED' };
    const id = allowedText(outerId ?? innerId, 32);
    if (!id || !idPattern.test(id)) continue;
    if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(id);
    rows.push({ item_id: id, item_name: allowedText(item.title, 300), is_tmall: typeof item.isMallItem === 'boolean' ? item.isMallItem : null,
      payment_orders: marketValue(row.payMentVolume), unit_paid_price: marketCurrency(row.perItemAmt), paid_amount: marketCurrency(row.payAmt) });
  }
  return { rows, rawCount: data.length };
})()`;

function readContext(page: PageProbe, identity: SycmMarketStore, { categoryId, period, endDate }: WindowFilters,
  safeText: Text, checkCookies: CheckCookies) {
  return readSycmAuthorizedMarketWindow(page, identity, period, endDate, categoryId, safeText, checkCookies);
}

export async function readSycmCategoryAttributes(page: PageProbe, identity: SycmMarketStore, categoryId: string, safeText: Text, checkCookies: CheckCookies) {
  const { category, tokenFingerprint } = await readSycmAuthorizedMarketCategory(page, identity, categoryId, safeText, checkCookies);
  const result = await evaluateSycmReport<Rows<Attribute>>(page, attributeExpression(identity, category.id, tokenFingerprint));
  return { categoryName: category.name, ...result };
}

export async function readSycmMarketPriceBands(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters, safeText: Text, checkCookies: CheckCookies) {
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  const result = await evaluateSycmReport<Rows<Band>>(page, insightExpression(identity, context, 'bands'));
  return { ...windowFields(context), ...result };
}

export async function readSycmMarketPriceBandItems(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  bandId: string, safeText: Text, checkCookies: CheckCookies) {
  if (safeText(bandId) !== bandId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  const { rows } = await evaluateSycmReport<Rows<Band>>(page, insightExpression(identity, context, 'bands'));
  if (!rows.some(row => row.band_id === bandId && safeText(row.label) === row.label)) throw new CdpPageError('REPORT_FILTER_INVALID');
  await checkCookies();
  const result = await evaluateSycmReport<Rows<HotItem>>(page, insightExpression(identity, context, 'bandItems', { bandId }));
  return { ...windowFields(context), ...result };
}

async function readAttributeContext(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters, attributes: string[],
  safeText: Text, checkCookies: CheckCookies) {
  if (attributes.some(id => safeText(id) !== id)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = await readContext(page, identity, filters, safeText, checkCookies);
  const { rows } = await evaluateSycmReport<Rows<Attribute>>(page,
    attributeExpression(identity, context.category.id, context.window.tokenFingerprint));
  if (!attributes.every(id => rows.some(row => row.attribute_id === id && safeText(row.name) === row.name))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  await checkCookies();
  return context;
}

export async function readSycmMarketAttributeValues(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  attributes: string[], paging: Paging, safeText: Text, checkCookies: CheckCookies) {
  const context = await readAttributeContext(page, identity, filters, attributes, safeText, checkCookies);
  const result = await evaluateSycmReport<Rows<AttributeValue> & { total: string | null }>(page,
    insightExpression(identity, context, 'values', { attributes, paging }));
  return { ...windowFields(context), ...result };
}

export async function readSycmMarketAttributeItems(page: PageProbe, identity: SycmMarketStore, filters: WindowFilters,
  attributes: string[], valueIds: string, paging: Paging, safeText: Text, checkCookies: CheckCookies) {
  if (safeText(valueIds) !== valueIds) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = await readAttributeContext(page, identity, filters, attributes, safeText, checkCookies);
  const { rows } = await evaluateSycmReport<Rows<AttributeValue>>(page, insightExpression(identity, context, 'values', { attributes, paging }));
  if (rows.filter(row => row.value_ids === valueIds && safeText(row.label) === row.label).length !== 1) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  await checkCookies();
  const result = await evaluateSycmReport<Rows<HotItem>>(page, insightExpression(identity, context, 'attributeItems', { attributes, valueIds }));
  return { ...windowFields(context), ...result };
}

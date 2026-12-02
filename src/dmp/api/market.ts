import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CdpPageError, isCdpPermissionDenied } from '../../cdp/page-errors.js';
import { DMP_GW_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';

export const marketPath = '/api/subdivide/market';
type WireId = string | number;
type ReportObject = Record<string, unknown>;
export type MarketScene = 'opportunity' | 'ranking';
export type MarketSubject = 'SHOP' | 'ITEM';
export type MarketReportParams = { cateId: WireId; periodType: 1 | 2 | 3; date: string };

const scenes = { opportunity: 'subdivideMarketChance', ranking: 'subdivideMarketRank' } as const;
const day = z.iso.date().refine(value => !value.startsWith('0000-'));

function reportObject(value: unknown): ReportObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ReportObject : null;
}

function readObject(value: unknown) {
  const object = reportObject(value);
  if (!object && value != null) throw new CdpPageError('PAGE_READ_FAILED');
  return object;
}

function readList(value: unknown): unknown[] | null {
  if (value == null || Array.isArray(value)) return value ?? null;
  throw new CdpPageError('PAGE_READ_FAILED');
}

export function marketCategoryId(value: unknown): string | null {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^(?!0+$)\d{1,32}$/.test(id) ? id.replace(/^0+/, '') : null;
}

function categoryWireId(value: unknown): WireId | null {
  return marketCategoryId(value) ? value as WireId : null;
}

const marketDay = (value: unknown) => {
  const raw = Number.isSafeInteger(value) ? String(value) : value;
  const iso = typeof raw === 'string' ? raw.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : raw;
  const parsed = day.safeParse(iso);
  return parsed.success ? parsed.data : null;
};

type MarketCategory = { id: WireId; parent: WireId; name: unknown };

export function getMarketCategories() {
  return fetchDmpPage<MarketCategory[] | null>({
    base: DMP_GW_BASE, path: marketPath + '/shop/std/cate', method: 'GET', params: { cateModel: 2, filterModel: 0 },
    projectData(value) {
      const list = readList(value);
      if (!list) return null;
      const categories = new Map<string, MarketCategory | null>();
      const parents = new Set<string>();
      const add = (id: WireId, parent: WireId, name: unknown) => {
        const key = marketCategoryId(id)!;
        const previous = categories.get(key);
        if (previous === undefined) categories.set(key, { id, parent, name });
        else if (previous && (marketCategoryId(previous.parent) !== marketCategoryId(parent) ||
          (name != null && previous.name != null && name !== previous.name))) {
          categories.set(key, null);
        } else if (previous && previous.name == null) previous.name = name;
      };
      for (const entry of list) {
        const row = reportObject(entry);
        if (!row) continue;
        const rootId = categoryWireId(row.cate1Id);
        const root = marketCategoryId(rootId);
        const secondId = categoryWireId(row.cate2Id);
        const second = marketCategoryId(secondId);
        if (rootId === null || !root || secondId === null || !second) continue;
        parents.add(root);
        if (root !== second) add(secondId, rootId, row.cate2Name);
        const leafId = categoryWireId(row.leafCateId);
        const leaf = marketCategoryId(leafId);
        if (leaf === second || row.leafCateId == null || row.leafCateId === '' || row.leafCateId === 0 || row.leafCateId === '0') continue;
        parents.add(second);
        if (leafId !== null && leaf !== root) add(leafId, secondId, row.leafCateName);
      }
      return [...categories].flatMap(([key, row]) => row && !parents.has(key) ? [row] : []);
    },
  });
}

export async function getMarketLatestDay(scene: MarketScene) {
  const result = await fetchDmpPage<WireId | null>({
    base: DMP_GW_BASE, path: '/api/latestDay', method: 'GET', params: { sceneCode: scenes[scene] },
    projectData: value => marketDay(value) ? value as WireId : null,
  });
  const latest = marketDay(result);
  if (!latest) throw new CdpPageError('PAGE_READ_FAILED');
  return latest;
}

type MarketRange = { start_date: string; end_date: string };
function marketRange(start: unknown, end: unknown): MarketRange | null {
  if ((start == null || start === '') && (end == null || end === '')) return null;
  const start_date = marketDay(start);
  const end_date = marketDay(end);
  if (!start_date || !end_date || start_date > end_date) throw new CdpPageError('PAGE_READ_FAILED');
  return { start_date, end_date };
}

export async function getMarketDateRange(periodType: MarketReportParams['periodType'], date: string) {
  const result = await fetchDmpPage<Record<string, unknown>>({
    base: DMP_GW_BASE, path: marketPath + '/date/range', method: 'GET', params: { periodType, date },
    projectData(value) {
      const data = readObject(value);
      const current = marketRange(data?.startDate, data?.endDate);
      const comparison = marketRange(data?.compareStartDate, data?.compareEndDate);
      return { startDate: current ? data?.startDate : null, endDate: current ? data?.endDate : null,
        compareStartDate: comparison ? data?.compareStartDate : null, compareEndDate: comparison ? data?.compareEndDate : null };
    },
  });
  return { range: marketRange(result.startDate, result.endDate),
    comparison_range: marketRange(result.compareStartDate, result.compareEndDate) };
}

export { readObject as readMarketObject, readList as readMarketList, reportObject as marketReportRow };

export async function readMarketReport<T>(read: () => Promise<T>) {
  try { return { data: await read(), permissionDenied: false } as const; }
  catch (error) {
    if (!isCdpPermissionDenied(error)) throw error;
    return { data: null, permissionDenied: true } as const;
  }
}

export const marketOverviewMetrics = {
  paid_amount: ['total', 'alipayAmt', 'cny'],
  active_items: ['item', 'saleCnt', 'count'], new_items: ['item', 'newCnt', 'count'],
  hot_items: ['item', 'hotCnt', 'count'], price_per_unit: ['item', 'qup', 'cny'],
  paid_buyers: ['crowd', 'alipayUv', 'count'], purchase_frequency: ['crowd', 'apf', 'times_per_buyer'],
  price_per_purchase: ['crowd', 'nup', 'cny'], new_buyers: ['crowd', 'newCustCnt', 'count'],
  ad_paid_amount: ['product', 'alipayInshopAmt', 'cny'], ad_clicks: ['product', 'clk', 'count'],
  paid_conversion_rate: ['product', 'cvr', 'rate'], ad_roi: ['product', 'roi', 'ratio'],
} as const;

type MarketMetric = { metric: keyof typeof marketOverviewMetrics; marketGrowth: unknown;
  marketJudgment: unknown; shopValue: unknown; shopGrowth: unknown; shopJudgment: unknown };

export function assertMarketShop(shop: ReportObject | null, storeId: string) {
  if ([shop?.shopId, shop?.storeId].some(id => id != null && marketCategoryId(id) !== storeId.replace(/^0+/, ''))) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

type MarketReportScope = { cateId: WireId; date: string; periodType: string | number } &
  Partial<Record<'propertyId' | 'tagId' | 'chanceCode', WireId>>;

export function assertMarketReportScope(report: ReportObject, params: MarketReportScope) {
  const categoryId = marketCategoryId(params.cateId);
  if ((report.cateId != null && marketCategoryId(report.cateId) !== categoryId) ||
      (report.categoryId != null && marketCategoryId(report.categoryId) !== categoryId) ||
      (report.date != null && marketDay(report.date) !== marketDay(params.date)) ||
      (report.periodType != null && String(report.periodType) !== String(params.periodType))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  for (const field of ['propertyId', 'tagId', 'chanceCode'] as const) {
    if (params[field] !== undefined && report[field] != null && String(report[field]) !== String(params[field])) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
  }
}

export function getMarketOverview(params: MarketReportParams, storeId: string) {
  return readMarketReport(() => fetchDmpPage<{
    empty: boolean; metrics: MarketMetric[]; headline: ReportObject; insight: ReportObject | null;
  } | null>({
    base: DMP_GW_BASE, path: marketPath + '/overview', method: 'POST', body: params,
    projectData(value) {
      const data = readObject(value);
      if (!data) return null;
      assertMarketReportScope(data, params);
      const cards = { total: data, item: readObject(data.item), crowd: readObject(data.crowd), product: readObject(data.product) };
      const shopCards = { total: readObject(data.shop), item: readObject(cards.item?.shop),
        crowd: readObject(cards.crowd?.shop), product: readObject(cards.product?.shop) };
      for (const shop of Object.values(shopCards)) assertMarketShop(shop, storeId);
      const own = shopCards.total;
      const metrics = (Object.keys(marketOverviewMetrics) as Array<keyof typeof marketOverviewMetrics>).map(metric => {
        const [group, key] = marketOverviewMetrics[metric];
        const market = readObject(cards[group]?.market);
        const shop = shopCards[group];
        return { metric, marketGrowth: market?.[key + 'Pop'],
          marketJudgment: group === 'total' ? market?.[key + 'PopJudge'] : null,
          shopValue: shop?.[key], shopGrowth: shop?.[key + 'Pop'], shopJudgment: shop?.[key + 'PopJudge'] };
      });
      const insight = readObject(data.dataInsight);
      return { empty: Object.keys(data).length === 0, metrics,
        headline: { firstLevelPaidAmountGrowth: readObject(data.cate1)?.alipayAmtPop, shopRank: own?.rank, shopRankChange: own?.rankPop },
        insight: insight && { title: insight.title, marketOverview: insight.marketOverview, shopChance: insight.shopChance } };
    },
  }));
}

export const marketRankMetrics = {
  alipayQuantity: ['成交件数', 'count'], pvCnt: ['浏览量', 'count'], pvCntPop: ['浏览量环比', 'rate'],
  schCnt: ['搜索量', 'count'], schCntPop: ['搜索量环比', 'rate'], schZb: ['搜索量占比', 'rate'],
  schZbPop: ['搜索量占比环比', 'rate'], adClick: ['付费点击量', 'count'], adClickPop: ['付费点击量环比', 'rate'],
  roi: ['效果广告1日ROI', 'ratio'], roiPop: ['ROI环比', 'rate'],
  rank: ['排名', 'position'], rankPop: ['排名变化', 'positions'],
} as const;

export const marketRankCode = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
export function marketRankWireCode(value: unknown): WireId | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  return typeof value === 'string' && marketRankCode.test(value) ? value : null;
}

export type MarketRankMetric = keyof typeof marketRankMetrics;
function knownRankMetric(value: unknown): value is MarketRankMetric {
  return typeof value === 'string' && Object.hasOwn(marketRankMetrics, value);
}

export function getMarketRankTypes(subjectType: MarketSubject) {
  return readMarketReport(() => fetchDmpPage<Array<{
    code: WireId; name: unknown; description: unknown; metrics: MarketRankMetric[];
  } | null> | null>({
    base: DMP_GW_BASE, path: marketPath + '/ranking/type', method: 'GET', params: { subjectType },
    projectData(data) {
      return readList(readObject(data)?.list)?.map(value => {
        const row = reportObject(value);
        const code = marketRankWireCode(row?.rankType);
        return row && code !== null ? { code, name: row.rankName, description: row.rankDesc,
          metrics: [...new Set((readList(row.displayMetrics) ?? []).filter(knownRankMetric))] } : null;
      }) ?? null;
    },
  }));
}

type FacetRecord<T> = { value: T; checksum: string };

function facetChecksum(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function keepFacet<T>(value: T): FacetRecord<T> {
  return { value, checksum: facetChecksum(value) };
}

function verifiedFacet<T>(record: FacetRecord<T> | null | undefined): T | null {
  // Values sent back to the gateway must survive CDP credential sanitization unchanged.
  return record && Object.hasOwn(record, 'value') && record.value !== undefined &&
    facetChecksum(record.value) === record.checksum ? record.value : null;
}

function facetWireValue(value: unknown): WireId | null {
  if (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value;
  return typeof value === 'string' && value.length <= 256 && value.trim() &&
    !value.includes('[redacted]') && !/[\u0000-\u001f\u007f]/u.test(value) ? value : null;
}

async function getMarketFacetRows<Raw, Row>(
  path: '/item/price/range' | '/item/properties' | '/crowd/tag/list' | '/item/chance' | '/crowd/chance',
  params: Record<string, WireId>,
  project: (values: unknown[]) => Array<Raw | null>,
  verify: (value: Raw) => Row | null,
) {
  const result = await readMarketReport(() => fetchDmpPage<Array<Raw | null> | null>({
    base: DMP_GW_BASE, path: marketPath + path, method: 'GET', params,
    projectData(data) {
      const list = readList(readObject(data)?.list);
      return list ? project(list) : null;
    },
  }));
  return { ...result, data: result.data?.map(row => row == null ? null : verify(row)) ?? null };
}

type PriceBounds = { minPrice?: WireId | null; maxPrice?: WireId | null };

function validPrice(value: unknown): value is WireId {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 &&
    (!Number.isInteger(value) || Number.isSafeInteger(value));
  return typeof value === 'string' && value.length <= 120 && /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
}

function priceDecimal(value: WireId) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fractional = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fractional), exponent: Number(exponent) - fractional.length };
}

function pricesReversed(minPrice: WireId, maxPrice: WireId) {
  const min = priceDecimal(minPrice);
  const max = priceDecimal(maxPrice);
  const exponent = Math.min(min.exponent, max.exponent);
  return min.digits * 10n ** BigInt(min.exponent - exponent) > max.digits * 10n ** BigInt(max.exponent - exponent);
}

function readPriceBounds(row: ReportObject): PriceBounds | null {
  const { minPrice, maxPrice } = row;
  if ((minPrice == null && maxPrice == null) || (minPrice != null && !validPrice(minPrice)) ||
      (maxPrice != null && !validPrice(maxPrice))) {
    return null;
  }
  if (minPrice != null && maxPrice != null && pricesReversed(minPrice, maxPrice)) return null;
  return { ...(minPrice === undefined ? {} : { minPrice }),
    ...(maxPrice === undefined ? {} : { maxPrice }) };
}

export function getMarketRankingPriceBands(cateId: WireId) {
  return getMarketFacetRows('/item/price/range', { cateId }, values => values.map(value => {
    const row = reportObject(value);
    const bounds = row && readPriceBounds(row);
    return bounds && { bounds: keepFacet(bounds), name: row?.priceRangeName };
  }), row => {
    const bounds = verifiedFacet(row.bounds);
    return bounds && { bounds, name: row.name };
  });
}

type ProjectedOption = { value: FacetRecord<WireId>; name: unknown };
type ProjectedFacetGroup = ProjectedOption & { options: Array<ProjectedOption | null> | null };

function projectOption(value: unknown, name: unknown): ProjectedOption | null {
  const option = facetWireValue(value);
  return option === null ? null : { value: keepFacet(option), name };
}

function verifyFacetGroup(group: ProjectedFacetGroup) {
  const id = verifiedFacet(group.value);
  if (id === null) return null;
  const options = (group.options ?? []).flatMap(option => {
    const value = verifiedFacet(option?.value);
    return value === null ? [] : [{ value, name: option?.name }];
  });
  return { id, name: group.name, options };
}

export function getMarketRankingProperties(cateId: WireId) {
  return getMarketFacetRows('/item/properties', { cateId }, values => values.map(value => {
    const row = reportObject(value);
    const group = projectOption(row?.propertyId, row?.propertyName);
    if (!group) return null;
    const options = readList(row?.propertyValues)?.map(value => {
      const option = reportObject(value);
      return projectOption(option?.propertyValueId, option?.propertyValueName);
    }) ?? null;
    return { ...group, options };
  }), verifyFacetGroup);
}

function browserRankingTagId(value: unknown): WireId | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : value;
}

function canSendRankingTag(id: WireId, wireId: WireId) {
  return typeof wireId === 'string' || (Number.isSafeInteger(wireId) &&
    (typeof id === 'number' || /^[+-]?\d+$/.test(id.trim())));
}

export function getMarketRankingAudienceTags() {
  return getMarketFacetRows('/crowd/tag/list', { scene: 'rank' }, values => {
    const rows = values.map(reportObject);
    const wireIds = rows.map(row => browserRankingTagId(row?.tagId));
    const counts = new Map<WireId, number>();
    // An otherwise unusable or redacted label can still collide in the gateway.
    for (const wireId of wireIds) {
      if (wireId !== null) counts.set(wireId, (counts.get(wireId) ?? 0) + 1);
    }
    return rows.map((row, index) => {
      const group = projectOption(row?.tagId, row?.tagName);
      if (!group) return null;
      const wireId = wireIds[index];
      const selection = wireId !== null && counts.get(wireId) === 1 && canSendRankingTag(group.value.value, wireId)
        ? keepFacet(wireId) : null;
      const options = readList(row?.options)?.map(value => {
        const option = reportObject(value);
        return projectOption(option?.optionValue ?? option?.optionName, option?.optionName ?? option?.optionValue);
      }) ?? null;
      return { ...group, options, selection };
    });
  }, row => {
    const group = verifyFacetGroup(row);
    return group && { ...group, wireId: verifiedFacet(row.selection) };
  });
}

function getMarketGrowthChoices(
  path: '/item/properties' | '/crowd/tag/list',
  params: Record<string, WireId>,
  idKey: 'propertyId' | 'tagId',
  nameKey: 'propertyName' | 'tagName',
) {
  return getMarketFacetRows(path, params, values => values.map(value => {
    const row = reportObject(value);
    return projectOption(row?.[idKey], row?.[nameKey]);
  }), row => {
    const id = verifiedFacet(row.value);
    return id === null ? null : { id, name: row.name };
  });
}

export function getMarketGrowthProperties(cateId: WireId) {
  return getMarketGrowthChoices('/item/properties', { cateId }, 'propertyId', 'propertyName');
}

export function getMarketGrowthTags() {
  return getMarketGrowthChoices('/crowd/tag/list', { scene: 'crowdChance' }, 'tagId', 'tagName');
}

const marketGrowthScores = {
  search_potential: 'aScore',
  sales_potential: 'bScore',
  new_customer_potential: 'cScore',
  blue_ocean_index: 'eScore',
} as const;

type GrowthScore = keyof typeof marketGrowthScores;
export type MarketItemGrowthCell = { displayValue: unknown; scores: Record<GrowthScore, unknown> | null };
type ItemGrowthRow = { priceRange: unknown; cells: Array<MarketItemGrowthCell | null> | null };
type CrowdGrowthRow = { name: unknown; paidBuyers: unknown; paidBuyerGrowth: unknown; avgOrderValue: unknown };

function getMarketGrowthReport<Row, Extra extends object>(
  path: '/item/growth' | '/crowd/growth',
  params: MarketReportParams & { propertyId?: WireId; tagId?: WireId },
  projectRow: (value: unknown) => Row | null,
  projectExtra: (data: ReportObject) => Extra,
) {
  return readMarketReport(() => fetchDmpPage<({
    insight: unknown; rows: Array<Row | null> | null;
  } & Extra) | null>({
    base: DMP_GW_BASE, path: marketPath + path, method: 'POST', body: params,
    projectData(value) {
      const data = readObject(value);
      if (!data) return null;
      assertMarketReportScope(data, params);
      return { insight: data.dataInsight, rows: readList(data.rows)?.map(projectRow) ?? null, ...projectExtra(data) };
    },
  }));
}

export function getMarketItemGrowth(params: MarketReportParams & { propertyId?: WireId }) {
  return getMarketGrowthReport('/item/growth', params, (value): ItemGrowthRow | null => {
    const row = reportObject(value);
    if (!row || (row.values != null && !Array.isArray(row.values))) return null;
    const cells = row.values?.map((cell): MarketItemGrowthCell | null => {
      if (cell == null) return null;
      const object = reportObject(cell);
      if (!object) return { displayValue: cell, scores: null };
      return { displayValue: object.value ?? object.displayValue ?? object.text ?? object.rawValue,
        scores: {
          search_potential: object[marketGrowthScores.search_potential],
          sales_potential: object[marketGrowthScores.sales_potential],
          new_customer_potential: object[marketGrowthScores.new_customer_potential],
          blue_ocean_index: object[marketGrowthScores.blue_ocean_index],
        } };
    }) ?? null;
    return { priceRange: row.priceRange, cells };
  }, data => ({ columns: readList(readObject(data.headers)?.columns) }));
}

export function getMarketCrowdGrowth(params: MarketReportParams & { tagId: WireId }) {
  return getMarketGrowthReport('/crowd/growth', params, (value): CrowdGrowthRow | null => {
    const row = reportObject(value);
    return row && { name: row.optionName, paidBuyers: row.alipayUv, paidBuyerGrowth: row.alipayUvPop, avgOrderValue: row.atv };
  }, () => ({}));
}

export function getMarketOpportunityDivisions(kind: 'track' | 'crowd', params: MarketReportParams) {
  const path = kind === 'track' ? '/item/chance' : '/crowd/chance';
  return getMarketFacetRows(path, params, values => projectMarketClickCodes(values, 'code', (row, explicitCode) => {
    const code = projectOption(row.code, row.title);
    return code && { ...code, explicitCode, tag: row.tag, description: row.description };
  }), row => {
    const id = verifiedFacet(row.value);
    return id === null ? null : { id, explicitCode: verifiedFacet(row.explicitCode),
      title: row.name, tag: row.tag, description: row.description };
  });
}

function projectMarketClickCodes<Row>(
  values: unknown[],
  idField: 'code' | 'trackId' | 'crowdId',
  project: (row: ReportObject, explicitCode: FacetRecord<string> | null) => Row | null,
) {
  const rows = values.map(reportObject);
  const codes = rows.map(row => {
    const id = row?.[idField];
    return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
  });
  const counts = new Map<string, number>();
  for (const code of codes) if (code !== null) counts.set(code, (counts.get(code) ?? 0) + 1);
  return rows.map((row, index) => {
    if (!row) return null;
    const code = codes[index];
    // Detect aliases before sanitization because clicks send the same string for both forms.
    const explicitCode = code !== null && counts.get(code) === 1 ? keepFacet(code) : null;
    return project(row, explicitCode);
  });
}

type OpportunityListParams = MarketReportParams & { chanceCode: WireId };
type CrowdOpportunityParams = Omit<OpportunityListParams, 'cateId' | 'periodType'> & { cateId: string; periodType: string };

function getMarketOpportunityList<Row extends object>(
  path: '/item/track/list' | '/crowd/list',
  params: OpportunityListParams | CrowdOpportunityParams,
  idField: 'trackId' | 'crowdId',
  projectRow: (row: ReportObject) => (Row & ProjectedOption) | null,
) {
  return readMarketReport(async () => {
    const rows = await fetchDmpPage<Array<(Row & ProjectedOption & { explicitCode: FacetRecord<string> | null }) | null> | null>({
      base: DMP_GW_BASE, path: marketPath + path, method: 'POST', body: params,
      projectData(data) {
        const report = readObject(data);
        if (report) assertMarketReportScope(report, params);
        const list = readList(report?.list);
        return list && projectMarketClickCodes(list, idField, (row, explicitCode) => {
          const projected = projectRow(row);
          return projected && { ...projected, explicitCode };
        });
      },
    });
    return rows?.map(row => {
      if (!row) return null;
      const { value, name, explicitCode, ...metrics } = row;
      const id = verifiedFacet(value);
      return id === null ? null : { ...metrics, id, name, explicitCode: verifiedFacet(explicitCode) };
    }) ?? null;
  });
}

export function getMarketTrackOpportunityList(params: OpportunityListParams) {
  return getMarketOpportunityList('/item/track/list', params, 'trackId', row => {
    const track = projectOption(row.trackId, row.trackName);
    return track && { ...track, potential: row.dScore, shopRank: row.shopAlipayRank, collected: row.collected };
  });
}

export function getMarketCrowdOpportunityList(params: OpportunityListParams) {
  return getMarketOpportunityList('/crowd/list', { ...params, cateId: String(params.cateId), periodType: String(params.periodType) }, 'crowdId', row => {
    const crowd = projectOption(row.crowdId, row.crowdName);
    return crowd && { ...crowd, tgi: row.tgi, clickCost: row.clkCost, collected: row.collected };
  });
}

export type MarketRankingFilters = PriceBounds & {
  properties: Array<{ propertyId: WireId; propertyValueIds: WireId[] }>;
  options: Array<{ tagId: WireId; optionValues: WireId[] }>;
};

type RankingRow = {
  rank: unknown; rankPop: unknown; id: WireId | null; name: unknown; shopName: unknown;
  shopId: WireId | null; reservePrice: unknown; startsDays: unknown; metrics: ReportObject;
};

export function getMarketRanking(
  params: MarketReportParams & { subjectType: MarketSubject; rankType: WireId }, displayedMetrics: MarketRankMetric[], storeId: string,
  filters: MarketRankingFilters = { properties: [], options: [] },
) {
  const project = (data: unknown): RankingRow | null => {
    const row = reportObject(data);
    if (!row) return null;
    const item = params.subjectType === 'ITEM';
    const shopId = categoryWireId(row.shopId ?? row.storeId);
    return { rank: row.rank, rankPop: row.rankPop, id: item ? categoryWireId(row.itemId) : shopId,
      name: item ? row.itemName : row.shopName, shopName: row.shopName, shopId,
      reservePrice: item ? row.reservePrice : null, startsDays: item ? row.startsDays : null,
      metrics: Object.fromEntries(displayedMetrics.map(key => [key, row[key]])) };
  };
  return readMarketReport(() => fetchDmpPage<{ rows: Array<RankingRow | null> | null; shop: RankingRow | null } | null>({
    base: DMP_GW_BASE, path: marketPath + '/ranking/list', method: 'POST',
    body: { ...params, ...filters },
    projectData(value) {
      const data = readObject(value);
      if (!data) return null;
      assertMarketReportScope(data, params);
      if ((data.subjectType != null && String(data.subjectType).toUpperCase() !== params.subjectType) ||
          (data.rankType != null && String(data.rankType) !== String(params.rankType))) {
        throw new CdpPageError('REPORT_FILTER_INVALID');
      }
      const own = params.subjectType === 'SHOP' ? readObject(data.shop) : null;
      assertMarketShop(own, storeId);
      return { rows: readList(data.rankList)?.map(project) ?? null, shop: own && project(own) };
    },
  }));
}

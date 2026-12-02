import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import {
  getDmpReportIdentity, readDmpReportValue,
  getMarketCategories, getMarketDateRange, getMarketLatestDay, getMarketOverview, getMarketRanking, getMarketRankTypes,
  getMarketRankingAudienceTags, getMarketRankingPriceBands, getMarketRankingProperties,
  getMarketGrowthProperties, getMarketGrowthTags, getMarketItemGrowth, getMarketCrowdGrowth,
  getMarketOpportunityDivisions, getMarketTrackOpportunityList, getMarketCrowdOpportunityList,
  marketCategoryId, marketOverviewMetrics, marketRankCode, marketRankMetrics, marketRankWireCode,
  type MarketItemGrowthCell, type MarketRankMetric, type MarketRankingFilters, type MarketScene,
} from '../dmp/index.js';

const day = z.iso.date().refine(value => !value.startsWith('0000-'));
const month = z.string().regex(/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/);
const period = z.enum(['last_7_days', 'last_30_days', 'calendar_month']);
const periodCodes = { last_7_days: 1, last_30_days: 2, calendar_month: 3 } as const;
const earliestRollingDay = { opportunity: '2026-03-23', ranking: '2026-04-01' } as const;
const earliestCalendarMonth = '2026-03';
const subject = z.enum(['shop', 'item']);
const subjectCodes = { shop: 'SHOP', item: 'ITEM' } as const;
const id = z.string().regex(/^(?!0+$)\d{1,32}$/);
const sceneKind = z.enum(['opportunity', 'ranking']);
const value = z.union([z.number(), z.string()]).nullable();
const status = z.enum(['results', 'empty', 'unavailable', 'permission_denied']);
const category = z.strictObject({ category_id: id, name: z.string().nullable(), parent_id: id });
const range = z.strictObject({ start_date: day, end_date: day });
const scopeInput = {
  category_id: id.optional().describe('市场类目目录中的叶子类目，省略时使用首项'),
  period: period.optional().describe('近 7 天、近 30 天或自然月，默认近 7 天'),
  report_date: z.union([day, month]).optional().describe('最近周期传 YYYY-MM-DD，自然月传 YYYY-MM，省略时按平台可用日期计算'),
};
const scopeOutput = {
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), scene: sceneKind, category: category.nullable(),
  period, latest_date: day, report_date: z.union([day, month]), request_date: day, date_source: z.enum(['platform', 'requested']),
  range: range.nullable(), comparison_range: range.nullable(),
};

function label(value: unknown): string | null {
  return typeof value === 'string' && readDmpReportValue(value) !== null ? value.trim() : null;
}

function shiftMonth(firstOfMonth: string, step: number) {
  const date = new Date(firstOfMonth);
  date.setUTCMonth(date.getUTCMonth() + step);
  const normalized = date.toISOString().slice(0, 10);
  if (!day.safeParse(normalized).success) throw new CdpPageError('REPORT_FILTER_INVALID');
  return normalized;
}

function shiftDay(value: string, step: number) {
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() + step);
  return date.toISOString().slice(0, 10);
}

type MarketScopeInput = z.infer<z.ZodObject<typeof scopeInput>>;
async function prepareMarketScope(scene: MarketScene, args: MarketScopeInput) {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const selectedPeriod = args.period ?? 'last_7_days';
  const requested = args.report_date;
  const monthly = selectedPeriod === 'calendar_month';
  if (requested && !(monthly ? month : day).safeParse(requested).success) throw new CdpPageError('REPORT_FILTER_INVALID');
  const latest = await getMarketLatestDay(scene);
  const firstOfLatestMonth = latest.slice(0, 7) + '-01';
  const reportDate = requested ?? (monthly ? shiftMonth(firstOfLatestMonth, -1).slice(0, 7) : latest);
  const requestDate = monthly ? shiftMonth(reportDate + '-01', 1) : reportDate;
  if (requestDate > latest || reportDate < (monthly ? earliestCalendarMonth : earliestRollingDay[scene])) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }

  const list = await getMarketCategories();
  const candidates = (list ?? []).flatMap(row => {
    const category_id = marketCategoryId(row.id);
    const parent_id = marketCategoryId(row.parent);
    return category_id && parent_id ? [{ wireId: row.id, entry: { category_id, parent_id, name: label(row.name) } }] : [];
  });
  const selected = args.category_id === undefined ? candidates[0]
    : candidates.find(row => row.entry.category_id === marketCategoryId(args.category_id));
  if (args.category_id !== undefined && !selected) throw new CdpPageError(list ? 'REPORT_FILTER_INVALID' : 'PAGE_READ_FAILED');

  const periodType = periodCodes[selectedPeriod];
  const ranges = await getMarketDateRange(periodType, requestDate);
  const current = ranges.range;
  if (current) {
    const expectedStart = monthly ? reportDate + '-01' : shiftDay(current.end_date, periodType === 1 ? -6 : -29);
    if (current.start_date !== expectedStart ||
        (monthly ? current.end_date !== shiftDay(requestDate, -1) : current.end_date !== requestDate)) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
  }
  const meta = { tab_id: tabId, account_id: accountId, store_id: storeId, scene, category: selected?.entry ?? null,
    period: selectedPeriod, latest_date: latest, report_date: reportDate, request_date: requestDate,
    date_source: requested ? 'requested' as const : 'platform' as const, ...ranges };
  const params = selected && current ? { cateId: selected.wireId, periodType, date: requestDate } : null;
  return { meta, params, categoryId: selected?.wireId ?? null, categories: candidates.map(row => row.entry),
    category_status: candidates.length ? 'results' as const : list?.length === 0 ? 'empty' as const : 'unavailable' as const };
}

const rankCode = z.string().regex(marketRankCode);
const rankMetric = z.enum(Object.keys(marketRankMetrics) as [MarketRankMetric, ...MarketRankMetric[]]);
const rankType = z.strictObject({
  rank_type: rankCode, name: z.string().nullable(), description: z.string().nullable(), display_metrics: z.array(rankMetric),
});

async function readRankTypes(subjectType: z.infer<typeof subject>) {
  const { data, permissionDenied } = await getMarketRankTypes(subjectCodes[subjectType]);
  const entries = (data ?? []).flatMap(row => {
    const code = marketRankWireCode(row?.code);
    if (!row || code === null) return [];
    const { name, description, metrics } = row;
    return [{ wire: code, entry: { rank_type: String(code), name: label(name),
      description: label(description), display_metrics: (metrics ?? []).filter(metric => rankMetric.safeParse(metric).success) } }];
  });
  const rank_type_status: z.infer<typeof status> = permissionDenied ? 'permission_denied'
    : entries.length ? 'results' : data?.length === 0 ? 'empty' : 'unavailable';
  return { entries, rank_type_status };
}

const facetValue = z.union([z.string().min(1).max(256).refine(value => value.trim() !== '' && !/[\u0000-\u001f\u007f]/u.test(value)),
  z.number().refine(value => !Number.isInteger(value) || Number.isSafeInteger(value))]);
const priceBandId = z.string().min(1).max(256);
const priceBand = z.strictObject({
  price_band_id: priceBandId, name: z.string().nullable(), min_price: facetValue.nullable(), max_price: facetValue.nullable(),
});
const option = z.strictObject({ value: facetValue, name: z.string().nullable() });
const property = z.strictObject({ property_id: facetValue, name: z.string().nullable(), values: z.array(option) });
const audienceTagId = facetValue;
const audienceTag = z.strictObject({ tag_id: audienceTagId, name: z.string().nullable(), options: z.array(option) });

function facetCatalog<Row extends z.ZodType>(row: Row) {
  return z.strictObject({ status, entries: z.array(row) });
}

const filterCatalog = z.strictObject({
  price_bands: facetCatalog(priceBand), properties: facetCatalog(property), audience_tags: facetCatalog(audienceTag),
});

function summarizeFacet<T>({ data, permissionDenied }: { data: Array<T | null> | null; permissionDenied: boolean }) {
  const entries = (data ?? []).filter(row => row !== null);
  const state: z.infer<typeof status> = permissionDenied ? 'permission_denied'
    : entries.length ? 'results' : data?.length === 0 ? 'empty' : 'unavailable';
  return { status: state, entries };
}

async function priceBands(categoryId: string | number) {
  const { status, entries } = summarizeFacet(await getMarketRankingPriceBands(categoryId));
  return { status, entries: entries.map(({ bounds, name }) => ({
    bounds, entry: { price_band_id: `${bounds.minPrice}_${bounds.maxPrice}`, name: label(name),
      min_price: bounds.minPrice ?? null, max_price: bounds.maxPrice ?? null },
  })) };
}

function optionName(name: unknown) {
  return typeof name === 'number' ? String(name) : label(name);
}

async function properties(categoryId: string | number) {
  const { status, entries } = summarizeFacet(await getMarketRankingProperties(categoryId));
  return { status, entries: entries.map(row => ({ property_id: row.id, name: label(row.name),
    values: row.options.map(option => ({ value: option.value, name: optionName(option.name) })) })) };
}

async function audienceTags() {
  const { status, entries } = summarizeFacet(await getMarketRankingAudienceTags());
  return { status, entries: entries.map(row => ({ wireId: row.wireId, entry: {
    tag_id: row.id, name: label(row.name),
    options: row.options.map(option => ({ value: option.value, name: optionName(option.name) })),
  } })) };
}

async function readFilterCatalog(categoryId: string | number | null) {
  const unavailable = { status: 'unavailable', entries: [] } as const;
  const [bands, attributes, tags] = await Promise.all([
    categoryId === null ? unavailable : priceBands(categoryId),
    categoryId === null ? unavailable : properties(categoryId),
    audienceTags(),
  ]);
  return { price_bands: { status: bands.status, entries: bands.entries.map(row => row.entry) },
    properties: { status: attributes.status, entries: [...attributes.entries] },
    audience_tags: { status: tags.status, entries: tags.entries.map(row => row.entry) } };
}

export const dmpMarketContextInput = { ...scopeInput, scene: sceneKind.optional().describe('市场机会概览或市场榜单，默认机会概览'),
  subject_type: subject.optional().describe('排行榜的店铺或商品，默认店铺'),
  include_filters: z.boolean().optional().describe('榜单场景下读取价格带、属性和人群筛选目录，默认关闭') };
export const dmpMarketContextOutput = z.strictObject({
  ...scopeOutput, categories: z.array(category), category_status: status,
  subject_type: subject.nullable(), rank_type_status: status.nullable(), rank_types: z.array(rankType), filter_catalog: filterCatalog.nullable(),
});

export async function dmpMarketContextTool(args: z.infer<z.ZodObject<typeof dmpMarketContextInput>>) {
  const scene = args.scene ?? 'opportunity';
  if (scene === 'opportunity' && (args.subject_type !== undefined || args.include_filters === true)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const prepared = await prepareMarketScope(scene, args);
  const subject_type = scene === 'ranking' ? args.subject_type ?? 'shop' : null;
  const rankings = subject_type ? await readRankTypes(subject_type) : null;
  const filter_catalog = scene === 'ranking' && args.include_filters ? await readFilterCatalog(prepared.categoryId) : null;
  return { ...prepared.meta, categories: prepared.categories, category_status: prepared.category_status,
    subject_type, rank_type_status: rankings?.rank_type_status ?? null,
    rank_types: rankings?.entries.map(row => row.entry) ?? [], filter_catalog };
}

const overviewMetric = z.enum(Object.keys(marketOverviewMetrics) as [keyof typeof marketOverviewMetrics, ...(keyof typeof marketOverviewMetrics)[]]);
const comparison = z.enum(['above', 'equal', 'below']);
const metricUnit = z.enum(['cny', 'count', 'times_per_buyer', 'rate', 'ratio']);
const overviewRow = z.strictObject({
  metric: overviewMetric, unit: metricUnit, market_growth: value, market_judgment: comparison.nullable(),
  shop_value: value, shop_growth: value, shop_judgment: comparison.nullable(),
});
const insight = z.strictObject({ title: z.string().nullable(), market_text: z.string().nullable(), shop_text: z.string().nullable() });
const overviewHeadline = z.strictObject({ first_level_paid_amount_growth: value, shop_rank: value, shop_rank_change: value });
export const dmpMarketOverviewInput = scopeInput;
export const dmpMarketOverviewOutput = z.strictObject({
  ...scopeOutput, status, headline: overviewHeadline.nullable(), metrics: z.array(overviewRow), insight: insight.nullable(),
});

function judge(value: unknown): z.infer<typeof comparison> | null {
  if (value === 1 || value === '1') return 'above';
  if (value === 0 || value === '0') return 'equal';
  return value === -1 || value === '-1' ? 'below' : null;
}

function plainInsight(value: unknown) {
  const text = label(value)?.replace(/<\/?[a-z][\w:-]*(?:\s+[^<>]*?)?\s*\/?>/gi, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
  return text || null;
}

export async function dmpMarketOverviewTool(args: MarketScopeInput) {
  const { meta, params } = await prepareMarketScope('opportunity', args);
  const report = params ? await getMarketOverview(params, meta.store_id) : null;
  const metrics = (report?.data?.metrics ?? []).flatMap(row => {
    if (!Object.hasOwn(marketOverviewMetrics, row.metric)) return [];
    const cell = { market_growth: readDmpReportValue(row.marketGrowth), market_judgment: judge(row.marketJudgment),
      shop_value: readDmpReportValue(row.shopValue), shop_growth: readDmpReportValue(row.shopGrowth), shop_judgment: judge(row.shopJudgment) };
    return Object.values(cell).some(value => value !== null)
      ? [{ metric: row.metric, unit: marketOverviewMetrics[row.metric][2], ...cell }] : [];
  });
  const notes = report?.data?.insight;
  const summary = notes && { title: label(notes.title), market_text: plainInsight(notes.marketOverview), shop_text: plainInsight(notes.shopChance) };
  const insight = summary && Object.values(summary).some(value => value !== null) ? summary : null;
  const top = report?.data?.headline;
  const values = { first_level_paid_amount_growth: readDmpReportValue(top?.firstLevelPaidAmountGrowth),
    shop_rank: readDmpReportValue(top?.shopRank), shop_rank_change: readDmpReportValue(top?.shopRankChange) };
  const headline = Object.values(values).some(value => value !== null) ? values : null;
  const status: z.infer<typeof dmpMarketOverviewOutput>['status'] = report?.permissionDenied ? 'permission_denied'
    : metrics.length || insight || headline ? 'results' : report?.data?.empty ? 'empty' : 'unavailable';
  return { ...meta, status, headline, metrics, insight };
}

const growthChoice = z.strictObject({ id: facetValue, name: z.string().nullable() });
const growthScope = {
  ...scopeOutput, status, reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
  insight: z.string().nullable(),
};
const growthScores = z.strictObject({
  search_potential: value, sales_potential: value, new_customer_potential: value, blue_ocean_index: value,
});
const growthCell = z.strictObject({ display_value: value, scores: growthScores });
const priceRangeValue = z.union([value, z.array(value)]);
const itemGrowthRow = z.strictObject({ price_range: priceRangeValue, cells: z.array(growthCell.nullable()) });
const crowdGrowthRow = z.strictObject({
  option_name: z.string(), paid_buyers: value, paid_buyers_growth: value, average_order_value: value,
});

export const dmpMarketItemGrowthInput = { ...scopeInput,
  property_id: facetValue.optional().describe('增长报表属性目录中的标识，省略时使用首项') };
export const dmpMarketItemGrowthOutput = z.strictObject({
  ...growthScope, property_status: status, properties: z.array(growthChoice), selected_property: growthChoice.nullable(),
  columns: z.array(z.string().nullable()), rows: z.array(itemGrowthRow),
});
export const dmpMarketCrowdGrowthInput = { ...scopeInput,
  tag_id: facetValue.optional().describe('市场人群增长标签目录中的标识，省略时使用首项') };
export const dmpMarketCrowdGrowthOutput = z.strictObject({
  ...growthScope, tag_status: status, tags: z.array(growthChoice), selected_tag: growthChoice.nullable(),
  rows: z.array(crowdGrowthRow),
});

type FacetId = z.infer<typeof facetValue>;
function resolveMarketChoice<Raw extends { id: FacetId }, Choice extends { id: FacetId }>(
  source: { data: Array<Raw | null> | null; permissionDenied: boolean } | null,
  requested: FacetId | undefined,
  toChoice: (row: Raw) => Choice,
) {
  const catalog = summarizeFacet(source ?? { data: null, permissionDenied: false });
  const choices = catalog.entries.map(toChoice);
  const output = { status: catalog.status, choices };
  if (requested !== undefined) {
    return { ...output, selected: pickFacet({ status: catalog.status, entries: choices }, row => row.id === requested) };
  }
  const firstId = source?.data?.[0]?.id;
  const matches = choices.filter(row => row.id === firstId);
  return { ...output, selected: matches.length === 1 ? matches[0] : null };
}

function growthChoiceLabel(row: { id: FacetId; name: unknown }) {
  return { id: row.id, name: label(row.name) };
}

function readMarketReportStatus(
  denied: boolean, rows: number, reportedRows: number | null, insight: string | null = null,
): z.infer<typeof status> {
  return denied ? 'permission_denied' : rows || insight ? 'results' : reportedRows === 0 ? 'empty' : 'unavailable';
}

function projectGrowthCell(cell: MarketItemGrowthCell | null | undefined) {
  const display_value = readDmpReportValue(cell?.displayValue);
  const raw = cell?.scores;
  const scores = {
    search_potential: readDmpReportValue(raw?.search_potential), sales_potential: readDmpReportValue(raw?.sales_potential),
    new_customer_potential: readDmpReportValue(raw?.new_customer_potential), blue_ocean_index: readDmpReportValue(raw?.blue_ocean_index),
  };
  return display_value !== null || Object.values(scores).some(score => score !== null) ? { display_value, scores } : null;
}

function readGrowthPriceRange(input: unknown) {
  if (!Array.isArray(input)) return readDmpReportValue(input);
  const parts = input.map(readDmpReportValue);
  return parts.some(part => part !== null) ? parts : null;
}

export async function dmpMarketItemGrowthTool(args: z.infer<z.ZodObject<typeof dmpMarketItemGrowthInput>>) {
  const { meta, params, categoryId } = await prepareMarketScope('opportunity', args);
  const source = categoryId === null ? null : await getMarketGrowthProperties(categoryId);
  const catalog = resolveMarketChoice(source, args.property_id, growthChoiceLabel);
  const body = params && (catalog.selected || catalog.status === 'empty') ? {
    ...params, ...(catalog.selected ? { propertyId: catalog.selected.id } : {}),
  } : null;
  const report = body ? await getMarketItemGrowth(body) : null;
  const columns = (report?.data?.columns ?? []).map(optionName);
  const rawRows = report?.data?.rows ?? null;
  const rows = (rawRows ?? []).flatMap(row => {
    if (!row || (row.cells?.length ?? 0) > columns.length) return [];
    const price_range = readGrowthPriceRange(row.priceRange);
    const cells = columns.map((_, index) => projectGrowthCell(row.cells?.[index]));
    return price_range !== null || cells.some(cell => cell !== null) ? [{ price_range, cells }] : [];
  });
  const insight = plainInsight(report?.data?.insight);
  const reported_rows = rawRows?.length ?? null;
  const status = readMarketReportStatus(catalog.status === 'permission_denied' || !!report?.permissionDenied, rows.length, reported_rows, insight);
  return { ...meta, status, property_status: catalog.status, properties: catalog.choices, selected_property: catalog.selected,
    columns, rows, reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, insight };
}

export async function dmpMarketCrowdGrowthTool(args: z.infer<z.ZodObject<typeof dmpMarketCrowdGrowthInput>>) {
  const { meta, params, categoryId } = await prepareMarketScope('opportunity', args);
  const source = categoryId === null ? null : await getMarketGrowthTags();
  const catalog = resolveMarketChoice(source, args.tag_id, growthChoiceLabel);
  const report = params && catalog.selected ? await getMarketCrowdGrowth({ ...params, tagId: catalog.selected.id }) : null;
  const rawRows = report?.data?.rows ?? null;
  const rows = (rawRows ?? []).flatMap(row => {
    const option_name = optionName(row?.name);
    return row && option_name !== null ? [{ option_name, paid_buyers: readDmpReportValue(row.paidBuyers),
      paid_buyers_growth: readDmpReportValue(row.paidBuyerGrowth), average_order_value: readDmpReportValue(row.avgOrderValue) }] : [];
  });
  const insight = plainInsight(report?.data?.insight);
  const reported_rows = rawRows?.length ?? null;
  const status = readMarketReportStatus(catalog.status === 'permission_denied' || !!report?.permissionDenied, rows.length, reported_rows, insight);
  return { ...meta, status, tag_status: catalog.status, tags: catalog.choices, selected_tag: catalog.selected,
    rows, reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, insight };
}

const opportunityDivision = z.strictObject({
  id: facetValue, title: z.string().nullable(), tag: z.string().nullable(), description: z.string().nullable(),
});
const opportunityListScope = {
  ...scopeOutput, status, chance_status: status, chance_divisions: z.array(opportunityDivision),
  selected_chance: opportunityDivision.nullable(), reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
};
const opportunityRow = { name: z.string().nullable(), collected: z.boolean().nullable() };

export const dmpMarketOpportunityListInput = { ...scopeInput,
  chance_code: facetValue.optional().describe('当前榜的机会分类标识，省略时使用平台目录首项') };
export const dmpMarketTrackOpportunityListOutput = z.strictObject({
  ...opportunityListScope, rows: z.array(z.strictObject({
    ...opportunityRow, track_id: facetValue, overall_potential: value, shop_paid_rank: value,
  })),
});
export const dmpMarketCrowdOpportunityListOutput = z.strictObject({
  ...opportunityListScope, rows: z.array(z.strictObject({
    ...opportunityRow, crowd_id: facetValue, tgi: value, click_cost: value,
  })),
});

type OpportunityListInput = z.infer<z.ZodObject<typeof dmpMarketOpportunityListInput>>;
async function prepareOpportunityList(kind: 'track' | 'crowd', args: OpportunityListInput) {
  const { meta, params } = await prepareMarketScope('opportunity', args);
  const source = params ? await getMarketOpportunityDivisions(kind, params) : null;
  const catalog = resolveMarketChoice(source, args.chance_code, row => ({
    id: row.id, title: label(row.title), tag: label(row.tag), description: plainInsight(row.description),
  }));
  const selected = source?.data?.find(row => row !== null && row.id === catalog.selected?.id);
  const chanceCode = args.chance_code === undefined ? catalog.selected?.id : selected?.explicitCode;
  if (args.chance_code !== undefined && chanceCode == null) throw new CdpPageError('REPORT_FILTER_INVALID');
  const body = params && chanceCode ? { ...params, chanceCode } : null;
  return { meta, catalog: body ? catalog : { ...catalog, selected: null }, body };
}

function readOpportunityCollected(value: unknown) {
  if (value === 1) return true;
  return value === 0 ? false : null;
}

type OpportunityListScope = Awaited<ReturnType<typeof prepareOpportunityList>>;
function projectOpportunityList<Row>(
  { meta, catalog }: OpportunityListScope,
  report: { data: Array<Row | null> | null; permissionDenied: boolean } | null,
) {
  const source = report?.data ?? null;
  const rows = (source ?? []).filter(row => row !== null);
  const reported_rows = source?.length ?? null;
  const status = readMarketReportStatus(catalog.status === 'permission_denied' || !!report?.permissionDenied, rows.length, reported_rows);
  return { output: { ...meta, status, chance_status: catalog.status, chance_divisions: catalog.choices,
    selected_chance: catalog.selected, reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length }, rows };
}

export async function prepareMarketOpportunitySubject(kind: 'track' | 'crowd', args: OpportunityListInput, subjectId: FacetId) {
  const scope = await prepareOpportunityList(kind, args);
  const context = { ...scope.meta, selected_chance: scope.catalog.selected };
  if (!scope.body) {
    return { context, unavailable: scope.catalog.status === 'permission_denied' ? 'permission_denied' as const : 'unavailable' as const,
      selected: null };
  }
  const report = kind === 'track' ? await getMarketTrackOpportunityList(scope.body) : await getMarketCrowdOpportunityList(scope.body);
  const choices = summarizeFacet<{ id: FacetId; name: unknown; explicitCode: string | null }>(report);
  const entry = pickFacet(choices, row => row.id === subjectId);
  if (!entry.explicitCode) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { cateId, periodType, date } = scope.body;
  return { context, unavailable: null, selected: { id: entry.id, name: label(entry.name), wireId: entry.explicitCode,
    params: { cateId, periodType, date } } };
}

export {
  facetValue as marketFacetSchema, label as marketReportLabel, opportunityDivision as marketOpportunityDivisionSchema,
  plainInsight as marketReportText, scopeOutput as marketScopeOutput, status as marketReportStatusSchema,
  value as marketReportValueSchema, readMarketReportStatus, judge as marketMetricJudgment,
};

export async function dmpMarketTrackOpportunityListTool(args: OpportunityListInput) {
  const scope = await prepareOpportunityList('track', args);
  const report = scope.body ? await getMarketTrackOpportunityList(scope.body) : null;
  const { output, rows } = projectOpportunityList(scope, report);
  return { ...output, rows: rows.map(row => ({
    track_id: row.id, name: label(row.name), overall_potential: readDmpReportValue(row.potential),
    shop_paid_rank: readDmpReportValue(row.shopRank), collected: readOpportunityCollected(row.collected),
  })) };
}

export async function dmpMarketCrowdOpportunityListTool(args: OpportunityListInput) {
  const scope = await prepareOpportunityList('crowd', args);
  const report = scope.body ? await getMarketCrowdOpportunityList(scope.body) : null;
  const { output, rows } = projectOpportunityList(scope, report);
  return { ...output, rows: rows.map(row => ({
    crowd_id: row.id, name: label(row.name), tgi: readDmpReportValue(row.tgi),
    click_cost: readDmpReportValue(row.clickCost), collected: readOpportunityCollected(row.collected),
  })) };
}

const rankingMetricRow = z.strictObject({
  metric: rankMetric, name: z.string(), unit: z.enum(['count', 'rate', 'ratio', 'position', 'positions']), value,
});
const rankingRow = z.strictObject({
  id: id.nullable(), name: z.string().nullable(), shop_id: id.nullable(), shop_name: z.string().nullable(),
  rank: value, rank_change: value, list_price: value, listing_days: value, metrics: z.array(rankingMetricRow),
});
const propertyFilter = z.strictObject({ property_id: facetValue,
  value_ids: z.array(facetValue).min(1).refine(values => new Set(values).size === values.length, '属性值不能重复') });
const audienceFilter = z.strictObject({ tag_id: audienceTagId, option_value: facetValue.optional() });
const rankingFilterInput = {
  price_band_id: priceBandId.optional().describe('类目目录中平台定义的价格带 ID'),
  property: propertyFilter.optional().describe('选择一个商品属性及一个或多个目录内的值'),
  audience: audienceFilter.optional().describe('选择一个人群标签及一个目录选项，省略选项时使用首个可核对选项'),
};
const appliedFilters = z.strictObject({
  price_band: priceBand.nullable(), property: property.nullable(),
  audience: z.strictObject({ tag_id: audienceTagId, name: z.string().nullable(), option }).nullable(),
});
export const dmpMarketRankingsInput = {
  ...scopeInput, ...rankingFilterInput, subject_type: subject.optional().describe('店铺榜或商品榜，默认店铺'),
  rank_type: rankCode.optional().describe('榜型目录中的编号，省略时使用首项'),
  keyword: z.string().trim().min(1).max(256).optional().describe('对已返回榜单按名称筛选，商品榜也匹配商品 ID'),
};
export const dmpMarketRankingsOutput = z.strictObject({
  ...scopeOutput, subject_type: subject, rank_type_status: status, selected_rank: rankType.nullable(), status,
  applied_filters: appliedFilters.nullable(),
  reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(), keyword: z.string().nullable(),
  rows: z.array(rankingRow), shop_summary: rankingRow.nullable(),
});

function oneOption<T>(entries: readonly T[], matches: (entry: T) => boolean) {
  const found = entries.filter(matches);
  if (found.length !== 1) throw new CdpPageError('REPORT_FILTER_INVALID');
  return found[0];
}

function pickFacet<T>(catalog: { status: z.infer<typeof status>; entries: T[] }, matches: (entry: T) => boolean) {
  if (catalog.status === 'permission_denied') throw new CdpPageError('PERMISSION_DENIED');
  if (catalog.status === 'unavailable') throw new CdpPageError('PAGE_READ_FAILED');
  return oneOption(catalog.entries, matches);
}

async function pickRankingAudience(input: z.infer<typeof audienceFilter>) {
  const catalog = await audienceTags();
  const { wireId, entry: tag } = pickFacet(catalog, row => String(row.entry.tag_id) === String(input.tag_id));
  if (wireId === null) throw new CdpPageError('REPORT_FILTER_INVALID');
  const option = oneOption(tag.options, entry => entry.value === (input.option_value ?? tag.options[0]?.value));
  return { wireId, entry: { tag_id: tag.tag_id, name: tag.name, option } };
}

type RankingFilterInput = z.infer<z.ZodObject<typeof rankingFilterInput>>;
async function resolveRankingFilters(categoryId: string | number, args: RankingFilterInput) {
  const { price_band_id, property: propertyFilter, audience: audienceFilter } = args;
  const [band, attribute, tag] = await Promise.all([
    price_band_id === undefined ? null : priceBands(categoryId).then(catalog =>
      pickFacet(catalog, row => row.entry.price_band_id === price_band_id)),
    propertyFilter === undefined ? null : properties(categoryId).then(catalog =>
      pickFacet(catalog, row => row.property_id === propertyFilter.property_id)),
    audienceFilter === undefined ? null : pickRankingAudience(audienceFilter),
  ]);

  const selectedProperty = attribute && propertyFilter ? { ...attribute,
    values: propertyFilter.value_ids.map(value => oneOption(attribute.values, entry => entry.value === value)) } : null;
  const filters: MarketRankingFilters = {
    ...band?.bounds,
    properties: selectedProperty ? [{ propertyId: selectedProperty.property_id, propertyValueIds: selectedProperty.values.map(row => row.value) }] : [],
    options: tag ? [{ tagId: tag.wireId, optionValues: [tag.entry.option.value] }] : [],
  };
  const applied = band || selectedProperty || tag
    ? { price_band: band?.entry ?? null, property: selectedProperty, audience: tag?.entry ?? null } : null;
  return { filters, applied };
}

type RawRankingRow = NonNullable<Awaited<ReturnType<typeof getMarketRanking>>['data']>['shop'];

function projectRank(row: RawRankingRow, metrics: MarketRankMetric[]) {
  if (!row) return null;
  const rank = readDmpReportValue(row.rank);
  const id = marketCategoryId(row.id);
  const name = label(row.name);
  if (!id && !name && rank === null && !metrics.some(metric => readDmpReportValue(row.metrics?.[metric]) !== null)) return null;
  return { id, name, shop_id: marketCategoryId(row.shopId), shop_name: label(row.shopName), rank,
    rank_change: readDmpReportValue(row.rankPop), list_price: readDmpReportValue(row.reservePrice),
    listing_days: readDmpReportValue(row.startsDays),
    metrics: metrics.map(metric => ({ metric, name: marketRankMetrics[metric][0], unit: marketRankMetrics[metric][1],
      value: readDmpReportValue(row.metrics?.[metric]) })) };
}

const rankingPlaceholder = /^(?:[-–—]+|暂无(?:数据)?|无数据|没有数据|N\/A)$/i;
function hasRankingEvidence(row: z.infer<typeof rankingRow>) {
  if (row.id !== null || (row.name !== null && !rankingPlaceholder.test(row.name))) return true;
  return [row.rank, ...row.metrics.map(metric => metric.value)]
    .some(value => typeof value === 'number' || (typeof value === 'string' && /\d/.test(value)));
}

export async function dmpMarketRankingsTool(args: z.infer<z.ZodObject<typeof dmpMarketRankingsInput>>) {
  const { meta, params } = await prepareMarketScope('ranking', args);
  const subject_type = args.subject_type ?? 'shop';
  const { entries, rank_type_status } = await readRankTypes(subject_type);
  const rankCode = args.rank_type ?? entries[0]?.entry.rank_type;
  const matches = entries.filter(row => row.entry.rank_type === rankCode);
  const selected = matches[0];
  if (rankCode !== undefined && (matches.length !== 1 || !selected)) {
    throw new CdpPageError(rank_type_status === 'permission_denied' ? 'PERMISSION_DENIED'
      : rank_type_status === 'unavailable' ? 'PAGE_READ_FAILED' : 'REPORT_FILTER_INVALID');
  }
  const metrics = selected?.entry.display_metrics ?? [];
  const facets = params && selected ? await resolveRankingFilters(params.cateId, args) : null;
  const report = params && selected ? await getMarketRanking(
    { ...params, subjectType: subjectCodes[subject_type], rankType: selected.wire }, metrics, meta.store_id, facets?.filters,
  ) : null;
  const source = report?.data?.rows ?? null;
  const available = (source ?? []).map(row => projectRank(row, metrics)).filter(row => row !== null);
  const keyword = args.keyword ?? null;
  const query = keyword?.toLowerCase();
  const rows = query ? available.filter(row => row.name?.toLowerCase().includes(query) ||
    (subject_type === 'item' && row.id?.includes(query))) : available;
  const shop_summary = projectRank(report?.data?.shop ?? null, metrics);
  const status: z.infer<typeof dmpMarketRankingsOutput>['status'] = rank_type_status === 'permission_denied' || report?.permissionDenied
    ? 'permission_denied' : rows.length || shop_summary ? 'results'
      : source?.length === 0 || (available.length > 0 && query) ? 'empty' : 'unavailable';
  const hasRanking = source?.length === 0 || available.some(hasRankingEvidence);
  return { ...meta, subject_type, rank_type_status, selected_rank: selected?.entry ?? null, status,
    applied_filters: hasRanking ? facets?.applied ?? null : null,
    reported_rows: source?.length ?? null, skipped_rows: (source?.length ?? 0) - available.length, keyword, rows, shop_summary };
}

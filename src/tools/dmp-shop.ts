import { z } from 'zod';
import {
  getDmpReportCalendarDay, getDmpReportIdentity, getLeafCategoryChannelAnalysis, getLeafCategoryGrowthStages,
  findLeafAudienceCategories, findLeafAudienceItem, getLeafAudienceChannels, getLeafAudienceSelection, getLeafAudienceCoverage,
  getLeafAudienceTagCharts,
  type AudienceBehavior, type AudienceSubject, type AudienceSubjectKind,
  getLeafCategoryOverview, getLeafCategoryPriceBands, getLeafCategoryPriceTrend,
  getShopLeafCategoryLatestDate, getShopLeafCategoryPage, getShopOverview, getShopOverviewLatestDate,
  listShopCategories, listShopItems, readDmpReportValue,
} from '../dmp/index.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { reportDayLabel } from '../cdp/report-period.js';
import { isReportCredentialField } from '../cdp/report-sanitizer.js';
import { trimOptionalString } from './params.js';
import {
  audienceBucket, audienceTag, tagChartStatus, matchAudienceRows, readAudienceChart, readAudienceReport, readAudienceTags,
  type AudienceChart,
} from './dmp-audience-report.js';

// ─── dmp_boom_list_shop_categories ───

export const dmpListShopCategoriesSchema = {};

export async function dmpListShopCategoriesTool() {
  return await listShopCategories();
}

// ─── dmp_boom_list_shop_items ───

export const dmpListShopItemsSchema = {
  cate1_id: z.number().optional().describe('一级类目ID'),
  cate2_id: z.number().optional().describe('二级类目ID'),
  leaf_cate_id: z.number().optional().describe('叶子类目ID（最精确）'),
  keyword: z.string().trim().optional().describe('按商品标题或ID搜索'),
  life_stage_codes: z
    .string()
    .trim()
    .optional()
    .describe('生命周期阶段代码，逗号分隔（2=新品,4=成熟,5=稳定）'),
  page: z.number().optional().describe('页码，默认 1'),
  page_size: z.number().optional().describe('每页数量，默认 20'),
  sort: z.string().trim().optional().describe('排序字段，如 gmv30d, onlineDays'),
  order: z.enum(['asc', 'desc']).optional().describe('排序方向，默认 desc'),
  begin_date: z
    .string()
    .trim()
    .optional()
    .describe('开始日期 YYYY-MM-DD，不传则自动计算（endDate - 180天）'),
  end_date: z
    .string()
    .trim()
    .optional()
    .describe('结束日期 YYYY-MM-DD，不传则自动获取最新可用日期（T+1）'),
};

export async function dmpListShopItemsTool(params: {
  cate1_id?: number;
  cate2_id?: number;
  leaf_cate_id?: number;
  keyword?: string;
  life_stage_codes?: string;
  page?: number;
  page_size?: number;
  sort?: string;
  order?: 'asc' | 'desc';
  begin_date?: string;
  end_date?: string;
}) {
  return await listShopItems({
    cate1Id: params.cate1_id,
    cate2Id: params.cate2_id,
    leafCateId: params.leaf_cate_id,
    keyword: trimOptionalString(params.keyword),
    lifeStageCodes: trimOptionalString(params.life_stage_codes),
    page: params.page,
    pageSize: params.page_size,
    sort: trimOptionalString(params.sort),
    order: params.order,
    beginDate: trimOptionalString(params.begin_date),
    endDate: trimOptionalString(params.end_date),
  });
}

const shopDate = z.iso.date().refine(value => !value.startsWith('0000-'), '公历年份必须大于 0');
const shopPeriod = z.union([z.literal(1), z.literal(7), z.literal(30)]);
const dateWindow = z.strictObject({ start_date: shopDate, end_date: shopDate });
const value = z.union([z.number(), z.string()]).nullable();
const overviewStatus = z.enum(['results', 'empty', 'unavailable']);
const peerMetrics = z.strictObject({ item_count: value, detail_page_views: value, paid_conversion_rate: value });
const shopMetrics = peerMetrics.extend({ paid_amount: value });
const productStage = z.strictObject({ count: value, gmv_share: value });

const shopReportInput = {
  end_date: shopDate.optional().describe('结束日期 YYYY-MM-DD，默认使用所选报表的最新日期'),
  period: shopPeriod.optional().describe('含结束日在内的天数，默认 30'),
};

export const dmpShopOverviewInput = {
  ...shopReportInput,
  include_peer_benchmark: z.boolean().optional().describe('是否同时读取同行同层对照，默认 false'),
};

const shopReportOutput = {
  tab_id: z.string(), account_id: z.string(), store_id: z.string(),
  period: shopPeriod, window: dateWindow, previous_window: dateWindow,
  end_date_source: z.enum(['requested', 'platform']),
};

export const dmpShopOverviewOutput = z.strictObject({
  ...shopReportOutput,
  shop: z.strictObject({
    status: overviewStatus, metrics: shopMetrics, growth_rates: shopMetrics,
    product_structure: z.strictObject({ new: productStage, growing: productStage, hot: productStage, steady: productStage }),
  }),
  peer_benchmark: z.strictObject({ status: overviewStatus, metrics: peerMetrics }).nullable(),
});

function calendarDayOffset(date: string, offset: number): string {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + offset);
  if (shifted.getUTCFullYear() < 1) throw new CdpPageError('PAGE_READ_FAILED');
  return shifted.toISOString().slice(0, 10);
}

async function shopReportEndDate(requested: string | undefined, getLatestDate: typeof getShopOverviewLatestDate) {
  if (requested !== undefined) return { endDate: requested, requestDate: requested, endDateSource: 'requested' as const };
  const [reported, iso] = await getLatestDate();
  const parsed = shopDate.safeParse(iso);
  if (typeof reported !== 'string' || !/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(reported) || !parsed.success) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return { endDate: parsed.data, requestDate: reported, endDateSource: 'platform' as const };
}

type ShopOverviewData = Awaited<ReturnType<typeof getShopOverview>>;

function statusFor(data: ShopOverviewData, values: Array<number | string | null>): z.infer<typeof overviewStatus> {
  if (data?.[0]) return 'empty';
  return values.some(value => value !== null) ? 'results' : 'unavailable';
}

function ownShopOverview(data: ShopOverviewData) {
  const raw = data?.[1] ?? {};
  const measure = (key: string) => readDmpReportValue(raw[key]);
  const metrics = { item_count: measure('itemCount'), paid_amount: measure('gmv'), detail_page_views: measure('ipv'),
    paid_conversion_rate: measure('paidCvr') };
  const growth_rates = { item_count: measure('itemCountGrowthRate'), paid_amount: measure('gmvGrowthRate'),
    detail_page_views: measure('ipvGrowthRate'), paid_conversion_rate: measure('paidCvrGrowthRate') };
  const product_structure = {
    new: { count: measure('newCount'), gmv_share: measure('newGmvContriRate') },
    growing: { count: measure('potentialCount'), gmv_share: measure('potentialGmvContriRate') },
    hot: { count: measure('hotCount'), gmv_share: measure('hotGmvContriRate') },
    steady: { count: measure('tailCount'), gmv_share: measure('tailGmvContriRate') },
  };
  const values = [...Object.values(metrics), ...Object.values(growth_rates), ...Object.values(product_structure).flatMap(Object.values)];
  return { status: statusFor(data, values), metrics, growth_rates, product_structure };
}

function peerShopOverview(data: ShopOverviewData) {
  const raw = data?.[1] ?? {};
  const metrics = { item_count: readDmpReportValue(raw.itemCount), detail_page_views: readDmpReportValue(raw.ipv),
    paid_conversion_rate: readDmpReportValue(raw.paidCvr) };
  return { status: statusFor(data, Object.values(metrics)), metrics };
}

async function shopReportContext(args: z.infer<z.ZodObject<typeof shopReportInput>>, getLatestDate: typeof getShopOverviewLatestDate) {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const period = args.period ?? 30;
  const { endDate, requestDate, endDateSource } = await shopReportEndDate(args.end_date, getLatestDate);
  const window = { start_date: calendarDayOffset(endDate, 1 - period), end_date: endDate };
  const previous_window = { start_date: calendarDayOffset(endDate, 1 - 2 * period), end_date: calendarDayOffset(endDate, -period) };
  return { requestDate, tab_id: tabId, account_id: accountId, store_id: storeId, period, window, previous_window,
    end_date_source: endDateSource };
}

export async function dmpShopOverviewTool(args: z.infer<z.ZodObject<typeof dmpShopOverviewInput>>) {
  const { requestDate, ...scope } = await shopReportContext(args, getShopOverviewLatestDate);
  const period = scope.period;
  const shop = ownShopOverview(await getShopOverview(requestDate, period, scope.store_id));
  const peer_benchmark = args.include_peer_benchmark ? peerShopOverview(await getShopOverview(requestDate, period, scope.store_id, true)) : null;
  return { ...scope, shop, peer_benchmark };
}

const leafSortFields = {
  paid_amount: 'shopCateGmv', paid_amount_share: 'shopCatePortion', item_count: 'itemCount',
  ad_spend: 'charge', ad_spend_share: 'chargePortion',
} as const;
const leafSortField = z.enum(Object.keys(leafSortFields) as Array<keyof typeof leafSortFields>);
const sortOrder = z.enum(['asc', 'desc']);
const categoryId = z.string().regex(/^(?!0+$)\d{1,32}$/);
const pageNumber = z.int().positive();
const pageSize = pageNumber.max(100);

export const dmpShopLeafCategoryInput = {
  ...shopReportInput,
  page: pageNumber.optional().describe('页码从 1 开始，默认 1'),
  page_size: pageSize.optional().describe('每页 1 至 100 条，默认 10'),
  sort_by: leafSortField.optional().describe('使用页面支持的经营指标排序，省略时按平台默认顺序'),
  sort_order: sortOrder.optional().describe('指定 sort_by 时可选 asc 或 desc，默认 desc'),
};

const leafCategory = z.strictObject({
  category_id: categoryId, category_name: z.string().min(1),
  shop: z.strictObject({
    paid_amount: value, paid_amount_share: value, item_count: value, ad_spend: value, ad_spend_share: value,
    paid_amount_growth_rate: value, item_count_growth_rate: value, ad_spend_growth_rate: value,
  }),
  market: z.strictObject({ relative_growth: value, top_shop_concentration: value, shop_market_share_rank: value, opportunity_score: value }),
});

export const dmpShopLeafCategoryOutput = z.strictObject({
  ...shopReportOutput, market_period_days: z.literal(30),
  sort: z.strictObject({ by: leafSortField, order: sortOrder }).nullable(),
  page: pageNumber, page_size: pageSize, total_count: z.int().nonnegative().nullable(), next_page: pageNumber.nullable(),
  status: overviewStatus, skipped_rows: z.int().nonnegative(), rows: z.array(leafCategory).max(100),
});

function readLeafCategory(entry: unknown): z.infer<typeof leafCategory> | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const raw = entry as Record<string, unknown>;
  const id = typeof raw.cateId === 'number' && Number.isSafeInteger(raw.cateId) ? String(raw.cateId)
    : typeof raw.cateId === 'string' ? raw.cateId.trim() : '';
  const parsed = categoryId.safeParse(id);
  const name = typeof raw.cateName === 'string' && readDmpReportValue(raw.cateName) !== null ? raw.cateName.trim() : '';
  if (!parsed.success || !name) return null;
  const measure = (key: string) => readDmpReportValue(raw[key]);
  return { category_id: parsed.data, category_name: name,
    shop: { paid_amount: measure('shopCateGmv'), paid_amount_share: measure('shopCatePortion'), item_count: measure('itemCount'),
      ad_spend: measure('charge'), ad_spend_share: measure('chargePortion'), paid_amount_growth_rate: measure('shopCateGmvGrowthRate'),
      item_count_growth_rate: measure('itemCountGrowthRate'), ad_spend_growth_rate: measure('chargeGrowthRate') },
    market: { relative_growth: measure('cateVsIndustry'), top_shop_concentration: measure('marketPctRank'),
      shop_market_share_rank: measure('shopPctRank'), opportunity_score: measure('score') },
  };
}

export async function dmpShopLeafCategoryTool(args: z.infer<z.ZodObject<typeof dmpShopLeafCategoryInput>>) {
  const { requestDate, ...scope } = await shopReportContext(args, getShopLeafCategoryLatestDate);
  const page = args.page ?? 1;
  const page_size = args.page_size ?? 10;
  const sort = args.sort_by === undefined ? null : { by: args.sort_by, order: args.sort_order ?? 'desc' };
  const [list, total_count] = await getShopLeafCategoryPage({ endDate: requestDate, period: scope.period, page, pageSize: page_size,
    orderIndicator: sort ? leafSortFields[sort.by] : undefined, orderType: sort?.order }, scope.store_id);
  const rawCount = list?.length ?? 0;
  const remaining = total_count === null ? null : Math.max(total_count - (page - 1) * page_size, 0);
  if (rawCount > page_size || (list !== null && remaining !== null && (rawCount > remaining || (rawCount === 0 && remaining > 0)))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const rows = (list ?? []).map(readLeafCategory).filter(row => row !== null);
  const status = rows.length > 0 ? 'results' : list?.length === 0 ? 'empty' : 'unavailable';
  const next_page = rawCount > 0 && remaining !== null && remaining > page_size ? page + 1 : null;
  return { ...scope, market_period_days: 30 as const, sort, page, page_size, total_count, next_page, status,
    skipped_rows: rawCount - rows.length, rows };
}

export const dmpLeafCategoryDetailInput = { ...shopReportInput, category_id: categoryId.describe('从叶子类目列表取得的类目 ID') };
const leafDetailOutput = { ...shopReportOutput, category_id: categoryId };
const leafOverviewMeasures = z.strictObject({
  item_count: value, paid_amount: value, paid_amount_share: value, ad_spend: value, ad_spend_share: value, ad_roi: value,
});
const overviewMeasureKeys = {
  item_count: 'itemCnt', paid_amount: 'gmv', paid_amount_share: 'gmvProportion',
  ad_spend: 'charge', ad_spend_share: 'chargeProportion', ad_roi: 'roi',
} as const;

export const dmpLeafCategoryOverviewOutput = z.strictObject({
  ...leafDetailOutput, category_name: z.string().nullable(), roi_attribution_days: z.literal(15), status: overviewStatus,
  metrics: leafOverviewMeasures, growth_rates: leafOverviewMeasures,
});

async function leafDetailContext(args: z.infer<z.ZodObject<typeof dmpLeafCategoryDetailInput>>) {
  const { requestDate, ...context } = await shopReportContext(args, getShopLeafCategoryLatestDate);
  return { context: { ...context, category_id: args.category_id },
    scope: { endDate: requestDate, period: context.period, cateId: args.category_id } };
}

export async function dmpLeafCategoryOverviewTool(args: z.infer<z.ZodObject<typeof dmpLeafCategoryDetailInput>>) {
  const { context, scope } = await leafDetailContext(args);
  const data = await getLeafCategoryOverview(scope, context.store_id);
  const raw = data?.[1] ?? {};
  const measures = (suffix: '' | 'GrowthRate') => Object.fromEntries(Object.entries(overviewMeasureKeys)
    .map(([name, key]) => [name, readDmpReportValue(raw[key + suffix])]));
  const metrics = measures('');
  const growth_rates = measures('GrowthRate');
  return { ...context, category_name: reportLabel(raw.name), roi_attribution_days: 15 as const,
    status: statusFor(data, [...Object.values(metrics), ...Object.values(growth_rates)]), metrics, growth_rates };
}

function detailReportObject(data: unknown): Record<string, unknown> | null {
  if (data === null) return null;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
  return data as Record<string, unknown>;
}

function detailReportList(data: Record<string, unknown> | null, key: 'list' | 'keyList' = 'list'): unknown[] | null {
  const list = data?.[key] ?? null;
  if (list !== null && !Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
  return list;
}

function reportLabel(value: unknown): string | null {
  return typeof value === 'string' && readDmpReportValue(value) !== null ? value.trim() : null;
}

function listStatus(list: unknown[] | null, hasResults: boolean): z.infer<typeof overviewStatus> {
  if (hasResults) return 'results';
  return list?.length === 0 ? 'empty' : 'unavailable';
}

const priceBandId = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const growthStage = z.strictObject({
  stage_name: z.string().min(1), item_count: value, selling_item_count: value, paid_amount: value,
  paid_amount_share: value, performance_ad_spend: value, performance_ad_spend_share: value,
});

export const dmpLeafCategoryGrowthInput = {
  ...dmpLeafCategoryDetailInput,
  price_band_ids: z.array(priceBandId).min(1).max(30).optional().describe('价格带 ID 列表，省略时使用平台提供的全部价格带'),
};
export const dmpLeafCategoryGrowthOutput = z.strictObject({
  ...leafDetailOutput, financial_metrics_period_days: z.literal(30),
  price_bands_status: overviewStatus, price_bands: z.array(z.strictObject({ id: priceBandId, label: z.string().nullable() })),
  skipped_price_bands: z.int().nonnegative(),
  selected_price_band_ids: z.array(priceBandId), status: overviewStatus, skipped_rows: z.int().nonnegative(), rows: z.array(growthStage),
});

function readPriceBands(list: unknown[] | null) {
  const bands = new Map<string, { id: string; label: string | null }>();
  for (const entry of list ?? []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    const parsed = priceBandId.safeParse(Number.isSafeInteger(raw.priceLevel) ? String(raw.priceLevel) : raw.priceLevel);
    if (parsed.success && !bands.has(parsed.data)) bands.set(parsed.data, { id: parsed.data, label: reportLabel(raw.priceRange) });
  }
  return bands;
}

function readGrowthStage(entry: unknown): z.infer<typeof growthStage> | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const raw = entry as Record<string, unknown>;
  const stage_name = reportLabel(raw.growStageName);
  if (!stage_name) return null;
  return { stage_name, item_count: readDmpReportValue(raw.itemCount), selling_item_count: readDmpReportValue(raw.onSaleitemCount),
    paid_amount: readDmpReportValue(raw.alipayAmt), paid_amount_share: readDmpReportValue(raw.alipayAmtPortion),
    performance_ad_spend: readDmpReportValue(raw.charge), performance_ad_spend_share: readDmpReportValue(raw.chargePortion) };
}

export async function dmpLeafCategoryGrowthTool(args: z.infer<z.ZodObject<typeof dmpLeafCategoryGrowthInput>>) {
  const { context, scope } = await leafDetailContext(args);
  const bandList = detailReportList(detailReportObject(await getLeafCategoryPriceBands(scope.cateId)));
  const bands = readPriceBands(bandList);
  const knownIds = [...bands.keys()];
  const selected_price_band_ids = args.price_band_ids ? [...new Set(args.price_band_ids)] : knownIds;
  if (selected_price_band_ids.some(id => !bands.has(id))) throw new CdpPageError('PAGE_READ_FAILED');
  const price_bands_status = listStatus(bandList, bands.size > 0);
  const list = price_bands_status === 'unavailable' ? null : detailReportList(
    detailReportObject(await getLeafCategoryGrowthStages(scope, selected_price_band_ids, context.store_id)),
  );
  const rows = (list ?? []).map(readGrowthStage).filter(row => row !== null);
  return { ...context, financial_metrics_period_days: 30 as const, price_bands_status,
    price_bands: [...bands.values()], skipped_price_bands: (bandList?.length ?? 0) - bands.size,
    selected_price_band_ids, status: listStatus(list, rows.length > 0),
    skipped_rows: (list?.length ?? 0) - rows.length, rows };
}

const priceIndicator = z.enum(['sales_share', 'search_ipv_share']);

export const dmpLeafCategoryPriceTrendInput = {
  ...dmpLeafCategoryDetailInput,
  indicator: priceIndicator.optional().describe('价格带销量占比或搜索 IPV 占比，默认 sales_share'),
};
export const dmpLeafCategoryPriceTrendOutput = z.strictObject({
  ...leafDetailOutput, indicator: priceIndicator, status: overviewStatus, diagnosis: z.string().nullable(),
  price_band_keys: z.array(z.string().min(1)),
  points: z.array(z.strictObject({ date: reportDayLabel, values: z.record(z.string(), value) })),
  skipped_points: z.int().nonnegative(),
});

export async function dmpLeafCategoryPriceTrendTool(args: z.infer<z.ZodObject<typeof dmpLeafCategoryPriceTrendInput>>) {
  const { context, scope } = await leafDetailContext(args);
  const indicator = args.indicator ?? 'sales_share';
  const report = detailReportObject(await getLeafCategoryPriceTrend(scope, indicator === 'sales_share' ? 1 : 2, context.store_id));
  const list = detailReportList(report);
  const keys = new Set((detailReportList(report, 'keyList') ?? []).filter((key): key is string =>
    typeof key === 'string' && Boolean(key.trim()) && !key.includes('[redacted]') &&
    key !== 'date' && key !== '__proto__' && !isReportCredentialField(key.trim())));
  const points = (list ?? []).flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const row = entry as Record<string, unknown>;
    const date = reportDayLabel.safeParse(Number.isSafeInteger(row.date) ? String(row.date) : row.date);
    if (!date.success) return [];
    const values = Object.fromEntries(Object.entries(row).filter(([key]) => keys.has(key))
      .map(([key, value]) => [key, readDmpReportValue(value)]));
    return [{ date: date.data, values }];
  });
  const hasResults = points.some(point => Object.values(point.values).some(value => value !== null));
  return { ...context, indicator, status: listStatus(list, hasResults), diagnosis: reportLabel(report?.diagnose),
    price_band_keys: [...keys], points,
    skipped_points: (list?.length ?? 0) - points.length };
}

const attributionModel = z.enum(['mta', 'last_click']);
const attributionDays = z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(15), z.literal(30)]);

export const dmpLeafCategoryChannelInput = {
  category_id: dmpLeafCategoryDetailInput.category_id,
  start_date: shopDate.optional().describe('汇总开始日期，与 end_date 一同提供，连续最多 30 天'),
  end_date: shopDate.optional().describe('汇总结束日期，与 start_date 一同提供，最晚为浏览器当天'),
  attribution_model: attributionModel.optional().describe('MTA 或末次点击归因，默认 mta'),
  attribution_days: attributionDays.optional().describe('累计归因天数，默认 1，与汇总日期独立'),
};

export function isLeafChannelWindow({ start_date, end_date }: { start_date?: string; end_date?: string }): boolean {
  if (start_date === undefined || end_date === undefined) return start_date === end_date;
  return start_date <= end_date && Date.parse(end_date) - Date.parse(start_date) < 30 * 86_400_000;
}

const channelMetrics = z.strictObject({
  ad_spend: value, impressions: value, clicks: value, favorite_cart_rate: value, paid_conversion_rate: value,
  roi: value, cost_per_favorite_cart: value, cost_per_click: value,
});
const categoryChannelRow = z.strictObject({ channel_name: z.string().min(1), metrics: channelMetrics });

export const dmpLeafCategoryChannelOutput = z.strictObject({
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), category_id: categoryId,
  window: dateWindow, date_source: z.enum(['requested', 'browser_default']),
  attribution_model: attributionModel, attribution_days: attributionDays,
  status: overviewStatus, skipped_rows: z.int().nonnegative(), rows: z.array(categoryChannelRow),
});

function readCategoryChannel(row: Record<string, unknown> | null): z.infer<typeof categoryChannelRow> | null {
  if (!row) return null;
  const channel_name = reportLabel(row.product);
  if (!channel_name) return null;
  const measure = (key: string) => readDmpReportValue(row[key]);
  return { channel_name, metrics: {
    ad_spend: measure('cost'), impressions: measure('impression'), clicks: measure('click'), favorite_cart_rate: measure('cart_rate'),
    paid_conversion_rate: measure('dl_rate'), roi: measure('roi'), cost_per_favorite_cart: measure('cart_cost'),
    cost_per_click: measure('click_cost'),
  } };
}

export async function dmpLeafCategoryChannelTool(args: z.infer<z.ZodObject<typeof dmpLeafCategoryChannelInput>>) {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const browserDay = shopDate.safeParse(await getDmpReportCalendarDay());
  if (!browserDay.success) throw new CdpPageError('PAGE_READ_FAILED');
  const start_date = args.start_date ?? calendarDayOffset(browserDay.data, -30);
  const end_date = args.end_date ?? calendarDayOffset(browserDay.data, -1);
  if (end_date > browserDay.data) throw new CdpPageError('DATE_IN_FUTURE');
  const attribution_model = args.attribution_model ?? 'mta';
  const attribution_days = args.attribution_days ?? 1;
  const list = await getLeafCategoryChannelAnalysis({ categoryId: args.category_id, startDate: start_date, endDate: end_date,
    attributionModel: attribution_model === 'mta' ? 1 : 2, attributionDays: attribution_days });
  const rows = (list ?? []).map(readCategoryChannel).filter(row => row !== null);
  const hasResults = rows.some(row => Object.values(row.metrics).some(metric => metric !== null));
  return { tab_id: tabId, account_id: accountId, store_id: storeId, category_id: args.category_id,
    window: { start_date, end_date }, date_source: args.start_date === undefined ? 'browser_default' as const : 'requested' as const,
    attribution_model, attribution_days, status: listStatus(list, hasResults), skipped_rows: (list?.length ?? 0) - rows.length, rows };
}

const leafAudienceCode = z.string().min(1).max(128);
const leafAudienceOption = z.strictObject({ id: leafAudienceCode, name: z.string().min(1), is_default: z.boolean() });
const leafAudienceChannel = leafAudienceOption.extend({ behaviors: z.array(leafAudienceOption) });
const leafAudienceIdentity = { tab_id: z.string(), account_id: z.string(), store_id: z.string() };
const audienceSubjectKind = z.enum(['category', 'item']);

export const dmpLeafAudienceFiltersInput = {
  subject_type: audienceSubjectKind.optional().describe('类目或单品，默认 category'),
};

export const dmpLeafAudienceFiltersOutput = z.strictObject({
  ...leafAudienceIdentity, status: overviewStatus, channels: z.array(leafAudienceChannel),
});

function leafAudienceSession() {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { tab_id: tabId, account_id: accountId, store_id: storeId };
}

type LeafAudienceChannelData = Awaited<ReturnType<typeof getLeafAudienceChannels>>;
type LeafAudienceOptionData = NonNullable<LeafAudienceChannelData>[number]['option'] | undefined;

function audienceWireId(entry: LeafAudienceOptionData): string | number | undefined {
  if (!entry?.valueIntact) return undefined;
  const id = entry.value;
  if (typeof id === 'number' && Number.isSafeInteger(id)) return id;
  if (typeof id === 'string' && !id.includes('[redacted]') && leafAudienceCode.safeParse(id).success) return id;
}

function isDefaultAudienceOption(entry: LeafAudienceOptionData, isComparison = false): boolean {
  return (isComparison ? entry?.isDefaultCompare : entry?.isDefault) === true;
}

function readAudienceFilter(entry: LeafAudienceOptionData) {
  if (!entry?.nameIntact || typeof entry.name !== 'string' || entry.name.includes('[redacted]')) return null;
  const name = reportLabel(entry.name);
  const wire = audienceWireId(entry);
  if (wire === undefined || !name) return null;
  return { option: { id: String(wire), name, is_default: isDefaultAudienceOption(entry) }, wire, wireName: entry.name };
}

function uniqueAudienceOptionAt(entries: LeafAudienceOptionData[]) {
  const ids = entries.map(entry => {
    const id = audienceWireId(entry);
    return id === undefined ? null : String(id);
  });
  const counts = new Map<string, number>();
  for (const id of ids) if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  return (index: number) => {
    const id = ids[index];
    return id !== null && id !== undefined && counts.get(id) === 1;
  };
}

async function leafAudienceFilters(kind: AudienceSubjectKind) {
  const list = await getLeafAudienceChannels(kind);
  const isUniqueChannel = uniqueAudienceOptionAt((list ?? []).map(({ option }) => option));
  const channels = (list ?? []).flatMap(({ option, behaviors }, index) => {
    if (!isUniqueChannel(index)) return [];
    const channel = readAudienceFilter(option);
    if (!channel) return [];
    const entries = behaviors ?? [];
    const isUniqueBehavior = uniqueAudienceOptionAt(entries);
    return [{ ...channel, behaviors: entries.filter((_, index) => isUniqueBehavior(index))
      .map(readAudienceFilter).filter(behavior => behavior !== null) }];
  });
  return { status: listStatus(list, channels.length > 0), channels, list };
}

export async function dmpLeafAudienceFiltersTool(args: z.infer<z.ZodObject<typeof dmpLeafAudienceFiltersInput>>) {
  const session = leafAudienceSession();
  const { status, channels } = await leafAudienceFilters(args.subject_type ?? 'category');
  return { ...session, status, channels: channels.map(({ option, behaviors }) => ({
    ...option, behaviors: behaviors.map(behavior => behavior.option),
  })) };
}

const audiencePeriod = shopPeriod;
const audienceFilter = z.strictObject({ channel_id: leafAudienceCode, behavior_id: leafAudienceCode });
const audienceWireValue = z.union([leafAudienceCode, z.int()]);
const audienceSelection = audienceFilter.extend({
  channel_name: z.string(), behavior_name: z.string(), channel_value: audienceWireValue, behavior_value: audienceWireValue,
});
const audienceCoverage = z.strictObject({
  status: z.enum(['results', 'unavailable']), value, chart_available: z.boolean().nullable(), notice: z.string().nullable(),
});
const audienceSideInput = {
  period: audiencePeriod.optional().describe('统计周期为最近 1、7 或 30 天，默认 1'),
  filters: z.array(audienceFilter).min(1).optional().describe('渠道和行为来自对应主体的筛选目录'),
};

export const dmpLeafAudienceProfileInput = {
  category_id: dmpLeafCategoryDetailInput.category_id,
  ...audienceSideInput,
  tag_id: categoryId.optional().describe('读取指定标签的人群占比分布，省略时查询可用标签'),
};

export const dmpLeafAudienceProfileOutput = z.strictObject({
  ...leafAudienceIdentity, category_id: categoryId, period: audiencePeriod, filters: z.array(audienceSelection),
  coverage: audienceCoverage,
  tag_status: overviewStatus, tags: z.array(audienceTag),
  chart: audienceTag.extend({ status: tagChartStatus, skipped_rows: z.int().nonnegative(), rows: z.array(audienceBucket) }).nullable(),
});

type AudienceFilters = Awaited<ReturnType<typeof leafAudienceFilters>>['channels'];
type AudienceFilterInput = z.infer<typeof audienceFilter>;
type AudienceFilterChoice = NonNullable<ReturnType<typeof readAudienceFilter>>;
const noCoverage = { status: 'unavailable', value: null, chart_available: null, notice: null } as const;

function selectedAudienceBehavior(
  channel: AudienceFilterChoice, behavior: AudienceFilterChoice, channelValue = channel.wire, behaviorValue = behavior.wire,
) {
  const wire: AudienceBehavior = { channelValue, behaviorValue, channelName: channel.wireName, behaviorName: behavior.wireName };
  return { wire, selection: { channel_id: channel.option.id, behavior_id: behavior.option.id,
    channel_name: channel.option.name, behavior_name: behavior.option.name,
    channel_value: channelValue, behavior_value: behaviorValue } };
}

function matchesAudienceWire(entry: LeafAudienceOptionData, value: string | number): boolean {
  // The platform compares numeric and string IDs with coercion for default labels.
  return audienceWireId(entry) == value;
}

function defaultAudienceBehavior(list: LeafAudienceChannelData, isComparison: boolean) {
  const channelValue = audienceWireId(list?.filter(row => isDefaultAudienceOption(row.option, isComparison)).at(-1)?.option);
  const behaviorValue = audienceWireId(list?.flatMap(row => row.behaviors ?? [])
    .filter(option => isDefaultAudienceOption(option, isComparison)).at(-1));
  if (channelValue === undefined || behaviorValue === undefined) return [];
  const row = list?.find(({ option }) => matchesAudienceWire(option, channelValue));
  const channel = readAudienceFilter(row?.option);
  const behavior = readAudienceFilter(row?.behaviors?.find(option => matchesAudienceWire(option, behaviorValue)));
  return channel && behavior ? [selectedAudienceBehavior(channel, behavior, channelValue, behaviorValue)] : [];
}

function initialItemBehavior(list: LeafAudienceChannelData) {
  const row = list?.[0];
  const channel = readAudienceFilter(row?.option);
  const behavior = readAudienceFilter(row?.behaviors?.[0]);
  return channel && behavior ? [selectedAudienceBehavior(channel, behavior)] : [];
}

function resolveAudienceBehaviors(channels: AudienceFilters, requested: AudienceFilterInput[]) {
  return requested.map(filter => {
    const channel = channels.find(channel => channel.option.id === filter.channel_id);
    const behavior = channel?.behaviors.find(behavior => behavior.option.id === filter.behavior_id);
    if (!channel || !behavior) throw new CdpPageError('REPORT_FILTER_INVALID');
    return selectedAudienceBehavior(channel, behavior);
  });
}

type AudienceSide = Awaited<ReturnType<typeof readAudienceSide>>;
type AudienceCatalog = Awaited<ReturnType<typeof leafAudienceFilters>>;
type AudienceSideOptions = z.infer<z.ZodObject<typeof audienceSideInput>>;

async function readAudienceSide(
  subject: AudienceSubject, args: AudienceSideOptions, catalog: AudienceCatalog | null,
  isComparison: boolean, allowPermissionDenied = false,
) {
  const period = args.period ?? 1;
  if (!catalog) return { period, filters: [], coverage: noCoverage, seed: null, permissionDenied: true };
  const { channels, list } = catalog;
  const selected = args.filters === undefined
    ? (subject.kind === 'item' ? initialItemBehavior(list) : defaultAudienceBehavior(list, isComparison))
    : (list === null ? [] : resolveAudienceBehaviors(channels, args.filters));
  const scope = { period, filters: selected.map(row => row.selection) };
  if (selected.length === 0) return { ...scope, coverage: noCoverage, seed: null, permissionDenied: false };
  const selection = await readAudienceReport(() => getLeafAudienceSelection(subject, period, selected.map(row => row.wire)), allowPermissionDenied);
  const seed = selection.data;
  if (!seed) return { ...scope, coverage: noCoverage, seed: null, permissionDenied: selection.permissionDenied };
  const { data: rawCoverage, permissionDenied } = await readAudienceReport(() => getLeafAudienceCoverage(seed), allowPermissionDenied);
  const measure = readDmpReportValue(rawCoverage?.coverage);
  const coverage = {
    status: measure === null ? 'unavailable' as const : 'results' as const, value: measure,
    chart_available: typeof rawCoverage?.showChart === 'boolean' ? rawCoverage.showChart : null,
    notice: reportLabel(rawCoverage?.hint),
  };
  return { ...scope, coverage, seed: coverage.chart_available === true ? seed : null, permissionDenied };
}

export async function dmpLeafAudienceProfileTool(args: z.infer<z.ZodObject<typeof dmpLeafAudienceProfileInput>>) {
  const session = leafAudienceSession();
  const { seed, period, filters, coverage } = await readAudienceSide({ kind: 'category', id: args.category_id }, args,
    await leafAudienceFilters('category'), false);
  const scope = { ...session, period, filters, coverage, category_id: args.category_id };
  if (!seed) return { ...scope, tag_status: 'unavailable' as const, tags: [], chart: null };
  const { tag_status, tags } = await readAudienceTags(seed);
  const result = { ...scope, tag_status, tags };
  if (args.tag_id === undefined || tag_status === 'unavailable') return { ...result, chart: null };
  const tag = tags.find(tag => tag.id === args.tag_id);
  if (!tag) throw new CdpPageError('REPORT_FILTER_INVALID');

  const [payload] = await getLeafAudienceTagCharts(tag.id, [{ selection: seed, isComparison: false }]);
  if (payload.kind === 'permission_denied') throw new CdpPageError('PERMISSION_DENIED');
  const { status, skipped_rows, rows } = readAudienceChart(payload);
  return { ...result, chart: { ...tag, status, skipped_rows, rows } };
}

const audienceCounterpart = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('category'), category_id: categoryId, ...audienceSideInput }),
  z.strictObject({
    type: z.literal('item'), item_id: categoryId, ...audienceSideInput,
    keyword: z.string().trim().min(1).max(256).optional().describe('本店商品目录的搜索词，默认用商品 ID'),
  }),
]);

export const dmpLeafAudienceComparisonInput = {
  ...dmpLeafAudienceProfileInput,
  tag_id: categoryId.optional().describe('指定比较的画像标签，省略时查询两侧覆盖量'),
  comparison: audienceCounterpart.optional().describe('对比类目或本店单品，省略时对比同一类目的默认对照人群'),
};

const comparisonSide = z.strictObject({
  subject_type: audienceSubjectKind, subject_id: categoryId, subject_name: z.string().nullable(),
  period: audiencePeriod, filters: z.array(audienceSelection), coverage: audienceCoverage,
  tag_available: z.boolean().nullable(), chart_status: tagChartStatus.nullable(), skipped_rows: z.int().nonnegative(),
  permission_denied: z.boolean(),
});

export const dmpLeafAudienceComparisonOutput = z.strictObject({
  ...leafAudienceIdentity, analysis: comparisonSide, comparison: comparisonSide,
  tag: z.strictObject({ id: categoryId, name: z.string().nullable() }).nullable(),
  rows: z.array(z.strictObject({ analysis: audienceBucket.nullable(), comparison: audienceBucket.nullable(), tgi: z.number().nullable() })),
});

async function listComparisonTag(side: AudienceSide, id: string) {
  const seed = side.seed;
  if (!seed) return { tag: null, available: null, permissionDenied: false };
  const { data, permissionDenied } = await readAudienceReport(() => readAudienceTags(seed), true);
  const tag = data?.tags.find(tag => tag.id === id) ?? null;
  return { tag, available: !data || data.tag_status === 'unavailable' ? null : tag !== null, permissionDenied };
}

export async function dmpLeafAudienceComparisonTool(args: z.infer<z.ZodObject<typeof dmpLeafAudienceComparisonInput>>) {
  const identity = leafAudienceSession();
  const target = args.comparison;
  const item = target?.type === 'item' ? await findLeafAudienceItem(target.item_id, target.keyword) : null;
  const categoryIds = target?.type === 'category' ? [args.category_id, target.category_id] : [args.category_id];
  const [category, comparisonCategory = category] = await findLeafAudienceCategories(categoryIds);
  const counterpart = item ?? comparisonCategory;
  const comparisonSubject: AudienceSubject = { kind: item ? 'item' : 'category', id: counterpart.id };
  const { data: catalog } = await readAudienceReport(() => leafAudienceFilters('category'), true);
  const compareCatalog = item ? (await readAudienceReport(() => leafAudienceFilters('item'), true)).data : catalog;
  const main = await readAudienceSide({ kind: 'category', id: category.id }, args, catalog, false, true);
  const compare = await readAudienceSide(comparisonSubject, target ?? {}, compareCatalog, true, true);
  const sides = [main, compare] as const;
  const tagId = args.tag_id;
  const emptyTag = { tag: null, available: null, permissionDenied: false };
  const listed = tagId === undefined ? [emptyTag, emptyTag] :
    [await listComparisonTag(main, tagId), await listComparisonTag(compare, tagId)];
  const indexes = sides.flatMap((side, index) => side.seed && listed[index].tag
    ? [{ index, selection: side.seed, isComparison: index === 1 }] : []);
  const charts: Array<AudienceChart | null> = [null, null];
  if (tagId !== undefined) {
    const payloads = await getLeafAudienceTagCharts(tagId, indexes);
    indexes.forEach(({ index }, i) => { charts[index] = readAudienceChart(payloads[i]); });
  }
  const summarize = (side: AudienceSide, index: number) => ({
    period: side.period, filters: side.filters, coverage: side.coverage, tag_available: listed[index].available,
    chart_status: charts[index]?.status ?? (tagId === undefined ? null : 'unavailable' as const), skipped_rows: charts[index]?.skipped_rows ?? 0,
    permission_denied: side.permissionDenied || listed[index].permissionDenied || charts[index]?.permissionDenied === true,
  });
  return {
    ...identity, tag: tagId === undefined ? null : { id: tagId, name: listed[0].tag?.name ?? listed[1].tag?.name ?? null },
    analysis: { ...summarize(main, 0), subject_type: 'category' as const,
      subject_id: category.canonicalId, subject_name: reportLabel(category.name) },
    comparison: { ...summarize(compare, 1), subject_type: comparisonSubject.kind,
      subject_id: counterpart.canonicalId, subject_name: reportLabel(counterpart.name) },
    rows: matchAudienceRows(charts[0], charts[1]),
  };
}

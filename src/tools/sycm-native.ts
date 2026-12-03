import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  readSycmDailyTrend, readSycmPeriodOverview, readSycmProductRanking, readSycmProductSources, readSycmRealtime, readSycmShopSources,
  sycmDailyMetrics, sycmPeriodDays, sycmPeriodTradeMetrics, sycmPeriodTrafficMetrics, sycmRankingMetrics, sycmRankingPageSizeLimit,
  sycmRankSortFields, sycmRealtimeMetrics, sycmSourceMetrics, sycmSourceRowLimit, sycmTrendLimit,
  type SycmPeriod, type SycmRankSort,
} from '../cdp/sycm-native.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { readSycmMarketCategories, readSycmMarketOverview, sycmMarketCategoryId, sycmMarketOverviewMetrics,
  type SycmMarketCategory } from '../cdp/sycm-market.js';
import { marketRankKinds, readSycmMarketKeywords, readSycmMarketPriceSegments, readSycmMarketRanking,
  type SycmMarketRankKind } from '../cdp/sycm-market-lists.js';
import { readSycmCategoryAttributes, readSycmMarketAttributeItems, readSycmMarketAttributeValues, readSycmMarketPriceBandItems,
  readSycmMarketPriceBands, sycmAttributeValueId, sycmBandQuadrants } from '../cdp/sycm-market-insights.js';
import { readSycmProductOverview, readSycmProductSkus, readSycmProductTrend, sycmProductOverviewMetrics,
  sycmProductTrendMetrics, sycmSkuMetrics } from '../cdp/sycm-product.js';
import { readSycmPeerDay, readSycmPeerTrend, readSycmShopProfile, sycmPeerDayMetrics, sycmPeerTrendMetrics } from '../cdp/sycm-benchmarks.js';
import { readSycmShopDailyCore, readSycmShopPromotion, readSycmShopSearchWords, sycmSearchWordMetrics, sycmSearchWordSort,
  sycmShopDailyCoreMetrics, sycmShopPromotionMetrics, type SycmSearchWordSort } from '../cdp/sycm-shop-detail.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { getPlatform } from '../cookie/platform-registry.js';
import { requireMerchantSessionIdentity } from '../cookie/platforms/merchant-report.js';
import { pageToolResponse } from './browser-page.js';

export const day = z.iso.date().refine(value => !value.startsWith('0000-'));
export const pageInput = z.strictObject({ tab_id: z.string().min(1).max(128).optional() });
export const dailyInput = pageInput.extend({
  end_date: day.optional().describe('统计截止日，默认生意参谋提供的最新可用日'),
});
const periodType = z.enum(Object.keys(sycmPeriodDays) as SycmPeriod[]);
export const periodInput = dailyInput.extend({ period: periodType.default('recent7').describe('统计日、近 7 日或近 30 日') });
const sortType = z.enum(Object.keys(sycmRankSortFields) as SycmRankSort[]);
export const pageLimit = z.number().int().min(1).max(sycmRankingPageSizeLimit);
export const pageNumber = z.number().int().min(1).max(1000);
const sourceInput = periodInput.extend({ limit: pageLimit.default(20).describe('所选周期按访客数排序返回的一级来源数') });
const rankInput = periodInput.extend({
  sort_by: sortType.default('paid_amount'), page: pageNumber.default(1), page_size: pageLimit.default(20),
});
export const idSchema = z.string().regex(sycmMarketCategoryId);
const marketCategoryInput = pageInput.extend({
  query: z.string().trim().min(1).max(160).optional(), leaf_only: z.boolean().default(false), limit: pageLimit.default(50),
});
const marketOverviewInput = periodInput.extend({ category_id: idSchema });
const marketPagingInput = marketOverviewInput.extend({ page: pageNumber.default(1), page_size: pageLimit.default(20) });
const priceSegmentId = z.string().regex(/^\d{1,32}$/);
const itemRankType = z.enum(Object.keys(marketRankKinds) as SycmMarketRankKind[]);
const shopRankType = z.enum(['paid_buyers', 'growth']);
const marketRankInput = marketPagingInput.extend({ rank_by: itemRankType.default('paid_buyers'), price_segment_id: priceSegmentId.optional() });
const marketShopRankInput = marketRankInput.extend({ rank_by: shopRankType.default('paid_buyers') });
const keywordRankType = z.enum(['hot', 'soar']);
const keywordWordType = z.enum(['search', 'core']);
const marketKeywordInput = marketPagingInput.extend({ rank_type: keywordRankType.default('hot'), word_type: keywordWordType.default('search'),
  query: z.string().trim().min(1).max(120).optional() });
const categoryAttrInput = pageInput.extend({ category_id: idSchema });
const attrIds = z.array(idSchema).min(1).max(2).refine(values => new Set(values).size === values.length);
const attrValueId = z.string().regex(sycmAttributeValueId);
const insightLimit = z.number().int().min(1).max(50);
const bandItemsInput = marketOverviewInput.extend({ band_id: priceSegmentId, limit: insightLimit.default(20) });
const attrValuesInput = marketPagingInput.extend({ attribute_ids: attrIds });
const attrItemsInput = marketOverviewInput.extend({ attribute_ids: attrIds, value_ids: attrValueId, value_page: pageNumber.default(1),
  value_page_size: pageLimit.default(20), limit: insightLimit.default(20) });
const searchSortType = z.enum(Object.keys(sycmSearchWordSort) as SycmSearchWordSort[]);
const searchInput = periodInput.extend({
  sort_by: searchSortType.default('visitor_count'), page: pageNumber.default(1), page_size: pageLimit.default(20),
});
const productId = z.string().regex(/^[1-9]\d{0,31}$/);
const productInput = periodInput.extend({ item_id: productId });
const productTrendInput = dailyInput.extend({ item_id: productId });
const productSourcesInput = sourceInput.extend({ item_id: productId });
const productSkuInput = productInput.extend({ page: pageNumber.default(1), page_size: pageLimit.default(20) });
export const fieldValue = z.string().max(64).nullable();
function metricShape<T extends Record<string, { field: string }>>(definitions: T) {
  return Object.fromEntries(Object.values(definitions).map(({ field }) => [field, fieldValue])) as
    Record<T[keyof T]['field'], typeof fieldValue>;
}
const dailyPoint = z.strictObject({ date: day, ...metricShape(sycmDailyMetrics) });
export const identity = z.strictObject({
  platform: z.literal('sycm'), tab_id: z.string(), account_id: z.string(), store_id: z.string(),
  timezone: z.literal('Asia/Shanghai'), status: z.enum(['results', 'empty']),
});
const dailyOutput = identity.extend({
  latest_available_date: day, requested_end_date: day, start_date: day.nullable(), end_date: day.nullable(),
  rows: z.array(dailyPoint).max(sycmTrendLimit),
});
const realtimeOutput = identity.extend({ date: day, status: z.enum(['results', 'empty', 'unrecognized']),
  metrics: z.strictObject(metricShape(sycmRealtimeMetrics)) });
const componentStatus = z.enum(['results', 'empty', 'unrecognized', 'permission_denied']);
export const windowOutput = identity.extend({ period: periodType, latest_available_date: day, start_date: day, end_date: day });
const periodOutput = windowOutput.extend({
  status: z.enum(['results', 'empty', 'partial', 'unrecognized']),
  traffic: z.strictObject({ status: componentStatus, metrics: z.strictObject(metricShape(sycmPeriodTrafficMetrics)) }),
  trade: z.strictObject({ status: componentStatus, metrics: z.strictObject(metricShape(sycmPeriodTradeMetrics)) }),
});
export const listStatus = z.enum(['results', 'empty', 'unrecognized']);
const sourceOutput = windowOutput.extend({ status: listStatus, limit: pageLimit, truncated: z.boolean(),
  rows: z.array(z.strictObject({ source_id: z.string().max(64).nullable(), source: z.string().max(200),
    parent_index: z.number().int().min(0).max(sycmSourceRowLimit - 1).nullable(),
    metrics: z.strictObject(metricShape(sycmSourceMetrics)),
  })).max(sycmSourceRowLimit),
});
const rankOutput = windowOutput.extend({ status: listStatus, sort_by: sortType, page: pageNumber, page_size: pageLimit,
  total: z.string().regex(/^\d{1,48}$/).nullable(), has_next: z.boolean().nullable(), truncated: z.boolean(),
  rows: z.array(z.strictObject({ item_id: z.string().regex(/^[1-9]\d{0,31}$/), item_name: z.string().max(300).nullable(),
    position: z.number().int().min(1).max(1000 * sycmRankingPageSizeLimit),
    metrics: z.strictObject(metricShape(sycmRankingMetrics)),
  })).max(sycmRankingPageSizeLimit),
});
const marketCategoriesOutput = identity.extend({ status: listStatus, total: z.number().int().min(0), truncated: z.boolean(),
  categories: z.array(z.strictObject({ category_id: idSchema, parent_category_id: idSchema.nullable(), name: z.string().max(160),
    level: z.enum(['first', 'second', 'deeper']), leaf: z.boolean(), path: z.array(z.string().max(160)).max(12),
  })).max(sycmRankingPageSizeLimit),
});
const marketWindowOutput = windowOutput.extend({ status: listStatus, category_id: idSchema, category_name: z.string().max(160), market_version: z.literal('free') });
const marketOverviewOutput = marketWindowOutput.extend({ metrics: z.strictObject(Object.fromEntries(Object.values(sycmMarketOverviewMetrics)
    .map(field => [field, fieldValue])) as Record<typeof sycmMarketOverviewMetrics[keyof typeof sycmMarketOverviewMetrics], typeof fieldValue>),
});
export const marketPageOutput = marketWindowOutput.extend({ page: pageNumber, page_size: pageLimit, total: z.string().regex(/^\d{1,48}$/).nullable(),
  has_next: z.boolean().nullable(), truncated: z.boolean() });
const marketRankRow = z.strictObject({ rank: fieldValue, rank_change: fieldValue, shop_name: z.string().max(180).nullable(),
  is_tmall: z.boolean().nullable(), paid_buyers: fieldValue, visitors: fieldValue, is_current_shop: z.boolean().nullable() });
const marketItemRow = marketRankRow.omit({ is_current_shop: true }).extend({ item_id: idSchema, item_name: z.string().max(300).nullable(),
  search_visitors: fieldValue, cart_people: fieldValue, collectors: fieldValue, is_current_shop_item: z.boolean().nullable() });
const marketShopRow = marketRankRow.extend({ sale_items: fieldValue });
const marketRankOutput = marketPageOutput.extend({ rank_by: itemRankType, price_segment_id: priceSegmentId.nullable(),
  rows: z.array(marketItemRow).max(sycmRankingPageSizeLimit) });
const marketShopRankOutput = marketPageOutput.extend({ rank_by: shopRankType, price_segment_id: priceSegmentId.nullable(),
  rows: z.array(marketShopRow).max(sycmRankingPageSizeLimit) });
const marketKeywordOutput = marketPageOutput.extend({ rank_type: keywordRankType, word_type: keywordWordType,
  rows: z.array(z.strictObject({ rank: fieldValue, keyword: z.string().max(180), popularity: fieldValue, click_rate: fieldValue,
    payment_rate: fieldValue, rise: fieldValue })).max(sycmRankingPageSizeLimit) });
const marketPriceSegmentsOutput = marketWindowOutput.extend({ truncated: z.boolean(),
  rows: z.array(z.strictObject({ price_segment_id: priceSegmentId, label: z.string().max(100) })).max(200) });
const marketBandOutput = marketWindowOutput.extend({ truncated: z.boolean(), rows: z.array(z.strictObject({
  band_id: priceSegmentId, label: z.string().max(100), quadrant: z.enum(Object.values(sycmBandQuadrants)), paid_buyers: fieldValue,
})).max(200) });
const attrListOutput = identity.extend({ status: listStatus, category_id: idSchema, category_name: z.string().max(160), market_version: z.literal('free'),
  truncated: z.boolean(), rows: z.array(z.strictObject({ attribute_id: idSchema, name: z.string().max(150) })).max(200) });
const attrValuesOutput = marketPageOutput.extend({ attribute_ids: attrIds, rows: z.array(z.strictObject({ label: z.string().max(180),
  value_ids: attrValueId.nullable(), paid_buyers: fieldValue, payment_amount_share: fieldValue,
  payment_amount_growth_rate: fieldValue, active_item_growth_rate: fieldValue,
})).max(sycmRankingPageSizeLimit) });
const marketInsightItemsOutput = marketWindowOutput.extend({ limit: insightLimit, truncated: z.boolean(), rows: z.array(z.strictObject({
  item_id: idSchema, item_name: z.string().max(300).nullable(), is_tmall: z.boolean().nullable(), payment_orders: fieldValue,
  unit_paid_price: fieldValue, paid_amount: fieldValue,
})).max(50) });
const bandItemsOutput = marketInsightItemsOutput.extend({ band_id: priceSegmentId });
const attrItemsOutput = marketInsightItemsOutput.extend({ attribute_ids: attrIds, value_ids: attrValueId });
const shopDailyCoreOutput = windowOutput.extend({ status: listStatus, period: z.literal('day'),
  metrics: z.strictObject(metricShape(sycmShopDailyCoreMetrics)),
});
const shopPromotionOutput = windowOutput.extend({ status: listStatus, metrics: z.strictObject(metricShape(sycmShopPromotionMetrics)) });
const searchOutput = windowOutput.extend({ status: listStatus, sort_by: searchSortType, page: pageNumber, page_size: pageLimit,
  total: z.string().regex(/^\d{1,48}$/).nullable(), has_next: z.boolean().nullable(), truncated: z.boolean(),
  rows: z.array(z.strictObject({ keyword: z.string().max(180), metrics: z.strictObject(metricShape(sycmSearchWordMetrics)) }))
    .max(sycmRankingPageSizeLimit),
});
const productOverviewOutput = windowOutput.extend({ status: listStatus, item_id: productId,
  metrics: z.strictObject(metricShape(sycmProductOverviewMetrics)),
});
const productTrendOutput = windowOutput.extend({ status: listStatus, period: z.literal('recent30'), item_id: productId,
  date_alignment: z.enum(['explicit', 'sequence']),
  rows: z.array(z.strictObject({ date: day.nullable(), position: z.number().int().min(1).max(sycmTrendLimit),
    metrics: z.strictObject(metricShape(sycmProductTrendMetrics)),
  })).max(sycmTrendLimit),
});
const productSourcesOutput = sourceOutput.extend({ item_id: productId });
const productSkuOutput = windowOutput.extend({ status: listStatus, item_id: productId, page: pageNumber, page_size: pageLimit,
  total: z.string().regex(/^\d{1,48}$/).nullable(), has_next: z.boolean().nullable(), truncated: z.boolean(),
  rows: z.array(z.strictObject({ sku_id: productId, sku_name: z.string().max(200).nullable(),
    metrics: z.strictObject(metricShape(sycmSkuMetrics)),
  })).max(sycmRankingPageSizeLimit),
});
const profileOutput = identity.extend({ status: listStatus, shop_type: z.enum(['taobao', 'tmall']).nullable(), main_category_id: idSchema.nullable(),
  main_category_name: z.string().max(160).nullable() });
const dayBenchmarks = z.strictObject(metricShape(sycmPeerDayMetrics));
const peerDayOutput = windowOutput.extend({ status: listStatus, period: z.literal('day'), self: dayBenchmarks, peer_mean: dayBenchmarks,
  peer_high: dayBenchmarks });
const trendBenchmarks = z.strictObject(metricShape(sycmPeerTrendMetrics));
const peerTrendOutput = dailyOutput.extend({ status: listStatus,
  rows: z.array(z.strictObject({ date: day, self: trendBenchmarks, peer_mean: trendBenchmarks, peer_high: trendBenchmarks })).max(sycmTrendLimit) });

function projectMetrics<T extends Record<string, { field: string }>>(definitions: T, values: Record<keyof T, string | null>,
  safeText: (text: string) => string) {
  return Object.fromEntries(Object.entries(definitions).map(([key, { field }]) => {
    const value = values[key as keyof T];
    return [field, value !== null && safeText(value) === value ? value : null];
  }));
}

function projectPeriodComponent<T extends Record<string, { field: string }>>(definitions: T,
  result: { denied: boolean; hasMetrics: boolean; metrics: Record<keyof T, string | null> }, safeText: (text: string) => string) {
  const metrics = projectMetrics(definitions, result.metrics, safeText);
  const status = result.denied ? 'permission_denied' : Object.values(metrics).some(value => value !== null) ? 'results' :
    result.hasMetrics ? 'unrecognized' : 'empty';
  return { status, metrics };
}

export function windowFields(tabId: string, accountId: string, storeId: string, period: SycmPeriod,
  result: { latest: string; start: string; end: string }, text: (value: string) => string) {
  if ([result.latest, result.start, result.end].some(value => text(value) !== value)) throw new CdpPageError('PAGE_READ_FAILED');
  return { platform: 'sycm', tab_id: tabId, account_id: accountId, store_id: storeId, timezone: 'Asia/Shanghai', period,
    latest_available_date: result.latest, start_date: result.start, end_date: result.end };
}

function marketCategoryPath(category: SycmMarketCategory, categories: ReadonlyMap<string, SycmMarketCategory>): string[] {
  const path = [category.name];
  const seen = new Set([category.id]);
  let parent = category.parentId ? categories.get(category.parentId) : undefined;
  while (parent && path.length < 12) {
    if (seen.has(parent.id)) throw new CdpPageError('PAGE_READ_FAILED');
    path.unshift(parent.name);
    seen.add(parent.id);
    parent = parent.parentId ? categories.get(parent.parentId) : undefined;
  }
  return path;
}

function sourceRows(result: Awaited<ReturnType<typeof readSycmShopSources>>, text: (value: string) => string) {
  const rowIndices = new Map<number, number>();
  const rows = result.rows.flatMap((row, index) => {
    const parentIndex = row.parent === null ? null : rowIndices.get(row.parent);
    if (parentIndex === undefined || text(row.name) !== row.name) return [];
    rowIndices.set(index, rowIndices.size);
    return [{ source_id: row.id && text(row.id) === row.id ? row.id : null, source: row.name, parent_index: parentIndex,
      metrics: projectMetrics(sycmSourceMetrics, row.metrics, text) }];
  });
  return { status: rows.length ? 'results' : result.rowCount ? 'unrecognized' : 'empty',
    truncated: result.truncated || rows.length !== result.rows.length, rows };
}

export function safeValue(value: string | null, text: (value: string) => string) {
  return value !== null && text(value) === value ? value : null;
}

export function listFields<T>(rows: T[], rawCount: number, total: string | null, page: number, pageSize: number, text: (value: string) => string) {
  const safeTotal = safeValue(total, text);
  return { status: rows.length ? 'results' : rawCount ? 'unrecognized' : 'empty', page, page_size: pageSize,
    total: safeTotal, has_next: safeTotal === null ? null : BigInt(safeTotal) > BigInt(page * pageSize), truncated: rows.length !== rawCount, rows };
}

const marketRankProjection = (row: Awaited<ReturnType<typeof readSycmMarketRanking>>['rows'][number], text: (value: string) => string) => ({
  rank: safeValue(row.rank, text), rank_change: safeValue(row.rank_change, text), shop_name: safeValue(row.shop_name, text),
  is_tmall: row.is_tmall, paid_buyers: safeValue(row.paid_buyers, text), visitors: safeValue(row.visitors, text),
});

export function registerSycmNativeTools(server: McpServer): void {
  server.registerTool('sycm_get_shop_daily_trend', {
    description: '在当前生意参谋店铺的已登录会话中查询截至指定日期的经营日趋势。',
    inputSchema: dailyInput, outputSchema: dailyOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmDailyTrend(page, identity, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const { text } = createReportSanitizer(stored.redactionCookies);
    if ([result.latest, result.end, ...result.points.map(point => point.date)].some(value => text(value) !== value)) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    const rows = result.points.map(point => ({ date: point.date, ...projectMetrics(sycmDailyMetrics, point.metrics, text) }));
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId,
      timezone: 'Asia/Shanghai', status: rows.length ? 'results' : 'empty', latest_available_date: result.latest,
      requested_end_date: result.end, start_date: rows[0]?.date ?? null, end_date: rows.at(-1)?.date ?? null, rows };
  })));

  server.registerTool('sycm_get_shop_realtime_overview', {
    description: '读取当前生意参谋店铺当天的实时支付、访客、浏览、加购和退款率。',
    inputSchema: pageInput, outputSchema: realtimeOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmRealtime(page, identity);
    const { text } = createReportSanitizer(stored.redactionCookies);
    if (text(result.date) !== result.date) throw new CdpPageError('PAGE_READ_FAILED');
    const metrics = projectMetrics(sycmRealtimeMetrics, result.metrics, text);
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId,
      timezone: 'Asia/Shanghai', status: Object.values(metrics).some(value => value !== null) ? 'results' :
        result.hasMetrics ? 'unrecognized' : 'empty',
      date: result.date, metrics };
  })));

  server.registerTool('sycm_get_shop_period_overview', {
    description: '按指定截止日查询当前生意参谋店铺的流量、支付、加购与下单汇总。',
    inputSchema: periodInput, outputSchema: periodOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, period }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmPeriodOverview(page, identity, period, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const { text } = createReportSanitizer(stored.redactionCookies);
    const traffic = projectPeriodComponent(sycmPeriodTrafficMetrics, result.traffic, text);
    const trade = projectPeriodComponent(sycmPeriodTradeMetrics, result.trade, text);
    const statuses = [traffic.status, trade.status];
    const status = statuses.every(value => value === 'empty') ? 'empty' :
      statuses.every(value => value === 'unrecognized') ? 'unrecognized' :
        statuses.some(value => value === 'permission_denied' || value === 'unrecognized') ? 'partial' : 'results';
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), status, traffic, trade };
  })));

  server.registerTool('sycm_get_shop_traffic_sources', {
    description: '查询当前生意参谋店铺在所选周期的主要流量来源，按访客数排序。',
    inputSchema: sourceInput, outputSchema: sourceOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, period, limit }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmShopSources(page, identity, period, end_date, limit,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const { text } = createReportSanitizer(stored.redactionCookies);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), limit,
      ...sourceRows(result, text) };
  })));

  server.registerTool('sycm_get_shop_product_ranking', {
    description: '查询当前生意参谋店铺在所选周期的商品表现排行，支持排序指标和分页。',
    inputSchema: rankInput, outputSchema: rankOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, period, sort_by, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const result = await readSycmProductRanking(page, identity, period, end_date, sort_by, pageNumber, page_size,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const { text } = createReportSanitizer(stored.redactionCookies);
      const rows = result.rows.flatMap(row => text(row.id) !== row.id ? [] : [{ item_id: row.id,
        item_name: row.name && text(row.name) === row.name ? row.name : null, position: row.position,
        metrics: projectMetrics(sycmRankingMetrics, row.metrics, text) }]);
      const total = result.total !== null && text(result.total) === result.total ? result.total : null;
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), sort_by, page: pageNumber, page_size,
        status: rows.length ? 'results' : result.rowCount ? 'unrecognized' : 'empty',
        total, has_next: total === null ? null : BigInt(total) > BigInt(pageNumber * page_size),
        truncated: rows.length !== result.rowCount, rows };
  })));

  server.registerTool('sycm_list_market_categories', {
    description: '列出当前生意参谋店铺在市场普惠版中有权查看的类目。',
    inputSchema: marketCategoryInput, outputSchema: marketCategoriesOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, query, leaf_only, limit }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { rows, rawCount } = await readSycmMarketCategories(page, { ...identity, storeId: identity.storeId });
    const { text } = createReportSanitizer(stored.redactionCookies);
    const publicRows = rows.filter(category => text(category.id) === category.id && text(category.name) === category.name);
    const byId = new Map(publicRows.map(category => [category.id, category]));
    const term = query?.toLowerCase();
    const matches = publicRows.flatMap(category => {
      if (leaf_only && !category.leaf) return [];
      const path = marketCategoryPath(category, byId);
      if (term && !path.join(' / ').toLowerCase().includes(term) && !category.id.includes(term)) return [];
      return [{ category_id: category.id,
        parent_category_id: category.parentId && text(category.parentId) === category.parentId ? category.parentId : null,
        name: category.name, level: ({ '0': 'deeper', '1': 'first', '2': 'second' } as const)[category.flag], leaf: category.leaf, path }];
    });
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId, timezone: 'Asia/Shanghai',
      status: matches.length ? 'results' : !publicRows.length && rawCount ? 'unrecognized' : 'empty', total: matches.length,
      truncated: rawCount !== publicRows.length || matches.length > limit, categories: matches.slice(0, limit) };
  })));

  server.registerTool('sycm_get_market_category_overview', {
    description: '查询当前店铺有权限的生意参谋市场类目大盘，保留普惠版展示的区间。',
    inputSchema: marketOverviewInput, outputSchema: marketOverviewOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, period, category_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmMarketOverview(page, { ...identity, storeId: identity.storeId }, period, end_date, category_id, text,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const metrics = Object.fromEntries(Object.entries(sycmMarketOverviewMetrics).map(([key, field]) => {
      const value = result.values[key as keyof typeof sycmMarketOverviewMetrics];
      return [field, value !== null && text(value) === value ? value : null];
    }));
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text),
      status: Object.values(metrics).some(value => value !== null) ? 'results' : result.hasFields ? 'unrecognized' : 'empty',
      market_version: 'free', category_id, category_name: result.category, metrics };
  })));

  server.registerTool('sycm_get_shop_daily_core_metrics', {
    description: '读取当前生意参谋店铺指定自然日的经营、退款、复购、推广和履约指标。',
    inputSchema: dailyInput, outputSchema: shopDailyCoreOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmShopDailyCore(page, { ...identity, storeId: identity.storeId }, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const { text } = createReportSanitizer(stored.redactionCookies);
    const metrics = projectMetrics(sycmShopDailyCoreMetrics, result.metrics, text);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, 'day', result, text),
      status: Object.values(metrics).some(value => value !== null) ? 'results' : result.hasFields ? 'unrecognized' : 'empty', metrics };
  })));

  server.registerTool('sycm_get_shop_promotion_overview', {
    description: '读取当前生意参谋店铺所选周期的推广花费、点击、总 ROI 和广告引导成交金额。',
    inputSchema: periodInput, outputSchema: shopPromotionOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const result = await readSycmShopPromotion(page, { ...identity, storeId: identity.storeId }, period, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const { text } = createReportSanitizer(stored.redactionCookies);
    const metrics = projectMetrics(sycmShopPromotionMetrics, result.metrics, text);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text),
      status: Object.values(metrics).some(value => value !== null) ? 'results' : result.hasFields ? 'unrecognized' : 'empty', metrics };
  })));

  server.registerTool('sycm_list_shop_traffic_search_words', {
    description: '分页读取为当前生意参谋店铺带来流量的买家搜索词及对应的访客、转化和支付数据。',
    inputSchema: searchInput, outputSchema: searchOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, sort_by, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const result = await readSycmShopSearchWords(page, { ...identity, storeId: identity.storeId }, period, end_date, sort_by, pageNumber, page_size,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const { text } = createReportSanitizer(stored.redactionCookies);
      const rows = result.rows.flatMap(row => text(row.keyword) === row.keyword
        ? [{ keyword: row.keyword, metrics: projectMetrics(sycmSearchWordMetrics, row.metrics, text) }] : []);
      const total = result.total !== null && text(result.total) === result.total ? result.total : null;
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text),
        status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty', sort_by, page: pageNumber, page_size,
        total, has_next: total === null ? null : BigInt(total) > BigInt(pageNumber * page_size),
        truncated: rows.length !== result.rawCount, rows };
    })));

  server.registerTool('sycm_get_product_overview', {
    description: '读取已登记店铺商品的所选周期支付、商品流量、转化、加购、退款和推广指标。',
    inputSchema: productInput, outputSchema: productOverviewOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, item_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    if (text(item_id) !== item_id) throw new CdpPageError('REPORT_FILTER_INVALID');
    const result = await readSycmProductOverview(page, { ...identity, storeId: identity.storeId }, period, end_date, item_id,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const metrics = projectMetrics(sycmProductOverviewMetrics, result.metrics, text);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), item_id,
      status: Object.values(metrics).some(value => value !== null) ? 'results' : result.hasFields ? 'unrecognized' : 'empty', metrics };
  })));

  server.registerTool('sycm_get_product_daily_trend', {
    description: '读取已登记店铺商品截至指定自然日的近 30 日销售趋势。',
    inputSchema: productTrendInput, outputSchema: productTrendOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, item_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    if (text(item_id) !== item_id) throw new CdpPageError('REPORT_FILTER_INVALID');
    const result = await readSycmProductTrend(page, { ...identity, storeId: identity.storeId }, end_date, item_id,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    if (result.points.some(({ date }) => date !== null && text(date) !== date)) throw new CdpPageError('PAGE_READ_FAILED');
    const rows = result.points.map((point, index) => ({ date: point.date, position: index + 1,
      metrics: projectMetrics(sycmProductTrendMetrics, point.metrics, text),
    }));
    return { ...windowFields(tabId, identity.accountId, identity.storeId, 'recent30', result, text), item_id,
      status: rows.length === 0 ? 'empty' : rows.some(row => Object.values(row.metrics).some(value => value !== null)) ? 'results' : 'unrecognized',
      date_alignment: result.dateAlignment, rows };
  })));

  server.registerTool('sycm_list_product_skus', {
    description: '分页读取已登记店铺商品的 SKU 表现，按支付金额降序排列。',
    inputSchema: productSkuInput, outputSchema: productSkuOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, item_id, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      if (text(item_id) !== item_id) throw new CdpPageError('REPORT_FILTER_INVALID');
      const result = await readSycmProductSkus(page, { ...identity, storeId: identity.storeId }, period, end_date, item_id, pageNumber, page_size,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const rows = result.rows.flatMap(row => text(row.id) !== row.id ? [] : [{ sku_id: row.id,
        sku_name: row.name && text(row.name) === row.name ? row.name : null, metrics: projectMetrics(sycmSkuMetrics, row.metrics, text) }]);
      const total = result.total !== null && text(result.total) === result.total ? result.total : null;
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), item_id, page: pageNumber, page_size,
        status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
        total, has_next: total === null ? null : BigInt(total) > BigInt(pageNumber * page_size), truncated: rows.length !== result.rawCount, rows };
    })));

  server.registerTool('sycm_get_product_traffic_sources', {
    description: '读取已登记店铺商品的主要流量来源及其下级渠道。',
    inputSchema: productSourcesInput, outputSchema: productSourcesOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, item_id, limit }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    if (text(item_id) !== item_id) throw new CdpPageError('REPORT_FILTER_INVALID');
    const result = await readSycmProductSources(page, { ...identity, storeId: identity.storeId }, period, end_date, item_id, limit,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), item_id, limit, ...sourceRows(result, text) };
  })));

  server.registerTool('sycm_list_market_item_rankings', {
    description: '分页读取当前店铺有权查看的生意参谋市场类目商品排行。',
    inputSchema: marketRankInput, outputSchema: marketRankOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, rank_by, price_segment_id, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketRanking(page, { ...identity, storeId: identity.storeId }, { period, endDate: end_date, categoryId: category_id },
        'items', rank_by, { page: pageNumber, pageSize: page_size }, price_segment_id, text,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const rows = result.rows.flatMap(row => {
        const id = safeValue(row.item_id, text);
        return id ? [{ ...marketRankProjection(row, text), item_id: id, item_name: safeValue(row.item_name, text),
          search_visitors: safeValue(row.search_visitors, text), cart_people: safeValue(row.cart_people, text),
          collectors: safeValue(row.collectors, text), is_current_shop_item: row.is_current }] : [];
      });
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text),
        market_version: 'free', category_id, category_name: result.categoryName, rank_by, price_segment_id: price_segment_id ?? null,
        ...listFields(rows, result.rawCount, result.total, pageNumber, page_size, text) };
    })));

  server.registerTool('sycm_list_market_shop_rankings', {
    description: '分页读取当前店铺有权查看的生意参谋市场类目店铺排行。',
    inputSchema: marketShopRankInput, outputSchema: marketShopRankOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, rank_by, price_segment_id, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketRanking(page, { ...identity, storeId: identity.storeId }, { period, endDate: end_date, categoryId: category_id },
        'shops', rank_by, { page: pageNumber, pageSize: page_size }, price_segment_id, text,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const rows = result.rows.flatMap(row => safeValue(row.shop_name, text) ? [{ ...marketRankProjection(row, text),
        sale_items: safeValue(row.sale_items, text), is_current_shop: row.is_current }] : []);
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text),
        market_version: 'free', category_id, category_name: result.categoryName, rank_by, price_segment_id: price_segment_id ?? null,
        ...listFields(rows, result.rawCount, result.total, pageNumber, page_size, text) };
    })));

  server.registerTool('sycm_list_market_search_words', {
    description: '分页读取当前店铺有权查看的市场类目热搜词和飙升词。',
    inputSchema: marketKeywordInput, outputSchema: marketKeywordOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, rank_type, word_type, query, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketKeywords(page, { ...identity, storeId: identity.storeId }, { period, endDate: end_date, categoryId: category_id },
        { rankType: rank_type, wordType: word_type, query, page: pageNumber, pageSize: page_size }, text,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const rows = result.rows.flatMap(row => {
        if (text(row.keyword) !== row.keyword) return [];
        if (query && !row.keyword.toLowerCase().includes(query.toLowerCase())) throw new CdpPageError('PAGE_READ_FAILED');
        return [{ keyword: row.keyword, rank: safeValue(row.rank, text), popularity: safeValue(row.popularity, text),
          click_rate: safeValue(row.click_rate, text), payment_rate: safeValue(row.payment_rate, text), rise: safeValue(row.rise, text) }];
      });
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
        category_id, category_name: result.categoryName, rank_type, word_type,
        ...listFields(rows, result.rawCount, result.total, pageNumber, page_size, text) };
    })));

  server.registerTool('sycm_list_market_price_segments', {
    description: '列出当前店铺市场类目排行可用的价格段及其筛选 ID。',
    inputSchema: marketOverviewInput, outputSchema: marketPriceSegmentsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmMarketPriceSegments(page, { ...identity, storeId: identity.storeId },
      { period, endDate: end_date, categoryId: category_id }, text, () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const rows = result.rows.flatMap(row => text(row.id) === row.id && text(row.label) === row.label
      ? [{ price_segment_id: row.id, label: row.label }] : []);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
      category_id, category_name: result.categoryName, status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
      truncated: rows.length !== result.rawCount, rows };
  })));

  server.registerTool('sycm_list_market_price_bands', {
    description: '列出当前授权市场类目的洞察价格带、增长成交象限及支付买家区间。',
    inputSchema: marketOverviewInput, outputSchema: marketBandOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmMarketPriceBands(page, { ...identity, storeId: identity.storeId },
      { period, endDate: end_date, categoryId: category_id }, text, () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const rows = result.rows.flatMap(row => text(row.band_id) === row.band_id && text(row.label) === row.label
      ? [{ ...row, paid_buyers: safeValue(row.paid_buyers, text) }] : []);
    return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
      category_id, category_name: result.categoryName, status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
      truncated: rows.length !== result.rawCount, rows };
  })));

  const insightItems = (result: Awaited<ReturnType<typeof readSycmMarketPriceBandItems>>, limit: number, text: (value: string) => string) => {
    const rows = result.rows.flatMap(row => text(row.item_id) !== row.item_id ? [] : [{ ...row,
      item_name: safeValue(row.item_name, text), unit_paid_price: safeValue(row.unit_paid_price, text),
      payment_orders: safeValue(row.payment_orders, text), paid_amount: safeValue(row.paid_amount, text),
    }]).slice(0, limit);
    return { limit, status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty', truncated: rows.length !== result.rawCount, rows };
  };

  server.registerTool('sycm_list_market_price_band_items', {
    description: '读取当前市场类目所选洞察价格带的热销商品。',
    inputSchema: bandItemsInput, outputSchema: bandItemsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, band_id, limit }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketPriceBandItems(page, { ...identity, storeId: identity.storeId },
        { period, endDate: end_date, categoryId: category_id }, band_id, text,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
        category_id, category_name: result.categoryName, band_id, ...insightItems(result, limit, text) };
    })));

  server.registerTool('sycm_list_market_category_attributes', {
    description: '列出当前授权市场类目可分析的商品属性。',
    inputSchema: categoryAttrInput, outputSchema: attrListOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, category_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmCategoryAttributes(page, { ...identity, storeId: identity.storeId }, category_id,
      text, () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const rows = result.rows.filter(row => text(row.attribute_id) === row.attribute_id && text(row.name) === row.name);
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId, timezone: 'Asia/Shanghai',
      category_id, category_name: result.categoryName, market_version: 'free', status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
      truncated: rows.length !== result.rawCount, rows };
  })));

  server.registerTool('sycm_list_market_attribute_values', {
    description: '分页读取当前授权市场类目的一项或两项属性组合的支付和动销指标。',
    inputSchema: attrValuesInput, outputSchema: attrValuesOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, attribute_ids, page: pageNumber, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketAttributeValues(page, { ...identity, storeId: identity.storeId },
        { period, endDate: end_date, categoryId: category_id }, attribute_ids, { page: pageNumber, pageSize: page_size }, text,
        () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      const rows = result.rows.flatMap(row => text(row.label) === row.label ? [{ label: row.label, value_ids: safeValue(row.value_ids, text),
        paid_buyers: safeValue(row.paid_buyers, text), payment_amount_share: safeValue(row.payment_amount_share, text),
        payment_amount_growth_rate: safeValue(row.payment_amount_growth_rate, text), active_item_growth_rate: safeValue(row.active_item_growth_rate, text),
      }] : []);
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
        category_id, category_name: result.categoryName, attribute_ids, ...listFields(rows, result.rawCount, result.total, pageNumber, page_size, text) };
    })));

  server.registerTool('sycm_list_market_attribute_value_items', {
    description: '读取当前授权市场类目中已确认的属性值组合所对应的热销商品。',
    inputSchema: attrItemsInput, outputSchema: attrItemsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, attribute_ids, value_ids, value_page, value_page_size, limit }) => pageToolResponse(() =>
    withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.redactionCookies);
      const result = await readSycmMarketAttributeItems(page, { ...identity, storeId: identity.storeId },
        { period, endDate: end_date, categoryId: category_id }, attribute_ids, value_ids, { page: value_page, pageSize: value_page_size },
        text, () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
      return { ...windowFields(tabId, identity.accountId, identity.storeId, period, result, text), market_version: 'free',
        category_id, category_name: result.categoryName, attribute_ids, value_ids, ...insightItems(result, limit, text) };
    })));

  server.registerTool('sycm_get_shop_profile', {
    description: '读取当前已登记生意参谋店铺的淘宝或天猫类型及一级主营类目。', inputSchema: pageInput,
    outputSchema: profileOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmShopProfile(page, { ...identity, storeId: identity.storeId });
    const shop_type = result.shopType;
    const main_category_id = safeValue(result.categoryId, text);
    const main_category_name = safeValue(result.categoryName, text);
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId, timezone: 'Asia/Shanghai',
      status: shop_type || main_category_id || main_category_name ? 'results' : result.hasFields ? 'unrecognized' : 'empty',
      shop_type, main_category_id, main_category_name };
  })));

  server.registerTool('sycm_get_shop_daily_peer_benchmarks', {
    description: '读取指定自然日的本店指标、平台同行均值和同行优秀指标。', inputSchema: dailyInput,
    outputSchema: peerDayOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmPeerDay(page, { ...identity, storeId: identity.storeId }, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    const self = projectMetrics(sycmPeerDayMetrics, result.self, text);
    const peer_mean = projectMetrics(sycmPeerDayMetrics, result.peerMean, text);
    const peer_high = projectMetrics(sycmPeerDayMetrics, result.peerHigh, text);
    const hasMetrics = [self, peer_mean, peer_high].some(group => Object.values(group).some(value => value !== null));
    return { ...windowFields(tabId, identity.accountId, identity.storeId, 'day', result, text),
      status: hasMetrics ? 'results' : result.hasFields ? 'unrecognized' : 'empty', self, peer_mean, peer_high };
  })));

  server.registerTool('sycm_get_shop_peer_daily_trend', {
    description: '读取本店和平台同行基准在最多 30 个自然日内的支付金额、支付买家和访客趋势。', inputSchema: dailyInput,
    outputSchema: peerTrendOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date }) => pageToolResponse(() => withRegisteredMerchantSession('sycm', tab_id, async (page, tabId, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await readSycmPeerTrend(page, { ...identity, storeId: identity.storeId }, end_date,
      () => requireMerchantSessionIdentity(getPlatform('sycm'), page, tabId, identity, stored));
    if ([result.latest, result.requestedEnd, ...result.points.map(row => row.date)].some(value => text(value) !== value)) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    const rows = result.points.map(row => ({ date: row.date, self: projectMetrics(sycmPeerTrendMetrics, row.self, text),
      peer_mean: projectMetrics(sycmPeerTrendMetrics, row.peerMean, text), peer_high: projectMetrics(sycmPeerTrendMetrics, row.peerHigh, text) }));
    const hasMetrics = rows.some(({ self, peer_mean, peer_high }) => [self, peer_mean, peer_high].some(group => Object.values(group).some(value => value !== null)));
    return { platform: 'sycm', tab_id: tabId, account_id: identity.accountId, store_id: identity.storeId, timezone: 'Asia/Shanghai',
      status: hasMetrics ? 'results' : rows.length ? 'unrecognized' : 'empty', latest_available_date: result.latest,
      requested_end_date: result.requestedEnd, start_date: rows[0]?.date ?? null, end_date: rows.at(-1)?.date ?? null, rows };
  })));
}

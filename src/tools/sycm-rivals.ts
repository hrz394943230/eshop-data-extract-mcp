import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { sycmTrendLimit } from '../cdp/sycm-native.js';
import type { SycmMarketStore } from '../cdp/sycm-market.js';
import { readSycmLossItems, readSycmLossTargets, readSycmMonitoredShops, readSycmRivalActivity, readSycmRivalMetrics,
  readSycmRivalPerformance, readSycmRivalTopItems, readSycmRivalTrend, sycmRivalMetrics, type SycmRivalMetric } from '../cdp/sycm-rivals.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { getPlatform } from '../cookie/platform-registry.js';
import { requireMerchantSessionIdentity } from '../cookie/platforms/merchant-report.js';
import { pageToolResponse } from './browser-page.js';
import { day, dailyInput, fieldValue, identity, idSchema, listFields, listStatus, marketPageOutput, pageInput,
  pageLimit, pageNumber, periodInput, safeValue, windowFields, windowOutput } from './sycm-native.js';

const shopName = z.string().trim().min(1).max(180);
const isTmall = z.boolean().nullable();
const names = z.array(shopName).min(1).max(2).refine(items => new Set(items).size === items.length);
const metricKeys = Object.keys(sycmRivalMetrics) as SycmRivalMetric[];
const metric = z.enum(metricKeys);
const metricValues = z.strictObject(Object.fromEntries(metricKeys.map(key => [key, fieldValue])) as Record<SycmRivalMetric, typeof fieldValue>);
const topMetric = z.enum(['paid_buyers', 'visitor_count']);
const limit = z.number().int().min(1).max(50);
const pageQuery = periodInput.extend({ page: pageNumber.default(1), page_size: pageLimit.default(20) });
const rivalInput = periodInput.extend({ shop_name: shopName });
const comparisonInput = periodInput.extend({ shop_names: names });
const comparisonTrendInput = dailyInput.extend({ shop_names: names, metric: metric.default('visitor_count') });
const rivalWindow = windowOutput.extend({ status: listStatus, market_version: z.literal('free') });
const rivalPaging = rivalWindow.extend({ page: pageNumber, page_size: pageLimit, total: z.string().regex(/^\d{1,48}$/).nullable(),
  has_next: z.boolean().nullable(), truncated: z.boolean() });
const monitorOutput = identity.extend({ status: listStatus, market_version: z.literal('free'), truncated: z.boolean(),
  rows: z.array(z.strictObject({ shop_name: shopName, is_tmall: isTmall })).max(200),
});
const performanceOutput = rivalPaging.extend({ rows: z.array(z.strictObject({ shop_name: shopName, is_tmall: isTmall,
  paid_buyer_index: fieldValue, paid_buyer_index_change: fieldValue, visitor_index: fieldValue, visitor_index_change: fieldValue,
  tags: z.array(z.string().max(80)).max(20),
})).max(100) });
const comparisonOutput = rivalWindow.extend({ self: metricValues, rivals: z.array(z.strictObject({ shop_name: shopName,
  metrics: metricValues })).min(1).max(2) });
const comparisonTrendOutput = rivalWindow.extend({ period: z.literal('recent30'), metric,
  rows: z.array(z.strictObject({ date: day, self: fieldValue, rivals: z.array(z.strictObject({ shop_name: shopName,
    value: fieldValue })).min(1).max(2),
  })).max(sycmTrendLimit) });
const topOutput = rivalWindow.extend({ shop_name: shopName, sort_by: topMetric, limit, truncated: z.boolean(),
  rows: z.array(z.strictObject({ item_id: idSchema, item_name: z.string().max(300).nullable(), value: fieldValue, change: fieldValue })).max(50),
});
const activityOutput = rivalWindow.extend({ shop_name: shopName, activity: z.string().max(500).nullable() });
const lossItemsOutput = marketPageOutput.extend({ rows: z.array(z.strictObject({ item_id: idSchema, item_name: z.string().max(300).nullable(),
  lost_paid_amount: fieldValue, lost_buyers: fieldValue, loss_rate: fieldValue, lost_collectors: fieldValue, lost_cart_people: fieldValue,
  destination_items: fieldValue, destination_shops: fieldValue,
})).max(100) });
const lossTargetsOutput = rivalWindow.extend({ period: z.literal('day'), main_category: z.string().max(160).nullable(), truncated: z.boolean(),
  items: z.array(z.strictObject({ item_id: idSchema, item_name: z.string().max(300).nullable(), loss_index: fieldValue })).max(5),
  shops: z.array(z.strictObject({ shop_name: shopName, is_tmall: isTmall, loss_index: fieldValue })).max(5),
});

type MarketSession = { page: PageProbe; tabId: string; store: SycmMarketStore; text: (value: string) => string; checkCookies: () => Promise<void> };

function readInSycm<T extends Record<string, unknown>>(tabId: string | undefined, read: (session: MarketSession) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantSession('sycm', tabId, async (page, selectedTab, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const store = { ...identity, storeId: identity.storeId };
    const { text } = createReportSanitizer(stored.redactionCookies);
    const checkCookies = () => requireMerchantSessionIdentity(getPlatform('sycm'), page, selectedTab, identity, stored);
    return read({ page, tabId: selectedTab, store, text, checkCookies });
  }));
}

function safeMetrics(metrics: Record<SycmRivalMetric, string | null>, text: MarketSession['text']) {
  return Object.fromEntries(metricKeys.map(key => [key, safeValue(metrics[key], text)]));
}

export function registerSycmRivalTools(server: McpServer): void {
  server.registerTool('sycm_list_monitored_market_shops', {
    description: '列出当前店铺已经在生意参谋市场中设为监控的竞店。', inputSchema: pageInput,
    outputSchema: monitorOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => readInSycm(tab_id, async ({ page, tabId, store, text }) => {
    const result = await readSycmMonitoredShops(page, store);
    const rows = result.rows.flatMap(row => text(row.name) === row.name && text(row.key) === row.key
      ? [{ shop_name: row.name, is_tmall: row.is_tmall }] : []);
    return { platform: 'sycm', tab_id: tabId, account_id: store.accountId, store_id: store.storeId, timezone: 'Asia/Shanghai',
      market_version: 'free', status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
      truncated: rows.length !== result.rawCount, rows };
  }));

  server.registerTool('sycm_list_monitored_shop_performance', {
    description: '分页读取生意参谋市场中的竞店访客和支付买家指数。', inputSchema: pageQuery,
    outputSchema: performanceOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, page: pageIndex, page_size }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmRivalPerformance(page, store, { period, endDate: end_date }, { page: pageIndex, pageSize: page_size }, checkCookies);
    const rows = result.rows.flatMap(row => text(row.name) === row.name ? [{ shop_name: row.name, is_tmall: row.is_tmall,
      paid_buyer_index: safeValue(row.paid_buyer_index, text), paid_buyer_index_change: safeValue(row.paid_buyer_index_change, text),
      visitor_index: safeValue(row.visitor_index, text), visitor_index_change: safeValue(row.visitor_index_change, text),
      tags: row.tags.filter(tag => text(tag) === tag),
    }] : []);
    return { ...windowFields(tabId, store.accountId, store.storeId, period, result, text), market_version: 'free',
      ...listFields(rows, result.rawCount, result.total, pageIndex, page_size, text) };
  }));

  server.registerTool('sycm_compare_monitored_shop_metrics', {
    description: '对比本店和一至两家已监控竞店在指定周期的经营指标。', inputSchema: comparisonInput,
    outputSchema: comparisonOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, shop_names }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmRivalMetrics(page, store, { period, endDate: end_date }, shop_names, text, checkCookies);
    const self = safeMetrics(result.self, text);
    const rivals = result.rivals.map((row, index) => ({ shop_name: shop_names[index], metrics: safeMetrics(row, text) }));
    const hasMetrics = [self, ...rivals.map(row => row.metrics)].some(row => Object.values(row).some(value => value !== null));
    return { ...windowFields(tabId, store.accountId, store.storeId, period, result, text), market_version: 'free',
      status: hasMetrics ? 'results' : result.hasFields ? 'unrecognized' : 'empty', self, rivals };
  }));

  server.registerTool('sycm_compare_monitored_shop_daily_trend', {
    description: '对比本店和一至两家已监控竞店近 30 日的某项经营指标走势。', inputSchema: comparisonTrendInput,
    outputSchema: comparisonTrendOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date, shop_names, metric }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmRivalTrend(page, store, { period: 'recent30', endDate: end_date }, shop_names, metric, text, checkCookies);
    if (result.points.some(point => text(point.date) !== point.date)) throw new CdpPageError('PAGE_READ_FAILED');
    const rows = result.points.map(point => ({ date: point.date, self: safeValue(point.self, text),
      rivals: point.rivals.map((value, index) => ({ shop_name: shop_names[index], value: safeValue(value, text) })),
    }));
    const available = rows.some(row => row.self !== null || row.rivals.some(item => item.value !== null));
    return { ...windowFields(tabId, store.accountId, store.storeId, 'recent30', result, text), market_version: 'free', metric,
      status: available ? 'results' : rows.length ? 'unrecognized' : 'empty', rows };
  }));

  server.registerTool('sycm_list_monitored_shop_top_items', {
    description: '读取当前店铺监控范围内某家竞店的热门商品。',
    inputSchema: rivalInput.extend({ sort_by: topMetric.default('paid_buyers'), limit: limit.default(20) }),
    outputSchema: topOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, shop_name, sort_by, limit }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmRivalTopItems(page, store, { period, endDate: end_date }, shop_name, sort_by, text, checkCookies);
    const rows = result.rows.flatMap(row => text(row.item_id) === row.item_id ? [{ item_id: row.item_id,
      item_name: safeValue(row.item_name, text), value: safeValue(row.value, text), change: safeValue(row.change, text),
    }] : []).slice(0, limit);
    return { ...windowFields(tabId, store.accountId, store.storeId, period, result, text), market_version: 'free', shop_name, sort_by, limit,
      status: rows.length ? 'results' : result.rawCount ? 'unrecognized' : 'empty', truncated: rows.length !== result.rawCount, rows };
  }));

  server.registerTool('sycm_get_monitored_shop_activity', {
    description: '读取生意参谋当前已监控竞店的经营动态摘要。', inputSchema: rivalInput,
    outputSchema: activityOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, shop_name }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmRivalActivity(page, store, { period, endDate: end_date }, shop_name, text, checkCookies);
    const activity = result.activity !== null && !/https?:\/\/|<[!/a-z][^>]*>/i.test(result.activity) ? safeValue(result.activity, text) : null;
    return { ...windowFields(tabId, store.accountId, store.storeId, period, result, text), market_version: 'free', shop_name,
      status: activity !== null ? 'results' : result.hasInfo ? 'unrecognized' : 'empty', activity };
  }));

  server.registerTool('sycm_list_competitor_loss_items', {
    description: '分页读取当前店铺授权类目下流失到竞品的本店商品和购买指标。',
    inputSchema: pageQuery.extend({ category_id: idSchema }), outputSchema: lossItemsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, period, end_date, category_id, page: pageIndex, page_size }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmLossItems(page, store, { period, endDate: end_date }, category_id,
      { page: pageIndex, pageSize: page_size }, text, checkCookies);
    const rows = result.rows.flatMap(row => text(row.item_id) === row.item_id ? [{ item_id: row.item_id,
      item_name: safeValue(row.item_name, text), lost_paid_amount: safeValue(row.lost_paid_amount, text), lost_buyers: safeValue(row.lost_buyers, text),
      loss_rate: safeValue(row.loss_rate, text), lost_collectors: safeValue(row.lost_collectors, text),
      lost_cart_people: safeValue(row.lost_cart_people, text), destination_items: safeValue(row.destination_items, text),
      destination_shops: safeValue(row.destination_shops, text),
    }] : []);
    return { ...windowFields(tabId, store.accountId, store.storeId, period, result, text), market_version: 'free', category_id,
      category_name: result.categoryName, ...listFields(rows, result.rawCount, result.total, pageIndex, page_size, text) };
  }));

  server.registerTool('sycm_get_competitor_loss_targets', {
    description: '读取当前店铺某日主营类目的主要流失商品去向和流失店铺去向。', inputSchema: dailyInput,
    outputSchema: lossTargetsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, end_date }) => readInSycm(tab_id, async ({ page, tabId, store, text, checkCookies }) => {
    const result = await readSycmLossTargets(page, store, end_date, checkCookies);
    const items = result.items.flatMap(row => text(row.item_id) === row.item_id ? [{ item_id: row.item_id,
      item_name: safeValue(row.item_name, text), loss_index: safeValue(row.loss_index, text),
    }] : []);
    const shops = result.shops.flatMap(row => text(row.shop_name) === row.shop_name ? [{ shop_name: row.shop_name,
      is_tmall: row.is_tmall, loss_index: safeValue(row.loss_index, text),
    }] : []);
    const returned = items.length + shops.length;
    return { ...windowFields(tabId, store.accountId, store.storeId, 'day', result, text), market_version: 'free',
      main_category: safeValue(result.mainCategory, text), status: returned ? 'results' : result.rawCount ? 'unrecognized' : 'empty',
      truncated: returned !== result.rawCount, items, shops };
  }));
}

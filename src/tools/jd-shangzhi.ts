import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getShangzhiSourceDetailContext, listShangzhiSourceDetails, shangzhiDetailContext, shangzhiDetailDimension,
  shangzhiProductGroup } from '../cdp/jd-shangzhi-detail.js';
import { isShangzhiFlow, isShangzhiPromotion, isShangzhiSource, isShangzhiSourceDetail, isShangzhiTrade, listShangzhiPromotions,
  readShangzhiFlow, readShangzhiPromotion, readShangzhiTrade, shangzhiContext, shangzhiMetricCodes, shangzhiMetricUnits,
  shangzhiPromotionMetricCodes, shangzhiRoles, shangzhiTradeMetricCodes } from '../cdp/jd-shangzhi.js';
import { getShangzhiSourceTrend, listShangzhiSourceChannels, listShangzhiTrafficSources, shangzhiSourceId, sourceMetricCodes } from '../cdp/jd-shangzhi-source.js';
import type { PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'jd_shangzhi';
const inputSchema = z.strictObject({ tab_id: z.string().min(1).max(128).optional() });
const identity = { platform: z.literal(platform), tab_id: z.string(), account_id: z.string(), role: z.enum(shangzhiRoles),
  business_id: z.string().nullable(), shop_id: z.string().nullable() };
const value = z.string().nullable();
const filterScalar = z.union([z.string(), z.boolean(), z.null()]);
const filterValue = z.union([filterScalar, z.array(filterScalar)]);
const scope = { ...identity, date_type: z.string(), start_label: z.string(), end_label: z.string(), compare_type: value,
  compare_start_label: value, compare_end_label: value, interval: value, realtime: z.boolean(), timezone: z.literal('Asia/Shanghai'),
  filters: z.record(z.string(), filterValue),
  status: z.enum(['results', 'empty', 'partial']) };
const metric = z.strictObject({ code: z.enum(shangzhiMetricCodes), label: z.string(), unit: z.enum(shangzhiMetricUnits),
  value, compare_value: value, change_ratio: value });
const sourceMetric = metric.extend({ code: z.enum(sourceMetricCodes) });
const tradeMetric = metric.extend({ code: z.enum(shangzhiTradeMetricCodes) });
const promotionMetric = z.strictObject({ code: z.enum(shangzhiPromotionMetricCodes), label: z.string(),
  unit: z.enum(shangzhiMetricUnits), value });
const promotionScope = { ...identity, promotion_id: z.string(), range_code: z.string(), name: value, range_name: value,
  range_start_at_text: value, range_end_at_text: value, timezone: z.literal('Asia/Shanghai'),
  status: z.enum(['results', 'empty', 'partial']) };
const tab_id = z.string().min(1).max(128).optional();
const sourceView = z.enum(['last_field', 'material']);
const id = z.string().regex(shangzhiSourceId);
const sourcePath = z.array(id).min(1).max(4);
const channel = z.strictObject({ path: sourcePath, name: value, has_children: z.boolean() });
const pagination = { page: z.number().int().min(1).max(1000), page_size: z.number().int().min(1).max(100) };
const pagedInput = { tab_id, page: pagination.page.optional(), page_size: pagination.page_size.optional() };
const detailOutput = z.strictObject({ ...scope, ...shangzhiDetailContext.shape, ...pagination,
  group_field: z.enum([...shangzhiDetailDimension.options, 'spu_id']), parent_spu_id: id.nullable(),
  upstream_limit: z.union([z.literal(100), z.literal(1000)]), search_terms: z.array(z.string()),
  sort: z.strictObject({ metric: z.enum(sourceMetricCodes), direction: z.enum(['asc', 'desc']) }).nullable(),
  matched_rows: z.number().int().min(0), has_next: z.boolean(), limit_reached: z.boolean(),
  rows: z.array(z.strictObject({ key: z.string(), name: value, sku_id: id.nullable(), spu_id: id.nullable(),
    product_url: value, metrics: z.array(sourceMetric) })) });
const annotations = { readOnlyHint: true };

function flow(tabId: string | undefined, mode: 'overview' | 'trend') {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, tab_id, identity, stored) => {
    const result = await readShangzhiFlow(page, identity, mode, createReportSanitizer(stored.cookies).text);
    const { totals, rows, ...context } = result;
    return { platform, tab_id, ...shangzhiContext(identity), ...context, ...(mode === 'overview' ? { totals } : { rows }) };
  }, isShangzhiFlow));
}

function source<T extends object>(tabId: string | undefined, read: (page: PageProbe, clean: (value: string) => string) => Promise<T>,
  acceptsPage = isShangzhiSource) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, tab_id, current, stored) => ({
    platform, tab_id, ...shangzhiContext(current), ...await read(page, createReportSanitizer(stored.cookies).text),
  }), acceptsPage));
}

export function registerJdShangzhiTools(server: McpServer): void {
  server.registerTool('jd_shangzhi_get_account_context', {
    description: '核对新版商智流量、交易概况和大促作战室当前选中的账号、身份类型、业务主体和店铺。',
    inputSchema, outputSchema: z.strictObject(identity), annotations,
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (_page, selected, current) => ({
    platform, tab_id: selected, ...shangzhiContext(current),
  }), url => isShangzhiFlow(url) || isShangzhiSource(url) || isShangzhiSourceDetail(url) || isShangzhiPromotion(url) || isShangzhiTrade(url))));

  server.registerTool('jd_shangzhi_list_promotions', {
    description: '读取新版商智大促作战室向当前商家身份开放的活动、起止时间与可选统计区间。',
    inputSchema, outputSchema: z.strictObject({ ...identity, status: z.enum(['results', 'empty', 'partial']),
      activities: z.array(z.strictObject({ promotion_id: z.string(), name: value, start_at_text: value, end_at_text: value,
        current: z.boolean().nullable(), ranges: z.array(z.strictObject({ code: z.string(), name: value })).max(60) })).max(200) }), annotations,
  }, ({ tab_id }) => source(tab_id, listShangzhiPromotions, isShangzhiPromotion));

  server.registerTool('jd_shangzhi_get_promotion_overview', {
    description: '读取新版商智大促作战室当前选中的活动和统计区间的成交、访客及浏览汇总。',
    inputSchema, outputSchema: z.strictObject({ ...promotionScope, totals: z.array(promotionMetric) }), annotations,
  }, ({ tab_id }) => source(tab_id, async (page, clean) => {
    const { totals, rows: _rows, time_granularity: _granularity, ...context } = await readShangzhiPromotion(page, 'overview', clean);
    return { ...context, totals };
  }, isShangzhiPromotion));

  server.registerTool('jd_shangzhi_get_promotion_trend', {
    description: '读取新版商智大促作战室当前活动和统计区间的趋势。按天累计使用本地小时，其他区间保留平台时间标签。',
    inputSchema, outputSchema: z.strictObject({ ...promotionScope, time_granularity: z.enum(['hour', 'platform']),
      rows: z.array(z.strictObject({ time: z.string(), metrics: z.array(promotionMetric) })) }), annotations,
  }, ({ tab_id }) => source(tab_id, async (page, clean) => {
    const { rows, totals: _totals, ...context } = await readShangzhiPromotion(page, 'trend', clean);
    return { ...context, rows };
  }, isShangzhiPromotion));

  server.registerTool('jd_shangzhi_get_trade_overview', {
    description: '读取新版商智交易概况当前日期、筛选和指标的汇总值。成交单量按子单统计，成交件数按商品件数统计。',
    inputSchema, outputSchema: z.strictObject({ ...scope, totals: z.array(tradeMetric) }), annotations,
  }, ({ tab_id }) => source(tab_id, async (page, clean) => {
    const { totals, rows: _rows, trendType: _trendType, ...context } = await readShangzhiTrade(page, 'overview', clean);
    return { ...context, totals };
  }, isShangzhiTrade));

  server.registerTool('jd_shangzhi_get_trade_trend', {
    description: '按新版商智交易概况当前趋势的时间范围、筛选、指标和分时或累计方式读取数据。',
    inputSchema, outputSchema: z.strictObject({ ...scope, trend_type: z.enum(['segment', 'aggregate']),
      rows: z.array(z.strictObject({ time: z.string(), metrics: z.array(tradeMetric) })) }), annotations,
  }, ({ tab_id }) => source(tab_id, async (page, clean) => {
    const { rows, totals: _totals, trendType, ...context } = await readShangzhiTrade(page, 'trend', clean);
    return { ...context, trend_type: trendType, rows };
  }, isShangzhiTrade));

  server.registerTool('jd_shangzhi_get_traffic_overview', {
    description: '按新版商智流量概况当前筛选读取访客、浏览、加购和成交汇总。',
    inputSchema, outputSchema: z.strictObject({ ...scope, totals: z.array(metric) }), annotations,
  }, ({ tab_id }) => flow(tab_id, 'overview'));

  server.registerTool('jd_shangzhi_get_traffic_trend', {
    description: '按新版商智流量概况当前筛选读取官网分段趋势及对照周期，使用趋势控件对应的查询范围。',
    inputSchema, outputSchema: z.strictObject({ ...scope, rows: z.array(z.strictObject({ time: z.string(), metrics: z.array(metric) })) }), annotations,
  }, ({ tab_id }) => flow(tab_id, 'trend'));

  server.registerTool('jd_shangzhi_list_source_channels', {
    description: '读取新版商智流量来源的场域渠道目录，返回可用于下钻或趋势查询的完整渠道路径。',
    inputSchema, outputSchema: z.strictObject({ ...identity, channels: z.array(channel) }), annotations,
  }, ({ tab_id }) => source(tab_id, listShangzhiSourceChannels));

  server.registerTool('jd_shangzhi_list_traffic_sources', {
    description: '在新版商智流量来源中按当前时间与筛选读取场域或素材来源的归因指标。可用上级场域路径读取下一级。',
    inputSchema: z.strictObject({ tab_id, view: sourceView.optional(), parent_path: z.array(id).max(3).optional() }),
    outputSchema: z.strictObject({ ...scope, view: sourceView, parent_path: z.array(id).max(3), page_size: z.literal(100),
      limit_reached: z.boolean(), rows: z.array(channel.extend({ has_children: z.boolean().nullable(), metrics: z.array(sourceMetric) })) }), annotations,
  }, ({ tab_id, view = 'last_field', parent_path = [] }) => source(tab_id, (page, clean) => listShangzhiTrafficSources(page, view, parent_path, clean)));

  server.registerTool('jd_shangzhi_get_source_trend', {
    description: '读取指定场域路径或素材来源的分段归因趋势。实时选一个指标，离线最多选两个，默认引入商详访客数。',
    inputSchema: z.strictObject({ tab_id, view: sourceView.optional(), source_path: sourcePath,
      metrics: z.array(z.enum(sourceMetricCodes)).min(1).max(2).optional() }),
    outputSchema: z.strictObject({ ...scope, view: sourceView, source_path: sourcePath, name: value,
      rows: z.array(z.strictObject({ time: z.string(), metrics: z.array(sourceMetric) })) }), annotations,
  }, ({ tab_id, view = 'last_field', source_path, metrics = ['introduced_visitors'] }) =>
    source(tab_id, (page, clean) => getShangzhiSourceTrend(page, view, source_path, metrics, clean)));

  server.registerTool('jd_shangzhi_get_source_detail_context', {
    description: '读取新版商智来源详情当前选中的场域路径或素材，以及可读的明细维度、推荐场景和商品分组。',
    inputSchema, outputSchema: z.strictObject({ ...identity, ...shangzhiDetailContext.shape }), annotations,
  }, ({ tab_id }) => source(tab_id, getShangzhiSourceDetailContext, isShangzhiSourceDetail));

  server.registerTool('jd_shangzhi_list_source_detail', {
    description: '按新版商智来源详情的当前日期、筛选和搜索，读取场域下的搜索词、页面、推广资源或推荐 SKU 归因指标。',
    inputSchema: z.strictObject(pagedInput), outputSchema: detailOutput, annotations,
  }, ({ tab_id, page = 1, page_size = 20 }) => source(tab_id, (probe, clean) =>
    listShangzhiSourceDetails(probe, 'source', { page, pageSize: page_size }, clean), isShangzhiSourceDetail));

  server.registerTool('jd_shangzhi_list_source_products', {
    description: '按新版商智来源详情的当前日期和筛选读取场域或素材的商品归因效果，支持 SPU、SKU 及当前报表已加载 SPU 的 SKU 展开。',
    inputSchema: z.strictObject({ ...pagedInput, group_by: shangzhiProductGroup.optional(), spu_id: id.optional() }),
    outputSchema: detailOutput, annotations,
  }, ({ tab_id, page = 1, page_size = 20, group_by, spu_id }) => source(tab_id, (probe, clean) =>
    listShangzhiSourceDetails(probe, 'products', { page, pageSize: page_size, group: group_by, spuId: spu_id }, clean), isShangzhiSourceDetail));
}

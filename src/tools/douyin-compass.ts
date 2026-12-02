import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  compassIdentifier, isCompassActivityPage, isCompassLiveOverviewPage, isCompassProductDetailPage, isCompassProductListPage, isCompassProductRankPage,
  isCompassProductTrafficPage, isCompassShopHomePage, isCompassVideoListPage,
  readCompassActivities, readCompassActivityOverview,
} from '../cdp/douyin-compass.js';
import { compassRankingBoards, compassRankingMetrics, readCompassProductRanking } from '../cdp/douyin-product-ranking.js';
import {
  compassMetricCode, compassMetricUnits, compassOperateTypes, compassReportPresets, compassTrafficSources, compassTrafficSplits,
  compassTrafficDrilldownSources, compassTrafficDeliveryPeriods, compassTrafficFilterId,
  compassProductSales, compassProductContent, compassProductTerminals, compassLiveAccountTypes, compassLivePageSizes, compassLiveStates,
  compassProductStates,
  compassProductSalesGroups, compassProductSalesPageSizes, listCompassProductSalesBreakdown,
  compassVideoViews, compassVideoRanges, compassVideoCarts, compassVideoAds,
  listCompassCurrentLiveRooms, listCompassLiveAuthors, listCompassLiveRoomReports, listCompassProducts, listCompassShortVideos,
  listCompassTrafficConversionFilters, listCompassTrafficConversionProducts,
  readCompassLiveAccountDistribution, readCompassLiveOverview, readCompassLiveOverviewTrend, readCompassRecentLiveRoom,
  readCompassProductCore, readCompassProductDetails, readCompassProductSkuTrend,
  readCompassProductTraffic, readCompassProductTrafficTrend, readCompassShopTransactions, readCompassTrafficSourceDetail,
  readCompassTrafficSourceFunnel, readCompassTrafficLossCategories, readCompassTrafficLossProducts, readCompassTrafficLossSummary,
} from '../cdp/douyin-shop-reports.js';
import type { PageProbe } from '../cdp/page-session.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'douyin_compass';
const tabId = z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的罗盘标签 ID');
const activityId = z.string().regex(compassIdentifier).describe('从 douyin_compass_list_activities 获取的活动 ID');
const activityFields = {
  activity_id: activityId,
  activity_name: z.string().nullable(),
  start_at: z.iso.datetime().nullable(),
  end_at: z.iso.datetime().nullable(),
};
const scopeFields = { platform: z.literal(platform), tab_id: z.string(), shop_id: z.string().regex(compassIdentifier) };
const metric = z.int().nonnegative().nullable();
const rankColumn = z.enum(compassRankingMetrics);
const displayText = z.string().nullable();
const reportDate = z.iso.date().refine(date => !date.startsWith('0000-'));
const periodFields = {
  tab_id: tabId,
  period: z.enum(compassReportPresets).optional().describe('相对统计周期，省略时为最近有数据的一天'),
  start_date: reportDate.optional().describe('明确起始日，与 end_date 同传，使用北京时间'),
  end_date: reportDate.optional().describe('明确结束日，与 start_date 同传，使用北京时间'),
};
function validPeriod(args: { period?: string; start_date?: string; end_date?: string }) {
  const { start_date, end_date, period } = args;
  return (!start_date && !end_date) || (start_date !== undefined && end_date !== undefined && !period && start_date <= end_date);
}
const periodError = 'start_date 和 end_date 须成对提供且按升序排列，与 period 不能同时使用';
const reportFields = {
  ...scopeFields, status: z.enum(['results', 'empty']), start_date: z.iso.date(), end_date: z.iso.date(),
  latest_available_date: z.iso.date(), timezone: z.literal('Asia/Shanghai'),
  period_type: z.enum([...compassReportPresets, 'day', 'custom']),
};
const metricCode = z.string().regex(compassMetricCode);
const valueFields = { unit: z.enum(compassMetricUnits).nullable(), value: z.number().nullable(), value_text: displayText };
const indicatorFields = { code: metricCode, label: z.string() };
const reportMetric = z.strictObject({ ...indicatorFields, ...valueFields });
const reportMetrics = z.array(reportMetric);
const trafficSource = z.enum(compassTrafficSources);
const trafficSplit = z.enum(compassTrafficSplits);
const trafficDeliveryPeriod = z.enum(compassTrafficDeliveryPeriods);
const trafficFilterId = z.string().regex(compassTrafficFilterId);
const trafficSortDirection = z.enum(['ascending', 'descending']);
const trafficSort = z.strictObject({ metric: metricCode, direction: trafficSortDirection }).nullable();
const trafficPage = z.int().min(1).max(10_000);
const paginationFields = { page: trafficPage, total_rows: z.int().nonnegative().nullable(), has_next: z.boolean().nullable() };
const trafficPagination = z.strictObject({ ...paginationFields, page_size: z.literal(5) });
const entityId = z.string().regex(compassIdentifier);
const trafficProduct = z.strictObject({ id: entityId.nullable(), title: displayText, price_fen: z.int().nullable(), price_text: displayText });
const livePageSize = z.literal(compassLivePageSizes);
const mediaAuthor = z.strictObject({ id: entityId.nullable(), display_id: displayText, nickname: displayText }).nullable();
const liveRoom = z.strictObject({ id: entityId, author: mediaAuthor, start_at: z.iso.datetime().nullable(), metrics: reportMetrics.max(3) });
const liveScope = { ...scopeFields, status: z.enum(['results', 'empty']) };
const historicalLiveRoom = liveRoom.extend({ title: displayText, state: z.enum(compassLiveStates).nullable(),
  end_at: z.iso.datetime().nullable(), duration_seconds: metric });
const liveAccountType = z.enum(compassLiveAccountTypes);
const liveHistoryInput = { ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期默认 last_7_days'),
  account_type: liveAccountType.optional().describe('直播账号类型，默认 all'),
  author_id: entityId.optional().describe('罗盘直播账号目录中的后台 ID'),
};
const liveHistoryOutput = { ...reportFields, account_type: liveAccountType, author_id: entityId.nullable() };
const detailProductId = entityId.optional().describe('罗盘当前商品详情页的商品 ID，默认沿用当前页');
const detailMetricCodes = z.array(metricCode).min(1).max(20).refine(codes => new Set(codes).size === codes.length, '指标不能重复').optional();
const productSalesPageSize = z.literal(compassProductSalesPageSizes);
const trafficSourceInputs = {
  ...periodFields,
  source: trafficSource.optional().describe('流量来源视图，默认 all'),
  split: trafficSplit.optional().describe('仅适用于自营商品卡，默认 promotion'),
};
const trafficSourceOutputs = { ...reportFields, source: trafficSource, split: trafficSplit.nullable() };

function readShopReport<T extends object>(tab_id: string | undefined, acceptsPage: (url: URL) => boolean,
  read: (page: PageProbe, shopId: string, cleanText: (text: string) => string) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.cookies);
    const result = await read(page, identity.storeId, text);
    return { platform, tab_id: selectedTab, shop_id: identity.storeId, ...result };
  }, acceptsPage));
}

export function registerDouyinCompassTools(server: McpServer): void {
  server.registerTool('douyin_compass_get_product_details', {
    description: '读取罗盘当前商品详情的标题、状态、类目、上架时间和封面。',
    inputSchema: z.strictObject({ tab_id: tabId, product_id: detailProductId }),
    outputSchema: z.strictObject({ ...scopeFields, status: z.enum(['results', 'empty']), product_id: entityId,
      product: z.strictObject({ title: displayText, state: z.enum(compassProductStates).nullable(), category_path: z.array(z.string()).max(20),
        first_listed_at_text: displayText, cover_url: z.url().nullable(),
      }).nullable(),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductDetailPage,
    (page, shopId, clean) => readCompassProductDetails(page, shopId, clean, args.product_id)));

  server.registerTool('douyin_compass_get_product_core_metrics', {
    description: '读取罗盘当前商品详情的核心指标、上周期对照和平台提供的同行参考。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期，默认 last_7_days'),
      product_id: detailProductId, content: z.enum(compassProductContent).optional().describe('内容载体，默认 all'),
      terminal: z.enum(compassProductTerminals).optional().describe('终端，默认 all，与非 all 的 content 二选一'),
      metric_codes: detailMetricCodes.describe('店铺已配置且适用的指标编码，默认沿用平台配置'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, product_id: entityId, content: z.enum(compassProductContent),
      terminal: z.enum(compassProductTerminals), metrics: z.array(reportMetric.extend({
        change_from_previous: z.strictObject(valueFields).nullable(), peer_benchmark: z.strictObject(valueFields).nullable(),
      })).max(80),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductDetailPage,
    (page, shopId, clean) => readCompassProductCore(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_sales_breakdown', {
    description: '分页读取当前罗盘商品的 SKU 或渠道销售数据、占比和平台显示的达人。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期，默认 last_7_days'),
      product_id: detailProductId, content: z.enum(compassProductContent).optional().describe('内容载体，默认 all'),
      group: z.enum(compassProductSalesGroups).optional().describe('按 SKU 或渠道分组，默认 sku'),
      metric_codes: detailMetricCodes.describe('销售明细所选指标编码，默认沿用该表配置'),
      page: trafficPage.optional().describe('页码，默认 1'), page_size: productSalesPageSize.optional().describe('每页条数，默认 10'),
      sort_metric: metricCode.optional().describe('默认所选首项指标编码'), sort_direction: trafficSortDirection.optional().describe('默认降序'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, product_id: entityId, content: z.enum(compassProductContent), terminal: z.literal('all'),
      group: z.enum(compassProductSalesGroups), sort: trafficSort, pagination: z.strictObject({ ...paginationFields, page_size: productSalesPageSize }),
      rows: z.array(z.strictObject({ id: entityId, name: displayText, channel_type: z.int().nullable(),
        authors: z.array(z.strictObject({ id: entityId.nullable(), nickname: displayText })).max(100),
        metrics: z.array(reportMetric.extend({ share: z.strictObject(valueFields).nullable() })).max(80),
      })).max(50),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductDetailPage,
    (page, shopId, clean) => listCompassProductSalesBreakdown(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_product_sku_trend', {
    description: '读取当前罗盘商品下一个 SKU 的销售趋势，支持同图显示第二个指标。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期，默认 last_7_days'),
      product_id: detailProductId, content: z.enum(compassProductContent).optional().describe('内容载体，默认 all'),
      sku_id: entityId.describe('从当前商品销售明细取得的 SKU ID'),
      metric_codes: z.array(metricCode).min(1).max(2).refine(codes => new Set(codes).size === codes.length, '指标不能重复')
        .optional().describe('默认为销售明细原生指标首项'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, product_id: entityId, sku_id: entityId, content: z.enum(compassProductContent),
      terminal: z.literal('all'), metric_codes: z.array(metricCode).max(2),
      series: z.array(z.strictObject({ ...indicatorFields, points: z.array(z.strictObject({ label: z.string(), ...valueFields })).max(366) })).max(2),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductDetailPage,
    (page, shopId, clean) => readCompassProductSkuTrend(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_short_videos', {
    description: '分页读取罗盘自营或合作短视频及已配置的曝光、成交和投放指标，支持发布时间、挂车、投放和关键词筛选。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期，默认 last_7_days'),
      view: z.enum(compassVideoViews).optional().describe('自营 self 或合作 partner，默认 self'),
      publication: z.enum(compassVideoRanges).optional().describe('发布时间范围，默认 all'),
      cart: z.enum(compassVideoCarts).optional().describe('挂车或非挂车，默认 cart'),
      ad_type: z.enum(compassVideoAds).optional().describe('投放属性，默认 all'),
      keyword: z.string().trim().min(1).max(100).optional().describe('视频名称、ID 或商品名称'),
      page: trafficPage.optional().describe('页码，默认 1'),
      sort_metric: metricCode.optional().describe('店铺已配置指标编码或发布时间 publish_ts'),
      sort_direction: trafficSortDirection.optional().describe('默认 descending，显式指定时须同时提供 sort_metric'),
    }).refine(validPeriod, periodError)
      .refine(({ sort_direction, sort_metric }) => sort_direction === undefined || sort_metric !== undefined, 'sort_direction 须与 sort_metric 同传'),
    outputSchema: z.strictObject({ ...reportFields, view: z.enum(compassVideoViews), publication: z.enum(compassVideoRanges),
      cart: z.enum(compassVideoCarts), ad_type: z.enum(compassVideoAds), keyword: displayText, sort: trafficSort,
      pagination: z.strictObject({ ...paginationFields, page_size: z.literal(10) }),
      rows: z.array(z.strictObject({ id: entityId, title: displayText, published_at: z.iso.datetime().nullable(), author: mediaAuthor,
        product_id: entityId.nullable(), metrics: reportMetrics,
      })).max(10),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, url => isCompassVideoListPage(url, args.view ?? 'self'),
    (page, shopId, clean) => listCompassShortVideos(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_current_live_rooms', {
    description: '分页读取罗盘直播概览当前正在直播且平台授权可见的房间及核心指标。',
    inputSchema: z.strictObject({ tab_id: tabId, page: trafficPage.optional().describe('页码，默认 1'),
      page_size: livePageSize.optional().describe('原生页大小，默认 8') }),
    outputSchema: z.strictObject({ ...liveScope, pagination: z.strictObject({ ...paginationFields, page_size: livePageSize }),
      rooms: z.array(liveRoom).max(10),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => listCompassCurrentLiveRooms(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_recent_live_room', {
    description: '读取罗盘直播概览的近一场直播，包括房间、主播、时长、用户支付金额及观看次数。',
    inputSchema: z.strictObject({ tab_id: tabId }),
    outputSchema: z.strictObject({ ...liveScope, room: historicalLiveRoom.nullable() }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => readShopReport(tab_id, isCompassLiveOverviewPage, readCompassRecentLiveRoom));

  server.registerTool('douyin_compass_list_live_authors', {
    description: '查询罗盘直播概览授权可见的自营或合作直播账号，返回可用于历史报表的后台 ID。',
    inputSchema: z.strictObject({ tab_id: tabId, account_type: liveAccountType.optional().describe('账号类型，默认 all'),
      keyword: z.string().trim().min(1).max(100).optional().describe('可按抖音号或昵称搜索'),
    }),
    outputSchema: z.strictObject({ ...liveScope, account_type: liveAccountType, keyword: displayText,
      authors: z.array(z.strictObject({ id: entityId, display_id: displayText, nickname: displayText,
        account_type: z.enum(['self', 'partner']).nullable() })).max(250),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => listCompassLiveAuthors(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_live_overview_metrics', {
    description: '读取罗盘直播概览的历史核心指标，可按自营、合作或授权直播账号查询。',
    inputSchema: z.strictObject(liveHistoryInput).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveHistoryOutput, metrics: reportMetrics, trend_metrics: z.array(z.strictObject(indicatorFields)) }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => readCompassLiveOverview(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_live_overview_trend', {
    description: '读取罗盘直播概览某个可用指标的历史趋势，保留平台比较系列和图表横轴。',
    inputSchema: z.strictObject({ ...liveHistoryInput, metric_code: metricCode.optional().describe('直播核心指标的 trend_metrics 编码，默认首项'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveHistoryOutput, metric_code: metricCode.nullable(),
      series: z.array(z.strictObject({ ...indicatorFields, points: z.array(z.strictObject({ label: z.string(), ...valueFields })).max(366) })).max(8),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => readCompassLiveOverviewTrend(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_live_account_distribution', {
    description: '读取罗盘直播概览按自营及合作分组的指标值和占比。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('统计期默认 last_7_days'),
      metric_code: metricCode.optional().describe('直播核心指标的 trend_metrics 编码，默认首项'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveHistoryOutput, metric: z.strictObject(indicatorFields).nullable(),
      groups: z.array(z.strictObject({ account_type: z.enum(['self', 'partner']), ...valueFields,
        share: z.strictObject(valueFields).nullable(), share_source: z.enum(['platform', 'derived']).nullable(),
      })).max(2),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => readCompassLiveAccountDistribution(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_live_room_reports', {
    description: '分页读取罗盘直播历史场次的开播、结束、状态、主播和店铺已配置指标。',
    inputSchema: z.strictObject({ ...liveHistoryInput, page: trafficPage.optional().describe('页码，默认 1'),
      sort_metric: metricCode.optional().describe('可选已配置指标或开播时间 live_start_ts'),
      sort_direction: trafficSortDirection.optional().describe('默认 descending，显式指定时须同时提供 sort_metric'),
    }).refine(validPeriod, periodError)
      .refine(({ sort_direction, sort_metric }) => sort_direction === undefined || sort_metric !== undefined, 'sort_direction 须与 sort_metric 同传'),
    outputSchema: z.strictObject({ ...liveHistoryOutput, sort: trafficSort,
      pagination: z.strictObject({ ...paginationFields, page_size: z.literal(10) }),
      rooms: z.array(historicalLiveRoom.extend({ metrics: reportMetrics })).max(10),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassLiveOverviewPage,
    (page, shopId, clean) => listCompassLiveRoomReports(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_products', {
    description: '分页读取罗盘经营版商品列表及曝光、成交、退款等店铺已配置指标，可按商品名或 ID、销售方式、载体和终端筛选。',
    inputSchema: z.strictObject({ ...periodFields, period: z.enum(compassReportPresets).optional().describe('相对统计期，默认 last_7_days'),
      keyword: z.string().trim().min(1).max(100).optional().describe('商品名称或 ID'),
      sale: z.enum(compassProductSales).optional().describe('销售方式，默认 all'),
      content: z.enum(compassProductContent).optional().describe('内容载体，默认 all'),
      terminal: z.enum(compassProductTerminals).optional().describe('终端，默认 all，与非 all 的 content 二选一'),
      page: trafficPage.optional().describe('页码，默认 1'),
      sort_metric: metricCode.optional().describe('支持当前筛选项的店铺指标编码，默认成交金额指标'),
      sort_direction: trafficSortDirection.optional().describe('默认 descending'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, keyword: displayText, sale: z.enum(compassProductSales),
      content: z.enum(compassProductContent), terminal: z.enum(compassProductTerminals), sort: trafficSort,
      pagination: z.strictObject({ ...paginationFields, page_size: z.literal(10) }),
      rows: z.array(trafficProduct.extend({ seller_shop_id: entityId.nullable(), metrics: reportMetrics })).max(10),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductListPage,
    (page, shopId, clean) => listCompassProducts(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_shop_transactions', {
    description: '读取罗盘经营版首页店铺成交、退款及相关流量指标。支持全店、自营或合作口径。',
    inputSchema: z.strictObject({ ...periodFields, operate_type: z.enum(compassOperateTypes).optional() }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, operate_type: z.enum(compassOperateTypes), metrics: reportMetrics }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassShopHomePage,
    (page, shopId, clean) => readCompassShopTransactions(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_product_traffic', {
    description: '读取罗盘商品流量分析的流量概览，使用当前店铺已配置的指标。',
    inputSchema: z.strictObject(periodFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, metrics: reportMetrics,
      trend_metrics: z.array(z.strictObject(indicatorFields)).describe('本期趋势可选指标目录，沿用平台顺序') }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassProductTraffic(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_product_traffic_trend', {
    description: '读取罗盘商品流量分析中的最多两项有效指标趋势，保留页面横轴标签。',
    inputSchema: z.strictObject({ ...periodFields, metric_codes: z.array(metricCode).min(1).max(2)
      .refine(values => new Set(values).size === values.length, '指标不能重复').optional()
      .describe('同一周期流量概览的 trend_metrics 中的 code，默认使用目录前两项') }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, series: z.array(z.strictObject({ ...indicatorFields,
      points: z.array(z.strictObject({ label: z.string(), ...valueFields })) })).max(2) }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassProductTrafficTrend(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_product_traffic_source_funnel', {
    description: '读取罗盘商品流量来源的曝光、点击和成交漏斗，以及平台提供的转化率。',
    inputSchema: z.strictObject(trafficSourceInputs).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...trafficSourceOutputs, stages: reportMetrics.max(3), conversions: reportMetrics.max(3) }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassTrafficSourceFunnel(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_traffic_sources', {
    description: '读取罗盘商品流量来源明细。支持全部、自营直播、商品卡、短视频和合作达人，保留渠道树、指标及原生分页。',
    inputSchema: z.strictObject({ ...trafficSourceInputs,
      page: trafficPage.optional().describe('自营直播、短视频和合作达人分页，默认 1'),
      sort_metric: metricCode.optional().describe('当前视图支持的指标编码，默认使用店铺配置的首项'),
      sort_direction: trafficSortDirection.optional().describe('排序方向，默认 descending'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...trafficSourceOutputs,
      sort: trafficSort,
      pagination: trafficPagination.nullable(),
      rows: z.array(z.strictObject({ channel_path: z.array(z.string()).max(4), metrics: reportMetrics,
        entity: z.strictObject({ id: entityId.nullable(), title: displayText, time_text: displayText }).nullable(),
      })).max(250),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassTrafficSourceDetail(page, shopId, clean, args)));

  server.registerTool('douyin_compass_get_product_traffic_loss', {
    description: '读取罗盘商品流量去向中的整体流失人数、上周期对照和口径说明。',
    inputSchema: z.strictObject(periodFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, metric: reportMetric.nullable(),
      change_from_previous: z.strictObject(valueFields).nullable(), hint: displayText }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassTrafficLossSummary(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_traffic_loss_categories', {
    description: '读取罗盘商品流量去向报表当前统计期可选的去向类目和上下级关系。',
    inputSchema: z.strictObject(periodFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, categories: z.array(z.strictObject({
      id: entityId, name: z.string(), parent_id: entityId.nullable(),
    })).max(500) }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassTrafficLossCategories(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_traffic_loss_products', {
    description: '读取罗盘商品流量去向的商品列表、流失人数和本店同类目商品。支持按当期可选类目筛选。',
    inputSchema: z.strictObject({ ...periodFields, page: trafficPage.optional().describe('页码，默认 1'),
      category_ids: z.array(entityId).min(1).max(20).refine(ids => new Set(ids).size === ids.length, '类目不可重复').optional()
        .describe('同一统计期的流失去向类目 ID，默认全部'),
      sort_direction: trafficSortDirection.optional().describe('按流失人数排序，默认 descending'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, sort_direction: trafficSortDirection, category_ids: z.array(entityId).max(20),
      pagination: trafficPagination, rows: z.array(z.strictObject({ product: trafficProduct.nullable(),
        loss: reportMetric.nullable(), same_category_products: z.array(trafficProduct).max(5),
      })).max(5),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => readCompassTrafficLossProducts(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_traffic_conversion_filters', {
    description: '查询罗盘商品流量转化可选的直播间、短视频、达人或商品卡渠道。',
    inputSchema: z.strictObject({ ...periodFields, source: z.enum(compassTrafficDrilldownSources),
      delivery_period: z.enum(['all', 'no_delivery']).optional().describe('自营商品卡可选非投放时段，默认 all'),
      keyword: z.string().trim().min(1).max(80).optional().describe('直播间、短视频或达人名称或 ID，自营商品卡省略'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...reportFields, source: trafficSource, delivery_period: trafficDeliveryPeriod,
      filters: z.array(z.strictObject({ id: trafficFilterId, label: z.string(), detail: displayText })).max(200),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => listCompassTrafficConversionFilters(page, shopId, clean, args)));

  server.registerTool('douyin_compass_list_product_traffic_conversions', {
    description: '分页读取罗盘商品流量转化的单品曝光、点击和成交指标，支持按流量载体和当前可选对象筛选。',
    inputSchema: z.strictObject({ ...periodFields, source: trafficSource.optional().describe('流量载体，默认 all'),
      delivery_period: trafficDeliveryPeriod.optional().describe('投放时段筛选，仅适用于自营商品卡，默认 all'),
      filter_id: trafficFilterId.optional().describe('同一视图及统计期的转化筛选目录 ID'),
      page: trafficPage.optional().describe('页码，默认 1'), sort_metric: metricCode.optional().describe('店铺已配置指标编码'),
      sort_direction: trafficSortDirection.optional().describe('默认 descending，显式指定时须同时提供 sort_metric'),
    }).refine(validPeriod, periodError)
      .refine(({ sort_direction, sort_metric }) => sort_direction === undefined || sort_metric !== undefined,
        'sort_direction 须与 sort_metric 同传'),
    outputSchema: z.strictObject({ ...reportFields, source: trafficSource, delivery_period: trafficDeliveryPeriod,
      filter_id: trafficFilterId.nullable(), sort: trafficSort, pagination: trafficPagination,
      rows: z.array(z.strictObject({ product: trafficProduct.nullable(), metrics: reportMetrics })).max(5),
    }),
    annotations: { readOnlyHint: true },
  }, args => readShopReport(args.tab_id, isCompassProductTrafficPage,
    (page, shopId, clean) => listCompassTrafficConversionProducts(page, shopId, clean, args)));

  server.registerTool('douyin_compass_read_current_product_ranking', {
    description: '读取罗盘经营版当前商品榜单页，返回已加载商品、已选筛选、周期、排序和分页。保留平台展示的区间和单位。',
    inputSchema: z.strictObject({ tab_id: tabId }),
    outputSchema: z.strictObject({
      ...scopeFields, status: z.enum(['results', 'empty', 'unrecognized']),
      board: z.enum(compassRankingBoards).nullable(), mode: z.enum(['ranking', 'search_results']).nullable(),
      period_text: displayText, start_date: z.iso.date().nullable(), end_date: z.iso.date().nullable(),
      filters: z.strictObject({ industry_category: displayText, brand_type: displayText, product_carrier: displayText,
        price_band: displayText }).nullable(),
      sort: z.strictObject({ column: rankColumn, direction: z.enum(['ascending', 'descending']) }).nullable(),
      pagination: z.strictObject({ page: z.int().positive(), total: z.int().nonnegative().nullable(), has_next: z.boolean().nullable() }).nullable(),
      rows: z.array(z.strictObject({ item_id: z.string().regex(compassIdentifier).nullable(), item_name: z.string(),
        rank: z.int().positive().nullable(), price_band: displayText, shop_name: displayText,
        metrics: z.array(z.strictObject({ label: rankColumn, display: z.string() })) })).max(200),
      skipped_rows: z.int().nonnegative(), truncated: z.boolean(),
    }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id,
    async (page, tab_id, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.cookies);
      const ranking = await readCompassProductRanking(page, text);
      return { platform, tab_id, shop_id: identity.storeId, ...ranking };
    }, isCompassProductRankPage)));

  server.registerTool('douyin_compass_list_activities', {
    description: '读取罗盘经营版活动大屏可选活动，返回活动 ID 和起止时间。需要已登记的店铺会话。',
    inputSchema: z.strictObject({ tab_id: tabId }),
    outputSchema: z.strictObject({ ...scopeFields, activities: z.array(z.strictObject(activityFields)).max(200) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id,
    async (page, tab_id, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.cookies);
      const activities = await readCompassActivities(page, text);
      return { platform, tab_id, shop_id: identity.storeId, activities };
    }, isCompassActivityPage)));

  server.registerTool('douyin_compass_get_activity_overview', {
    description: '读取罗盘经营版活动大屏的店铺累计指标，包括用户支付金额（分）、商品曝光人数和成交订单数。',
    inputSchema: z.strictObject({ tab_id: tabId, activity_id: activityId }),
    outputSchema: z.strictObject({
      ...scopeFields, ...activityFields,
      phase: z.enum(['not_started', 'ongoing', 'awaiting_data', 'ended']),
      status: z.enum(['not_started', 'results', 'empty']),
      updated_at: z.iso.datetime().nullable(),
      metrics: z.strictObject({ paid_amount_fen: metric, exposed_users: metric, paid_orders: metric }).nullable(),
    }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, activity_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id,
    async (page, tab_id, identity, stored) => {
      if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { text } = createReportSanitizer(stored.cookies);
      const report = await readCompassActivityOverview(page, activity_id, identity.storeId, text);
      return { platform, tab_id, shop_id: identity.storeId, ...report };
    }, isCompassActivityPage)));
}

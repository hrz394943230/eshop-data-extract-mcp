import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  isQianchuanMaterialPage, isQianchuanRoi2LegacyMaterialPage, isQianchuanRoi2MaterialPage,
  isQianchuanPromotionPage, isQianchuanProductPage, isQianchuanLivePage,
  qianchuanId, qianchuanMaterialPeriods, qianchuanMaterialTypes,
  qianchuanMetricUnits, qianchuanRoi2MaterialPeriods, qianchuanRoi2MaterialTypes,
  readQianchuanMaterialPlans, readQianchuanMaterials, readQianchuanRoi2Materials,
  readQianchuanRoi2RelatedPlans, readQianchuanRoi2RelatedProducts,
} from '../cdp/qianchuan-material.js';
import {
  promotionGranularities, promotionPartitions, promotionPeriods, readQianchuanPromotionEffect,
  readQianchuanPromotionPlans, readQianchuanPromotionPlanEffects,
} from '../cdp/qianchuan-promotion.js';
import {
  qianchuanProductBreakdownGroups, qianchuanProductGranularities, qianchuanProductMaterialTypes, readQianchuanRoi2ProductAnchors,
  readQianchuanRoi2ProductBreakdown, readQianchuanRoi2ProductOverview, readQianchuanRoi2Products,
} from '../cdp/qianchuan-product.js';
import {
  qianchuanLivePeriods, qianchuanLiveTrendGranularities, readQianchuanRoi2CurrentLiveSessions, readQianchuanRoi2LiveAnchors, readQianchuanRoi2LiveCore,
  readQianchuanRoi2LiveCoreTrend, readQianchuanRoi2LiveFunnel, readQianchuanRoi2LiveSessions,
} from '../cdp/qianchuan-live.js';
import type { PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'douyin_qianchuan';
const id = z.string().regex(qianchuanId);
const materialType = z.enum(qianchuanMaterialTypes);
const roi2MaterialType = z.enum(qianchuanRoi2MaterialTypes);
const roi2Goal = z.enum(['live', 'product']);
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const tabId = z.string().min(1).max(128).optional().describe('千川素材分析页的 Chrome 标签 ID');
const periodFields = {
  tab_id: tabId,
  period: z.enum(qianchuanMaterialPeriods).optional().describe('统计周期，默认以平台最新数据日结束的七天'),
  start_date: date.optional().describe('北京时间起始日，与 end_date 同传'),
  end_date: date.optional().describe('北京时间结束日，与 start_date 同传'),
};
function validPeriod({ start_date, end_date, period }: { start_date?: string; end_date?: string; period?: string }) {
  return (!start_date && !end_date) || (start_date !== undefined && end_date !== undefined && !period && start_date <= end_date);
}
const periodError = 'start_date 与 end_date 须成对传入并按升序排列，与 period 二选一';
const commonReport = {
  platform: z.literal(platform), tab_id: z.string(), advertiser_id: id, shop_id: id.nullable(),
  start_date: date, end_date: date, timezone: z.literal('Asia/Shanghai'),
  status: z.enum(['results', 'empty']),
};
const report = { ...commonReport, latest_available_date: date.nullable() };
const nullableText = z.string().nullable();
const metricFields = { code: z.string(), label: z.string(), unit: z.enum(qianchuanMetricUnits).nullable(),
  value: z.number().nullable(), value_text: nullableText };
const metric = z.strictObject(metricFields);
const metrics = z.array(metric);
const comparisonMetrics = z.array(z.strictObject({ ...metricFields, comparison: z.strictObject({
  value: z.number().nullable(), value_text: nullableText, ratio: z.number().nullable(), ratio_text: nullableText,
}).nullable() }));
const promotionDateFields = { ...periodFields,
  tab_id: z.string().min(1).max(128).optional().describe('千川新版乘方数据页的 Chrome 标签 ID'),
  period: z.enum(promotionPeriods).optional().describe('默认包含当天在内的七天'),
};
const promotionPlanFields = { ...promotionDateFields, page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
  keyword: z.string().trim().min(1).max(100).optional(), product_id: id.optional(), anchor_id: id.optional(),
};
const promotionPlanReportFields = { ...commonReport, marketing_goal: z.literal('product'), page: z.int().positive(), page_size: z.int().positive(),
  total_count: z.int().nonnegative(), has_more: z.boolean(),
};
const roi2QueryFields = {
  ...periodFields,
  tab_id: z.string().min(1).max(128).optional().describe('所选千川全域素材分析页的 Chrome 标签 ID'),
  period: z.enum(qianchuanRoi2MaterialPeriods).optional().describe('默认取以最新可用产出日结束的七天'),
  version: z.enum(['v2', 'v3']).optional().describe('全域素材报表版本，默认 v3；旧版数据传 v2'),
  marketing_goal: roi2Goal.optional(), page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
};
const roi2ReportFields = {
  ...report, latest_available_date: date, marketing_goal: roi2Goal,
  page: z.int().positive(), page_size: z.int().positive(), total_count: z.int().nonnegative(),
  has_more: z.boolean(), sort_metric: nullableText, summary_metrics: metrics.nullable(),
};
const productQueryFields = {
  ...periodFields,
  tab_id: z.string().min(1).max(128).optional().describe('千川新版商品分析页的 Chrome 标签 ID'),
  period: z.enum(qianchuanRoi2MaterialPeriods).optional().describe('默认以商品报表的最新产出日结束的七天'),
};
const productDetailFields = { ...productQueryFields, product_id: id.describe('新版商品分析列表返回的商品 ID'),
  material_type: z.enum(qianchuanProductMaterialTypes).optional().describe('默认全部素材'),
  granularity: z.enum(qianchuanProductGranularities).optional().describe('默认分日'),
  anchor_ids: z.array(id).min(1).max(100).optional().describe('商品分析抖音号目录返回的内部 ID，适用于全部、视频和图文'),
};
const productDetailReport = { ...report, latest_available_date: date, marketing_goal: z.literal('product'), product_id: id,
  material_type: z.enum(qianchuanProductMaterialTypes), granularity: z.enum(qianchuanProductGranularities), anchor_ids: z.array(id),
};
const qianchuanAnchor = z.strictObject({
  anchor_id: id, display_id: nullableText, name: nullableText, avatar_url: nullableText, auth_types: z.array(z.int().nonnegative()),
});
const breakdownRecord = { name: nullableText, metrics, days: z.array(z.strictObject({ date, metrics,
  hours: z.array(z.strictObject({ time: z.string(), time_text: nullableText, metrics })),
})) };
const breakdownMaterial = { ...breakdownRecord, created_at_text: nullableText, preview_url: nullableText };
const metricCodes = z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/)).min(1).max(12).optional()
  .describe('当前广告账户可用的指标原码，默认读取账号已选指标');
const liveQueryFields = {
  ...periodFields, tab_id: z.string().min(1).max(128).optional().describe('千川新版直播分析页的 Chrome 标签 ID'),
  period: z.enum(qianchuanLivePeriods).optional().describe('默认取以直播报表最新产出日结束的七天'),
  page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
};
const liveReportFields = {
  ...report, marketing_goal: z.literal('live'), page: z.int().positive(), page_size: z.int().positive(),
  total_count: z.int().nonnegative(), has_more: z.boolean(), sort_metric: z.string(),
};
const liveAnalysisQueryFields = {
  ...periodFields, tab_id: liveQueryFields.tab_id,
  period: z.enum(['last_7_days', 'yesterday']).optional().describe('默认取以直播报表最新产出日结束的七天'),
  anchor_id: id.describe('直播分析账号目录返回的内部账号 ID'),
};
const liveCoreQueryFields = {
  ...liveAnalysisQueryFields,
  metric_codes: metricCodes,
};
const liveAnalysisReportFields = { ...report, marketing_goal: z.literal('live'), anchor_id: id };
const roi2AssociationInput = z.strictObject({ ...roi2QueryFields, material_type: materialType.optional(),
  material_id: id.describe('新版全域素材列表的素材 ID'),
}).refine(validPeriod, periodError);
const roi2AssociationOutput = { ...roi2ReportFields, material_id: id, material_type: materialType, sort_metric: z.literal('stat_cost_for_roi2') };

const roi2MaterialPage = (version?: 'v2' | 'v3') => version === 'v2' ? isQianchuanRoi2LegacyMaterialPage : isQianchuanRoi2MaterialPage;

function readMaterial<A extends { tab_id?: string }, R extends object>(args: A,
  read: (page: PageProbe, scope: { advertiserId: string; shopId: string | null }, clean: (text: string) => string, args: A) => Promise<R>,
  acceptsPage = isQianchuanMaterialPage) {
  return pageToolResponse(() => withRegisteredMerchantSession(platform, args.tab_id, async (page, tab_id, identity, stored) => {
    const sanitizer = createReportSanitizer(stored.redactionCookies);
    const clean = (value: string) => /^\s*[{[]/.test(value) ? String(sanitizer.json(value)) : sanitizer.text(value);
    const scope = { advertiserId: identity.accountId, shopId: identity.storeId ?? null };
    const result = await read(page, scope, clean, args);
    return { platform, tab_id, advertiser_id: scope.advertiserId, shop_id: scope.shopId, ...result };
  }, acceptsPage));
}

export function registerQianchuanMaterialTools(server: McpServer): void {
  server.registerTool('douyin_qianchuan_list_materials', {
    description: '读取千川素材分析的账户素材及投放指标，支持按素材类型、日期、关键词和页码查询。',
    inputSchema: z.strictObject({ ...periodFields, material_type: materialType.optional(),
      keyword: z.string().trim().min(1).max(100).optional().describe('官网素材名称或 ID 搜索词'),
      page: z.int().min(1).max(10000).optional(), page_size: z.int().min(1).max(100).optional(),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...report, material_type: materialType, page: z.int().positive(), page_size: z.int().positive(),
      total_count: z.int().nonnegative(), has_more: z.boolean(), capped: z.boolean(), materials: z.array(z.strictObject({
        material_id: id, title: nullableText, created_at_text: nullableText, width_text: nullableText, height_text: nullableText,
        duration_text: nullableText, tags_text: nullableText, related_plan_count: z.int().nonnegative().nullable(), metrics,
        dimensions: z.array(z.strictObject({ code: z.string(), label: z.string(), value_text: nullableText })),
      })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanMaterials));

  server.registerTool('douyin_qianchuan_list_material_related_plans', {
    description: '读取当前千川广告账户内指定素材关联的直播和商品推广计划及指标。',
    inputSchema: z.strictObject({ ...periodFields, material_id: id.describe('素材分析列表中的素材 ID') }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...report, material_id: id, groups: z.array(z.strictObject({
      marketing_goal: z.enum(['live', 'product']), total_count: z.int().nonnegative(), partial: z.boolean(),
      plans: z.array(z.strictObject({ plan_id: id, name: nullableText, metrics })),
    })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanMaterialPlans));

  server.registerTool('douyin_qianchuan_list_roi2_materials', {
    description: '读取千川全域投放素材分析，支持新版和旧版，按素材类别、投放目标、日期和页码查询。',
    inputSchema: z.strictObject({ ...roi2QueryFields, material_type: roi2MaterialType.optional(),
      keyword: z.string().trim().min(1).max(100).optional().describe('所选类型支持搜索时使用素材名称或 ID'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...roi2ReportFields, material_type: roi2MaterialType,
      items: z.array(z.strictObject({ kind: z.enum(['material', 'live_room', 'aigc_dynamic']), material_id: id.nullable(),
        anchor_display_id: nullableText, title: nullableText, created_at_text: nullableText, duration_text: nullableText,
        source_text: nullableText, tags_text: nullableText, related_plan_count: z.int().nonnegative().nullable(),
        related_product_count: z.int().nonnegative().nullable(), metrics,
      })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2Materials, roi2MaterialPage(args.version)));

  server.registerTool('douyin_qianchuan_list_roi2_material_related_plans', {
    description: '分页读取千川全域投放素材关联的计划和投放指标，支持新旧版。',
    inputSchema: roi2AssociationInput,
    outputSchema: z.strictObject({ ...roi2AssociationOutput, plans: z.array(z.strictObject({ plan_id: id, name: nullableText, metrics })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2RelatedPlans, roi2MaterialPage(args.version)));

  server.registerTool('douyin_qianchuan_list_roi2_material_related_products', {
    description: '分页读取千川全域投放素材关联的商品和投放指标，支持新旧版。',
    inputSchema: roi2AssociationInput,
    outputSchema: z.strictObject({ ...roi2AssociationOutput, products: z.array(z.strictObject({
      product_id: id, name: nullableText, image_url: nullableText, metrics,
    })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2RelatedProducts, roi2MaterialPage(args.version)));

  server.registerTool('douyin_qianchuan_list_roi2_products', {
    description: '读取千川全域投放新版商品分析的投放商品、所选指标和总计，支持按日期、关键词、指标和页码查询。',
    inputSchema: z.strictObject({ ...productQueryFields,
      keyword: z.string().trim().min(1).max(100).optional().describe('官网商品搜索词'),
      page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
      sort_metric: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/).optional(), sort_order: z.enum(['asc', 'desc']).optional(),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...roi2ReportFields, marketing_goal: z.literal('product'), sort_order: z.enum(['asc', 'desc']).nullable(),
      products: z.array(z.strictObject({ product_id: id, name: nullableText, image_url: nullableText, metrics })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2Products, isQianchuanProductPage));

  server.registerTool('douyin_qianchuan_list_roi2_product_anchors', {
    description: '分页查找千川商品分析可用于带货报表筛选的抖音号，返回内部 ID、展示号和授权类型。',
    inputSchema: z.strictObject({ ...productQueryFields, page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
      keyword: z.string().trim().min(1).max(100).optional().describe('官网商品分析抖音号名称搜索词'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...report, latest_available_date: date, marketing_goal: z.literal('product'),
      page: z.int().positive(), page_size: z.int().positive(), total_count: z.int().nonnegative(), has_more: z.boolean(),
      sort_metric: z.literal('stat_cost_for_roi2'), anchors: z.array(qianchuanAnchor),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2ProductAnchors, isQianchuanProductPage));

  server.registerTool('douyin_qianchuan_get_roi2_product_detail_overview', {
    description: '读取千川全域投放指定商品的数据概览、分日或分时趋势及对照期指标。',
    inputSchema: z.strictObject({ ...productDetailFields,
      metric_codes: metricCodes,
      compare_start_date: date.optional().describe('对照期起始日，与 compare_end_date 同传，默认上一等长区间'),
      compare_end_date: date.optional().describe('对照期结束日，须早于统计区间'),
    }).refine(validPeriod, periodError).refine(({ compare_start_date, compare_end_date }) =>
      (!compare_start_date && !compare_end_date) || (compare_start_date !== undefined && compare_end_date !== undefined && compare_start_date <= compare_end_date),
    'compare_start_date 与 compare_end_date 须成对传入并按升序排列'),
    outputSchema: z.strictObject({ ...productDetailReport,
      compare_start_date: date, compare_end_date: date, totals: comparisonMetrics.nullable(),
      points: z.array(z.strictObject({ time: z.string(), metrics: comparisonMetrics })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2ProductOverview, isQianchuanProductPage));

  server.registerTool('douyin_qianchuan_list_roi2_product_detail_breakdown', {
    description: '读取千川全域投放指定商品按带货抖音号、投放计划或跑量素材分组的明细，支持分页和时间下钻。',
    inputSchema: z.strictObject({ ...productDetailFields, group_by: z.enum(qianchuanProductBreakdownGroups).optional()
      .describe('默认按带货抖音号分组，图片素材默认按投放计划分组'),
      page: z.int().positive().optional(), page_size: z.int().min(1).max(100).optional(),
      sort_field: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/).optional().describe('可排序指标原码，素材组也接受 material_create_time_v2'),
      sort_order: z.enum(['asc', 'desc']).optional(),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...productDetailReport, group_by: z.enum(qianchuanProductBreakdownGroups),
      page: z.int().positive(), page_size: z.int().positive(), total_count: z.int().nonnegative(), has_more: z.boolean(),
      sort_field: nullableText, sort_order: z.enum(['asc', 'desc']).nullable(), summary_metrics: metrics.nullable(),
      records: z.array(z.discriminatedUnion('kind', [
        z.strictObject({ ...breakdownRecord, kind: z.literal('anchor'), anchor_id: id.nullable(), display_id: nullableText, avatar_url: nullableText }),
        z.strictObject({ ...breakdownRecord, kind: z.literal('plan'), plan_id: id, anchor_display_id: nullableText }),
        z.strictObject({ ...breakdownMaterial, kind: z.literal('material'), material_id: id }),
        z.strictObject({ ...breakdownMaterial, kind: z.literal('aigc_dynamic'), material_id: z.null() }),
      ])),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2ProductBreakdown, isQianchuanProductPage));

  server.registerTool('douyin_qianchuan_list_roi2_live_anchors', {
    description: '读取千川全域投放直播分析可选的抖音号，支持名称搜索及分页，返回内部账号 ID 和展示号。',
    inputSchema: z.strictObject({ ...liveQueryFields,
      keyword: z.string().trim().min(1).max(100).optional().describe('官网抖音号名称搜索词'),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveReportFields, anchors: z.array(qianchuanAnchor) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2LiveAnchors, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_list_roi2_live_sessions', {
    description: '读取千川全域投放直播分析中指定抖音号的已结束场次、投放指标和分页汇总。',
    inputSchema: z.strictObject({ ...liveQueryFields, anchor_id: id.describe('直播分析账号目录返回的内部账号 ID'),
      sort_metric: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/).optional(), sort_order: z.enum(['asc', 'desc']).optional(),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveReportFields, anchor_id: id, sort_order: z.enum(['asc', 'desc']), summary_metrics: metrics.nullable(),
      sessions: z.array(z.strictObject({ room_id: id, name: nullableText, anchor_display_id: nullableText,
        started_at_text: nullableText, ended_at_text: nullableText, room_status_code: nullableText, cover_url: nullableText, metrics,
      })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2LiveSessions, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_list_roi2_current_live_sessions', {
    description: '读取千川全域直播分析页当前广告账户正在直播的场次，使用当天截至查询时刻的快照。',
    inputSchema: z.strictObject({ tab_id: liveQueryFields.tab_id }),
    outputSchema: z.strictObject({ platform: z.literal(platform), tab_id: z.string(), advertiser_id: id, shop_id: id.nullable(),
      marketing_goal: z.literal('live'), timezone: z.literal('Asia/Shanghai'), as_of: z.string(), status: z.enum(['results', 'empty']),
      total_count: z.int().nonnegative().nullable(), truncated: z.boolean().nullable(),
      sessions: z.array(z.strictObject({ room_id: id, name: nullableText, anchor_display_id: nullableText,
        started_at_text: nullableText, cover_url: nullableText, duration_minutes: z.int().positive().nullable(),
      })) }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2CurrentLiveSessions, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_get_roi2_live_core', {
    description: '读取千川全域直播分析中指定抖音号的核心指标总计和上一等长周期对照。',
    inputSchema: z.strictObject(liveCoreQueryFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveAnalysisReportFields, compare_start_date: date,
      compare_end_date: date, totals: comparisonMetrics.nullable(),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2LiveCore, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_get_roi2_live_core_trend', {
    description: '读取千川全域直播分析中指定抖音号的核心指标趋势，支持按日、小时和五分钟分组。',
    inputSchema: z.strictObject({ ...liveCoreQueryFields, granularity: z.enum(qianchuanLiveTrendGranularities).optional() })
      .refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveAnalysisReportFields, granularity: z.enum(qianchuanLiveTrendGranularities),
      metric_mapping: z.array(z.strictObject({ code: z.string(), source_code: z.string() })),
      points: z.array(z.strictObject({ time: z.string(), metrics })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2LiveCoreTrend, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_get_roi2_live_funnel', {
    description: '读取千川全域直播分析中指定抖音号的流量承接漏斗、阶段指标和转化率。',
    inputSchema: z.strictObject(liveAnalysisQueryFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...liveAnalysisReportFields, stats_source: z.enum(['row', 'totals']).nullable(),
      stage_metrics: metrics, conversion_rates: z.array(z.strictObject({ ...metricFields,
        from_code: z.string(), to_code: z.string(), value_source: z.enum(['platform', 'derived']).nullable(),
      })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanRoi2LiveFunnel, isQianchuanLivePage));

  server.registerTool('douyin_qianchuan_get_promotion_account_effect', {
    description: '读取千川乘方账户的投放效果、上一等长区间对照和分日或分时数据。',
    inputSchema: z.strictObject({ ...promotionDateFields, marketing_goal: roi2Goal, data_scope: z.enum(promotionPartitions).optional(),
      granularity: z.enum(promotionGranularities).optional() }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...commonReport, marketing_goal: roi2Goal, data_scope: z.enum(promotionPartitions),
      granularity: z.enum(promotionGranularities), compare_start_date: date, compare_end_date: date,
      totals: comparisonMetrics.nullable(), points: z.array(z.strictObject({ time: z.string(), metrics: comparisonMetrics })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanPromotionEffect, isQianchuanPromotionPage));

  server.registerTool('douyin_qianchuan_list_promotion_product_plans', {
    description: '分页读取千川乘方可选的商品推广计划，支持按商品、抖音号和计划关键词筛选。',
    inputSchema: z.strictObject(promotionPlanFields).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...promotionPlanReportFields, sort_metric: z.string(),
      plans: z.array(z.strictObject({ plan_id: id, name: nullableText, metric })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanPromotionPlans, isQianchuanPromotionPage));

  server.registerTool('douyin_qianchuan_list_promotion_product_plan_effects', {
    description: '分页读取千川乘方商品推广计划效果和分日或分时指标。',
    inputSchema: z.strictObject({ ...promotionPlanFields, data_scope: z.enum(promotionPartitions).optional(),
      granularity: z.enum(promotionGranularities).optional(),
      sort_metric: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,79}$/).optional(), sort_order: z.enum(['asc', 'desc']).optional(),
    }).refine(validPeriod, periodError),
    outputSchema: z.strictObject({ ...promotionPlanReportFields, data_scope: z.enum(promotionPartitions),
      granularity: z.enum(promotionGranularities), sort_metric: nullableText, sort_order: z.enum(['asc', 'desc']).nullable(), totals: metrics.nullable(),
      plans: z.array(z.strictObject({ plan_id: id, name: nullableText, delivery_type: nullableText, metrics, days: z.array(z.strictObject({
        date, metrics, hours: z.array(z.strictObject({ time: z.string(), time_text: nullableText, metrics })),
      })) })),
    }),
    annotations: { readOnlyHint: true },
  }, args => readMaterial(args, readQianchuanPromotionPlanEffects, isQianchuanPromotionPage));
}

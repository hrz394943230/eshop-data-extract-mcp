import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  databankAssetLabels,
  databankCalendarLimit,
  databankCalendarStatuses,
  databankCalendarTypes,
  databankCampaignMarketingPageSize,
  databankCampaignMarketingRuleLimit,
  databankCampaignPageSize,
  databankCampaignReportStages,
  databankCampaignTouchpointLimit,
  databankCommodityMembersPageLimit,
  databankCommodityReportCycles,
  databankCommodityReportFilters,
  databankCommodityReportItemTypes,
  databankCommodityReportPageSize,
  databankCommodityReportSearchFields,
  databankCommodityReportSortDirections,
  databankCommodityReportSortFields,
  databankItemSetPageSize,
  databankItemSetRuleLimit,
  databankJourneyStages,
  databankMarketingCohorts,
  databankScoreAmountPattern,
  databankScoreIncomePageSize,
  databankTagExpirationPageLimit,
  databankTrendMetrics,
  databankVideoContentCategories,
  databankVideoContentForms,
  databankContentReportPageSize,
  databankContentReportStates,
  databankLiveContentReportTypes,
  readDatabankAssetCards,
  readDatabankAssetFlowCohorts,
  readDatabankAssetFlowTransitions,
  readDatabankAssetTrend,
  readDatabankBrands,
  readDatabankCampaignCalendar,
  readDatabankCampaignCrowds,
  readDatabankCampaignReport,
  readDatabankCampaignSource,
  readDatabankCategoryAssets,
  readDatabankCategoryAssetDetail,
  readDatabankCategoryChart,
  readDatabankConsumerValueKline,
  readDatabankForecastContext,
  readDatabankIndustryRanking,
  readDatabankJourneyTrend,
  readDatabankLiveVideoReport,
  readDatabankMarketingInsight,
  readDatabankOpportunityAudiences,
  readDatabankPurchasedMemberReports,
  readDatabankContentReports,
  readDatabankCommodityReportMembers,
  readDatabankCommodityReports,
  readDatabankItemSets,
  readDatabankScore,
  readDatabankTagExpiration,
  type CommodityReportRow,
} from '../cdp/databank-page.js';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { readSycmTableMetric } from '../cdp/sycm-metrics.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import type { CookieEntry } from '../cookie/types.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'taobao_databank';
const input = z.strictObject({
  tab_id: z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的天猫品牌数据引擎标签 ID'),
});
const brandIdSchema = z.string().regex(/^(?!0+$)\d{1,32}$/);
const identitySchema = z.strictObject({
  platform: z.literal(platform), tab_id: z.string(), account_id: z.string(), brand_id: brandIdSchema,
});
const brandList = z.strictObject({
  ...identitySchema.shape,
  brands: z.array(z.strictObject({
    brand_id: brandIdSchema, brand_name: z.string().max(240).nullable(), status_code: z.int().nullable(),
  })).max(9999),
});
const count = z.union([z.int().nonnegative(), z.string().max(48)]).nullable();
const selectedDate = z.iso.date();
const assetReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  selected_date: selectedDate.nullable().describe('页面日期控件选中值，卡片的统计日需另行核对'),
  consumer_assets: count,
  awareness: count,
  interest: count,
  purchase: count,
  loyalty: count,
});
const trendPoint = z.strictObject({
  date: z.iso.date(),
  consumer_assets: z.int().nonnegative().nullable(),
  predicted_consumer_value: z.number().nonnegative().nullable(),
  asset_benchmark_rate: z.number().nonnegative().nullable(),
  week_over_week_growth_rate: z.number().nullable(),
  unpurchased_to_purchased_ratio: z.number().nonnegative().nullable(),
  weekly_relationship_deepening_rate: z.number().nonnegative().nullable(),
  predicted_value_moving_average_60_days: z.number().nonnegative().nullable(),
});
const trendReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
  points: z.array(trendPoint).max(4096),
});
const selectedCategory = z.strictObject({ id: brandIdSchema.nullable(), name: z.string().max(240).nullable() });
const campaignCrowdReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  verified_keyword: z.string().max(240).nullable(),
  page: z.int().positive().nullable(),
  page_size: z.literal(databankCampaignPageSize),
  total_count: z.int().nonnegative().nullable(),
  has_more: z.boolean().nullable(),
  rows: z.array(z.strictObject({
    crowd_id: z.string().max(128).nullable(),
    crowd_name: z.string().max(240).nullable(),
    activity_type: z.enum(['marketing_platform', 'live', 'short_video']).nullable(),
    calculation_status: z.enum(['calculating', 'ready', 'failed', 'insufficient_sample']).nullable(),
    platform_status_code: z.int().nullable(),
    covered_consumer_count: z.int().nonnegative().nullable(),
    created_date: selectedDate.nullable(),
    live_video_report: z.strictObject({ report_id: z.string().max(128), created_date: selectedDate.nullable() }).optional(),
  })).max(databankCampaignPageSize),
});
const campaignSourceReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  crowd_id: z.string().max(128).nullable(),
  crowd_name: z.string().max(240).nullable(),
  activity_type: z.enum(['live', 'short_video', 'marketing_platform']).nullable(),
  selection_start_date: selectedDate.nullable(),
  selection_end_date: selectedDate.nullable(),
  source_scope: z.enum(['all', 'selected']).nullable(),
  source_ids: z.array(z.string().max(128).nullable()).max(50),
  marketing_rules: z.array(z.strictObject({
    start_date: selectedDate.nullable(), end_date: selectedDate.nullable(),
    touchpoint_levels: z.array(z.array(z.strictObject({
      id: z.string().max(128).nullable(), name: z.string().max(240).nullable(),
    })).min(1).max(databankCampaignTouchpointLimit)).min(1).max(2),
  })).max(databankCampaignMarketingPageSize).optional().describe('营销平台活动的已保存圈选规则，保持页面顺序'),
  marketing_rule_page: z.strictObject({
    offset: z.int().nonnegative(), total: z.int().nonnegative(), next_offset: z.int().nonnegative().nullable(),
  }).optional(),
});
const campaignSourceInput = input.extend({
  rule_offset: z.int().min(0).max(databankCampaignMarketingRuleLimit).default(0).describe('营销平台规则的起始偏移量，从 0 开始'),
  rule_limit: z.int().min(1).max(databankCampaignMarketingPageSize).default(databankCampaignMarketingPageSize)
    .describe('每次读取的营销平台规则数'),
});
const campaignCalendarInput = input.extend({
  offset: z.int().min(0).max(databankCalendarLimit).default(0),
  limit: z.int().min(1).max(100).default(50),
});
const campaignCalendarReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unavailable', 'unrecognized']),
  year: z.int().min(1000).max(9999).nullable(),
  available_date: selectedDate.nullable(),
  keyword: z.string().max(240).nullable(),
  activity_type_filter: z.enum(databankCalendarTypes).nullable(),
  selected_statuses: z.array(z.enum(databankCalendarStatuses)).max(databankCalendarStatuses.length),
  offset: z.int().nonnegative(), total_count: z.int().nonnegative().nullable(), next_offset: z.int().nonnegative().nullable(),
  rows: z.array(z.strictObject({
    activity_id: z.string().max(128).nullable(), report_id: z.string().max(128).nullable(), activity_name: z.string().max(240).nullable(),
    activity_type: z.enum(['platform', 'custom']), activity_status: z.enum(databankCalendarStatuses),
    activity_channel: z.enum(['taobao', 'tmall', 'juhuasuan', 'taoqianggou', 'custom']).nullable(),
    preheat_start_date: selectedDate.nullable(), preheat_end_date: selectedDate.nullable(),
    activity_start_date: selectedDate.nullable(), activity_end_date: selectedDate.nullable(),
    calendar_months: z.array(z.int().min(1).max(12)).min(1).max(2),
  })).max(100),
});
const campaignReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  report_id: z.string().max(128).nullable(),
  activity_id: z.string().max(128).nullable(),
  activity_name: z.string().max(240).nullable(),
  activity_status: z.enum(databankCalendarStatuses).nullable(),
  report_created_date: selectedDate.nullable(),
  available_date: selectedDate.nullable(),
  preheat_start_date: selectedDate.nullable(), preheat_end_date: selectedDate.nullable(),
  activity_start_date: selectedDate.nullable(), activity_end_date: selectedDate.nullable(),
  analysis_start_date: selectedDate.nullable(), analysis_end_date: selectedDate.nullable(),
  analysis_stage: z.enum(databankCampaignReportStages).nullable(),
  target_crowd: z.strictObject({
    crowd_id: z.string().max(128).nullable(), crowd_name: z.string().max(240).nullable(), comparison_enabled: z.boolean(),
  }).nullable(),
});
const liveVideoReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  crowd_id: z.string().max(128).nullable(),
  crowd_name: z.string().max(240).nullable(),
  activity_type: z.enum(['live', 'short_video']).nullable(),
  report_id: z.string().max(128).nullable(),
  report_created_date: selectedDate.nullable(),
  selection_start_date: selectedDate.nullable(),
  selection_end_date: selectedDate.nullable(),
  source_scope: z.enum(['all', 'selected']).nullable(),
  source_ids: z.array(z.string().max(128).nullable()).max(50),
});
const marketingCohort = z.enum(databankMarketingCohorts.map(([cohort]) => cohort));
const marketingInsightReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  crowd_id: z.string().max(128).nullable(),
  displayed_crowd_name: z.string().max(240).nullable(),
  activity_start_date: selectedDate.nullable(),
  activity_end_date: selectedDate.nullable(),
  selected_cohort: marketingCohort.nullable(),
  cohorts: z.array(z.strictObject({
    cohort: marketingCohort,
    covered_consumer_count: z.int().nonnegative().nullable(),
    latest_data_date: selectedDate.nullable(),
    available_for_analysis: z.boolean(),
  })).max(databankMarketingCohorts.length),
});
const journeyStage = z.enum(Object.values(databankJourneyStages).map(([stage]) => stage));
const journeyTrendReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  report_date: selectedDate.nullable(),
  category: selectedCategory.nullable(),
  stage: journeyStage.nullable(),
  start_date: selectedDate.nullable(),
  end_date: selectedDate.nullable(),
  points: z.array(z.strictObject({
    date: selectedDate,
    available: z.boolean(),
    consumer_count: z.int().nonnegative().nullable(),
    added_consumer_count: z.int().nonnegative().nullable(),
    decreased_consumer_count: z.int().nullable(),
    active_purchase_consumer_count: z.int().nonnegative().nullable(),
  })).max(4096),
});
const assetFlowCohorts = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  start_date: selectedDate.nullable(),
  end_date: selectedDate.nullable(),
  category: selectedCategory.nullable(),
  cohorts: z.array(z.strictObject({
    stage: journeyStage,
    initial_consumer_count: z.int().nonnegative().nullable(),
    final_consumer_count: z.int().nonnegative().nullable(),
  })).max(4),
});
const assetFlowTransitions = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'partial', 'calculating', 'unrecognized']),
  selected_start_date: selectedDate.nullable(),
  selected_end_date: selectedDate.nullable(),
  selected_category: selectedCategory.nullable(),
  data_period_status: z.literal('unverified').nullable(),
  display_mode: z.enum(['compact', 'expanded']).nullable(),
  calculating_stages: z.array(journeyStage).max(4),
  transitions: z.array(z.strictObject({
    from_stage: journeyStage,
    to_stage: z.enum([...journeyStage.options, 'loss']),
    consumer_count: z.int().nonnegative().nullable(),
    transfer_rate: z.number().min(0).max(1).nullable(),
    comparison_transfer_rate: z.number().min(0).max(1).nullable(),
  })).max(20),
});
const valueMetric = z.number().nonnegative().nullable();
const klineReport = z.strictObject({
  ...identitySchema.shape,
  granularity: z.enum(['week', 'month']).nullable(),
  status: z.enum(['results', 'empty', 'unrecognized']),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
  points: z.array(z.strictObject({
    chart_date: z.iso.date(),
    start_date: z.iso.date(),
    end_date: z.iso.date(),
    opening_value: valueMetric,
    closing_value: valueMetric,
    low_value: valueMetric,
    high_value: valueMetric,
    predicted_value_moving_average_60_days: valueMetric,
  })).max(4096),
});
const databankPaging = input.extend({
  page: z.int().min(1).max(4096).default(1).describe('读取已加载结果的页码，默认 1'),
  page_size: z.int().min(1).max(200).default(50).describe('每页行数，默认 50'),
});
const categoryInput = databankPaging.extend({
  category_search: z.string().trim().max(240).optional().describe('指定与已加载表格核对的搜索词，空字符串为全量类目'),
});
const categoryReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  report_date: z.iso.date().nullable(),
  verified_category_search: z.string().max(240).nullable(),
  page: z.int().min(1),
  page_size: z.int().min(1).max(200),
  total_count: z.int().nonnegative().nullable(),
  has_more: z.boolean().nullable(),
  rows: z.array(z.strictObject({
    category_id: brandIdSchema.nullable(),
    category_path: z.string().max(240).nullable(),
    consumer_assets: count,
    week_over_week_growth_rate: z.number().nullable(),
    unpurchased_to_purchased_ratio: valueMetric,
    weekly_relationship_deepening_rate: valueMetric,
  })).max(200),
});
const categoryDetailInput = input.extend({
  category_id: brandIdSchema.optional().describe('可选的二级类目编号，须与浏览器当前展开的类目一致'),
});
const summaryMetric = z.enum(['week_over_week_growth_rate', 'unpurchased_to_purchased_ratio', 'weekly_relationship_deepening_rate']);
const detailMetric = z.enum([...summaryMetric.options, 'predicted_consumer_value']);
const detailValues = { own_value: z.number().nullable(), benchmark_value: z.number().nullable() };
const categoryDetailReport = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  report_date: z.iso.date().nullable(),
  category_id: brandIdSchema.nullable(),
  category_path: z.string().max(240).nullable(),
  benchmark_scope: z.literal('same_industry_top5_average'),
  overview: z.array(z.strictObject({ metric: summaryMetric, ...detailValues })).max(3),
  trend: z.strictObject({
    metric: detailMetric,
    own_visible: z.boolean(),
    benchmark_visible: z.boolean(),
    start_date: z.iso.date().nullable(),
    end_date: z.iso.date().nullable(),
    points: z.array(z.strictObject({ date: z.iso.date(), ...detailValues })).max(4096),
  }).nullable(),
});
const chartPagination = categoryReport.pick({
  platform: true, tab_id: true, account_id: true, brand_id: true, status: true, report_date: true,
  page: true, page_size: true, total_count: true, has_more: true,
});
const categoryVolumes = chartPagination.extend({
  rows: z.array(z.strictObject({
    category_id: brandIdSchema.nullable(), category_path: z.string().max(240).nullable(), consumer_assets: count,
  })).max(200),
});
const categoryOverlapInput = databankPaging.extend({
  category_id: brandIdSchema.optional().describe('可选的二级类目编号，须与重合度图表当前选中类目一致'),
});
const categoryOverlap = chartPagination.extend({
  selected_category_id: brandIdSchema.nullable(),
  selected_category_path: z.string().max(240).nullable(),
  overlap_basis: z.literal('selected_category_active_consumers'),
  rows: z.array(z.strictObject({
    category_path: z.string().max(240).nullable(), overlap_rate: z.number().min(0).max(1).nullable(),
  })).max(200),
});
const industryRanking = chartPagination.extend({
  rows: z.array(z.strictObject({
    industry_name: z.string().max(240).nullable(),
    industry_name_complete: z.boolean(),
    rank: z.int().positive().nullable(),
    rank_display: z.string().max(48).nullable(),
  })).max(200),
});
const forecastIndustry = z.strictObject({ industry_id: brandIdSchema.nullable(), name: z.string().max(240).nullable() });
const forecastContext = chartPagination.extend({
  selected_industry: forecastIndustry.nullable(),
  industries: z.array(forecastIndustry).max(200),
  report_frame_status: z.enum(['initializing', 'bridge_ready']).nullable(),
  warnings: z.strictObject({
    status: z.enum(['not_shown', 'verified', 'unrecognized', 'permission_denied']),
    items: z.array(z.enum(['consumer_assets_down', 'predicted_asset_value_down'])).max(2),
  }).nullable(),
});
const opportunityAudiences = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  report_date: z.iso.date().nullable(),
  groups: z.array(z.strictObject({
    group: z.enum(['high_potential', 'content', 'lapsed_purchase_loyalty']),
    count_state: z.enum(['available', 'below_threshold', 'calculating', 'unavailable']),
    consumer_count: count,
    segments: z.array(z.strictObject({
      segment: z.enum(['content_engagement_30_days', 'content_purchase_365_days', 'industry_purchase_365_days',
        'industry_active_unpurchased_30_days']),
      consumer_count: count,
      share: z.number().min(0).max(1).nullable(),
    })).max(2),
  })).max(3),
});
const trendMetricEntries = Object.entries(databankTrendMetrics);
const purchasedMemberReportRow = z.strictObject({ report_id: brandIdSchema.nullable(), report_name: z.string().max(240).nullable() });
const purchasedMemberReportList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  current_report_id: brandIdSchema.nullable(),
  offset: z.int().nonnegative(), total_count: z.int().nonnegative().nullable(), next_offset: z.int().nonnegative().nullable(),
  rows: z.array(purchasedMemberReportRow).max(100),
});
const purchasedMemberReportDetails = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  report: purchasedMemberReportRow.extend({
    selected_date: selectedDate.nullable(),
    available_dates: z.array(selectedDate).max(databankCalendarLimit),
    renderer: z.enum(['quick_bi_excel', 'quick_bi_dashboard', 'insight_engine']),
    workbook_count: z.int().nonnegative().nullable(),
  }).nullable(),
});
const contentReportMetadata = z.strictObject({
  report_id: brandIdSchema.nullable(), report_name: z.string().max(240).nullable(),
  analysis_start_date: selectedDate.nullable(), analysis_end_date: selectedDate.nullable(), created_date: selectedDate.nullable(),
});
const contentReportStates = Object.keys(databankContentReportStates) as Array<keyof typeof databankContentReportStates>;
const liveContentReportTypes = Object.keys(databankLiveContentReportTypes) as Array<keyof typeof databankLiveContentReportTypes>;
const liveAnalysisType = z.enum(liveContentReportTypes);
const contentReportListRow = contentReportMetadata.extend({ report_status: z.enum(contentReportStates), can_view: z.boolean() });
const contentReportListFields = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  keyword: z.string().max(240).nullable(), page: z.int().positive().nullable(), page_size: z.literal(databankContentReportPageSize),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean().nullable(),
});
const videoContentReportList = contentReportListFields.extend({ rows: z.array(contentReportListRow).max(databankContentReportPageSize) });
const liveContentReportList = contentReportListFields.extend({
  rows: z.array(contentReportListRow.extend({ analysis_type: liveAnalysisType.nullable() })).max(databankContentReportPageSize),
});
const contentDetailFields = z.strictObject({ ...identitySchema.shape, status: z.enum(['results', 'unrecognized']) });
const videoContentReportDetail = contentDetailFields.extend({
  report: contentReportMetadata.extend({ content_account_id: z.string().max(128).nullable(),
    content_category: z.enum(databankVideoContentCategories), content_form: z.enum(databankVideoContentForms) }).nullable(),
});
const liveContentReportDetail = contentDetailFields.extend({
  report: contentReportMetadata.extend({ analysis_type: liveAnalysisType, shop_id: z.string().max(128).nullable(),
    publisher_id: z.string().max(128).nullable(), v_task: z.boolean() }).nullable(),
});

const commodityQuery = input.extend({
  page: z.int().positive().max(Math.floor(Number.MAX_SAFE_INTEGER / databankCommodityReportPageSize)).default(1),
  item_type: z.enum(databankCommodityReportItemTypes).optional(),
  cycle: z.enum(databankCommodityReportCycles).optional(),
  report_status: z.enum(databankCommodityReportFilters).optional(),
  keyword: z.string().max(240).refine(keyword => keyword.trim().length > 0).optional(),
  search_by: z.enum(databankCommodityReportSearchFields).optional(),
  sort_by: z.enum(databankCommodityReportSortFields).default('CREATE_TIME'),
  sort_direction: z.enum(databankCommodityReportSortDirections).default('DESC'),
});
const commodityId = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u);
const commodityReportRow = contentReportListRow.extend({
  report_id: commodityId.nullable(),
  item_id: commodityId.nullable(), item_name: z.string().max(240).nullable(),
  item_type: z.enum(databankCommodityReportItemTypes), cycle: z.enum(databankCommodityReportCycles), updated_date: selectedDate.nullable(),
});
const commodityReportList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  page: z.int().positive(), page_size: z.literal(databankCommodityReportPageSize),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean().nullable(),
  item_type: z.enum(databankCommodityReportItemTypes).nullable(),
  cycle: z.enum(databankCommodityReportCycles).nullable(),
  report_status: z.enum(databankCommodityReportFilters).nullable(),
  keyword: z.string().max(240).nullable(), search_by: z.enum(databankCommodityReportSearchFields).nullable(),
  sort_by: z.enum(databankCommodityReportSortFields), sort_direction: z.enum(databankCommodityReportSortDirections),
  rows: z.array(commodityReportRow).max(databankCommodityReportPageSize),
});
const commodityReportDetail = contentDetailFields.extend({
  report: commodityReportRow.extend({
    analysis_mode: z.enum(['single_day', 'cumulative']), selected_start_date: selectedDate.nullable(), selected_end_date: selectedDate.nullable(),
    includes_presale: z.boolean(), crowd_type: z.enum(['all', 'custom', 'strategy']), crowd_id: commodityId.nullable(),
    industry_scope: z.enum(['1', '2', '1,2']).nullable(),
  }).nullable(),
});
const commodityMembersQuery = input.extend({
  offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER - databankCommodityMembersPageLimit).default(0),
  limit: z.int().min(1).max(databankCommodityMembersPageLimit).default(50),
});
const commodityReportMembers = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  report_id: commodityId.nullable(), item_set_id: commodityId.nullable(), item_set_name: z.string().max(240).nullable(),
  cycle: z.enum(databankCommodityReportCycles).nullable(), snapshot_date: selectedDate.nullable(),
  item_set_count: z.int().nonnegative().nullable(), total_count: z.int().nonnegative().nullable(),
  offset: commodityMembersQuery.shape.offset.unwrap(), limit: commodityMembersQuery.shape.limit.unwrap(),
  has_more: z.boolean().nullable(),
  rows: z.array(z.strictObject({
    item_id: brandIdSchema.nullable(), item_name: z.string().max(240).nullable(),
    item_url: z.string().url().nullable(), image_url: z.string().url().max(2048).nullable(),
    details_available: z.boolean(),
  })).max(databankCommodityMembersPageLimit),
});

const itemSetQuery = input.extend({
  page: z.int().positive().max(Math.floor(Number.MAX_SAFE_INTEGER / databankItemSetPageSize)).default(1),
  keyword: z.string().max(240).trim().default(''),
});
const itemSetList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  keyword: z.string().max(240).nullable(), page: z.int().positive(), page_size: z.literal(databankItemSetPageSize),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean().nullable(),
  rows: z.array(z.strictObject({
    item_set_id: commodityId.nullable(), item_set_name: z.string().max(240).nullable(),
    source: commodityId.nullable(), item_set_status: commodityId.nullable(),
    item_count: z.union([z.int().min(0).max(10_000), z.literal('10,000+')]).nullable(), created_date: selectedDate.nullable(),
  })).max(databankItemSetPageSize),
});
const itemSetSelection = z.union([z.string().min(1).max(240), z.int()]).nullable();
const itemSetRuleValues = z.record(z.string(), z.json());
const itemSetRules = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'unrecognized']),
  item_set_id: commodityId.nullable(), item_set_name: z.string().max(240).nullable(),
  rules: z.array(z.strictObject({
    relation: commodityId.nullable(), selection_lv1: itemSetSelection, selection_lv2: itemSetSelection, values: itemSetRuleValues,
  })).max(databankItemSetRuleLimit),
});

const scoreAmount = z.string().regex(databankScoreAmountPattern).nullable();
const groupScope = identitySchema.extend({ base_id: z.string().max(128).nullable(), department_id: z.string().max(128).nullable() });
const scoreBalance = groupScope.extend({ remaining_score: scoreAmount });
const scoreIncomeInput = input.extend({ page: z.int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / databankScoreIncomePageSize))
  .default(1).describe('接收明细的页码，从 1 开始，每页 10 条') });
const scoreIncomeReport = groupScope.extend({
  status: z.enum(['results', 'empty']), page: z.int().positive(), page_size: z.literal(databankScoreIncomePageSize),
  total_count: z.int().nonnegative(), has_more: z.boolean(),
  rows: z.array(z.strictObject({
    income_date: selectedDate.nullable(), expiry_date: selectedDate.nullable(),
    credited_score: scoreAmount, remaining_score: scoreAmount, unused_at_expiry: scoreAmount,
    source: z.string().max(120).nullable(), record_status: z.enum(['active', 'expired']).nullable(),
    source_account_name: z.string().max(240).nullable(), service_order_id: z.string().max(128).nullable(),
    grant_plan_description: z.string().max(500).nullable(),
  })).max(databankScoreIncomePageSize),
});
const tagExpirationInput = input.extend({
  offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER - databankTagExpirationPageLimit).default(0)
    .describe('两份标签列表各自从此偏移量开始，从 0 起算'),
  limit: z.int().min(1).max(databankTagExpirationPageLimit).default(databankTagExpirationPageLimit)
    .describe('每份列表最多返回的标签条数'),
});
const tagExpirationPage = z.strictObject({
  status: z.enum(['results', 'empty', 'permission_denied']), total_count: z.int().nonnegative().nullable(),
  next_offset: z.int().nonnegative().nullable(),
  rows: z.array(z.strictObject({ tag_id: z.string().max(128).nullable(), tag_name: z.string().max(240).nullable() }))
    .max(databankTagExpirationPageLimit),
});
const tagExpirationReport = groupScope.extend({
  offset: tagExpirationInput.shape.offset, limit: tagExpirationInput.shape.limit,
  quota_status: z.enum(['listed', 'not_listed', 'permission_denied']), expiring_quota_count: z.int().nonnegative().nullable(),
  subscribed_tags: tagExpirationPage, expiration_pool: tagExpirationPage,
});

function safeReportValue(value: string | null | undefined, safeText: (value: string) => string) {
  return value != null && safeText(value) === value ? value : null;
}

function contentReportRow(row: {
  id: string | null; name: string | null; startDate: string | null; endDate: string | null; createdDate: string | null;
}, safeText: (value: string) => string) {
  return { report_id: safeReportValue(row.id, safeText), report_name: safeReportValue(row.name, safeText),
    analysis_start_date: databankDate(row.startDate, safeText) ?? null, analysis_end_date: databankDate(row.endDate, safeText) ?? null,
    created_date: databankDate(row.createdDate, safeText) ?? null };
}

function commodityRow(row: CommodityReportRow, safeText: (value: string) => string) {
  return { ...contentReportRow(row, safeText), item_type: row.itemType, item_id: safeReportValue(row.itemId, safeText),
    item_name: safeReportValue(row.itemName, safeText), cycle: row.cycle,
    report_status: row.state, updated_date: databankDate(row.updatedDate, safeText) ?? null, can_view: row.canView };
}

function databankDate(raw: number | string | null, safeText: (value: string) => string): string | undefined {
  const display = String(raw);
  if (safeText(display) !== display || display.startsWith('0000')) return;
  const iso = display.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  return safeText(iso) === iso ? selectedDate.safeParse(iso).data : undefined;
}

function databankMetric(raw: number | null, safeText: (value: string) => string, allowNegative = false): number | null {
  if (typeof raw !== 'number' || Math.abs(raw) > Number.MAX_SAFE_INTEGER || safeText(String(raw)) !== String(raw)) return null;
  return raw >= 0 || allowNegative ? raw : null;
}

function categoryNumber(display: string | null, safeText: (value: string) => string, allowNegative = false): number | null {
  if (display === null || safeText(display) !== display) return null;
  const decimal = display.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(decimal)) return null;
  return databankMetric(Number(decimal), safeText, allowNegative);
}

function ratioFromPercentage(display: string | null, safeText: (value: string) => string, allowNegative = false): number | null {
  const percentage = categoryNumber(display, safeText, allowNegative);
  return percentage === null ? null : databankMetric(Number((percentage / 100).toFixed(4)), safeText, allowNegative);
}

function categoryDetailValue(display: string | null, metric: z.infer<typeof detailMetric>, safeText: (value: string) => string) {
  return metric === 'predicted_consumer_value' || metric === 'unpurchased_to_purchased_ratio'
    ? categoryNumber(display, safeText)
    : ratioFromPercentage(display, safeText, metric === 'week_over_week_growth_rate');
}

function categoryPath(name: string | null, safeText: (value: string) => string) {
  const path = name === null ? '' : safeText(name).trim();
  return path && path !== '--' && path !== '[redacted]' && path.length <= 240 ? path : null;
}

function databankCategory(id: string | null, name: string, safeText: (value: string) => string) {
  return { id: id && safeText(id) === id ? id : null, name: categoryPath(name, safeText) };
}

function overlapRate(source: string | null, display: string | null, safeText: (value: string) => string) {
  const amount = categoryNumber(source, safeText);
  if (source === null || amount === null || amount > 1) return null;
  // Compare the decimal before conversion loses precision at 0 or 1.
  const [decimal, exponent = '0'] = source.trim().toLowerCase().split('e');
  const [whole, fraction = ''] = decimal.replace(/^[+-]/, '').split('.');
  const significant = (whole + fraction).replace(/^0+/, '');
  const order = Number(exponent) + significant.length - fraction.length - 1;
  if (significant && (decimal.startsWith('-') || order > 0 || (order === 0 && !/^10*$/.test(significant)))) return null;
  return ratioFromPercentage(display, safeText);
}

type OpportunityValue = { text: string; source: string } | null;

function opportunityText(value: OpportunityValue, safeText: (value: string) => string) {
  return value && safeText(value.source) === value.source && safeText(value.text) === value.text ? value.text : null;
}

function opportunityCount(value: OpportunityValue, safeText: (value: string) => string) {
  const display = opportunityText(value, safeText);
  if (!display) return null;
  if (display.endsWith('+') && readSycmTableMetric(display.slice(0, -1), 'people') === 100_000_000) return display;
  const amount = readSycmTableMetric(display, 'people');
  return amount !== null && safeText(String(amount)) === String(amount) ? amount : null;
}

function databankReportPage<Row>(
  args: z.output<typeof databankPaging>,
  observed: { date: string; totalCount: number; rows: Row[] } | null,
) {
  const rows = observed?.rows ?? [];
  return {
    status: observed === null ? 'unrecognized' : rows.length ? 'results' : 'empty',
    report_date: observed?.date ?? null, page: args.page, page_size: args.page_size,
    total_count: observed?.totalCount ?? null,
    has_more: observed === null ? null : args.page * args.page_size < observed.totalCount,
    rows,
  } as const;
}

function withDatabankPage<T>(tabId: string | undefined, read: (
  page: PageProbe,
  identity: z.infer<typeof identitySchema>,
  safeText: (text: string) => string,
  safeJson: (data: unknown) => unknown,
  cookies: readonly CookieEntry[],
) => Promise<T>) {
  return withRegisteredMerchantPage(platform, tabId, (page, tab_id, identity, stored) => {
    if (!identity.brandId) throw new CdpPageError('AUTH_UNVERIFIED');
    const scopedIdentity = { platform, tab_id, account_id: identity.accountId, brand_id: identity.brandId } as const;
    const sanitizer = createReportSanitizer(stored.cookies);
    return read(page, scopedIdentity, sanitizer.textWithJson, sanitizer.json, stored.cookies);
  });
}

function readContentReportList(tabId: string | undefined, kind: 'video' | 'live') {
  return withDatabankPage(tabId, async (page, identity, safeText) => {
    const observed = await readDatabankContentReports(page, identity.brand_id, kind, 'list');
    const page_size = databankContentReportPageSize;
    if (observed?.kind !== 'list') return { ...identity, page_size, status: 'unrecognized', keyword: null,
      page: null, total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => ({ ...contentReportRow(row, safeText), report_status: row.state, can_view: row.canView,
      ...(kind === 'live' ? { analysis_type: row.analysisType } : {}) }));
    const { keyword } = observed;
    return { ...identity, page_size, status: rows.length ? 'results' : 'empty',
      keyword: safeText(keyword) === keyword ? keyword : null,
      page: observed.page, total_count: databankMetric(observed.total, safeText), has_more: observed.hasMore, rows };
  });
}

export function registerDatabankTools(server: McpServer): void {
  server.registerTool('taobao_databank_list_brands', {
    description: '读取已登记的天猫品牌数据引擎账号的品牌目录和当前选中品牌。切换品牌请在浏览器中操作。',
    inputSchema: input, outputSchema: brandList, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const brands = await readDatabankBrands(page);
    const current = brands.find(brand => brand.brandId === identity.brand_id);
    if (!current) throw new CdpPageError('IDENTITY_MISMATCH');
    if (current.statusCode === 1) throw new CdpPageError('PERMISSION_DENIED');
    return {
      ...identity,
      brands: brands.filter(brand => safeText(brand.brandId) === brand.brandId).map(brand => {
        const name = brand.brandName === null ? '' : safeText(brand.brandName).trim();
        return {
          brand_id: brand.brandId,
          brand_name: name && name !== '[redacted]' && name.length <= 240 ? name : null,
          status_code: brand.statusCode !== null && safeText(String(brand.statusCode)) === String(brand.statusCode)
            ? brand.statusCode : null,
        };
      }),
    };
  })));

  server.registerTool('taobao_databank_read_current_consumer_assets', {
    description: '读取天猫品牌数据引擎当前品牌的消费者资产总量、认知、兴趣、购买和忠诚卡片，以及当前日期控件。',
    inputSchema: input, outputSchema: assetReport, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const cards = await readDatabankAssetCards(page);
    const readable = cards !== null && !cards.loading && !cards.empty;
    const counts = databankAssetLabels.map(label => {
      const display = readable ? cards.values[label] : undefined;
      if (!display || display.length > 48 || safeText(display) !== display) return null;
      const metric = readSycmTableMetric(display, 'people');
      return metric !== null && safeText(String(metric)) === String(metric) ? metric : null;
    });
    const date = cards && !cards.loading && safeText(cards.date) === cards.date ? cards.date : '';
    const selected_date = selectedDate.safeParse(date).data ?? null;
    const status = cards && !cards.loading && cards.empty ? 'empty' :
      counts.some(value => value !== null) ? 'results' : 'unrecognized';
    const [consumer_assets, awareness, interest, purchase, loyalty] = counts;
    return { ...identity, status, selected_date, consumer_assets, awareness, interest, purchase, loyalty };
  })));

  server.registerTool('taobao_databank_read_current_consumer_asset_trend', {
    description: '读取天猫品牌数据引擎当前品牌的消费者资产日趋势，按每个图表数据点的统计日返回。',
    inputSchema: input, outputSchema: trendReport, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankAssetTrend(page);
    const dates = new Set<string>();
    const points = (observed ?? []).map(point => {
      const date = databankDate(point.thedate, safeText);
      if (!date || dates.has(date)) throw new CdpPageError('PAGE_READ_FAILED');
      dates.add(date);
      const metrics = Object.fromEntries(trendMetricEntries.map(([metric, source]) => {
        const value = databankMetric(point[source], safeText, metric === 'week_over_week_growth_rate');
        return [metric, metric === 'consumer_assets' && !Number.isSafeInteger(value) ? null : value];
      }));
      return trendPoint.parse({ date, ...metrics });
    }).sort((a, b) => a.date.localeCompare(b.date));
    return {
      ...identity, status: observed === null ? 'unrecognized' : points.length ? 'results' : 'empty',
      start_date: points[0]?.date ?? null, end_date: points.at(-1)?.date ?? null, points,
    };
  })));

  server.registerTool('taobao_databank_read_current_consumer_value_kline', {
    description: '读取当前品牌消费者价值预测图中的周 K 或月 K，保留各周期起止日、期初期末值、最低最高值及 60 天移动平均线。',
    inputSchema: input, outputSchema: klineReport, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankConsumerValueKline(page, date => databankDate(date, safeText));
    const dates = new Set<string>();
    let firstDate: string | null = null;
    let lastDate: string | null = null;
    const points = (observed?.points ?? []).map(point => {
      const chart_date = databankDate(point.label, safeText);
      const start_date = databankDate(point.start, safeText);
      const end_date = databankDate(point.end, safeText);
      if (!chart_date || !start_date || !end_date || start_date > end_date || dates.has(chart_date)) {
        throw new CdpPageError('PAGE_READ_FAILED');
      }
      dates.add(chart_date);
      if (firstDate === null || start_date < firstDate) firstDate = start_date;
      if (lastDate === null || end_date > lastDate) lastDate = end_date;
      return {
        chart_date, start_date, end_date,
        opening_value: databankMetric(point.open, safeText),
        closing_value: databankMetric(point.close, safeText),
        low_value: databankMetric(point.low, safeText),
        high_value: databankMetric(point.high, safeText),
        predicted_value_moving_average_60_days: databankMetric(point.movingAverage, safeText),
      };
    }).sort((a, b) => a.chart_date.localeCompare(b.chart_date));
    return {
      ...identity, granularity: observed?.granularity ?? null,
      status: observed === null ? 'unrecognized' : points.length ? 'results' : 'empty',
      start_date: firstDate, end_date: lastDate, points,
    };
  })));

  server.registerTool('taobao_databank_read_current_category_assets', {
    description: '分页读取当前品牌「各二级类目消费者资产详情」的已加载结果，沿用页面选中的统计日和类目搜索。',
    inputSchema: categoryInput, outputSchema: categoryReport, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const result = await readDatabankCategoryAssets(page, context => {
      const date = databankDate(context.date, safeText);
      const search = args.category_search ?? context.search ?? '';
      if (!date || /[\uD800-\uDFFF]/u.test(search) || safeText(search) !== search) return undefined;
      return { date, search };
    });
    const first = (args.page - 1) * args.page_size;
    const end = first + args.page_size;
    const rows = (result?.rows ?? []).slice(first, end).map(row => {
      const display = row.assets === null ? '' : String(row.assets);
      const parsed = display && safeText(display) === display ? readSycmTableMetric(display, 'people') : null;
      const path = row.name === null ? '' : safeText(row.name).trim();
      return {
        category_id: safeText(row.id) === row.id ? row.id : null,
        category_path: path && path !== '[redacted]' && path.length <= 240 ? path : null,
        consumer_assets: parsed !== null && safeText(String(parsed)) === String(parsed) ? parsed : null,
        week_over_week_growth_rate: ratioFromPercentage(row.growth, safeText, true),
        unpurchased_to_purchased_ratio: categoryNumber(row.ratio, safeText),
        weekly_relationship_deepening_rate: ratioFromPercentage(row.deepening, safeText),
      };
    });
    return {
      ...identity, status: result === null ? 'unrecognized' : rows.length ? 'results' : 'empty',
      report_date: result?.date ?? null, verified_category_search: result?.search ?? null, page: args.page, page_size: args.page_size,
      total_count: result?.rows.length ?? null, has_more: result === null ? null : end < result.rows.length, rows,
    };
  })));

  server.registerTool('taobao_databank_read_current_category_asset_detail', {
    description: '读取当前展开的二级类目资产概况和当前选中的趋势，返回自有品牌及页面可见的同行业 TOP5 品牌平均。',
    inputSchema: categoryDetailInput, outputSchema: categoryDetailReport, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCategoryAssetDetail(page, context => {
      if ((args.category_id && args.category_id !== context.id) || safeText(context.id) !== context.id) return undefined;
      return databankDate(context.date, safeText);
    });
    const overview = (observed?.overview ?? []).map(row => ({
      metric: row.metric,
      own_value: categoryDetailValue(row.own, row.metric, safeText),
      benchmark_value: categoryDetailValue(row.benchmark, row.metric, safeText),
    }));
    const dates = new Set<string>();
    const points = observed?.points.map(point => {
      const date = databankDate(point.date, safeText);
      if (!date || dates.has(date)) throw new CdpPageError('PAGE_READ_FAILED');
      dates.add(date);
      return {
        date,
        own_value: categoryDetailValue(point.own, observed.metric, safeText),
        benchmark_value: categoryDetailValue(point.benchmark, observed.metric, safeText),
      };
    }).sort((a, b) => a.date.localeCompare(b.date)) ?? [];
    const path = observed?.name == null ? '' : safeText(observed.name).trim();
    return {
      ...identity, benchmark_scope: 'same_industry_top5_average',
      status: observed === null ? 'unrecognized' : overview.length || points.length ? 'results' : 'empty',
      report_date: observed?.date ?? null, category_id: observed?.id ?? null,
      category_path: path && path !== '[redacted]' && path.length <= 240 ? path : null,
      overview,
      trend: observed && {
        metric: observed.metric, own_visible: observed.selection.own, benchmark_visible: observed.selection.benchmark,
        start_date: points[0]?.date ?? null, end_date: points.at(-1)?.date ?? null, points,
      },
    };
  })));

  server.registerTool('taobao_databank_read_current_category_asset_volumes', {
    description: '分页读取当前品牌「各二级类目消费者资产」矩形图的类目资产规模。沿用页面统计日。',
    inputSchema: databankPaging, outputSchema: categoryVolumes, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCategoryChart(page, 'volumes', args, context => databankDate(context.date, safeText));
    const { rows, ...metadata } = databankReportPage(args, observed);
    return {
      ...identity, ...metadata,
      rows: rows.map(row => {
        const display = row.source !== null && safeText(row.source) === row.source && row.value !== null &&
          safeText(row.value) === row.value ? row.value : '';
        const count = readSycmTableMetric(display, 'people');
        return {
          category_id: row.id && safeText(row.id) === row.id ? row.id : null,
          category_path: categoryPath(row.name, safeText),
          consumer_assets: count !== null && safeText(String(count)) === String(count) ? count : null,
        };
      }),
    };
  })));

  server.registerTool('taobao_databank_read_current_category_consumer_overlap', {
    description: '分页读取当前所选二级类目与其他类目的活跃消费者重合度。分母为所选类目的活跃消费者人数。',
    inputSchema: categoryOverlapInput, outputSchema: categoryOverlap, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCategoryChart(page, 'overlap', args, context => {
      if ((args.category_id && args.category_id !== context.categoryId && !context.unscopedError) ||
          (context.categoryId && safeText(context.categoryId) !== context.categoryId)) return undefined;
      return databankDate(context.date, safeText);
    });
    const { rows, ...metadata } = databankReportPage(args, observed);
    return {
      ...identity, ...metadata, overlap_basis: 'selected_category_active_consumers',
      selected_category_id: observed?.category?.id ?? null,
      selected_category_path: categoryPath(observed?.category?.name ?? null, safeText),
      rows: rows.map(row => ({
        category_path: categoryPath(row.name, safeText), overlap_rate: overlapRate(row.source, row.value, safeText),
      })),
    };
  })));

  server.registerTool('taobao_databank_read_current_opportunity_audiences', {
    description: '读取当前品牌「品牌增长机会发现」中的高潜、内容及流失购买与忠诚人群人数和分组指标。',
    inputSchema: input, outputSchema: opportunityAudiences, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankOpportunityAudiences(page, date => databankDate(date, safeText));
    const groups = observed?.rows.map(row => {
      const count = opportunityCount(row.count, safeText);
      return {
        group: row.group,
        count_state: row.state === 'available' && count === null ? 'unavailable' as const : row.state,
        consumer_count: count,
        segments: row.segments.map(segment => {
          const display = opportunityText(segment.share, safeText);
          const share = display ? readSycmTableMetric(display, 'ratio') : null;
          return {
            segment: segment.metric, consumer_count: count === null ? null : opportunityCount(segment.count, safeText),
            share: typeof share === 'number' && safeText(String(share)) === String(share) ? share : null,
          };
        }),
      };
    }) ?? [];
    const hasMeasures = groups.some(group => group.count_state === 'below_threshold' || group.consumer_count !== null ||
      group.segments.some(segment => segment.consumer_count !== null || segment.share !== null));
    return { ...identity, status: observed === null ? 'unrecognized' : hasMeasures ? 'results' : 'empty',
      report_date: observed?.date ?? null, groups };
  })));

  server.registerTool('taobao_databank_read_current_industry_ranking', {
    description: '分页读取消费者资产卡片当前统计日的行业排名，包括可核对的完整行业名和页面显示的名次。',
    inputSchema: databankPaging, outputSchema: industryRanking, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankIndustryRanking(page, args, date => databankDate(date, safeText));
    const { rows, ...metadata } = databankReportPage(args, observed);
    return {
      ...identity, ...metadata,
      rows: rows.map(row => {
        const industry = categoryPath(row.name, safeText);
        const rankDisplay = row.rank && row.rank !== '-' && row.rank !== '--' && safeText(row.rank) === row.rank
          ? row.rank : null;
        const numeric = rankDisplay && /^\d+$/.test(rankDisplay) ? Number(rankDisplay) : null;
        const rank = numeric !== null && Number.isSafeInteger(numeric) && numeric > 0 &&
          safeText(String(numeric)) === String(numeric) ? numeric : null;
        return {
          industry_name: industry, industry_name_complete: row.complete && industry !== null && industry === row.name,
          rank, rank_display: rankDisplay,
        };
      }),
    };
  })));

  server.registerTool('taobao_databank_read_current_value_forecast_context', {
    description: '读取已打开的「消费者资产价值预测」弹窗的统计日、所选行业、可选行业与可核对的下降提示。',
    inputSchema: databankPaging, outputSchema: forecastContext, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankForecastContext(page, args, date => databankDate(date, safeText));
    const { rows, ...metadata } = databankReportPage(args, observed);
    const industry = (row: (typeof rows)[number]) => ({
      industry_id: row.id && safeText(row.id) === row.id ? row.id : null,
      name: categoryPath(row.name, safeText),
    });
    return {
      ...identity, ...metadata,
      selected_industry: observed?.selected ? industry(observed.selected) : null,
      industries: rows.map(industry), report_frame_status: observed?.sheet ?? null, warnings: observed?.warnings ?? null,
    };
  })));

  server.registerTool('taobao_databank_read_current_journey_trend', {
    description: '读取数据银行链路分析中标准 AIPL 当前日期、品类和阶段的消费者变化趋势。请先在浏览器中切换到所需报表。',
    inputSchema: input, outputSchema: journeyTrendReport, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankJourneyTrend(page);
    const unrecognized = { ...identity, status: 'unrecognized', report_date: null, category: null, stage: null,
      start_date: null, end_date: null, points: [] } as const;
    const report_date = observed && databankDate(observed.reportDate, safeText);
    if (!observed || !report_date) return unrecognized;
    const points = [];
    for (const point of observed.points) {
      const date = databankDate(point.date, safeText);
      if (!date) return unrecognized;
      points.push({ date, available: point.available,
        consumer_count: categoryNumber(point.total, safeText), added_consumer_count: categoryNumber(point.added, safeText),
        decreased_consumer_count: categoryNumber(point.decreased, safeText, true),
        active_purchase_consumer_count: categoryNumber(point.active, safeText),
      });
    }
    const dates = points.map(point => point.date).sort();
    return { ...identity, status: points.length ? 'results' : 'empty', report_date,
      category: databankCategory(observed.categoryId, observed.categoryName, safeText),
      stage: databankJourneyStages[observed.stage][0], start_date: dates[0] ?? null, end_date: dates.at(-1) ?? null, points,
    };
  })));

  server.registerTool('taobao_databank_read_current_asset_flow_cohorts', {
    description: '读取数据银行资产流转报表中当前日期区间和二级品类的期初、期末 AIPL 人群规模。请先在浏览器中打开所需报表。',
    inputSchema: input, outputSchema: assetFlowCohorts, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankAssetFlowCohorts(page);
    const start_date = observed && databankDate(observed.startDate, safeText);
    const end_date = observed && databankDate(observed.endDate, safeText);
    if (!observed || !start_date || !end_date) {
      return { ...identity, status: 'unrecognized', start_date: null, end_date: null, category: null, cohorts: [] };
    }
    const cohorts = observed.cohorts.map(({ stage, initial, final }) => ({ stage,
      initial_consumer_count: categoryNumber(initial, safeText), final_consumer_count: categoryNumber(final, safeText),
    }));
    return { ...identity, status: cohorts.length ? 'results' : 'empty', start_date, end_date,
      category: databankCategory(observed.categoryId, observed.categoryName, safeText), cohorts,
    };
  })));

  server.registerTool('taobao_databank_read_current_asset_flow_transitions', {
    description: '读取数据银行资产流转报表当前显示的流转人数、流转率和环比流转率。展开后也可读取流失行。',
    inputSchema: input, outputSchema: assetFlowTransitions, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankAssetFlowTransitions(page);
    const selected_start_date = observed && databankDate(observed.startDate, safeText);
    const selected_end_date = observed && databankDate(observed.endDate, safeText);
    if (!observed || !selected_start_date || !selected_end_date) {
      return { ...identity, status: 'unrecognized', selected_start_date: null, selected_end_date: null,
        selected_category: null, data_period_status: null, display_mode: null, calculating_stages: [], transitions: [] };
    }
    const percentage = (raw: string | null) => {
      if (raw === null || safeText(raw) !== raw) return null;
      const [digits, exponent = '0'] = raw.trim().split(/[eE]/);
      const ratio = Number(digits + 'e' + String(Number(exponent) - 2));
      return ratio === 0 && /[1-9]/.test(digits) ? null : databankMetric(ratio, safeText);
    };
    const transitions = observed.rows.map(row => ({ from_stage: row.from, to_stage: row.to,
      consumer_count: categoryNumber(row.count, safeText), transfer_rate: percentage(row.rate),
      comparison_transfer_rate: percentage(row.comparisonRate),
    }));
    const status = transitions.length === 0 ? 'calculating' : observed.pending.length ? 'partial' : 'results';
    return { ...identity, status, selected_start_date, selected_end_date,
      selected_category: databankCategory(observed.categoryId, observed.categoryName, safeText),
      data_period_status: transitions.length ? 'unverified' : null, display_mode: observed.mode,
      calculating_stages: observed.pending, transitions,
    };
  })));

  server.registerTool('taobao_databank_read_current_campaign_crowds', {
    description: '读取数据银行营销活动沉淀人群列表当前页的活动类型、覆盖人数、计算状态、创建日期及可查看的直播短视频报告。',
    inputSchema: input, outputSchema: campaignCrowdReport, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCampaignCrowds(page);
    const page_size = databankCampaignPageSize;
    if (!observed) {
      return { ...identity, status: 'unrecognized', verified_keyword: null, page: null, page_size,
        total_count: null, has_more: null, rows: [] };
    }
    const rows = observed.rows.map(row => {
      const display = row.countDisplay;
      const count = display !== null && safeText(display) === display ? readSycmTableMetric(display, 'people') : null;
      const crowd_id = safeText(row.id) === row.id ? row.id : null;
      const report = row.liveVideoReport;
      return {
        crowd_id,
        crowd_name: row.name !== null && safeText(row.name) === row.name ? row.name.trim() : null,
        activity_type: row.activity, calculation_status: row.state,
        platform_status_code: databankMetric(row.stateCode, safeText, true),
        covered_consumer_count: typeof count === 'number' && Number.isSafeInteger(count) ? databankMetric(count, safeText) : null,
        created_date: databankDate(row.createdDate, safeText) ?? null,
        ...(crowd_id && report && safeText(report.id) === report.id && {
          live_video_report: { report_id: report.id, created_date: databankDate(report.createdDate, safeText) ?? null },
        }),
      };
    });
    return { ...identity, status: rows.length ? 'results' : 'empty',
      verified_keyword: safeText(observed.keyword) === observed.keyword ? observed.keyword : null,
      page: observed.page, page_size, total_count: observed.total, has_more: observed.page < Math.ceil(observed.total / page_size), rows,
    };
  })));

  server.registerTool('taobao_databank_read_current_marketing_crowd_insight', {
    description: '读取数据银行营销沉淀人群透视的活动日期、覆盖人数、各类消费者数据截止日和可分析状态。',
    inputSchema: input, outputSchema: marketingInsightReport, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankMarketingInsight(page);
    const activity_start_date = observed && databankDate(observed.startDate, safeText);
    const activity_end_date = observed && databankDate(observed.endDate, safeText);
    if (!observed || !activity_start_date || !activity_end_date) {
      return { ...identity, status: 'unrecognized', crowd_id: null, displayed_crowd_name: null,
        activity_start_date: null, activity_end_date: null, selected_cohort: null, cohorts: [] };
    }
    const displayedName = observed.displayedName;
    return { ...identity, status: 'results',
      crowd_id: safeText(observed.crowdId) === observed.crowdId ? observed.crowdId : null,
      displayed_crowd_name: displayedName !== null && safeText(displayedName) === displayedName ? displayedName.trim() : null,
      activity_start_date, activity_end_date, selected_cohort: observed.selected,
      cohorts: observed.cohorts.map(row => ({ cohort: row.cohort,
        covered_consumer_count: categoryNumber(row.count, safeText),
        latest_data_date: databankDate(row.latestDate, safeText) ?? null, available_for_analysis: row.available,
      })),
    };
  })));

  server.registerTool('taobao_databank_read_current_campaign_crowd_source', {
    description: '读取数据银行活动人群详情的圈选日期、直播或短视频来源编号，以及营销平台各规则的触点。',
    inputSchema: campaignSourceInput, outputSchema: campaignSourceReport, annotations: { readOnlyHint: true },
  }, ({ tab_id, rule_offset, rule_limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCampaignSource(page, rule_offset, rule_limit);
    const unrecognized = { ...identity, status: 'unrecognized', crowd_id: null, crowd_name: null, activity_type: null,
      selection_start_date: null, selection_end_date: null, source_scope: null, source_ids: [] };
    if (!observed) return unrecognized;
    const safeValue = (value: string) => safeText(value) === value ? value : null;
    const campaign = { ...identity, status: 'results', crowd_id: safeValue(observed.crowdId),
      crowd_name: safeValue(observed.name)?.trim() ?? null, activity_type: observed.type };
    if (observed.type === 'marketing_platform') {
      const next = observed.ruleOffset + observed.marketingRules.length;
      return { ...campaign, selection_start_date: null, selection_end_date: null, source_scope: null, source_ids: [],
        marketing_rule_page: { offset: observed.ruleOffset, total: observed.ruleTotal,
          next_offset: next < observed.ruleTotal ? next : null },
        marketing_rules: observed.marketingRules.map(rule => ({
          start_date: databankDate(rule.startDate, safeText) ?? null, end_date: databankDate(rule.endDate, safeText) ?? null,
          touchpoint_levels: rule.touchpointLevels.map(level => level.map(({ id, name }) => ({
            id: safeValue(id), name: name === null ? null : safeValue(name)?.trim() ?? null,
          }))),
        })),
      };
    }
    const start = databankDate(observed.startDate, safeText);
    const end = databankDate(observed.endDate, safeText);
    if (!start || !end) return unrecognized;
    return { ...campaign, selection_start_date: start, selection_end_date: end,
      source_scope: observed.sourceScope, source_ids: observed.sourceIds.map(safeValue) };
  })));

  server.registerTool('taobao_databank_read_current_live_video_report', {
    description: '读取数据银行当前直播或短视频报告的编号、创建日、关联活动及圈选来源。',
    inputSchema: input, outputSchema: liveVideoReport, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankLiveVideoReport(page);
    const start = observed && databankDate(observed.startDate, safeText);
    const end = observed && databankDate(observed.endDate, safeText);
    if (!observed || !start || !end) {
      return { ...identity, status: 'unrecognized', crowd_id: null, crowd_name: null, activity_type: null,
        report_id: null, report_created_date: null, selection_start_date: null, selection_end_date: null,
        source_scope: null, source_ids: [] };
    }
    const safeValue = (value: string) => safeText(value) === value ? value : null;
    return { ...identity, status: 'results', crowd_id: safeValue(observed.crowdId), crowd_name: safeValue(observed.name)?.trim() ?? null,
      activity_type: observed.type, report_id: safeValue(observed.reportId),
      report_created_date: databankDate(observed.reportCreatedDate, safeText) ?? null,
      selection_start_date: start, selection_end_date: end, source_scope: observed.sourceScope, source_ids: observed.sourceIds.map(safeValue) };
  })));

  server.registerTool('taobao_databank_read_current_campaign_calendar', {
    description: '读取数据银行大促复盘的全年活动日历，保留当前筛选、预热日、活动日及可打开的报告编号。',
    inputSchema: campaignCalendarInput, outputSchema: campaignCalendarReport, annotations: { readOnlyHint: true },
  }, ({ tab_id, offset, limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCampaignCalendar(page, offset, limit);
    const available = observed?.status === 'results' && databankDate(observed.availableDate, safeText);
    if (!observed || observed.status === 'unavailable' || !available) {
      return { ...identity, status: observed?.status === 'unavailable' ? 'unavailable' : 'unrecognized',
        year: null, available_date: null, keyword: null, activity_type_filter: null, selected_statuses: [],
        offset, total_count: null, next_offset: null, rows: [] };
    }
    const safeValue = (value: string | null) => value !== null && safeText(value) === value ? value : null;
    const safeDate = (value: string | null) => databankDate(value, safeText) ?? null;
    const rows = observed.rows.map(row => ({
      activity_id: safeValue(row.activityId), report_id: safeValue(row.reportId), activity_name: safeValue(row.name),
      activity_type: row.type, activity_status: row.status, activity_channel: row.channel,
      preheat_start_date: safeDate(row.preheatStart), preheat_end_date: safeDate(row.preheatEnd),
      activity_start_date: safeDate(row.activityStart), activity_end_date: safeDate(row.activityEnd), calendar_months: row.months,
    }));
    const next = offset + rows.length;
    return { ...identity, status: observed.total ? 'results' : 'empty', year: observed.year, available_date: available,
      keyword: safeValue(observed.keyword), activity_type_filter: observed.type, selected_statuses: observed.filters,
      offset, total_count: observed.total, next_offset: next < observed.total ? next : null, rows };
  })));

  server.registerTool('taobao_databank_read_current_campaign_report', {
    description: '读取数据银行当前大促活动报告的活动阶段、统计截止日、分析起止日和目标人群。',
    inputSchema: input, outputSchema: campaignReport, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCampaignReport(page);
    if (!observed) return { ...identity, status: 'unrecognized', report_id: null, activity_id: null, activity_name: null,
      activity_status: null, report_created_date: null, available_date: null, preheat_start_date: null, preheat_end_date: null,
      activity_start_date: null, activity_end_date: null, analysis_start_date: null, analysis_end_date: null,
      analysis_stage: null, target_crowd: null };
    const safeValue = (value: string | null) => value !== null && safeText(value) === value ? value : null;
    const safeDate = (value: string | null) => databankDate(value, safeText) ?? null;
    const { activity } = observed;
    return { ...identity, status: 'results', report_id: safeValue(observed.reportId), activity_id: safeValue(activity.id),
      activity_name: safeValue(activity.name), activity_status: activity.status, report_created_date: safeDate(activity.createdDate),
      available_date: safeDate(observed.availableDate), preheat_start_date: safeDate(activity.preheatStart),
      preheat_end_date: safeDate(activity.preheatEnd), activity_start_date: safeDate(activity.activityStart),
      activity_end_date: safeDate(activity.activityEnd), analysis_start_date: safeDate(observed.analyzeStart),
      analysis_end_date: safeDate(observed.analyzeEnd), analysis_stage: observed.stage,
      target_crowd: activity.targetId ? { crowd_id: safeValue(activity.targetId), crowd_name: safeValue(activity.targetName),
        comparison_enabled: observed.compare } : null };
  })));

  server.registerTool('taobao_databank_list_purchased_member_reports', {
    description: '列出数据银行当前品牌粉丝会员分析的已购应用报告。',
    inputSchema: input.extend({ offset: z.int().min(0).max(databankCalendarLimit).default(0), limit: z.int().min(1).max(100).default(50) }),
    outputSchema: purchasedMemberReportList, annotations: { readOnlyHint: true },
  }, ({ tab_id, offset, limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankPurchasedMemberReports(page, identity.brand_id, { offset, limit });
    if (observed?.kind !== 'list') return { ...identity, status: 'unrecognized', offset,
      total_count: null, next_offset: null, current_report_id: null, rows: [] };
    const safeValue = (value: string | null) => value !== null && safeText(value) === value ? value : null;
    const rows = observed.rows.map(row => ({ report_id: safeValue(row.reportId), report_name: safeValue(row.reportName) }));
    const next = offset + rows.length;
    return { ...identity, status: observed.total ? 'results' : 'empty', current_report_id: safeValue(observed.currentId),
      offset, total_count: observed.total, next_offset: next < observed.total ? next : null, rows };
  })));

  server.registerTool('taobao_databank_read_current_purchased_member_report', {
    description: '读取数据银行当前已购会员应用报告的统计日、展示类型和工作簿数。',
    inputSchema: input, outputSchema: purchasedMemberReportDetails, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankPurchasedMemberReports(page, identity.brand_id, null);
    if (observed?.kind !== 'detail') return { ...identity, status: 'unrecognized', report: null };
    const { reportId, reportName, selectedDate: date, availableDates, renderer, workbookCount } = observed.report;
    return { ...identity, status: 'results', report: {
      report_id: safeText(reportId) === reportId ? reportId : null,
      report_name: safeText(reportName) === reportName ? reportName : null,
      selected_date: databankDate(date, safeText) ?? null,
      available_dates: availableDates.filter(day => databankDate(day, safeText) !== undefined),
      renderer, workbook_count: databankMetric(workbookCount, safeText),
    } };
  })));

  server.registerTool('taobao_databank_list_current_video_content_reports', {
    description: '按已提交的关键词和当前页读取数据银行内容分析的短视频及图文自定义报告目录。',
    inputSchema: input, outputSchema: videoContentReportList, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => readContentReportList(tab_id, 'video')));

  server.registerTool('taobao_databank_read_current_video_content_report', {
    description: '读取数据银行内容分析当前自定义报告的编号、分析时段、创建日期及已选内容筛选。',
    inputSchema: input, outputSchema: videoContentReportDetail, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankContentReports(page, identity.brand_id, 'video', 'detail');
    if (observed?.kind !== 'detail') return { ...identity, status: 'unrecognized', report: null };
    const { report } = observed;
    const account = report.contentAccountId;
    return { ...identity, status: 'results', report: { ...contentReportRow(report, safeText),
      content_account_id: account !== null && safeText(account) === account ? account : null,
      content_category: report.category, content_form: report.form } };
  })));

  server.registerTool('taobao_databank_list_current_live_content_reports', {
    description: '按已提交的关键词和当前页读取数据银行直播分析的自定义报告目录。',
    inputSchema: input, outputSchema: liveContentReportList, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => readContentReportList(tab_id, 'live')));

  server.registerTool('taobao_databank_read_current_live_content_report', {
    description: '读取数据银行直播分析当前自定义报告的类型、分析时段、店铺及发布者筛选。',
    inputSchema: input, outputSchema: liveContentReportDetail, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankContentReports(page, identity.brand_id, 'live', 'detail');
    if (observed?.kind !== 'live_detail') return { ...identity, status: 'unrecognized', report: null };
    const { report } = observed;
    const safeLabel = (value: string | null) => value !== null && safeText(value) === value ? value : null;
    return { ...identity, status: 'results', report: { ...contentReportRow(report, safeText), analysis_type: report.analysisType,
      shop_id: safeLabel(report.shopId), publisher_id: safeLabel(report.publisherId), v_task: report.vTask } };
  })));

  server.registerTool('taobao_databank_list_commodity_analysis_reports', {
    description: '在数据银行自定义商品分析页查询报告，支持指定页码、分类、类型、状态、搜索字段和排序。',
    inputSchema: commodityQuery, outputSchema: commodityReportList, annotations: { readOnlyHint: true },
  }, (args) => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const search_by = args.keyword ? args.search_by ?? 'Report' : null;
    const observed = await readDatabankCommodityReports(page, identity.brand_id, { page: args.page,
      itemType: args.item_type, cycle: args.cycle, status: args.report_status, keyword: args.keyword, searchBy: search_by ?? undefined,
      sortBy: args.sort_by, sortDirection: args.sort_direction });
    const request = { ...identity, page: args.page, page_size: databankCommodityReportPageSize,
      item_type: args.item_type ?? null, cycle: args.cycle ?? null, report_status: args.report_status ?? null,
      keyword: safeReportValue(args.keyword, safeText), search_by, sort_by: args.sort_by, sort_direction: args.sort_direction };
    if (observed?.kind !== 'list') return { ...request, status: 'unrecognized', total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => commodityRow(row, safeText));
    return { ...request, status: rows.length ? 'results' : 'empty',
      total_count: databankMetric(observed.total, safeText), has_more: observed.hasMore, rows };
  })));

  server.registerTool('taobao_databank_read_current_commodity_analysis_report', {
    description: '读取数据银行当前自定义商品分析报告的资料、单日或累计日期、消费者人群和预购口径。',
    inputSchema: input, outputSchema: commodityReportDetail, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCommodityReports(page, identity.brand_id, null);
    if (observed?.kind !== 'detail') return { ...identity, status: 'unrecognized', report: null };
    const { report } = observed;
    return { ...identity, status: 'results', report: { ...commodityRow(report, safeText), analysis_mode: report.analysisMode,
      selected_start_date: databankDate(report.selectedStartDate, safeText) ?? null,
      selected_end_date: databankDate(report.selectedEndDate, safeText) ?? null, includes_presale: report.includesPresale,
      crowd_type: report.crowdType, crowd_id: safeReportValue(report.crowdId, safeText), industry_scope: report.industryScope } };
  })));

  server.registerTool('taobao_databank_list_current_commodity_report_items', {
    description: '读取数据银行当前商品集分析报告的涵盖商品。追踪报告使用最近一次产出日期，支持按偏移量分批读取商品编号、名称、链接和图片。',
    inputSchema: commodityMembersQuery, outputSchema: commodityReportMembers, annotations: { readOnlyHint: true },
  }, ({ tab_id, offset, limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankCommodityReportMembers(page, identity.brand_id, { offset, limit });
    const scope = { ...identity, offset, limit };
    if (!observed) return { ...scope, status: 'unrecognized', report_id: null, item_set_id: null, item_set_name: null,
      cycle: null, snapshot_date: null, item_set_count: null, total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => {
      const itemId = safeReportValue(row.id, safeText);
      return { item_id: itemId, item_name: safeReportValue(row.name, safeText),
        item_url: itemId ? safeReportValue(`https://item.taobao.com/item.htm?id=${itemId}`, safeText) : null,
        image_url: safeReportValue(row.imageUrl, safeText), details_available: row.detailsAvailable };
    });
    return { ...scope, status: rows.length ? 'results' : 'empty', report_id: safeReportValue(observed.reportId, safeText),
      item_set_id: safeReportValue(observed.itemSetId, safeText), item_set_name: safeReportValue(observed.itemSetName, safeText),
      cycle: observed.cycle, snapshot_date: databankDate(observed.snapshotDate, safeText) ?? null,
      item_set_count: databankMetric(observed.itemSetCount, safeText), total_count: databankMetric(observed.total, safeText),
      has_more: observed.hasMore, rows };
  })));

  server.registerTool('taobao_databank_list_item_sets', {
    description: '在数据银行商品集管理页按商品集名称和页码查询目录，返回来源、状态、可见商品数量和创建日期。',
    inputSchema: itemSetQuery, outputSchema: itemSetList, annotations: { readOnlyHint: true },
  }, ({ tab_id, page: pageNumber, keyword }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankItemSets(page, identity.brand_id, { page: pageNumber, keyword });
    const scope = { ...identity, keyword: safeReportValue(keyword, safeText), page: pageNumber, page_size: databankItemSetPageSize };
    if (observed?.kind !== 'list') return { ...scope, status: 'unrecognized', total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => ({
      item_set_id: safeReportValue(row.id, safeText), item_set_name: safeReportValue(row.name, safeText),
      source: safeReportValue(row.source, safeText), item_set_status: safeReportValue(row.state, safeText),
      item_count: typeof row.itemCount === 'string' ? safeReportValue(row.itemCount, safeText) : databankMetric(row.itemCount, safeText),
      created_date: databankDate(row.createdDate, safeText) ?? null,
    }));
    return { ...scope, status: rows.length ? 'results' : 'empty', total_count: databankMetric(observed.total, safeText),
      has_more: observed.hasMore, rows };
  })));

  server.registerTool('taobao_databank_read_current_item_set_rules', {
    description: '读取数据银行当前只读商品集的已保存条件，返回有序的一级、二级分类、交并差关系和参数对象。',
    inputSchema: input, outputSchema: itemSetRules, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText, safeJson) => {
    const observed = await readDatabankItemSets(page, identity.brand_id, null);
    if (observed?.kind !== 'detail') return { ...identity, status: 'unrecognized', item_set_id: null, item_set_name: null, rules: [] };
    const safeSelection = (value: string | number | null) =>
      value !== null && safeText(String(value)) === String(value) ? value : null;
    const rules = observed.rules.map(rule => ({
      relation: safeReportValue(rule.relation, safeText), selection_lv1: safeSelection(rule.selectionLv1),
      selection_lv2: safeSelection(rule.selectionLv2), values: itemSetRuleValues.parse(safeJson(rule.values)),
    }));
    return { ...identity, status: 'results', item_set_id: safeReportValue(observed.id, safeText),
      item_set_name: safeReportValue(observed.name, safeText), rules };
  })));

  server.registerTool('taobao_databank_read_current_score_balance', {
    description: '读取天猫品牌数据银行当前权益页的剩余算力券，使用已登记浏览器会话的品牌和分组。',
    inputSchema: input, outputSchema: scoreBalance, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText, _safeJson, cookies) => {
    const observed = await readDatabankScore(page, identity.account_id, identity.brand_id, null, cookies);
    if (observed.kind !== 'balance') throw new CdpPageError('PAGE_READ_FAILED');
    return { ...identity, base_id: safeReportValue(observed.baseId, safeText), department_id: safeReportValue(observed.departmentId, safeText),
      remaining_score: safeReportValue(observed.remainingScore, safeText) };
  })));

  server.registerTool('taobao_databank_list_current_score_income', {
    description: '分页读取天猫品牌数据银行当前权益页的算力券接收明细，包括到账、到期、额度、来源和状态。',
    inputSchema: scoreIncomeInput, outputSchema: scoreIncomeReport, annotations: { readOnlyHint: true },
  }, ({ tab_id, page: pageNumber }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText, _safeJson, cookies) => {
    const observed = await readDatabankScore(page, identity.account_id, identity.brand_id, pageNumber, cookies);
    if (observed.kind !== 'income') throw new CdpPageError('PAGE_READ_FAILED');
    const rows = observed.rows.map(row => {
      const remaining = safeReportValue(row.remainingAmount, safeText);
      return { income_date: databankDate(row.incomeDate, safeText) ?? null, expiry_date: databankDate(row.expireDate, safeText) ?? null,
        credited_score: safeReportValue(row.amount, safeText), remaining_score: remaining,
        unused_at_expiry: row.status === 'expired' ? remaining : null, source: safeReportValue(row.sourceName, safeText),
        record_status: row.status, source_account_name: safeReportValue(row.accountName, safeText),
        service_order_id: safeReportValue(row.serviceOrderId, safeText), grant_plan_description: safeReportValue(row.grantPlanDescription, safeText) };
    });
    const page_size = databankScoreIncomePageSize;
    return { ...identity, base_id: safeReportValue(observed.baseId, safeText), department_id: safeReportValue(observed.departmentId, safeText),
      status: rows.length ? 'results' : 'empty',
      page: pageNumber, page_size, total_count: observed.total, has_more: pageNumber * page_size < observed.total, rows };
  })));

  server.registerTool('taobao_databank_read_current_tag_expiration', {
    description: '读取天猫品牌数据银行当前到期标签管理页的即将到期用量、在用标签和标签过期池，保留平台顺序。',
    inputSchema: tagExpirationInput, outputSchema: tagExpirationReport, annotations: { readOnlyHint: true },
  }, ({ tab_id, offset, limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText, _safeJson, cookies) => {
    const result = await readDatabankTagExpiration(page, identity.account_id, identity.brand_id, offset, limit, cookies);
    const project = (section: typeof result.subscribed) => ({
      status: section.status, total_count: section.total,
      next_offset: section.total !== null && offset + section.rows.length < section.total ? offset + section.rows.length : null,
      rows: section.rows.map(row => ({ tag_id: safeReportValue(row.id, safeText), tag_name: safeReportValue(row.name, safeText) })),
    });
    return { ...identity, base_id: safeReportValue(result.baseId, safeText), department_id: safeReportValue(result.departmentId, safeText),
      offset, limit, quota_status: result.quotaStatus, expiring_quota_count: databankMetric(result.willExpireCount, safeText),
      subscribed_tags: project(result.subscribed), expiration_pool: project(result.expirationPool) };
  })));
}

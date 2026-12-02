#!/usr/bin/env node
import "./env.js"; // loads .env into process.env if present (no-op otherwise)
import { registerSkillResources } from "./skill-resources.js";
import { randomUUID } from 'node:crypto';
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { alimamaLoginTool } from "./tools/alimama-login.js";
import { checkCookieStatusTool } from "./tools/check-cookie-status.js";
import { pageToolResponse, registerBrowserPageTools } from "./tools/browser-page.js";
import { registerTaobaoSearchPageTool } from './tools/tb-search-page.js';
import { registerMerchantReportTools } from './tools/merchant-reports.js';
import { registerJdJztTools } from './tools/jd-jzt.js';
import { registerJdShopTools } from './tools/jd-shop.js';
import { registerJdShangzhiTools } from './tools/jd-shangzhi.js';
import { registerPddAdsTools } from './tools/pdd-ads.js';
import { registerPddShopTools } from './tools/pdd-shop.js';
import { registerXhsNoteTools } from './tools/xhs-note.js';
import { registerXhsLingxiTools } from './tools/xhs-lingxi.js';
import { registerXhsPgyTools } from './tools/xhs-pgy.js';
import { registerDouyinCompassTools } from './tools/douyin-compass.js';
import { registerDouyinFeigeTools } from './tools/douyin-feige.js';
import { registerDouyinShopInventoryTools } from './tools/douyin-shop-inventory.js';
import { registerDouyinShopAftersaleTools } from './tools/douyin-shop-aftersales.js';
import { registerQianchuanMaterialTools } from './tools/qianchuan-material.js';
import { registerAffiliateSettlementTools } from './tools/affiliate-settlement.js';
import { registerTaobaoStarTools } from './tools/taobao-star.js';
import { registerDatabankTools } from './tools/databank-assets.js';
import { merchantPlatformIds } from './cdp/merchant-platforms.js';
import { getWxtOverviewTool, getWxtOverviewSchema } from "./tools/get-wxt-overview.js";
import { getWxtPlansTool, getWxtPlansSchema } from "./tools/get-wxt-plans.js";
import {
  wxtGetAccountSchema, wxtGetAccountTool, wxtGetSceneSummarySchema, wxtGetSceneSummaryTool,
  wxtCompareSceneSummarySchema, wxtCompareSceneSummaryTool, wxtSceneSummaryComparisonOutputSchema,
  wxtListCampaignPageSchema, wxtListCampaignPageTool, wxtSceneSummaryOutputSchema,
  wxtGetCampaignAdgroupsSchema, wxtGetCampaignAdgroupsTool, wxtCampaignAdgroupsOutputSchema,
} from './tools/wxt-reports.js';
import {
  wxtCrowdBindingsInput, wxtCrowdBindingsOutput, wxtCrowdBindingsTool,
  wxtOperationLogsInput, wxtOperationLogsOutput, wxtOperationLogsTool,
} from './tools/wxt-activity.js';
import { wxtCreativePageInput, wxtCreativePageOutput, wxtCreativePageTool } from './tools/wxt-creatives.js';
import {
  wxtAdgroupDetailInput, wxtAdgroupDetailOutput, wxtAdgroupDetailTool,
  wxtAdgroupPageInput, wxtAdgroupPageOutput, wxtAdgroupPageTool,
} from './tools/wxt-adgroups.js';
import { wxtCampaignDetailInput, wxtCampaignDetailOutput, wxtGetCampaignDetailTool } from './tools/wxt-campaign-detail.js';
import { wxtCampaignGroupPageInput, wxtCampaignGroupPageOutput, wxtCampaignGroupPageTool } from './tools/wxt-campaign-groups.js';
import { wxtListMarketingScenesInput, wxtListMarketingScenesOutput, wxtListMarketingScenesTool } from './tools/wxt-scenes.js';
import { wxtNegativeKeywordsInput, wxtNegativeKeywordsOutput, wxtNegativeKeywordsTool } from './tools/wxt-negative-keywords.js';
import { wxtKeywordHourlyInput, wxtKeywordHourlyOutput, wxtKeywordHourlyTool } from './tools/wxt-keyword-hourly.js';
import {
  wxtTrendKeywordsInput, wxtTrendKeywordsOutput, wxtTrendKeywordsTool,
  wxtTrendTopicsInput, wxtTrendTopicsOutput, wxtTrendTopicsTool,
} from './tools/wxt-campaign-trends.js';
import { wxtPotentialKeywordsInput, wxtPotentialKeywordsOutput, wxtPotentialKeywordsTool } from './tools/wxt-potential-keywords.js';
import {
  wxtAigcCreativeTotalInput, wxtAigcCreativeTotalOutput, wxtAigcCreativeTotalTool,
  wxtCreativeMaterialsInput, wxtCreativeMaterialsOutput, wxtCreativeMaterialsTool,
  wxtCreativeMaterialContentInput, wxtCreativeMaterialContentOutput, wxtCreativeMaterialContentTool,
  wxtCreativeMaterialInterestInput, wxtCreativeMaterialInterestOutput, wxtCreativeMaterialInterestTool,
} from './tools/wxt-creative-insights.js';
import {
  wxtCrowdPageInput, wxtCrowdPageOutput, wxtCrowdPageTool,
  wxtKeywordPageInput, wxtKeywordPageOutput, wxtKeywordPageTool,
} from './tools/wxt-target-reports.js';
import {
  runPythonOnDataTool,
  runPythonOnDataSchema,
} from './tools/run-python-on-data.js';

// Taobao C 端 tools
import { tbLoginTool } from './tools/tb-login.js';
import { tbSearchTool, tbSearchSchema } from './tools/tb-search.js';
import { tbItemDetailTool, tbItemDetailSchema } from './tools/tb-item-detail.js';
import { tbItemReviewsTool, tbItemReviewsSchema } from './tools/tb-item-reviews.js';
import { tbItemQaTool, tbItemQaSchema } from './tools/tb-item-qa.js';

// DMP tools
import {
  dmpMarketContextInput, dmpMarketContextOutput, dmpMarketContextTool,
  dmpMarketOverviewInput, dmpMarketOverviewOutput, dmpMarketOverviewTool,
  dmpMarketItemGrowthInput, dmpMarketItemGrowthOutput, dmpMarketItemGrowthTool,
  dmpMarketCrowdGrowthInput, dmpMarketCrowdGrowthOutput, dmpMarketCrowdGrowthTool,
  dmpMarketOpportunityListInput, dmpMarketTrackOpportunityListOutput, dmpMarketTrackOpportunityListTool,
  dmpMarketCrowdOpportunityListOutput, dmpMarketCrowdOpportunityListTool,
  dmpMarketRankingsInput, dmpMarketRankingsOutput, dmpMarketRankingsTool,
} from './tools/dmp-market.js';
import {
  dmpMarketTrackSubjectInput, dmpMarketTrackDetailOutput, dmpMarketTrackDetailTool, dmpMarketTrackRankOutput, dmpMarketTrackRankTool,
  dmpMarketCrowdSubjectInput, dmpMarketCrowdDetailOutput, dmpMarketCrowdDetailTool,
  dmpMarketCrowdRankInput, dmpMarketCrowdRankOutput, dmpMarketCrowdRankTool,
} from './tools/dmp-market-opportunity.js';
import {
  dmpNewProductMonitorInput, dmpNewProductMonitorOutput, dmpNewProductMonitorTool,
  dmpNewProductCategoriesInput, dmpNewProductCategoriesOutput, dmpNewProductCategoriesTool,
  dmpNewProductGrowthInsightsOutput, dmpNewProductGrowthInsightsTool,
  dmpNewProductGrowthTrendInput, dmpNewProductGrowthTrendOutput, dmpNewProductGrowthTrendTool,
} from './tools/dmp-new-product-monitor.js';
import {
  dmpShopChannelAudienceCategoriesOutput, dmpShopChannelAudienceCategoriesTool, dmpShopChannelAudienceInput,
  dmpShopChannelAudienceOverviewOutput, dmpShopChannelAudienceOverviewTool,
  dmpShopChannelAudienceDistributionInput, dmpShopChannelAudienceDistributionOutput, dmpShopChannelAudienceDistributionTool,
  dmpShopChannelAudienceFunnelInput, dmpShopChannelAudienceFunnelOutput, dmpShopChannelAudienceFunnelTool,
} from './tools/dmp-shop-channel-audience.js';
import {
  dmpShopSpuListInput, dmpShopSpuListOutput, dmpShopSpuListTool,
  dmpBenchmarkPoolsInput, dmpBenchmarkPoolsOutput, dmpBenchmarkPoolsTool,
  dmpSpuFlowContextInput, dmpSpuFlowContextOutput, dmpSpuFlowContextTool,
  dmpSpuFlowOverviewInput, dmpSpuFlowOverviewOutput, dmpSpuFlowOverviewTool,
  dmpSpuTransferChannelsInput, dmpSpuTransferChannelsOutput, dmpSpuTransferChannelsTool,
  dmpSpuPeerTransfersInput, dmpSpuPeerTransfersOutput, dmpSpuPeerTransfersTool,
  dmpSpuAssetDistributionInput, dmpSpuAssetDistributionOutput, dmpSpuAssetDistributionTool,
  dmpSpuAssetTrendInput, dmpSpuAssetTrendOutput, dmpSpuAssetTrendTool,
  dmpSpuActiveTouchpointsInput, dmpSpuActiveTouchpointsOutput, dmpSpuActiveTouchpointsTool,
  dmpSpuItemsInput, dmpSpuItemsOutput, dmpSpuItemsTool,
  dmpSpuAudienceProfileInput, dmpSpuAudienceProfileOutput, dmpSpuAudienceProfileTool,
  dmpSpuAudienceComparisonInput, dmpSpuAudienceComparisonOutput, dmpSpuAudienceComparisonTool,
  dmpSpuAudienceOpportunityInput, dmpSpuAudienceOpportunityOutput, dmpSpuAudienceOpportunityTool,
} from './tools/dmp-spu-asset-flow.js';
import {
  dmpListShopCategoriesSchema, dmpListShopCategoriesTool,
  dmpListShopItemsSchema, dmpListShopItemsTool,
  dmpShopOverviewInput, dmpShopOverviewOutput, dmpShopOverviewTool,
  dmpShopLeafCategoryInput, dmpShopLeafCategoryOutput, dmpShopLeafCategoryTool,
  dmpLeafCategoryDetailInput, dmpLeafCategoryOverviewOutput, dmpLeafCategoryOverviewTool,
  dmpLeafCategoryGrowthInput, dmpLeafCategoryGrowthOutput, dmpLeafCategoryGrowthTool,
  dmpLeafCategoryPriceTrendInput, dmpLeafCategoryPriceTrendOutput, dmpLeafCategoryPriceTrendTool,
  dmpLeafCategoryChannelInput, dmpLeafCategoryChannelOutput, dmpLeafCategoryChannelTool, isLeafChannelWindow,
  dmpLeafAudienceFiltersInput, dmpLeafAudienceFiltersOutput, dmpLeafAudienceFiltersTool,
  dmpLeafAudienceProfileInput, dmpLeafAudienceProfileOutput, dmpLeafAudienceProfileTool,
  dmpLeafAudienceComparisonInput, dmpLeafAudienceComparisonOutput, dmpLeafAudienceComparisonTool,
} from './tools/dmp-shop.js';
import {
  dmpGetItemInfoSchema, dmpGetItemInfoTool,
  dmpGetItemLabelsSchema, dmpGetItemLabelsTool,
  dmpGetBenchmarkListSchema, dmpGetBenchmarkListTool,
} from './tools/dmp-item.js';
import {
  dmpGetAssetOverviewSchema, dmpGetAssetOverviewTool,
  dmpGetGrowDiagnoseSchema, dmpGetGrowDiagnoseTool,
  dmpGetStrategyDiagnoseSchema, dmpGetStrategyDiagnoseTool,
  dmpGetLatestDateSchema, dmpGetLatestDateTool,
} from './tools/dmp-insight.js';
import {
  dmpInsightContextSchema, dmpInsightContextTool,
  dmpInsightItemInfoRawSchema, dmpInsightItemInfoRawTool,
  dmpInsightNewProductProfileSchema, dmpInsightNewProductProfileTool, dmpNewProductProfileOutputSchema,
  dmpInsightBenchmarkListRawSchema, dmpInsightBenchmarkListRawTool,
  dmpInsightGrowthPathSchema, dmpInsightGrowthPathTool,
  dmpInsightLabelsRawSchema, dmpInsightLabelsRawTool,
  dmpInsightStrategyDiagnoseRawSchema, dmpInsightStrategyDiagnoseRawTool,
  dmpInsightAssetOverviewRawSchema, dmpInsightAssetOverviewRawTool,
  dmpInsightTrafficAnalysisSchema, dmpInsightTrafficAnalysisTool,
  dmpInsightTrafficSeriesSchema, dmpInsightTrafficSeriesTool,
  dmpInsightTrafficChartSchema, dmpInsightTrafficChartTool, dmpTrafficChartOutputSchema,
  dmpInsightTrafficChannelsSchema, dmpInsightTrafficChannelsTool,
  dmpInsightAssetFlowAnalysisSchema, dmpInsightAssetFlowAnalysisTool,
  dmpInsightAssetFlowDiagnoseSchema, dmpInsightAssetFlowDiagnoseTool,
  dmpInsightAssetFlowOverviewSchema, dmpInsightAssetFlowOverviewTool,
  dmpInsightAssetFlowComparisonSchema, dmpInsightAssetFlowComparisonTool, dmpAssetFlowComparisonOutputSchema,
  dmpInsightAssetTransferChannelsSchema, dmpInsightAssetTransferChannelsTool,
  dmpInsightAssetTransferChannelComparisonSchema, dmpInsightAssetTransferChannelComparisonTool, dmpAssetTransferChannelComparisonOutputSchema,
  dmpInsightAssetChannelContributionSchema, dmpInsightAssetChannelContributionTool,
  dmpInsightChannelAnalysisSchema, dmpInsightChannelAnalysisTool,
  dmpInsightChannelDistributionSchema, dmpInsightChannelDistributionTool,
  dmpInsightMemberValueDifferenceSchema, dmpInsightMemberValueDifferenceTool,
  dmpInsightCrowdAnalysisSchema, dmpInsightCrowdAnalysisTool,
  dmpInsightAudienceReportSchema, dmpInsightAudienceReportTool,
  dmpInsightRelatedAudienceInput, dmpInsightRelatedAudienceOutput, dmpInsightRelatedAudienceTool,
  dmpInsightKeywordAnalysisSchema, dmpInsightKeywordAnalysisTool,
  dmpInsightKeywordOverviewSchema, dmpInsightKeywordOverviewTool,
  dmpInsightKeywordReportPageSchema, dmpInsightKeywordReportPageTool,
  dmpInsightPeerTransfersSchema, dmpInsightPeerTransfersTool,
} from './tools/dmp-insight-raw.js';
import {
  dmpGetCompeteSubjectsSchema, dmpGetCompeteSubjectsTool,
  dmpGetCompeteDiagnoseSchema, dmpGetCompeteDiagnoseTool,
} from './tools/dmp-compete.js';
import {
  dmpCompareKeyMetricsSchema, dmpCompareKeyMetricsTool,
  dmpComparePromoSceneSchema, dmpComparePromoSceneTool,
  dmpCompareCrowdSchema, dmpCompareCrowdTool,
  dmpGetPromoSceneDetailSchema, dmpGetPromoSceneDetailTool,
} from './tools/dmp-compare.js';

import { withOutputFormat, type OutputFormatConfig } from './output-format.js';
import { withDmpReportPage } from './dmp/index.js';
import { registerSycmOverviewTool } from './tools/sycm-overview.js';
import { registerSycmTableTools } from './tools/sycm-tables.js';
import { registerSycmNativeTools } from './tools/sycm-native.js';
import { registerSycmRivalTools } from './tools/sycm-rivals.js';

function withDmpOutput<TParams>(
  handler: (params: TParams) => Promise<unknown>,
  config: OutputFormatConfig<TParams>,
) {
  return withOutputFormat((params: TParams & { tab_id?: string }) => withDmpReportPage(() => handler(params), params.tab_id), config);
}

function withSavedDmpOutput<TParams>(handler: (params: TParams) => Promise<unknown>, report: string) {
  return withDmpOutput(handler, { module: 'dmp', save: true, fileNameFn: () => `dmp_${report}_${randomUUID()}` });
}

function withDmpTab<Shape extends z.ZodRawShape>(schema: Shape) {
  return { ...schema, tab_id: z.string().min(1).max(128).optional().describe('达摩盘标签，由 browser_list_tabs 获取') };
}

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.2.0",
});

const taobaoCdpNote = '使用已登录的 Chrome 页面或受控淘宝数据工作页。';

// ═══════════════════════════════════════════════════════
// 通用工具
// ═══════════════════════════════════════════════════════

registerBrowserPageTools(server);
registerXhsNoteTools(server);
registerXhsLingxiTools(server);
registerXhsPgyTools(server);
registerJdJztTools(server);
registerJdShopTools(server);
registerJdShangzhiTools(server);
registerPddAdsTools(server);
registerPddShopTools(server);
registerMerchantReportTools(server);
registerDouyinCompassTools(server);
registerDouyinFeigeTools(server);
registerDouyinShopInventoryTools(server);
registerDouyinShopAftersaleTools(server);
registerQianchuanMaterialTools(server);
registerAffiliateSettlementTools(server);
registerTaobaoStarTools(server);
registerDatabankTools(server);
registerSycmOverviewTool(server);
registerSycmTableTools(server);
registerSycmNativeTools(server);
registerSycmRivalTools(server);

// alimama_login — 阿里妈妈生态统一登录（万相台 + 达摩盘）
// 保持原有特殊错误格式，不走 withOutputFormat
server.tool(
  "alimama_login",
  "阿里妈妈生态统一登录：通过 CDP 打开 Chrome，引导用户完成 SSO 登录后自动提取万相台和达摩盘的 cookie",
  {},
  async () => {
    try {
      const result = await alimamaLoginTool();
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: !result.success,
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              success: false,
              accountId: "",
              message: err instanceof Error ? err.message : String(err),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// check_cookie_status — 检查平台 cookie 登录状态（只读探测，无副作用）
server.tool(
  "check_cookie_status",
  "检查指定平台（或全部平台）的 cookie 登录状态，返回 VALID/NOT_FOUND/EXPIRED 三态。用于批量任务前预检，不会触发 CDP 刷新或登录",
  {
    platform: z
      .enum(["wxt", "dmp", "taobao", "all", ...merchantPlatformIds])
      .default("all")
      .describe("要检查的平台，默认检查全部"),
  },
  async ({ platform }) => {
    try {
      return await checkCookieStatusTool({ platform });
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════════════════
// 万相台 (WXT) 工具
// ═══════════════════════════════════════════════════════

server.tool(
  "get_wxt_overview",
  "拉取万相台各场景的汇总报表数据（/report/query.json），不做任何聚合/分类/诊断。",
  getWxtOverviewSchema,
  withOutputFormat(getWxtOverviewTool, {
    module: 'wxt',
  }),
);

server.tool(
  "get_wxt_plans",
  "拉取万相台各场景的计划明细（/campaign/horizontal/findPage.json），支持按 scene/date/status/item_id 列表筛选",
  getWxtPlansSchema,
  withOutputFormat(getWxtPlansTool, {
    module: 'wxt',
    save: true,
    fileNameFn: () => `wxt_plans_${randomUUID()}`,
  }),
);

server.registerTool('wxt_get_account', {
  description: '核对当前万相台标签的账户和会员标识。',
  inputSchema: z.object(wxtGetAccountSchema),
  annotations: { readOnlyHint: true },
}, withOutputFormat(wxtGetAccountTool, { module: 'wxt' }));

server.registerTool('wxt_list_marketing_scenes', {
  description: '列出万相台当前账户场景目录中的营销场景、平台原码、报表场景别名和计划组筛选适用性。',
  inputSchema: wxtListMarketingScenesInput,
  outputSchema: wxtListMarketingScenesOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtListMarketingScenesTool(args)));

server.registerTool('wxt_get_scene_summary', {
  description: '读取一个万相台场景和日期区间的实时或结算汇总，保留无数据和指标缺值。',
  inputSchema: wxtGetSceneSummarySchema,
  outputSchema: wxtSceneSummaryOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtGetSceneSummaryTool(args)));

server.registerTool('wxt_compare_scene_summary', {
  description: '按同一万相台账户、场景、日期和归因口径分别读取实时与结算汇总。',
  inputSchema: wxtCompareSceneSummarySchema,
  outputSchema: wxtSceneSummaryComparisonOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCompareSceneSummaryTool(args)));

server.registerTool('wxt_list_campaign_page', {
  description: '读取单个万相台场景的一页推广计划及其可见单元，支持按偏移量续读。',
  inputSchema: wxtListCampaignPageSchema,
  annotations: { readOnlyHint: true },
}, withOutputFormat(wxtListCampaignPageTool, {
  module: 'wxt', save: true, fileNameFn: params => `wxt_campaign_${params.offset ?? 0}_${randomUUID()}`,
}));

server.registerTool('wxt_get_campaign_detail', {
  description: '按计划 ID 直接读取万相台计划的预算、投放状态、出价设置和所属计划组。',
  inputSchema: wxtCampaignDetailInput,
  outputSchema: wxtCampaignDetailOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtGetCampaignDetailTool(args)));

server.registerTool('wxt_get_campaign_adgroups', {
  description: '在万相台计划页中查找指定计划并读取它的推广单元和素材关联。支持按偏移量续查。',
  inputSchema: wxtGetCampaignAdgroupsSchema,
  outputSchema: wxtCampaignAdgroupsOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtGetCampaignAdgroupsTool(args)));

server.registerTool('wxt_list_operation_logs', {
  description: '读取万相台一个推广场景的操作记录，可按日期和计划、单元或关键词 ID 筛选，支持一页一页续读。',
  inputSchema: wxtOperationLogsInput,
  outputSchema: wxtOperationLogsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtOperationLogsTool(args)));

server.registerTool('wxt_get_crowd_bindings', {
  description: '读取万相台选定计划或推广单元的已有推广人群绑定及平台投放状态和溢价。',
  inputSchema: wxtCrowdBindingsInput,
  outputSchema: wxtCrowdBindingsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCrowdBindingsTool(args)));

server.registerTool('wxt_list_creative_page', {
  description: '按计划或推广单元分页读取万相台创意、素材、审核与投放状态，以及指定日期的效果指标。',
  inputSchema: wxtCreativePageInput,
  outputSchema: wxtCreativePageOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCreativePageTool(args)));

server.registerTool('wxt_list_custom_creative_materials', {
  description: '读取可见的推广单元自定义创意素材报表，按点击率或曝光量列出素材效果。',
  inputSchema: wxtCreativeMaterialsInput,
  outputSchema: wxtCreativeMaterialsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCreativeMaterialsTool(args)));

server.registerTool('wxt_get_personalized_creative_summary', {
  description: '读取推广单元个性化创意的曝光、点击、点击率及店铺新客效果。',
  inputSchema: wxtAigcCreativeTotalInput,
  outputSchema: wxtAigcCreativeTotalOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtAigcCreativeTotalTool(args)));

server.registerTool('wxt_get_creative_material_content', {
  description: '读取推广单元指定自定义创意素材已有的内容洞察摘要及说明。',
  inputSchema: wxtCreativeMaterialContentInput,
  outputSchema: wxtCreativeMaterialContentOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCreativeMaterialContentTool(args)));

server.registerTool('wxt_get_creative_material_interest_words', {
  description: '读取关键词推广指定创意素材的高、低兴趣搜索词聚类及点击率。',
  inputSchema: wxtCreativeMaterialInterestInput,
  outputSchema: wxtCreativeMaterialInterestOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCreativeMaterialInterestTool(args)));

server.registerTool('wxt_list_keyword_page', {
  description: '按计划或推广单元分页读取万相台关键词、匹配方式、状态、出价、质量分和效果指标。',
  inputSchema: wxtKeywordPageInput,
  outputSchema: wxtKeywordPageOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtKeywordPageTool(args)));

server.registerTool('wxt_list_negative_keywords', {
  description: '查看万相台关键词推广中指定计划或推广单元当前设置的否定关键词。',
  inputSchema: wxtNegativeKeywordsInput,
  outputSchema: wxtNegativeKeywordsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtNegativeKeywordsTool(args)));

server.registerTool('wxt_get_keyword_hourly_report', {
  description: '读取万相台关键词推广中一个已确认所属单元的关键词，返回标签本地今天的逐小时实时效果。',
  inputSchema: wxtKeywordHourlyInput,
  outputSchema: wxtKeywordHourlyOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtKeywordHourlyTool(args)));

server.registerTool('wxt_list_campaign_trend_topics', {
  description: '分页读取万相台关键词推广计划或单元的趋势主题及效果指标。',
  inputSchema: wxtTrendTopicsInput,
  outputSchema: wxtTrendTopicsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtTrendTopicsTool(args)));

server.registerTool('wxt_list_campaign_trend_keywords', {
  description: '读取万相台关键词推广计划或单元按成交金额降序的前十个趋势词及其效果。',
  inputSchema: wxtTrendKeywordsInput,
  outputSchema: wxtTrendKeywordsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtTrendKeywordsTool(args)));

server.registerTool('wxt_list_potential_keywords', {
  description: '读取万相台关键词推广单元的流量智选潜力词、屏蔽状态和已完成日期的效果数据。',
  inputSchema: wxtPotentialKeywordsInput,
  outputSchema: wxtPotentialKeywordsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtPotentialKeywordsTool(args)));

server.registerTool('wxt_list_crowd_report_page', {
  description: '按计划或推广单元分页读取万相台推广人群、投放状态、出价、溢价和效果指标。',
  inputSchema: wxtCrowdPageInput,
  outputSchema: wxtCrowdPageOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCrowdPageTool(args)));

server.registerTool('wxt_list_adgroup_report_page', {
  description: '按计划分页读取万相台推广单元、投放状态、关联素材和效果指标，也可限定一个推广单元。',
  inputSchema: wxtAdgroupPageInput,
  outputSchema: wxtAdgroupPageOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtAdgroupPageTool(args)));

server.registerTool('wxt_get_adgroup_detail', {
  description: '按计划和推广单元 ID 读取万相台单元的投放状态、素材关联和智能调价配置。',
  inputSchema: wxtAdgroupDetailInput,
  outputSchema: wxtAdgroupDetailOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtAdgroupDetailTool(args)));

server.registerTool('wxt_list_campaign_group_report_page', {
  description: '分页读取万相台计划组及效果，支持按营销场景、计划组 ID 或名称片段筛选。',
  inputSchema: wxtCampaignGroupPageInput,
  outputSchema: wxtCampaignGroupPageOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => wxtCampaignGroupPageTool(args)));

// run_python_on_data — 在 E2B 沙箱里跑 Python 做数据分析
// 保留特殊的 InputError 错误分类
server.tool(
  "run_python_on_data",
  "在 E2B 隔离沙箱中执行一段 Python 代码（预装 pandas/numpy/pyarrow/openpyxl/matplotlib/seaborn，支持中文字体）。可选上传本地文件到沙箱，然后跑代码，返回 stdout/stderr/results。matplotlib 画出的图会以 PNG 落盘到 output_dir（默认 os.tmpdir()）。首次调用会触发 template build，需要 1-2 分钟。需要设置 E2B_API_KEY 环境变量。",
  runPythonOnDataSchema,
  withOutputFormat(runPythonOnDataTool, {
    module: 'e2b',
    save: true,
    fileNameFn: () => 'e2b_run_python',
    maxChars: 50_000,
  }),
);

// ═══════════════════════════════════════════════════════
// 淘宝 C 端工具 — 消费者视角的搜索、商品数据
// ═══════════════════════════════════════════════════════

// tb_login — 淘宝 C 端独立登录
// 保持与 alimama_login 相同的特殊错误格式，不走 withOutputFormat
server.tool(
  "tb_login",
  "淘宝买家登录：复用独立 Chrome 配置，核对账号后登记买家会话。遇到验证时保留原标签，人工完成后再次调用。",
  {
    expected_account_id: z.string().trim().min(1).max(128).optional().describe("预期淘宝买家昵称"),
    reuse_local_chrome: z.boolean().optional().describe("首次可从本机已授权的 Chrome 淘宝首页接入，须提供 expected_account_id"),
  },
  async ({ expected_account_id, reuse_local_chrome }) => {
    try {
      const result = await tbLoginTool({ expectedAccountId: expected_account_id, reuseLocalChrome: reuse_local_chrome });
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: !result.success && result.status !== "waiting_for_verification",
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              success: false,
              accountId: "",
              message: err instanceof Error ? err.message : String(err),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

server.tool(
  "tb_search",
  `淘宝关键词搜索商品列表（消费者视角），返回商品ID/标题/价格/销量/店铺/发货地等，支持排序和价格筛选。每次返回单页约44条，由 LLM 决定是否翻页。${taobaoCdpNote}`.trim(),
  tbSearchSchema,
  withOutputFormat(tbSearchTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_search_${p.keyword}`,
    maxChars: 4000,
  }),
);

registerTaobaoSearchPageTool(server);

server.registerTool(
  "tb_item_detail",
  {
    description: `获取淘宝／天猫商品详情，包括店铺、展示销量、SKU、主图视频和详情图。可以按商品 ID 或从已打开的商品页读取。${taobaoCdpNote}`.trim(),
    inputSchema: z.object(tbItemDetailSchema),
    annotations: { readOnlyHint: true },
  },
  withOutputFormat(tbItemDetailTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_detail_${p.item_id ?? `current_${randomUUID()}`}`,
  }),
);

server.tool(
  "tb_item_reviews",
  `获取淘宝商品评论（消费者视角），支持好/中/差评和有图筛选，自动翻页。返回评论内容、时间、图片URL、SKU、追评。默认50条，硬上限100条。${taobaoCdpNote}`.trim(),
  tbItemReviewsSchema,
  withOutputFormat(tbItemReviewsTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_reviews_${p.item_id}`,
    maxChars: 4000,
  }),
);

server.tool(
  "tb_item_qa",
  `获取淘宝商品「问大家」数据，自动翻页。返回问题内容、提问时间、回答列表。默认20条，硬上限50条。注意：部分商品未开启问大家功能。${taobaoCdpNote}`.trim(),
  tbItemQaSchema,
  withOutputFormat(tbItemQaTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_qa_${p.item_id}`,
  }),
);

// ═══════════════════════════════════════════════════════
// 达摩盘 (DMP) 工具 — 打爆路径 & 单品洞察
// ═══════════════════════════════════════════════════════

// ── 打爆路径 ──

server.registerTool('dmp_get_shop_overview', {
  description: '读取达摩盘全店货品经营指标、环比和生命周期结构，可选同行同层对照。',
  inputSchema: z.strictObject(withDmpTab(dmpShopOverviewInput)),
  outputSchema: dmpShopOverviewOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopOverviewTool(args), args.tab_id)));

server.registerTool('dmp_get_new_product_monitor_overview', {
  description: '读取达摩盘店铺新品成长监控的规模、冷启与打爆效率、广告消耗、历史和同行参考。',
  inputSchema: z.strictObject(withDmpTab(dmpNewProductMonitorInput)),
  outputSchema: dmpNewProductMonitorOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpNewProductMonitorTool(args), args.tab_id)));

server.registerTool('dmp_list_new_product_monitor_categories', {
  description: '分页读取达摩盘店铺新品各类目的规模、金额、成长效率及去年同期指标。',
  inputSchema: z.strictObject(withDmpTab(dmpNewProductCategoriesInput)),
  outputSchema: dmpNewProductCategoriesOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpNewProductCategoriesTool(args), args.tab_id)));

server.registerTool('dmp_list_new_product_growth_insights', {
  description: '读取达摩盘店铺新品成长监控原有的洞察文案及关联类目。',
  inputSchema: z.strictObject(withDmpTab({})),
  outputSchema: dmpNewProductGrowthInsightsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(dmpNewProductGrowthInsightsTool, args.tab_id)));

server.registerTool('dmp_get_new_product_growth_trend', {
  description: '读取达摩盘店铺新品的逐日或逐月成长趋势、去年同期及可用的同行参考。',
  inputSchema: z.strictObject(withDmpTab(dmpNewProductGrowthTrendInput)),
  outputSchema: dmpNewProductGrowthTrendOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpNewProductGrowthTrendTool(args), args.tab_id)));

server.registerTool('dmp_list_shop_channel_audience_categories', {
  description: '读取达摩盘渠道人群分析可选的店铺一级、二级类目。',
  inputSchema: z.strictObject(withDmpTab({})),
  outputSchema: dmpShopChannelAudienceCategoriesOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(dmpShopChannelAudienceCategoriesTool, args.tab_id)));

server.registerTool('dmp_get_shop_channel_audience_overview', {
  description: '读取达摩盘店铺或指定类目的渠道人群指标总览。',
  inputSchema: z.strictObject(withDmpTab(dmpShopChannelAudienceInput)),
  outputSchema: dmpShopChannelAudienceOverviewOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopChannelAudienceOverviewTool(args), args.tab_id)));

server.registerTool('dmp_list_shop_channel_audience_distribution', {
  description: '读取达摩盘店铺渠道人群的一级渠道或指定一级渠道下的分布、指标和转化。',
  inputSchema: z.strictObject(withDmpTab(dmpShopChannelAudienceDistributionInput)),
  outputSchema: dmpShopChannelAudienceDistributionOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopChannelAudienceDistributionTool(args), args.tab_id)));

server.registerTool('dmp_get_shop_channel_audience_funnel', {
  description: '读取达摩盘指定二级渠道的本店投放人群漏斗，并可同时查看同行参考。',
  inputSchema: z.strictObject(withDmpTab(dmpShopChannelAudienceFunnelInput)),
  outputSchema: dmpShopChannelAudienceFunnelOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopChannelAudienceFunnelTool(args), args.tab_id)));

server.registerTool('dmp_list_shop_leaf_categories', {
  description: '分页读取达摩盘叶子类目的店铺经营数据和固定 30 天的市场指标。',
  inputSchema: z.strictObject(withDmpTab(dmpShopLeafCategoryInput)).refine(
    args => args.sort_order === undefined || args.sort_by !== undefined,
    { message: '指定 sort_order 时需提供 sort_by', path: ['sort_order'] },
  ),
  outputSchema: dmpShopLeafCategoryOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopLeafCategoryTool(args), args.tab_id)));

server.registerTool('dmp_get_leaf_category_overview', {
  description: '读取达摩盘指定叶子类目的支付、推广指标及环比。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafCategoryDetailInput)),
  outputSchema: dmpLeafCategoryOverviewOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafCategoryOverviewTool(args), args.tab_id)));

server.registerTool('dmp_get_leaf_category_growth_stages', {
  description: '按价格带读取达摩盘叶子类目的货品成长阶段。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafCategoryGrowthInput)),
  outputSchema: dmpLeafCategoryGrowthOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafCategoryGrowthTool(args), args.tab_id)));

server.registerTool('dmp_get_leaf_category_price_band_trend', {
  description: '读取达摩盘叶子类目各价格带的销量或搜索 IPV 占比趋势。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafCategoryPriceTrendInput)),
  outputSchema: dmpLeafCategoryPriceTrendOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafCategoryPriceTrendTool(args), args.tab_id)));

server.registerTool('dmp_get_leaf_category_channel_analysis', {
  description: '读取达摩盘叶子类目按一级投放场景汇总的八项指标，可选归因模型与累计归因天数。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafCategoryChannelInput)).refine(isLeafChannelWindow,
    { message: '起止日期须一同提供，含首尾最多 30 天，结束日期不得早于开始日期', path: ['end_date'] }),
  outputSchema: dmpLeafCategoryChannelOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafCategoryChannelTool(args), args.tab_id)));

server.registerTool('dmp_list_leaf_category_audience_filters', {
  description: '读取达摩盘叶子类目或单品人群画像可用的渠道、行为和平台默认选项。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafAudienceFiltersInput)),
  outputSchema: dmpLeafAudienceFiltersOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafAudienceFiltersTool(args), args.tab_id)));

server.registerTool('dmp_get_leaf_category_audience_profile', {
  description: '读取达摩盘叶子类目人群的覆盖数、可用标签及指定标签的占比分布。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafAudienceProfileInput)),
  outputSchema: dmpLeafAudienceProfileOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafAudienceProfileTool(args), args.tab_id)));

server.registerTool('dmp_compare_leaf_category_audience_profile', {
  description: '比较达摩盘叶子类目与另一类目或本店单品的人群覆盖量和指定标签占比。',
  inputSchema: z.strictObject(withDmpTab(dmpLeafAudienceComparisonInput)),
  outputSchema: dmpLeafAudienceComparisonOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpLeafAudienceComparisonTool(args), args.tab_id)));

server.registerTool('dmp_get_market_report_context', {
  description: '读取达摩盘市场报表的授权叶子类目、实际周期、榜型及可选筛选目录。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketContextInput)),
  outputSchema: dmpMarketContextOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketContextTool(args), args.tab_id)));

server.registerTool('dmp_get_market_opportunity_overview', {
  description: '读取达摩盘市场机会概览，按叶子类目比较市场环比、本店经营及营销指标。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketOverviewInput)),
  outputSchema: dmpMarketOverviewOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketOverviewTool(args), args.tab_id)));

server.registerTool('dmp_get_market_item_growth', {
  description: '读取达摩盘细分赛道货品增长机会，按价格带和商品属性查看搜索、成交、拉新潜力和蓝海指数。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketItemGrowthInput)),
  outputSchema: dmpMarketItemGrowthOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketItemGrowthTool(args), args.tab_id)));

server.registerTool('dmp_get_market_crowd_growth', {
  description: '读取达摩盘市场人群增长分析，按人群标签查看各分组的市场成交人数、环比和客单价。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketCrowdGrowthInput)),
  outputSchema: dmpMarketCrowdGrowthOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketCrowdGrowthTool(args), args.tab_id)));

server.registerTool('dmp_list_market_track_opportunities', {
  description: '读取达摩盘细分赛道榜，按机会分类返回赛道名称、综合潜力指数、本店成交排名和收藏状态。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketOpportunityListInput)),
  outputSchema: dmpMarketTrackOpportunityListOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketTrackOpportunityListTool(args), args.tab_id)));

server.registerTool('dmp_list_market_crowd_opportunities', {
  description: '读取达摩盘高潜人群榜，按机会分类返回人群名称、TGI、模糊点击成本和收藏状态。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketOpportunityListInput)),
  outputSchema: dmpMarketCrowdOpportunityListOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketCrowdOpportunityListTool(args), args.tab_id)));

server.registerTool('dmp_get_market_track_opportunity_detail', {
  description: '读取所选市场机会赛道的整体与本店指标、人群特征和投放结构。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketTrackSubjectInput)),
  outputSchema: dmpMarketTrackDetailOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketTrackDetailTool(args), args.tab_id)));

server.registerTool('dmp_get_market_crowd_opportunity_detail', {
  description: '读取所选高潜人群的市场与本店表现，包括购买、获客和营销触达。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketCrowdSubjectInput)),
  outputSchema: dmpMarketCrowdDetailOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketCrowdDetailTool(args), args.tab_id)));

server.registerTool('dmp_list_market_track_opportunity_ranks', {
  description: '读取所选赛道的前列店铺、商品及本店成交金额排行。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketTrackSubjectInput)),
  outputSchema: dmpMarketTrackRankOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketTrackRankTool(args), args.tab_id)));

server.registerTool('dmp_list_market_crowd_opportunity_ranks', {
  description: '读取所选高潜人群的偏好店铺、偏好商品和来源渠道排行，支持在返回商品内筛选本店。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketCrowdRankInput)),
  outputSchema: dmpMarketCrowdRankOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketCrowdRankTool(args), args.tab_id)));

server.registerTool('dmp_list_market_rankings', {
  description: '读取达摩盘店铺或商品榜单及展示指标，支持价格带、商品属性、人群和当前榜单内搜索。',
  inputSchema: z.strictObject(withDmpTab(dmpMarketRankingsInput)),
  outputSchema: dmpMarketRankingsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpMarketRankingsTool(args), args.tab_id)));

server.registerTool('dmp_list_shop_spus', {
  description: '分页列出达摩盘本店可选 SPU，可按类目或关键词筛选。',
  inputSchema: z.strictObject(withDmpTab(dmpShopSpuListInput)),
  outputSchema: dmpShopSpuListOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpShopSpuListTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_asset_flow_context', {
  description: '核对当前账号可访问的 SPU 信息卡，读取信息卡与资产流动各自的日期范围及可选标杆。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuFlowContextInput)),
  outputSchema: dmpSpuFlowContextOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuFlowContextTool(args), args.tab_id)));

server.registerTool('dmp_list_benchmark_pools', {
  description: '读取达摩盘商品或 SPU 的标杆池目录、平台类型、锁定标记与自定义配额。',
  inputSchema: z.strictObject(withDmpTab(dmpBenchmarkPoolsInput)),
  outputSchema: dmpBenchmarkPoolsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpBenchmarkPoolsTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_asset_flow_overview', {
  description: '读取达摩盘 SPU 和标杆在各资产层级的流入、流出与加深量及占比。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuFlowOverviewInput)),
  outputSchema: dmpSpuFlowOverviewOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuFlowOverviewTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_asset_transfer_channels', {
  description: '按方向读取达摩盘 SPU 与标杆的资产流动渠道及子渠道。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuTransferChannelsInput)),
  outputSchema: dmpSpuTransferChannelsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuTransferChannelsTool(args), args.tab_id)));

server.registerTool('dmp_list_spu_peer_asset_transfers', {
  description: '读取达摩盘本 SPU 与同叶子类目 SPU 的资产流入或流出明细。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuPeerTransfersInput)),
  outputSchema: dmpSpuPeerTransfersOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuPeerTransfersTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_asset_distribution', {
  description: '按达摩盘 SPU 总览的截止日读取本品和标杆的资产分层、规模与人均消费。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuAssetDistributionInput)),
  outputSchema: dmpSpuAssetDistributionOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuAssetDistributionTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_asset_trend', {
  description: '按 SPU 总览口径读取指定资产层近一个日历月的本品与标杆规模趋势。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuAssetTrendInput)),
  outputSchema: dmpSpuAssetTrendOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuAssetTrendTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_active_touchpoints', {
  description: '读取指定 SPU 资产层近 15 天的活跃触点，支持验证并下钻到第二、三级渠道。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuActiveTouchpointsInput)),
  outputSchema: dmpSpuActiveTouchpointsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuActiveTouchpointsTool(args), args.tab_id)));

server.registerTool('dmp_list_spu_items', {
  description: '分页读取达摩盘 SPU 页面列出的本店关联商品、生命周期及可用指标。页面覆盖本店新品或近 30 天有成交的商品。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuItemsInput)),
  outputSchema: dmpSpuItemsOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuItemsTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_audience_profile', {
  description: '读取达摩盘 SPU 指定资产层的人群覆盖量、可用画像标签及指定标签的占比分布。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuAudienceProfileInput)),
  outputSchema: dmpSpuAudienceProfileOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuAudienceProfileTool(args), args.tab_id)));

server.registerTool('dmp_get_spu_audience_opportunity', {
  description: '读取 SPU 总览的三类机会人群及平台去重后的总覆盖规模。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuAudienceOpportunityInput)),
  outputSchema: dmpSpuAudienceOpportunityOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuAudienceOpportunityTool(args), args.tab_id)));

server.registerTool('dmp_compare_spu_audience_profiles', {
  description: '比较同一 SPU 的两组资产层人群，读取覆盖量并按指定标签比较占比与 TGI。',
  inputSchema: z.strictObject(withDmpTab(dmpSpuAudienceComparisonInput)),
  outputSchema: dmpSpuAudienceComparisonOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpSpuAudienceComparisonTool(args), args.tab_id)));

server.tool(
  "dmp_boom_list_shop_categories",
  "【打爆路径】列出店铺所有商品类目（一级→二级→叶子类目三级结构），用于找到目标商品所在类目",
  withDmpTab(dmpListShopCategoriesSchema),
  withDmpOutput(dmpListShopCategoriesTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_list_shop_items",
  "【打爆路径】按类目/关键词/生命周期筛选店铺商品列表（分页），返回 itemId/名称/类目/生命周期/价格/近30天GMV",
  withDmpTab(dmpListShopItemsSchema),
  withDmpOutput(dmpListShopItemsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_shop_items_${p.keyword ?? 'all'}`,
  }),
);

server.tool(
  "dmp_boom_get_item_info",
  "【打爆路径】获取商品基础信息：生命周期阶段（冷启期→成长期→成熟期→爆品期→衰退期）、上架天数、类目名。不传 item_id 则返回 DMP 当前选中商品",
  withDmpTab(dmpGetItemInfoSchema),
  withDmpOutput(dmpGetItemInfoTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_get_item_labels",
  "【打爆路径】获取商品标签画像和 DMP 推荐的推广策略建议",
  withDmpTab(dmpGetItemLabelsSchema),
  withDmpOutput(dmpGetItemLabelsTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_get_latest_date",
  "【打爆路径】获取指定场景最新可用的数据日期（数据通常有 T+1 延迟），默认场景 goodsSpuCompete",
  withDmpTab(dmpGetLatestDateSchema),
  withDmpOutput(dmpGetLatestDateTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_list_success_items",
  "【打爆路径】获取与当前商品同品类的成功品列表，返回成功品 ID/标题/店铺/价格，可作为打爆路径对比对象",
  withDmpTab(dmpGetCompeteSubjectsSchema),
  withDmpOutput(dmpGetCompeteSubjectsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_success_items_${p.item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_key_metrics",
  "【打爆路径】本品 vs 成功品关键经营指标对比（IPV、转化率、客单价、加购率等），成功品数据为脱敏范围值",
  withDmpTab(dmpCompareKeyMetricsSchema),
  withDmpOutput(dmpCompareKeyMetricsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_key_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_promo_scene",
  "【打爆路径】按推广场景（关键词/全站/人群等）对比本品与成功品的推广效果（展现/点击/ROI），成功品数据为脱敏范围值",
  withDmpTab(dmpComparePromoSceneSchema),
  withDmpOutput(dmpComparePromoSceneTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_promo_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_crowd",
  "【打爆路径】对比本品与成功品的人群结构（新老客占比、各人群转化率和加购率），成功品数据为脱敏范围值",
  withDmpTab(dmpCompareCrowdSchema),
  withDmpOutput(dmpCompareCrowdTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_crowd_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_get_promo_scene_detail",
  "【打爆路径】按推广场景+解决方案（手动出价/智能出价等）拆分的本品 vs 成功品推广效果对比，可指定具体场景（370=人群推广,371=关键词推广,372=全站推广,373=推荐推广）。成功品数据为脱敏范围值",
  withDmpTab(dmpGetPromoSceneDetailSchema),
  withDmpOutput(dmpGetPromoSceneDetailTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_promo_detail_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

// ── 单品洞察 ──

server.tool(
  "dmp_insight_get_benchmark_list",
  "【单品洞察/CDP】获取商品可用的对标选项（同行均值、TOP5%、自定义竞品等）。在已登录浏览器环境请求，原样透传接口 data",
  withDmpTab(dmpInsightBenchmarkListRawSchema),
  withDmpOutput(dmpInsightBenchmarkListRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_asset_overview",
  "【单品洞察/CDP】获取单品资产分析 VIEW/OVIRW 卡片（Overall资产总量、Visit种草、Initiate首购、rEtain复购、Widen连带）。原样透传接口 data",
  withDmpTab(dmpInsightAssetOverviewRawSchema),
  withDmpOutput(dmpInsightAssetOverviewRawTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_insight_asset_overview_${p.item_id}`,
  }),
);

server.tool(
  "dmp_insight_get_grow_diagnose",
  "【单品洞察/CDP】获取成长路径/成长诊断文本。原样透传接口 data",
  withDmpTab(dmpInsightGrowthPathSchema),
  withDmpOutput(dmpInsightGrowthPathTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_strategy_diagnose",
  "【单品洞察/CDP】获取策略建议、投放建议和按钮链接。原样透传 POST /api/dmp/strategy/diagnose 的 data",
  withDmpTab(dmpInsightStrategyDiagnoseRawSchema),
  withDmpOutput(dmpInsightStrategyDiagnoseRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_asset_flow_analysis",
  "【单品洞察/CDP】获取资产流动竞争分析全部数据（竞争诊断、本品/标杆流动概况、流入/加深/流出资产分析渠道、本品/标杆渠道对比、同行流入/流出明细）。原样透传页面相关 API data",
  withDmpTab(dmpInsightAssetFlowAnalysisSchema),
  withDmpOutput(dmpInsightAssetFlowAnalysisTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_context",
  "【单品洞察/CDP】获取页面上下文：最新日期、单品信息、标杆列表和资产概览。所有子结果均为原始接口 data",
  withDmpTab(dmpInsightContextSchema),
  withDmpOutput(dmpInsightContextTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_asset_flow_diagnose', {
  description: '读取单品的达摩盘资产流动竞争诊断，可选对标、截止日和分析周期。',
  inputSchema: z.object(withDmpTab(dmpInsightAssetFlowDiagnoseSchema)),
  annotations: { readOnlyHint: true },
}, withDmpOutput(dmpInsightAssetFlowDiagnoseTool, { module: 'dmp' }));

server.registerTool('dmp_insight_get_asset_flow_overview', {
  description: '读取本品的达摩盘资产流动概况，保留平台给出的人群阶段、口径与数据缺失。',
  inputSchema: z.object(withDmpTab(dmpInsightAssetFlowOverviewSchema)),
  annotations: { readOnlyHint: true },
}, withDmpOutput(dmpInsightAssetFlowOverviewTool, { module: 'dmp' }));

server.registerTool('dmp_insight_compare_asset_flow', {
  description: '在同一截止日和周期内读取达摩盘本品与标杆的资产流动阶段和可识别流入人数。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightAssetFlowComparisonSchema)),
  outputSchema: dmpAssetFlowComparisonOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpInsightAssetFlowComparisonTool(args), args.tab_id)));

server.registerTool('dmp_insight_get_asset_transfer_channels', {
  description: '读取本品或标杆的一种资产流动方向的渠道报表，并返回实际查询口径。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightAssetTransferChannelsSchema)).refine(
    value => value.scope !== 'item' || value.benchmark_id === undefined,
    { path: ['benchmark_id'], message: '本品渠道无需标杆 ID' },
  ),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightAssetTransferChannelsTool, 'transfer_channels'));

server.registerTool('dmp_insight_compare_asset_transfer_channels', {
  description: '按同一方向、截止日和周期读取达摩盘本品与标杆的资产流动渠道，保留平台指标值。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightAssetTransferChannelComparisonSchema)),
  outputSchema: dmpAssetTransferChannelComparisonOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpInsightAssetTransferChannelComparisonTool(args), args.tab_id)));

server.registerTool('dmp_insight_get_asset_channel_contribution', {
  description: '按日期范围读取本品的达摩盘渠道贡献表，保留平台列、行维度与脱敏指标。',
  inputSchema: z.object(withDmpTab(dmpInsightAssetChannelContributionSchema)),
  annotations: { readOnlyHint: true },
}, withDmpOutput(dmpInsightAssetChannelContributionTool, { module: 'dmp' }));

server.tool(
  "dmp_insight_get_item_info",
  "【单品洞察/CDP】获取单品信息卡片原始数据。原样透传 /api/goods/item/info 的 data",
  withDmpTab(dmpInsightItemInfoRawSchema),
  withDmpOutput(dmpInsightItemInfoRawTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_new_product_profile', {
  description: '核对商品身份，读取达摩盘商品信息卡里的新品标记、生命周期、潜力等级和新品扶持权益字段。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightNewProductProfileSchema)),
  outputSchema: dmpNewProductProfileOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpInsightNewProductProfileTool(args), args.tab_id)));

server.tool(
  "dmp_insight_get_labels",
  "【单品洞察/CDP】获取分析结论/商品标签/策略洞察原始数据。原样透传 /api/goods/analysis/label 的 data",
  withDmpTab(dmpInsightLabelsRawSchema),
  withDmpOutput(dmpInsightLabelsRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_traffic_analysis",
  "【单品洞察/CDP】获取单品流量分析原始数据（指标、趋势、渠道）。原样透传页面相关 API data",
  withDmpTab(dmpInsightTrafficAnalysisSchema),
  withDmpOutput(dmpInsightTrafficAnalysisTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_traffic_indicators', {
  description: '只读取单品流量指标，使用达摩盘页面的流量指标口径。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightTrafficSeriesSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput((args: { item_id: string }) => dmpInsightTrafficSeriesTool(args, 'indicators'), 'traffic_indicators'));

server.registerTool('dmp_insight_get_traffic_trend', {
  description: '读取单品流量趋势，按平台指标目录返回每日数值、名称和显示格式。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightTrafficSeriesSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput((args: { item_id: string }) => dmpInsightTrafficSeriesTool(args, 'trend'), 'traffic_trend'));

server.registerTool('dmp_insight_get_traffic_chart', {
  description: '读取单品流量总览图表，按指标定义返回名称、显示格式和每日趋势值。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightTrafficChartSchema)),
  outputSchema: dmpTrafficChartOutputSchema,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpInsightTrafficChartTool(args), args.tab_id)));

server.registerTool('dmp_insight_get_traffic_channels', {
  description: '只读取指定商品的流量渠道报表，支持对标和分析周期。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightTrafficChannelsSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightTrafficChannelsTool, 'traffic_channels'));

server.tool(
  "dmp_insight_get_channel_analysis",
  "【单品洞察/CDP】获取单品渠道分析原始数据（页面渠道分布，并保留会员价值渠道差异接口）。原样透传页面相关 API data",
  withDmpTab(dmpInsightChannelAnalysisSchema),
  withDmpOutput(dmpInsightChannelAnalysisTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_channel_distribution', {
  description: '读取指定商品和标杆下的全部、广告或品牌广告渠道分布。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightChannelDistributionSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightChannelDistributionTool, 'channel_distribution'));

server.registerTool('dmp_insight_get_member_value_difference', {
  description: '按商品和日期范围读取会员价值渠道差异，返回平台使用的归因参数。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightMemberValueDifferenceSchema)).refine(
    value => !value.start_date || !value.end_date || value.start_date <= value.end_date,
    { path: ['start_date'], message: '开始日期不能晚于结束日期' },
  ),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightMemberValueDifferenceTool, 'member_value_difference'));

server.tool(
  "dmp_insight_get_crowd_analysis",
  "【单品洞察/CDP】获取单品人群洞察原始数据（画像日期、渠道、圈选人群、覆盖、特征）。原样透传页面相关 API data",
  withDmpTab(dmpInsightCrowdAnalysisSchema),
  withDmpOutput(dmpInsightCrowdAnalysisTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_audience_report', {
  description: '读取单品商详浏览画像或人群特征，返回平台对应的数据日期。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightAudienceReportSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightAudienceReportTool, 'audience_report'));

server.registerTool('dmp_insight_get_related_audience', {
  description: '读取达摩盘单品关联人群占比和跨类目兴趣报表。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightRelatedAudienceInput)),
  outputSchema: dmpInsightRelatedAudienceOutput,
  annotations: { readOnlyHint: true },
}, args => pageToolResponse(() => withDmpReportPage(() => dmpInsightRelatedAudienceTool(args), args.tab_id)));

server.tool(
  "dmp_insight_get_keyword_analysis",
  "【单品洞察/CDP】获取单品关键词分析原始数据；scene_id 可传 371 限定关键词推广。原样透传页面相关 API data",
  withDmpTab(dmpInsightKeywordAnalysisSchema),
  withDmpOutput(dmpInsightKeywordAnalysisTool, { module: 'dmp' }),
);

server.registerTool('dmp_insight_get_keyword_overview', {
  description: '只读取商品对标的关键词概览。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightKeywordOverviewSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightKeywordOverviewTool, 'keyword_overview'));

server.registerTool('dmp_insight_get_keyword_report_page', {
  description: '单独读取一页已投放关键词、未投放关键词或已投放商品，并返回关键词报表可用日期。',
  inputSchema: z.strictObject(withDmpTab(dmpInsightKeywordReportPageSchema)),
  annotations: { readOnlyHint: true },
}, withSavedDmpOutput(dmpInsightKeywordReportPageTool, 'keyword_report_page'));

server.registerTool('dmp_insight_list_peer_transfers', {
  description: '按页读取指定商品的同行资产流入或流出名单，保留标杆、日期与转移指标口径。',
  inputSchema: z.object(withDmpTab(dmpInsightPeerTransfersSchema)),
  annotations: { readOnlyHint: true },
}, withDmpOutput(dmpInsightPeerTransfersTool, {
  module: 'dmp', save: true, fileNameFn: params => `dmp_peer_${params.direction}_${params.page ?? 1}_${randomUUID()}`,
}));

async function main() {
  await registerSkillResources(server);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('eshop-data-extract MCP server running on stdio');
}

main().catch(console.error);

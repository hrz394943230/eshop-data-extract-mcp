#!/usr/bin/env node
import { registerMerchantReportTools } from './tools/merchant-reports.js';
import { registerSycmNativeTools } from './tools/sycm-native.js';
import { registerSycmOverviewTool } from './tools/sycm-overview.js';
import { registerSycmTableTools } from './tools/sycm-tables.js';
import { registerSycmRivalTools } from './tools/sycm-rivals.js';
import "./env.js"; // loads .env into process.env if present (no-op otherwise)
import { randomUUID } from 'node:crypto';
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { alimamaLoginTool } from "./tools/alimama-login.js";
import { checkCookieStatusTool } from "./tools/check-cookie-status.js";
import { pageToolResponse, registerBrowserPageTools } from "./tools/browser-page.js";
import { registerTaobaoSearchPageTool } from './tools/tb-search-page.js';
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
  dmpListShopCategoriesSchema, dmpListShopCategoriesTool,
  dmpListShopItemsSchema, dmpListShopItemsTool,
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
  dmpInsightBenchmarkListRawSchema, dmpInsightBenchmarkListRawTool,
  dmpInsightGrowthPathSchema, dmpInsightGrowthPathTool,
  dmpInsightLabelsRawSchema, dmpInsightLabelsRawTool,
  dmpInsightStrategyDiagnoseRawSchema, dmpInsightStrategyDiagnoseRawTool,
  dmpInsightAssetOverviewRawSchema, dmpInsightAssetOverviewRawTool,
  dmpInsightTrafficAnalysisSchema, dmpInsightTrafficAnalysisTool,
  dmpInsightAssetFlowAnalysisSchema, dmpInsightAssetFlowAnalysisTool,
  dmpInsightChannelAnalysisSchema, dmpInsightChannelAnalysisTool,
  dmpInsightCrowdAnalysisSchema, dmpInsightCrowdAnalysisTool,
  dmpInsightKeywordAnalysisSchema, dmpInsightKeywordAnalysisTool,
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

import { withOutputFormat } from './output-format.js';
import { TAOBAO_BACKEND } from './taobao/backend.js';

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.2.0",
});

const taobaoCdpNote = TAOBAO_BACKEND === 'cdp'
  ? '当前为 CDP 后端：会打开或复用一个淘宝数据工作标签页；商品采集工具不会主动打开登录页。'
  : '';

// ═══════════════════════════════════════════════════════
// 通用工具
// ═══════════════════════════════════════════════════════

registerMerchantReportTools(server);
registerSycmNativeTools(server);
registerSycmOverviewTool(server);
registerSycmTableTools(server);
registerSycmRivalTools(server);
registerBrowserPageTools(server);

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
      .enum(["wxt", "dmp", "taobao", "sycm", "all"])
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

server.tool(
  "dmp_boom_list_shop_categories",
  "【打爆路径】列出店铺所有商品类目（一级→二级→叶子类目三级结构），用于找到目标商品所在类目",
  dmpListShopCategoriesSchema,
  withOutputFormat(dmpListShopCategoriesTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_list_shop_items",
  "【打爆路径】按类目/关键词/生命周期筛选店铺商品列表（分页），返回 itemId/名称/类目/生命周期/价格/近30天GMV",
  dmpListShopItemsSchema,
  withOutputFormat(dmpListShopItemsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_shop_items_${p.keyword ?? 'all'}`,
  }),
);

server.tool(
  "dmp_boom_get_item_info",
  "【打爆路径】获取商品基础信息：生命周期阶段（冷启期→成长期→成熟期→爆品期→衰退期）、上架天数、类目名。不传 item_id 则返回 DMP 当前选中商品",
  dmpGetItemInfoSchema,
  withOutputFormat(dmpGetItemInfoTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_get_item_labels",
  "【打爆路径】获取商品标签画像和 DMP 推荐的推广策略建议",
  dmpGetItemLabelsSchema,
  withOutputFormat(dmpGetItemLabelsTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_get_latest_date",
  "【打爆路径】获取指定场景最新可用的数据日期（数据通常有 T+1 延迟），默认场景 goodsSpuCompete",
  dmpGetLatestDateSchema,
  withOutputFormat(dmpGetLatestDateTool, { module: 'dmp' }),
);

server.tool(
  "dmp_boom_list_success_items",
  "【打爆路径】获取与当前商品同品类的成功品列表，返回成功品 ID/标题/店铺/价格，可作为打爆路径对比对象",
  dmpGetCompeteSubjectsSchema,
  withOutputFormat(dmpGetCompeteSubjectsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_success_items_${p.item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_key_metrics",
  "【打爆路径】本品 vs 成功品关键经营指标对比（IPV、转化率、客单价、加购率等），成功品数据为脱敏范围值",
  dmpCompareKeyMetricsSchema,
  withOutputFormat(dmpCompareKeyMetricsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_key_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_promo_scene",
  "【打爆路径】按推广场景（关键词/全站/人群等）对比本品与成功品的推广效果（展现/点击/ROI），成功品数据为脱敏范围值",
  dmpComparePromoSceneSchema,
  withOutputFormat(dmpComparePromoSceneTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_promo_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_compare_crowd",
  "【打爆路径】对比本品与成功品的人群结构（新老客占比、各人群转化率和加购率），成功品数据为脱敏范围值",
  dmpCompareCrowdSchema,
  withOutputFormat(dmpCompareCrowdTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_compare_crowd_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_boom_get_promo_scene_detail",
  "【打爆路径】按推广场景+解决方案（手动出价/智能出价等）拆分的本品 vs 成功品推广效果对比，可指定具体场景（370=人群推广,371=关键词推广,372=全站推广,373=推荐推广）。成功品数据为脱敏范围值",
  dmpGetPromoSceneDetailSchema,
  withOutputFormat(dmpGetPromoSceneDetailTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_boom_promo_detail_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

// ── 单品洞察 ──

server.tool(
  "dmp_insight_get_benchmark_list",
  "【单品洞察/CDP】获取商品可用的对标选项（同行均值、TOP5%、自定义竞品等）。在已登录浏览器环境请求，原样透传接口 data",
  dmpInsightBenchmarkListRawSchema,
  withOutputFormat(dmpInsightBenchmarkListRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_asset_overview",
  "【单品洞察/CDP】获取单品资产分析 VIEW/OVIRW 卡片（Overall资产总量、Visit种草、Initiate首购、rEtain复购、Widen连带）。原样透传接口 data",
  dmpInsightAssetOverviewRawSchema,
  withOutputFormat(dmpInsightAssetOverviewRawTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_insight_asset_overview_${p.item_id}`,
  }),
);

server.tool(
  "dmp_insight_get_grow_diagnose",
  "【单品洞察/CDP】获取成长路径/成长诊断文本。原样透传接口 data",
  dmpInsightGrowthPathSchema,
  withOutputFormat(dmpInsightGrowthPathTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_strategy_diagnose",
  "【单品洞察/CDP】获取策略建议、投放建议和按钮链接。原样透传 POST /api/dmp/strategy/diagnose 的 data",
  dmpInsightStrategyDiagnoseRawSchema,
  withOutputFormat(dmpInsightStrategyDiagnoseRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_asset_flow_analysis",
  "【单品洞察/CDP】获取资产流动竞争分析全部数据（竞争诊断、本品/标杆流动概况、流入/加深/流出资产分析渠道、本品/标杆渠道对比、同行流入/流出明细）。原样透传页面相关 API data",
  dmpInsightAssetFlowAnalysisSchema,
  withOutputFormat(dmpInsightAssetFlowAnalysisTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_context",
  "【单品洞察/CDP】获取页面上下文：最新日期、单品信息、标杆列表和资产概览。所有子结果均为原始接口 data",
  dmpInsightContextSchema,
  withOutputFormat(dmpInsightContextTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_item_info",
  "【单品洞察/CDP】获取单品信息卡片原始数据。原样透传 /api/goods/item/info 的 data",
  dmpInsightItemInfoRawSchema,
  withOutputFormat(dmpInsightItemInfoRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_labels",
  "【单品洞察/CDP】获取分析结论/商品标签/策略洞察原始数据。原样透传 /api/goods/analysis/label 的 data",
  dmpInsightLabelsRawSchema,
  withOutputFormat(dmpInsightLabelsRawTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_traffic_analysis",
  "【单品洞察/CDP】获取单品流量分析原始数据（指标、趋势、渠道）。原样透传页面相关 API data",
  dmpInsightTrafficAnalysisSchema,
  withOutputFormat(dmpInsightTrafficAnalysisTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_channel_analysis",
  "【单品洞察/CDP】获取单品渠道分析原始数据（页面渠道分布，并保留会员价值渠道差异接口）。原样透传页面相关 API data",
  dmpInsightChannelAnalysisSchema,
  withOutputFormat(dmpInsightChannelAnalysisTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_crowd_analysis",
  "【单品洞察/CDP】获取单品人群洞察原始数据（画像日期、渠道、圈选人群、覆盖、特征）。原样透传页面相关 API data",
  dmpInsightCrowdAnalysisSchema,
  withOutputFormat(dmpInsightCrowdAnalysisTool, { module: 'dmp' }),
);

server.tool(
  "dmp_insight_get_keyword_analysis",
  "【单品洞察/CDP】获取单品关键词分析原始数据；scene_id 可传 371 限定关键词推广。原样透传页面相关 API data",
  dmpInsightKeywordAnalysisSchema,
  withOutputFormat(dmpInsightKeywordAnalysisTool, { module: 'dmp' }),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`eshop-data-extract MCP server running on stdio (taobao backend: ${TAOBAO_BACKEND})`);
}

main().catch(console.error);

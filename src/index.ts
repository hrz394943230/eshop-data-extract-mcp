import "./env.js"; // loads .env into process.env if present (no-op otherwise)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { alimamaLoginTool } from "./tools/alimama-login.js";
import { checkCookieStatusTool } from "./tools/check-cookie-status.js";
import { getWxtOverviewTool, getWxtOverviewSchema } from "./tools/get-wxt-overview.js";
import { getWxtPlansTool, getWxtPlansSchema } from "./tools/get-wxt-plans.js";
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
      .enum(["wxt", "dmp", "taobao", "all"])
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
  "拉取万相台各场景的计划明细（/campaign/horizontal/findPage.json），支持按 scene/date/status/item_id 列表筛选。数据自动保存到 ~/.eshop-mcp/wxt/，超长输出自动截断并附完整数据文件路径。",
  getWxtPlansSchema,
  withOutputFormat(getWxtPlansTool, {
    module: 'wxt',
    save: true,
    fileNameFn: () => 'wxt_plans',
  }),
);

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
  "淘宝 C 端登录：通过 CDP 打开 Chrome，引导用户完成淘宝登录后自动提取 cookie（与阿里妈妈登录分开管理，支持不同账号）",
  {},
  async () => {
    try {
      const result = await tbLoginTool();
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

server.tool(
  "tb_search",
  `淘宝关键词搜索商品列表（消费者视角），返回商品ID/标题/价格/销量/店铺/发货地等，支持排序和价格筛选。每次返回单页约44条，由 LLM 决定是否翻页。数据自动保存到 ~/.eshop-mcp/taobao/ ${taobaoCdpNote}`.trim(),
  tbSearchSchema,
  withOutputFormat(tbSearchTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_search_${p.keyword}`,
    maxChars: 4000,
  }),
);

server.tool(
  "tb_item_detail",
  `获取淘宝商品详情（消费者视角）：标题、价格、主图列表、SKU文本、商品属性、详情描述图片URL。需要先用 tb_search 获取 item_id。${taobaoCdpNote}`.trim(),
  tbItemDetailSchema,
  withOutputFormat(tbItemDetailTool, {
    module: 'taobao',
    save: true,
    fileNameFn: (p) => `tb_detail_${p.item_id}`,
  }),
);

server.tool(
  "tb_item_reviews",
  `获取淘宝商品评论（消费者视角），支持好/中/差评和有图筛选，自动翻页。返回评论内容、时间、图片URL、SKU、追评。默认50条，硬上限100条。数据自动保存到 ~/.eshop-mcp/taobao/ ${taobaoCdpNote}`.trim(),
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
// 达摩盘 (DMP) 工具 — 场景A: 单品全面诊断 & 场景B: 竞品深度对比
// ═══════════════════════════════════════════════════════

// ── 店铺类 ──

server.tool(
  "dmp_list_shop_categories",
  "列出店铺所有商品类目（一级→二级→叶子类目三级结构），用于找到目标商品所在类目",
  dmpListShopCategoriesSchema,
  withOutputFormat(dmpListShopCategoriesTool, { module: 'dmp' }),
);

server.tool(
  "dmp_list_shop_items",
  "按类目/关键词/生命周期筛选店铺商品列表（分页），返回 itemId/名称/类目/生命周期/价格/近30天GMV",
  dmpListShopItemsSchema,
  withOutputFormat(dmpListShopItemsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_shop_items_${p.keyword ?? 'all'}`,
  }),
);

// ── 商品类 ──

server.tool(
  "dmp_get_item_info",
  "获取商品基础信息：生命周期阶段（冷启期→成长期→成熟期→爆品期→衰退期）、上架天数、类目名。不传 item_id 则返回 DMP 当前选中商品",
  dmpGetItemInfoSchema,
  withOutputFormat(dmpGetItemInfoTool, { module: 'dmp' }),
);

server.tool(
  "dmp_get_item_labels",
  "获取商品标签画像和 DMP 推荐的推广策略建议",
  dmpGetItemLabelsSchema,
  withOutputFormat(dmpGetItemLabelsTool, { module: 'dmp' }),
);

server.tool(
  "dmp_get_benchmark_list",
  "获取商品可用的对标选项（同行均值、TOP5%、自定义竞品等），返回 benchmarkId 供其他工具使用",
  dmpGetBenchmarkListSchema,
  withOutputFormat(dmpGetBenchmarkListTool, { module: 'dmp' }),
);

// ── 元数据类 ──

server.tool(
  "dmp_get_latest_date",
  "获取指定场景最新可用的数据日期（数据通常有 T+1 延迟），默认场景 goodsSpuCompete",
  dmpGetLatestDateSchema,
  withOutputFormat(dmpGetLatestDateTool, { module: 'dmp' }),
);

// ── 单品洞察类 ──

server.tool(
  "dmp_get_asset_overview",
  "获取商品 OVITRW 六层人群资产概览（认知→兴趣→行动→首购→复购→至爱），自动保存到 ~/.eshop-mcp/dmp/",
  dmpGetAssetOverviewSchema,
  withOutputFormat(dmpGetAssetOverviewTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_asset_overview_${p.item_id}`,
  }),
);

server.tool(
  "dmp_get_grow_diagnose",
  "获取 DMP 生成的商品成长诊断文本（当前状态 + 建议），需要 benchmark_id（从 dmp_get_benchmark_list 获取）",
  dmpGetGrowDiagnoseSchema,
  withOutputFormat(dmpGetGrowDiagnoseTool, { module: 'dmp' }),
);

server.tool(
  "dmp_get_strategy_diagnose",
  "诊断商品当前的推广投放策略是否合理，给出优化建议",
  dmpGetStrategyDiagnoseSchema,
  withOutputFormat(dmpGetStrategyDiagnoseTool, { module: 'dmp' }),
);

// ── 竞争分析类 ──

server.tool(
  "dmp_get_compete_subjects",
  "获取与当前商品同品类的成功品列表（打爆路径），返回成功品 ID/标题/店铺/价格，可作为竞品分析对象。自动保存到 ~/.eshop-mcp/dmp/",
  dmpGetCompeteSubjectsSchema,
  withOutputFormat(dmpGetCompeteSubjectsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_compete_subjects_${p.item_id}`,
  }),
);

server.tool(
  "dmp_get_compete_diagnose",
  "获取商品竞争力诊断文本（相对于对标的竞争优劣势），需要 benchmark_id",
  dmpGetCompeteDiagnoseSchema,
  withOutputFormat(dmpGetCompeteDiagnoseTool, { module: 'dmp' }),
);

// ── 报表对比类（竞品数据为模糊脱敏范围值） ──

server.tool(
  "dmp_compare_key_metrics",
  "本品 vs 竞品关键经营指标对比（IPV、转化率、客单价、加购率等），竞品数据为脱敏范围值。自动保存到 ~/.eshop-mcp/dmp/",
  dmpCompareKeyMetricsSchema,
  withOutputFormat(dmpCompareKeyMetricsTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_compare_key_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_compare_promo_scene",
  "按推广场景（关键词/全站/人群等）对比本品与竞品的推广效果（展现/点击/ROI），竞品数据为脱敏范围值。自动保存到 ~/.eshop-mcp/dmp/",
  dmpComparePromoSceneSchema,
  withOutputFormat(dmpComparePromoSceneTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_compare_promo_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_compare_crowd",
  "对比本品与竞品的人群结构（新老客占比、各人群转化率和加购率），竞品数据为脱敏范围值。自动保存到 ~/.eshop-mcp/dmp/",
  dmpCompareCrowdSchema,
  withOutputFormat(dmpCompareCrowdTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_compare_crowd_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

server.tool(
  "dmp_get_promo_scene_detail",
  "按推广场景+解决方案（手动出价/智能出价等）拆分的本品 vs 竞品推广效果对比，可指定具体场景（370=人群推广,371=关键词推广,372=全站推广,373=推荐推广）。竞品数据为脱敏范围值。自动保存到 ~/.eshop-mcp/dmp/",
  dmpGetPromoSceneDetailSchema,
  withOutputFormat(dmpGetPromoSceneDetailTool, {
    module: 'dmp',
    save: true,
    fileNameFn: (p) => `dmp_promo_detail_${p.my_item_id}_vs_${p.comp_item_id}`,
  }),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`eshop-data-extract MCP server running on stdio (taobao backend: ${TAOBAO_BACKEND})`);
}

main().catch(console.error);

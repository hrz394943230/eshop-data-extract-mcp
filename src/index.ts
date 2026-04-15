import "./env.js"; // loads .env into process.env if present (no-op otherwise)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { alimamaLoginTool } from "./tools/alimama-login.js";
import { getWxtOverviewTool, getWxtOverviewSchema } from "./tools/get-wxt-overview.js";
import { getWxtPlansTool, getWxtPlansSchema } from "./tools/get-wxt-plans.js";
import {
  runPythonOnDataTool,
  runPythonOnDataSchema,
  RunPythonOnDataInputError,
} from './tools/run-python-on-data.js';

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
} from './tools/dmp-compare.js';

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.2.0",
});

// ═══════════════════════════════════════════════════════
// 通用工具
// ═══════════════════════════════════════════════════════

// alimama_login — 阿里妈妈生态统一登录（万相台 + 达摩盘）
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

// ═══════════════════════════════════════════════════════
// 万相台 (WXT) 工具
// ═══════════════════════════════════════════════════════

// get_wxt_overview — 万相台场景汇总数据
server.tool(
  "get_wxt_overview",
  "拉取万相台各场景的汇总报表数据（/report/query.json），不做任何聚合/分类/诊断。",
  getWxtOverviewSchema,
  async (params) => {
    try {
      const result = await getWxtOverviewTool(params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(result, null, 2) },
        ],
      };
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

// get_wxt_plans — 万相台计划明细，可落盘
server.tool(
  "get_wxt_plans",
  "拉取万相台各场景的计划明细（/campaign/horizontal/findPage.json），支持按 scene/date/status 筛选。每次调用自动落盘 JSON 到 save_file_dir（默认 {用户主目录}/.eshop-mcp/plans/，跨平台），返回预览（5 条，按场景轮询）+ 文件完整路径，供 pandas 消费。",
  getWxtPlansSchema,
  async (params) => {
    try {
      const result = await getWxtPlansTool(params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(result, null, 2) },
        ],
      };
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

// run_python_on_data — 在 E2B 沙箱里跑 Python 做数据分析
server.tool(
  "run_python_on_data",
  "在 E2B 隔离沙箱中执行一段 Python 代码（预装 pandas/numpy/pyarrow/openpyxl/matplotlib/seaborn，支持中文字体）。可选上传本地文件到沙箱，然后跑代码，返回 stdout/stderr/results。matplotlib 画出的图会以 PNG 落盘到 output_dir（默认 os.tmpdir()）。首次调用会触发 template build，需要 1-2 分钟。需要设置 E2B_API_KEY 环境变量。",
  runPythonOnDataSchema,
  async (params) => {
    try {
      const result = await runPythonOnDataTool(params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(result, null, 2) },
        ],
      };
    } catch (err) {
      const isInputErr = err instanceof RunPythonOnDataInputError;
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
              kind: isInputErr ? "input" : "runtime",
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════════════════
// 达摩盘 (DMP) 工具 — 场景A: 单品全面诊断 & 场景B: 竞品深度对比
// ═══════════════════════════════════════════════════════

/** 通用 DMP 工具包装器 */
function wrapDmpTool<P>(handler: (params: P) => Promise<unknown>) {
  return async (params: P) => {
    try {
      const result = await handler(params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(result, null, 2) },
        ],
      };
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
  };
}

// ── 店铺类 ──

server.tool(
  "dmp_list_shop_categories",
  "列出店铺所有商品类目（一级→二级→叶子类目三级结构），用于找到目标商品所在类目",
  dmpListShopCategoriesSchema,
  wrapDmpTool(dmpListShopCategoriesTool),
);

server.tool(
  "dmp_list_shop_items",
  "按类目/关键词/生命周期筛选店铺商品列表（分页），返回 itemId/名称/类目/生命周期/价格/近30天GMV",
  dmpListShopItemsSchema,
  wrapDmpTool(dmpListShopItemsTool),
);

// ── 商品类 ──

server.tool(
  "dmp_get_item_info",
  "获取商品基础信息：生命周期阶段（冷启期→成长期→成熟期→爆品期→衰退期）、上架天数、类目名。不传 item_id 则返回 DMP 当前选中商品",
  dmpGetItemInfoSchema,
  wrapDmpTool(dmpGetItemInfoTool),
);

server.tool(
  "dmp_get_item_labels",
  "获取商品标签画像和 DMP 推荐的推广策略建议",
  dmpGetItemLabelsSchema,
  wrapDmpTool(dmpGetItemLabelsTool),
);

server.tool(
  "dmp_get_benchmark_list",
  "获取商品可用的对标选项（同行均值、TOP5%、自定义竞品等），返回 benchmarkId 供其他工具使用",
  dmpGetBenchmarkListSchema,
  wrapDmpTool(dmpGetBenchmarkListTool),
);

// ── 元数据类 ──

server.tool(
  "dmp_get_latest_date",
  "获取指定场景最新可用的数据日期（数据通常有 T+1 延迟），默认场景 goodsSpuCompete",
  dmpGetLatestDateSchema,
  wrapDmpTool(dmpGetLatestDateTool),
);

// ── 单品洞察类 ──

server.tool(
  "dmp_get_asset_overview",
  "获取商品 OVITRW 六层人群资产概览（认知→兴趣→行动→首购→复购→至爱），自动落盘 JSON 到 ~/.eshop-mcp/dmp/",
  dmpGetAssetOverviewSchema,
  wrapDmpTool(dmpGetAssetOverviewTool),
);

server.tool(
  "dmp_get_grow_diagnose",
  "获取 DMP 生成的商品成长诊断文本（当前状态 + 建议），需要 benchmark_id（从 dmp_get_benchmark_list 获取）",
  dmpGetGrowDiagnoseSchema,
  wrapDmpTool(dmpGetGrowDiagnoseTool),
);

server.tool(
  "dmp_get_strategy_diagnose",
  "诊断商品当前的推广投放策略是否合理，给出优化建议",
  dmpGetStrategyDiagnoseSchema,
  wrapDmpTool(dmpGetStrategyDiagnoseTool),
);

// ── 竞争分析类 ──

server.tool(
  "dmp_get_compete_subjects",
  "获取与当前商品存在人群资产争夺的竞品列表及排名。transfer_type=1 查谁在抢你的用户，=2 查用户流向谁。自动落盘 JSON",
  dmpGetCompeteSubjectsSchema,
  wrapDmpTool(dmpGetCompeteSubjectsTool),
);

server.tool(
  "dmp_get_compete_diagnose",
  "获取商品竞争力诊断文本（相对于对标的竞争优劣势），需要 benchmark_id",
  dmpGetCompeteDiagnoseSchema,
  wrapDmpTool(dmpGetCompeteDiagnoseTool),
);

// ── 报表对比类（竞品数据为模糊脱敏范围值） ──

server.tool(
  "dmp_compare_key_metrics",
  "本品 vs 竞品关键经营指标对比（IPV、转化率、客单价、加购率等），竞品数据为脱敏范围值。自动落盘 JSON",
  dmpCompareKeyMetricsSchema,
  wrapDmpTool(dmpCompareKeyMetricsTool),
);

server.tool(
  "dmp_compare_promo_scene",
  "按推广场景（关键词/全站/人群等）对比本品与竞品的推广效果（展现/点击/ROI），竞品数据为脱敏范围值。自动落盘 JSON",
  dmpComparePromoSceneSchema,
  wrapDmpTool(dmpComparePromoSceneTool),
);

server.tool(
  "dmp_compare_crowd",
  "对比本品与竞品的人群结构（新老客占比、各人群转化率和加购率），竞品数据为脱敏范围值。自动落盘 JSON",
  dmpCompareCrowdSchema,
  wrapDmpTool(dmpCompareCrowdTool),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("eshop-data-extract MCP server running on stdio");
}

main().catch(console.error);

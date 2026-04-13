import "./env.js"; // loads .env into process.env if present (no-op otherwise)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { wxtLoginTool } from "./tools/wxt-login.js";
import { wxtRefreshCookieTool } from "./tools/wxt-refresh-cookie.js";
import { getWxtOverviewTool, getWxtOverviewSchema } from "./tools/get-wxt-overview.js";
import { getWxtPlansTool, getWxtPlansSchema } from "./tools/get-wxt-plans.js";
import {
  runPythonOnDataTool,
  runPythonOnDataSchema,
  RunPythonOnDataInputError,
} from './tools/run-python-on-data.js';

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.2.0",
});

// wxt_login — 万相台登录
server.tool(
  "wxt_login",
  "万相台（阿里妈妈）登录：通过 CDP 打开 Chrome，引导用户登录后自动提取 cookie",
  {},
  async () => {
    try {
      const result = await wxtLoginTool();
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

// wxt_refresh_cookie — 万相台 Cookie 刷新
server.tool(
  "wxt_refresh_cookie",
  "万相台（阿里妈妈）Cookie 刷新：在已登录的 Chrome 上重新提取 cookie，不弹登录窗口",
  {},
  async () => {
    try {
      const result = await wxtRefreshCookieTool();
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
              expiresHint: "",
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("eshop-data-extract MCP server running on stdio");
}

main().catch(console.error);

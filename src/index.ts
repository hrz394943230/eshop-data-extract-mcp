import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { wxtLoginTool } from "./tools/wxt-login.js";
import { wxtRefreshCookieTool } from "./tools/wxt-refresh-cookie.js";
import { getWxtOverviewTool, getWxtOverviewSchema } from "./tools/get-wxt-overview.js";
import { getWxtPlansTool, getWxtPlansSchema } from "./tools/get-wxt-plans.js";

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
  "拉取万相台各场景的计划明细（/campaign/horizontal/findPage.json），支持按 scene/date/status 筛选，支持传 save_file_path 把结果落盘为 JSON 供 pandas 消费。",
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("eshop-data-extract MCP server running on stdio");
}

main().catch(console.error);

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { patrolStoreTool } from "./tools/patrol.js";
import { loginTool } from "./tools/login.js";
import { refreshCookieTool } from "./tools/refresh-cookie.js";
import { ALL_SCENES } from "./config.js";

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.1.0",
});

// patrol_store — 巡店主工具
server.tool(
  "patrol_store",
  "采集推广场景的计划数据 + 汇总数据 + 效率分类诊断（巡店）",
  {
    storeName: z.string().describe("店铺名称（用于快照存储标识）"),
    scenes: z
      .array(z.string())
      .optional()
      .describe("要巡检的场景列表，默认 ['onesite','search','display']"),
    date: z
      .string()
      .optional()
      .describe("报表日期 YYYY-MM-DD，默认今天"),
    statusList: z
      .array(z.string())
      .optional()
      .describe("计划状态过滤，默认 ['start']"),
    maxPlans: z
      .number()
      .optional()
      .describe("每个场景最大拉取计划数，默认 200"),
  },
  async (params) => {
    try {
      const result = await patrolStoreTool(params);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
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

// login — 登录工具
server.tool(
  "login",
  "通过 CDP 打开 Chrome 浏览器，引导用户登录阿里妈妈，登录成功后自动提取 cookie",
  {},
  async () => {
    try {
      const result = await loginTool();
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

// refresh_cookie — Cookie 刷新工具
server.tool(
  "refresh_cookie",
  "在已登录的 Chrome 上刷新 cookie（不需要重新登录）",
  {},
  async () => {
    try {
      const result = await refreshCookieTool();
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("eshop-data-extract MCP server running on stdio");
}

main().catch(console.error);

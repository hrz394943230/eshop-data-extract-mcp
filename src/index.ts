import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "eshop-data-extract",
  version: "0.1.0",
});

// Example tool: extract product data
server.tool(
  "extract_product",
  "Extract product data from an e-commerce page",
  {
    url: z.string().url().describe("The product page URL to extract data from"),
  },
  async ({ url }) => {
    // TODO: implement actual extraction logic
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ url, message: "Not implemented yet" }, null, 2),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("eshop-data-extract MCP server running on stdio");
}

main().catch(console.error);

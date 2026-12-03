import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fxgInventoryInput, fxgInventoryOutput, isFxgInventoryPage, readFxgInventory } from '../cdp/douyin-shop-inventory.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

export function registerDouyinShopInventoryTools(server: McpServer): void {
  const platform = 'douyin_shop';
  server.registerTool('douyin_shop_list_sku_inventory', {
    description: '复用已登记的抖店会话，通过平台接口分页查询店铺 SKU 总库存、可售库存和预留库存。',
    inputSchema: fxgInventoryInput,
    outputSchema: fxgInventoryOutput,
    annotations: {readOnlyHint:true},
  }, args => pageToolResponse(() => withRegisteredMerchantSession(platform,args.tab_id,async (page,tab_id,identity,stored) => ({
    platform,tab_id,account_id:identity.accountId,shop_id:identity.storeId,
    ...await readFxgInventory(page,identity,args,createReportSanitizer(stored.redactionCookies)),
  }),isFxgInventoryPage)));
}

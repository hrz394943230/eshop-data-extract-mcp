import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fxgInventoryInput, fxgInventoryOutput, isFxgInventoryPage, readFxgInventory } from '../cdp/douyin-shop-inventory.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

export function registerDouyinShopInventoryTools(server: McpServer): void {
  const platform = 'douyin_shop';
  server.registerTool('douyin_shop_list_sku_inventory', {
    description: '在已登记的抖店商品库存管理页，分页读取当前店铺的 SKU 总库存、可售库存和预留库存。',
    inputSchema: fxgInventoryInput,
    outputSchema: fxgInventoryOutput,
    annotations: {readOnlyHint:true},
  }, args => pageToolResponse(() => withRegisteredMerchantPage(platform,args.tab_id,async (page,tab_id,identity,stored) => ({
    platform,tab_id,account_id:identity.accountId,shop_id:identity.storeId,
    ...await readFxgInventory(page,identity,args,createReportSanitizer(stored.cookies)),
  }),isFxgInventoryPage)));
}

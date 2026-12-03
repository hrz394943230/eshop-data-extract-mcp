import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fxgAftersaleInput, fxgAftersaleOutput, isFxgAftersalePage, readFxgAftersales } from '../cdp/douyin-shop-aftersales.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

export function registerDouyinShopAftersaleTools(server: McpServer): void {
  const platform = 'douyin_shop';
  server.registerTool('douyin_shop_list_after_sales', {
    description:'复用已登记的抖店会话，通过平台接口分页查询售后单、状态、申请时间和逐商品退款金额。',
    inputSchema:fxgAftersaleInput,
    outputSchema:fxgAftersaleOutput,
    annotations:{readOnlyHint:true},
  }, args => pageToolResponse(() => withRegisteredMerchantSession(platform,args.tab_id,async (page,tab_id,identity,stored) => ({
    platform,tab_id,account_id:identity.accountId,shop_id:identity.storeId,
    ...await readFxgAftersales(page,identity,args,createReportSanitizer(stored.redactionCookies)),
  }),isFxgAftersalePage)));
}

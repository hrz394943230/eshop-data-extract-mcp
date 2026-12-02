import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { isJdShopOrderList, jdShopContextOutput, jdShopOrdersOutput, jdShopProductsOutput, readJdShopContext,
  readJdShopOrders, readJdShopProducts } from '../cdp/jd-shop.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'jd_shop';
const tabId = z.string().min(1).max(128).optional();
const listInput = z.strictObject({tab_id:tabId,max_rows:z.int().min(1).max(200).optional()});
const scope = {platform:z.literal(platform),tab_id:z.string()};
const listScope = {...scope,account_id:jdShopContextOutput.shape.account_id,business_id:jdShopContextOutput.shape.business_id,
  store_id:jdShopContextOutput.shape.store_id};

export function registerJdShopTools(server: McpServer): void {
  server.registerTool('jd_shop_get_account_context', {
    description:'核对已登记的京麦浏览器会话，返回当前京东账号和所选业务主体。',
    inputSchema:z.strictObject({tab_id:tabId}),
    outputSchema:jdShopContextOutput.extend(scope),
    annotations:{readOnlyHint:true},
  }, ({tab_id}) => pageToolResponse(() => withRegisteredMerchantPage(platform,tab_id,async (page,selected,identity) => ({
    platform,tab_id:selected,...await readJdShopContext(page,identity),
  }))));

  const tools = [
    {name:'jd_shop_read_current_products',description:'读取京麦商品列表当前页能确认归属的 SKU、商品编码及库存。',
      read:readJdShopProducts, output:jdShopProductsOutput, accepts:undefined},
    {name:'jd_shop_read_current_orders',description:'读取京麦订单查询与跟踪当前页能确认归属的订单号、状态、下单时间及页面实付。',
      read:readJdShopOrders, output:jdShopOrdersOutput, accepts:isJdShopOrderList},
  ] as const;
  for (const {name,description,read,output,accepts} of tools) {
    server.registerTool(name, {description,inputSchema:listInput,outputSchema:output.extend(listScope),annotations:{readOnlyHint:true}},
      ({tab_id,max_rows}) => pageToolResponse(() => withRegisteredMerchantPage(platform,tab_id,async (page,selected,identity,stored) => {
        const sanitizer = createReportSanitizer(stored.cookies);
        const clean = (value: string) => sanitizer.json(value) === value ? value : '';
        return {platform,tab_id:selected,account_id:identity.accountId,business_id:identity.businessId,store_id:identity.storeId ?? null,
          ...await read(page,identity,max_rows ?? 50,clean)};
      },accepts)));
  }
}

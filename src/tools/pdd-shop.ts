import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { pddShopContextSchema, readPddShopContext } from '../cdp/pdd-shop.js';
import {
  isPddShopAfterSaleDetail, isPddShopAfterSales, pddAfterSaleId, pddShopAfterSaleDetailOutput, pddShopAfterSalesOutput,
  readPddShopCurrentAfterSaleDetail, readPddShopCurrentAfterSales,
} from '../cdp/pdd-shop-aftersales.js';
import {
  isPddShopOrders, pddShopOrdersOutput, readPddShopCurrentOrders,
} from '../cdp/pdd-shop-orders.js';
import { isPddShopOrderDetail, pddShopOrderReceiptOutput, readPddShopCurrentOrderReceipt } from '../cdp/pdd-shop-order-receipt.js';
import { pddShopCustomerServiceOutput, readPddShopCurrentCustomerService } from '../cdp/pdd-shop-customer-service.js';
import { pddShopTrafficOutput, readPddShopCurrentTraffic } from '../cdp/pdd-shop-traffic.js';
import { pddOrderId } from '../cdp/pdd-shop-values.js';
import {
  isPddShopProducts, pddProductId, pddShopProductsOutput, pddShopProductSkusOutput, readPddShopCurrentProducts,
  readPddShopCurrentProductSkus,
} from '../cdp/pdd-shop-products.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { readPddReport } from './pdd-report.js';

const platform = 'pdd_shop';
const tabId = z.string().min(1).max(128).optional();
const scope = {platform:z.literal(platform),tab_id:z.string()};
const shopScope = {...scope,account_id:pddShopContextSchema.account_id,shop_id:pddShopContextSchema.shop_id};

function read<T extends object>(id: string | undefined,
  report: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string) => Promise<T>,
  acceptsPage?: (url: URL) => boolean,
) {
  return readPddReport(platform, id, async (page, identity, clean) => ({
    account_id:identity.accountId,shop_id:identity.storeId,
    ...await report(page,identity,value => clean(value) === value ? value : ''),
  }), acceptsPage);
}

export function registerPddShopTools(server: McpServer): void {
  server.registerTool('pdd_shop_get_account_context', {
    description: '核对已登记的拼多多商家后台会话，读取当前操作者、店铺和平台角色。',
    inputSchema: z.strictObject({ tab_id:tabId }),
    outputSchema: z.strictObject({ ...scope, ...pddShopContextSchema }),
    annotations: { readOnlyHint: true },
  }, ({tab_id}) => read(tab_id, readPddShopContext));

  server.registerTool('pdd_shop_read_current_orders', {
    description: '读取拼多多商家后台订单查询的当前页，返回订单、商品、页面显示的金额、筛选和分页。',
    inputSchema:z.strictObject({tab_id:tabId,max_rows:z.int().min(1).max(200).optional()}),
    outputSchema:pddShopOrdersOutput.extend(shopScope),
    annotations:{readOnlyHint:true},
  }, ({tab_id,max_rows}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentOrders(page,identity,max_rows ?? 50,clean), isPddShopOrders));

  server.registerTool('pdd_shop_read_current_order_receipt', {
    description:'读取已打开的拼多多订单详情页中可核对的实付、实收、预估实收和优惠承担金额。',
    inputSchema:z.strictObject({tab_id:tabId,order_id:z.string().regex(pddOrderId).optional(),max_discount_rows:z.int().min(1).max(100).optional()}),
    outputSchema:pddShopOrderReceiptOutput.extend(shopScope),
    annotations:{readOnlyHint:true},
  }, ({tab_id,order_id,max_discount_rows}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentOrderReceipt(page,identity,order_id,max_discount_rows ?? 50,clean), isPddShopOrderDetail));

  server.registerTool('pdd_shop_read_current_customer_service', {
    description:'读取拼多多商家后台「客服数据 → 服务数据」中可见的实时指标和当前周期概览。',
    inputSchema: z.strictObject({ tab_id:tabId }),
    outputSchema: pddShopCustomerServiceOutput.extend(shopScope),
    annotations: { readOnlyHint:true },
  }, ({tab_id}) => read(tab_id, readPddShopCurrentCustomerService));

  server.registerTool('pdd_shop_read_current_traffic', {
    description:'读取拼多多商家后台「流量数据 → 流量看板」可见的实时流量和当前历史周期指标。',
    inputSchema: z.strictObject({ tab_id:tabId }),
    outputSchema: pddShopTrafficOutput.extend(shopScope),
    annotations: { readOnlyHint:true },
  }, ({tab_id}) => read(tab_id, readPddShopCurrentTraffic));

  server.registerTool('pdd_shop_read_current_after_sales', {
    description:'读取拼多多商家售后工作台当前页的售后单、关联订单、申请时间、售后状态、显示的退款金额和分页。',
    inputSchema:z.strictObject({tab_id:tabId,max_rows:z.int().min(1).max(200).optional()}),
    outputSchema:pddShopAfterSalesOutput.extend(shopScope),
    annotations:{readOnlyHint:true},
  }, ({tab_id,max_rows}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentAfterSales(page,identity,max_rows ?? 50,clean), isPddShopAfterSales));

  server.registerTool('pdd_shop_read_current_after_sale_detail', {
    description:'读取当前拼多多售后详情页的售后单与关联订单、售后状态、申请原因分类、退款金额和时间。',
    inputSchema:z.strictObject({tab_id:tabId,after_sale_id:z.string().regex(pddAfterSaleId).optional()}),
    outputSchema:pddShopAfterSaleDetailOutput.extend(shopScope),
    annotations:{readOnlyHint:true},
  }, ({tab_id,after_sale_id}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentAfterSaleDetail(page,identity,after_sale_id,clean), isPddShopAfterSaleDetail));

  server.registerTool('pdd_shop_read_current_products', {
    description:'读取拼多多商家商品列表当前页的商品编号、展示价格区间、活动价、总库存和分页。',
    inputSchema:z.strictObject({tab_id:tabId,max_rows:z.int().min(1).max(200).optional()}),
    outputSchema:pddShopProductsOutput.extend(shopScope),annotations:{readOnlyHint:true},
  }, ({tab_id,max_rows}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentProducts(page,identity,max_rows ?? 50,clean), isPddShopProducts));

  server.registerTool('pdd_shop_read_current_product_skus', {
    description:'读取商品列表中当前已打开的指定商品规格表，返回可见 SKU、库存和价格，标明已展开或完整覆盖。',
    inputSchema:z.strictObject({tab_id:tabId,product_id:z.string().regex(pddProductId),max_rows:z.int().min(1).max(200).optional()}),
    outputSchema:pddShopProductSkusOutput.extend(shopScope),annotations:{readOnlyHint:true},
  }, ({tab_id,product_id,max_rows}) => read(tab_id, (page,identity,clean) =>
    readPddShopCurrentProductSkus(page,identity,product_id,max_rows ?? 50,clean), isPddShopProducts));
}

import { z } from 'zod';
import {
  fxgId, fxgIdPattern, fxgInteger, fxgInventorySurface, fxgObject, fxgPagination, isFxgSurface, readFxgReport,
} from './douyin-shop-session.js';
import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import type { createReportSanitizer } from './report-sanitizer.js';

const inventoryPath = fxgInventorySurface.requests[0];
export const isFxgInventoryPage = (url: URL) => isFxgSurface(url,fxgInventorySurface);
const positiveId = z.string().regex(fxgIdPattern);
const pageSize = z.union([z.literal(10), z.literal(20)]);
const inventoryQuery = {
  product_id: positiveId.optional(), sku_id: positiveId.optional(),
  page: z.int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / 20)).optional(), page_size: pageSize.optional(),
};
export const fxgInventoryInput = z.strictObject({tab_id: z.string().min(1).max(128).optional(), ...inventoryQuery});
type InventoryInput = z.infer<typeof fxgInventoryInput>;
type Sanitizer = ReturnType<typeof createReportSanitizer>;

export const fxgInventoryOutput = z.strictObject({
  platform: z.literal('douyin_shop'), tab_id: z.string(), account_id: positiveId, shop_id: positiveId,
  product_id: positiveId.nullable(), sku_id: positiveId.nullable(), page: z.int().positive(), page_size: pageSize,
  total_rows: z.int().nonnegative().nullable(), has_next: z.boolean().nullable(),
  status: z.enum(['results', 'empty']),
  rows: z.array(z.strictObject({
    product_id: positiveId, sku_id: positiveId, product_name: z.string().nullable(), sku_name: z.string().nullable(),
    total_stock: z.int().nullable(), sellable_stock: z.int().nullable(), reserved_stock: z.int().nullable(),
  })),
});

export async function readFxgInventory(page: PageProbe, identity: PageIdentity, args: InventoryInput, sanitizer: Sanitizer) {
  const shopId = identity.storeId;
  if (!shopId) throw new CdpPageError('AUTH_UNVERIFIED');
  const {product_id = null, sku_id = null, page: pageNumber = 1, page_size = 20} = args;
  const filters = new URLSearchParams({page:String(pageNumber - 1),pageSize:String(page_size),
    stock_type:'0',product_status:'0',order_field:'create_time',sort:'1'});
  if (product_id) filters.set('product_id',product_id);
  if (sku_id) filters.set('sku_id',sku_id);
  const result = await readFxgReport(page,fxgInventorySurface,identity,`
    const result = await readReport(${JSON.stringify(inventoryPath + '?' + filters.toString())});
    if (result.status !== '0') return statusOnly(result);
    return {status:result.status,total:result.total,totalMissing:result.totalMissing,
      rows:Array.isArray(result.data) ? result.data.map(row => ({
        shop_id:row?.shop_id === undefined ? undefined : clean(row.shop_id),
        product_id:clean(row?.product_id),sku_id:clean(row?.sku_id),
        product_name:clean(row?.product_info?.product_name),sku_name:clean(row?.product_info?.sku_info),
        source:clean(row?.source),stock_level:clean(row?.stock_level),
        total:clean(row?.stock_num_info?.total),on_sell:clean(row?.stock_num_info?.on_sell),reserver:clean(row?.stock_num_info?.reserver),
      })) : null};
  `,70000);
  if (!Array.isArray(result.rows) || result.rows.length > page_size) throw new CdpPageError('PAGE_READ_FAILED');
  const safeId = (value: unknown) => {
    const parsed = fxgId(value);
    if (!parsed || sanitizer.text(parsed) !== parsed) throw new CdpPageError('PAGE_READ_FAILED');
    return parsed;
  };
  const safeCount = (value: unknown) => {
    const parsed = fxgInteger(value);
    return parsed !== null && sanitizer.text(String(parsed)) === String(parsed) ? parsed : null;
  };
  const safeName = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    const text = value.trim();
    return sanitizer.text(text) === text ? text.slice(0,240) : null;
  };
  const rows = result.rows.map(value => {
    const row = fxgObject(value);
    if (row?.shop_id !== undefined && fxgId(row.shop_id) !== shopId) throw new CdpPageError('IDENTITY_MISMATCH');
    const productId = safeId(row?.product_id);
    const skuId = safeId(row?.sku_id);
    if ((product_id && productId !== product_id) || (sku_id && skuId !== sku_id)) throw new CdpPageError('REPORT_FILTER_INVALID');
    const reportsStock = row?.source === 1;
    const reportsAvailableStock = reportsStock && row.stock_level !== 1;
    return {product_id:productId,sku_id:skuId,product_name:safeName(row?.product_name),sku_name:safeName(row?.sku_name),
      total_stock:reportsStock ? safeCount(row.total) : null,
      sellable_stock:reportsAvailableStock ? safeCount(row.on_sell) : null,
      reserved_stock:reportsAvailableStock ? safeCount(row.reserver) : null};
  });
  const count = safeCount(result.total);
  return {product_id,sku_id,page:pageNumber,page_size,
    ...fxgPagination(count,result.totalMissing === true,pageNumber,page_size,rows.length),rows};
}

import { z } from 'zod';
import {
  fxgAftersaleSurface, fxgId, fxgIdPattern, fxgInteger, fxgObject, fxgPagination, isFxgSurface, readFxgReport,
} from './douyin-shop-session.js';
import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import type { createReportSanitizer } from './report-sanitizer.js';

const [configPath,listPath] = fxgAftersaleSurface.requests;
export const isFxgAftersalePage = (url: URL) => isFxgSurface(url,fxgAftersaleSurface);
const positiveId = z.string().regex(fxgIdPattern);
const pageSize = z.union([z.literal(10),z.literal(20),z.literal(50),z.literal(100)]);
const input = z.strictObject({
  tab_id:z.string().min(1).max(128).optional(),
  after_sale_id:positiveId.optional(),
  order_id:positiveId.optional(),
  apply_start_date:z.iso.date().optional(),
  apply_end_date:z.iso.date().optional(),
  page:z.int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / 100)).optional(),
  page_size:pageSize.optional(),
});
export const fxgAftersaleInput = input.superRefine((args,context) => {
  if (args.after_sale_id && args.order_id) {
    context.addIssue({code:'custom',path:['after_sale_id'],message:'售后单号与订单号应分别查询'});
  }
  const {apply_start_date:start,apply_end_date:end} = args;
  if ((start === undefined) !== (end === undefined) || (start && end && start > end)) {
    context.addIssue({code:'custom',path:['apply_end_date'],message:'请填写起止申请日期，结束日期应晚于或等于开始日期'});
  }
});
type AftersaleInput = z.infer<typeof input>;
type Sanitizer = ReturnType<typeof createReportSanitizer>;

const nullableId = positiveId.nullable();
const count = z.int().nonnegative().nullable();
export const fxgAftersaleOutput = z.strictObject({
  platform:z.literal('douyin_shop'),tab_id:z.string(),account_id:positiveId,shop_id:positiveId,
  after_sale_id:nullableId,order_id:nullableId,apply_start_date:z.iso.date().nullable(),apply_end_date:z.iso.date().nullable(),
  timezone:z.literal('Asia/Shanghai'),page:z.int().positive(),page_size:pageSize,
  total_rows:count,has_next:z.boolean().nullable(),status:z.enum(['results','empty']),
  rows:z.array(z.strictObject({
    after_sale_id:positiveId,order_id:positiveId,after_sale_type_code:count,
    after_sale_status_code:z.string().nullable(),status_text:z.string().nullable(),
    applied_at:z.iso.datetime({offset:true}).nullable(),is_multi_refund:z.boolean().nullable(),
    items:z.array(z.strictObject({
      sku_order_id:nullableId,product_id:nullableId,requested_quantity:count,refund_amount_fen:count,
    })).nullable(),
  })),
});

const gray = {list_v1:{hit:true}};
const configUrl = configPath+'?'+new URLSearchParams({shop_hit_gray_info:JSON.stringify(gray)});

function appliedWindow(start: string | null, end: string | null) {
  if (!start && !end) return null;
  if (!start || !end || start > end) throw new CdpPageError('REPORT_FILTER_INVALID');
  return [Date.parse(start+'T00:00:00+08:00')/1000,Date.parse(end+'T23:59:59+08:00')/1000] as const;
}
function formatAppliedTime(value: number | null) {
  if (!value || value < 0 || value > 253402271999) return null;
  return new Date((value+28800)*1000).toISOString().replace('.000Z','+08:00');
}

export async function readFxgAftersales(page: PageProbe,identity: PageIdentity,args: AftersaleInput,sanitizer: Sanitizer) {
  const shop = identity.storeId;
  if (!shop) throw new CdpPageError('AUTH_UNVERIFIED');
  const {after_sale_id = null,order_id = null,apply_start_date = null,apply_end_date = null,page:pageNumber = 1,page_size = 10} = args;
  const period = appliedWindow(apply_start_date,apply_end_date);
  const query = {page:pageNumber,pageSize:page_size,order_by:['status_deadline asc'],
    search_receiver:'',after_sale_status:'',after_sale_type:'',reason:'',negotiate_status:'',
    order_flag:[],order_logistics_state:[],shop_hit_gray_info:gray,
    search_id:after_sale_id ?? order_id ?? undefined};
  const result = await readFxgReport(page,fxgAftersaleSurface,identity,`
    const config = await readReport(${JSON.stringify(configUrl)});
    if (config.status !== '0') return statusOnly(config);
    const version = clean(config.data?.version);
    if ((typeof version !== 'string' && !Number.isSafeInteger(version)) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,47}$/.test(String(version))) return {};
    if (config.data?.shop_id !== undefined && config.data.shop_id !== store) return {changed:true};
    const period = ${JSON.stringify(period)};
    if (period) {
      const fields = Array.isArray(config.data?.fields) ? config.data.fields : [];
      const date = fields.find(field => field?.field === 'date_range');
      const options = config.data?.options?.date_range ?? date?.options;
      const supported = date && Array.isArray(options) && options.some(option =>
        (option?.value ?? option?.value_int) === 'apply_time');
      if (!supported) return {unsupportedFilter:true};
    }
    const report = await readReport(${JSON.stringify(listPath)},{
      ...${JSON.stringify(query)},conf_version:version,...(period ? {apply_time_start:period[0],apply_time_end:period[1]} : {}),
    });
    if (report.status !== '0') return statusOnly(report);
    const claims = report.data?.shop_id === undefined ? [] : [clean(report.data.shop_id)];
    return {status:report.status,total:report.total,totalMissing:report.totalMissing,claims,
      rows:Array.isArray(report.data?.items) ? report.data.items.map(row => {
        const sale = row?.after_sale_info;
        const order = row?.order_info;
        const shopClaims = [row?.shop_id,sale?.shop_id,order?.shop_id].filter(value => value !== undefined).map(clean);
        const showRefund = (sale?.after_sale_type !== '3' && sale?.after_sale_type !== 3) ||
          (Array.isArray(row?.buttons) && row.buttons.some(button => button?.button === 'money_tracking'));
        return {
          shopClaims,after_sale_id:clean(sale?.after_sale_id),order_id:clean(order?.shop_order_id),
          applied_at:clean(sale?.apply_time),after_sale_type_code:clean(sale?.after_sale_type),
          after_sale_status_code:clean(sale?.after_sale_status),status_text:clean(sale?.after_sale_status_tag?.text),
          is_multi_refund:typeof sale?.is_multi_refund === 'boolean' ? sale.is_multi_refund : clean(sale?.is_multi_refund),
          items:Array.isArray(order?.related_order_info) ? order.related_order_info.map(item => ({
            shop_id:item?.shop_id === undefined ? undefined : clean(item.shop_id),
            sku_order_id:clean(item?.sku_order_id),product_id:clean(item?.product_id),
            requested_quantity:clean(item?.reason_text?.return_quantity),
            refund_amount_fen:showRefund ? clean(item?.reason_text?.refund_amount) : null,
          })) : null,
        };
      }) : null,
    };
  `,250000);
  if (!Array.isArray(result.rows) || result.rows.length > page_size || !Array.isArray(result.claims)) throw new CdpPageError('PAGE_READ_FAILED');
  const assertShop = (value: unknown) => {
    if (fxgId(value) !== shop) throw new CdpPageError('IDENTITY_MISMATCH');
  };
  result.claims.forEach(assertShop);
  const safeId = (value: unknown) => {
    const id = fxgId(value);
    return id && sanitizer.text(id) === id ? id : null;
  };
  const safeCount = (value: unknown) => {
    const count = fxgInteger(value);
    return count !== null && count >= 0 && sanitizer.text(String(count)) === String(count) ? count : null;
  };
  const safeText = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim() || sanitizer.text(value) !== value) return null;
    return value.trim().slice(0,120);
  };
  const seen = new Set<string>();
  const rows = result.rows.map(value => {
    const row = fxgObject(value);
    if (!row || !Array.isArray(row.shopClaims)) throw new CdpPageError('PAGE_READ_FAILED');
    row.shopClaims.forEach(assertShop);
    const saleId = safeId(row.after_sale_id);
    const orderId = safeId(row.order_id);
    if (!saleId || !orderId || seen.has(saleId)) throw new CdpPageError('PAGE_READ_FAILED');
    seen.add(saleId);
    const applied = safeCount(row.applied_at);
    const appliedAt = formatAppliedTime(applied);
    if ((after_sale_id && saleId !== after_sale_id) || (order_id && orderId !== order_id) ||
        (period && (!applied || applied < period[0] || applied > period[1] || !appliedAt))) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
    const nativeStatus = safeText(row.after_sale_status_code);
    const multi = row.is_multi_refund;
    return {
      after_sale_id:saleId,order_id:orderId,after_sale_type_code:safeCount(row.after_sale_type_code),
      after_sale_status_code:nativeStatus && /^[a-zA-Z0-9_-]{1,64}$/.test(nativeStatus) ? nativeStatus : null,
      status_text:safeText(row.status_text),applied_at:appliedAt,
      is_multi_refund:typeof multi === 'boolean' ? multi : multi === 1 || multi === '1' ? true : multi === 0 || multi === '0' ? false : null,
      items:Array.isArray(row.items) ? row.items.map(raw => {
        const item = fxgObject(raw);
        if (!item) throw new CdpPageError('PAGE_READ_FAILED');
        if (item.shop_id !== undefined) assertShop(item.shop_id);
        return {sku_order_id:safeId(item.sku_order_id),product_id:safeId(item.product_id),
          requested_quantity:safeCount(item.requested_quantity),refund_amount_fen:safeCount(item.refund_amount_fen)};
      }) : null,
    };
  });
  return {after_sale_id,order_id,apply_start_date,apply_end_date,timezone:'Asia/Shanghai' as const,page:pageNumber,page_size,
    ...fxgPagination(safeCount(result.total),result.totalMissing === true,pageNumber,page_size,rows.length),rows};
}

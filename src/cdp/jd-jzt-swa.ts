import { z } from 'zod';
import { evaluateJztRead, jztApiOrigin, jztBrowserHasVerificationPayload, jztDirectBrowserRequest, jztOrigin } from './jd-jzt-report-page.js';
import { jztSwaBrowserRequest, jztSwaPagePath, jztSwaPages, jztSwaPaths, type JztSwaPage } from './jd-jzt-swa-page.js';
import { assertJztRequestPin, jztExactAmount, jztReportCount, jztReportFilterValue, jztReportText, jztSpendAmountPattern } from './jd-jzt.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageIdentity, type PageProbe } from './page-session.js';

export const swaReportTypes = {
  account: { tab: 'account', effectTab: null, dimension: 15, campaignType: null, sizeKey: 'report_account' },
  single: { tab: 'campaignSingle', effectTab: 'Single', dimension: 24, campaignType: 101, sizeKey: 'report_campaign_single' },
  new_product: { tab: 'campaignNew', effectTab: 'New', dimension: 25, campaignType: 117, sizeKey: 'report_campaign_new' },
  whole_shop: { tab: 'campaignShop', effectTab: 'Shop', dimension: 26, campaignType: 118, sizeKey: 'report_campaign_shop' },
} as const;
export type SwaReportType = keyof typeof swaReportTypes;

const metricColumns = {
  cost: ['cost', 'cost'], sitewide_roi: ['totalOrderROI', 'swaOrderROI'],
  sitewide_transaction_amount: ['totalOrderSum', 'swaOrderSum'], sitewide_order_line_count: ['totalOrderCnt', 'swaOrderCnt'],
  sitewide_cost_per_order: ['orderCPA', 'swaOrderCPA'], core_impressions: ['impressions', 'swaImpressions'],
  core_clicks: ['clicks', 'swaClicks'], new_customers_180_days: ['newCustomer180Days', 'swaNewCustomersCnt'],
  coupon_impressions: ['couponImpressions', 'couponImpressions'], coupon_clicks: ['couponClicks', 'couponClicks'],
  coupon_amount: ['couponOrderSum', 'couponOrderSum'], coupon_order_line_count: ['couponOrderCnt', 'couponOrderCnt'],
  direct_order_amount: ['directOrderSum', 'swaDirectOrderSum'], direct_order_line_count: ['directOrderCnt', 'swaDirectOrderCnt'],
} as const;
const switchedMetrics = ['swaOrderROI', 'swaOrderSum', 'swaOrderCnt', 'swaOrderCPA', 'swaImpressions', 'swaClicks'];
const reportFields = ['date', 'pin', 'adName', 'materialName', 'materialType', 'sxuId'] as const;
const orderFields = ['orderId', 'skuId', 'skuMoney', 'skuNum', 'adName', 'spuId', 'orderTime', 'brandName',
  'orderStatusExpand', 'orderJobStatus', 'couponOrderFlag', 'couponSkuMoney'] as const;
const filterKeys = ['platform', 'province', 'orderStatus', 'orderStatusCategory', 'giftFlag', 'sxuId', 'skuId', 'spuId',
  'viewCountMetric'] as const;
const text = z.string().nullable();
const decimal = z.string().regex(jztSpendAmountPattern).nullable();
const date = z.iso.date();
const pageNumber = z.number().int().min(1).max(1_000_000);
const pageSize = z.number().int().min(1).max(100);
const filter = z.union([text, z.boolean(), z.array(z.union([text, z.boolean()]))]);
export const swaReportInput = { page: pageNumber.optional(), page_size: pageSize.optional() };
export const swaReportScope = {
  product_line: z.literal('whole_site_marketing'), timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  start_date: date, end_date: date, is_daily: z.boolean(), attribution_window_days: z.number().int().nonnegative().nullable(),
  attribution_caliber: z.number().int().nullable(), campaign_type: z.union([z.literal(101), z.literal(117), z.literal(118)]).nullable(),
  filters: z.partialRecord(z.enum(filterKeys), filter), sort: text, page: pageNumber, page_size: pageSize,
  total_rows: z.number().int().nonnegative().nullable(), has_next: z.boolean().nullable(), status: z.enum(['results', 'empty']),
};
export const swaPerformanceOutput = {
  metric_fields: z.partialRecord(z.enum(Object.keys(metricColumns) as Array<keyof typeof metricColumns>), z.string()),
  rows: z.array(z.strictObject({ date: text, report_account: text, promotion_name: text, material_name: text,
    material_type: z.enum(['sku', 'spu']).nullable(), material_id: text,
    metrics: z.strictObject(Object.fromEntries(Object.keys(metricColumns).map(key => [key, decimal]))) })),
};
export const swaOrderOutput = {
  report_type: z.enum(['single', 'new_product', 'whole_shop']),
  rows: z.array(z.strictObject({ order_id: z.string(), ordered_sku_id: text, sku_amount: decimal, sku_quantity: decimal,
    promotion_name: text, promoted_spu_id: text, order_time: text, brand_name: text,
    order_status_code: text, preorder_code: text, subsidy_order_code: text, subsidy_amount: decimal })),
};

type Dict = Record<string, unknown>;
type Clean = (value: string) => string;
type Options = { page?: number; page_size?: number };
const record = (value: unknown): value is Dict => value !== null && typeof value === 'object' && !Array.isArray(value);

async function request(page: PageProbe, identity: PageIdentity, view: JztSwaPage, reportType: SwaReportType | null, options: Options) {
  const path = view === 'effect' ? jztSwaPaths.effect : reportType === 'account' ? jztSwaPaths.account : jztSwaPaths.campaign;
  const target = jztApiOrigin + path;
  await assertJztRequestPin(page, target);
  const reply = await evaluateJztRead(page, String.raw`(async () => {
    const view = ${JSON.stringify(view)};
    const requestedType = ${JSON.stringify(reportType)};
    const account = ${JSON.stringify(identity.accountId)};
    const route = ${JSON.stringify(jztSwaPages[view])};
    const requested = ${JSON.stringify(options)};
    const variants = ${JSON.stringify(swaReportTypes)};
    const metricColumns = ${JSON.stringify(metricColumns)};
    const filters = ${JSON.stringify(filterKeys)};
    const needsVerification = () => ${browserHasVerificationNotice};
    const verification = { state: 'verification', verification: true };
    const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    const supported = () => location.origin === ${JSON.stringify(jztOrigin)} && ${jztSwaPagePath}.test(location.pathname) &&
      location.hash.split('?')[0] === '#' + route && !new URLSearchParams(location.hash.split('?')[1]).has('trafficSource') &&
      !new URLSearchParams(location.search).has('trafficSource') && !window.TrafficSourceHandler?.IS_AKSO;
    const allowKeys = new Set([...filters, 'campaignTypes','startDay','endDay','dateValues','isDaily','clickOrOrderCaliber',
      'clickOrOrderDay','obys','endHour','startHour','dateType','timeType','statType','dayRange']);
    const validNested = (value, depth = 0) => value == null || typeof value === 'boolean' || Number.isSafeInteger(value) ||
      (typeof value === 'string' && value.length <= 2000) || (depth < 3 && (Array.isArray(value) ? value.length <= 1000 &&
        value.every(item => validNested(item, depth + 1)) : record(value) && Object.entries(value).every(([key, item]) =>
          /^[A-Za-z][\w]{0,63}$/.test(key) && !/token|cookie|session|password|csrf|authorization|credential|secret/i.test(key) &&
          validNested(item, depth + 1))));
    const flatFilter = value => value == null || ['string', 'boolean'].includes(typeof value) || Number.isSafeInteger(value);
    const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    function select() {
      if (!supported()) return { state: 'unsupported' };
      const store = window.Store;
      if (store?.state?.pin !== account) return { state: store?.state?.pin ? 'mismatch' : 'unavailable' };
      if (store.state.forbidState === true) return { state: 'denied' };
      if (store.state.authCodesReady !== true) return { state: 'failure' };
      const pane = document.querySelectorAll('#main');
      const root = pane.length === 1 ? pane[0].__vue__?.$root : null;
      if (!root || root.$store !== store || root.$route?.path !== route) return { state: 'failure' };
      const pending = [root];
      const nodes = [];
      const seen = new Set();
      while (pending.length && seen.size < 2500) {
        const vm = pending.pop();
        if (!vm || seen.has(vm)) continue;
        seen.add(vm);
        if (vm.$store === store && vm.$el?.nodeType === 1 && pane[0].contains(vm.$el)) nodes.push(vm);
        if (Array.isArray(vm.$children)) pending.push(...vm.$children);
      }
      if (pending.length) return { state: 'failure' };
      const parents = nodes.filter(vm => vm.$options?.name === (view === 'account' ? 'Account' : 'Effect') &&
        typeof vm.tabContentChange === 'function' && Array.isArray(vm.tabList));
      if (parents.length !== 1) return { state: 'failure' };
      const parent = parents[0];
      const type = Object.keys(variants).find(key => variants[key][view === 'account' ? 'tab' : 'effectTab'] === parent.currTab);
      if (!type || !parent.tabList.some(tab => tab.name === parent.currTab)) return { state: 'denied' };
      if (requestedType && requestedType !== type) return { state: 'invalid' };
      const variant = variants[type];
      const tables = nodes.filter(vm => vm.propertyParams?.tabType === (view === 'account' ? 7 : 6) &&
        vm.propertyParams?.dimension === variant.dimension && vm.$refs?.planTable && parent.$el.contains(vm.$el) &&
        typeof vm.search === 'function' && vm.pin === account && record(vm.reqParam) && record(vm.filterParams) &&
        vm.filterParams === parent.commonFilterParam);
      if (tables.length !== 1) return { state: 'failure' };
      const table = tables[0];
      const params = table.reqParam;
      const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
      if (!date(parent.commonFilterParam.startDay) || !date(parent.commonFilterParam.endDay) ||
          !date(params.startDay) || !date(params.endDay) || params.startDay > params.endDay ||
          Object.keys(parent.commonFilterParam).some(key => (key !== 'dateValues' || type !== 'account') &&
            !same(parent.commonFilterParam[key], params[key])) ||
          (variant.campaignType === null ? params.campaignTypes != null : !same(params.campaignTypes, [variant.campaignType])) ||
          Object.keys(params).some(key => !allowKeys.has(key)) || !validNested(params) ||
          (params.obys != null && params.obys !== '' && !/^[a-zA-Z][\w]{0,63}\|(?:asc|desc)$/.test(params.obys))) return { state: 'invalid' };
      const sizePrefix = view === 'effect' ? 'report_effect_' + ({ single: 'single', new_product: 'new', whole_shop: 'shop' })[type] : variant.sizeKey;
      const configuredSize = Number(localStorage.getItem('swa_' + account + '_' + sizePrefix + '_page_size_val') || '10');
      const pageNum = requested.page ?? (table.pageNum > 0 ? table.pageNum : 1);
      const pageSize = requested.page_size ?? (table.pageNum > 0 ? table.pageSize : configuredSize);
      if (!Number.isSafeInteger(pageNum) || pageNum < 1 || pageNum > 1000000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        return { state: 'invalid' };
      }
      if (!Array.isArray(table.tableColumns) || !table.tableColumns.length) return { state: 'failure' };
      const columnKeys = new Set(table.tableColumns.map(column => column?.key));
      const metricFields = {};
      for (const [label, [key, rawName]] of Object.entries(metricColumns)) {
        const columns = table.tableColumns.filter(item => item?.key === key);
        if (columns.length > 1) return { state: 'failure' };
        if (!columns.length) continue;
        const rawField = columns[0].metaKey ?? key;
        if (rawField !== rawName && !(${JSON.stringify(switchedMetrics)}.includes(rawName) && rawField === rawName + 'V2')) return { state: 'failure' };
        metricFields[label] = rawField;
      }
      if (view === 'effect' && !['orderId','skuId','skuMoney','skuNum','orderTime'].every(key => columnKeys.has(key))) return { state: 'failure' };
      const body = { ...params, pageNum, pageSize };
      const raw = JSON.stringify(body);
      if (!raw || raw.length > 64000) return { state: 'invalid' };
      const selectedFilters = Object.fromEntries(filters.filter(key => Object.hasOwn(params, key) && (flatFilter(params[key]) ||
        Array.isArray(params[key]) && params[key].every(flatFilter))).map(key => [key, params[key]]));
      return { state: 'ready', raw, type, metricFields, columnKeys: [...columnKeys], scope: {
        start_date: params.startDay, end_date: params.endDay, is_daily: params.isDaily === true,
        attribution_window_days: Number.isSafeInteger(params.clickOrOrderDay) ? params.clickOrOrderDay : null,
        attribution_caliber: Number.isSafeInteger(params.clickOrOrderCaliber) ? params.clickOrOrderCaliber : null,
        filters: selectedFilters, sort: params.obys || null, campaign_type: variant.campaignType, page: pageNum, page_size: pageSize,
      } };
    }
    ${jztDirectBrowserRequest}
    ${jztSwaBrowserRequest}
    try {
      if (needsVerification()) return verification;
      const before = select();
      if (before.state !== 'ready') return { state: before.state };
      const reply = await postSwaReport(${JSON.stringify(path)}, JSON.parse(before.raw), needsVerification);
      if (needsVerification()) return verification;
      if (reply.state !== 'reply') return reply;
      if (typeof reply.text !== 'string') return { state: 'failure', status: reply.status };
      const oversized = reply.text.length > ${MAX_BOUNDED_RESULT_CHARS};
      const fields = view === 'effect' ? ${JSON.stringify(orderFields)}.filter(key => before.columnKeys.includes(key)) :
        [...${JSON.stringify(reportFields)}, ...Object.values(before.metricFields)];
      const exact = new Set([...fields, 'total','pageNum','pageSize']);
      let packet;
      try {
        packet = JSON.parse(reply.text, oversized ? undefined : (key, value, context) => {
          if (typeof value !== 'number' || !exact.has(key)) return value;
          if (typeof context?.source !== 'string') throw new TypeError('Number source unavailable');
          return context.source;
        });
      } catch { return { state: 'failure', status: reply.status }; }
      if (hasVerificationPayload(packet)) return verification;
      if (oversized || reply.status !== 200) return { state: 'failure', status: reply.status };
      const envelope = { state: 'reply', status: reply.status, code: packet?.code, subCode: packet?.subCode,
        notLogin: packet?.error === 'NotLogin', failed: Boolean(packet?.data && !packet.data.success && packet.data.message) };
      if (!['1',1].includes(packet?.code) || (Object.hasOwn(packet ?? {}, 'subCode') && !['1',1].includes(packet.subCode)) || envelope.failed) return envelope;
      const after = select();
      if (after.state === 'denied' || after.state === 'mismatch') return { state: after.state };
      if (after.state !== 'ready' || !same(before, after)) return { state: 'changed' };
      const data = packet.data;
      if (!record(data) || !Array.isArray(data.rows) || data.rows.length > before.scope.page_size || !data.rows.every(record)) return { state: 'failure' };
      const project = (row, names) => Object.fromEntries(names.filter(key => Object.hasOwn(row, key)).map(key => {
        const value = row[key];
        return [key, typeof value === 'string' && value.length <= 1000 ? value : null];
      }));
      return { ...envelope, type: before.type, scope: before.scope, metricFields: before.metricFields,
        pagination: project(data, ['total','pageNum','pageSize']), rows: data.rows.map(row => project(row, fields)) };
    } catch { return needsVerification() ? verification : { state: 'failure' }; }
  })()`, MAX_BOUNDED_RESULT_CHARS);
  await assertJztRequestPin(page, target);
  if (!record(reply)) throw new CdpPageError('PAGE_READ_FAILED');
  if (reply.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (reply.state === 'unavailable') throw new CdpPageError('AUTH_UNVERIFIED');
  if (reply.state === 'mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  if (reply.state === 'changed') throw new CdpPageError('PAGE_CHANGED');
  if (reply.state === 'invalid') throw new CdpPageError('REPORT_FILTER_INVALID');
  const codes = [String(reply.code), String(reply.subCode)];
  if (reply.status === 401 || reply.notLogin === true || codes.includes('-100')) throw new CdpPageError('AUTH_EXPIRED');
  if (reply.state === 'denied' || reply.status === 403 || codes.some(code => ['-200','-204','-300'].includes(code))) throw new CdpPageError('PERMISSION_DENIED');
  if (codes.includes('1012')) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (reply.state !== 'reply' || reply.status !== 200 || codes[0] !== '1' || (reply.subCode !== undefined && codes[1] !== '1') ||
      reply.failed || !record(reply.scope) || !record(reply.metricFields) || !record(reply.pagination) || !Array.isArray(reply.rows) ||
      !reply.rows.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
  return { type: reply.type, scope: reply.scope, metricFields: reply.metricFields, pagination: reply.pagination, rows: reply.rows };
}

async function reportRows(page: PageProbe, identity: PageIdentity, view: JztSwaPage, reportType: SwaReportType | null, options: Options, clean: Clean) {
  const { scope, rows, type, metricFields, pagination } = await request(page, identity, view, reportType, options);
  const number = pageNumber.safeParse(scope.page);
  const size = pageSize.safeParse(scope.page_size);
  const start = date.safeParse(scope.start_date);
  const end = date.safeParse(scope.end_date);
  if (!number.success || !size.success || !start.success || !end.success) throw new CdpPageError('PAGE_READ_FAILED');
  const serverPage = jztReportCount(pagination.pageNum);
  const serverSize = jztReportCount(pagination.pageSize);
  const total_rows = jztReportCount(pagination.total);
  if ((serverPage !== null && serverPage !== number.data) || (serverSize !== null && serverSize !== size.data)) throw new CdpPageError('PAGE_CHANGED');
  if (total_rows !== null && rows.length > Math.max(0, total_rows - (number.data - 1) * size.data)) throw new CdpPageError('PAGE_READ_FAILED');
  const filters = record(scope.filters) ? Object.fromEntries(Object.entries(scope.filters).map(([key, value]) => [key, jztReportFilterValue(value, clean)])) : {};
  return { rows, type, metricFields, context: { ...scope, start_date: start.data, end_date: end.data, page: number.data, page_size: size.data,
    filters, sort: jztReportText(scope.sort, clean), total_rows, has_next: total_rows === null ? null : number.data * size.data < total_rows,
    status: rows.length ? 'results' : 'empty', product_line: 'whole_site_marketing', currency: 'CNY', timezone: 'Asia/Shanghai' } };
}

export async function readSwaPerformance(page: PageProbe, identity: PageIdentity, reportType: SwaReportType, options: Options, clean: Clean) {
  const { rows, context, metricFields } = await reportRows(page, identity, 'account', reportType, options, clean);
  return { ...context, metric_fields: metricFields, rows: rows.map(row => {
    const material_id = jztReportText(row.sxuId, clean);
    const knownAccount = [identity.accountId, identity.masterAccountId].find(pin => pin && pin === row.pin);
    return {
      date: jztReportText(row.date, clean), report_account: knownAccount ?? jztReportText(row.pin, clean), promotion_name: jztReportText(row.adName, clean),
      material_name: jztReportText(row.materialName, clean), material_id,
      material_type: (reportType === 'whole_shop' && material_id) || row.materialType === '0' ? 'sku' : row.materialType === '1' ? 'spu' : null,
      metrics: Object.fromEntries(Object.keys(metricColumns).map(key => {
        const field = metricFields[key];
        return [key, typeof field === 'string' ? jztExactAmount(row[field], clean) : null];
      })),
    };
  }) };
}

export async function listSwaAttributedOrders(page: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { rows, context, type } = await reportRows(page, identity, 'effect', null, options, clean);
  return { ...context, report_type: type, rows: rows.map(row => {
    const order_id = jztReportText(row.orderId, clean);
    if (!order_id || !/^\d{1,40}$/.test(order_id)) throw new CdpPageError('PAGE_READ_FAILED');
    const time = jztReportText(row.orderTime, clean);
    return { order_id, ordered_sku_id: jztReportText(row.skuId, clean), sku_amount: jztExactAmount(row.skuMoney, clean),
      sku_quantity: jztExactAmount(row.skuNum, clean), promotion_name: jztReportText(row.adName, clean), promoted_spu_id: jztReportText(row.spuId, clean),
      order_time: time?.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3 $4:$5:$6') ?? null,
      brand_name: jztReportText(row.brandName, clean), order_status_code: jztReportText(row.orderStatusExpand, clean),
      preorder_code: jztReportText(row.orderJobStatus, clean), subsidy_order_code: jztReportText(row.couponOrderFlag, clean),
      subsidy_amount: jztExactAmount(row.couponSkuMoney, clean) };
  }) };
}

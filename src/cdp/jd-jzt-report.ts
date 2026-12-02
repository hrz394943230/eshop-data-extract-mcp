import { z } from 'zod';
import { evaluateJztRead, jztApiOrigin, jztBrowserHasVerificationPayload, jztDirectBrowserRequest, jztOrigin,
  jztReportPagePath, jztReportRoutes, type JztReportDimension } from './jd-jzt-report-page.js';
import { assertJztRequestPin, jztExactAmount, jztReportCount, jztReportFilterValue, jztReportText, jztSpendAmountPattern } from './jd-jzt.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageIdentity, type PageProbe } from './page-session.js';
import { isReportCredentialField } from './report-sanitizer.js';

const metricFields = {
  impressions: 'impressions', clicks: 'clicks', cost: 'cost', click_rate: 'CTR', average_click_cost: 'CPC',
  cost_per_thousand_impressions: 'CPM', order_line_count: 'totalOrderCnt', order_amount: 'totalOrderSum',
  direct_order_line_count: 'directOrderCnt', direct_order_amount: 'directOrderSum',
  indirect_order_line_count: 'indirectOrderCnt', indirect_order_amount: 'indirectOrderSum',
  cart_count: 'totalCartCnt', order_conversion_rate: 'totalOrderCVS', order_roi: 'totalOrderROI',
} as const;
const conversionMetrics = {
  ...metricFields,
  presale_order_line_count: 'totalPresaleOrderCnt', presale_order_amount: 'totalPresaleOrderSum',
  direct_cart_count: 'directCartCnt', indirect_cart_count: 'indirectCartCnt', average_order_line_cost: 'CPA',
} as const;
const productTargetingMetrics = {
  ...conversionMetrics, cart_rate: 'totalCartRate', average_cart_cost: 'totalCartCost',
  first_loan_user_count: 'firstLoanUV', average_first_loan_cost: 'firstLoanCost',
} as const;
const crowdMetrics = {
  ...productTargetingMetrics, valid_video_view_count: 'validWatchCnt',
  b_buy_concentration: 'jztBBuyConcentration', b_buy_lead_count: 'jztClueVolume',
  b_buy_order_amount: 'jztBBuyUserOrderSum', b_buy_order_line_count: 'jztBBuyUserOrderCnt',
} as const;
const trafficPackageMetrics = {
  ...crowdMetrics, ad_visitor_count: 'visitorCnt', new_ordering_customer_count: 'newCustomersCnt',
  new_customer_order_line_count: 'newCustomersOrderCnt', new_customer_order_amount: 'newCustomersGMV',
  new_customer_order_line_share: 'newCustomersOrderRate', converted_user_count: 'dealUserCnt', average_converted_user_cost: 'dealUserCost',
} as const;
const planUnitFields = {
  date: 'date', plan_id: 'campaignId', plan_name: 'campaignName', unit_id: 'groupId', unit_name: 'groupName',
} as const;
const rowFields = {
  ...planUnitFields,
  creative_id: 'adId', creative_name: 'adName', creative_type: 'creativeType', creative_type_experiment: 'adCreativeTypeExp',
  ad_creative_type: 'adCreativeType', keyword: 'keywordName', keyword_match_type: 'targetingType', keyword_word_type: 'wordType',
} as const;
const orientationFields = { ...planUnitFields, marketing_objective: 'fullMarketingScenarioTypeName' };
type PerformanceDimension = Exclude<JztReportDimension, 'orderEffect'>;
type FieldMap = Readonly<Record<string, string>>;
const dimensionFields: Partial<Record<PerformanceDimension, { rows: FieldMap; metrics: FieldMap }>> = {
  crowd: { rows: { ...orientationFields, crowd_id: 'crowdId', crowd_name: 'dmpName' }, metrics: crowdMetrics },
  product_targeting: { rows: { ...orientationFields, targeting_type: 'matchingType', sku_id: 'skuId', sku_name: 'skuName',
    category_id: 'skuCid3', category_name: 'skuCName3', brand_name: 'skuBrandNameCn', price_grade: 'priceGradesStr',
    target_shop_id: 'shopId', target_shop_name: 'shopName' }, metrics: productTargetingMetrics },
  traffic_package: { rows: { ...orientationFields, package_id: 'packageId', package_name: 'packageName' }, metrics: trafficPackageMetrics },
  store: { rows: { ...planUnitFields, creative_id: 'adId', creative_name: 'adName', store_id: 'storeId', store_name: 'storeName',
    province_name: 'provinceName', city_name: 'cityName' }, metrics: conversionMetrics },
};
const defaultReportFields = { rows: rowFields, metrics: metricFields };
const orderTextFields = {
  product_upc: 'UPC', brand_name: 'brandName', click_time: 'cookieTime', order_time: 'orderTime',
  plan_id: 'campaignId', plan_name: 'campaignName', unit_id: 'groupId', unit_name: 'groupName',
  creative_id: 'adId', creative_name: 'adName', delivery_channel: 'deliveryChannel',
  province: 'province', city: 'city', store_info: 'o2oStoreInfo', order_type: 'myselfStr',
  order_type_code: 'myselfExpand', order_status: 'orderStatusExpandStr', order_status_code: 'orderStatusExpand',
  coupon_flag: 'couponOrderFlag',
} as const;
const orderNumbers = { sku_amount: 'skuMoney', sku_quantity: 'skuNum', coupon_amount: 'couponSkuMoney' } as const;
const orderTotals = { sku_amount: 'skuMoney', sku_quantity: 'skuNum' } as const;
const orderIdentifier = z.string().regex(/^\d{1,100}$/);
const storeIdPattern = /^[1-9]\d{0,29}$/;
const storeIdsSchema = z.array(z.string().regex(storeIdPattern)).max(1);
const orderFieldColumns: Record<string, string> = {
  campaignId: 'campaignName', groupId: 'groupName', adId: 'adName',
  myselfExpand: 'myselfStr', orderStatusExpand: 'orderStatusExpandStr',
};
const deliveryTypes = ['total', 'audience', 'keyword', 'product'] as const;
const filterKeys = ['campaignIds', 'adGroupIds', 'groupIds', 'adIds', 'campaignType', 'campaignTypes', 'scenarioType',
  'fullMarketingScenarioTypes', 'marketingScenarios', 'marketingTargetingType', 'creativeTypes', 'type',
  'filters', 'targetingType', 'wordTypes', 'skuId', 'skuIds', 'deliveryType'] as const;
const orderFilterKeys = [...filterKeys, 'orderType', 'orderStatuses', 'province', 'provinceIds'] as const;
function reportFilterKeys(dimension: JztReportDimension) {
  switch (dimension) {
    case 'orderEffect': return orderFilterKeys;
    case 'product_targeting': return [...filterKeys, 'matchingType'] as const;
    case 'traffic_package': return [...filterKeys, 'packageIds'] as const;
    case 'store': return [...filterKeys, 'storeIds'] as const;
    default: return filterKeys;
  }
}
const date = z.iso.date();
const userId = z.string().regex(/^[1-9]\d{0,29}$/);
const pageNumber = z.number().int().min(1).max(1_000_000);
const pageSize = z.number().int().min(1).max(100);
const decimal = z.string().regex(jztSpendAmountPattern).nullable();
const text = z.string().nullable();
const filterScalar = z.union([z.string(), z.boolean(), z.null()]);
const filterValue = z.union([filterScalar, z.array(filterScalar)]);
export const jztReportInputs = { page: pageNumber.optional(), page_size: pageSize.optional() };
const reportScopeOutput = {
  product_line: z.literal('kuaiche'), start_date: date, end_date: date,
  timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'), is_daily: z.boolean(),
  selected_account_user_ids: z.array(userId), attribution_window_days: z.number().int().nonnegative(),
  attribution_caliber: z.number().int(), gift_flag: filterValue, order_status_category: filterValue,
  sort: text,
  page: pageNumber, page_size: pageSize, total_rows: z.number().int().nonnegative().nullable(), has_next: z.boolean().nullable(),
  status: z.enum(['results', 'empty']),
};
export function jztReportOutput(dimension: PerformanceDimension) {
  const fields = dimensionFields[dimension] ?? defaultReportFields;
  const storeReport = dimension === 'store';
  const metricsSchema = z.strictObject(Object.fromEntries(Object.keys(fields.metrics).map(key => [key, decimal])));
  return {
    ...reportScopeOutput, filters: storeReport
      ? z.strictObject({ ...Object.fromEntries(filterKeys.map(key => [key, filterValue.optional()])), storeIds: storeIdsSchema })
      : z.partialRecord(z.enum(reportFilterKeys(dimension)), filterValue),
    totals: storeReport ? z.null() : metricsSchema.nullable(),
    keyword_smart_total: storeReport ? z.null() : metricsSchema.nullable(),
    rows: z.array(z.strictObject({
      ...Object.fromEntries(Object.keys(fields.rows).map(key => [key, text])),
      ...(storeReport ? { store_id: z.string().regex(storeIdPattern) } : {}),
      metrics: metricsSchema, delivery_metrics: storeReport ? z.null() : z.partialRecord(z.enum(deliveryTypes), metricsSchema).nullable(),
    })),
  };
}
export const jztKuaicheOrdersOutput = {
  ...reportScopeOutput, filters: z.partialRecord(z.enum(orderFilterKeys), filterValue),
  totals: z.strictObject({ sku_amount: decimal, sku_quantity: decimal }).nullable(),
  rows: z.array(z.strictObject({ order_id: orderIdentifier, ordered_sku_id: orderIdentifier,
    ...Object.fromEntries(Object.keys(orderTextFields).map(key => [key, text])),
    sku_amount: decimal, sku_quantity: decimal, coupon_amount: decimal })),
};

type ReadOptions = { page?: number; page_size?: number };
type Dict = Record<string, unknown>;
type Clean = (value: string) => string;
const record = (entry: unknown): entry is Dict => entry !== null && typeof entry === 'object' && !Array.isArray(entry);

async function requestReport(page: PageProbe, account: string, dimension: JztReportDimension, options: ReadOptions) {
  const route = jztReportRoutes[dimension];
  const target = jztApiOrigin + route.api;
  const performanceFields = dimension === 'orderEffect' ? null : dimensionFields[dimension] ?? defaultReportFields;
  await assertJztRequestPin(page, target);
  const reply = await evaluateJztRead(page, String.raw`(async () => {
    const dimension = ${JSON.stringify(dimension)};
    const tabKey = ${JSON.stringify('tab' in route ? route.tab : dimension)};
    const legacyOnly = ${'legacyOnly' in route};
    const orderReport = dimension === 'orderEffect';
    const storeReport = dimension === 'store';
    const storeIdPattern = ${storeIdPattern};
    const scene = ${JSON.stringify('effect' in route ? 'effectReport' : 'accountReport')};
    const account = ${JSON.stringify(account)};
    const target = ${JSON.stringify(target)};
    const options = ${JSON.stringify(options)};
    const filterKeys = ${JSON.stringify(reportFilterKeys(dimension))};
    const deliveryTypes = ${JSON.stringify(deliveryTypes)};
    const reportPath = ${JSON.stringify(route.path)};
    const needsVerification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
    const verification = { state: 'verification', verification: true };
    ${jztDirectBrowserRequest}
    const supported = () => location.origin === ${JSON.stringify(jztOrigin)} && ${jztReportPagePath}.test(location.pathname) &&
      location.hash.split('?')[0] === '#' + reportPath && !new URLSearchParams(location.hash.split('?')[1]).has('trafficSource') &&
      !new URLSearchParams(location.search).has('trafficSource') && !window.TrafficSourceHandler?.IS_AKSO &&
      !(legacyOnly && window.__FE_REPORT_VUE3_ENABLED__ === true);
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    const safeKey = key => /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) &&
      !/(?:token|cookie|session|password|csrf|authorization|credential|secret)|^(?:uuid|user-mup|user-mnp)$/i.test(key);
    const safeValue = (value, depth = 0) => value == null || typeof value === 'boolean' ||
      (typeof value === 'string' && value.length <= 2000) || Number.isSafeInteger(value) || (depth < 3 &&
      (Array.isArray(value) ? value.length <= 1000 && value.every(item => safeValue(item, depth + 1)) :
        record(value) && Object.keys(value).length <= 80 && Object.entries(value).every(([key, item]) => safeKey(key) && safeValue(item, depth + 1))));
    const scalar = value => typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value) || value == null;
    const exposed = value => scalar(value) || (Array.isArray(value) && value.length <= 1000 && value.every(scalar));
    const idValue = value => typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : null;
    const dateText = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    function accountSelection(table, pins) {
      const panel = table.$refs?.filterAdvRef;
      if (panel?.isNewPageMode === false) return pins.length === 0;
      if (panel?.isNewPageMode !== true) return false;
      const pickers = panel.$children?.filter(vm => typeof vm.loadPinData === 'function' && typeof vm.onPinChange === 'function');
      if (pickers?.length !== 1 || !record(pickers[0].pinDatas)) return false;
      const inputs = pickers[0].$children?.filter(vm => vm.pinDatas === pickers[0].pinDatas && typeof vm.pu?.decodedIds === 'function');
      if (inputs?.length !== 1) return false;
      const input = inputs[0];
      if (!Array.isArray(input.compValue) || !Array.isArray(input.options) || (!pins.length && !(input.updateFlag > 0))) return false;
      const decoded = input.pu.decodedIds(input.compValue, input.options);
      return Array.isArray(decoded) && JSON.stringify(decoded.map(idValue)) === JSON.stringify(pins.map(idValue));
    }
    function selection() {
      if (!supported()) return { state: 'unsupported' };
      const store = window.Store;
      if (store?.state?.user?.pin !== account) return { state: store?.state?.user?.pin ? 'mismatch' : 'unverified' };
      const common = store.state.common;
      if (common?.forbidState === true) return { state: 'denied' };
      if (common?.localPro !== 'jzt' || common.contentType === 'content') return { state: 'unsupported' };
      const areas = document.querySelectorAll('.report-list-area');
      if (areas.length !== 1) return { state: 'failure' };
      const area = areas[0];
      const root = area.__vue__?.$root;
      if (!root || root.$store !== store || root.$route?.path !== reportPath) return { state: 'failure' };
      const pending = [root];
      const candidates = [];
      const seen = new Set();
      while (pending.length && seen.size < 2000) {
        const vm = pending.pop();
        if (seen.has(vm)) continue;
        seen.add(vm);
        if (vm.currentTabInfo?.key === tabKey && vm.useScene === scene && vm.businessType === 2 &&
            typeof vm.searchData === 'function' && record(vm.curParams) && record(vm.pageInfo) && vm.$el?.nodeType === 1 && area.contains(vm.$el)) {
          candidates.push(vm);
        }
        if (Array.isArray(vm.$children)) pending.push(...vm.$children);
      }
      if (pending.length || candidates.length !== 1) return { state: 'failure' };
      const table = candidates[0];
      if (table.getLocalPro?.() !== 'jzt' || typeof table.localStore !== 'function' ||
          table.localKey !== 'global-filter-params-' + tabKey + 'Grid-pin-' + table.pin || table.pin !== account) return { state: 'failure' };
      const columns = Array.isArray(table.reportColumnsWithSort) ? table.reportColumnsWithSort.map(column => column?.key) : [];
      if (!Array.isArray(table.reportColumnsWithSort) || (orderReport ? columns.length !== 0 : !columns.length) ||
          columns.length > 300 || columns.some(key => typeof key !== 'string' || !safeKey(key))) return { state: 'failure' };
      const orderColumns = orderReport && Array.isArray(table.fixColumns) ? table.fixColumns.map(column => column?.key) : [];
      if (orderReport && (!orderColumns.includes('orderId') || !orderColumns.includes('skuId') ||
          orderColumns.length > 100 || orderColumns.some(key => typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)))) {
        return { state: 'failure' };
      }
      if (typeof table.curObys !== 'string' || (table.curObys && !/^[a-zA-Z][a-zA-Z0-9_]{0,63}\|(?:asc|desc)$/.test(table.curObys))) return { state: 'failure' };
      const orderKey = table.curObys.split('|')[0];
      const body = { ...table.curParams, ...table.reqParams, columns, obys: columns.includes(orderKey) || orderKey === 'date' ? table.curObys : '',
        page: options.page ?? table.pageInfo.page, pageSize: options.page_size ?? table.pageInfo.pageSize, needGdEffectOrder: false };
      if (dimension === 'unit' || dimension === 'creative') body.deliveryType = 0;
      const cached = table.localStore(table.localKey);
      if (cached?.filters) {
        if (!Array.isArray(cached.filters)) return { state: 'failure' };
        body.filters = Array.isArray(body.filters) ? [...new Set([...body.filters, ...cached.filters])] : cached.filters;
      }
      if (Array.isArray(body.filters)) {
        if (!body.filters.every(value => typeof value === 'string')) return { state: 'failure' };
        body.filters = body.filters.filter(value => {
          const parts = value.split('|').filter(Boolean);
          return !(value.includes('|') && parts.length === 2 && ['lt', 'gt', 'eq'].includes(parts[1]));
        });
      }
      const pins = common.selectedPinIds;
      if (!Array.isArray(pins) || pins.length > 200 || pins.some(id => !/^[1-9]\d{0,29}$/.test(idValue(id) ?? '')) ||
          new Set(pins.map(idValue)).size !== pins.length) return { state: 'invalid' };
      if (!accountSelection(table, pins)) return { state: 'failure' };
      if (legacyOnly) {
        const selected = JSON.stringify(pins.map(idValue));
        const matches = ids => Array.isArray(ids) && JSON.stringify(ids.map(idValue)) === selected;
        const namespacedPins = store.getters?.['common/selectedPinIds'];
        const requestPins = store.getters?.selectedPinIds;
        if ((namespacedPins != null && !matches(namespacedPins)) ||
            (requestPins != null && (!Array.isArray(requestPins) || (requestPins.length && !matches(requestPins))))) return { state: 'failure' };
      }
      if (Object.hasOwn(body, 'pinIds') && (!Array.isArray(body.pinIds) ||
          JSON.stringify(body.pinIds.map(idValue)) !== JSON.stringify(pins.map(idValue)))) return { state: 'invalid' };
      if (pins.length) body.pinIds = pins;
      if (!dateText(body.startDay) || !dateText(body.endDay) || body.startDay > body.endDay ||
          !Number.isSafeInteger(body.clickOrOrderDay) || body.clickOrOrderDay < 0 || !Number.isSafeInteger(body.clickOrOrderCaliber) ||
          !['string','object','number'].includes(typeof body.giftFlag) || !['string','object','number'].includes(typeof body.orderStatusCategory) ||
          !exposed(body.giftFlag) || !exposed(body.orderStatusCategory) || (body.isDaily != null && typeof body.isDaily !== 'boolean') ||
          !Number.isSafeInteger(body.page) || body.page < 1 || body.page > 1000000 || !Number.isSafeInteger(body.pageSize) || body.pageSize < 1 || body.pageSize > 100 ||
          (Object.hasOwn(body, 'businessType') && body.businessType !== 2) ||
          (orderReport && (!scalar(body.orderType) || body.orderType == null || !Array.isArray(body.orderStatuses) || !exposed(body.orderStatuses))) ||
          (dimension === 'product_targeting' && body.matchingType !== '' && (!Number.isSafeInteger(body.matchingType) || body.matchingType < 1)) ||
          (dimension === 'traffic_package' && body.packageIds !== '' && (!Array.isArray(body.packageIds) ||
            body.packageIds.some(id => !/^[1-9]\d{0,29}$/.test(idValue(id) ?? '')))) ||
          (storeReport && (!Array.isArray(body.storeIds) || body.storeIds.length > 1 ||
            body.storeIds.some(id => typeof id !== 'string' || !storeIdPattern.test(id)))) ||
          Object.keys(body).some(key => /^(?:pin|accountId|userId|loginPin|masterPin|agencyPin|agencyId|venderId|shopPin)$/i.test(key)) ||
          !safeValue(body)) return { state: 'invalid' };
      const raw = JSON.stringify(body);
      if (!raw || raw.length > 64000) return { state: 'invalid' };
      return { state: 'ready', raw, columns, orderColumns, renderLines: table.renderLines === true, scope: { start_date: body.startDay, end_date: body.endDay, is_daily: body.isDaily === true,
        selected_account_user_ids: pins.map(idValue), attribution_window_days: body.clickOrOrderDay, attribution_caliber: body.clickOrOrderCaliber,
        gift_flag: body.giftFlag, order_status_category: body.orderStatusCategory, page: body.page, page_size: body.pageSize, sort: body.obys || null,
        filters: Object.fromEntries(filterKeys.filter(key => Object.hasOwn(body, key) && exposed(body[key])).map(key => [key, body[key]])) } };
    }
    try {
      if (!supported()) return { state: 'unsupported' };
      if (needsVerification()) return verification;
      if (typeof window.$apiHost !== 'string' || new URL(window.$apiHost, location.origin).href !== ${JSON.stringify(jztApiOrigin + '/')}) {
        return { state: 'failure' };
      }
      const nav = window.JztNavCommon?.commonParam;
      const site = String(nav?.siteId || '0');
      const language = nav?.language || 'zh_CN';
      if (!nav || site !== '0' || !/^zh[-_]CN$/.test(language)) return { state: 'unsupported' };
      const before = selection();
      if (before.state !== 'ready') return { state: before.state };
      const headers = { 'Content-Type': 'application/json;charset=utf-8', 'X-Requested-With': 'XMLHttpRequest', siteId: site, language };
      const response = await fetchJztRead(target, before.raw, headers, AbortSignal.timeout(9500), needsVerification);
      if (response.state !== 'reply') return response;
      const oversized = response.text.length > ${MAX_BOUNDED_RESULT_CHARS};
      const metricKeys = ${JSON.stringify(performanceFields ? Object.values(performanceFields.metrics) : [])}.filter(key => before.columns.includes(key));
      const orderFieldColumns = ${JSON.stringify(orderFieldColumns)};
      const orderKeys = ${JSON.stringify(['orderId', 'skuId', ...Object.values(orderTextFields), ...Object.values(orderNumbers)])};
      const rowKeys = orderReport ? orderKeys.filter(key => before.orderColumns.includes(orderFieldColumns[key] ?? key))
        : ${JSON.stringify(performanceFields ? Object.values(performanceFields.rows) : [])};
      const totalKeys = orderReport ? ${JSON.stringify(Object.values(orderTotals))} : metricKeys;
      const exact = new Set([...metricKeys, ...rowKeys, ...totalKeys, 'items', 'page', 'itemsPerPage']);
      let packet;
      try {
        packet = JSON.parse(response.text, oversized ? undefined : (key, value, context) => {
          if (typeof value !== 'number' || !exact.has(key)) return value;
          if (typeof context?.source !== 'string') throw new TypeError('Number source unavailable');
          return context.source;
        });
      } catch { return { state: 'failure', status: response.status }; }
      if (hasVerificationPayload(packet)) return verification;
      if (oversized || response.status !== 200) return { state: 'failure', status: response.status };
      const envelope = { state: 'reply', status: response.status, code: packet?.code, subCode: packet?.subCode,
        hasSubCode: Object.hasOwn(packet ?? {}, 'subCode'), loginExpired: packet?.error === 'NotLogin' };
      if (!['1', 1].includes(packet?.code) || (envelope.hasSubCode && !['1', 1].includes(packet?.subCode))) return envelope;
      if (packet?.data && !packet.data.success && packet.data.message) return { ...envelope, businessFailure: true };
      const after = selection();
      if (after.state === 'denied' || after.state === 'mismatch') return { state: after.state };
      if (after.state !== 'ready' || after.raw !== before.raw || after.renderLines !== before.renderLines ||
          JSON.stringify(after.orderColumns) !== JSON.stringify(before.orderColumns)) return { state: 'changed' };
      const payload = packet?.data;
      if (!record(payload) || !Array.isArray(payload.datas) || payload.datas.length > before.scope.page_size || !payload.datas.every(record)) return { state: 'failure' };
      if (storeReport) {
        const filter = before.scope.filters.storeIds[0];
        if (payload.datas.some(row => typeof row.storeId !== 'string' || !storeIdPattern.test(row.storeId) ||
            (filter !== undefined && filter !== row.storeId))) return { state: 'failure' };
      }
      const project = (row, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(row, key))
        .map(key => [key, typeof row[key] === 'string' && row[key].length <= 1000 ? row[key] : null]));
      const projectRow = row => {
        if (orderReport) return project(row, rowKeys);
        const entries = before.renderLines && (Array.isArray(row.deliveryTypes) || record(row.deliveryTypes)) ? row.deliveryTypes : null;
        const breakdown = entries ? Object.fromEntries(deliveryTypes.flatMap((key, index) =>
          record(entries[index]) ? [[key, project(entries[index], metricKeys)]] : [])) : null;
        const values = entries ? breakdown.total ?? {} : project(row, metricKeys);
        return { ...project(row, rowKeys), ...values, breakdown };
      };
      const ext = !storeReport && record(payload.ext) ? payload.ext : null;
      return { ...envelope, scope: before.scope, rows: payload.datas.map(projectRow),
        totals: ext ? project(!orderReport && record(ext.total) ? ext.total : ext, totalKeys) : null,
        smartTotal: dimension === 'keyword' && record(ext?.smartTotal) ? project(ext.smartTotal, metricKeys) : null,
        paginator: record(payload.paginator) ? project(payload.paginator, ['items', 'page', 'itemsPerPage']) : null };
    } catch { return needsVerification() ? verification : { state: 'failure' }; }
  })()`, MAX_BOUNDED_RESULT_CHARS);
  await assertJztRequestPin(page, target);
  if (!record(reply)) throw new CdpPageError('PAGE_READ_FAILED');
  if (reply.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (reply.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (reply.state === 'unverified') throw new CdpPageError('AUTH_UNVERIFIED');
  if (reply.state === 'mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  if (reply.state === 'changed') throw new CdpPageError('PAGE_CHANGED');
  if (reply.state === 'invalid') throw new CdpPageError('REPORT_FILTER_INVALID');
  const codes = [String(reply.code), String(reply.subCode)];
  if (reply.status === 401 || reply.loginExpired === true || codes.includes('-100')) throw new CdpPageError('AUTH_EXPIRED');
  if (reply.state === 'denied' || reply.status === 403 || codes.some(code => ['-200', '-204', '-300'].includes(code))) throw new CdpPageError('PERMISSION_DENIED');
  if (codes.includes('1012')) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (reply.state !== 'reply' || reply.status !== 200 || codes[0] !== '1' || (reply.hasSubCode && codes[1] !== '1') || reply.businessFailure === true ||
      !record(reply.scope) || !Array.isArray(reply.rows) || !reply.rows.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
  return { scope: reply.scope, rows: reply.rows, totals: reply.totals, smartTotal: reply.smartTotal, paginator: reply.paginator };
}

function metrics(source: Dict, fields: FieldMap, clean: Clean) {
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, jztExactAmount(source[field], clean)]));
}

function metricValues(source: unknown, fields: FieldMap, clean: Clean) {
  if (!record(source)) return null;
  const values = metrics(source, fields, clean);
  return Object.values(values).some(value => value !== null) ? values : null;
}

function normalizeScope(scope: Dict, paginator: unknown, rowCount: number, clean: Clean) {
  const size = pageSize.safeParse(scope.page_size);
  const number = pageNumber.safeParse(scope.page);
  const start = date.safeParse(scope.start_date);
  const end = date.safeParse(scope.end_date);
  const ids = z.array(userId).safeParse(scope.selected_account_user_ids);
  if (!size.success || !number.success || !start.success || !end.success || !ids.success || ids.data.some(id => clean(id) !== id)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const pageInfo = record(paginator) ? paginator : {};
  const reportPage = jztReportCount(pageInfo.page);
  const reportSize = jztReportCount(pageInfo.itemsPerPage);
  const total_rows = jztReportCount(pageInfo.items);
  if ((reportPage !== null && reportPage !== number.data) || (reportSize !== null && reportSize !== size.data)) throw new CdpPageError('PAGE_CHANGED');
  if (total_rows !== null && rowCount > Math.max(0, total_rows - (number.data - 1) * size.data)) throw new CdpPageError('PAGE_READ_FAILED');
  const entries = record(scope.filters) ? Object.entries(scope.filters) : [];
  const filters = Object.fromEntries(entries.filter(([key]) => !isReportCredentialField(key)).map(([key, value]) => [key, jztReportFilterValue(value, clean)]));
  return {
    product_line: 'kuaiche', start_date: start.data, end_date: end.data, timezone: 'Asia/Shanghai', currency: 'CNY',
    is_daily: scope.is_daily, selected_account_user_ids: ids.data,
    attribution_window_days: scope.attribution_window_days, attribution_caliber: scope.attribution_caliber,
    gift_flag: jztReportFilterValue(scope.gift_flag, clean), order_status_category: jztReportFilterValue(scope.order_status_category, clean),
    filters, sort: jztReportText(scope.sort, clean), page: number.data, page_size: size.data, total_rows,
    has_next: total_rows === null ? null : number.data * size.data < total_rows, status: rowCount ? 'results' : 'empty',
  };
}

export async function readJztReport(page: PageProbe, identity: PageIdentity, dimension: PerformanceDimension, options: ReadOptions, clean: Clean) {
  const { scope, rows, totals, smartTotal, paginator } = await requestReport(page, identity.accountId, dimension, options);
  const fields = dimensionFields[dimension] ?? defaultReportFields;
  const normalizedScope = normalizeScope(scope, paginator, rows.length, clean);
  if (dimension === 'store' && !storeIdsSchema.safeParse(normalizedScope.filters.storeIds).success) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return {
    ...normalizedScope,
    totals: metricValues(totals, fields.metrics, clean), keyword_smart_total: metricValues(smartTotal, fields.metrics, clean),
    rows: rows.map(row => {
      const breakdown = dimension !== 'store' && record(row.breakdown) ? row.breakdown : null;
      const delivery_metrics = breakdown ? Object.fromEntries(deliveryTypes.flatMap(key => {
        const values = metricValues(breakdown[key], fields.metrics, clean);
        return values ? [[key, values]] : [];
      })) : null;
      const dimensions = Object.fromEntries(Object.entries(fields.rows).map(([key, field]) => [key, jztReportText(row[field], clean)]));
      if (dimension === 'store' && !dimensions.store_id) throw new CdpPageError('PAGE_READ_FAILED');
      return { ...dimensions, metrics: metrics(row, fields.metrics, clean), delivery_metrics };
    }),
  };
}

export async function listJztKuaicheOrders(page: PageProbe, identity: PageIdentity, options: ReadOptions, clean: Clean) {
  const { scope, rows, totals, paginator } = await requestReport(page, identity.accountId, 'orderEffect', options);
  const amount = (entry: unknown) => jztExactAmount(entry, clean);
  const id = (entry: unknown) => {
    const parsed = orderIdentifier.safeParse(jztReportText(entry, clean));
    if (!parsed.success) throw new CdpPageError('PAGE_READ_FAILED');
    return parsed.data;
  };
  const asTime = (entry: unknown) => jztReportText(entry, clean)
    ?.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3 $4:$5:$6') ?? null;
  const totalsValues = record(totals) ? { sku_amount: amount(totals.skuMoney), sku_quantity: amount(totals.skuNum) } : null;
  return {
    ...normalizeScope(scope, paginator, rows.length, clean),
    totals: totalsValues?.sku_amount != null || totalsValues?.sku_quantity != null ? totalsValues : null,
    rows: rows.map(row => ({
      ...Object.fromEntries(Object.entries(orderTextFields).map(([key, field]) => [key, jztReportText(row[field], clean)])),
      order_id: id(row.orderId), ordered_sku_id: id(row.skuId),
      click_time: asTime(row.cookieTime), order_time: asTime(row.orderTime),
      sku_amount: amount(row.skuMoney), sku_quantity: amount(row.skuNum), coupon_amount: amount(row.couponSkuMoney),
    })),
  };
}

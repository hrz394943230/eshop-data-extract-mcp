import { z } from 'zod';
import { evaluateJztRead, jztApiOrigin, jztBrowserHasVerificationPayload, jztDirectBrowserRequest, jztOrigin } from './jd-jzt-report-page.js';
import { jztOffsiteBrowserRequest, jztOffsitePage, jztOffsitePaths, type JztOffsiteView } from './jd-jzt-offsite-page.js';
import { assertJztRequestPin, jztExactAmount, jztReportCount, jztReportFilterValue, jztReportText, jztSpendAmountPattern } from './jd-jzt.js';
import { jztReportInputs } from './jd-jzt-report.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageIdentity, type PageProbe } from './page-session.js';

const dimensions = { 10: 'account', 11: 'campaign', 12: 'unit', 13: 'creative', 14: 'material', 15: 'sku', 18: 'component' } as const;
const filterKeys = ['mediaTypes', 'mediaType', 'jdMediaUserIds', 'jdMediaUserId', 'campaignIds', 'groupIds', 'adIds',
  'jdMids', 'materialElementTypes', 'deliveryTargets', 'billingTypes', 'campaignBiddingControlTypes', 'campaignTypes',
  'isNewTencent', 'componentIds', 'componentTypes', 'componentSubTypes', 'scenarioType', 'isDerivedVideo', 'skuId', 'skuIds',
  'orderId', 'orderIds', 'orderType', 'paymentType', 'orderStatus', 'preSaleFlag', 'presaleFlag', 'orderSource', 'deliveryVersion',
  'filters', 'pinIds', 'pins'] as const;
const dimensionsFields = ['date', 'pin', 'accountId', 'accountName', 'jdMediaUserId', 'jdMediaUserName', 'mediaType', 'mediaTypeName',
  'campaignId', 'campaignName', 'groupId', 'groupName', 'adGroupId', 'adGroupName', 'adId', 'adName', 'adCustomTitle', 'jdMid', 'jdMName',
  'landingPageUrl', 'materialElementImgURL', 'materialElementVideoURL', 'materialElementVideoCoverURL',
  'materialElementType', 'materialElementShape', 'materialElementEvalResult', 'materialShape', 'displayScope', 'putSpecName',
  'deliveryTarget', 'billingType', 'groupBiddingTarget', 'groupUniformSpeed', 'campaignBiddingControlType',
  'campaignPromotedTargetType', 'promotedObjectType', 'scenarioType', 'isNewCustomerCampaign', 'componentId',
  'componentName', 'componentType', 'componentSubType', 'componentSubTypeName', 'mediaMid', 'isDerivedVideo',
  'noPurchasePeriod', 'newCustomerScope', 'skuId', 'skuName', 'siteName', 'materialSpecName', 'goodsHouseName',
  'skuCName1', 'skuCName2', 'skuCName3'] as const;
const orderTextFields = {
  order_id: 'orderId', ordered_sku_id: 'skuId', click_time: 'clickDate', order_time: 'orderDate',
  media_type: 'mediaType', media_name: 'mediaTypeName', media_account_id: 'jdMediaUserId', media_account_name: 'jdMediaUserName',
  campaign_id: 'campaignId', campaign_name: 'campaignName', unit_id: 'groupId', unit_name: 'groupName',
  creative_id: 'adId', creative_name: 'adName', brand_id: 'brandId', brand_name: 'brandName',
  province: 'province', city: 'city', report_date: 'date', derived_video_code: 'isDerivedVideo',
  category: 'brandCategoryName', first_department_id: 'firstDeptId', first_department_name: 'firstDeptName',
  second_department_id: 'secondDeptId', second_department_name: 'secondDeptName',
  third_department_id: 'thirdDeptId', third_department_name: 'thirdDeptName',
  order_type: 'orderType', payment_type: 'paymentType', order_status: 'orderStatus',
  presale_flag: 'presaleFlag', order_source: 'orderSource', single_sku_order_flag: 'singleSkuOrderFlag', coupon_flag: 'couponFlag',
} as const;
const orderAmountFields = { sku_amount: 'skuGmv', sku_quantity: 'skuNum', coupon_amount: 'couponOrderSum' } as const;
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const amount = z.string().regex(jztSpendAmountPattern).nullable();
const text = z.string().nullable();
const count = z.number().int().nonnegative();
const mediaID = z.string().regex(/^(?:[1-9]\d{0,29}|zt(?:Tx|Jd|Bd|Ks|Tt)MediaUserId)$/);
const digitID = z.string().regex(/^\d{1,40}$/);
const filterScalar = z.union([z.string(), z.boolean(), z.null()]);
const filterValue = z.union([filterScalar, z.array(filterScalar)]);
const keyPattern = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const metrics = z.record(z.string().regex(keyPattern), amount);
const pagination = {
  page: z.number().int().positive(), page_size: z.number().int().positive().nullable(),
  total_rows: count.nullable(), has_next: z.boolean().nullable(), status: z.enum(['results', 'empty']),
};
export const offsiteReportScope = {
  product_line: z.literal('offsite_ads'), media_account_id: mediaID.nullable(), account_mode: z.number().int(),
  delivery_system: z.enum(['0', '12']), start_date: date, end_date: date, granularity: z.literal([0, 1, 3, 4]).nullable(),
  timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  selected_account_user_ids: z.array(z.string().regex(/^[1-9]\d{0,29}$/)),
  attribution_window_days: count.nullable(), attribution_date_code: count.nullable(),
  gift_flag: filterValue, order_status_category: filterValue, filters: z.partialRecord(z.enum(filterKeys), filterValue),
  sort: text, ...pagination,
};
const componentPreview = z.strictObject({ text, image_url: z.url().nullable() });
const componentContent = z.strictObject({
  elements: z.array(z.strictObject({ type_code: text, subtype_code: text, text, image_url: z.url().nullable(), video_url: z.url().nullable() })).max(30),
  elements_truncated: z.boolean(), brand_preview: componentPreview.nullable(),
});
const performanceRows = z.array(z.strictObject({ dimensions: z.partialRecord(z.enum(dimensionsFields), text), metrics,
  component_content: componentContent.nullable().optional() }));
export const offsitePerformanceOutput = {
  dimension: z.enum(Object.values(dimensions)), metric_columns: z.array(z.string().regex(keyPattern)),
  dimension_columns: z.array(z.string().regex(keyPattern)), totals: metrics.nullable(), rows: performanceRows,
  comparison: z.strictObject({ start_date: date, end_date: date, totals: metrics.nullable(), rows: performanceRows }).nullable(),
};
const orderRows = z.array(z.strictObject({
  ...Object.fromEntries(Object.keys(orderTextFields).map(key => [key, text])),
  ...Object.fromEntries(Object.keys(orderAmountFields).map(key => [key, amount])),
  order_id: digitID, landing_page_url: z.url().nullable(),
}));
export const offsiteOrderOutput = {
  attribution_model: z.enum(['advertising', 'media', 'channel', 'channel_department']),
  filter_version: z.enum(['current', 'legacy']), legacy_date_filters: z.strictObject({
    click_start_date: date, click_end_date: date, order_start_date: date, order_end_date: date,
  }).nullable(), rows: orderRows,
  comparison: z.strictObject({ start_date: date, end_date: date, rows: orderRows }).nullable(),
};

type Options = { page?: number; page_size?: number };
type Clean = (value: string) => string;
type Value = Record<string, unknown>;
const record = (value: unknown): value is Value => value !== null && typeof value === 'object' && !Array.isArray(value);
const orderFields = [...Object.values(orderTextFields), ...Object.values(orderAmountFields), 'landingPageUrl', 'LandingPageUrl'];
const outputFilterKeys = filterKeys.filter(key => key !== 'pins' && key !== 'pinIds');

async function report(page: PageProbe, identity: PageIdentity, view: JztOffsiteView, options: Options) {
  const href = await page.evaluate('location.href');
  const route = typeof href === 'string' && jztOffsitePage(new URL(href));
  if (!route || route.view !== view) throw new CdpPageError('PAGE_UNSUPPORTED');
  // Account and product reports have separate path-scoped credentials.
  const paths = jztOffsitePaths;
  const pathFor = async (path: string) => assertJztRequestPin(page, jztApiOrigin + path);
  const input = {
    route, href, view, options, identity, dimensions, filterKeys, paths, dimensionsFields, orderFields, maxChars: MAX_BOUNDED_RESULT_CHARS,
  };
  const selection = String.raw`
    const input = ${JSON.stringify(input)};
    const { route, href, view, options, identity, dimensions, filterKeys, paths, dimensionsFields, orderFields, maxChars } = input;
    const needsVerification = () => ${browserHasVerificationNotice};
    const verification = { state: 'verification', verification: true };
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    const scalar = value => value == null || typeof value === 'boolean' || Number.isSafeInteger(value) ||
      (typeof value === 'string' && value.length <= 4000);
    const safeValue = value => scalar(value) || (Array.isArray(value) && value.length <= 1000 && value.every(scalar));
    const safeKey = key => typeof key === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) &&
      !/(?:token|cookie|session|password|csrf|authorization|credential|secret)/i.test(key);
    const ids = value => Array.isArray(value) && value.every(id => typeof id === 'string' || Number.isSafeInteger(id))
      ? value.map(String) : null;
    const isoDate = value => {
      if (typeof value !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
      const stamp = Date.parse(value + 'T00:00:00Z');
      return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(value + 'T');
    };
    const validPage = value => Number.isInteger(value) && value >= 1 && value <= 1_000_000;
    const validSize = value => Number.isInteger(value) && value >= 1 && value <= 100;
    function accountSelection(params, picker, root) {
      const pins = ids(params.pins ?? []);
      const pinIds = ids(params.pinIds ?? []);
      if (!pins || !pinIds || pins.length !== pinIds.length || pinIds.some(id => !/^[1-9]\d{0,29}$/.test(id))) return null;
      if (picker?.showPin !== true) return pinIds.length ? null : [];
      if (picker.$root !== root || !Array.isArray(params.pins) || !Array.isArray(params.pinIds)) return null;
      const selectedPins = ids([...(picker.userPins ?? []), ...(picker.authPins ?? [])]);
      const selectedIds = ids([...(picker.userPinIds ?? []), ...(picker.authPinIds ?? [])]);
      const options = [...(picker.userPinList ?? []), ...(picker.authPinList ?? [])];
      if (JSON.stringify(pins) !== JSON.stringify(selectedPins) || JSON.stringify(pinIds) !== JSON.stringify(selectedIds) ||
          pinIds.some((id, index) => !options.some(option => option?.label === pins[index] && ids([option.value])?.[0] === id))) return null;
      return pinIds;
    }
    function select() {
      if (location.href !== href || location.origin !== ${JSON.stringify(jztOrigin)}) return { state: 'changed' };
      const root = document.getElementById('app')?.__vue__?.$root;
      const state = root?.$store?.state;
      if (!state?.pin || state.loginInfos?.pin !== state.pin) return { state: 'unverified' };
      const master = state.userCardInfos?.originMasterPin;
      if (state.pin !== identity.accountId || (master && master !== identity.masterAccountId)) return { state: 'mismatch' };
      const activeRoute = root.$route;
      if (activeRoute?.name !== view || activeRoute.path !== route.hash.slice(1) ||
          (activeRoute.params?.jdMediaUserId || '') !== route.mediaId ||
          (activeRoute.params?.deliverySystemType || '12') !== route.system) return { state: 'unsupported' };
      const wrappers = [...document.querySelectorAll('.jyt-overview')].map(el => el.__vue__)
        .filter(vm => vm?.$root === root && vm.$el?.nodeType === 1 && vm.$el.getClientRects().length > 0);
      if (wrappers.length !== 1) return { state: 'failure' };
      const wrapper = wrappers[0];
      if (wrapper.activedItem !== 'zwgg') return { state: 'unsupported' };
      if (wrapper.initOver !== true) return { state: 'failure' };
      const tables = wrapper.$children?.filter(vm => vm.$parent === wrapper && vm.$root === root &&
        typeof vm.queryData === 'function' && vm.$el?.nodeType === 1 && wrapper.$el.contains(vm.$el) &&
        (view === 'account' ? typeof vm.getDimsNew === 'function' : typeof vm.onConvertCaliberChange === 'function'));
      if (tables?.length !== 1) return { state: 'failure' };
      const vm = tables[0];
      if (vm.pin !== identity.accountId) return { state: 'mismatch' };
      if (!route.mediaId && (vm.accountMode !== -1 || vm.isMainAccount !== true)) return { state: 'mismatch' };
      if (route.mediaId && (vm.isMainAccount !== false || vm.jdMediaUserId !== route.mediaId ||
          (route.aggregateMode !== null ? vm.accountMode !== route.aggregateMode :
            vm.isAccountInfoFetched !== true || ids([state.mediaAccount?.jdMediaUserId])?.[0] !== route.mediaId ||
            ![1, 2, 11].includes(vm.accountMode)))) {
        return { state: 'mismatch' };
      }
      const version = view === 'effect' && [1, 2, '1', '2'].includes(vm.version) ? Number(vm.version) : null;
      if (view === 'effect' && (!version || ![version, String(version)].includes(wrapper.version) || vm.initOver !== true)) {
        return { state: 'failure' };
      }
      const params = version === 2 ? vm.oldParams : vm.params;
      if (!record(params) || filterKeys.some(key => !safeValue(params[key]))) return { state: 'invalid' };
      const selectedIds = accountSelection(params, vm.$refs?.aofRef, root);
      if (!selectedIds) return { state: 'invalid' };
      const mediaIds = ids(params.jdMediaUserIds ?? []);
      if (!mediaIds || (route.mediaId && mediaIds.some(id => id !== (route.aggregateMode === null ? route.mediaId : '0')))) {
        return { state: 'invalid' };
      }
      const body = { ...Object.fromEntries(filterKeys.filter(key => Object.hasOwn(params, key)).map(key => [key, params[key]])),
        reportName: '', accountMode: vm.accountMode, granularity: params.granularity, startDay: params.startDay, endDay: params.endDay,
        clickOrOrderDay: params.clickOrOrderDay, clickOrOrderCaliber: params.clickOrOrderCaliber,
        giftFlag: params.giftFlag, orderStatusCategory: params.orderStatusCategory, obys: params.obys };
      let columns = [];
      let dims = [];
      let attributionModel = null;
      let legacyDates = null;
      let path = paths.report;
      let fixedPage = false;
      let fixedSize = false;
      if (view === 'account') {
        const dimension = vm.dimension;
        const time = vm.granularityInfo;
        if (!Object.hasOwn(dimensions, dimension) || !vm.getDataReportDimensionList?.some(item => item.name === dimension) ||
            !record(time) || ![1, 3, 4].includes(time.compareType) || !['chart', 'table'].includes(vm.mode) ||
            !Array.isArray(vm.currentSelectDataTargetColumns)) return { state: 'failure' };
        body.dimension = dimension;
        if (dimension !== 14) {
          const hourly = time.compareType === 4;
          body.granularity = time.compareType;
          body.startDay = hourly ? time.date : time.beginDate;
          body.endDay = hourly ? time.date : time.endDate;
          body.startDay2 = hourly ? time.date1 : time.beginDate1;
          body.endDay2 = hourly ? time.date1 : time.endDate1;
        }
        if (!body.startDay2) {
          delete body.startDay2;
          delete body.endDay2;
        }
        columns = vm.currentSelectDataTargetColumns.map(column => column?.key);
        if (!columns.length || columns.length > 160 || !columns.every(safeKey)) return { state: 'failure' };
        if (dimension === 15) {
          path = paths.sku;
          dims = vm.ACCOUNTSKUCOLOMN;
        } else {
          dims = vm.getDimsNew();
          body.columns = columns;
          body.dims = dims;
          if (vm.isShowDayAddAccount === true && vm.isDailyReport === false) body.granularity = 0;
        }
        if (!Array.isArray(dims) || dims.length > 80 || !dims.every(safeKey)) return { state: 'failure' };
        if (dimension === 15) body.columns = columns.concat(dims);
        fixedPage = vm.isHour === true && dimension !== 15;
        fixedSize = path === paths.sku || fixedPage || Boolean(body.startDay2);
      } else {
        const caliber = Number(vm.convertCaliber);
        if (![0, 1, 2, 3].includes(caliber) || (vm.isChannalConvertCaliber === true) !== [2, 3].includes(caliber) ||
            (params.convertCaliber && Number(params.convertCaliber) !== caliber)) return { state: 'invalid' };
        body.dimension = caliber < 2 ? 16 : 17;
        if (caliber < 2) body.convertCaliber = caliber;
        if (caliber === 3) body.isDeptOrder = 1;
        attributionModel = ['advertising', 'media', 'channel', 'channel_department'][caliber];
        fixedPage = vm.isShowPage === true;
        fixedSize = fixedPage;
        if (version === 2) {
          const { startClickDay, endClickDay, startOrderDay, endOrderDay } = params;
          if (![startClickDay, endClickDay, startOrderDay, endOrderDay].every(isoDate) || startClickDay > endClickDay ||
              startOrderDay > endOrderDay) return { state: 'invalid' };
          Object.assign(body, { startClickDay, endClickDay, startOrderDay, endOrderDay });
          delete body.startDay;
          delete body.endDay;
          delete body.granularity;
          legacyDates = { click_start_date: startClickDay, click_end_date: endClickDay,
            order_start_date: startOrderDay, order_end_date: endOrderDay };
        } else if (params.startDay2 != null || params.endDay2 != null) {
          body.startDay2 = params.startDay2;
          body.endDay2 = params.endDay2;
        }
      }
      if ((!legacyDates && (![0, 1, 3, 4].includes(body.granularity) || !isoDate(body.startDay) || !isoDate(body.endDay) ||
          body.startDay > body.endDay)) || ((body.startDay2 != null || body.endDay2 != null) && (!isoDate(body.startDay2) || !isoDate(body.endDay2) ||
            body.startDay2 > body.endDay2)) || ![undefined, null, ''].includes(body.obys) &&
            (typeof body.obys !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}\|(?:asc|desc)$/i.test(body.obys)) ||
          ![body.clickOrOrderDay, body.clickOrOrderCaliber, body.giftFlag, body.orderStatusCategory].every(scalar)) return { state: 'invalid' };
      const number = fixedPage ? 1 : options.page ?? vm.pageIndex;
      const compareSize = view === 'account' && Boolean(body.startDay2);
      const size = path === paths.sku ? params.pageSize ?? 10 : compareSize ? 10 : fixedPage ? 30 : options.page_size ?? vm.pageSize;
      if (!validPage(number) || !validSize(size) || (fixedPage && options.page !== undefined && options.page !== number) ||
          (fixedSize && options.page_size !== undefined && options.page_size !== size)) return { state: 'invalid' };
      if (path === paths.sku) {
        body.page = number;
        if (params.pageSize !== undefined) body.pageSize = size;
      } else {
        body.pageIndex = number;
        body.pageSize = size;
      }
      // Current period and comparison period are independent platform result sets.
      const scope = { dimension: dimensions[body.dimension], start_date: legacyDates?.click_start_date ?? body.startDay,
        end_date: legacyDates?.click_end_date ?? body.endDay, legacy_date_filters: legacyDates,
        media_account_id: route.mediaId || null, delivery_system: route.system,
        selected_account_user_ids: selectedIds,
        comparison: body.startDay2 ? { start_date: body.startDay2, end_date: body.endDay2 } : null, granularity: body.granularity ?? null,
        account_mode: body.accountMode, page: number, page_size: body.pageSize ?? options.page_size ?? null, fixed_page: fixedPage,
        attribution_model: attributionModel,
        attribution_window_days: body.clickOrOrderDay, attribution_date_code: body.clickOrOrderCaliber,
        gift_flag: body.giftFlag, order_status_category: body.orderStatusCategory, sort: body.obys,
        filters: Object.fromEntries(filterKeys.filter(key => !['pins', 'pinIds'].includes(key) &&
          Object.hasOwn(body, key)).map(key => [key, body[key]])) };
      const raw = JSON.stringify(body);
      if (raw.length > 64_000) return { state: 'invalid' };
      return { state: 'ready', raw, path, columns, dims, scope };
    }
  `;
  // Resolve the active read path so the corresponding Cookie scope can be checked before fetching.
  const selectedPath = await page.evaluate(`(() => { ${selection}
    if (needsVerification()) return 'verification';
    try { const selected = select(); return selected.path ?? selected.state; } catch { return 'failure'; } })()`, 'main', 12_000);
  if (selectedPath !== paths.report && selectedPath !== paths.sku) throwReportState(selectedPath);
  await pathFor(selectedPath);
  const reply = await evaluateJztRead(page, String.raw`(async () => { ${selection}
    const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
    ${jztDirectBrowserRequest}
    ${jztOffsiteBrowserRequest}
    try {
      if (needsVerification()) return verification;
      const before = select();
      if (before.state !== 'ready') return { state: before.state };
      if (before.path !== ${JSON.stringify(selectedPath)}) return { state: 'changed' };
      const body = JSON.parse(before.raw);
      const response = await postOffsiteReport(before.path, body, route, needsVerification);
      if (needsVerification()) return verification;
      if (response.state !== 'reply') return response;
      if (typeof response.text !== 'string') return { state: 'failure', status: response.status };
      const oversized = response.text.length > maxChars;
      const names = view === 'account' ? [...dimensionsFields, ...before.columns] : orderFields;
      const paginatorFields = ['items', 'page', 'itemsPerPage'];
      const exact = new Set([...names, ...paginatorFields, 'jdMediaUserId', 'pin']);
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
        notLogin: packet?.error === 'NotLogin' };
      if (![1, '1'].includes(packet?.code) || (Object.hasOwn(packet ?? {}, 'subCode') && ![1, '1'].includes(packet.subCode))) return envelope;
      const after = select();
      if (after.state === 'mismatch') return { state: 'mismatch' };
      if (JSON.stringify(after) !== JSON.stringify(before)) return { state: 'changed' };
      const data = packet.data;
      const maxRows = before.scope.page_size ?? 100;
      const rowList = value => Array.isArray(value) && value.length <= maxRows && value.every(record);
      if (!record(data) || !rowList(data.datas) || (data.datas2 != null && !rowList(data.datas2)) ||
          (view === 'account' && before.scope.comparison === null && (data.datas2?.length || data.ext2 != null)) ||
          (view === 'account' && [data.ext, data.ext2].some(value => value != null && !record(value))) ||
          (data.paginator != null && !record(data.paginator))) return { state: 'failure' };
      const mediaFilter = ids(before.scope.filters.jdMediaUserIds ?? []) ?? [];
      const selectedMedia = route.mediaId && route.aggregateMode === null ? [route.mediaId] :
        mediaFilter.length && mediaFilter.every(id => /^[1-9]\d{0,29}$/.test(id)) ? mediaFilter : [];
      if (selectedMedia.length) {
        const mediaMatches = entry => !record(entry) || entry.jdMediaUserId == null || entry.jdMediaUserId === '' ||
          selectedMedia.includes(entry.jdMediaUserId);
        if ([packet, data, data.ext, data.ext2, ...data.datas, ...(data.datas2 ?? [])].some(entry => !mediaMatches(entry))) {
          return { state: 'mismatch' };
        }
      }
      const selectedPins = ids(body.pins ?? []) ?? [];
      if (selectedPins.length && [...data.datas, ...(data.datas2 ?? [])].some(row =>
          row.pin != null && row.pin !== '' && !selectedPins.includes(row.pin))) return { state: 'mismatch' };
      const urlFields = new Set(['landingPageUrl', 'LandingPageUrl', 'materialElementImgURL', 'materialElementVideoURL', 'materialElementVideoCoverURL']);
      function reportUrl(value) {
        if (typeof value !== 'string') return null;
        try {
          const url = new URL(value.startsWith('//') ? 'https:' + value : value);
          const href = url.origin + url.pathname;
          return !url.username && !url.password && ['http:', 'https:'].includes(url.protocol) && href.length <= 1000 ? href : null;
        } catch { return null; }
      }
      const textValue = value => typeof value === 'string' && value.length <= 2000 ? value : null;
      const codeValue = value => Number.isSafeInteger(value) ? String(value) : textValue(value);
      const joinText = values => textValue(values.filter(value => typeof value === 'string' && value.trim()).join('、'));
      function elementLabel(label, subtype) {
        if (!textValue(label)) return {};
        if (!/^\s*[\[{]/.test(label)) return { text: /^(?:https?:)?\/\//i.test(label) ? reportUrl(label) : label };
        let body;
        try { body = JSON.parse(label); } catch { return {}; }
        if (subtype === 4226 && Array.isArray(body)) {
          return { text: joinText(body.flatMap(entry => Array.isArray(entry?.content) ? entry.content : [])) };
        }
        if ([4229, 4231].includes(subtype) && Array.isArray(body)) return { text: joinText(body.map(entry => entry?.text)) };
        if (subtype === 4230 && record(body)) return { text: typeof body.countdownEnd === 'string'
          ? textValue('距离活动' + (body.countdownType ? '结束 ' : '开始 ') + body.countdownEnd) : null };
        if (subtype === 4228 && record(body)) return { text: joinText([body.buttonText, body.name, body.desc]),
          image: reportUrl(body.imageSrc) ?? (typeof body.imageSrc === 'string' && /^jfs\//.test(body.imageSrc)
            ? reportUrl('https://img1.360buyimg.com/da/' + body.imageSrc) : null) };
        return {};
      }
      function component(row) {
        const items = Array.isArray(row.componentElementList) ? row.componentElementList : [];
        const brand = Number(row.componentType) === 5 ? row.wechatMomentsAccountInfoDto : null;
        if (!Array.isArray(row.componentElementList) && !record(brand)) return null;
        return { elements: items.slice(0, 30).filter(record).map(item => {
          const label = elementLabel(item.label, Number(row.componentSubType));
          return { type_code: codeValue(item.type), subtype_code: codeValue(item.subType), text: label.text ?? null,
            image_url: reportUrl(item.imgSrc) ?? label.image ?? null, video_url: reportUrl(item.videoSrc) };
        }), elements_truncated: items.length > 30, brand_preview: record(brand) ? {
          text: textValue(brand.title), image_url: reportUrl(brand.imgUrl),
        } : null };
      }
      const project = (row, fields) => Object.fromEntries(fields.filter(key => Object.hasOwn(row, key)).map(key => {
        const value = urlFields.has(key) ? reportUrl(row[key]) : row[key];
        if (typeof value === 'boolean') return [key, String(value)];
        return [key, typeof value === 'string' && value.length <= 1000 ? value : null];
      }));
      const projectRow = row => ({ ...project(row, names),
        ...(before.scope.dimension === 'component' ? { component_content: component(row) } : {}) });
      const projected = { ...envelope, scope: before.scope, columns: before.columns, dims: before.dims,
        pagination: project(data.paginator ?? {}, paginatorFields), rows: data.datas.map(projectRow),
        second: (data.datas2 ?? []).map(projectRow) };
      if (view === 'account') {
        projected.totals = data.ext == null ? null : project(data.ext, before.columns);
        projected.secondTotals = data.ext2 == null ? null : project(data.ext2, before.columns);
      }
      return projected;
    } catch { return needsVerification() ? verification : { state: 'failure' }; }
  })()`, MAX_BOUNDED_RESULT_CHARS);
  await pathFor(selectedPath);
  if (!record(reply)) throw new CdpPageError('PAGE_READ_FAILED');
  const codes = [String(reply.code), String(reply.subCode)];
  if (reply.status === 401 || reply.notLogin === true || codes.includes('-100')) throw new CdpPageError('AUTH_EXPIRED');
  if (reply.status === 403 || codes.some(code => ['-200', '-204', '-300'].includes(code))) throw new CdpPageError('PERMISSION_DENIED');
  if (codes.includes('1012')) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (reply.state !== 'reply' || reply.status !== 200 || codes[0] !== '1' || (reply.subCode !== undefined && codes[1] !== '1') ||
      !record(reply.scope) || !record(reply.pagination) || !Array.isArray(reply.rows) || !Array.isArray(reply.second)) throwReportState(reply.state);
  return { scope: reply.scope, columns: stringList(reply.columns), dims: stringList(reply.dims), pagination: reply.pagination,
    rows: reply.rows as Value[], second: reply.second as Value[], totals: reply.totals, secondTotals: reply.secondTotals };
}

function throwReportState(state: unknown): never {
  if (state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (state === 'unverified') throw new CdpPageError('AUTH_UNVERIFIED');
  if (state === 'mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  if (state === 'changed') throw new CdpPageError('PAGE_CHANGED');
  if (state === 'invalid') throw new CdpPageError('REPORT_FILTER_INVALID');
  throw new CdpPageError('PAGE_READ_FAILED');
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(key => typeof key === 'string' && keyPattern.test(key))) throwReportState('failure');
  return [...new Set(value)];
}

function offsiteContext(reply: Awaited<ReturnType<typeof report>>, clean: Clean, rows: number) {
  const { scope, pagination } = reply;
  const page = jztReportInputs.page.parse(scope.page)!;
  const start_date = date.parse(scope.start_date);
  const end_date = date.parse(scope.end_date);
  const pageSize = jztReportInputs.page_size.parse(scope.page_size ?? undefined) ?? null;
  const serverPage = jztReportCount(pagination.page);
  const serverSize = jztReportCount(pagination.itemsPerPage);
  const total_rows = jztReportCount(pagination.items);
  if ((serverPage !== null && serverPage !== page) || (pageSize !== null && serverSize !== null && serverSize !== pageSize)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  const page_size = pageSize ?? serverSize;
  if (page_size === 0 || (page_size !== null && reply.rows.length > page_size)) throwReportState('failure');
  const filters = record(scope.filters) ? Object.fromEntries(outputFilterKeys.filter(key => Object.hasOwn(scope.filters as Value, key))
    .map(key => [key, jztReportFilterValue((scope.filters as Value)[key], clean)])) : {};
  const attributionNumber = (value: unknown) => value == null || value === '' ? null : jztReportCount(String(value));
  const has_next = scope.comparison ? null : scope.fixed_page === true ? false :
    page_size === null || total_rows === null ? null : page * page_size < total_rows;
  return { product_line: 'offsite_ads', currency: 'CNY', timezone: 'Asia/Shanghai', account_mode: scope.account_mode,
    media_account_id: scope.media_account_id, delivery_system: scope.delivery_system,
    selected_account_user_ids: scope.selected_account_user_ids,
    granularity: scope.granularity, start_date, end_date, page, page_size, total_rows,
    has_next,
    status: rows ? 'results' : 'empty', attribution_window_days: attributionNumber(scope.attribution_window_days),
    attribution_date_code: attributionNumber(scope.attribution_date_code), gift_flag: jztReportFilterValue(scope.gift_flag, clean),
    order_status_category: jztReportFilterValue(scope.order_status_category, clean), filters, sort: jztReportText(scope.sort, clean) };
}

async function readOffsite(page: PageProbe, identity: PageIdentity, view: JztOffsiteView, options: Options, clean: Clean) {
  const reply = await report(page, identity, view, options);
  const rows = reply.rows.length + reply.second.length;
  return { reply, context: offsiteContext(reply, clean, rows) };
}

export async function readOffsitePerformance(page: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { reply, context } = await readOffsite(page, identity, 'account', options, clean);
  const metricValues = (row: Value) => Object.fromEntries(reply.columns.map(key => [key, jztExactAmount(row[key], clean)]));
  const cleanComponent = (value: unknown) => {
    const component = componentContent.nullable().parse(value);
    if (!component) return null;
    const preview = (item: z.infer<typeof componentPreview>) => ({
      text: jztReportText(item.text, clean), image_url: jztReportText(item.image_url, clean),
    });
    return { elements: component.elements.map(element => ({ ...preview(element), type_code: jztReportText(element.type_code, clean),
      subtype_code: jztReportText(element.subtype_code, clean), video_url: jztReportText(element.video_url, clean) })),
    elements_truncated: component.elements_truncated, brand_preview: component.brand_preview && preview(component.brand_preview) };
  };
  const rows = (list: Value[]) => list.map(row => ({
    dimensions: Object.fromEntries(dimensionsFields.filter(key => Object.hasOwn(row, key)).map(key => [key,
      key === 'pin' && [identity.accountId, identity.masterAccountId].includes(String(row[key])) ? row[key] : jztReportText(row[key], clean)])),
    metrics: metricValues(row),
    ...(reply.scope.dimension === 'component' ? { component_content: cleanComponent(row.component_content) } : {}),
  }));
  const period = reply.scope.comparison;
  return { ...context, dimension: reply.scope.dimension, dimension_columns: reply.dims, metric_columns: reply.columns,
    rows: rows(reply.rows), totals: record(reply.totals) ? metricValues(reply.totals) : null,
    comparison: record(period) ? { start_date: date.parse(period.start_date), end_date: date.parse(period.end_date),
      rows: rows(reply.second), totals: record(reply.secondTotals) ? metricValues(reply.secondTotals) : null } : null };
}

export async function listOffsiteAttributedOrders(page: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { reply, context } = await readOffsite(page, identity, 'effect', options, clean);
  const rows = (list: Value[]) => list.map(row => {
    const order_id = digitID.safeParse(jztReportText(row.orderId, clean));
    if (!order_id.success) throwReportState('failure');
    return { ...Object.fromEntries(Object.entries(orderTextFields).map(([key, field]) => [key, jztReportText(row[field], clean)])),
      ...Object.fromEntries(Object.entries(orderAmountFields).map(([key, field]) => [key, jztExactAmount(row[field], clean)])),
      order_id: order_id.data, landing_page_url: jztReportText(row.landingPageUrl ?? row.LandingPageUrl, clean) };
  });
  const period = reply.scope.comparison;
  const comparison = record(period) ? { start_date: date.parse(period.start_date), end_date: date.parse(period.end_date), rows: rows(reply.second) } : null;
  return { ...context, attribution_model: reply.scope.attribution_model,
    filter_version: reply.scope.legacy_date_filters ? 'legacy' : 'current', legacy_date_filters: reply.scope.legacy_date_filters,
    rows: rows(comparison ? reply.rows : [...reply.rows, ...reply.second]), comparison };
}

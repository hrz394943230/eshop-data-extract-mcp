import { z } from 'zod';
import { evaluateJztRead, jztApiOrigin, jztBrowserHasVerificationPayload, jztDirectBrowserRequest, jztOrigin, jztReportPagePath,
  jztStorePromotionPages, jztStorePromotionPaths } from './jd-jzt-report-page.js';
import { assertJztRequestPin, jztExactAmount, jztReportCount, jztReportText, jztSpendAmountPattern } from './jd-jzt.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageIdentity, type PageProbe } from './page-session.js';

const metricFields = {
  cost: 'cost', impressions: 'impressions', cost_per_thousand_impressions: 'CPM',
  store_visit_clicks: 'clicks', average_store_visit_cost: 'CPC', store_visit_rate: 'CTR',
  uplift_order_count: 'orderIdCnt', transaction_amount: 'realTotalOrderSumDeal', original_transaction_amount: 'totalOrderSumDeal',
  order_conversion_rate: 'orderCVS', order_roi: 'ROI',
} as const;
const rowFields = {
  click_date: 'clickDate', campaign_id: 'campaignId', campaign_name: 'campaignName', campaign_type: 'campaignType',
  payment_type: 'paymentType', marketing_scenario: 'marketingScenario', promotion_strategy: 'subScenarioType',
  store_id: 'storeId', store_name: 'storeName', province: 'province', city: 'city',
} as const;
const groups = ['day', 'campaign', 'store'] as const;
const grouping = z.enum(groups);
type Group = z.infer<typeof grouping>;
type View = 'overview' | 'trend' | 'list';
type Options = { page?: number; page_size?: number };
type Dict = Record<string, unknown>;
type Clean = (value: string) => string;
const record = (value: unknown): value is Dict => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[1-9]\d{0,29}$/;
const id = z.string().regex(idPattern);
const date = z.iso.date();
const decimal = z.string().regex(jztSpendAmountPattern).nullable();
const metrics = z.strictObject(Object.fromEntries(Object.keys(metricFields).map(key => [key, decimal])));
const pageNumber = z.number().int().min(1).max(1_000_000);
const pageSize = z.number().int().min(1).max(100);
const status = z.enum(['results', 'empty']);

export const storePromotionInput = { page: pageNumber.optional(), page_size: pageSize.optional() };
export const storePromotionScope = {
  page_variant: z.enum(['kuaiche_insights', 'store_reports']), timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  start_date: date, end_date: date, account_range: z.enum(['current_account', 'current_and_subaccounts']),
  campaign_types: z.array(z.union([z.literal(129), z.literal(124)])).min(1),
  payment_types: z.array(z.union([z.literal(1), z.literal(2)])).min(1),
  marketing_scenarios: z.array(z.union([z.literal(17), z.literal(21)])),
  location_filter: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('all') }),
    z.strictObject({ type: z.literal('cities'), ids: z.array(id).min(1) }),
    z.strictObject({ type: z.literal('stores'), ids: z.array(id).min(1) }),
  ]),
};
export const storePromotionOverviewOutput = { status, metrics };
export const storePromotionTrendOutput = {
  status, granularity: z.enum(['hour', 'day']),
  points: z.array(z.strictObject({ bucket_start: z.string(), metrics })),
};
export const storePromotionListOutput = {
  status, group_by: grouping, is_daily: z.boolean(), sort: z.string().nullable(), page: pageNumber, page_size: pageSize,
  total_rows: z.number().int().nonnegative().nullable(), has_next: z.boolean().nullable(),
  rows: z.array(z.strictObject({ ...Object.fromEntries(Object.keys(rowFields).map(key => [key, z.string().nullable()])),
    click_date: date.nullable(), delivery_system: z.enum(['jd_jzt', 'jd_instant_retail']).nullable(), metrics })),
};

const reportPage = String.raw`
  const pages = ${JSON.stringify(jztStorePromotionPages)};
  const needsVerification = () => ${browserHasVerificationNotice};
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const idText = value => typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : '';
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  function findReport() {
    const route = location.hash.split('?')[0].slice(1);
    const pageVariant = Object.keys(pages).find(key => pages[key] === route);
    if (!pageVariant || location.origin !== ${JSON.stringify(jztOrigin)} || !${jztReportPagePath}.test(location.pathname) ||
        new URLSearchParams(location.search).has('trafficSource') || new URLSearchParams(location.hash.split('?')[1]).has('trafficSource') ||
        window.TrafficSourceHandler?.IS_AKSO || window.__FE_REPORT_VUE3_ENABLED__ === true) return { state: 'unsupported' };
    if (needsVerification()) return { state: 'verification' };
    const store = window.Store;
    const pin = store?.state?.user?.pin;
    if (pin !== account) return { state: pin ? 'mismatch' : 'unverified' };
    if (store.state.common?.forbidState === true || store.state.permission?.forbidState === true) return { state: 'denied' };
    const panels = document.querySelectorAll('.page-filter.page-card');
    const panel = panels.length === 1 ? panels[0] : null;
    if (!panel || !panel.getClientRects().length) return { state: 'failure' };
    const root = panel.parentElement?.__vue__?.$root ?? document.getElementById('app')?.__vue__?.$root;
    if (!root || root.$store !== store || root.$route?.path !== route) return { state: 'failure' };
    const pending = [root];
    const visited = new Set();
    const matches = [];
    while (pending.length && visited.size < 2000) {
      const vm = pending.pop();
      if (!vm || visited.has(vm)) continue;
      visited.add(vm);
      if (vm.$options?.name === 'EffectIndex' && vm.$root === root && vm.$store === store &&
          vm.$route?.path === route && vm.$el === panel.parentElement) matches.push(vm);
      if (Array.isArray(vm.$children)) pending.push(...vm.$children);
    }
    if (pending.length || matches.length !== 1) return { state: 'failure' };
    const [vm] = matches;
    if (typeof vm.getParams !== 'function' || typeof vm.fetchDetailList !== 'function' || typeof vm.getFilteredSummary !== 'function' ||
        !record(vm.params) || !record(vm.dateRange) || !record(vm.filters) || !record(vm.options)) return { state: 'failure' };
    if (vm.pin !== account || (store.state.user.loginPin && vm.loginPin !== store.state.user.loginPin)) return { state: 'mismatch' };
    return { state: 'ready', vm, pageVariant };
  }
`;

function verifyReply(value: unknown): Dict {
  if (!record(value)) throw new CdpPageError('PAGE_READ_FAILED');
  if (value.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (value.state === 'mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  if (value.state === 'unverified') throw new CdpPageError('AUTH_UNVERIFIED');
  if (value.state === 'changed') throw new CdpPageError('PAGE_CHANGED');
  if (value.state === 'invalid') throw new CdpPageError('REPORT_FILTER_INVALID');
  const codes = [String(value.code), String(value.subCode)];
  if (value.state === 'verification' || codes.includes('1012')) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (value.status === 401 || value.notLogin === true || codes.includes('-100')) throw new CdpPageError('AUTH_EXPIRED');
  if (value.state === 'denied' || value.status === 403 || codes.some(code => ['-200', '-204', '-300'].includes(code))) {
    throw new CdpPageError('PERMISSION_DENIED');
  }
  if (value.state === 'ready') return value;
  if (value.state !== 'reply' || value.status !== 200 || codes[0] !== '1' || (value.hasSubCode && codes[1] !== '1') ||
      value.businessFailure === true || !record(value.scope) || !Array.isArray(value.rows) || !value.rows.every(record)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return value;
}

async function request(page: PageProbe, account: string, view: View, clean: Clean, options: Options = {}) {
  let group: Group | null = null;
  if (view === 'list') {
    const initial = verifyReply(await page.evaluate(String.raw`(() => {
      const account = ${JSON.stringify(account)};
      ${reportPage}
      const report = findReport();
      return report.state === 'ready' ? { state: 'ready', group: report.vm.listType } : { state: report.state };
    })()`, 'main'));
    const selected = grouping.safeParse(initial.group);
    if (!selected.success) throw new CdpPageError('REPORT_FILTER_INVALID');
    group = selected.data;
  }
  const target = jztApiOrigin + jztStorePromotionPaths[view === 'list' ? group! : view];
  await assertJztRequestPin(page, target);
  const value = await evaluateJztRead(page, String.raw`(async () => {
    const account = ${JSON.stringify(account)};
    const view = ${JSON.stringify(view)};
    const group = ${JSON.stringify(group)};
    const target = ${JSON.stringify(target)};
    const options = ${JSON.stringify(options)};
    const metricKeys = ${JSON.stringify(Object.values(metricFields))};
    const rowKeys = ${JSON.stringify(Object.values(rowFields))};
    const idPattern = ${idPattern};
    ${reportPage}
    const verification = { state: 'verification', verification: true };
    const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
    ${jztDirectBrowserRequest}
    const allowedKeys = new Set(['startDay', 'endDay', 'campaignTypeList', 'paymentTypeList', 'accountRange',
      'marketingScenarioList', 'granularity', 'cities', 'storeIds']);
    const dateStamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value + 'T00:00:00Z') : NaN;
    const validCodes = (values, options, known) => Array.isArray(values) && values.length > 0 && new Set(values).size === values.length &&
      values.every(code => known.includes(code) && Array.isArray(options) && options.some(option => option?.label === code));
    const validLocationIds = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 1000 &&
      ids.every(value => idPattern.test(idText(value))) && new Set(ids.map(idText)).size === ids.length;
    function selection() {
      const report = findReport();
      if (report.state !== 'ready') return report;
      const { vm, pageVariant } = report;
      if (group && (vm.listType !== group || typeof vm.listTypeApiMap?.[group] !== 'function')) return { state: 'changed' };
      const params = vm.getParams(view === 'overview');
      if (!record(params) || Object.keys(params).some(key => !allowedKeys.has(key))) return { state: 'invalid' };
      const { campaignTypeList, paymentTypeList, accountRange, marketingScenarioList } = params;
      const { start: startDay, end: endDay } = vm.dateRange;
      const start = dateStamp(startDay);
      const end = dateStamp(endDay);
      const granularity = view === 'overview' ? 0 : startDay === endDay ? 4 : 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || end - start >= 93 * 86400000 ||
          new Date(start).toISOString().slice(0, 10) !== startDay || new Date(end).toISOString().slice(0, 10) !== endDay ||
          params.granularity !== (view === 'overview' ? 0 : params.startDay === params.endDay ? 4 : 1) ||
          !validCodes(campaignTypeList, vm.options.campaignType, [129, 124]) ||
          !validCodes(paymentTypeList, vm.options.paymentType, [1, 2]) || !validCodes([accountRange], vm.options.accountRange, [0, 1]) ||
          (accountRange === 1 && (vm.isCxUser || vm.isAgencyBind || vm.isAgencyEntrust)) ||
          (campaignTypeList.includes(124) && vm.isCxUser) || (paymentTypeList.includes(2) && (vm.isCxUser || vm.isAgencyBind)) ||
          (vm.showMarketingScenario ? !validCodes(marketingScenarioList, vm.options.marketingScenario, [17, 21]) :
            Object.hasOwn(params, 'marketingScenarioList'))) return { state: 'invalid' };
      const storeType = vm.filters.storeType;
      const locations = storeType === '1' ? params.cities : storeType === '2' ? params.storeIds : null;
      if (!['0', '1', '2'].includes(storeType) || Object.hasOwn(params, 'cities') !== (storeType === '1') ||
          Object.hasOwn(params, 'storeIds') !== (storeType === '2') || (locations !== null && !validLocationIds(locations)) ||
          (storeType === '1' && !same(params.cities, vm.filters.cities)) ||
          (storeType === '2' && (!Array.isArray(vm.selectedStoreList) || !same(params.storeIds, vm.selectedStoreList.map(row => row?.msStoreId))))) {
        return { state: 'invalid' };
      }
      const visible = group ? vm.listColumns?.map(column => column?.key) : vm.getFilteredSummary({})?.map(card => card?.index);
      if (!Array.isArray(visible) || !visible.length || visible.length > 100 || visible.some(key => typeof key !== 'string')) return { state: 'failure' };
      const shownMetrics = metricKeys.filter(key => visible.includes(key));
      if (!shownMetrics.length) return { state: 'failure' };
      // The day table shows campaignType through its campaignTypeSystem slot.
      const shownRows = rowKeys.filter(key => visible.includes(key) || (key === 'campaignType' && visible.includes('campaignTypeSystem')));
      const scope = { page_variant: pageVariant, start_date: startDay, end_date: endDay,
        campaign_types: campaignTypeList, payment_types: paymentTypeList, marketing_scenarios: marketingScenarioList ?? [],
        account_range: accountRange === 0 ? 'current_account' : 'current_and_subaccounts',
        location_filter: locations === null ? { type: 'all' } : { type: storeType === '1' ? 'cities' : 'stores', ids: locations.map(idText) } };
      const body = { ...params, startDay, endDay, granularity };
      let listScope = null;
      if (group) {
        const p = options.page ?? vm.listParam?.page;
        const size = options.page_size ?? vm.listParam?.pageSize;
        const obys = vm.curObys;
        if (!Number.isSafeInteger(p) || p < 1 || p > 1000000 || !Number.isSafeInteger(size) || size < 1 || size > 100 ||
            typeof obys !== 'string' || (obys && (!/^[A-Za-z][A-Za-z0-9_]{0,63}\|(?:asc|desc)$/.test(obys) ||
              !visible.includes(obys.split('|')[0]))) || typeof vm.isDaily !== 'boolean') return { state: 'invalid' };
        Object.assign(body, { page: p, pageSize: size, obys });
        if (group !== 'day') body.isDaily = vm.isDaily;
        listScope = { page: p, page_size: size, sort: obys || null, is_daily: group === 'day' || vm.isDaily };
      }
      return { state: 'ready', raw: JSON.stringify(body), scope, listScope, shownMetrics, shownRows };
    }
    try {
      const before = selection();
      if (before.state !== 'ready') return { state: before.state };
      const nav = window.JztNavCommon?.commonParam;
      const site = String(nav?.siteId || '0');
      const language = nav?.language || 'zh_CN';
      if (!nav || site !== '0' || !/^zh[-_]CN$/.test(language) || typeof window.$apiHost !== 'string' ||
          new URL(window.$apiHost, location.origin).href !== ${JSON.stringify(jztApiOrigin + '/')}) return { state: 'unsupported' };
      const headers = { 'Content-Type': 'application/json;charset=utf-8', 'X-Requested-With': 'XMLHttpRequest', siteId: site, language };
      const response = await fetchJztRead(target, before.raw, headers, AbortSignal.timeout(9500), needsVerification);
      if (response.state !== 'reply') return response;
      const oversized = response.text.length > ${MAX_BOUNDED_RESULT_CHARS};
      const numeric = new Set([...before.shownMetrics, ...before.shownRows, 'clickDate', 'items', 'page', 'itemsPerPage']);
      let packet;
      try {
        packet = JSON.parse(response.text, oversized ? undefined : (key, value, context) => {
          if (typeof value !== 'number' || !numeric.has(key)) return value;
          if (typeof context?.source !== 'string') throw new TypeError('Number source unavailable');
          return context.source;
        });
      } catch { return { state: 'failure', status: response.status }; }
      if (hasVerificationPayload(packet)) return verification;
      if (oversized || response.status !== 200) return { state: 'failure', status: response.status };
      const envelope = { state: 'reply', status: response.status, code: packet?.code, subCode: packet?.subCode,
        hasSubCode: Object.hasOwn(packet ?? {}, 'subCode'), notLogin: packet?.error === 'NotLogin',
        businessFailure: packet?.data?.success === false };
      if (!['1', 1].includes(envelope.code) || (envelope.hasSubCode && !['1', 1].includes(envelope.subCode)) ||
          envelope.notLogin || envelope.businessFailure) return envelope;
      const after = selection();
      if (['verification', 'denied', 'mismatch'].includes(after.state)) return { state: after.state };
      if (after.state !== 'ready' || !same(before, after)) return { state: 'changed' };
      const project = (row, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => {
        const value = row[key];
        if (value !== null && (typeof value !== 'string' || value.length > 1000)) throw new TypeError('Invalid report field');
        return [key, value];
      }));
      if (!Object.hasOwn(packet, 'data')) return { state: 'failure' };
      const data = packet.data;
      const rows = view === 'overview' ? data === null ? [] : [data] : view === 'trend' ? data ?? [] : data?.datas;
      const limit = group ? before.listScope.page_size : view === 'trend' ? 93 : 1;
      if (!Array.isArray(rows) || rows.length > limit || !rows.every(record)) return { state: 'failure' };
      if ((view === 'trend' || group === 'day') && rows.some(row => !before.shownMetrics.some(key => Object.hasOwn(row, key)))) {
        return { state: 'failure' };
      }
      if (group && data?.paginator != null && !record(data.paginator)) return { state: 'failure' };
      if (group === 'store' && before.scope.location_filter.type === 'stores' &&
          rows.some(row => !before.scope.location_filter.ids.includes(row.storeId))) return { state: 'failure' };
      const dimensions = group ? before.shownRows : view === 'trend' ? ['clickDate'] : [];
      const knownFields = new Set([...metricKeys, ...(group ? [...rowKeys, 'id', 'campaignTypeSystem'] : dimensions)]);
      return { ...envelope, scope: before.scope, listScope: before.listScope,
        rows: rows.map(row => ({ ...project(row, [...dimensions, ...before.shownMetrics]),
          hasUnknownFields: Object.keys(row).some(key => !knownFields.has(key)) })),
        paginator: group && record(data?.paginator) ? project(data.paginator, ['items', 'page', 'itemsPerPage']) : null };
    } catch { return needsVerification() ? verification : { state: 'failure' }; }
  })()`, MAX_BOUNDED_RESULT_CHARS);
  await assertJztRequestPin(page, target);
  const reply = verifyReply(value);
  const scope = z.strictObject(storePromotionScope).safeParse({
    ...reply.scope as Dict, timezone: 'Asia/Shanghai', currency: 'CNY',
  });
  if (!scope.success || reply.state !== 'reply') throw new CdpPageError('PAGE_READ_FAILED');
  const location = scope.data.location_filter;
  if (location.type !== 'all' && location.ids.some(id => clean(id) !== id)) throw new CdpPageError('PAGE_READ_FAILED');
  return { scope: scope.data, group, rows: reply.rows as Dict[], listScope: reply.listScope, paginator: reply.paginator };
}

function readMetrics(row: Dict, clean: Clean) {
  const values = Object.fromEntries(Object.entries(metricFields).map(([key, field]) => [key, jztExactAmount(row[field], clean)]));
  if (row.hasUnknownFields === true && Object.values(values).every(value => value === null)) throw new CdpPageError('PAGE_READ_FAILED');
  return values;
}

function reportDate(value: string) {
  return value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
}

export async function readStorePromotionOverview(page: PageProbe, identity: PageIdentity, clean: Clean) {
  const { scope, rows } = await request(page, identity.accountId, 'overview', clean);
  const values = readMetrics(rows[0] ?? {}, clean);
  const hasMetrics = Object.values(values).some(value => value !== null);
  return { ...scope, status: hasMetrics ? 'results' : 'empty', metrics: values };
}

export async function readStorePromotionTrend(page: PageProbe, identity: PageIdentity, clean: Clean) {
  const { scope, rows } = await request(page, identity.accountId, 'trend', clean);
  const hourly = scope.start_date === scope.end_date;
  if (hourly && rows.length > 24) throw new CdpPageError('PAGE_READ_FAILED');
  const points = rows.map(row => {
    const raw = jztReportText(row.clickDate, clean) ?? '';
    const normalized = raw.replace(/^(\d{8})(\d{2})(\d{2})(\d{2})$/, (_, day, hour, minute, second) =>
      `${reportDate(day)} ${hour}:${minute}:${second}`);
    const parsed = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(normalized);
    const clock = parsed?.[2] ?? (/^\d{2}:\d{2}$/.test(raw) ? raw + ':00' : '');
    const bucketDate = hourly ? parsed?.[1] ?? scope.start_date : reportDate(raw);
    if (!date.safeParse(bucketDate).success || bucketDate < scope.start_date || bucketDate > scope.end_date ||
        (hourly && !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock))) throw new CdpPageError('PAGE_READ_FAILED');
    return { bucket_start: hourly ? `${bucketDate} ${clock}` : bucketDate, metrics: readMetrics(row, clean) };
  });
  return { ...scope, granularity: hourly ? 'hour' : 'day', status: points.length ? 'results' : 'empty', points };
}

export async function listStorePromotionDetails(page: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { scope, group, rows, listScope, paginator } = await request(page, identity.accountId, 'list', clean, options);
  const paging = z.strictObject({ page: pageNumber, page_size: pageSize, sort: z.string().nullable(), is_daily: z.boolean() }).safeParse(listScope);
  if (!group || !paging.success) throw new CdpPageError('PAGE_READ_FAILED');
  const { page: pageIndex, page_size } = paging.data;
  const reportedPage = record(paginator) ? jztReportCount(paginator.page) : null;
  const reportedSize = record(paginator) ? jztReportCount(paginator.itemsPerPage) : null;
  const total_rows = record(paginator) ? jztReportCount(paginator.items) : null;
  if ((reportedPage !== null && reportedPage !== pageIndex) || (reportedSize !== null && reportedSize !== page_size)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  if (total_rows !== null && rows.length > Math.max(0, total_rows - (pageIndex - 1) * page_size)) throw new CdpPageError('PAGE_READ_FAILED');
  return { ...scope, ...paging.data, group_by: group, total_rows, has_next: total_rows === null ? null : pageIndex * page_size < total_rows,
    status: rows.length ? 'results' : 'empty', rows: rows.map(row => {
      const fields = Object.fromEntries(Object.entries(rowFields).map(([key, field]) => [key, jztReportText(row[field], clean)]));
      const click_date = fields.click_date ? reportDate(fields.click_date) : null;
      if (click_date === null ? paging.data.is_daily : !date.safeParse(click_date).success ||
          click_date < scope.start_date || click_date > scope.end_date) throw new CdpPageError('PAGE_READ_FAILED');
      if ((group === 'campaign' && !id.safeParse(fields.campaign_id).success) ||
          (group === 'store' && !id.safeParse(fields.store_id).success)) throw new CdpPageError('PAGE_READ_FAILED');
      const delivery_system = fields.campaign_type === '129' ? 'jd_jzt' : fields.campaign_type === '124' ? 'jd_instant_retail' : null;
      return { ...fields, click_date, delivery_system, metrics: readMetrics(row, clean) };
    }) };
}

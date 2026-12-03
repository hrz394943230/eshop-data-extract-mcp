import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { REQUEST_TIMEOUT } from '../config.js';
import { assertMerchantPageAccessNotice } from './merchant-page.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageDefinition, type PageIdentity, type PageProbe } from './page-session.js';
import { pageReadMarkerHeader } from './page-request-guard.js';
import { pddAdsAdditionalBrowser } from './pdd-ads-additional.js';
import { liveMetricKey, pddAdsLiveBrowser } from './pdd-ads-live.js';
import { assertPddCookieScope } from './pdd-cookie-scope.js';
import { decodeReportTextEscapes, isReportCredentialField } from './report-sanitizer.js';

export const pddAdsOrigin = 'https://yingxiao.pinduoduo.com';
// Keep the guard attached until every dispatched native request has had time to finish or time out.
const nativeTransportTimeout = 30_000;
const promotionPath = /^\/(?:mains\/)?goods\/report\/(?:promotion|standard)\/overView\/?$/;
const promotionDetailPath = /^\/(?:mains\/)?goods\/report\/(?:promotion|standard)\/unit\/?$/;
const ledgerPath = /^\/(?:mains\/)?account\/report\/?$/;
const livePromotionPath = /^\/(?:mains\/)?live\/report\/liveBroadcast\/overView\/?$/;
const liveManagementPath = /^\/(?:mains\/)?live\/list\/?$/;
const paths = {
  profile: '/mms-gateway/venus/api/user/userInfo',
  range: '/mms-gateway/poseidon/api/report/queryRangeReport',
  rangeData: '/mms-gateway/poseidon/api/report/queryReportRangeData',
  units: '/mms-gateway/poseidon/api/report/queryEntityReport',
  liveManagement: '/mms-gateway/trinity/live/promotion/list',
  liveManagementDetail: '/mms-gateway/trinity/live/promotion/detail',
  liveManagementSessions: '/mms-gateway/indigo/api/live/show/queryAdLiveShowList',
  liveManagementDiagnosis: '/mms-gateway/smartTool/diagnosis/queryLiveAdDiagnosis',
  liveManagementLogs: '/mms-gateway/venus/api/log/queryOperationLogWithCount',
  liveOperationLogTimeRange: '/mms-gateway/venus/api/log/queryAdOperationLogTimeRange',
  dailyLedger: '/mms-gateway/reinhardt/invoice/getDailyInvoice',
  monthlyLedger: '/mms-gateway/reinhardt/invoice/getMonthInvoice',
} as const;
export const pddAdsCookieUrls = Object.values(paths).map(path => pddAdsOrigin + path);
// Both overview layouts use the same native experiment as their summary request.
const overviewLayout = `
function visibleOverviewVersion() {
  const current = 'OverviewTable_wrap__';
  const legacy = 'OverviewTable_legacy_wrap__';
  const wrappers = [...document.querySelectorAll('[class*="OverviewTable_wrap__"],[class*="OverviewTable_legacy_wrap__"]')]
    .filter(node => node.getClientRects().length > 0);
  if (wrappers.length !== 1) return null;
  const classes = [...wrappers[0].classList];
  const modern = classes.some(name => name.startsWith(current));
  const older = classes.some(name => name.startsWith(legacy));
  return modern === older ? null : modern ? 'range_data' : 'range_report';
}`;
const merchantId = /^[1-9]\d{0,29}$/;
const decimal = /^-?\d{1,32}(?:\.\d{1,20})?(?:e[+-]?\d{1,3})?$/i;
const metricFields = {
  impressions: ['impression', 'times'], clicks: ['click', 'times'], click_rate: ['ctr', 'percent'],
  spend: ['spend', 'CNY'], roi: ['roi', 'ratio'], order_count: ['orderNum', 'orders'],
  cost_per_click: ['cpc', 'CNY'], order_rate: ['cvr', 'percent'], transaction_amount: ['gmv', 'CNY'],
  cost_per_thousand_impressions: ['cpm', 'CNY'], shop_favorites: ['mallFavNum', 'times'],
  product_favorites: ['goodsFavNum', 'times'], cost_per_order: ['transactionCost', 'CNY'],
  inquiries: ['inquiryNum', 'times'], shop_favorite_cost: ['costPerMallFav', 'CNY'],
  shop_favorite_rate: ['mallFavRate', 'percent'], non_fan_spend: ['nonFanSpend', 'CNY'],
  non_fan_clicks: ['nonFanClickNum', 'times'], average_order_amount: ['avgPayAmount', 'CNY'],
  order_marketing_spend: ['orderMarketingSpend', 'CNY'], marketing_spend: ['marketingSpend', 'CNY'],
  net_transaction_amount: ['netGmv', 'CNY'], net_order_roi: ['orderSpendNetRoi', 'ratio'],
  net_cost_per_order: ['orderSpendNetCostPerOrder', 'CNY'],
} as const;

const value = z.string().regex(decimal).nullable();
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const id = z.string().regex(merchantId);
const groupIdSchema = z.union([id, z.literal('0')]);
const page = z.number().int().min(1).max(1_000_000);
const pageSize = z.number().int().min(1).max(100);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const shownText = z.string().nullable();
const metricsSchema = z.strictObject(Object.fromEntries(Object.keys(metricFields).map(key => [key, value])));
const trend = { date, metrics: metricsSchema };
const commonFilters = { scenes_mode: count.nullable() };
export const pddAdsIdentitySchema = { account_id: id, shop_id: id, shop_name: shownText };
export const pddAdsReportInput = { start_date: date.optional(), end_date: date.optional() };
export const pddAdsUnitInput = { page: page.optional(), page_size: pageSize.optional() };
const reportScope = {
  ...pddAdsIdentitySchema, start_date: date, end_date: date, timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  status: z.enum(['results', 'empty']), report_updated_at: shownText, totals: metricsSchema.nullable(),
  has_stable_cost_smart_ad: z.boolean().nullable(),
};
export const pddAdsOverviewOutput = {
  ...reportScope, query_version: z.enum(['range_data', 'range_report']), end_hour: z.number().int().min(0).max(23),
  filters: z.strictObject({ ...commonFilters, promotion_ids: z.array(id), bid_type: count.nullable(), group_id: groupIdSchema.nullable(),
    deleted: z.boolean().nullable() }),
  daily: z.array(z.strictObject(trend)),
  hourly: z.array(z.strictObject({ ...trend, hour: z.number().int().min(0).max(23) })),
};
export const pddAdsUnitOutput = {
  ...reportScope, page, page_size: pageSize, total_rows: count.nullable(), has_next: z.boolean().nullable(),
  filters: z.strictObject({ ...commonFilters, promotion_ids: z.array(id), group_id: groupIdSchema.nullable(), deleted: z.boolean().nullable(),
    search: shownText, plan_strategy: count.nullable(), sort_code: count.nullable(), sort_direction: z.enum(['asc', 'desc']).nullable() }),
  rows: z.array(z.strictObject({ promotion_id: id, promotion_name: shownText, goods_id: id.nullable(),
    goods_name: shownText, scenes_mode: count.nullable(), deleted: z.boolean().nullable(), metrics: metricsSchema })),
};
export const pddAdsDetailOutput = {
  ...reportScope, query_version: z.literal('range_report'), end_hour: pddAdsOverviewOutput.end_hour,
  filters: z.strictObject({ scenes_mode: z.union([z.literal(1), z.literal(3)]) }),
  daily: pddAdsOverviewOutput.daily, hourly: pddAdsOverviewOutput.hourly,
  promotion: z.strictObject({ promotion_id: id, promotion_name: shownText, goods_id: id.nullable(), goods_name: shownText,
    group_price: value, deleted: z.boolean().nullable() }),
};
const ledgerScope = {
  ...pddAdsIdentitySchema, timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  status: z.enum(['results', 'empty']), page, page_size: pageSize, total_rows: count, has_next: z.boolean(),
};
export const pddAdsDailyLedgerOutput = {
  ...ledgerScope, start_date: date, end_date: date,
  filters: z.strictObject({ flow_type: count, fund_type: count.nullable(), amount_min: value, amount_max: value,
    sort_direction: z.enum(['asc', 'desc']) }),
  rows: z.array(z.strictObject({ transaction_id: shownText, created_at: shownText, flow_type: count.nullable(), fund_type: count.nullable(),
    included: z.boolean().nullable(), amount: value, balance: value, description: shownText })),
  summary: z.strictObject({ income_amount: value, income_count: count.nullable(), spend_amount: value, spend_count: count.nullable(),
    refund_amount: value, refund_count: count.nullable(), refund_recharge_amount: value, refund_recharge_count: count.nullable() }).nullable(),
};
const monthlyAmounts = { opening_balance: value, closing_balance: value, income: value, spend: value };
export const pddAdsMonthlyLedgerOutput = {
  ...ledgerScope,
  rows: z.array(z.strictObject({ month: z.string().regex(/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/),
    ...monthlyAmounts, refund_marked: z.boolean().nullable(),
    funds: z.array(z.strictObject({ fund_type: z.enum(['cash', 'red_packet', 'token', 'brand_red_packet']),
      ...monthlyAmounts, expired_red_packet_amount: value })) })),
};

const liveMetricsSchema = z.record(z.string().regex(liveMetricKey), value);
const liveMetricColumn = { key: z.string().regex(liveMetricKey), label: shownText, unit: z.enum(['CNY','percent','ratio','number']) };
const liveMetricColumns = z.array(z.strictObject({ ...liveMetricColumn, hourly_available: z.boolean() })).max(200);
const liveScope = {
  ...pddAdsIdentitySchema, start_date: date, end_date: date, timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'),
  status: z.enum(['results','empty']), report_updated_at: shownText, metric_columns: liveMetricColumns, totals: liveMetricsSchema.nullable(),
};
export const pddAdsLiveOverviewOutput = {
  ...liveScope, end_hour: pddAdsOverviewOutput.end_hour, has_stable_cost_smart_ad: z.boolean().nullable(),
  daily: z.array(z.strictObject({date, metrics:liveMetricsSchema})),
  hourly: z.array(z.strictObject({date, hour:pddAdsOverviewOutput.end_hour, metrics:liveMetricsSchema})),
};
const liveTableScope = {
  ...liveScope, page, page_size: pageSize, total_rows: count.nullable(), has_next: z.boolean().nullable(),
  filters: z.strictObject({ search: shownText, group_id: groupIdSchema.nullable(), deleted: z.boolean().nullable(),
    sort_code: count.nullable(), sort_direction: z.enum(['asc','desc']).nullable() }),
};
const liveRowIdentity = { promotion_id:id, promotion_name:shownText, room_id:id.nullable(), room_title:shownText };
const liveRow = { ...liveRowIdentity, metrics:liveMetricsSchema };
const livePromotionRow = { ...liveRow, deleted:z.boolean().nullable(), plan_deleted:z.boolean().nullable() };
export const pddAdsLiveUnitOutput = {
  ...liveTableScope,
  rows: z.array(z.strictObject({ ...livePromotionRow, plan_strategy:count.nullable(), bid:value, target_roi:value })),
};
export const pddAdsLiveSessionOutput = {
  ...liveTableScope,
  rows: z.array(z.strictObject({ ...livePromotionRow, report_row_id:shownText, session_title:shownText,
    started_at:shownText, ended_at:shownText })),
};
const liveManagementPageSize = z.union([z.literal(10),z.literal(20),z.literal(50)]);
export const pddAdsLiveManagementInput = { page:page.optional(), page_size:liveManagementPageSize.optional() };
const liveManagementSettingsOutput = {
  ...liveRowIdentity, promotion_status_code:count.nullable(),operation_status_code:count.nullable(),plan_strategy:count.nullable(),
  daily_budget_limit:value,daily_budget_unlimited:z.boolean().nullable(),daily_spend:value,net_conversion_enabled:z.boolean().nullable(),
  conversion_bid:value,target_roi:value,focus_bid:value,deep_watch_bid:value,
};
export const pddAdsLiveManagementOutput = {
  ...liveTableScope, page_size:liveManagementPageSize, metric_columns:z.array(z.strictObject(liveMetricColumn)).max(200),
  filters:z.strictObject({search:shownText,promotion_status_codes:z.array(count),plan_strategy_codes:z.array(count),
    sort_code:count.nullable(),sort_direction:z.enum(['asc','desc']).nullable()}),
  rows:z.array(z.strictObject({...liveManagementSettingsOutput,metrics:liveMetricsSchema})),
};
export const pddAdsLiveManagementDetailOutput = {
  ...pddAdsIdentitySchema, timezone:z.literal('Asia/Shanghai'),currency:z.literal('CNY'),
  promotion:z.strictObject({...liveManagementSettingsOutput,plan_id:id.nullable(),plan_name:shownText,
    created_at:shownText,history_created_at:shownText,inherits_previous_data:z.boolean().nullable(),
    budget_changes_today:count.nullable(),budget_changes_remaining_today:count.nullable(),focus_bid_enabled:z.boolean().nullable(),
    deep_watch_bid_enabled:z.boolean().nullable(),traffic_assist_enabled:z.boolean().nullable(),traffic_assist_status_code:count.nullable()}),
};
const livePerformancePeriod = z.strictObject({
  start_date:date,end_date:date,end_hour:pddAdsOverviewOutput.end_hour,report_updated_at:shownText,
  status:z.enum(['results','empty']),totals:liveMetricsSchema.nullable(),daily:pddAdsLiveOverviewOutput.daily,hourly:pddAdsLiveOverviewOutput.hourly,
});
export const pddAdsLivePerformanceOutput = {
  ...pddAdsIdentitySchema,...liveRowIdentity,timezone:z.literal('Asia/Shanghai'),currency:z.literal('CNY'),
  granularity:z.enum(['daily','hourly']),metric_columns:liveMetricColumns,current:livePerformancePeriod,comparison:livePerformancePeriod.nullable(),
};
export const pddAdsLiveDetailSessionsInput = {page:page.optional(),query_title:z.string().max(1000).optional()};
export const pddAdsLiveDetailSessionsOutput = {
  ...pddAdsIdentitySchema,...liveRowIdentity,start_date:date,end_date:date,timezone:z.literal('Asia/Shanghai'),currency:z.literal('CNY'),
  page,page_size:z.literal(50),total_rows:count.nullable(),has_next:z.boolean().nullable(),query_title:shownText,
  status:z.enum(['results','empty']),metric_columns:z.array(z.strictObject(liveMetricColumn)).max(200),totals:liveMetricsSchema.nullable(),
  rows:z.array(z.strictObject({report_row_id:shownText,session_title:shownText,started_at:shownText,ended_at:shownText,
    status:z.enum(['not_started','live','ended','deleted']).nullable(),metrics:liveMetricsSchema})),
};
export const pddAdsLiveDiagnosisOutput = {
  ...pddAdsIdentitySchema,...liveRowIdentity,timezone:z.literal('Asia/Shanghai'),diagnosis_date:date,status:z.enum(['results','empty']),
  modules:z.array(z.strictObject({module_code:count.nullable(),module:z.enum(['bid','budget','impression']).nullable(),
    level:count.nullable(),rating:z.enum(['unknown','bad','normal','great']),lower_than_peer_percent:value,updated_at:shownText,
    suggestion_code:count.nullable(),suggested_level:count.nullable(),estimated_competitiveness_gain_percent:value,balance_notice:shownText})),
};
const liveLogPageSize = z.union([z.literal(10),z.literal(20),z.literal(50),z.literal(100),z.literal(200),z.literal(300)]);
const liveLogOperator = z.union([z.literal(0),z.literal(1),z.literal(3)]);
const liveLogOperation = z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(3)]);
export const pddAdsLiveLogsInput = {page:page.optional(),page_size:liveLogPageSize.optional()};
export const pddAdsLiveLogsOutput = {
  ...pddAdsIdentitySchema,...liveRowIdentity,timezone:z.literal('Asia/Shanghai'),start_date:date,end_date:date,available_start_date:date,
  filters:z.strictObject({operator_type_code:liveLogOperator,operation_type_code:liveLogOperation}),
  page,page_size:liveLogPageSize,total_rows:count.nullable(),total_threshold:count.nullable(),
  total_over_threshold:z.boolean().nullable(),lookahead_available_pages:count.nullable(),has_next:z.boolean().nullable(),
  status:z.enum(['results','empty']),rows:z.array(z.strictObject({
    operated_at:shownText,operator_name:shownText,module_type_code:count.nullable(),operation_type_code:count.nullable(),content:shownText,
  })).max(300),
};

type Dict = Record<string, unknown>;
type LedgerOperation = 'dailyLedger' | 'monthlyLedger';
type LiveOperation = 'liveOverview' | 'liveUnits' | 'liveSessions' | 'liveManagement';
type LiveDrawerOperation = 'liveManagementDetail' | 'liveManagementPerformance' | 'liveManagementSessions' |
  'liveManagementDiagnosis' | 'liveManagementLogs';
type Operation = 'identity' | 'overview' | 'units' | 'detail' | LedgerOperation | LiveOperation | LiveDrawerOperation;
type Version = 'range_data' | 'range_report';
type Options = { start_date?: string; end_date?: string; page?: number; page_size?: number; query_title?: string };
type Scope = { account_id: string; shop_id: string };
type Clean = (value: string) => string;
const record = (value: unknown): value is Dict => value !== null && typeof value === 'object' && !Array.isArray(value);

function pddAdsResponseStopCode(value: unknown) {
  if (!record(value)) return;
  const packets = [value, value.data, value.result].filter(record);
  const codes = (entries: unknown[]) => entries.filter(code => typeof code === 'number' || typeof code === 'string').map(String);
  if (packets.some(packet => !!packet.verify_center_decision_conf || !!packet.verify_center_secondary_decision_conf ||
      codes([packet.errorCode,packet.error_code,packet.mikasaErrorCode]).some(code => ['8','2046','54001'].includes(code)))) {
    return 'PLATFORM_VERIFICATION';
  }
  if (packets.some(packet => codes([packet.errorCode,packet.error_code]).some(code => ['40001','43001'].includes(code)))) {
    return 'AUTH_EXPIRED';
  }
}

function isDirectReport(url: URL, path: RegExp) {
  return url.origin === pddAdsOrigin && !url.username && !url.password && path.test(url.pathname) && !url.hash &&
    !['accessToken', 'entrustedMallId', 'entrustMallId', 'mallId'].some(key => url.searchParams.has(key));
}
export const isPddAdsGoodsPromotion = (url: URL) => isDirectReport(url, promotionPath);
export const isPddAdsPromotionDetail = (url: URL) => isDirectReport(url, promotionDetailPath);
export const isPddAdsLedger = (url: URL) => isDirectReport(url, ledgerPath);
export const isPddAdsLivePromotion = (url: URL) => isDirectReport(url, livePromotionPath);
export const isPddAdsLiveManagement = (url: URL) => isDirectReport(url, liveManagementPath);
export const isPddAdsReport = (url: URL) => isPddAdsGoodsPromotion(url) || isPddAdsPromotionDetail(url) ||
  isPddAdsLedger(url) || isPddAdsLivePromotion(url) || isPddAdsLiveManagement(url);

export function pddAdsPageDefinition(base: PageDefinition): PageDefinition {
  return {
    classify(url) {
      if (url.origin === pddAdsOrigin && /^\/mains\/risk\/?$/.test(url.pathname)) return 'verification';
      if (url.origin === 'https://mms.pinduoduo.com' && /^\/login(?:\/sso)?\/?$/.test(url.pathname)) {
        const redirects = url.searchParams.getAll('redirectUrl');
        try { if (redirects.length === 1 && isPddAdsReport(new URL(redirects[0]))) return 'login'; }
        catch { /* Invalid return URLs cannot identify the promotion tab. */ }
      }
      const state = base.classify(url);
      return state === 'supported' && !isPddAdsReport(url) ? undefined : state;
    },
    async identify(probe) {
      const href = await probe.evaluate('location.href');
      if (typeof href !== 'string' || !isPddAdsReport(new URL(href))) return base.identify(probe);
      const reply = await request(probe, href, 'identity', {});
      const shopId = id.safeParse(reply.shop);
      const accountId = id.safeParse(reply.account);
      if (!accountId.success || !shopId.success) throw new CdpPageError('AUTH_UNVERIFIED');
      return { accountId: accountId.data, storeId: shopId.data, authorizationScope: 'promotion_mall' };
    },
  };
}

async function request(probe: PageProbe, href: string, operation: Operation, options: Options, expected?: Scope, version?: Version) {
  await assertMerchantPageAccessNotice(probe);
  const reportPath = { identity: null, overview: version === 'range_data' ? paths.rangeData : paths.range,
    units: paths.units, detail: paths.range, dailyLedger: paths.dailyLedger, monthlyLedger: paths.monthlyLedger,
    liveOverview: paths.range, liveUnits: paths.units, liveSessions: paths.units, liveManagement:paths.liveManagement,
    liveManagementDetail:null,liveManagementPerformance:paths.range,liveManagementSessions:paths.liveManagementSessions,
    liveManagementDiagnosis:paths.liveManagementDiagnosis,liveManagementLogs:paths.liveManagementLogs }[operation];
  const logs = operation === 'liveManagementLogs';
  const drawer = logs || ['liveManagementDetail','liveManagementPerformance','liveManagementSessions','liveManagementDiagnosis'].includes(operation);
  const cookiePaths = [paths.profile,...(drawer ? [paths.liveManagementDetail,paths.liveManagement] : []),...(reportPath ? [reportPath] : []),
    ...(logs ? [paths.liveOperationLogTimeRange] : [])];
  const cookieUrls = cookiePaths.map(path => pddAdsOrigin + path);
  await assertPddCookieScope(probe, cookieUrls);
  const marker = randomUUID();
  const reply = await probe.evaluate(String.raw`(async () => {
    const options = ${JSON.stringify(options)};
    const requestDeadline = performance.now() + ${REQUEST_TIMEOUT};
    let guardedReads = 0;
    const operation = ${JSON.stringify(operation)};
    const inLiveDrawer = ${JSON.stringify(drawer)};
    const isLive = ['liveOverview','liveUnits','liveSessions'].includes(operation);
    const href = ${JSON.stringify(href)};
    const expected = ${JSON.stringify(expected ?? null)};
    const version = ${JSON.stringify(version ?? null)};
    const current = version === 'range_data';
    ${overviewLayout}
    ${pddAdsAdditionalBrowser}
    ${pddAdsLiveBrowser}
    const fields = ${JSON.stringify(metricFields)};
    const decimal = ${decimal};
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    const identifier = value => {
      const raw = typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : '';
      return /^[1-9]\d{0,29}$/.test(raw) ? raw : null;
    };
    function matchesShop(row, shop) {
      return !record(row) || ['mallId', 'shopId'].every(key =>
        row[key] == null || identifier(row[key]) === shop);
    }
    function reportMatches(data, accepts) {
      const matches = row => accepts(row) && accepts(row?.externalFieldValues);
      return [data, data.sumReport, data.totalSumReport, data.sumReportInfo, data.summary].every(matches) &&
        [data.dailyReportList, data.hourlyReportList, data.entityReportList, data.result].every(rows =>
          !Array.isArray(rows) || rows.every(matches));
    }
    const visible = value => typeof value === 'string' && value.length <= 2000 ? value : null;
    const optionalCode = value => {
      const code = typeof value === 'string' && /^\d{1,16}$/.test(value) ? Number(value) : value;
      return Number.isSafeInteger(code) && code >= 0 ? code : null;
    };
    const validPaging = (page, size) => Number.isInteger(page) && page >= 1 && page <= 1_000_000 &&
      Number.isInteger(size) && size >= 1 && size <= 100;
    const dateOnly = value => {
      if (typeof value !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
      const ms = Date.parse(value + 'T00:00:00Z');
      return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
    };
    function advertiser() {
      if (location.href !== href) return { state: 'changed' };
      const persisted = localStorage.getItem('currentEntrust');
      if (persisted) {
        try { if (JSON.parse(persisted)) return { state: 'mismatch' }; }
        catch { return { state: 'mismatch' }; }
      }
      const store = window.$$ANQ_INSTANCE?.service?.('Store');
      const visited = store?.visitedModelNames;
      if (!Array.isArray(visited) || visited.length > 1000 || !visited.includes('CommonAccount')) return { state: 'unverified' };
      const account = store.getModel('CommonAccount');
      const profile = account?.userInfo;
      const shop = identifier(profile?.mall?.mallId);
      const operator = identifier(profile?.userId);
      const role = profile?.entrustUserInfo?.identity ?? null;
      if (account?.isUserInfoFetched !== true || !shop || !operator || typeof account.commonApi?.fetchVenusUserInfo !== 'function') {
        return { state: 'unverified' };
      }
      if (profile.isAdvertiser !== true || ![null, 0, 1].includes(role)) return { state: 'denied' };
      const delegated = visited.includes('CommonEntrustAdvertise') ? store.getModel('CommonEntrustAdvertise') : null;
      if (delegated?.isEntrust === true || (delegated?.currentMallId && identifier(delegated.currentMallId) !== shop) ||
          (expected && (expected.shop_id !== shop || expected.account_id !== operator))) return { state: 'mismatch' };
      return { state: 'ready', store, account, api: account.commonApi, shop, operator, wireShop: profile.mall.mallId, role,
        shopName: visible(profile.mall.mallName), visited };
    }
    async function call(api, method, data) {
      if (${browserHasVerificationNotice}) throw {errorCode:54001};
      if (performance.now() >= requestDeadline) throw new Error('Read deadline elapsed');
      const result = await api[method](data, {
        isNotEntrust:true,showErrorToast:false,withFailToast:false,requestTracking:false,
        headers:{get [${JSON.stringify(pageReadMarkerHeader)}]() {
          if (performance.now() >= requestDeadline) throw new Error('Read deadline elapsed');
          return ${JSON.stringify(marker)};
        }},
      });
      guardedReads++;
      if (${browserHasVerificationNotice}) throw {errorCode:54001};
      return result;
    }
    const now = new Date(Date.now() + 8 * 3600_000);
    const today = now.toISOString().slice(0,10);
    const defaultFirstDate = new Date(now.getTime() - 91 * 86_400_000).toISOString().slice(0,10);
    function reportDateRange(scope) {
      return scope.visited.includes('ReportConfigStore') ? scope.store.getModel('ReportConfigStore')?.reportDateRange : undefined;
    }
    function reportDates(scope, report, input = options) {
      const startDate = input.start_date ?? report.startDate;
      const endDate = input.end_date ?? report.endDate;
      if (!dateOnly(startDate) || !dateOnly(endDate) || startDate > endDate) return { state: 'invalid' };
      if (endDate > today) return { state: 'future' };
      const limits = reportDateRange(scope);
      const firstDay = dateOnly(limits?.availableStartDate) ? limits.availableStartDate : defaultFirstDate;
      const lastDay = dateOnly(limits?.availableEndDate) ? limits.availableEndDate : today;
      if (startDate < firstDay || endDate > lastDay) return { state: 'invalid' };
      return { state: 'ready', startDate, endDate };
    }
    function selection(scope) {
      if (operation === 'detail') return detailSelection(scope);
      if (operation === 'dailyLedger') return dailyLedgerSelection(scope);
      if (operation === 'monthlyLedger') return monthlyLedgerSelection(scope);
      if (operation === 'liveManagement') return liveManagementSelection(scope);
      if (inLiveDrawer) return liveManagementDetailSelection(scope);
      if (isLive) return liveSelection(scope);
      const variants = scope.visited.map(name => scope.store.getModel(name)).filter(model => model?.commonAccount === scope.account &&
        model.commonApi === scope.api && typeof model.getEntityTable === 'function' &&
        typeof model.getReportLastUpdateTime === 'function' && typeof model.downLoadTableReport === 'function');
      const models = [...new Set(variants)];
      if (models.length !== 1) return { state: 'unverified' };
      const report = models[0];
      const dates = reportDates(scope, report);
      if (dates.state !== 'ready') return dates;
      const {startDate, endDate} = dates;
      const scenesMode = Number(report.scenesMode);
      const { groupId, isDeleted, bidType, searchValue, sortBy, orderBy } = report;
      const adIdList = report.adIdList ?? [];
      if (![0, 1, 3].includes(scenesMode) || ![undefined, 0, 1, 2].includes(isDeleted) ||
          ![undefined, 0, 1, 2].includes(bidType) || !Array.isArray(adIdList) || adIdList.length > 1000 ||
          adIdList.some(value => !identifier(value)) || typeof searchValue !== 'string' || searchValue.length > 1000) return { state: 'invalid' };
      const group_id = groupId === 0 || groupId === '0' ? '0' : identifier(groupId);
      if (!group_id && ![undefined, -1, -2, -3].includes(groupId)) return { state: 'invalid' };
      const body = { clientType: 1, entityId: scope.wireShop, reportPromotionType: 9, startDate, endDate };
      const scenes = scenesMode ? [scenesMode] : null;
      const promotion_ids = adIdList.map(identifier);
      const defaultFilters = { scenes_mode: scenesMode || null, promotion_ids: [] };
      const deleted = [0,1].includes(isDeleted) ? isDeleted : groupId === -2 ? 1 : groupId === -3 ? 0 : null;
      if (operation === 'overview') {
        const filters = { ...(scenes ? {scenesMode} : {}), ...(bidType ? {bidType} : {}),
          ...(groupId !== undefined && groupId !== -1 ? {groupId} : {}), ...([0,1].includes(isDeleted) ? {isDeleted} : {}),
          ...(adIdList.length ? {adIdList} : {}) };
        return { state: 'ready', base: { ...body, queryDimensionType: 0, endDayHour: endDate === today ? now.getUTCHours() : 23 },
          legacy: { blockTypes: [5], ...(scenes ? {scenesModes: scenes} : {}), ...(endDate === today ? {returnLastUpdateTime: true} : {}) },
          current: { blockType: 5, filters }, currentFilters: { ...defaultFilters, promotion_ids, bid_type: bidType || null,
            group_id, deleted: deleted === null ? null : deleted === 1 },
          legacyFilters: { ...defaultFilters, bid_type: null, group_id: null, deleted: null } };
      }
      const pageNumber = options.page ?? report.pageNumber;
      const pageSize = options.page_size ?? report.pageSize;
      if (!validPaging(pageNumber, pageSize)) return { state: 'invalid' };
      const activeSort = [0,1].includes(Number(sortBy));
      if (activeSort && optionalCode(orderBy) === null) return { state: 'invalid' };
      const unitDeletion = deleted ?? (group_id !== null ? 0 : null);
      const planStrategy = bidType === 1 ? 5 : bidType === 2 ? 6 : null;
      const request = { ...body, entityDimensionType: 0, queryDimensionType: 2, blockTypes: [6],
        queryRange: {pageNumber, pageSize}, orderBy: activeSort ? orderBy : 9999, orderType: activeSort ? sortBy : 9999,
        ...(group_id ? {groupId} : {}), ...(unitDeletion !== null ? {isDeleted:unitDeletion} : {}), ...(adIdList.length ? {adIdList} : {}),
        ...(searchValue ? {search:searchValue} : {}), ...(scenes ? {scenesModes:scenes} : {queryHasStableCostSmartAd:true}),
        ...(planStrategy !== null ? {planStrategy} : {}), returnTotalSumReport: true };
      return { state: 'ready', body: request, filters: { ...defaultFilters, promotion_ids, group_id,
        deleted: unitDeletion === null ? null : unitDeletion === 1, search: visible(searchValue), plan_strategy: planStrategy,
        sort_code: activeSort ? optionalCode(orderBy) : null, sort_direction: activeSort ? Number(sortBy) === 1 ? 'asc' : 'desc' : null } };
    }
    function availableMetrics(scope, scenesMode) {
      if (!scenesMode) return new Set();
      if (!scope.visited.includes('ReportConfigStore')) return null;
      const store = scope.store.getModel('ReportConfigStore');
      if (store?.fetchReportConfigLoaded !== true || store.fetchReportConfigError === true) return null;
      const config = store?.getConfig?.({businessType:9, dimensionType:2, blockType:6, scenesMode});
      const keys = Array.isArray(config) ? config.map(item => item?.key).filter(key => typeof key === 'string' && key) : [];
      return keys.length ? new Set(keys) : null;
    }
    function normalizedMetricValue(raw, unit) {
      const direct = record(raw) ? [1,100].includes(raw.unitCode) && typeof raw.value === 'string' ? raw.value : null : raw;
      const metric = typeof direct === 'string' ? (unit === 'percent' ? direct.replace(/%$/, '') : direct) :
        Number.isFinite(direct) && Math.abs(direct) <= Number.MAX_SAFE_INTEGER ? String(direct) : null;
      return metric && decimal.test(metric) ? metric : null;
    }
    function normalizedMetrics(row, external, allowed) {
      if (!record(row)) return null;
      const metrics = Object.fromEntries(Object.entries(fields).map(([output, [key, unit]]) => {
        if (allowed && !allowed.has(key)) return [output, null];
        const raw = external && Object.hasOwn(external, key) ? external[key] : row[key];
        return [output, normalizedMetricValue(raw, unit)];
      }));
      if (allowed === null && Object.values(metrics).some(value => value !== null)) throw new Error('Report metric configuration is not ready');
      return metrics;
    }
    function rangeRows(rows, hourly, start, end, metricsFor) {
      if (rows == null) return [];
      if (!Array.isArray(rows) || rows.length > 1000 || !rows.every(record)) throw new Error('Invalid report rows');
      // The native chart drops the end-of-day 24:00 placeholder.
      return rows.filter(row => !hourly || row.hour !== '24:00').map(row => {
        let day = typeof row.date === 'string' ? row.date.slice(0,10) : hourly && start === end ? start : null;
        if (typeof row.date === 'string' && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(row.date) && row.date.length > 10) {
          const stamp = Date.parse(row.date);
          if (!Number.isFinite(stamp)) throw new Error('Invalid report date');
          day = new Date(stamp + 8 * 3600_000).toISOString().slice(0,10);
        }
        const label = typeof row.hour === 'string' ? /^(\d{1,2})(?::00(?:[~～](\d{1,2}):59)?)?$/.exec(row.hour) : null;
        const hour = label && (!label[2] || Number(label[1]) === Number(label[2])) ? Number(label[1]) : row.hour;
        if (!dateOnly(day) || day < start || day > end || (hourly && (!Number.isInteger(hour) || hour < 0 || hour > 23))) {
          throw new Error('Unexpected report period');
        }
        return { date: day, ...(hourly ? {hour} : {}), metrics: metricsFor(row) };
      });
    }
    function unitRows(rows, size, scope) {
      if (!Array.isArray(rows) || rows.length > size || !rows.every(record)) throw new Error('Invalid unit rows');
      const columnsByScene = new Map();
      return rows.map(row => {
        const external = record(row.externalFieldValues) ? row.externalFieldValues : {};
        const promotion = external.adId ?? row.adId;
        const promotion_id = identifier(promotion);
        if (!promotion_id || (row.adId != null && identifier(row.adId) !== promotion_id)) throw new Error('Unexpected promotion identity');
        const gone = external.isDeleted ?? row.isDeleted;
        const scenes_mode = optionalCode(external.scenesMode ?? row.scenesMode);
        if (!columnsByScene.has(scenes_mode)) columnsByScene.set(scenes_mode, availableMetrics(scope, scenes_mode));
        return { promotion_id, promotion_name: visible(external.adName ?? row.adName),
          goods_id: identifier(external.goodsId ?? row.goodsId), goods_name: visible(external.goodsName ?? row.goodsName),
          scenes_mode,
          deleted: gone === '1' || gone === 1 ? true : gone === '0' || gone === 0 ? false : null,
          metrics: normalizedMetrics(row, external, columnsByScene.get(scenes_mode)) };
      });
    }
    async function readReport() {
      const scope = advertiser();
      if (scope.state !== 'ready') return { state: scope.state };
      if (operation === 'identity') {
        const profile = await call(scope.api, 'fetchVenusUserInfo', {entrustedMallId:-999});
        const after = advertiser();
        if (after.state !== 'ready') return { state: after.state };
        const actual = identifier(profile?.mall?.mallId);
        const operator = identifier(profile?.userId);
        if (!actual || !operator) return { state: 'unverified' };
        if (profile.isAdvertiser !== true || ![null,0,1].includes(profile.entrustUserInfo?.identity ?? null)) return { state: 'denied' };
        return scope.shop === actual && after.shop === actual && scope.operator === operator && after.operator === operator &&
          scope.role === after.role && scope.api === after.api ? { state: 'ok', shop:actual, account:operator,
            shop_name:visible(profile.mall.mallName) } : { state: 'mismatch' };
      }
      if (operation === 'overview' && visibleOverviewVersion() !== version) return { state: 'changed' };
      const {api:reportApi = scope.api,logModel,...before} = selection(scope);
      if (before.state !== 'ready') return before;
      const method = {overview: current ? 'queryReportRangeData' : 'queryRangeReport', units: 'queryEntityReport',
        detail: 'queryRangeReport', dailyLedger: 'getDailyFlow', monthlyLedger: 'getMonthFlow',
        liveOverview: 'queryRangeReport', liveUnits: 'queryEntityReport', liveSessions: 'queryEntityReport',
        liveManagement:'queryPromotePageResult',liveManagementDetail:'queryPromotionDetail',
        liveManagementPerformance:'queryPromotionDetail',liveManagementSessions:'queryPromotionDetail',
        liveManagementDiagnosis:'queryPromotionDetail',liveManagementLogs:'queryPromotionDetail'}[operation];
      if (typeof reportApi[method] !== 'function') return { state: 'unverified' };
      const body = operation === 'overview' ? {...before.base, ...(current ? before.current : before.legacy)} : before.body;
      function readback() {
        const after = advertiser();
        if (after.state !== 'ready') return after;
        if (after.api !== scope.api || after.role !== scope.role || (operation === 'overview' && visibleOverviewVersion() !== version)) {
          return { state: 'changed' };
        }
        const {api:afterReportApi = after.api,logModel:afterLogModel,...afterSelection} = selection(after);
        return afterReportApi === reportApi && afterLogModel === logModel &&
          JSON.stringify(afterSelection) === JSON.stringify(before) ? after : {state:'changed'};
      }
      const data = await call(reportApi, method, body);
      const after = readback();
      if (after.state !== 'ready') return after;
      if (!record(data)) return { state: 'failure' };
      if (!reportMatches(data, row => matchesShop(row, scope.shop))) return { state: 'mismatch' };
      if (operation === 'dailyLedger') return dailyLedgerResult(data, before, scope);
      if (operation === 'monthlyLedger') return monthlyLedgerResult(data, before, scope);
      if (operation === 'liveManagement') return liveManagementResult(data, before, scope);
      if (inLiveDrawer) {
        const detail = liveManagementDetailResult(data,before,scope);
        if (detail.state !== 'ok') return detail;
        let {room_id} = detail.promotion;
        if (data.mallId == null && data.shopId == null) {
          if (!before.listBody) return {state:'unverified'};
          const list = await call(reportApi,'queryPromotePageResult',before.listBody);
          const confirmed = readback();
          if (confirmed.state !== 'ready') return confirmed;
          const proof = liveManagementOwnership(list,before,scope,detail.promotion);
          if (proof.state !== 'ready') return proof;
          room_id ??= proof.roomId;
        }
        if (operation === 'liveManagementDetail') return detail;
        const {promotion_id,promotion_name,room_title} = detail.promotion;
        const subject = {shop:scope.shop,account:scope.operator,shop_name:scope.shopName,promotion_id,promotion_name,room_id,room_title};
        if (operation === 'liveManagementSessions' || operation === 'liveManagementDiagnosis') {
          const sessions = operation === 'liveManagementSessions';
          const readMethod = sessions ? 'queryAdLiveShowList' : 'queryLiveAdDiagnosis';
          if (typeof reportApi[readMethod] !== 'function') return {state:'unverified'};
          const payload = await call(reportApi,readMethod,sessions ? before.sessionsBody : before.diagnosisBody);
          const confirmed = readback();
          if (confirmed.state !== 'ready') return confirmed;
          const result = sessions ? liveManagementSessionsResult(payload,before,scope,room_id)
            : liveManagementDiagnosisResult(payload,before,scope,room_id);
          return result.state === 'ok' ? {...subject,...result} : result;
        }
        if (operation === 'liveManagementLogs') {
          const result = await readLiveManagementLogs(scope,before,room_id,readback);
          return result.state === 'ok' ? {...subject,...result} : result;
        }
        if (typeof scope.api.queryRangeReport !== 'function') return {state:'unverified'};
        async function readPeriod(body) {
          const payload = await call(scope.api,'queryRangeReport',body);
          const confirmed = readback();
          return confirmed.state === 'ready' ? liveManagementPerformancePeriod(payload,body,before,scope,room_id) : confirmed;
        }
        const main = await readPeriod(before.currentBody);
        if (main.state !== 'ok') return main;
        const comparison = before.compareBody ? await readPeriod(before.compareBody) : null;
        if (comparison && comparison.state !== 'ok') return comparison;
        return {state:'ok',...subject,
          granularity:before.hourly ? 'hourly' : 'daily',metric_columns:before.columns,current:main.period,comparison:comparison?.period ?? null};
      }
      if (isLive) return liveResult(data, before, scope);
      const report_updated_at = Number.isSafeInteger(data.reportLatestUpdateTime) ? String(data.reportLatestUpdateTime)
        : visible(data.reportLatestUpdateTime);
      const has_stable_cost_smart_ad = data.hasStableCostSmartAd == null ? null : Boolean(data.hasStableCostSmartAd);
      const smartColumns = has_stable_cost_smart_ad ? (operation === 'detail' ? new Set() : availableMetrics(after, 3)) : undefined;
      const common = { state: 'ok', shop:scope.shop, account:scope.operator, shop_name:scope.shopName, report_updated_at, has_stable_cost_smart_ad };
      if (operation === 'overview' || operation === 'detail') {
        const { startDate, endDate, endDayHour } = body;
        if (!['sumReport','dailyReportList','hourlyReportList'].some(key => Object.hasOwn(data, key))) return { state: 'failure' };
        let promotion = null;
        if (operation === 'detail') {
          const {promotion_id,...cache} = before.promotion;
          const samePromotion = row => row?.adId == null || identifier(row.adId) === promotion_id;
          if (!reportMatches(data,samePromotion)) return {state:'mismatch'};
          let fields = freshGoodsPromotionFields(data,promotion_id);
          if (!Object.keys(fields).length && !Object.values(cache).some(value => value !== null)) {
            const metadata = await call(reportApi,'queryRangeReport',{clientType:1,entityId:body.entityId,
              queryDimensionType:2,adId:body.entityId,blockTypes:[7],reportPromotionType:9,
              startDate:today,endDate:today,endDayHour:now.getUTCHours(),returnLastUpdateTime:true});
            const confirmed = readback();
            if (confirmed.state !== 'ready') return confirmed;
            if (record(metadata) && !reportMatches(metadata,row => matchesShop(row,scope.shop) && samePromotion(row))) {
              return {state:'mismatch'};
            }
            fields = freshGoodsPromotionFields(metadata,promotion_id);
          }
          promotion = {promotion_id,...cache,...fields};
        }
        const columns = operation === 'detail' && !has_stable_cost_smart_ad ? new Set(before.columns) : smartColumns;
        const hourlyColumns = operation === 'detail' && !has_stable_cost_smart_ad ? new Set(before.hourlyColumns) : columns;
        const totals = normalizedMetrics(data.sumReport, null, columns);
        const daily = rangeRows(data.dailyReportList, false, startDate, endDate, row=>normalizedMetrics(row,null,columns));
        const hourly = rangeRows(data.hourlyReportList, true, startDate, endDate, row=>normalizedMetrics(row,null,hourlyColumns));
        return { ...common, query_version: current ? 'range_data' : 'range_report', start_date:startDate,end_date:endDate,end_hour:endDayHour,
          totals, daily, hourly, ...(operation === 'detail' ? {filters:before.filters, promotion} :
            {filters:current ? before.currentFilters : before.legacyFilters}) };
      }
      const {startDate, endDate, queryRange:{pageNumber,pageSize}} = before.body;
      const total = data.total;
      const total_rows = typeof total === 'string' && /^\d+$/.test(total) ? optionalCode(Number(total)) : optionalCode(total);
      if (total != null && total_rows === null) return { state: 'failure' };
      const expectedRows = total_rows === null ? null : Math.min(pageSize, Math.max(0, total_rows - (pageNumber - 1) * pageSize));
      const rows = unitRows(data.entityReportList ?? (expectedRows === 0 ? [] : null), pageSize, after);
      if (expectedRows !== null && rows.length !== expectedRows) return { state: 'failure' };
      return { ...common, start_date:startDate,end_date:endDate, page:pageNumber,page_size:pageSize,total_rows,
        has_next: total_rows === null ? null : pageNumber * pageSize < total_rows, rows,
        totals: normalizedMetrics(data.totalSumReport, null, smartColumns), filters:before.filters };
    }
    try {
      return {...await readReport(), guardedReads};
    } catch (error) {
      const packet = error?.response?.data ?? error?.data ?? error;
      const code = Number(packet?.error_code ?? packet?.errorCode);
      const status = error?.response?.status ?? error?.status;
      if (code === 54001 || code === 8 || Number(packet?.mikasaErrorCode) === 8) return { state: 'verification' };
      if ([40001,43001].includes(code) || [401,403].includes(status)) return { state: 'expired' };
      return { state: 'failure' };
    }
  })()`, 'main', MAX_BOUNDED_RESULT_CHARS, value => record(value) && value.state === 'verification', undefined,
    REQUEST_TIMEOUT + nativeTransportTimeout + 1_000,
    { urls:cookieUrls, marker, classifyResponse:pddAdsResponseStopCode, expectedResponses(value) {
      if (!record(value) || value.state !== 'ok') return undefined;
      return typeof value.guardedReads === 'number' ? value.guardedReads : 0;
    } });
  await assertPddCookieScope(probe, cookieUrls);
  if (record(reply) && reply.state === 'ok') {
    const {guardedReads: _guardedReads, ...result} = reply;
    return result;
  }
  const states = {
    changed: 'PAGE_CHANGED', mismatch: 'IDENTITY_MISMATCH', unverified: 'AUTH_UNVERIFIED', denied: 'PERMISSION_DENIED',
    invalid: 'REPORT_FILTER_INVALID', future: 'DATE_IN_FUTURE', expired: 'AUTH_EXPIRED', verification: 'PLATFORM_VERIFICATION',
    unsupported: 'PAGE_UNSUPPORTED',
  } as const;
  const state = record(reply) ? reply.state : null;
  throw new CdpPageError(typeof state === 'string' && Object.hasOwn(states,state) ? states[state as keyof typeof states] : 'PAGE_READ_FAILED');
}

function pddAdsIdentity(identity: PageIdentity): Scope {
  if (!identity.storeId || !merchantId.test(identity.accountId) || !merchantId.test(identity.storeId) || identity.authorizationScope !== 'promotion_mall') {
    throw new CdpPageError('AUTH_UNVERIFIED');
  }
  return { account_id: identity.accountId, shop_id: identity.storeId };
}

const cleanText = (value: unknown, clean: Clean) => typeof value === 'string' && value.trim() && !['-','--'].includes(value) && clean(value) === value ? value : null;
const cleanMetrics = (entry: unknown, clean: Clean) => record(entry)
  ? Object.fromEntries(Object.entries(entry).map(([key, value]) => [key, cleanText(value, clean)])) : null;
const cleanCode = (value: unknown, clean: Clean) => typeof value === 'number' && clean(String(value)) === String(value) ? value : null;

function cleanPromotionId(value: unknown, clean: Clean) {
  const promotionId = cleanText(value, clean);
  if (!promotionId) throw new CdpPageError('PAGE_READ_FAILED');
  return promotionId;
}

function cleanLivePromotionRow(row: Dict, clean: Clean) {
  return { ...row, promotion_id:cleanPromotionId(row.promotion_id,clean), promotion_name:cleanText(row.promotion_name,clean),
    room_id:cleanText(row.room_id,clean),room_title:cleanText(row.room_title,clean) };
}

function cleanLiveManagementSettings(row: Dict, clean: Clean) {
  return { ...cleanLivePromotionRow(row,clean), plan_strategy:cleanCode(row.plan_strategy,clean),
    promotion_status_code:cleanCode(row.promotion_status_code,clean),operation_status_code:cleanCode(row.operation_status_code,clean),
    daily_budget_limit:cleanText(row.daily_budget_limit,clean),daily_spend:cleanText(row.daily_spend,clean),
    conversion_bid:cleanText(row.conversion_bid,clean),target_roi:cleanText(row.target_roi,clean),
    focus_bid:cleanText(row.focus_bid,clean),deep_watch_bid:cleanText(row.deep_watch_bid,clean) };
}

function liveMetricReader(rawColumns: unknown, clean: Clean) {
  const parsed = liveMetricColumns.safeParse(rawColumns);
  if (!parsed.success) throw new CdpPageError('PAGE_READ_FAILED');
  const columns = parsed.data.filter(({key}) => !isReportCredentialField(key) && clean(key) === key)
    .map(column => ({ ...column, label:cleanText(column.label,clean) }));
  const metrics = (value: unknown) => record(value)
    ? Object.fromEntries(columns.map(({key}) => [key, cleanText(value[key],clean)])) : null;
  const rows = (entries: unknown): Dict[] => {
    if (!Array.isArray(entries) || !entries.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
    return entries.map(entry => ({ ...entry, metrics:metrics(entry.metrics) }));
  };
  return {columns,metrics,rows};
}

async function currentReportUrl(probe: PageProbe, accepts: (url: URL) => boolean) {
  const href = await probe.evaluate('location.href');
  if (typeof href !== 'string' || !accepts(new URL(href))) throw new CdpPageError('PAGE_UNSUPPORTED');
  return href;
}

async function currentOverviewVersion(probe: PageProbe): Promise<Version> {
  const version = await probe.evaluate(`(() => { ${overviewLayout} return visibleOverviewVersion(); })()`, 'main');
  if (version !== 'range_data' && version !== 'range_report') throw new CdpPageError('PAGE_READ_FAILED');
  return version;
}

export async function readPddAdsAccount(probe: PageProbe, identity: PageIdentity, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const reply = await request(probe, await currentReportUrl(probe, isPddAdsReport), 'identity', {}, scope);
  return { ...scope, shop_name: cleanText(reply.shop_name, clean) };
}

export async function readPddAdsPromotion(probe: PageProbe, identity: PageIdentity, operation: 'overview' | 'units' | 'detail', options: Options, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe, operation === 'detail' ? isPddAdsPromotionDetail : isPddAdsGoodsPromotion);
  const version = operation === 'overview' ? await currentOverviewVersion(probe) : undefined;
  const { state, shop, account, totals, filters, rows, daily, hourly, promotion, ...context } = await request(probe, href, operation, options, scope, version);
  if (shop !== scope.shop_id || account !== scope.account_id || !record(filters)) throw new CdpPageError('IDENTITY_MISMATCH');
  const safeRows = (entries: unknown): Dict[] => {
    if (!Array.isArray(entries) || !entries.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
    return entries.map(row => ({ ...row, metrics: cleanMetrics(row.metrics, clean) }));
  };
  const base = { ...context, ...scope, shop_name: cleanText(context.shop_name, clean),
    report_updated_at: cleanText(context.report_updated_at, clean), timezone: 'Asia/Shanghai', currency: 'CNY', totals: cleanMetrics(totals, clean) };
  const safeFilters = { ...filters, ...(Array.isArray(filters.promotion_ids) ? {
    promotion_ids: filters.promotion_ids.map(value => cleanPromotionId(value, clean)),
    group_id: cleanText(filters.group_id, clean),
  } : {}) };
  if (operation !== 'units') {
    const days = safeRows(daily);
    const hours = safeRows(hourly);
    const status = days.length || hours.length || Object.values(base.totals ?? {}).some(value => value !== null) ? 'results' : 'empty';
    const series = { ...base, filters:safeFilters, status, daily: days, hourly: hours };
    if (operation === 'overview') return series;
    if (!record(promotion)) throw new CdpPageError('PAGE_READ_FAILED');
    return { ...series, promotion: { ...promotion, promotion_id:cleanPromotionId(promotion.promotion_id,clean),
      goods_id:cleanText(promotion.goods_id,clean), promotion_name: cleanText(promotion.promotion_name, clean),
      goods_name: cleanText(promotion.goods_name, clean), group_price: cleanText(promotion.group_price, clean) } };
  }
  const list = safeRows(rows);
  return { ...base, filters: { ...safeFilters, search: cleanText(filters.search, clean) }, status: list.length ? 'results' : 'empty',
    rows: list.map(row => ({ ...row, promotion_id:cleanPromotionId(row.promotion_id,clean), goods_id:cleanText(row.goods_id,clean),
      promotion_name: cleanText(row.promotion_name, clean), goods_name: cleanText(row.goods_name, clean) })) };
}

export async function readPddAdsLivePromotion(probe: PageProbe, identity: PageIdentity, operation: LiveOperation, options: Options, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const management = operation === 'liveManagement';
  const href = await currentReportUrl(probe, management ? isPddAdsLiveManagement : isPddAdsLivePromotion);
  const { state, shop, account, totals, metric_columns, daily, hourly, rows, filters, shop_name, report_updated_at, ...paging } =
    await request(probe, href, operation, options, scope);
  if (shop !== scope.shop_id || account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  const {columns:safeColumns,metrics,rows:cleanRows} = liveMetricReader(metric_columns,clean);
  const cleanCodes = (value: unknown) => {
    if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
    return value.map(code => cleanCode(code,clean)).filter(code => code !== null);
  };
  const base = { ...paging, ...scope, shop_name:cleanText(shop_name, clean), report_updated_at:cleanText(report_updated_at, clean),
    timezone:'Asia/Shanghai', currency:'CNY', metric_columns:safeColumns, totals:metrics(totals) };
  if (operation === 'liveOverview') {
    const days = cleanRows(daily);
    const hours = cleanRows(hourly);
    const status = days.length || hours.length || Object.values(base.totals ?? {}).some(value => value !== null) ? 'results' : 'empty';
    return { ...base, status, daily:days, hourly:hours };
  }
  if (!record(filters)) throw new CdpPageError('PAGE_READ_FAILED');
  const list = cleanRows(rows).map(row => {
    if (management) return cleanLiveManagementSettings(row,clean);
    const result = cleanLivePromotionRow(row,clean);
    if (operation === 'liveSessions') return { ...result, report_row_id:cleanText(row.report_row_id, clean),
      session_title:cleanText(row.session_title, clean), started_at:cleanText(row.started_at, clean), ended_at:cleanText(row.ended_at, clean) };
    return { ...result, bid:cleanText(row.bid, clean), target_roi:cleanText(row.target_roi, clean), plan_strategy:cleanCode(row.plan_strategy,clean) };
  });
  const search = typeof filters.search === 'string' && filters.search.length && clean(filters.search) === filters.search ? filters.search : null;
  const pageResult = { ...base, status:list.length ? 'results' : 'empty', rows:list };
  if (management) return { ...pageResult, metric_columns:safeColumns.map(({key,label,unit}) => ({key,label,unit})),
    filters:{ ...filters, search, promotion_status_codes:cleanCodes(filters.promotion_status_codes),
      plan_strategy_codes:cleanCodes(filters.plan_strategy_codes), sort_code:cleanCode(filters.sort_code,clean) } };
  return { ...pageResult, filters:{ ...filters, search, group_id:cleanText(filters.group_id, clean), sort_code:cleanCode(filters.sort_code,clean) } };
}

export async function readPddAdsLiveManagementDetail(probe: PageProbe, identity: PageIdentity, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe,isPddAdsLiveManagement);
  const {shop,account,shop_name,promotion} = await request(probe,href,'liveManagementDetail',{},scope);
  if (shop !== scope.shop_id || account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  if (!record(promotion)) throw new CdpPageError('PAGE_READ_FAILED');
  const created_at = cleanText(promotion.created_at,clean);
  const history_created_at = cleanText(promotion.history_created_at,clean);
  return { ...scope, shop_name:cleanText(shop_name,clean),timezone:'Asia/Shanghai',currency:'CNY',
    promotion:{ ...cleanLiveManagementSettings(promotion,clean),plan_id:cleanText(promotion.plan_id,clean),
      plan_name:cleanText(promotion.plan_name,clean),created_at,history_created_at,
      inherits_previous_data:created_at && history_created_at ? created_at !== history_created_at : null,
      budget_changes_today:cleanCode(promotion.budget_changes_today,clean),
      budget_changes_remaining_today:cleanCode(promotion.budget_changes_remaining_today,clean),
      traffic_assist_status_code:cleanCode(promotion.traffic_assist_status_code,clean)} };
}

export async function readPddAdsLivePerformance(probe: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe,isPddAdsLiveManagement);
  const reply = await request(probe,href,'liveManagementPerformance',options,scope);
  if (reply.shop !== scope.shop_id || reply.account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  const {promotion_id,promotion_name,room_id,room_title} = cleanLivePromotionRow(reply,clean);
  const {columns,metrics,rows} = liveMetricReader(reply.metric_columns,clean);
  const readPeriod = (period: unknown) => {
    if (!record(period)) throw new CdpPageError('PAGE_READ_FAILED');
    const daily = rows(period.daily);
    const hourly = rows(period.hourly);
    const totals = metrics(period.totals);
    const status = daily.length || hourly.length || Object.values(totals ?? {}).some(value => value !== null) ? 'results' : 'empty';
    return { ...period,report_updated_at:cleanText(period.report_updated_at,clean),status,daily,hourly,totals };
  };
  return { ...scope,shop_name:cleanText(reply.shop_name,clean),timezone:'Asia/Shanghai',currency:'CNY',
    promotion_id,promotion_name,room_id,room_title,granularity:reply.granularity,metric_columns:columns,
    current:readPeriod(reply.current),comparison:reply.comparison === null ? null : readPeriod(reply.comparison)};
}

export async function readPddAdsLiveDetailSessions(probe: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe,isPddAdsLiveManagement);
  const reply = await request(probe,href,'liveManagementSessions',options,scope);
  if (reply.shop !== scope.shop_id || reply.account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  const {promotion_id,promotion_name,room_id,room_title} = cleanLivePromotionRow(reply,clean);
  const {columns,metrics,rows} = liveMetricReader(reply.metric_columns,clean);
  const sessions = rows(reply.rows).map(row => ({ ...row,report_row_id:cleanText(row.report_row_id,clean),
    session_title:cleanText(row.session_title,clean),started_at:cleanText(row.started_at,clean),ended_at:cleanText(row.ended_at,clean) }));
  const query = reply.query_title;
  return { ...scope,shop_name:cleanText(reply.shop_name,clean),timezone:'Asia/Shanghai',currency:'CNY',
    promotion_id,promotion_name,room_id,room_title,start_date:reply.start_date,end_date:reply.end_date,
    page:reply.page,page_size:reply.page_size,total_rows:reply.total_rows,has_next:reply.has_next,
    query_title:typeof query === 'string' && clean(query) === query ? query : null,
    status:sessions.length ? 'results' : 'empty',rows:sessions,totals:metrics(reply.totals),
    metric_columns:columns.map(({key,label,unit}) => ({key,label,unit})) };
}

export async function readPddAdsLiveDiagnosis(probe: PageProbe, identity: PageIdentity, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe,isPddAdsLiveManagement);
  const reply = await request(probe,href,'liveManagementDiagnosis',{},scope);
  if (reply.shop !== scope.shop_id || reply.account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  const {promotion_id,promotion_name,room_id,room_title} = cleanLivePromotionRow(reply,clean);
  if (!Array.isArray(reply.modules) || !reply.modules.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
  const modules = reply.modules.map(row => ({
    ...row,module_code:cleanCode(row.module_code,clean),level:cleanCode(row.level,clean),suggestion_code:cleanCode(row.suggestion_code,clean),
    suggested_level:cleanCode(row.suggested_level,clean),lower_than_peer_percent:cleanText(row.lower_than_peer_percent,clean),
    estimated_competitiveness_gain_percent:cleanText(row.estimated_competitiveness_gain_percent,clean),updated_at:cleanText(row.updated_at,clean),
    balance_notice:cleanText(row.balance_notice,clean),
  }));
  return { ...scope,shop_name:cleanText(reply.shop_name,clean),timezone:'Asia/Shanghai',
    promotion_id,promotion_name,room_id,room_title,diagnosis_date:reply.diagnosis_date,status:reply.status,modules };
}

export async function readPddAdsLiveLogs(probe: PageProbe, identity: PageIdentity, options: Options,
  clean: Clean, cleanJson: (value: unknown) => unknown) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe,isPddAdsLiveManagement);
  const reply = await request(probe,href,'liveManagementLogs',options,scope);
  if (reply.shop !== scope.shop_id || reply.account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  const {promotion_id,promotion_name,room_id,room_title} = cleanLivePromotionRow(reply,clean);
  if (!Array.isArray(reply.rows) || !reply.rows.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
  const labels = /("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")\s*[:：=]|(?:\b([\w-]+)\b|'([\w-]+)'|(密码|口令|令牌|访问令牌|密钥|访问密钥))\s*[:：=]/g;
  const credentialLabel = /(?:password|passwd|pwd|token|secret|apikey|sessionid)$/i;
  const containsCredentials = (text: string) => {
    for (const [,quoted,name,singleQuoted,localized] of text.matchAll(labels)) {
      if (localized) return true;
      const key = quoted ? JSON.parse(quoted) as string : name ?? singleQuoted;
      if (isReportCredentialField(key) || credentialLabel.test(key.replace(/[\s_-]+/g,'')) ||
          /^(?:密码|口令|令牌|访问令牌|密钥|访问密钥)$/.test(key)) return true;
    }
    return cleanJson(text) !== text;
  };
  const cleanLogText: Clean = value => {
    let text = value;
    while (!containsCredentials(text)) {
      const decoded = decodeReportTextEscapes(text);
      if (decoded === text) return value;
      text = decoded;
    }
    return '';
  };
  const rows = reply.rows.map(row => ({
    operated_at:cleanText(row.operated_at,cleanLogText),operator_name:cleanText(row.operator_name,cleanLogText),
    content:cleanText(row.content,cleanLogText),
    module_type_code:cleanCode(row.module_type_code,clean),operation_type_code:cleanCode(row.operation_type_code,clean),
  }));
  return {...scope,shop_name:cleanText(reply.shop_name,clean),promotion_id,promotion_name,room_id,room_title,timezone:'Asia/Shanghai',
    start_date:reply.start_date,end_date:reply.end_date,available_start_date:reply.available_start_date,filters:reply.filters,
    page:reply.page,page_size:reply.page_size,total_rows:reply.total_rows,total_threshold:reply.total_threshold,
    total_over_threshold:reply.total_over_threshold,lookahead_available_pages:reply.lookahead_available_pages,has_next:reply.has_next,
    status:rows.length ? 'results' : 'empty',rows};
}

async function readPddAdsLedger(probe: PageProbe, identity: PageIdentity, operation: LedgerOperation, options: Options, clean: Clean) {
  const scope = pddAdsIdentity(identity);
  const href = await currentReportUrl(probe, isPddAdsLedger);
  const { state, shop, account, shop_name, rows, ...ledger } = await request(probe, href, operation, options, scope);
  if (shop !== scope.shop_id || account !== scope.account_id) throw new CdpPageError('IDENTITY_MISMATCH');
  if (!Array.isArray(rows) || !rows.every(record)) throw new CdpPageError('PAGE_READ_FAILED');
  const context = { ...scope, shop_name: cleanText(shop_name, clean), timezone: 'Asia/Shanghai', currency: 'CNY',
    status: rows.length ? 'results' : 'empty' };
  return { context, ledger, rows };
}

const cleanLedgerFields = (entry: Dict, clean: Clean) => Object.fromEntries(Object.entries(entry)
  .map(([key, value]) => [key, typeof value === 'string' ? cleanText(value, clean) : value]));

export async function readPddAdsDailyLedger(probe: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { context, ledger: {summary, filters, ...pagination}, rows } = await readPddAdsLedger(probe, identity, 'dailyLedger', options, clean);
  if (!record(filters)) throw new CdpPageError('PAGE_READ_FAILED');
  return { ...context, ...pagination, rows: rows.map(row => cleanLedgerFields(row, clean)), filters: cleanLedgerFields(filters, clean),
    summary: record(summary) ? cleanLedgerFields(summary, clean) : null };
}

export async function readPddAdsMonthlyLedger(probe: PageProbe, identity: PageIdentity, options: Options, clean: Clean) {
  const { context, ledger, rows } = await readPddAdsLedger(probe, identity, 'monthlyLedger', options, clean);
  return { ...context, ...ledger, rows: rows.map(({ month, funds, ...amounts }) => {
    if (typeof month !== 'string' || clean(month) !== month || !Array.isArray(funds) || !funds.every(record)) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    return { month, ...cleanLedgerFields(amounts, clean), funds: funds.map(({ fund_type, ...amounts }) =>
      ({ fund_type, ...cleanLedgerFields(amounts, clean) })) };
  }) };
}

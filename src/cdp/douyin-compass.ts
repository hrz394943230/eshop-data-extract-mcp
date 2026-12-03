import { randomUUID } from 'node:crypto';
import { pageReadMarkerHeader, type PageRequestGuard } from './page-request-guard.js';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import { visibleFunctions } from './merchant-page.js';
import { evaluateUntilVerification, type PageDefinition, type PageProbe } from './page-session.js';

export const compassOrigin = 'https://compass.jinritemai.com';
const activityPath = '/screen/activity';
export const compassProductRankPaths = [
  '/shop/chance/product-rank', '/shop/chance/rank-product', '/shop/chance/merchandise-product-rank',
].flatMap(path => [path, path + '/']);
export const browserHasCompassRankingVerification = String.raw`body => [...(body?.querySelectorAll('div,p,span') ?? [])].some(node =>
  !node.closest('.ecom-table-wrapper,.timeline-mhMOQA') && !node.querySelector('.ecom-table-wrapper,.timeline-mhMOQA') &&
  /^通过安全验证后[，,]\s*可查看数据(?:[。！]|\s|$)/.test(visibleText(node, 80) ?? ''))`;
const activityPaths = [activityPath, activityPath + '/'];
const shopHomePaths = ['/shop', '/shop/'];
const trafficPaths = ['/shop/commodity/traffic-analysis', '/shop/commodity/traffic-analysis/'];
const productPaths = ['/shop/commodity/product-list', '/shop/commodity/product-list/'];
const productDetailPaths = ['/shop/product-detail', '/shop/product-detail/'];
const livePaths = ['/shop/live-overview', '/shop/live-overview/'];
const videoPaths = { self: ['/shop/video/self', '/shop/video/self/'], partner: ['/shop/video/cooperate', '/shop/video/cooperate/'] } as const;
const allVideoPaths = [...videoPaths.self, ...videoPaths.partner];
const sessionPaths = [...activityPaths, ...compassProductRankPaths, ...shopHomePaths, ...trafficPaths, ...productPaths,
  ...productDetailPaths, ...livePaths, ...allVideoPaths];
export const compassApiEntryUrls = [shopHomePaths[0], activityPaths[0], trafficPaths[0], productPaths[0],
  productDetailPaths[0], livePaths[0], videoPaths.self[0], videoPaths.partner[0]].map(path => compassOrigin + path);

export const isCompassActivityPage = (url: URL) => url.origin === compassOrigin && activityPaths.includes(url.pathname);
export const isCompassProductRankPage = (url: URL) => url.origin === compassOrigin && compassProductRankPaths.includes(url.pathname);
export const isCompassShopHomePage = (url: URL) => url.origin === compassOrigin && shopHomePaths.includes(url.pathname);
export const isCompassProductTrafficPage = (url: URL) => url.origin === compassOrigin && trafficPaths.includes(url.pathname);
export const isCompassProductListPage = (url: URL) => url.origin === compassOrigin && productPaths.includes(url.pathname);
export const isCompassProductDetailPage = (url: URL) => url.origin === compassOrigin && productDetailPaths.includes(url.pathname);
export const isCompassLiveOverviewPage = (url: URL) => url.origin === compassOrigin && livePaths.includes(url.pathname);
export function isCompassVideoListPage(url: URL, view: keyof typeof videoPaths) {
  return url.origin === compassOrigin && videoPaths[view].some(path => path === url.pathname);
}
const routes = {
  account: '/ecomauth/loginv1/get_account_info',
  shop: '/compass_api/shop/mall/common/shop_info_v2',
  directory: '/compass_api/config_center/activity_list',
  activity: '/compass_api/config_center/screen_activity_info',
  overview: '/compass_api/shop/mall/activity_screen/core_index',
  reportDates: '/compass_api/config_center/data_range_v2',
  shopTransactions: '/compass_api/shop/common/homepage/core_index_v2',
  shopTransactionsV3: '/compass_api/shop/common/homepage/core_index_v3',
  reportIndicators: '/compass_api/config_center/shop/index_config',
  trafficOverview: '/compass_api/shop/product/product_flow_analysis/flow_overview_card',
  trafficTrend: '/compass_api/shop/product/product_flow_analysis/flow_overview_trend',
  trafficSourceFunnel: '/compass_api/shop/product/product_flow_analysis/flow_source_funnel',
  trafficSourceDetail: '/compass_api/shop/product/product_flow_analysis/flow_source_detail_v2',
  trafficLossSummary: '/compass_api/shop/product/product_flow_analysis/flow_loss_card',
  trafficLossCategories: '/compass_api/shop/product/product_flow_analysis/flow_loss_category',
  trafficLossProducts: '/compass_api/shop/product/product_flow_analysis/flow_loss_product_list',
  trafficConversionFilters: '/compass_api/shop/product/product_flow_analysis/flow_conversion_drill_down_sug',
  trafficConversionProducts: '/compass_api/shop/product/product_flow_analysis/flow_conversion_product_list_v2',
  productMetricConfig: '/compass_api/config_center/shop/metric_config',
  productList: '/compass_api/shop/product/product/product_list',
  productBase: '/compass_api/shop/product/product_detail/base_info',
  productCore: '/compass_api/shop/product/product_detail/core_data/index_data',
  productSalesBreakdown: '/compass_api/shop/product/product_detail/core_data/sku',
  productSkuTrend: '/compass_api/shop/product/product_detail/core_data/sku_trend',
  liveCurrent: '/compass_api/shop/live/live_list/realtime',
  liveRecent: '/compass_api/shop/live/live_overview/last_live_room',
  liveAuthors: '/compass_api/shop/live/live_overview/author_list_v2',
  liveOverview: '/compass_api/shop/live/live_overview/core_index',
  liveOverviewTrend: '/compass_api/shop/live/live_overview/core_index_trend',
  liveAccountDistribution: '/compass_api/shop/live/live_overview/account_distribution',
  liveRoomReports: '/compass_api/shop/live/live_overview/live_room_detail_v2',
  videoList: '/compass_api/shop/video/overview/video_list',
};
const routeScopes = {
  account: sessionPaths, shop: sessionPaths,
  directory: activityPaths, activity: activityPaths, overview: activityPaths,
  reportDates: [...shopHomePaths, ...trafficPaths, ...productPaths, ...productDetailPaths, ...livePaths, ...allVideoPaths],
  shopTransactions: shopHomePaths, shopTransactionsV3: shopHomePaths,
  reportIndicators: [...shopHomePaths, ...trafficPaths, ...livePaths, ...allVideoPaths, ...productDetailPaths],
  trafficOverview: trafficPaths, trafficTrend: trafficPaths,
  trafficSourceFunnel: trafficPaths, trafficSourceDetail: trafficPaths,
  trafficLossSummary: trafficPaths, trafficLossCategories: trafficPaths, trafficLossProducts: trafficPaths,
  trafficConversionFilters: trafficPaths, trafficConversionProducts: trafficPaths,
  productMetricConfig: [...productPaths, ...productDetailPaths], productList: productPaths,
  productBase: productDetailPaths, productCore: productDetailPaths, productSalesBreakdown: productDetailPaths, productSkuTrend: productDetailPaths,
  liveCurrent: livePaths, liveRecent: livePaths, liveAuthors: livePaths, liveOverview: livePaths, liveOverviewTrend: livePaths,
  liveAccountDistribution: livePaths, liveRoomReports: livePaths,
  videoList: allVideoPaths,
};
export const compassMerchantCookieUrls = [...sessionPaths, ...Object.values(routes)].map(path => compassOrigin + path);
export const compassMerchantIdentityCookieUrls = [routes.account, routes.shop].map(path => compassOrigin + path);

export const compassIdentifier = /^[1-9]\d{0,31}$/;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function identifier(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && compassIdentifier.test(value) ? value : undefined;
}

const reportRoutes = ['reportDates', 'shopTransactions', 'shopTransactionsV3', 'reportIndicators', 'trafficOverview',
  'trafficTrend', 'trafficSourceFunnel', 'trafficSourceDetail', 'trafficLossSummary', 'trafficLossCategories',
  'trafficLossProducts', 'trafficConversionFilters', 'trafficConversionProducts', 'productMetricConfig', 'productList', 'liveCurrent',
  'liveRecent', 'liveAuthors', 'liveOverview', 'liveOverviewTrend', 'liveAccountDistribution', 'liveRoomReports', 'videoList', 'productBase', 'productCore',
  'productSalesBreakdown', 'productSkuTrend'] as const;
type BusinessRoute = typeof reportRoutes[number];
const businessRoutes: ReadonlySet<keyof typeof routes> = new Set(reportRoutes);
const longIdFields = ['account_id', 'shop_id', 'activity_id', 'product_id', 'category_id', 'author_id', 'live_room_id', 'video_id', 'sku_id', 'channel_id'];

const classifyCompassResponse: PageRequestGuard['classifyResponse'] = value => {
  const envelope = object(value);
  const packets = [envelope, object(envelope?.data)];
  if (packets.some(packet => packet?.verify_center_decision_conf || packet?.verify_center_secondary_decision_conf ||
      String(packet?.error_code) === '2046') || String(envelope?.st) === '600005') return 'PLATFORM_VERIFICATION';
  if (envelope?.code === '10001010A') return 'PLATFORM_RISK_CONTROL';
  const status = String(envelope?.st);
  if (['10005', '62110005'].includes(status)) return 'AUTH_EXPIRED';
  if (['10012', '600004'].includes(status)) return 'PERMISSION_DENIED';
  if (['10017', '10018'].includes(status)) return 'AUTH_UNVERIFIED';
};

async function get(page: PageProbe, route: keyof typeof routes, query: Record<string, string> = {}) {
  const url = new URL(routes[route], compassOrigin);
  url.search = new URLSearchParams(query).toString();
  const native = businessRoutes.has(route);
  const marker = randomUUID();
  const headers = native ? { 'Agw-Js-Conv': 'str', 'x-e2e-platform': 'compass', [pageReadMarkerHeader]: marker } :
    route === 'account' ? { 'Agw-Js-Conv': 'str' } : {};
  const identityField = route === 'account' ? 'account_id' : route === 'shop' ? 'shop_id' : undefined;
  const allowedPaths = routeScopes[route];
  const result = object(await page.evaluate(`(async () => {
    ${visibleFunctions}
    if (location.origin !== ${JSON.stringify(compassOrigin)} ||
        !${JSON.stringify(allowedPaths)}.includes(location.pathname)) {
      return { outsidePage: true };
    }
    const verifyRanking = ${browserHasCompassRankingVerification};
    const inRanking = ${JSON.stringify(compassProductRankPaths)}.includes(location.pathname);
    const verification = () => ${browserHasVerificationNotice} ||
      (inRanking && [...document.querySelectorAll('.card-iHMCKJ .rankContent-tmzPMF')].some(verifyRanking));
    if (verification()) return { verification: true };
    const response = await fetch(${JSON.stringify(url.href)}, {
      credentials: 'same-origin', redirect: 'manual', cache: 'no-store', headers: ${JSON.stringify(headers)},
    });
    if (verification()) return { verification: true };
    if (response.type === 'opaqueredirect') return { opaqueRedirect: true };
    const idFields = ${JSON.stringify(longIdFields)};
    const payload = await response.text().then(raw => JSON.parse(raw, (key, value, context) => {
      if (typeof value !== 'number' || !idFields.includes(key)) return value;
      const token = context?.source;
      if (key === 'category_id' && token === '0') return token;
      return typeof token === 'string' && /^[1-9]\\d{0,31}$/.test(token) ? token : null;
    })).catch(() => null);
    const hasVerificationPayload = ${browserHasVerificationPayload};
    if (verification() || hasVerificationPayload(payload) || String(payload?.st) === '600005') return { verification: true };
    if (!response.ok) return { httpStatus: response.status };
    const identityField = ${JSON.stringify(identityField ?? null)};
    const identity = identityField && payload?.data?.[identityField];
    const envelope = identityField && payload ? { st: typeof payload.st === 'number' || typeof payload.st === 'string' ? payload.st : null,
      data: { [identityField]: typeof identity === 'number' || typeof identity === 'string' ? identity : null } } : payload;
    return { envelope };
  })()`, native ? 'main' : 'isolated', ['trafficTrend', 'trafficSourceDetail', 'trafficLossProducts', 'trafficConversionProducts', 'productList',
    'videoList', 'liveOverviewTrend', 'liveRoomReports', 'productSalesBreakdown', 'productSkuTrend'].includes(route)
    ? 400_000 : undefined, isBrowserVerificationResult, isBrowserOpaqueRedirect, undefined, native ? {
      urls: [url.origin + url.pathname], method: 'GET', marker, checkInitiator: true, query,
      // Only keys observed on the official page are allowed; no authentication values are copied or constructed.
      optionalQueryKeys: ['_lid', 'verifyFp', 'fp', 'msToken', 'a_bogus'],
      classifyResponse: classifyCompassResponse,
      expectedResponses(value) {
        const result = object(value);
        return result && !result.outsidePage && !result.verification ? 1 : undefined;
      },
    } : undefined));
  const envelope = object(result?.envelope);
  if (result?.outsidePage) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (envelope?.code === '10001010A') throw new CdpPageError('PLATFORM_RISK_CONTROL');
  const status = typeof envelope?.st === 'string' && /^\d+$/.test(envelope.st) ? Number(envelope.st) : envelope?.st;
  if (result?.httpStatus === 401 || status === 10005 || status === 62110005) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  if (result?.httpStatus === 403 || status === 10012 || status === 600004) throw new CdpPageError('PERMISSION_DENIED');
  if (status === 100011) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (status === 10017 || status === 10018) throw new CdpPageError('AUTH_UNVERIFIED');
  if (status !== 0 || !envelope) throw new CdpPageError('PAGE_READ_FAILED');
  return envelope;
}

export function readCompassBusinessReport(page: PageProbe, route: BusinessRoute, query: Record<string, string>) {
  return get(page, route, query);
}

export function compassPageDefinition(definition: PageDefinition): PageDefinition {
  const identify = async (page: PageProbe) => {
    const pathname = await page.evaluate('location.pathname');
    if (typeof pathname !== 'string' || !sessionPaths.includes(pathname)) throw new CdpPageError('PAGE_UNSUPPORTED');
    const accountId = identifier(object((await get(page, 'account', { login_source: 'compass' })).data)?.account_id);
    if (!accountId) throw new CdpPageError('AUTH_UNVERIFIED');
    const storeId = identifier(object((await get(page, 'shop')).data)?.shop_id);
    if (!storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    if (storeId !== accountId) throw new CdpPageError('IDENTITY_MISMATCH');
    return { accountId, storeId };
  };
  return {
    ...definition,
    classify(url) {
      const state = definition.classify(url);
      if (state !== 'supported') return state;
      return url.origin === compassOrigin && sessionPaths.includes(url.pathname) ? 'supported' : undefined;
    },
    async prepare(page) {
      try { await identify(page); }
      catch (error) {
        if (!(error instanceof CdpPageError) || !['AUTH_UNVERIFIED', 'AUTH_EXPIRED'].includes(error.code)) throw error;
        // The official page may still be completing SSO after document load.
        // Observe its callback once; never construct or replay an SSO ticket.
        const finished = await evaluateUntilVerification(page, compassSsoReadyExpression, 'main', 1024);
        if (finished !== true) throw error;
        // readManagedSessionPage independently verifies the resulting native identity.
      }
    },
    acceptsImplicitTab(url) {
      const state = definition.classify(url);
      return sessionPaths.includes(url.pathname) || state === 'login' || state === 'verification';
    },
    identify,
  };
}

export const compassSsoReadyExpression = `new Promise(resolve => {
  let observer;
  let timer;
  const finish = value => { observer?.disconnect(); clearTimeout(timer); readSignal.removeEventListener('abort', aborted); resolve(value); };
  const aborted = () => finish(false);
  const completed = entries => entries.some(entry => {
    try { const url = new URL(entry.name); return url.origin === 'https://compass.jinritemai.com' &&
      url.pathname === '/ecomauth/loginv1/callback' && entry.responseStatus >= 200 && entry.responseStatus < 300; }
    catch { return false; }
  });
  if (readSignal.aborted) return finish(false);
  readSignal.addEventListener('abort', aborted, { once: true });
  observer = new PerformanceObserver(list => { if (completed(list.getEntries())) finish(true); });
  observer.observe({ type: 'resource', buffered: true });
  timer = setTimeout(() => finish(false), 12000);
  if (completed(performance.getEntriesByType('resource'))) finish(true);
})`;

const phases = { 10: 'not_started', 30: 'ongoing', 31: 'awaiting_data', 40: 'ended' } as const;
type PhaseCode = keyof typeof phases;
type CleanText = (text: string) => string;

function unsignedInteger(value: unknown, clean: CleanText): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 && clean(String(value)) === String(value) &&
    clean(String(number)) === String(number) ? number : null;
}

function timestamp(value: unknown, clean: CleanText): string | null {
  const seconds = unsignedInteger(value, clean);
  if (seconds === null || seconds === 0 || seconds > 253402300799) return null;
  const iso = new Date(seconds * 1000).toISOString();
  return clean(iso) === iso ? iso : null;
}

function activity(data: unknown, clean: CleanText) {
  const row = object(data);
  const id = identifier(row?.activity_id);
  if (!id || clean(id) !== id) throw new CdpPageError('PAGE_READ_FAILED');
  const name = typeof row?.activity_name === 'string' ? clean(row.activity_name.trim()) : '';
  const start = timestamp(row?.start_date, clean);
  const end = timestamp(row?.end_date, clean);
  if (start && end && start > end) throw new CdpPageError('PAGE_READ_FAILED');
  return { activity_id: id, activity_name: name && name.length <= 240 ? name : null, start_at: start, end_at: end };
}

export async function readCompassActivities(page: PageProbe, clean: CleanText) {
  const { data } = await get(page, 'directory', { scene_id: '101' });
  if (data === null) return [];
  if (!Array.isArray(data)) throw new CdpPageError('PAGE_READ_FAILED');
  if (data.length > 200) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const activities = data.map(row => activity(row, clean));
  if (new Set(activities.map(row => row.activity_id)).size !== activities.length) throw new CdpPageError('PAGE_READ_FAILED');
  return activities;
}

export async function readCompassActivityOverview(page: PageProbe, activityId: string, shopId: string, clean: CleanText) {
  function verifyScope(scope: Record<string, unknown>) {
    if ((Object.hasOwn(scope, 'shop_id') && identifier(scope.shop_id) !== shopId) ||
        (Object.hasOwn(scope, 'activity_id') && identifier(scope.activity_id) !== activityId)) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
  }
  const details = await get(page, 'activity', { activity_id: activityId, data_type: 'shop_activity_screen' });
  verifyScope(details);
  const { data } = details;
  if (data === null) throw new CdpPageError('REPORT_FILTER_INVALID');
  const activityData = object(data);
  if (!activityData) throw new CdpPageError('PAGE_READ_FAILED');
  verifyScope(activityData);
  const metadata = activity(activityData, clean);
  const phaseCode = activityData.logic_status;
  if (typeof phaseCode !== 'number' || !Object.hasOwn(phases, phaseCode)) throw new CdpPageError('PAGE_READ_FAILED');
  const phase = phases[phaseCode as PhaseCode];
  if (phase === 'not_started') {
    return { ...metadata, phase, status: 'not_started' as const, updated_at: null, metrics: null };
  }

  const result = await get(page, 'overview', { activity_id: activityId, activity_status: String(phaseCode), version: '20250731' });
  verifyScope(result);
  const extra = object(result.extra);
  if (extra) verifyScope(extra);
  if (result.data !== null && !Array.isArray(result.data)) throw new CdpPageError('PAGE_READ_FAILED');
  const rows = result.data ?? [];
  const [payment, traffic] = rows.slice(0, 2).map(row => {
    if (row === null) return undefined;
    const group = object(row);
    if (!group) throw new CdpPageError('PAGE_READ_FAILED');
    verifyScope(group);
    return object(group.metrics);
  });
  const metric = (group: typeof payment, name: string) => unsignedInteger(object(group?.[name])?.value, clean);
  const metrics = {
    paid_amount_fen: metric(payment, phase === 'ended' ? 'pay_amt' : 'gmv'),
    exposed_users: metric(traffic, 'product_show_ucnt'),
    paid_orders: metric(traffic, 'pay_cnt'),
  };
  const hasMetrics = Object.values(metrics).some(value => value !== null);
  return { ...metadata, phase, status: hasMetrics ? 'results' as const : 'empty' as const,
    updated_at: timestamp(extra?.update_time_sec, clean), metrics: hasMetrics ? metrics : null };
}

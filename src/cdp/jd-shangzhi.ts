import { storedAccountIdPattern } from '../cookie/types.js';
import { shangzhiDetailSelection } from './jd-shangzhi-detail-selection.js';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageDefinition, type PageIdentity, type PageProbe } from './page-session.js';
import { isReportCredentialField } from './report-sanitizer.js';

export const shangzhiOrigin = 'https://jdsz.jd.com';
const gateway = 'https://szgateway.jd.com';
const flowPath = '/szweb/view/flow/flow-summary.html';
const sourcePath = '/szweb/view/view-source/view-flow.html';
const detailPath = '/szweb/view/view-source/view-flow-detail.html';
const promotionPath = '/szweb/view/market/promotion-screen.html';
const tradePath = '/szweb/view/tradeAnalysis/tradeSummary.html';
const paths = {
  identity: '/api/common/getUserIdentities.ajax',
  overview: '/api/lowcode/flowSummary/getCoreSummary.ajax',
  trend: '/api/lowcode/flowSummary/getCoreTrend.ajax',
  sourceTable: '/api/lowcode/flowSource/sourceTable/table.ajax',
  sourceTrend: '/api/lowcode/flowSource/detail/trend.ajax',
  materialTable: '/api/lowcode/flowSource/material/queryMaterialTable.ajax',
  materialTrend: '/api/lowcode/flowSource/material/queryMaterialTrend.ajax',
  detailRows: '/api/lowcode/flowSource/detail/flowDetail.ajax',
  detailProducts: '/api/lowcode/flowSource/detail/productExpress.ajax',
  materialProducts: '/api/lowcode/flowSource/materilalDetail/productExpress.ajax',
  promotionList: '/api/lowcode/common/getOpenPromotionList.ajax',
  promotionOverview: '/api/lowcode/promotionScreen/getSummaryData.ajax',
  promotionTrend: '/api/lowcode/promotionScreen/getTrendData.ajax',
  tradeOverview: '/api/lowcode/tradeSummary/summary/getSummary.ajax',
  tradeTrend: '/api/lowcode/tradeSummary/summary/getTrend.ajax',
} as const;
export const shangzhiCookieUrls = Object.values(paths).map(path => gateway + path);
const roles = { pop: '1', zy: '2', brand: '3', supplier: '4', agent: '5', '7fresh': '7' } as const;
type Role = keyof typeof roles;
export const shangzhiRoles = Object.keys(roles) as Role[];

const metrics = [
  ['shop_visitors', '店铺访客数', 'people', 'jdr_sch_traffic_enter_shop__browse_page_cnt_shop_last_src'],
  ['shop_views', '店铺浏览量', 'times', 'jdr_sch_traffic_enter_shop__browse_page_qtty_shop_last_src'],
  ['shop_average_stay', '店铺平均停留时长', 'platform_duration', 'fo_jdr_sch_traffic_enter_shop__browse_page_avg_duration_shop_last_src', true],
  ['product_visitors', '商品访客数', 'people', 'jdr_sch_traffic_brow_sku__page_cnt_traffic_plat_item_di_sz_bsg'],
  ['product_views', '商品浏览量', 'times', 'jdr_sch_traffic_brow_sku__page_qtty_traffic_plat_item_di_sz_bsg'],
  ['product_views_per_visitor', '商品人均浏览量', 'times_per_person', 'fo_jdr_sch_fo_flow_item_detail_view_pv_per_uv'],
  ['product_average_stay', '商品平均停留时长', 'platform_duration', 'fo_jdr_sch_fo_fsd_flow_item_detail_view_avg_stay_duration_per', true],
  ['product_impressions', '商品曝光次数', 'times', 'jdr_sch_traffic_exposure_event_qtty_sz_exposure_base', true],
  ['product_exposed_people', '商品曝光人数', 'people', 'jdr_sch_traffic_exposure_event_dis_qtty_sz_exposure_base', true],
  ['cart_customers', '加购客户数', 'people', 'jdr_sch_sku_add_cart_sku_user_qtty_product_user_cart_add_minus_sz_bsg_shoppingcart@increase'],
  ['cart_conversion', '加购转化率', 'ratio', 'fo_jdr_sch_add_cart_user_uv_rate@increase'],
  ['cart_amount', '加购金额', 'CNY', 'jdr_sch_sku_add_cart_sku_sku_amt_shopping_cart', true],
  ['transaction_amount', '成交金额', 'CNY', 'jdr_sch_trade_deal_ord_ord_amt_sz_trade_deal_snapshot'],
  ['transaction_customers', '成交客户数', 'people', 'jdr_sch_user_deal_ord_user_cnt_sz_user_deal_snapshot'],
  ['transaction_units', '成交商品件数', 'items', 'jdr_sch_trade_deal_ord_sku_qtty_sz_trade_deal_snapshot'],
  ['transaction_orders', '成交单量', 'orders', 'jdr_sch_trade_deal_ord_ord_qtty_sz_trade_deal_snapshot'],
  ['transaction_conversion', '成交转化率', 'ratio', 'fo_jdr_sch_industry_deal_rate'],
  ['transaction_amount_per_customer', '客单价', 'CNY_per_person', 'fo_jdr_sch_trade_deal_ord_amt_user_sz_trade_deal_snapshot'],
  ['visitor_value', 'UV价值', 'CNY_per_person', 'fo_jdr_sch_uv_value_sz'],
] as const;
export const shangzhiMetricCodes = metrics.map(([code]) => code);
export const shangzhiMetricUnits = ['people', 'times', 'platform_duration', 'times_per_person', 'ratio', 'CNY', 'items', 'orders', 'CNY_per_person'] as const;
const tradeMetrics = [
  ...metrics.filter(([code]) => code.startsWith('transaction_') || code === 'product_visitors' || code === 'shop_visitors'),
  ['store_transaction_conversion', '店铺成交转化率', 'ratio', 'fo_jdr_sch_shop_deal_rate'],
  ['refund_orders', '退款单量', 'orders', 'fo_jdr_sch_trade_cancel_refund_ord_qtty'],
] as const;
export const shangzhiTradeMetricCodes = tradeMetrics.map(([code]) => code);
const promotionMetrics = [
  ['transaction_amount', '成交金额', 'CNY', 'DealAmt'],
  ['transaction_units', '成交商品件数', 'items', 'DealProNum'],
  ['transaction_orders', '成交单量', 'orders', 'DealNum'],
  ['transaction_customers', '成交客户数', 'people', 'DealUser'],
  ['transaction_conversion', '成交转化率', 'ratio', 'DealRate'],
  ['visitors', '访客数', 'people', 'UV'],
  ['views', '浏览量', 'times', 'PV'],
  ['transaction_amount_per_customer', '成交客单价', 'CNY_per_person', 'DealPriceAvg'],
] as const;
export const shangzhiPromotionMetricCodes = promotionMetrics.map(([code]) => code);
const periodFields = ['dateType', 'startDate', 'endDate', 'compareType', 'compareStartDate', 'compareEndDate', 'interval'] as const;
const maxResult = 2_000_000;
const filterName = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
type Dict = Record<string, unknown>;
type FilterScalar = string | boolean | null;
type FilterValue = FilterScalar | FilterScalar[];
type Route = keyof typeof paths;
const reportPages = { flowSummary: flowPath, flowSource: sourcePath, flowDetail: detailPath, promotionScreen: promotionPath,
  tradeSummary: tradePath } as const;
type ShangzhiPage = keyof typeof reportPages;
const identityRoutes: Record<ShangzhiPage, readonly Route[]> = {
  flowSummary: ['identity', 'overview', 'trend'],
  flowSource: ['identity', 'sourceTable', 'sourceTrend', 'materialTable', 'materialTrend'],
  flowDetail: ['identity', 'detailRows', 'detailProducts', 'materialProducts'],
  promotionScreen: ['identity', 'promotionList', 'promotionOverview', 'promotionTrend'],
  tradeSummary: ['identity', 'tradeOverview', 'tradeTrend'],
};
export const sourceHierarchy = [1, 2, 3, 4].map(level => `jdr_sch_traffic_cha_last_field_src_rmad_sz_${level}`);
export const sourceMaterial = 'jdr_sch_flow_material_gy';
export type SourceMode = 'last_field' | 'material';
type SourceMetric = { field: string; compare: string; compareValue: string; historical?: boolean };
type SourceSelection = { operation: 'catalog' | 'table' | 'trend'; view: SourceMode; source: string[]; metrics: SourceMetric[]; selected?: string[] };
export type DetailSelection = { operation: 'context' | 'source' | 'products'; view: SourceMode;
  group?: 'spu' | 'sku'; spuId?: string; metrics: Array<SourceMetric & { code: string }> };
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dict : undefined;
const identifier = (value: unknown) => typeof value === 'string' && storedAccountIdPattern.test(value) && value !== '0' ? value : undefined;

async function gatewayScope(page: PageProbe, route: Route, menu: ShangzhiPage) {
  const urls = (route === 'identity' ? identityRoutes[menu] : [route]).map(key => gateway + paths[key]);
  const scopes = await Promise.all([page.readCookies([]), ...urls.map(url => page.readCookies([url], false))]);
  const names = ['sf', 'bs', 'pin'] as const;
  const bindings = scopes.map(entries => Object.fromEntries(names.map(name => {
    try {
      const values = new Set(entries.filter(entry => entry.name === name).map(entry => decodeURIComponent(entry.value)));
      if (values.size <= 1) return [name, [...values][0] || null];
    } catch { /* An invalid encoded role cookie cannot identify a scope. */ }
    throw new CdpPageError('IDENTITY_MISMATCH');
  })));
  const scope = bindings[0];
  if (bindings.some(item => names.some(name => item[name] !== scope[name]))) throw new CdpPageError('IDENTITY_MISMATCH');
  return scope;
}

export function isShangzhiFlow(url: URL) {
  return url.origin === shangzhiOrigin && url.pathname === flowPath && !url.hash;
}

export function isShangzhiSource(url: URL) {
  return url.origin === shangzhiOrigin && url.pathname === sourcePath && !url.hash;
}

export function isShangzhiSourceDetail(url: URL) {
  return url.origin === shangzhiOrigin && url.pathname === detailPath && !url.hash;
}

export function isShangzhiPromotion(url: URL) {
  return url.origin === shangzhiOrigin && url.pathname === promotionPath && !url.hash;
}

export function isShangzhiTrade(url: URL) {
  return url.origin === shangzhiOrigin && url.pathname === tradePath && !url.hash;
}

function reportMenu(url: URL): ShangzhiPage | undefined {
  if (url.origin !== shangzhiOrigin || url.hash) return;
  return (Object.keys(reportPages) as ShangzhiPage[]).find(menu => reportPages[menu] === url.pathname);
}

export function shangzhiPageDefinition(base: PageDefinition): PageDefinition {
  return {
    classify(url) {
      if (url.origin === 'https://passport.jd.com' && !url.username && !url.password &&
          /^\/(?:captcha|verify|verification)(?:[/.]|$)/i.test(url.pathname)) return 'verification';
      if (url.origin === 'https://passport.jd.com' && url.pathname === '/new/login.aspx' && !url.username && !url.password) {
        const returns = url.searchParams.getAll('ReturnUrl');
        try { if (returns.length === 1 && reportMenu(new URL(returns[0]))) return 'login'; }
        catch { /* An invalid return URL does not identify a merchant page. */ }
      }
      const state = base.classify(url);
      if (url.origin !== shangzhiOrigin || state !== 'supported') return state;
      if (url.pathname === '/szweb/view/tmpLogin.html') return 'login';
      if (url.pathname.startsWith('/szweb/view/noAuth/')) return 'permission';
      return reportMenu(url) ? state : undefined;
    },
    async identify(page) {
      const href = await page.evaluate('location.href');
      const menu = typeof href === 'string' ? reportMenu(new URL(href)) : undefined;
      if (!menu) return base.identify(page);
      const result = await request(page, 'identity', menu);
      const selected = object(result.identity);
      const accountId = identifier(selected?.pin);
      const role = shangzhiRoles.find(role => role === selected?.kind);
      const businessId = identifier(selected?.business);
      const storeId = identifier(selected?.shop);
      if (!accountId || !role || (selected?.business != null && !businessId) || (selected?.shop != null && !storeId) ||
          ((role === 'pop' || role === 'zy') && !storeId)) throw new CdpPageError('AUTH_UNVERIFIED');
      return { accountId, storeId, businessId, authorizationScope: role };
    },
  };
}

async function request(page: PageProbe, route: Route, menu: ShangzhiPage = 'flowSummary', source?: SourceSelection, detail?: DetailSelection) {
  const gatewayCookies = await gatewayScope(page, route, menu);
  const trade = route === 'tradeOverview' || route === 'tradeTrend';
  const promotion = route === 'promotionOverview' || route === 'promotionTrend';
  const fields = (source ?? detail)?.metrics.flatMap(metric => [metric.field, metric.compare, metric.compareValue]) ??
    (promotion ? promotionMetrics.map(([, , , key]) => key) :
      (trade ? tradeMetrics : metrics).flatMap(([, , , key]) => [key, key + '##compareValue', key + '##compare']));
  const resultLimit = detail ? MAX_BOUNDED_RESULT_CHARS : maxResult;
  const result = object(await page.evaluate(String.raw`(async () => {
    const route = ${JSON.stringify(route)};
    const menu = ${JSON.stringify(menu === 'flowDetail' ? 'flowSource' : menu)};
    const source = ${JSON.stringify(source ?? null)};
    const detail = ${JSON.stringify(detail ?? null)};
    const trade = ${trade};
    const promotion = ${promotion};
    if (location.origin !== ${JSON.stringify(shangzhiOrigin)} ||
        location.pathname !== ${JSON.stringify(reportPages[menu])} || location.hash) {
      return { state: 'unsupported' };
    }
    const verification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    if (verification()) return { verification: true };
    const path = ${JSON.stringify(paths[route])};
    const expected = ${JSON.stringify(gateway + paths[route])};
    const roles = ${JSON.stringify(roles)};
    const gatewayCookies = ${JSON.stringify(gatewayCookies)};
    const metrics = new Set(${JSON.stringify(fields)});
    const hierarchy = ${JSON.stringify(sourceHierarchy)};
    const material = ${JSON.stringify(sourceMaterial)};
    const info = window.fusionGlobalInfo;
    const value = field => typeof field === 'string' && field.trim() ? field :
      typeof field === 'number' && Number.isSafeInteger(field) ? String(field) : null;
    function cookie(name) {
      const matches = document.cookie.split(/;\s*/).filter(pair => pair.startsWith(name + '='));
      if (matches.length > 1) return false;
      return matches.length ? decodeURIComponent(matches[0].slice(name.length + 1)) : null;
    }
    const record = entry => entry && typeof entry === 'object' && !Array.isArray(entry);
    const scopeNames = { pin: 'pin', bizId: 'business', shopId: 'shop', userIdentityType: 'kind' };
    const scopeFields = Object.keys(scopeNames);
    function scope(row) {
      const business = value(row?.bizId);
      const shop = value(row?.shopId);
      return { pin: value(row?.pin), kind: value(row?.userIdentityType), business: business === '0' ? null : business,
        shop: shop === '0' ? null : shop };
    }
    function sameScope(entry, selectedScope) {
      const actual = scope(entry);
      const expected = { ...selectedScope.current, shop: selectedScope.shop };
      return !entry || scopeFields.every(key => !Object.hasOwn(entry, key) || actual[scopeNames[key]] === expected[scopeNames[key]]);
    }
    function selected() {
      if (window.fusionGlobalInfo !== info || info?.menuCode !== menu || ![true, 1, '1'].includes(info?.activeLeftMenuItem?.auth) ||
          typeof info.getCurrentIdentity !== 'function') return null;
      const current = scope(info.currentIdentify);
      const role = current.kind;
      const sf = cookie('sf');
      const bs = cookie('bs');
      const bsChild = cookie('bs_child');
      const visiblePin = cookie('pin');
      // The page's client can restore missing role cookies. Inspect only an already-selected identity.
      if (!current.pin || !Object.hasOwn(roles, role) || sf !== roles[role] || bs === false ||
          bsChild === false || (!bs && bsChild)) return null;
      if (sf !== gatewayCookies.sf || (bs || null) !== gatewayCookies.bs || visiblePin === false ||
          (visiblePin !== null && visiblePin !== gatewayCookies.pin)) return { mismatch: true };
      const boundStore = info.getCurrentIdentity()?.isZyPpzh === true;
      const namesBoundStore = ['brand', 'supplier', 'agent'].includes(role) && Boolean(bs);
      if (boundStore !== namesBoundStore) return null;
      return { current, shop: boundStore ? bs : current.shop, boundStore };
    }
    function reportState() {
      const roots = document.querySelectorAll('#root');
      if (roots.length !== 1) return null;
      const keys = Object.keys(roots[0]).filter(key => key.startsWith('__reactContainer$'));
      const root = keys.length === 1 ? roots[0][keys[0]]?.stateNode?.current : null;
      // The shipped report pages pass their Redux store to the root provider.
      const store = root?.child?.memoizedProps?.store;
      return typeof store?.getState === 'function' ? store.getState() : null;
    }
    function flowCatalog(tree) {
      if (!Array.isArray(tree) || tree.length === 0) return null;
      const nodes = [];
      function append(list, parents) {
        for (const item of list) {
          if (item?.label === '不展开') continue;
          const id = value(item?.value ?? item?.id);
          const name = value(item?.label ?? item?.name);
          if (!id || nodes.length >= 5000) throw new Error('Invalid source catalog');
          const path = [...parents, id];
          const children = path.length < hierarchy.length && Array.isArray(item.child) ? item.child : [];
          nodes.push({ path, name, has_children: children.some(child => child?.label !== '不展开') });
          append(children, path);
        }
      }
      append(tree, []);
      return nodes;
    }
    ${detail ? shangzhiDetailSelection : ''}
    const dateFields = ${JSON.stringify(periodFields)};
    const rangeIdentifier = ${storedAccountIdPattern};
    function reportFilters(header) {
      const scalar = entry => entry === null || typeof entry === 'boolean' || typeof entry === 'string' || Number.isSafeInteger(entry);
      const entries = Object.entries(header).filter(([, entry]) => entry !== undefined);
      if (entries.some(([key, entry]) => !${filterName}.test(key) ||
          /(?:token|cookie|session|password|csrf|authorization|credential|secret)|^(?:uuid|user-mup|user-mnp)$/i.test(key) ||
          !(scalar(entry) || (Array.isArray(entry) && entry.every(scalar))))) return null;
      const normalize = entry => typeof entry === 'number' ? String(entry) : entry;
      return Object.fromEntries(entries.map(([key, entry]) => [key, Array.isArray(entry) ? entry.map(normalize) : normalize(entry)]));
    }
    function tradeSelection(state) {
      if (![true, 1, '1'].includes(info.moduleIds?.tradeSummary_summary?.auth)) return { denied: true };
      if (!record(state)) return null;
      const slices = prefix => Object.entries(state).filter(([key, slice]) => key.startsWith(prefix + '-') && record(slice)).map(([, slice]) => slice);
      const dates = slices('combo-date-picker');
      const forms = slices('form-group');
      const summary = route === 'tradeOverview';
      if (dates.length !== 1 || forms.length !== 1) return null;
      const period = dates[0][summary ? 'params' : 'trendParams'];
      const header = forms[0].value;
      if (!record(period) || !value(period.dateType) || !value(period.startDate) || !value(period.endDate) || !record(header) ||
          [...dateFields, 'realtime', 'indicators', 'trendType'].some(key => Object.hasOwn(header, key))) return null;
      const filters = reportFilters(header);
      if (!filters) return null;
      const native = { ...period, ...header };
      const canonical = entry => JSON.stringify(Object.entries(entry).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)));
      const available = slices(summary ? 'summary' : 'bar-line-chart').filter(slice => {
        if (slice.status !== 'succeeded' || !record(slice.params)) return false;
        const { indicators, trendType, ...params } = slice.params;
        if (!Array.isArray(indicators) || !indicators.length || indicators.length > 120 ||
            indicators.some(key => typeof key !== 'string' || !/^[a-zA-Z0-9_@#]{1,160}$/.test(key))) return false;
        if (summary ? trendType !== undefined : !['segment', 'aggregate'].includes(trendType) || (!period.realtime && trendType !== 'segment')) return false;
        return canonical(native) === canonical(params);
      });
      if (available.length !== 1) return null;
      const params = available[0].params;
      const indicators = params.indicators.filter(key => metrics.has(key));
      if (!indicators.some(key => !key.includes('##'))) return { invalid: true };
      const raw = JSON.stringify(params);
      if (raw.length > 128_000) return null;
      return { raw, period: Object.fromEntries(dateFields.map(key => [key, value(period[key])])), filters,
        realtime: Boolean(period.realtime), indicators, trendType: params.trendType, nativePeriod: period };
    }
    function promotionSelection(state, currentScope) {
      const common = state?.commonReducer;
      if (common?.globalInfo?.menuCode !== menu ||
          JSON.stringify(scope(common.globalInfo.currentIdentify)) !== JSON.stringify(scope(info.currentIdentify)) ||
          common.isPromotionScreenLoading !== false || !Array.isArray(common.activityList)) return null;
      const promotionId = value(common.activityId);
      const specialDateCode = value(state.coreIndicatorReducer?.activityPoint);
      if (!promotionId || promotionId === '0' || !rangeIdentifier.test(promotionId) ||
          !specialDateCode || !rangeIdentifier.test(specialDateCode)) return { invalid: true };
      const choices = common.activityList.filter(entry => value(entry?.code) === promotionId);
      if (choices.length !== 1 || !Array.isArray(choices[0].specialDate)) return { invalid: true };
      const activity = choices[0];
      const ranges = activity.specialDate.filter(entry => value(entry?.code) === specialDateCode);
      const current = common.activityList.find(entry => [true, 1, '1'].includes(entry?.current));
      if (ranges.length !== 1 || (specialDateCode === 'dailyCumulative' && current !== activity)) return { invalid: true };
      const range = ranges[0];
      if (!sameScope(activity, currentScope) || !sameScope(range, currentScope)) return { mismatch: true };
      let start = value(range.startDate);
      let end = value(range.endDate);
      if (current === activity) {
        const clock = common.timeLineDate;
        if (!(clock instanceof Date) || !Number.isFinite(clock.getTime())) return null;
        // The page parses the platform's unzoned timestamp into a browser-local Date and reads its local components.
        const twoDigits = part => String(part).padStart(2, '0');
        const date = [clock.getFullYear(), twoDigits(clock.getMonth() + 1), twoDigits(clock.getDate())].join('-');
        const time = date + ' ' + [clock.getHours(), clock.getMinutes(), clock.getSeconds()].map(twoDigits).join(':');
        const timestamp = /^\d{4}-\d{2}-\d{2}(?: (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?$/;
        if (specialDateCode === 'dailyCumulative') {
          if (!timestamp.test(activity.startDate) || !timestamp.test(activity.endDate) ||
              time < activity.startDate || time >= activity.endDate) return { invalid: true };
          start = date + ' 00:00:00';
          end = date + ' 23:59:59';
        } else if (start !== null && (!timestamp.test(start) || time < start)) {
          return { invalid: true };
        }
      }
      return { raw: JSON.stringify({ promotionId, specialDateCode }), promotionId, specialDateCode,
        activity: { name: value(activity.name), range_name: value(range.name ?? range.label),
          range_start_at_text: start, range_end_at_text: end } };
    }
    function reportSelection(currentScope) {
      const state = reportState();
      if (trade) return tradeSelection(state);
      if (promotion) return promotionSelection(state, currentScope);
      const sourceReport = source || detail;
      const common = sourceReport ? state?.common : state?.commonReducer;
      const core = state?.coreIndicatorReducer;
      if (common?.globalInfo?.menuCode !== menu ||
          JSON.stringify(scope(common.globalInfo.currentIdentify)) !== JSON.stringify(scope(info.currentIdentify))) return null;
      if (!sourceReport && (common.datePickerParamsIsOk !== true || common.headerParamsIsOk !== true ||
          typeof core?.sameIndustryLevelValue !== 'boolean')) return null;
      if (sourceReport && [info, common.globalInfo].some(context => ![true, 1, '1'].includes(context.moduleIds?.flowSource_analyse?.auth))) {
        return { denied: true };
      }
      const catalog = sourceReport ? flowCatalog(common.flowSourceTree) : null;
      if (sourceReport && !catalog) return null;
      if (source?.operation === 'catalog') return { catalog };
      if (detail?.operation === 'context') return selectFlowDetail(state, common, catalog, detail, {}, false);
      const originalPeriod = sourceReport ? common.DatePickerParams : common.datePickerParams;
      const period = route === 'trend' || source?.operation === 'trend' ? common.trendDatePickerParams : originalPeriod;
      if (!record(period) || !value(period.dateType) || !value(period.startDate) || !value(period.endDate) ||
          !record(common.headerParams)) return null;
      const header = common.headerParams;
      if (sourceReport && !Object.hasOwn(header, 'channel')) return null;
      if (sourceReport && header.channel !== 'app') return { invalid: true };
      if (source && Boolean(originalPeriod?.realtime) !== Boolean(period.realtime)) return null;
      if (sourceReport && period.realtime === true && info.currentIdentify?.userIdentityType === 'pop' &&
          ['skuIds', 'spuIds'].some(key => Array.isArray(header[key]) ? header[key].length > 0 : header[key] != null && header[key] !== '')) {
        return { invalid: true };
      }
      let params = { ...period, ...header };
      if (${JSON.stringify([...periodFields, 'realtime'])}.some(key => !Object.is(period[key], params[key]))) return null;
      let detailResult = null;
      if (detail) {
        const detailParams = detail.operation === 'products' ? { ...header, ...period } : params;
        detailResult = selectFlowDetail(state, common, catalog, detail, detailParams, !!period.realtime);
        if (!detailResult || detailResult.denied || detailResult.invalid) return detailResult;
        params = detailResult.body;
      } else if (!source) {
        params.peerSwitch = core.sameIndustryLevelValue;
        if (route === 'trend') Object.assign(params, { groups: ['dt'], attributes: ['dt'], trendType: 'segment' });
      } else {
        const samePath = node => JSON.stringify(node.path) === JSON.stringify(source.source);
        const channel = catalog.find(samePath);
        const otherHome = source.operation === 'trend' && JSON.stringify(source.source) === '["2","2007","0"]' &&
          catalog.some(node => JSON.stringify(node.path) === '["2","2007"]');
        if (source.view === 'last_field' && source.source.length &&
            !(source.operation === 'table' ? channel?.has_children : channel || otherHome)) return { invalid: true };
        if (Object.keys(header).some(key => /^(?:flowSrcId\d+|flowMaterialIds|groups|attributes|indicators|pageIndex|pageSize|sortField|sortType|trendType)$/.test(key))) return { invalid: true };
        const available = source.metrics.filter(metric => !period.realtime || !metric.historical);
        if (source.view === 'last_field') source.source.forEach((id, index) => { params['flowSrcId' + (index + 1)] = [id]; });
        if (source.operation === 'trend') {
          if (source.view === 'material') params.flowMaterialIds = source.source;
          const chosen = source.selected.map(field => available.find(metric => metric.field === field));
          if (chosen.some(metric => !metric) || (period.realtime && chosen.length !== 1)) return { invalid: true };
          params = { trendType: 'segment', ...params, groups: ['dt'], attributes: ['dt'],
            indicators: period.realtime ? [chosen[0].field, chosen[0].compareValue] : source.selected };
        } else {
          const dimension = source.view === 'material' ? material : hierarchy[source.source.length];
          Object.assign(params, { pageIndex: 1, pageSize: 100, groups: [dimension], attributes: [dimension], sortField: source.metrics[0].field,
            sortType: 'desc', indicators: available.flatMap(metric => [metric.field, metric.compare, metric.compareValue]) });
        }
      }
      const raw = JSON.stringify(params);
      if (!raw || raw.length > 128_000) return null;
      const filterValues = reportFilters(header);
      if (!filterValues) return null;
      const exposureCompareDay = typeof originalPeriod?.compareStartDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(originalPeriod.compareStartDate) && originalPeriod.compareStartDate === originalPeriod.compareEndDate;
      return { raw, period: Object.fromEntries(dateFields.map(key => [key, value(period[key])])),
        realtime: Boolean(period.realtime), filters: filterValues, exposureCompareDay, catalog, detailResult };
    }
    let awaitingResponse = false;
    try {
      if (typeof info?.requestInterceptor !== 'function') return { state: 'auth_unverified' };
      const current = selected();
      if (current?.mismatch) return { state: 'identity_mismatch' };
      if (!current) return { state: [false, 0, '0'].includes(info?.activeLeftMenuItem?.auth) ? 'permission' : 'auth_unverified' };
      const requiresSelection = route !== 'promotionList' && (route !== 'identity' || source || detail);
      const selection = requiresSelection ? reportSelection(current) : null;
      if (selection?.denied) return { state: 'permission' };
      if (selection?.mismatch) return { state: 'identity_mismatch' };
      if (selection?.invalid) return { state: 'invalid_filter' };
      if (source?.operation === 'catalog') return selection?.catalog ?
        { state: 'response', status: 200, code: 0, catalog: selection.catalog } : { state: 'failure' };
      if (detail?.operation === 'context') return selection?.context ?
        { state: 'response', status: 200, code: 0, context: selection.context } : { state: 'failure' };
      if (requiresSelection && !selection) return { state: 'failure' };
      const method = route === 'identity' || route === 'promotionList' ? 'GET' : 'POST';
      const headers = { Accept: 'application/json, text/plain, */*', ...(selection ? { 'Content-Type': 'application/json' } : {}) };
      // Use the current page's gateway interceptor. Its headers stay in Chrome.
      const config = info.requestInterceptor({ url: path, method, headers, data: selection?.raw, withCredentials: true });
      if (new URL(config.url, location.href).href !== expected || !config.headers) return { state: 'failure' };
      if (JSON.stringify(selected()) !== JSON.stringify(current)) return { state: 'identity_mismatch' };
      if (verification()) return { verification: true };
      if (trade || promotion) {
        const next = reportSelection(current);
        if (next?.mismatch) return { state: 'identity_mismatch' };
        if (next?.raw !== selection.raw) return { state: 'page_changed' };
      }
      awaitingResponse = true;
      const reply = await fetch(expected, { method, headers: config.headers, body: selection?.raw,
        credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(9500) });
      awaitingResponse = false;
      if (verification()) return { verification: true };
      if (reply.type === 'opaqueredirect') return { opaqueRedirect: true };
      const raw = await reply.text();
      if (verification()) return { verification: true };
      const oversized = raw.length > ${resultLimit};
      const groupFields = selection?.detailResult?.responseFields ?? (source ? [...hierarchy, material, material + '_name'] : []);
      const exactFields = new Set([...scopeFields, ...(route === 'promotionList' ? ['code'] :
        [...(promotion ? ['promotionId', 'specialDateCode', 'DateTime', 'Date', 'Hour'] : ['dt']), ...groupFields, ...metrics])]);
      function revive(key, rawValue, context) {
        if (typeof rawValue !== 'number' || (!exactFields.has(key) && !(route === 'tradeTrend' && /^\d+$/.test(key)))) return rawValue;
        if (typeof context?.source !== 'string') throw new TypeError('Number source unavailable');
        return context.source;
      }
      let wire;
      try { wire = JSON.parse(raw, oversized ? undefined : revive); } catch { /* Some HTTP failures have an HTML response. */ }
      if (verification() || hasVerificationPayload(wire) || hasVerificationPayload(wire?.body)) return { verification: true };
      if (!reply.ok) return { state: 'response', status: reply.status };
      if (!wire || oversized) return { state: 'failure' };
      const code = wire?.header?.code;
      const issue = Array.isArray(wire?.errors) ? wire.errors.find(error => error?.code !== 0 && error?.code !== '0') : undefined;
      if (code !== 0 && code !== '0') return { state: 'response', status: reply.status, code };
      const after = selected();
      if (!after || JSON.stringify(current) !== JSON.stringify(after)) return { state: 'identity_mismatch' };
      const data = wire?.body?.data;
      if (route === 'identity') {
        const candidates = Array.isArray(data) ? data.filter(row => JSON.stringify(scope(row)) === JSON.stringify(current.current)) : [];
        if (candidates.length !== 1) return { state: 'identity_mismatch' };
        if (current.boundStore && [info.currentIdentify, candidates[0]].some(row =>
          !Array.isArray(row?.bindZyShop) || row.bindZyShop.filter(shop => value(shop?.shopId) === current.shop).length !== 1)) {
          return { state: 'identity_mismatch' };
        }
        return { state: 'response', status: reply.status, code, identity: { ...current.current, shop: current.shop } };
      }
      const envelopes = [wire, wire.header, wire.body, wire.body?.other].filter(record);
      if (envelopes.some(entry => !sameScope(entry, current))) return { state: 'identity_mismatch' };
      if (route === 'promotionList') {
        if (data != null && (!Array.isArray(data) || data.length > 200)) return { state: 'failure' };
        const rows = [];
        for (const entry of data ?? []) {
          if (!record(entry)) return { state: 'failure' };
          if (!sameScope(entry, current)) return { state: 'identity_mismatch' };
          const ranges = entry.specialDate;
          if (ranges != null && (!Array.isArray(ranges) || ranges.length > 60 || !ranges.every(record))) return { state: 'failure' };
          if (ranges?.some(range => !sameScope(range, current))) return { state: 'identity_mismatch' };
          rows.push({ code:value(entry.code), name:value(entry.name), startDate:value(entry.startDate), endDate:value(entry.endDate),
            current: [true, 1, '1'].includes(entry.current) ? true : [false, 0, '0'].includes(entry.current) ? false : null,
            ranges: (ranges ?? []).map(range => ({ code:value(range.code), name:value(range.name ?? range.label) })) });
        }
        return { state: 'response', status: reply.status, code, issue: issue?.code ?? (issue ? 'unknown' : null), rows };
      }
      const latestSelection = reportSelection(current);
      if (latestSelection?.denied) return { state: 'permission' };
      if (latestSelection?.mismatch) return { state: 'identity_mismatch' };
      if (latestSelection?.raw !== selection.raw || latestSelection.exposureCompareDay !== selection.exposureCompareDay ||
          (promotion && JSON.stringify(latestSelection.activity) !== JSON.stringify(selection.activity)) ||
          (source && JSON.stringify(latestSelection.catalog) !== JSON.stringify(selection.catalog)) ||
          (detail && JSON.stringify(latestSelection.detailResult) !== JSON.stringify(selection.detailResult))) {
        return { state: 'page_changed' };
      }
      if (promotion) {
        const sourceRows = data == null ? [] : data;
        if (!Array.isArray(sourceRows) || sourceRows.length > (route === 'promotionOverview' ? 1 : 5000) || !sourceRows.every(record)) {
          return { state: 'failure' };
        }
        if (sourceRows.some(entry => !sameScope(entry, current))) return { state: 'identity_mismatch' };
        const entries = [...envelopes, ...sourceRows];
        if (entries.some(entry => ['promotionId', 'specialDateCode'].some(key =>
            Object.hasOwn(entry, key) && value(entry[key]) !== selection[key]))) return { state: 'page_changed' };
        const rows = sourceRows.map(row => Object.fromEntries(['DateTime', 'Date', 'Hour', ...metrics].map(key => [key, value(row[key])])));
        return { state: 'response', status: reply.status, code, issue: issue?.code ?? (issue ? 'unknown' : null), rows,
          promotionId: selection.promotionId, specialDateCode: selection.specialDateCode, activity: selection.activity };
      }
      if (trade) {
        const sourceRows = data == null ? [] : route === 'tradeTrend' && record(data) ? [{ trend: data }] : data;
        if (!Array.isArray(sourceRows) || sourceRows.length > 1 || !sourceRows.every(record)) return { state: 'failure' };
        if (sourceRows.some(entry => !sameScope(entry, current))) return { state: 'identity_mismatch' };
        const entries = [...envelopes, ...sourceRows];
        const samePeriod = entry => dateFields.every(key => !Object.hasOwn(entry, key) ||
          value(entry[key]) === value(selection.nativePeriod[key]));
        if (entries.some(entry => !samePeriod(entry))) return { state: 'page_changed' };
        const indicators = selection.indicators;
        let rows = [];
        if (route === 'tradeOverview' && sourceRows.length) {
          const totals = sourceRows[0].summary;
          if (!record(totals)) return { state: 'failure' };
          if (!sameScope(totals, current)) return { state: 'identity_mismatch' };
          if (!samePeriod(totals)) return { state: 'page_changed' };
          rows = [Object.fromEntries(indicators.map(key => [key, value(totals[key])]))];
        }
        if (route === 'tradeTrend' && sourceRows.length) {
          const chart = sourceRows[0].trend;
          if (!record(chart)) return { state: 'failure' };
          if (!sameScope(chart, current)) return { state: 'identity_mismatch' };
          if (!samePeriod(chart)) return { state: 'page_changed' };
          const { categories, series } = chart;
          if (!Array.isArray(categories) || categories.length > 5000 || !categories.every(label => value(label)) ||
              !Array.isArray(series) || series.length > 120 || !series.every(item => record(item) && typeof item.code === 'string' &&
                Array.isArray(item.data) && item.data.length === categories.length) ||
              new Set(series.map(item => item.code)).size !== series.length) return { state: 'failure' };
          if (series.some(item => !sameScope(item, current))) return { state: 'identity_mismatch' };
          if (series.some(item => !samePeriod(item))) return { state: 'page_changed' };
          const selectedSeries = series.filter(item => indicators.includes(item.code));
          rows = categories.map((category, index) =>
            Object.fromEntries([['dt', value(category)], ...selectedSeries.map(item => [item.code, value(item.data[index])])]));
        }
        return { state: 'response', status: reply.status, code, issue: issue?.code ?? (issue ? 'unknown' : null), rows,
          period: selection.period, filters: selection.filters, realtime: selection.realtime, indicators, trendType: selection.trendType };
      }
      const project = row => Object.fromEntries(['dt', ...groupFields, ...metrics].filter(key => Object.hasOwn(row, key)).map(key => [key, value(row[key])]));
      const sourceRows = data == null ? [] : data;
      if (!Array.isArray(sourceRows) || sourceRows.length > 5000 || !sourceRows.every(record)) return { state: 'failure' };
      if (sourceRows.some(entry => !sameScope(entry, current))) return { state: 'identity_mismatch' };
      const rows = sourceRows.map(project);
      return { state: 'response', status: reply.status, code, issue: issue?.code ?? (issue ? 'unknown' : null),
        rows, period: selection.period, realtime: selection.realtime, filters: selection.filters, exposureCompareDay: selection.exposureCompareDay,
        catalog: source ? selection.catalog : null, context: selection.detailResult?.context, detailResult: selection.detailResult?.detailResult };
    } catch {
      if (verification()) return { verification: true };
      if (awaitingResponse) return { opaqueRedirect: true };
      return { state: 'failure' };
    }
  })()`, 'main', route === 'identity' && !source && !detail ? 12_000 : resultLimit, isBrowserVerificationResult,
    value => isBrowserOpaqueRedirect(value) ? 'http' : false));
  if (result?.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (result?.state === 'auth_unverified') throw new CdpPageError('AUTH_UNVERIFIED');
  if (result?.state === 'identity_mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  if (result?.state === 'page_changed') throw new CdpPageError('PAGE_CHANGED');
  if (result?.state === 'invalid_filter') throw new CdpPageError('REPORT_FILTER_INVALID');
  const code = String(result?.code ?? '');
  if (result?.status === 401 || code === '40001') throw new CdpPageError('AUTH_EXPIRED');
  if (result?.state === 'permission' || result?.status === 403 || ['20001', '20002', '30006', '40004', '40005'].includes(code)) {
    throw new CdpPageError('PERMISSION_DENIED');
  }
  if (code === '40002' || code === '40003') throw new CdpPageError('AUTH_UNVERIFIED');
  if (result?.state !== 'response' || result.status !== 200 || code !== '0') throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

export function shangzhiContext(identity: PageIdentity) {
  const role = shangzhiRoles.find(role => role === identity.authorizationScope);
  if (!role) throw new CdpPageError('AUTH_UNVERIFIED');
  return { account_id: identity.accountId, role, business_id: identity.businessId ?? null, shop_id: identity.storeId ?? null };
}

export function shangzhiReportText(value: unknown, clean: (value: string) => string) {
  return typeof value === 'string' && value.length <= 200 && clean(value) === value ? value : null;
}

export function shangzhiDecimal(value: unknown, clean: (value: string) => string) {
  return typeof value === 'string' && /^-?\d{1,30}(?:\.\d{1,20})?(?:[eE][+-]?\d{1,3})?$/.test(value) ? shangzhiReportText(value, clean) : null;
}

export async function readShangzhiSourcePayload(page: PageProbe, options: SourceSelection) {
  const route = options.operation === 'catalog' ? 'identity' : options.view === 'last_field' ?
    (options.operation === 'table' ? 'sourceTable' : 'sourceTrend') :
    (options.operation === 'table' ? 'materialTable' : 'materialTrend');
  return request(page, route, 'flowSource', options);
}

export async function readShangzhiDetailPayload(page: PageProbe, options: DetailSelection) {
  const route = options.operation === 'context' ? 'identity' : options.operation === 'source' ? 'detailRows' :
    options.view === 'material' ? 'materialProducts' : 'detailProducts';
  return request(page, route, 'flowDetail', undefined, options);
}

export function shangzhiReportContext(report: Dict, clean: (value: string) => string) {
  const scope = object(report.period);
  const selectedFilters = object(report.filters);
  if (!scope || !selectedFilters) throw new CdpPageError('PAGE_READ_FAILED');
  const text = (value: unknown) => shangzhiReportText(value, clean);
  const filterScalar = (entry: unknown): FilterScalar => {
    if (entry === null || typeof entry === 'boolean') return entry;
    if (typeof entry !== 'string' || entry.length > 500 || clean(entry) !== entry) throw new CdpPageError('REPORT_FILTER_INVALID');
    return entry;
  };
  const filterValues = Object.fromEntries(Object.entries(selectedFilters).map(([key, entry]): [string, FilterValue] => {
    if (!filterName.test(key) || isReportCredentialField(key) || clean(key) !== key) throw new CdpPageError('REPORT_FILTER_INVALID');
    return [key, Array.isArray(entry) ? entry.map(filterScalar) : filterScalar(entry)];
  }));
  const realtime = report.realtime === true;
  const context = {
    date_type: text(scope.dateType) ?? '', start_label: text(scope.startDate) ?? '', end_label: text(scope.endDate) ?? '',
    compare_type: text(scope.compareType), compare_start_label: text(scope.compareStartDate), compare_end_label: text(scope.compareEndDate),
    interval: text(scope.interval), realtime, timezone: 'Asia/Shanghai' as const,
    filters: filterValues,
  };
  if (!context.date_type || !context.start_label || !context.end_label) throw new CdpPageError('PAGE_READ_FAILED');
  return context;
}

export function shangzhiReportStatus(issue: unknown, hasResults: boolean) {
  if (issue && !hasResults) throw new CdpPageError('PAGE_READ_FAILED');
  return issue ? 'partial' as const : hasResults ? 'results' as const : 'empty' as const;
}

export async function listShangzhiPromotions(page: PageProbe, clean: (value: string) => string) {
  const report = await request(page, 'promotionList', 'promotionScreen');
  if (!Array.isArray(report.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  const text = (value: unknown) => shangzhiReportText(value, clean);
  const seen = new Set<string>();
  const activities = report.rows.map(row => {
    const promotion_id = identifier(text(row.code));
    if (!promotion_id || seen.has(promotion_id)) throw new CdpPageError('PAGE_READ_FAILED');
    seen.add(promotion_id);
    return { promotion_id, name: text(row.name), start_at_text: text(row.startDate), end_at_text: text(row.endDate),
      current: typeof row.current === 'boolean' ? row.current : null,
      ranges: (row.ranges as Dict[]).map(entry => {
        const code = identifier(text(entry.code));
        if (!code) throw new CdpPageError('PAGE_READ_FAILED');
        return { code, name: text(entry.name) };
      }),
    };
  });
  return { status: shangzhiReportStatus(report.issue, activities.length > 0), activities };
}

export async function readShangzhiFlow(page: PageProbe, identity: PageIdentity, mode: 'overview' | 'trend', clean: (value: string) => string) {
  const report = await request(page, mode);
  const context = shangzhiReportContext(report, clean);
  if (!Array.isArray(report.rows) || (mode === 'overview' && report.rows.length > 1)) throw new CdpPageError('PAGE_READ_FAILED');
  const text = (value: unknown) => shangzhiReportText(value, clean);
  const decimal = (value: unknown) => shangzhiDecimal(value, clean);
  const available = metrics.filter(([code, , , , historical]) => (!code.startsWith('shop_') || identity.authorizationScope === 'pop') &&
    (!historical || !context.realtime));
  const selectedChannel = context.filters.channel;
  const channel = Array.isArray(selectedChannel) && selectedChannel.length === 1 ? selectedChannel[0] : selectedChannel;
  const acrossChannels = channel == null || channel === 'all';
  const exposureAvailable = (acrossChannels || channel === 'app') && context.date_type === 'day';
  const metricsForRow = (row: Dict) => available.map(([code, label, unit, key]) => {
    const exposure = code === 'product_impressions' || code === 'product_exposed_people';
    const allowed = code.startsWith('cart_') ? acrossChannels : !exposure || exposureAvailable;
    const compareAllowed = allowed && (!exposure || report.exposureCompareDay === true);
    return { code, label, unit, value: allowed ? decimal(row[key]) : null,
      compare_value: compareAllowed ? decimal(row[key + '##compareValue']) : null,
      change_ratio: compareAllowed ? decimal(row[key + '##compare']) : null };
  });
  const totals = mode === 'overview' ? metricsForRow(object(report.rows[0]) ?? {}) : [];
  const rows = mode === 'trend' ? report.rows.map((row: Dict) => {
    const time = text(row.dt);
    if (!time) throw new CdpPageError('PAGE_READ_FAILED');
    return { time, metrics: metricsForRow(row) };
  }) : [];
  const hasValues = (values: typeof totals) => values.some(entry => entry.value !== null || entry.compare_value !== null || entry.change_ratio !== null);
  const hasResults = hasValues(totals) || rows.some(row => hasValues(row.metrics));
  return { ...context, status: shangzhiReportStatus(report.issue, hasResults), totals, rows };
}

export async function readShangzhiTrade(page: PageProbe, mode: 'overview' | 'trend', clean: (value: string) => string) {
  const report = await request(page, mode === 'overview' ? 'tradeOverview' : 'tradeTrend', 'tradeSummary');
  const context = shangzhiReportContext(report, clean);
  if (!Array.isArray(report.rows) || !Array.isArray(report.indicators)) throw new CdpPageError('PAGE_READ_FAILED');
  const indicators = report.indicators;
  const selectedMetrics = tradeMetrics.filter(([, , , field]) => indicators.includes(field));
  const metricsForRow = (row: Dict) => selectedMetrics.map(([code, label, unit, field]) => ({
    code, label, unit, value: shangzhiDecimal(row[field], clean),
    compare_value: shangzhiDecimal(row[field + '##compareValue'], clean),
    change_ratio: shangzhiDecimal(row[field + '##compare'], clean),
  }));
  const totals = mode === 'overview' ? metricsForRow(object(report.rows[0]) ?? {}) : [];
  const times = new Set<string>();
  const rows = mode === 'trend' ? report.rows.map((row: Dict) => {
    const time = shangzhiReportText(row.dt, clean);
    if (!time || times.has(time)) throw new CdpPageError('PAGE_READ_FAILED');
    times.add(time);
    return { time, metrics: metricsForRow(row) };
  }) : [];
  const hasValues = (entries: typeof totals) => entries.some(entry => entry.value !== null || entry.compare_value !== null || entry.change_ratio !== null);
  const status = shangzhiReportStatus(report.issue, hasValues(totals) || rows.some(row => hasValues(row.metrics)));
  const trendType = report.trendType === 'aggregate' ? 'aggregate' as const : 'segment' as const;
  return { ...context, status, totals, rows, trendType };
}

export async function readShangzhiPromotion(page: PageProbe, mode: 'overview' | 'trend', clean: (value: string) => string) {
  const report = await request(page, mode === 'overview' ? 'promotionOverview' : 'promotionTrend', 'promotionScreen');
  const text = (value: unknown) => shangzhiReportText(value, clean);
  const promotion_id = identifier(text(report.promotionId));
  const range_code = identifier(text(report.specialDateCode));
  const activity = object(report.activity);
  if (!promotion_id || !range_code || !activity || !Array.isArray(report.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  const metricsForRow = (row: Dict) => promotionMetrics.map(([code, label, unit, field]) => ({
    code, label, unit, value: shangzhiDecimal(row[field], clean),
  }));
  const totals = mode === 'overview' ? metricsForRow(object(report.rows[0]) ?? {}) : [];
  const hourly = range_code === 'dailyCumulative';
  const times = new Set<string>();
  const rows = mode === 'trend' ? report.rows.map((row: Dict) => {
    const date = text(row.Date);
    const hour = text(row.Hour);
    const time = hourly ?
      (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && hour && /^(?:[01]?\d|2[0-3])$/.test(hour) ?
        `${date} ${hour.padStart(2, '0')}:00` : null) : text(row.DateTime);
    if (!time || times.has(time)) throw new CdpPageError('PAGE_READ_FAILED');
    times.add(time);
    return { time, metrics: metricsForRow(row) };
  }) : [];
  const hasValues = (entries: typeof totals) => entries.some(entry => entry.value !== null);
  return { promotion_id, range_code, name: text(activity.name), range_name: text(activity.range_name),
    range_start_at_text: text(activity.range_start_at_text), range_end_at_text: text(activity.range_end_at_text),
    timezone: 'Asia/Shanghai' as const, status: shangzhiReportStatus(report.issue, hasValues(totals) || rows.some(row => hasValues(row.metrics))),
    time_granularity: hourly ? 'hour' as const : 'platform' as const, totals, rows };
}

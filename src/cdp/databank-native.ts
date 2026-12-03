import { CdpPageError, browserHasVerificationNotice } from './page-errors.js';
import { evaluateUntilVerification, MAX_BOUNDED_RESULT_CHARS, type PageProbe } from './page-session.js';

// Paths and methods verified against the official 26.11.0301 client (6209.js,
// 4674.js) and archived current-page protocol fixtures. No caller-supplied URLs.
export const databankNativeEndpoints = {
  assets: ['ecapi', '/quick/v1/asset/customerOverview', 'assetOverview', 'GET'],
  trend: ['ecapi', '/quick/v1/asset/customerTrend', 'assetOverview', 'GET'],
  categories: ['ecapi', '/quick/v1/asset/cateCustomerList', 'assetOverview', 'GET'],
  category_detail: ['ecapi', '/quick/v1/asset/customerOverviewByCate', 'assetOverview', 'GET'],
  category_volumes: ['ecapi', '/asset/cate/volumes', 'assetOverview', 'GET'],
  overlap: ['ecapi', '/asset/cate/overlap', 'assetOverview', 'GET'],
  opportunities: ['paasapi', '/api/v1/brand/chance/customer', 'assetOverview', 'GET'],
  industry: ['paasapi', '/ranking/clv/brand/industry', 'assetOverview', 'POST'],
  journey: ['ecapi', '/datatable/fulllink/trend', 'fullLinkDistribution', 'GET'],
  cohorts: ['ecapi', '/databank/crowdFullLink/detail', 'linkflow', 'GET'],
  transitions: ['ecapi', '/databank/crowdFullLink/flowInfoForPost', 'linkflow', 'POST'],
  crowds: ['ecapi', '/crowd/marketing/list', 'campaignDeposit', 'GET'],
  crowd_permission: ['paasapi', '/api/v1/crowd/touchCheck', 'marketingInsight', 'GET'],
  crowd_dates: ['ecapi', '/crowd/marketing/activityDate', 'marketingInsight', 'GET'],
  crowd_customers: ['paasapi', '/crowd/marketing/report/customer/get', 'marketingInsight', 'GET'],
  crowd_availability: ['smartapi', '/v1/smart/api/crowd/count/limit', 'marketingInsight', 'GET'],
  crowd_source: ['paasapi', '/api/v1/marketing', 'fetchCrowd', 'GET'],
  calendar: ['paasapi', '/marketActivity/v1/report/activity/list', 'marketActivityAnalysis', 'GET'],
  report_items: ['paasapi', '/api/item/report/itemList', 'commodityAnalysisReport', 'GET'],
  item_dimensions: ['paasapi', '/api/dimension/listChildDimension', 'commodityAnalysisReport', 'GET'],
  item_rules: ['paasapi', '/api/item/condition', 'commodityAssetsList', 'GET'],
} as const;
export type DatabankNativeEndpoint = keyof typeof databankNativeEndpoints;
export type DatabankNativeParams = Record<string, string | number | readonly string[]>;

export async function readDatabankNative(page: PageProbe, brandId: string, endpoint: DatabankNativeEndpoint,
  params: DatabankNativeParams): Promise<unknown> {
  const spec = databankNativeEndpoints[endpoint];
  if (!spec || Object.hasOwn(params, 'path')) throw new CdpPageError('REPORT_FILTER_INVALID');
  const result = await evaluateUntilVerification(page, `(async () => {
    const spec = ${JSON.stringify(spec)}, params = ${JSON.stringify(params)}, expected = ${JSON.stringify(brandId)}, endpoint = ${JSON.stringify(endpoint)};
    if (location.origin !== 'https://databank.tmall.com') return { failure: 'PAGE_UNSUPPORTED' };
    function identity() { return String(window.baseConfig?.currentBrandId ?? ''); }
    if (identity() !== expected) return { failure: 'IDENTITY_MISMATCH' };
    const headers = {'x-requested-with':'XMLHttpRequest','x-custom-router':'databank-' + spec[2]};
    const url = new URL('/api/' + spec[0], location.origin);
    let body, token;
    if (spec[3] === 'POST') {
      const nodes = document.getElementsByName('_csrf');
      token = nodes.length === 1 && document.head.contains(nodes[0]) ? nodes[0].getAttribute('token') : null;
      if (typeof token !== 'string' || !/^[!-~]{1,2048}$/.test(token)) return {failure:'AUTH_UNVERIFIED'};
      headers['content-type'] = 'application/json'; headers['x-csrf-token'] = token;
      if (spec[1] === '/databank/crowdFullLink/flowInfoForPost') {
        if (typeof window.getNVCVal !== 'function') return {failure:'AUTH_UNVERIFIED'};
        params.captcha = window.getNVCVal();
      }
      body = JSON.stringify({path:spec[1],contentType:'application/json',...params});
    } else url.search = new URLSearchParams({path:spec[1],...params});
    const response = await fetch(url, {method:spec[3],headers,body,credentials:'same-origin',redirect:'manual',cache:'no-store',signal:readSignal});
    if (response.type === 'opaqueredirect') return {failure:stopForReadRedirect()};
    const text = await response.text();
    if (${browserHasVerificationNotice} || /FAIL_SYS_USER_VALIDATE|人机验证|安全验证/.test(text)) return {failure:stopForVerification()};
    if (response.status === 401) return {failure:'AUTH_EXPIRED'};
    if (!response.ok && response.status !== 403) return {failure:'PAGE_READ_FAILED'};
    let reply;
    try { reply = JSON.parse(text, function(key,value,context) {
      if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
        if (!context?.source) throw new Error('Imprecise platform number');
        return context.source;
      }
      return value;
    }); } catch { return {failure:response.status === 403 ? 'AUTH_UNVERIFIED' : 'PAGE_READ_FAILED'}; }
    if (identity() !== expected) return {failure:'IDENTITY_MISMATCH'};
    const message = String(reply?.errMsg ?? '');
    if (/未登录|登录.*(?:失效|过期)/.test(message)) return {failure:'AUTH_EXPIRED'};
    if (/没有权限|无权限|权限不足|无权访问/.test(message) || ['477021001003','577021004003','477001000110'].includes(String(reply?.errCode))) return {failure:'PERMISSION_DENIED'};
    if (response.status === 403 || String(reply?.errCode) === '302') return {failure:'AUTH_UNVERIFIED'};
    function sameScopeValue(key, actual, wanted) {
      if (Array.isArray(wanted)) return Array.isArray(actual) && actual.length === wanted.length && wanted.every((v,i) => String(v) === String(actual[i]));
      if (actual === null || typeof actual === 'object') return false;
      const clean = value => /^(?:date|ds|thedate|beginTheDate|endTheDate)$/.test(key) ? String(value).replaceAll('-', '') : String(value);
      return clean(actual) === clean(wanted);
    }
    function agrees(value, scope) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
      return Object.entries(scope).every(([key,wanted]) => !Object.hasOwn(value,key) || sameScopeValue(key,value[key],wanted));
    }
    // Check explicit query echoes, never comparison rows or historical trend dates.
    // Only these endpoints return a single selected business entity at data root.
    const scope = {...params, brandId:expected};
    delete scope.captcha;
    const echoes = [reply, reply?.scope, reply?.query, reply?.params];
    if (['assets','category_detail','crowd_source','item_rules'].includes(endpoint)) echoes.push(reply?.data);
    if (String(reply?.errCode) === '0' && echoes.some(value => !agrees(value,scope))) return {failure:'IDENTITY_MISMATCH'};
    if (spec[1] === '/api/v1/crowd/touchCheck') {
      if (String(reply?.errCode) === '0') return {data:{allowed:true}};
      if (Array.isArray(reply?.data) && reply.data.length > 0 && reply.data.every(v => typeof v === 'string' && v.trim())) return {failure:'PERMISSION_DENIED'};
    }
    if (String(reply?.errCode) !== '0' || !Object.hasOwn(reply,'data')) return {failure:'PAGE_READ_FAILED'};
    if (spec[3] === 'POST') {
      const nodes = document.getElementsByName('_csrf');
      if (nodes.length !== 1 || !document.head.contains(nodes[0]) || nodes[0].getAttribute('token') !== token) return {failure:'AUTH_UNVERIFIED'};
    }
    const forbidden = [token, params.captcha].filter(v => typeof v === 'string' && v.length);
    const serialized = JSON.stringify(reply.data);
    if (forbidden.some(v => serialized.includes(v) || serialized.includes(encodeURIComponent(v)))) return {failure:'PAGE_READ_FAILED'};
    return {data:reply.data};
  })()`, 'main', MAX_BOUNDED_RESULT_CHARS) as { data?: unknown; failure?: ConstructorParameters<typeof CdpPageError>[0] } | null;
  if (!result || result.failure || !Object.hasOwn(result, 'data')) throw new CdpPageError(result?.failure ?? 'PAGE_READ_FAILED');
  return result.data;
}

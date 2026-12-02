import { browserHasVerificationPayload, CdpPageError, isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import type { PageProbe } from './page-session.js';

export const jztOrigin = 'https://jzt.jd.com';
export const jztApiOrigin = 'https://jzt-api.jd.com';
export const jztLoginUrl = `${jztApiOrigin}/common/logininfo`;
export const jztAtomsOrigin = 'https://atoms-api.jd.com';
export const jztBrowserHasVerificationPayload = `body => (${browserHasVerificationPayload})(body) ||
  [body?.code, body?.subCode].some(code => String(code) === '1012')`;
export const jztPassportVerificationPath = /^\/(?:captcha|verify|verification)(?:[/.-]|$)/i;

export async function evaluateJztRead(page: PageProbe, source: string, maxChars: number) {
  try {
    return await page.evaluate(source, 'main', maxChars, isBrowserVerificationResult,
      value => isBrowserOpaqueRedirect(value) ? 'http' : false);
  } catch (error) {
    // An unrecognized transport redirect preserves the report's existing read failure contract.
    if (error instanceof CdpPageError && error.code === 'AUTH_UNVERIFIED') throw new CdpPageError('PAGE_READ_FAILED');
    throw error;
  }
}

export const jztDirectBrowserRequest = String.raw`
async function fetchJztRead(target, body, headers, signal, needsVerification) {
  const verification = { state: 'verification', verification: true };
  if (needsVerification()) return verification;
  let response;
  try {
    response = await fetch(target, { method: 'POST', headers, credentials: 'include', redirect: 'manual', body, signal });
  } catch { return needsVerification() ? verification : { state: 'redirect', opaqueRedirect: true }; }
  if (needsVerification()) return verification;
  if (response.type === 'opaqueredirect') return { state: 'redirect', opaqueRedirect: true };
  if (response.url !== target || response.redirected) return { state: 'failure' };
  const text = await response.text();
  if (needsVerification()) return verification;
  return { state: 'reply', status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers), text };
}
`;

export const jztAtomsBrowserRequest = String.raw`
${jztDirectBrowserRequest}
async function postAtomsRead(path, body, target, signal, needsVerification) {
  const http = window.ADSCommonApi?.Http;
  if (typeof http?.postOne !== 'function' || typeof window.getAtomsPreUrl !== 'function' ||
      new URL(window.getAtomsPreUrl(path), location.origin).href !== target) return { state: 'unavailable' };
  let observed;
  // The official SDK forwards Axios options after creating its signed request.
  // Keep its request transforms and replace the redirect-following XHR adapter for this read.
  const adapter = async config => {
    if (new URL(config.url, config.baseURL || location.origin).href !== target ||
        String(config.method).toLowerCase() !== 'post' || config.withCredentials !== true || typeof config.data !== 'string' ||
        (config.params && Object.keys(config.params).length)) throw new Error('Unexpected ATOMS transport');
    const headers = new Headers(Object.entries(config.headers ?? {}).filter(([, value]) => value != null));
    if (config.xsrfCookieName === 'XSRF-TOKEN' && config.xsrfHeaderName === 'X-XSRF-TOKEN') {
      const cookie = document.cookie.split(';').map(item => item.trimStart()).find(item => item.startsWith('XSRF-TOKEN='));
      if (cookie) headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)));
    }
    observed = await fetchJztRead(target, config.data, headers, signal, needsVerification);
    if (observed.state !== 'reply') throw new Error('ATOMS read stopped');
    const { text, status, statusText, headers: responseHeaders } = observed;
    return { data: text, status, statusText, headers: responseHeaders, config, request: { responseURL: target, responseText: text } };
  };
  try { await http.postOne(path, body, { realResponse: true, isHandleErr: false, signal, adapter }); }
  catch { /* The captured transport response also covers errors returned by the SDK. */ }
  if (needsVerification()) return { state: 'verification', verification: true };
  return observed ?? { state: 'failure' };
}
`;

export const jztFinancePagePath = /^\/account\/(?:index\.html)?$/;
export const jztFinanceHash = '#/financialRecord';
export const jztFinanceRootId = 'my-app';
export const jztConsumptionPaths = {
  cash: '/financecore/subaccount/cashconsume/list',
  red_packet: '/financecore/subaccount/awardconsume/list',
  commission: '/financecore/subaccount/commissionconsume/list',
  messaging: '/financecore/subaccount/message/cashconsume/list',
  summary: '/financecore/subaccount/consumer/sumCost/query',
  detail: '/financecore/subaccount/deductRecord/details',
} as const;

export function isJztFinance(url: URL) {
  const [route, query] = url.hash.split('?');
  return url.origin === jztOrigin && jztFinancePagePath.test(url.pathname) && route === jztFinanceHash &&
    !url.href.includes('businessFrom') && !url.searchParams.has('trafficSource') && !new URLSearchParams(query).has('trafficSource');
}

export const jztReportRoutes = {
  account: { path: '/rtb/basic/account', api: '/reweb/msa/base/account/list' },
  plan: { path: '/rtb/basic/campaign', api: '/reweb/msa/base/campaign/list' },
  unit: { path: '/rtb/basic/group', api: '/reweb/msa/base/group/list' },
  creative: { path: '/rtb/basic/creative', api: '/reweb/msa/base/ad/list' },
  keyword: { path: '/rtb/basic/keyword', api: '/reweb/msa/orientation/keyword/list' },
  crowd: { path: '/rtb/basic/crowd', api: '/reweb/msa/orientation/crowd/list', legacyOnly: true },
  product_targeting: { path: '/rtb/basic/delivery', api: '/reweb/msa/orientation/commodity/list', tab: 'delivery', legacyOnly: true },
  traffic_package: { path: '/rtb/basic/posPackage', api: '/reweb/msa/orientation/package/list', tab: 'posPackage', legacyOnly: true },
  store: { path: '/rtb/store/shop', api: '/reweb/msa/orientation/store/list', tab: 'shopEffect', legacyOnly: true, effect: true },
  orderEffect: { path: '/rtb/order/index', api: '/reweb/msa/effect/order/list', legacyOnly: true, effect: true },
} as const;

export type JztReportDimension = keyof typeof jztReportRoutes;
export const jztReportPagePath = /^\/report\/(?:index\.html\/?)?$/;

export const jztStorePromotionPages = { kuaiche_insights: '/rtb/insight/storePromo', store_reports: '/store/effect/index' } as const;
export const jztStorePromotionPaths = {
  overview: '/reweb/ka/reportcenter/indicator',
  trend: '/reweb/ka/reportcenter/trendchart',
  day: '/reweb/ka/reportcenter/account/list',
  campaign: '/reweb/ka/reportcenter/campaign/list',
  store: '/reweb/ka/reportcenter/store/list',
} as const;

export function jztStorePromotionPage(url: URL) {
  if (url.origin !== jztOrigin || !jztReportPagePath.test(url.pathname) || url.searchParams.has('trafficSource')) return;
  const [path, query] = url.hash.split('?');
  if (new URLSearchParams(query).has('trafficSource')) return;
  return (Object.keys(jztStorePromotionPages) as Array<keyof typeof jztStorePromotionPages>)
    .find(key => path === '#' + jztStorePromotionPages[key]);
}

export function jztReportDimension(url: URL): JztReportDimension | undefined {
  if (url.origin !== jztOrigin || !jztReportPagePath.test(url.pathname) || url.searchParams.has('trafficSource')) return;
  const [path, query] = url.hash.split('?');
  if (new URLSearchParams(query).has('trafficSource')) return;
  return (Object.keys(jztReportRoutes) as JztReportDimension[]).find(key => path === '#' + jztReportRoutes[key].path);
}

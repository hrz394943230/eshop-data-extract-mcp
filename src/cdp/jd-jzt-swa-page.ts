import { jztApiOrigin, jztOrigin } from './jd-jzt-report-page.js';

export const jztSwaPagePath = /^\/swa\/(?:index\.html\/?)?$/;
export const jztSwaPages = { account: '/report/account', effect: '/report/effect' } as const;
export const jztSwaPaths = { card: '/financecore/user/card', account: '/reweb/swa/account/user/list',
  campaign: '/reweb/swa/account/campaign/list', effect: '/reweb/swa/effect/order/list' } as const;
export type JztSwaPage = keyof typeof jztSwaPages;

export function jztSwaReportPage(url: URL): JztSwaPage | undefined {
  if (url.origin !== jztOrigin || !jztSwaPagePath.test(url.pathname) || url.searchParams.has('trafficSource')) return;
  const [path, query] = url.hash.split('?');
  if (new URLSearchParams(query).has('trafficSource')) return;
  return (Object.keys(jztSwaPages) as JztSwaPage[]).find(page => path === '#' + jztSwaPages[page]);
}

// Retain the page's Vue Resource interceptors with a request-local transport that rejects redirects.
export const jztSwaBrowserRequest = String.raw`
async function postSwaReport(path, body, needsVerification) {
  const target = ${JSON.stringify(jztApiOrigin)} + path;
  if (typeof window.Http?.postOneCross !== 'function') return { state: 'unavailable' };
  let dispatched = false;
  let stopped;
  const check = request => {
    const url = typeof request.getUrl === 'function' ? request.getUrl() : request.url;
    if (new URL(url, location.origin).href !== target || request.method !== 'POST' || request.credentials !== true) {
      throw new Error('Unexpected report transport');
    }
  };
  const before = request => {
    check(request);
    request.timeout = 9500;
    request.client = async outgoing => {
      check(outgoing);
      const headers = new Headers();
      outgoing.headers.forEach((value, key) => headers.append(key, value));
      if (!outgoing.crossOrigin) headers.set('X-Requested-With', 'XMLHttpRequest');
      const response = await fetchJztRead(target, outgoing.getBody(), headers, AbortSignal.timeout(outgoing.timeout), needsVerification);
      if (response.state !== 'reply') {
        stopped = response;
        throw new Error('Report read stopped');
      }
      dispatched = true;
      return outgoing.respondWith(response.text, { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  };
  let response;
  try { response = await window.Http.postOneCross(path, body, before); }
  catch (error) { response = error; }
  if (needsVerification()) return { state: 'verification', verification: true };
  if (stopped) return stopped;
  if (!dispatched || typeof response?.url !== 'string' || new URL(response.url, location.origin).href !== target) return { state: 'failure' };
  const text = typeof response.bodyText === 'string' ? response.bodyText : await response.text?.();
  return { state: 'reply', status: response.status, text };
}
`;

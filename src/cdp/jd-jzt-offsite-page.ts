import { jztApiOrigin, jztOrigin } from './jd-jzt-report-page.js';

export const jztOffsitePagePath = /^\/zwgg\/(?:index\.html)?$/;
export const jztOffsitePaths = { card: '/financecore/user/card', report: '/reweb/zwgg/list', sku: '/reweb/zwgg/account/product/list' } as const;
const aggregateModes: Record<string, number> = {
  ztTxMediaUserId: 9, ztJdMediaUserId: 5, ztBdMediaUserId: 7, ztKsMediaUserId: 6, ztTtMediaUserId: 8,
};
const offsiteHash = /^#(?:\/([1-9]\d{0,29}|zt(?:Tx|Jd|Bd|Ks|Tt)MediaUserId)\/(0|12))?\/dataReport\/(account|effect)$/;
export type JztOffsiteView = 'account' | 'effect';

export function jztOffsitePage(url: URL) {
  if (url.origin !== jztOrigin || !jztOffsitePagePath.test(url.pathname) || url.searchParams.has('trafficSource')) return;
  const [hash, query] = url.hash.split('?');
  if (new URLSearchParams(query).has('trafficSource')) return;
  const match = offsiteHash.exec(hash);
  if (!match) return;
  const [, mediaId = '', system = '12', view] = match;
  const aggregateMode = aggregateModes[mediaId] ?? null;
  if ((system === '0') !== (aggregateMode !== null)) return;
  return { hash, mediaId, system, view: view as JztOffsiteView, aggregateMode };
}

// These read endpoints use the unsigned offsite Vue Resource request variant.
export const jztOffsiteBrowserRequest = String.raw`
function postOffsiteReport(path, body, scope, needsVerification) {
  const target = ${JSON.stringify(jztApiOrigin)} + path;
  const headers = { 'Content-Type': 'application/json', deliverySystemType: scope.system,
    jdMediaUserId: scope.system === '12' ? scope.mediaId : '', siteId: '0' };
  return fetchJztRead(target, JSON.stringify({ ...body, requestFrom: 0 }), headers, AbortSignal.timeout(9500), needsVerification);
}
`;

import type { CookieEntry } from '../cookie/types.js';
import { CdpPageError } from './page-errors.js';

/** Compare applicable scopes in one atomic snapshot, allowing rotation between snapshots. */
export function assertSessionCookieScope(cookies: readonly CookieEntry[], identityUrl: URL, targets: readonly URL[]): void {
  const applies = (cookie: CookieEntry, url: URL) => {
    const host = cookie.domain.replace(/^\./, '');
    const domainMatches = url.hostname === host || (cookie.domain.startsWith('.') && url.hostname.endsWith('.' + host));
    return domainMatches && (url.pathname === cookie.path || (url.pathname.startsWith(cookie.path) &&
      (cookie.path.endsWith('/') || url.pathname[cookie.path.length] === '/')));
  };
  const identityCookies = cookies.filter(cookie => applies(cookie, identityUrl));
  for (const target of [identityUrl, ...targets]) {
    const values = new Map<string, string>();
    for (const cookie of cookies.filter(cookie => applies(cookie, target))) {
      if ((values.has(cookie.name) && values.get(cookie.name) !== cookie.value) ||
          identityCookies.some(identity => identity.name === cookie.name && identity.value !== cookie.value)) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      values.set(cookie.name, cookie.value);
    }
  }
}

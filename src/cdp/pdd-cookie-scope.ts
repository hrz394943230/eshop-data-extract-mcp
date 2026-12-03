import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import { isReportCredentialField } from './report-sanitizer.js';

function isScopeCookie(name: string) {
  return isReportCredentialField(name) || /^(?:pdd_user_(?:id|uin)|mall[_-]?id)$/i.test(name) ||
    /(?:auth|token|session|credential)/i.test(name);
}

/** Different Cookie paths must resolve to the same platform session. */
export async function assertPddCookieScope(probe: PageProbe, urls: readonly string[]) {
  const groups = await Promise.all(urls.map(url => probe.readCookies([url], false)));
  const scopes = groups.map(entries => {
    const map = new Map<string, string>();
    for (const { name, value } of entries) {
      if (!isScopeCookie(name)) continue;
      if (map.has(name) && map.get(name) !== value) throw new CdpPageError('IDENTITY_MISMATCH');
      map.set(name, value);
    }
    return JSON.stringify([...map.entries()].sort(([key], [other]) => key.localeCompare(other)));
  });
  if (scopes.some(scope => scope !== scopes[0])) throw new CdpPageError('IDENTITY_MISMATCH');
  return groups[0] ?? [];
}

import { sycmPageDefinition, sycmSpec } from '../../cdp/merchant-platforms.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import type { PageIdentity, PageProbe } from '../../cdp/page-session.js';
import { createReportSanitizer } from '../../cdp/report-sanitizer.js';
import { sycmNativeCookieUrls } from '../../cdp/sycm-native.js';
import { extractCookiesForPlatform } from '../cdp.js';
import type { PlatformDef } from '../platform.js';
import type { CookieEntry, StoredCookie } from '../types.js';

export async function readMerchantCookieScope(platform: PlatformDef, page: PageProbe, tabId: string, identity: PageIdentity) {
  const pageUrl = await page.evaluate('location.origin + location.pathname');
  if (typeof pageUrl !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const url = new URL(pageUrl);
  if (platform.merchantPage?.classify(url) !== 'supported') throw new CdpPageError('PAGE_UNSUPPORTED');
  const cookies = await extractCookiesForPlatform(platform, tabId, pageUrl);
  const credentialCookies = cookies.cookies.filter(({ name, value }) => {
    if (!platform.merchantIdentityCookieNames?.includes(name)) return true;
    try { return ![identity.accountId, identity.masterAccountId, identity.storeId].includes(decodeURIComponent(value)); }
    catch { return true; }
  });
  const sanitizer = createReportSanitizer(credentialCookies);
  if (!sanitizer.acceptsIdentity(identity) || (platform.merchantPersistAuthorizationScope && identity.authorizationScope !== undefined &&
      sanitizer.text(identity.authorizationScope) !== identity.authorizationScope)) throw new CdpPageError('AUTH_UNVERIFIED');
  return { ...cookies, pageOrigin: url.origin };
}

// MTop and the report host respectively rotate these values inside one verified session.
function isSycmRotatingCookie({ name, domain, path }: CookieEntry): boolean {
  return path === '/' && ((name === 'tfstk' && domain === '.taobao.com') ||
    (name === 'JSESSIONID' && domain === 'sycm.taobao.com'));
}

function isSycmProductCookie({ name, domain, path }: CookieEntry): boolean {
  return name === 'DI_T_' && domain === 'sycm.taobao.com' && path === '/cc/item/view';
}

export function isSycmReportCredential(cookie: CookieEntry): boolean {
  return isSycmRotatingCookie(cookie) || isSycmProductCookie(cookie);
}

function cookieSignature(cookies: CookieEntry[], platformId: string): string {
  return JSON.stringify(cookies.map(cookie => {
    const { name, value, domain, path } = cookie;
    const stableValue = platformId === 'sycm' && isSycmRotatingCookie(cookie) ? null : value;
    return JSON.stringify([name, stableValue, domain, path]);
  }).sort());
}

export async function requireMerchantCookieScope(
  platform: PlatformDef, page: PageProbe, tabId: string, identity: PageIdentity, stored: StoredCookie,
  observeCookies?: (cookies: CookieEntry[]) => void,
): Promise<void> {
  if (identity.accountId !== stored.accountId || identity.masterAccountId !== stored.masterAccountId || identity.businessId !== stored.businessId ||
      identity.storeId !== stored.storeId || identity.brandId !== stored.brandId) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (platform.merchantPersistAuthorizationScope && (!stored.authorizationScope || identity.authorizationScope !== stored.authorizationScope)) {
    throw new CdpPageError('PERMISSION_DENIED');
  }
  const current = await readMerchantCookieScope(platform, page, tabId, identity);
  if (!current.cookieString || current.pageOrigin !== stored.pageOrigin || !Array.isArray(stored.cookies)) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  // The first product-report response may set its own path Cookie after registration.
  const comparableCookies = platform.id === 'sycm' && !stored.cookies.some(isSycmProductCookie)
    ? current.cookies.filter(cookie => !isSycmProductCookie(cookie)) : current.cookies;
  if (cookieSignature(comparableCookies, platform.id) !== cookieSignature(stored.cookies, platform.id)) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  observeCookies?.(current.cookies);
}

export const sycmPlatform: PlatformDef = {
  id: 'sycm',
  merchantPage: sycmPageDefinition,
  cookieUrls: [...sycmSpec.origins],
  merchantRequestUrls: sycmNativeCookieUrls,
  merchantIdentityCookieNames: ['sn'],
  seedUrl: null,
  interactiveRefreshUrl: null,
  silentRefreshAllowed: false,
  extractCsrf: () => '',
  extractTokens: () => ({}),
  // Merchant status uses getValidCookie's verified-page path.
  async checkAccess() { return { valid: false }; },
};

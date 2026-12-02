import { databankAssetExchange, databankBrandExchange, databankPaasExchange } from '../../cdp/databank-page.js';
import { compassMerchantCookieUrls, compassMerchantIdentityCookieUrls } from '../../cdp/douyin-compass.js';
import { feigeMerchantCookieUrls, feigeMerchantIdentityCookieUrls, feigeOrigin } from '../../cdp/douyin-feige.js';
import { fxgMerchantCookieUrls, fxgOrigin } from '../../cdp/douyin-shop-session.js';
import { jztCookieUrls } from '../../cdp/jd-jzt.js';
import { jdShopAccountCookieUrl } from '../../cdp/jd-shop.js';
import { shangzhiCookieUrls } from '../../cdp/jd-shangzhi.js';
import { merchantDefinition, merchantPlatformIds, merchantPlatforms } from '../../cdp/merchant-platforms.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import { readAuthorizedPage, resolvePlatformTab, type PageIdentity, type PageProbe } from '../../cdp/page-session.js';
import { pddAdsCookieUrls } from '../../cdp/pdd-ads.js';
import { pddShopCookieUrls } from '../../cdp/pdd-shop.js';
import { qianchuanIdentityCookieUrls, qianchuanMaterialCookieUrls } from '../../cdp/qianchuan-material.js';
import { createReportSanitizer, reportIdentityCookies } from '../../cdp/report-sanitizer.js';
import { taobaoStarCookieUrls } from '../../cdp/taobao-star.js';
import { sycmNativeCookieUrls } from '../../cdp/sycm-native.js';
import { lingxiCookieUrls } from '../../cdp/xhs-lingxi.js';
import { xhsCredentialFields } from '../../cdp/xhs-note-page.js';
import { pgyCookieUrls, pgyScopedCookiePaths } from '../../cdp/xhs-pgy.js';
import { extractCookiesForPlatform } from '../cdp.js';
import type { PlatformDef } from '../platform.js';
import type { CookieEntry, StoredCookie } from '../types.js';

export async function readMerchantCookieScope(platform: PlatformDef, page: PageProbe, tabId: string, identity: PageIdentity) {
  const pageUrl = await page.evaluate('location.origin + location.pathname');
  if (typeof pageUrl !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const url = new URL(pageUrl);
  if (platform.merchantPage?.classify(url) !== 'supported') throw new CdpPageError('PAGE_UNSUPPORTED');
  const cookies = await extractCookiesForPlatform(platform, tabId, pageUrl);
  const identityUrls = platform.id === 'douyin_compass' ? compassMerchantIdentityCookieUrls :
    platform.id === 'douyin_qianchuan' ? qianchuanIdentityCookieUrls :
    platform.id === 'douyin_shop' && url.origin === feigeOrigin ? feigeMerchantIdentityCookieUrls : null;
  if (identityUrls) {
    const host = new URL(identityUrls[0]).hostname;
    const identityCookies = await page.readCookies(identityUrls, false);
    const values = new Map(identityCookies.map(({ name, value }) => [name, value]));
    if (cookies.cookies.some(({ name, value, domain }) => values.has(name) && values.get(name) !== value &&
        (domain === host || (domain.startsWith('.') && (domain.slice(1) === host || host.endsWith(domain)))))) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
  }
  const credentialCookies = reportIdentityCookies(cookies.cookies, identity, platform.merchantIdentityCookieNames);
  const sanitizer = createReportSanitizer(credentialCookies, [], platform.merchantCredentialFields);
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

const loginEntries: Partial<Record<import('../../cdp/merchant-platforms.js').MerchantPlatformId, NonNullable<PlatformDef['loginEntry']>>> = {
  douyin_shop: { group: 'douyin', url: 'https://fxg.jinritemai.com/ffa/g/stock-manage/list' },
  douyin_compass: { group: 'douyin', url: 'https://compass.jinritemai.com/shop' },
  douyin_qianchuan: { group: 'douyin', url: 'https://qianchuan.jinritemai.com/data/material-analysis' },
  sycm: { group: 'taobao_tmall', url: 'https://sycm.taobao.com/portal/home.htm' },
  taobao_databank: { group: 'taobao_tmall', url: 'https://databank.tmall.com' },
  taobao_live: { group: 'taobao_tmall', url: 'https://liveplatform.taobao.com/restful/index/live/data/' },
  taobao_affiliate_merchant: { group: 'taobao_tmall', url: 'https://ad.alimama.com' },
  taobao_affiliate_partner: { group: 'taobao_tmall', url: 'https://pub.alimama.com/myunion.htm' },
  taobao_star: { group: 'taobao_tmall', url: 'https://adstar.alimama.com/portal/v2/pages/home/index.htm' },
};

export const merchantReportPlatforms = merchantPlatformIds.map(id => {
  const definition = merchantDefinition(id);
  const platform: PlatformDef = {
    id,
    loginEntry: loginEntries[id],
    merchantPage: definition,
    cookieUrls: [...merchantPlatforms[id].origins],
    ...(id === 'sycm' && { merchantRequestUrls: sycmNativeCookieUrls, merchantIdentityCookieNames: ['sn'] }),
    ...(id === 'taobao_databank' && {
      merchantRequestUrls: [databankBrandExchange, databankAssetExchange, databankPaasExchange],
    }),
    ...(id === 'taobao_star' && { merchantRequestUrls: taobaoStarCookieUrls, merchantPersistAuthorizationScope: true }),
    ...(id === 'douyin_compass' && { merchantRequestUrls: compassMerchantCookieUrls }),
    ...(id === 'douyin_shop' && { merchantRequestUrls: (page: URL) => page.origin === fxgOrigin ? fxgMerchantCookieUrls(page) : feigeMerchantCookieUrls }),
    ...(id === 'douyin_qianchuan' && { merchantRequestUrls: qianchuanMaterialCookieUrls }),
    ...(id === 'jd_jzt' && { merchantRequestUrls: jztCookieUrls, merchantIdentityCookieNames: ['pin'] }),
    ...(id === 'jd_shop' && { merchantRequestUrls: [jdShopAccountCookieUrl],
      merchantIdentityCookieNames: ['pin'], merchantPersistAuthorizationScope: true }),
    ...(id === 'jd_shangzhi' && { merchantRequestUrls: shangzhiCookieUrls, merchantIdentityCookieNames: ['pin', 'bs', 'bs_child'] }),
    ...(id === 'pdd_ads' && { merchantRequestUrls: pddAdsCookieUrls }),
    ...(id === 'pdd_shop' && { merchantRequestUrls: pddShopCookieUrls, merchantPersistAuthorizationScope: true }),
    ...(id === 'xhs_lingxi' && { merchantRequestUrls: lingxiCookieUrls, merchantCredentialFields: xhsCredentialFields }),
    ...(id === 'xhs_pgy' && { merchantRequestUrls: pgyCookieUrls, merchantScopedCookiePaths: pgyScopedCookiePaths,
      merchantCredentialFields: xhsCredentialFields }),
    seedUrl: null,
    interactiveRefreshUrl: null,
    silentRefreshAllowed: false,
    extractCsrf: () => '',
    extractTokens: () => ({}),
    async checkAccess(_cookieString, _csrf, _tokens, context) {
      const stored = context?.stored;
      if (stored?.authSource !== 'merchant_platform_login') return { valid: false };
      return readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition, context?.tabId) }, async (page, tabId, identity) => {
        await requireMerchantCookieScope(platform, page, tabId, identity, stored);
        return { valid: true, accountId: identity.accountId };
      });
    },
  };
  return platform;
});

import { z } from 'zod';
import { assertMerchantPageAccessNotice, assertPlatformVerifiedMerchantDom } from './merchant-page.js';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';
import { assertPddCookieScope } from './pdd-cookie-scope.js';
import { createReportSanitizer } from './report-sanitizer.js';

export const pddShopOrigin = 'https://mms.pinduoduo.com';
const accountUrl = pddShopOrigin + '/janus/api/new/userinfo';
const shopUrl = pddShopOrigin + '/earth/api/mallInfo/commonMallInfo';
export const pddShopCookieUrls = [accountUrl, shopUrl] as const;
const identityId = z.string().regex(/^[1-9]\d{0,29}$/);
export const pddShopContextSchema = {
  account_id: identityId, shop_id: identityId, shop_name: z.string().max(2000).nullable(),
  role_id: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER), is_mall_owner: z.boolean().nullable(),
};
const profileSchema = z.strictObject(pddShopContextSchema);
type Profile = z.infer<typeof profileSchema>;

const identityScope = (profile: Profile) => `pdd_shop:${profile.role_id}:${String(profile.is_mall_owner)}`;

function supportedShopPage(url: URL) {
  return url.origin === pddShopOrigin && !url.username && !url.password &&
    !/^\/(?:janus|earth)\/api(?:\/|$)/.test(url.pathname);
}

export function pddShopPageDefinition(base: PageDefinition): PageDefinition {
  return {
    classify: url => supportedShopPage(url) ? base.classify(url) : undefined,
    async identify(page) {
      const profile = await readProfile(page);
      const identity = { accountId: profile.account_id, storeId: profile.shop_id, authorizationScope: identityScope(profile) };
      await assertPlatformVerifiedMerchantDom(page, identity, true);
      return identity;
    },
  };
}

async function readProfile(page: PageProbe): Promise<Profile> {
  await assertMerchantPageAccessNotice(page);
  const href = await page.evaluate('location.href');
  if (typeof href !== 'string' || !supportedShopPage(new URL(href))) throw new CdpPageError('PAGE_UNSUPPORTED');
  const pageUrl = new URL(href);
  const cookieUrls = [pageUrl.origin + pageUrl.pathname, ...pddShopCookieUrls];
  const scopedCookies = await assertPddCookieScope(page, cookieUrls);
  const response = await page.evaluate(String.raw`(async () => {
    const accountUrl = ${JSON.stringify(accountUrl)};
    const shopUrl = ${JSON.stringify(shopUrl)};
    const needsVerification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    const verification = {state:'verification',verification:true};
    const signal = AbortSignal.timeout(9500);
    async function read(url, method) {
      if (needsVerification()) return verification;
      let response;
      try {
        response = await fetch(url, { method, credentials:'same-origin', cache:'no-store', redirect:'manual', signal,
          headers:{Accept:'application/json', ...(method === 'POST' ? {'Content-Type':'application/json'} : {})},
          ...(method === 'POST' ? {body:'{}'} : {}) });
      } catch { return needsVerification() ? verification : {state:'redirect',opaqueRedirect:true}; }
      if (needsVerification()) return verification;
      if (response.type === 'opaqueredirect') return {state:'redirect',opaqueRedirect:true};
      if (response.url !== url) return {state:'unverified'};
      let body;
      try {
        body = JSON.parse(await response.text(), (key, value, context) =>
          typeof value === 'number' && !Number.isSafeInteger(value) && ['id','mall_id'].includes(key) ? context?.source : value);
      } catch { /* Login, permission and verification pages can return a non-JSON response. */ }
      if (needsVerification() || hasVerificationPayload(body)) return verification;
      const codes = [body?.error_code, body?.errorCode].filter(code => code != null).map(code =>
        typeof code === 'number' || (typeof code === 'string' && /^-?\d+$/.test(code)) ? Number(code) : NaN);
      if (codes.some(code => [8, 54001].includes(code))) return verification;
      if (codes.includes(43001) || response.status === 401) return { state:'expired' };
      if (response.status === 403) return { state:'denied' };
      if (!response.ok || !body || typeof body !== 'object' || Array.isArray(body) || body.success === false || codes.some(code => code !== 0)) {
        return { state:'unverified' };
      }
      return { state:'ready', body };
    }
    const account = await read(accountUrl,'POST');
    if (account.state !== 'ready') return account;
    const shop = await read(shopUrl,'GET');
    if (shop.state !== 'ready') return shop;
    const identifier = value => {
      const id = typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : '';
      return /^[1-9]\d{0,29}$/.test(id) ? id : null;
    };
    const user = account.body.success === true ? account.body.result : null;
    const mall = shop.body;
    const account_id = identifier(user?.id);
    const shop_id = identifier(mall.mall_id);
    const actorShop = identifier(user?.mall_id);
    if (!account_id || !shop_id || !actorShop || !Number.isSafeInteger(user?.roleId) || user.roleId < 0) return { state:'unverified' };
    const url = new URL(location.href);
    const hashQuery = url.hash.indexOf('?');
    const querySets = [url.searchParams, new URLSearchParams(hashQuery < 0 ? '' : url.hash.slice(hashQuery + 1))];
    const selectedStores = querySets.flatMap(query => ['mallId','mall_id','shopId','shop_id','storeId','store_id'].flatMap(key => query.getAll(key)));
    if (actorShop !== shop_id || selectedStores.some(value => identifier(value) !== shop_id)) return { state:'mismatch' };
    const shop_name = typeof mall.mall_name === 'string' && mall.mall_name.length <= 2000 ? mall.mall_name.trim() || null : null;
    return { state:'ok', profile:{ account_id, shop_id, shop_name, role_id:user.roleId,
      is_mall_owner:typeof user.mallOwner === 'boolean' ? user.mallOwner : null } };
  })()`, 'isolated', 12_000, isBrowserVerificationResult, value => isBrowserOpaqueRedirect(value) ? 'http' : false);
  const afterCookies = await assertPddCookieScope(page, cookieUrls);
  if (response && typeof response === 'object' && 'state' in response) {
    switch (response.state) {
      case 'ok': {
        const profile = profileSchema.safeParse('profile' in response ? response.profile : null);
        if (profile.success) {
          const sanitizer = createReportSanitizer([...scopedCookies, ...afterCookies]);
          const role = String(profile.data.role_id);
          if (sanitizer.text(role) === role && sanitizer.acceptsIdentity({accountId:profile.data.account_id,storeId:profile.data.shop_id})) {
            return profile.data;
          }
        }
        break;
      }
      case 'verification': throw new CdpPageError('PLATFORM_VERIFICATION');
      case 'expired': throw new CdpPageError('AUTH_EXPIRED');
      case 'denied': throw new CdpPageError('PERMISSION_DENIED');
      case 'mismatch': throw new CdpPageError('IDENTITY_MISMATCH');
    }
  }
  throw new CdpPageError('AUTH_UNVERIFIED');
}

export async function readPddShopContext(page: PageProbe, identity: PageIdentity, clean: (value: string) => string) {
  const profile = await readProfile(page);
  if (profile.account_id !== identity.accountId || profile.shop_id !== identity.storeId) throw new CdpPageError('IDENTITY_MISMATCH');
  if (identityScope(profile) !== identity.authorizationScope) throw new CdpPageError('PERMISSION_DENIED');
  return { ...profile, shop_name: profile.shop_name !== null && clean(profile.shop_name) === profile.shop_name ? profile.shop_name : null };
}

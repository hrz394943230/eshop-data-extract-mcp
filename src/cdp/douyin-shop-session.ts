import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import type { CookieEntry } from '../cookie/types.js';
import { assertSessionCookieScope } from './session-cookie-scope.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';

export const fxgOrigin = 'https://fxg.jinritemai.com';
const profileUrl = new URL('/common/index/index?appid=1', fxgOrigin);
const fxgMerchantIdentityCookieUrls = [profileUrl.origin + profileUrl.pathname];
const menuPath = '/byteshop/menu/list/v2';
export const fxgHomeUrl = fxgOrigin + '/ffa/mshop/homepage/index';
export const fxgInventorySurface = {
  paths:['/ffa/g/stock-manage/list','/ffa/morder/stock-manage/list'],
  requests:['/stock/index/list_new'],
  client:{appid:'1',_bid:'ffa_goods'},
} as const;
export const fxgAftersaleSurface = {
  paths:['/ffa/merchant-aftersale-workbench/aftersale/list','/ffa/maftersale/aftersale/list'],
  requests:['/shopuser/aftersale/getAfterSaleListShowConfig','/after_sale/pc/list'],
  client:{appid:'1',_bid:'ffa_aftersale',aid:'4272',aftersale_platform_source:'fxg'},
} as const;
const fxgHomeSurface = { paths: ['/ffa/mshop/homepage/index'], requests: [], client: { appid: '1' } } as const;
export const fxgApiEntryUrls = [fxgHomeUrl];
type Surface = typeof fxgInventorySurface | typeof fxgAftersaleSurface | typeof fxgHomeSurface;

function pagePaths(surface: Surface) {
  return [...surface.paths, ...fxgHomeSurface.paths].flatMap(path => [path,path+'/']);
}
export function isFxgSurface(url: URL, surface: Surface) {
  return url.origin === fxgOrigin && !url.username && !url.password && pagePaths(surface).includes(url.pathname);
}
function fxgSurface(url: URL) {
  return [fxgHomeSurface,fxgInventorySurface,fxgAftersaleSurface].find(surface => isFxgSurface(url,surface));
}
function requestUrls(surface?: Surface) {
  const requests = surface === fxgHomeSurface ? [...fxgInventorySurface.requests,...fxgAftersaleSurface.requests] : surface?.requests ?? [];
  return [profileUrl.origin + profileUrl.pathname,fxgOrigin + menuPath,...requests.map(path => fxgOrigin + path)];
}
export function fxgMerchantCookieUrls(page: URL) {
  return requestUrls(fxgSurface(page));
}

/** Compare path scopes inside one browser Cookie snapshot, never across rotation times. */
export function assertFxgCookieScope(cookies: readonly CookieEntry[], page: URL): void {
  assertSessionCookieScope(cookies, new URL(fxgMerchantIdentityCookieUrls[0]),
    [page, ...fxgMerchantCookieUrls(page).map(value => new URL(value))]);
}

export const fxgIdPattern = /^[1-9]\d{0,31}$/;
export function fxgObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
export function fxgId(value: unknown) {
  return typeof value === 'string' && fxgIdPattern.test(value) ? value : undefined;
}
export function fxgInteger(value: unknown) {
  if (typeof value === 'string' && /^-?(?:0|[1-9]\d*)$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

const shopFields = ['shop_id', 'shopId', 'ShopId'];
const identifierFields = ['id',...shopFields,'sub_toutiao_id','toutiao_id','product_id','sku_id','after_sale_id','shop_order_id','sku_order_id'];
const quantityFields = ['total','on_sell','reserver','apply_time','refund_amount','return_quantity','after_sale_type','after_sale_status','is_multi_refund'];
const codeFields = ['code','status_code','st','status','errno','err_code','St'];
const profileCodeFields = ['status_code','code','st'];

async function request(page: PageProbe, surface: Surface, expected: PageIdentity | null, report: string, outputLimit: number) {
  const packet = fxgObject(await page.evaluate(String.raw`(async () => {
    const origin = ${JSON.stringify(fxgOrigin)};
    if (location.origin !== origin || !${JSON.stringify(pagePaths(surface))}.includes(location.pathname)) return {outsidePage:true};
    const initialHref = location.href;
    const verification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    const codes = ${JSON.stringify(codeFields)};
    const ids = ${JSON.stringify(identifierFields)};
    const shopFields = ${JSON.stringify(shopFields)};
    const quantities = ${JSON.stringify(quantityFields)};
    function statusOnly({status,httpStatus,tooLarge,verification,opaqueRedirect,outsidePage,changed,pageChanged}) {
      return {status,httpStatus,tooLarge,verification,opaqueRedirect,outsidePage,changed,pageChanged};
    }
    async function read(target,limit,body,statusFields) {
      if (verification()) return {verification:true};
      if (location.href !== initialHref) return {pageChanged:true};
      const response = await fetch(target,{credentials:'same-origin',redirect:'manual',cache:'no-store',
        ...(body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
      if (verification()) return {verification:true};
      if (location.href !== initialHref) return {pageChanged:true};
      if (response.type === 'opaqueredirect') return {opaqueRedirect:true};
      const text = await response.text();
      if (verification()) return {verification:true};
      if (location.href !== initialHref) return {pageChanged:true};
      const oversized = text.length > limit;
      function revive(key,value,context) {
        if (typeof value !== 'number') return value;
        const raw = context?.source;
        if (ids.includes(key)) return typeof raw === 'string' && /^(?:0|[1-9]\d{0,31})$/.test(raw) ? raw : 'invalid-id';
        if (quantities.includes(key)) return typeof raw === 'string' && /^-?(?:0|[1-9]\d*)$/.test(raw) ? raw : 'invalid-count';
        if (codes.includes(key) || key === 'error_code') {
          return typeof raw === 'string' && /^-?\d{1,12}$/.test(raw) ? raw : 'invalid-status';
        }
        return value;
      }
      let payload;
      try { payload = JSON.parse(text,oversized ? undefined : revive); } catch { /* A malformed body has no usable report. */ }
      const appData = payload?.data;
      if (verification() || hasVerificationPayload(payload)) return {verification:true};
      const message = ['msg','message','status_message','error_msg','err_msg'].map(key => payload?.[key]).find(value => value != null);
      if (message === '您无操作权限，请联系主账号管理员开设权限') return {httpStatus:403};
      if (!response.ok) return {httpStatus:response.status};
      if (oversized) return {tooLarge:true};
      const status = statusFields.map(key => payload?.[key]).find(value => value != null);
      return {status:typeof status === 'string' && /^-?\d{1,12}$/.test(status) ? status : null,
        data:appData,shopClaims:[payload,appData].flatMap(scope => shopFields.filter(key => Object.hasOwn(scope ?? {},key))
          .map(key => scope[key])), total:payload?.total,totalMissing:!Object.hasOwn(payload ?? {},'total')};
    }
    const profileTarget = new URL(${JSON.stringify(profileUrl.href)});
    profileTarget.searchParams.set('_',String(Date.now()));
    const session = await read(profileTarget,300000,undefined,${JSON.stringify(profileCodeFields)});
    if (session.status !== '0') return statusOnly(session);
    const expected = ${JSON.stringify(expected)};
    const profile = session.data;
    const sub = profile?.sub_toutiao_id;
    const asId = value => typeof value === 'string' && /^[1-9]\d{0,31}$/.test(value) ? value : null;
    const operator = asId(sub === undefined || sub === null || sub === '' || sub === '0' ? profile?.toutiao_id : sub);
    const store = asId(profile?.id);
    const token = profile?.token;
    if (!expected) {
      if (typeof token === 'string' && token && [operator,store].some(value => value?.includes(token))) return {unverified:true};
      return {status:session.status,accountId:operator,storeId:store};
    }
    if (operator !== expected.accountId || store !== expected.storeId) return {changed:true};
    if (typeof token !== 'string' || !token.trim() || token.length > 2048) return {unverified:true};
    const tokenForms = [token,encodeURIComponent(token)];
    const clean = value => typeof value === 'string' || typeof value === 'number' ?
      (tokenForms.some(form => String(value).includes(form)) ? null : value) : null;
    // The official menu response distinguishes product permission from authentication.
    // Native status enum: 1 = Normal, 2 = SubUserNoPermission, 6 = SubUserAuthRemove.
    const menuUrl = new URL(${JSON.stringify(menuPath)},origin);
    menuUrl.searchParams.set('appid','1');
    menuUrl.searchParams.set('_bid','fxg_admin');
    menuUrl.searchParams.set('__token',token);
    const menu = await read(menuUrl,2000000,undefined,['code','st']);
    if (menu.status !== '0') return statusOnly(menu);
    if (!Array.isArray(menu.data?.menu_list)) return {unverified:true};
    const statuses = new Set();
    const visit = nodes => {
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (typeof node.url === 'string') {
          try {
            const target = new URL(node.url,origin);
            if (target.origin === origin && ${JSON.stringify(surface.paths)}.includes(target.pathname.replace(/\/$/,''))) {
              statuses.add(String(node.status));
            }
          } catch { /* An invalid menu URL grants no permission. */ }
        }
        if (Array.isArray(node.children)) visit(node.children);
        if (Array.isArray(node.page_list)) visit(node.page_list);
      }
    };
    visit(menu.data.menu_list);
    if (statuses.size > 1) return {unverified:true};
    if (statuses.has('2') || statuses.has('6')) return {httpStatus:403};
    // A missing menu entry does not grant access: the report endpoint must still authorize the read.
    if (statuses.size && !statuses.has('1')) return {outsidePage:true};
    async function readReport(location,body) {
      const url = new URL(location,origin);
      if (url.origin !== origin || !${JSON.stringify(surface.requests)}.includes(url.pathname)) return {outsidePage:true};
      for (const [name,value] of Object.entries(${JSON.stringify(surface.client)})) url.searchParams.set(name,value);
      url.searchParams.set('__token',token);
      const result = await read(url,2000000,body,${JSON.stringify(surface === fxgAftersaleSurface ? codeFields : profileCodeFields)});
      if (result.shopClaims?.some(claim => claim !== store)) return {changed:true};
      return {...result,status:clean(result.status),total:clean(result.total)};
    }
    ${report}
  })()`, 'isolated', outputLimit, isBrowserVerificationResult, isBrowserOpaqueRedirect));
  if (packet?.pageChanged) throw new CdpPageError('PAGE_CHANGED');
  if (packet?.outsidePage) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (packet?.tooLarge) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  if (packet?.verification) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (packet?.changed) throw new CdpPageError('IDENTITY_MISMATCH');
  if (packet?.unverified) throw new CdpPageError('AUTH_UNVERIFIED');
  if (packet?.unsupportedFilter) throw new CdpPageError('REPORT_FILTER_INVALID');
  const code = fxgInteger(packet?.status);
  if (packet?.httpStatus === 401 || code === 10005 || code === 10008 || /^6\d{4}0901$/.test(String(code))) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  // INVALID_TOKEN is distinct from INVALID_LOGIN / STALE_LOGIN in the official client.
  if (code === 10010 || /^6\d{4}0902$/.test(String(code))) throw new CdpPageError('AUTH_UNVERIFIED');
  if (packet?.httpStatus === 403) throw new CdpPageError('PERMISSION_DENIED');
  if (code !== 0 || !packet) throw new CdpPageError('PAGE_READ_FAILED');
  return packet;
}

export function fxgShopPageDefinition(base: PageDefinition): PageDefinition {
  return {
    ...base,
    async identify(page) {
      const href = await page.evaluate('location.href');
      const surface = typeof href === 'string' ? fxgSurface(new URL(href)) : undefined;
      if (!surface) return base.identify(page);
      const profile = await request(page,surface,null,'',1000);
      const accountId = fxgId(profile.accountId);
      const storeId = fxgId(profile.storeId);
      if (!accountId || !storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const identity = {accountId, storeId};
      return identity;
    },
  };
}

export async function readFxgReport(page: PageProbe, surface: Surface, identity: PageIdentity, read: string, outputLimit: number) {
  const result = await request(page,surface,identity,read,outputLimit);
  return result;
}

export function fxgPagination(count: number | null, countMissing: boolean, page: number, pageSize: number, rows: number) {
  const offset = (page - 1) * pageSize;
  const expected = count !== null && count >= 0 ? Math.min(pageSize, Math.max(0,count - offset)) : null;
  const total_rows = expected === rows ? count : null;
  const has_next = total_rows === null ? (countMissing && rows === 0 ? false : null) : total_rows > offset + pageSize;
  return {total_rows,has_next,status:rows ? 'results' as const : 'empty' as const};
}

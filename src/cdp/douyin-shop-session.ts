import { assertMerchantPageAccessNotice, assertPlatformVerifiedMerchantDom, visibleFunctions } from './merchant-page.js';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult, isPlatformVerification } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';

export const fxgOrigin = 'https://fxg.jinritemai.com';
const profileUrl = new URL('/common/index/index?appid=1', fxgOrigin);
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
type Surface = typeof fxgInventorySurface | typeof fxgAftersaleSurface | typeof fxgHomeSurface;

function pagePaths(surface: Surface) {
  return surface.paths.flatMap(path => [path,path+'/']);
}
export function isFxgSurface(url: URL, surface: Surface) {
  return url.origin === fxgOrigin && !url.username && !url.password && pagePaths(surface).includes(url.pathname);
}
function fxgSurface(url: URL) {
  return [fxgInventorySurface,fxgAftersaleSurface,fxgHomeSurface].find(surface => isFxgSurface(url,surface));
}
function requestUrls(surface?: Surface) {
  return [profileUrl.origin + profileUrl.pathname,...(surface?.requests ?? []).map(path => fxgOrigin + path)];
}
export function fxgMerchantCookieUrls(page: URL) {
  return requestUrls(fxgSurface(page));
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
  await assertMerchantPageAccessNotice(page);
  const packet = fxgObject(await page.evaluate(String.raw`(async () => {
    const origin = ${JSON.stringify(fxgOrigin)};
    if (location.origin !== origin || !${JSON.stringify(pagePaths(surface))}.includes(location.pathname)) return {outsidePage:true};
    const verification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    const codes = ${JSON.stringify(codeFields)};
    const ids = ${JSON.stringify(identifierFields)};
    const shopFields = ${JSON.stringify(shopFields)};
    const quantities = ${JSON.stringify(quantityFields)};
    function statusOnly({status,httpStatus,tooLarge,verification,opaqueRedirect,outsidePage,changed}) {
      return {status,httpStatus,tooLarge,verification,opaqueRedirect,outsidePage,changed};
    }
    async function read(target,limit,body,statusFields) {
      if (verification()) return {verification:true};
      const response = await fetch(target,{credentials:'same-origin',redirect:'manual',cache:'no-store',
        ...(body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
      if (verification()) return {verification:true};
      if (response.type === 'opaqueredirect') return {opaqueRedirect:true};
      const text = await response.text();
      if (verification()) return {verification:true};
      const oversized = text.length > limit;
      function revive(key,value,context) {
        if (typeof value !== 'number') return value;
        const raw = context?.source;
        if (ids.includes(key)) return typeof raw === 'string' && /^(?:0|[1-9]\d{0,31})$/.test(raw) ? raw : 'invalid-id';
        if (quantities.includes(key)) return typeof raw === 'string' && /^-?(?:0|[1-9]\d*)$/.test(raw) ? raw : 'invalid-count';
        if (codes.includes(key) || key === 'error_code') {
          return typeof raw === 'string' && /^\d{1,12}$/.test(raw) ? raw : 'invalid-status';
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
      return {status:typeof status === 'string' && /^\d{1,12}$/.test(status) ? status : null,
        data:appData,shopClaims:[payload,appData].flatMap(scope => shopFields.filter(key => Object.hasOwn(scope ?? {},key))
          .map(key => scope[key])), total:payload?.total,totalMissing:!Object.hasOwn(payload ?? {},'total')};
    }
    const session = await read(${JSON.stringify(profileUrl.href)},300000,undefined,${JSON.stringify(profileCodeFields)});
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
  })()`, 'isolated', outputLimit, isBrowserVerificationResult, isBrowserOpaqueRedirect).catch(async error => {
    if (!isPlatformVerification(error)) await assertMerchantPageAccessNotice(page);
    throw error;
  }));
  await assertMerchantPageAccessNotice(page);
  if (packet?.outsidePage) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (packet?.tooLarge) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  if (packet?.verification) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (packet?.changed) throw new CdpPageError('IDENTITY_MISMATCH');
  if (packet?.unverified) throw new CdpPageError('AUTH_UNVERIFIED');
  if (packet?.unsupportedFilter) throw new CdpPageError('REPORT_FILTER_INVALID');
  const code = fxgInteger(packet?.status);
  if (packet?.httpStatus === 401 || code === 10005 || code === 10008 || code === 10010 || /^6\d{4}090[12]$/.test(String(code))) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  if (packet?.httpStatus === 403) throw new CdpPageError('PERMISSION_DENIED');
  if (code !== 0 || !packet) throw new CdpPageError('PAGE_READ_FAILED');
  return packet;
}

async function requireSameFxgCookies(page: PageProbe, surface: Surface) {
  const cookies = await Promise.all([
    page.readCookies([]),
    ...requestUrls(surface).map(url => page.readCookies([url], false)),
  ]);
  const signatures = cookies.map(entries => {
    const values = new Map<string,string>();
    for (const {name,value} of entries) {
      if (values.has(name) && values.get(name) !== value) throw new CdpPageError('IDENTITY_MISMATCH');
      values.set(name,value);
    }
    return JSON.stringify([...values].sort(([left],[right]) => left.localeCompare(right)));
  });
  if (!signatures.every(signature => signature === signatures[0])) throw new CdpPageError('IDENTITY_MISMATCH');
}

export function fxgShopPageDefinition(base: PageDefinition): PageDefinition {
  return {
    ...base,
    async identify(page) {
      const href = await page.evaluate('location.href');
      const surface = typeof href === 'string' ? fxgSurface(new URL(href)) : undefined;
      if (!surface) return base.identify(page);
      if (new URL(href as string).pathname.replace(/\/$/,'') === '/ffa/morder/stock-manage/list') {
        const denied = await page.evaluate(`(() => {
          ${visibleFunctions}
          return [...document.querySelectorAll('[class*="noAuthWrapper"] [class*="headerTitle"]')]
            .some(node => visible(node) && node.textContent.trim() === '抱歉，你所属的岗位没有访问该页面的权限');
        })()`);
        if (denied) throw new CdpPageError('PERMISSION_DENIED');
        // A readable sample of the new inventory application is still required.
        throw new CdpPageError('PAGE_UNSUPPORTED');
      }
      await requireSameFxgCookies(page,surface);
      const profile = await request(page,surface,null,'',1000);
      const accountId = fxgId(profile.accountId);
      const storeId = fxgId(profile.storeId);
      if (!accountId || !storeId) throw new CdpPageError('AUTH_UNVERIFIED');
      const identity = {accountId, storeId};
      await assertPlatformVerifiedMerchantDom(page,identity);
      return identity;
    },
  };
}

export async function readFxgReport(page: PageProbe, surface: Surface, identity: PageIdentity, read: string, outputLimit: number) {
  await requireSameFxgCookies(page,surface);
  const result = await request(page,surface,identity,read,outputLimit);
  await requireSameFxgCookies(page,surface);
  return result;
}

export function fxgPagination(count: number | null, countMissing: boolean, page: number, pageSize: number, rows: number) {
  const offset = (page - 1) * pageSize;
  const expected = count !== null && count >= 0 ? Math.min(pageSize, Math.max(0,count - offset)) : null;
  const total_rows = expected === rows ? count : null;
  const has_next = total_rows === null ? (countMissing && rows === 0 ? false : null) : total_rows > offset + pageSize;
  return {total_rows,has_next,status:rows ? 'results' as const : 'empty' as const};
}

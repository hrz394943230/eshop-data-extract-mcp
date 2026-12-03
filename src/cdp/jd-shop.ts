import { z } from 'zod';
import { storedAccountIdPattern } from '../cookie/types.js';
import { assertMerchantPageAccessNotice, inspectMerchantDomIdentity, visibleFunctions } from './merchant-page.js';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';

export const jdShopOrigin = 'https://shop.jd.com';
const passportOrigin = 'https://passport.shop.jd.com';
const passportVerificationPath = /^\/(?:captcha|verify|verification)(?:[/.-]|$)/i;
const portalPath = /^\/jdm(?:\/|$)/;
const portalAssets = 'https://storage.360buyimg.com/shop-pageframe/micro-app/pedestal/prod/';
const portalClients = [
  ['0.1.62-master.3486376', 'index-ZkJoijqQ.js', 'vendor-IZQHy49C.js'],
  ['0.1.63-master.d3999dd', 'index-fOUJe5PJ.js', 'vendor-Dvvq8P55.js'],
].map(([version, entry, client]) => ({
  entry: `${portalAssets}${version}/assets/${entry}`,
  client: `${portalAssets}${version}/assets/${client}`,
}));
const accountService = '/dsm/dsm.shop.pageframe.navigation.accountFacade.findAccountInfo';
const portalAppId = '1VLIXQT5B1IEYHXSVHRV';
export const jdShopAccountCookieUrl = 'https://sff.jd.com/api';
const jdId = z.string().regex(/^[1-9]\d{0,29}$/);
const fieldCode = z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/);
const business = z.strictObject({business_id:jdId,business_type:z.int().nonnegative(),business_field:fieldCode});
export const jdShopContextOutput = business.extend({
  account_id:z.string().regex(storedAccountIdPattern),
  store_id:jdId.nullable(),
});

export function isJdShopPortal(url: URL) {
  return url.origin === jdShopOrigin && !url.username && !url.password && portalPath.test(url.pathname);
}

export function isJdShopOrderList(url: URL) {
  return isJdShopPortal(url) && /^\/jdm\/trade\/orders\/order-list\/?$/.test(url.pathname);
}

async function readPortalScope(page: PageProbe) {
  const groups = await Promise.all([page.readCookies([]),page.readCookies([jdShopAccountCookieUrl],false)]);
  const scopes = groups.map(cookies => {
    const pins = new Set<string>();
    const credentials = new Set<string>();
    for (const {name,value} of cookies) {
      if (name === 'thor') credentials.add(value);
      if (name !== 'pin') continue;
      try { pins.add(decodeURIComponent(value)); }
      catch { throw new CdpPageError('IDENTITY_MISMATCH'); }
    }
    if (pins.size > 1 || credentials.size > 1) throw new CdpPageError('IDENTITY_MISMATCH');
    const [pin] = pins;
    if (pin !== undefined && !storedAccountIdPattern.test(pin)) throw new CdpPageError('IDENTITY_MISMATCH');
    return {pin,credential:[...credentials][0]};
  });
  const [local,service] = scopes;
  if (!local.pin && !service.pin) throw new CdpPageError('AUTH_UNVERIFIED');
  if (local.pin !== service.pin || local.credential !== service.credential) throw new CdpPageError('IDENTITY_MISMATCH');
  if (!local.pin) throw new CdpPageError('AUTH_UNVERIFIED');
  return {accountId:local.pin,credential:local.credential};
}

async function readPortalAccount(page: PageProbe) {
  await assertMerchantPageAccessNotice(page);
  const href = await page.evaluate('location.href');
  if (typeof href !== 'string' || !isJdShopPortal(new URL(href))) throw new CdpPageError('PAGE_UNSUPPORTED');
  const before = await readPortalScope(page);
  const getActor = async () => {
    const current = await inspectMerchantDomIdentity(page, false, true);
    if (current && current.accountId !== before.accountId) throw new CdpPageError('IDENTITY_MISMATCH');
    return current;
  };
  const initialActor = await getActor();
  const selected = await page.evaluate(String.raw`(async () => {
    const verification = () => ${browserHasVerificationNotice};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    const stopped = {state:'verification', verification:true};
    if (verification()) return stopped;
    const entries = new Set([...document.scripts].filter(script => script.type === 'module').map(script => script.src));
    const preloads = new Set([...document.querySelectorAll('link[rel="modulepreload"]')].map(link => link.href));
    const builds = ${JSON.stringify(portalClients)}.filter(build => entries.has(build.entry) && preloads.has(build.client));
    if (builds.length !== 1) return {state:'unverified'};
    const service = ${JSON.stringify(accountService)};
    const appId = ${JSON.stringify(portalAppId)};
    const gateway = new URL(${JSON.stringify(jdShopAccountCookieUrl)});
    let transportFailed = false;
    const resultCode = value => typeof value === 'number' && Number.isSafeInteger(value) || typeof value === 'string' ? String(value) : '';
    function responseState(response) {
      const body = response?.rawData ?? response?.data;
      if (verification() || hasVerificationPayload(body)) return 'verification';
      if (body?.redirectUrl) {
        try {
          const location = new URL(body.redirectUrl,${JSON.stringify(jdShopOrigin)});
          if ([${JSON.stringify(passportOrigin)},'https://passport.jd.com',${JSON.stringify(jdShopOrigin)}].includes(location.origin) &&
              ${passportVerificationPath}.test(location.pathname)) return 'verification';
        } catch { /* The original location is kept for manual verification. */ }
      }
      if (response?.status === 401 || resultCode(body?.code) === '1001') return 'expired';
      if (response?.status === 403) return 'denied';
    }
    try {
      const mod = await import(builds[0].client);
      if (verification()) return stopped;
      const client = mod.c.create();
      client.use(new mod.D({appId,platform:'pc',apiVersion:'1.0',clientInfo:{terminal:'0'}}));
      const response = await client.post(service,{},{
        plugin:{dsm:{noRedirect:true}},headers:{'jm-platform':'web','dsm-fv':'0.0.0'},timeout:6000,
        adapter: async config => {
          const target = new URL(config.url, config.baseURL || location.origin);
          const confirmed = {api:service.slice('/dsm/'.length),appId,v:'1.0'};
          if (target.origin !== gateway.origin || target.pathname !== gateway.pathname || target.username || target.password || target.hash ||
              Object.entries(confirmed).some(([key,value]) => target.searchParams.getAll(key).length !== 1 || target.searchParams.get(key) !== value) ||
              config.method !== 'post' || config.withCredentials !== true || typeof config.data !== 'string') {
            throw new Error('Unexpected account transport');
          }
          if (verification()) throw new Error('Verification required');
          const headers = new Headers(config.headers?.toJSON?.() ?? config.headers);
          let reply;
          try {
            reply = await fetch(target.href,{method:'POST',headers,credentials:'include',redirect:'manual',
              signal:AbortSignal.timeout(6000),body:config.data});
          } catch (error) {
            transportFailed = true;
            throw error;
          }
          if (reply.type === 'opaqueredirect') {
            transportFailed = true;
            throw new Error('Account request redirected');
          }
          if (reply.url !== target.href || reply.redirected) throw new Error('Unexpected account response URL');
          return {data:await reply.text(),status:reply.status,statusText:reply.statusText,headers:Object.fromEntries(reply.headers),
            config,request:{responseURL:reply.url}};
        },
      });
      const state = responseState(response);
      if (state === 'verification') return stopped;
      if (state) return {state};
      const data = response?.data;
      if (!data || !Array.isArray(data.belongVos)) return {state:'unverified'};
      const typeCode = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value :
        typeof value === 'string' && /^\d{1,8}$/.test(value) ? Number(value) : null;
      const type = typeCode(data.currentBelongType);
      if (type === null) return {state:'unverified'};
      const matches = data.belongVos.filter(item => typeCode(item?.belongType) === type);
      if (matches.length !== 1) return {state:'unverified'};
      const item = matches[0];
      const biz = typeof item.belongBizId === 'string' ? item.belongBizId : Number.isSafeInteger(item.belongBizId) ? String(item.belongBizId) : null;
      const field = typeof item.businessFieldCode === 'string' ? item.businessFieldCode : null;
      return {state:'ok',business_id:biz,business_type:type,business_field:field};
    } catch (error) {
      const state = responseState(error?.response);
      if (state === 'verification') return stopped;
      if (!state && transportFailed) return {opaqueRedirect:true};
      return {state:state ?? 'unverified'};
    }
  })()`,'main',1000,isBrowserVerificationResult,value => isBrowserOpaqueRedirect(value) ? 'http' : false) as
    {state?:string;business_id?:unknown;business_type?:unknown;business_field?:unknown} | null;
  await assertMerchantPageAccessNotice(page);
  if (selected?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (selected?.state === 'expired') throw new CdpPageError('AUTH_EXPIRED');
  if (selected?.state === 'denied') throw new CdpPageError('PERMISSION_DENIED');
  if (selected?.state !== 'ok') throw new CdpPageError('AUTH_UNVERIFIED');
  const after = await readPortalScope(page);
  if (after.accountId !== before.accountId || after.credential !== before.credential) throw new CdpPageError('IDENTITY_MISMATCH');
  const current = await getActor();
  if (current?.storeId !== initialActor?.storeId) throw new CdpPageError('IDENTITY_MISMATCH');
  const parsed = jdShopContextOutput.safeParse({business_id:selected.business_id,business_type:selected.business_type,
    business_field:selected.business_field,account_id:before.accountId,store_id:current?.storeId ?? null});
  if (!parsed.success) throw new CdpPageError('AUTH_UNVERIFIED');
  return parsed.data;
}

const role = (context: z.infer<typeof business>) => `${context.business_type}:${context.business_field}`;

export function jdShopPageDefinition(base: PageDefinition): PageDefinition {
  return {
    classify(url) {
      if (url.origin === 'https://passport.jd.com' && !url.username && !url.password && passportVerificationPath.test(url.pathname)) {
        return 'verification';
      }
      if (url.origin === passportOrigin && !url.username && !url.password) {
        if (passportVerificationPath.test(url.pathname)) return 'verification';
        if (!/^\/login\/index\.action(?:\/jdm)?$/.test(url.pathname)) return;
        const redirects = url.searchParams.getAll('ReturnUrl');
        try {
          if (redirects.length === 1 && isJdShopPortal(new URL(redirects[0]))) return 'login';
        } catch { /* A malformed redirect cannot identify the intended report. */ }
      }
      return isJdShopPortal(url) ? base.classify(url) : undefined;
    },
    async identify(page) {
      const context = await readPortalAccount(page);
      return {accountId:context.account_id, businessId:context.business_id, storeId:context.store_id ?? undefined, authorizationScope:role(context)};
    },
  };
}

export async function readJdShopContext(page: PageProbe, identity: PageIdentity) {
  const context = await readPortalAccount(page);
  if (context.account_id !== identity.accountId || context.business_id !== identity.businessId || (context.store_id ?? undefined) !== identity.storeId) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (role(context) !== identity.authorizationScope) throw new CdpPageError('PERMISSION_DENIED');
  return context;
}

const orderLabels = {
  order_id: ['订单号','订单编号'],
  status: ['订单状态'],
  ordered_at: ['下单时间','订单提交时间'],
  paid_amount: ['买家实付','实付金额'],
};
const productLabels = {
  sku_id: ['SKUID','SKU ID','京东SKU','商品SKU'],
  spu_id: ['SPUID','SPU ID'],
  product_code: ['商品编码'],
  title: ['商品名称','商品标题'],
  listing_status: ['商品状态','销售状态'],
  total_stock: ['商品总库存','总库存'],
  available_stock: ['商品可用库存','可用库存'],
};
type RawList = {state:'unrecognized'|'empty'|'results'; rows: Array<Record<string,string>>; observed_rows:number;
  pagination:{page:number|null;has_next:boolean|null}|null; truncated:boolean};

const nullableText = z.string().nullable();
const nullableId = jdId.nullable();
const nullableStock = z.int().nullable();
const listShape = {
  status:z.enum(['results','empty','unrecognized']),
  observed_rows:z.int().nonnegative(),
  skipped_rows:z.int().nonnegative(),
  truncated:z.boolean(),
  pagination:z.strictObject({page:z.int().positive().nullable(),has_next:z.boolean().nullable()}).nullable(),
};
export const jdShopProductsOutput = z.strictObject({...listShape,rows:z.array(z.strictObject({sku_id:jdId,spu_id:nullableId,
  product_code:nullableText,title:nullableText,listing_status:nullableText,total_stock:nullableStock,available_stock:nullableStock}))});
export const jdShopOrdersOutput = z.strictObject({...listShape,rows:z.array(z.strictObject({order_id:jdId,status:nullableText,
  ordered_at:nullableText,paid_amount_fen:z.int().nonnegative().nullable()}))});

async function readList(page: PageProbe,identity: PageIdentity,kind:'products'|'orders',maxRows:number) {
  await assertMerchantPageAccessNotice(page);
  const raw = await page.evaluate(String.raw`(() => {
    ${visibleFunctions}
    const kind = ${JSON.stringify(kind)};
    const manager = ${JSON.stringify(identity)};
    const empty = {state:'unrecognized',rows:[],observed_rows:0,pagination:null,truncated:false};
    if (location.origin !== ${JSON.stringify(jdShopOrigin)} || !${portalPath}.test(location.pathname) ||
        (kind === 'orders' && !/^\/jdm\/trade\/orders\/order-list\/?$/.test(location.pathname))) return empty;
    const limit = ${JSON.stringify(maxRows)};
    const outside = 'aside,nav,dialog,[role="complementary"],[role="navigation"],[role="dialog"],[role="tooltip"],[aria-modal="true"]';
    const labels = ${JSON.stringify(kind === 'orders' ? orderLabels : productLabels)};
    const titles = kind === 'orders' ? ['订单查询与跟踪','订单列表','全部订单'] : ['商品列表','全部商品','在售商品','待售商品'];
    const headingNodes = 'h1,h2,h3,h4,[role="heading"]';
    const boundaries = 'main,section,article,[role="main"],[role="region"]';
    const nativeList = '.order-list-card-table';
    function reportNames(node) {
      const headings = [...node.querySelectorAll(':scope > :is(' + headingNodes + '),:scope > header > :is(' + headingNodes + ')')].filter(visible);
      const label = node.getAttribute('aria-labelledby')?.trim().split(/\s+/).map(id => document.getElementById(id));
      const linkedName = label?.map(item => item ? visibleText(item,32,true,true) : '').join(' ');
      return [node.getAttribute('aria-label')?.trim(),linkedName,...headings.map(item => visibleText(item,32,true,true))].filter(Boolean);
    }
    function isCurrentReport(node) {
      if (!visible(node) || node.closest(outside)) return false;
      for (let container = node; container && container !== document.body; container = container.parentElement) {
        if (reportNames(container).some(name => !titles.includes(name))) return false;
      }
      return true;
    }
    const cards = kind === 'orders' ? [...document.querySelectorAll(nativeList)].filter(isCurrentReport) : [];
    const roots = [...document.querySelectorAll(boundaries)].filter(node => {
      if (!visible(node) || node.closest(outside)) return false;
      const names = reportNames(node);
      return names.length && names.every(name => titles.includes(name));
    });
    if (roots.length > 1 || cards.length > 1) return empty;
    const cardRoot = cards[0]?.closest(boundaries) ?? cards[0];
    const root = roots[0] ?? cardRoot;
    if (!root) return empty;
    const labelIndex = new Map(Object.entries(labels).flatMap(([key,names]) => names.map(name => [normalizeReportLabel(name),key])));
    const scopeColumns = new Map([
      ['业务主体编号', 'businessId'], ['店铺ID', 'storeId'], ['店铺编号', 'storeId'],
    ].map(([name,key]) => [normalizeReportLabel(name),key]));
    const identifier = kind === 'orders' ? 'order_id' : 'sku_id';
    const tableRows = table => [...table.tBodies].flatMap(body => [...body.rows]);
    function orderBlock(row) {
      if (!visible(row) || row.closest(outside) || row.cells.length !== 1 || row.cells[0].colSpan < 2) return null;
      const cell = row.cells[0];
      if (!visible(cell) || cell.closest(outside) || cell.querySelector(nestedReportContent)) return null;
      const fields = readVisibleReportLabels(cell,':scope > :is(div,p,span,label),:scope > div > :is(p,span,label),dt,[role="term"]',
        labelIndex,{excluded:outside});
      if (!fields.has('order_id')) return null;
      return Object.fromEntries([...fields].filter(([,values]) => values.size === 1).map(([key,values]) => [key,[...values][0]]));
    }
    function cardList(table) {
      const nodes = [...table.querySelectorAll('.card-header')].filter(row => row.closest(nativeList) === table && !row.closest(outside));
      const groups = nodes.filter(visible).map(row => {
        const ids = [...row.querySelectorAll('.shop-order-id button')]
          .filter(node => node.closest('.card-header') === row && visible(node) && !node.closest(outside));
        return {row,values:ids.length === 1 ? {order_id:visibleText(ids[0],32,true,true)} : {}};
      });
      return {table,groups,hidden:nodes.length !== groups.length};
    }
    const tables = [...root.querySelectorAll('table')].filter(node => node.closest(boundaries) === root && isCurrentReport(node));
    const attachedCards = cards.filter(card => card === root || card.closest(boundaries) === root);
    const candidates = [...attachedCards.map(cardList), ...tables.flatMap(table => {
      const header = table.tHead;
      if (header?.rows.length !== 1 || !visible(header.rows[0])) return [];
      const headers = [...header.rows[0].cells].map(cell => cell.colSpan === 1 && cell.rowSpan === 1 && visible(cell) ?
        normalizeReportLabel(visibleText(cell,32,true,true)) : '');
      const columns = headers.map(name => labelIndex.get(name));
      const scopes = headers.map(name => scopeColumns.get(name));
      const ownColumns = columns.filter(Boolean);
      if (new Set(ownColumns).size !== ownColumns.length) return [];
      if (ownColumns.includes(identifier)) return [{table,columns,scopes,groups:null}];
      if (kind !== 'orders') return [];
      const groups = tableRows(table).flatMap(row => {
        const values = orderBlock(row);
        return values ? [{row,values}] : [];
      });
      return groups.length ? [{table,columns,scopes,groups,hidden:tableRows(table).some(row => !visible(row))}] : [];
    })];
    if (candidates.length !== 1) return empty;
    const {table,columns,scopes,groups,hidden} = candidates[0];
    if (table.caption && visible(table.caption) && !titles.includes(visibleText(table.caption,32,true,true))) return empty;
    const storeAttributes = ['data-shop-id','data-store-id','data-mall-id'];
    const businessAttributes = ['data-belong-biz-id','data-vender-id','data-business-id'];
    const attributes = [...storeAttributes,...businessAttributes].map(key => '[' + key + ']').join(',');
    const scope = [root,table,...[...table.querySelectorAll(attributes)].filter(node => visible(node) && !node.closest(outside))];
    for (let ancestor = table.parentElement; ancestor; ancestor = ancestor.parentElement) scope.push(ancestor);
    let matched = false;
    let incomplete = false;
    for (const node of new Set(scope)) {
      for (const key of [...storeAttributes,...businessAttributes]) {
        if (!node.hasAttribute(key)) continue;
        const expected = storeAttributes.includes(key) ? manager.storeId : manager.businessId;
        const actual = node.getAttribute(key).trim();
        if (!actual) continue;
        if (!expected) { incomplete = true; continue; }
        if (actual !== expected) return {state:'mismatch'};
        if (node === root || node === table) matched = true;
      }
    }
    const belongs = reportOwnership(root,table);
    if (!belongs(table)) return empty;
    const declarations = [readVisibleReportLabels(table,visibleReportLabels,scopeColumns,{excluded:outside,owns:belongs,scope:true})];
    if (root !== table) {
      const ownsLabel = field => field.closest(boundaries) === root && !table.contains(field) &&
        !field.closest('table,' + nativeList) && belongs(field);
      declarations.push(readVisibleReportLabels(root,visibleReportLabels,scopeColumns,{excluded:outside,owns:ownsLabel,scope:true}));
    }
    const ownership = declarations.flatMap(owners => [...owners].flatMap(([key,values]) => [...values].map(value => [key,value])));
    if (scopes?.some(Boolean)) {
      for (const row of tableRows(table)) {
        if (!visible(row) || row.closest(outside) || !belongs(row) || row.cells.length !== scopes.length ||
            [...row.cells].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) continue;
        for (const [index,key] of scopes.entries()) {
          if (key) ownership.push([key,visibleText(row.cells[index],48,true,true)]);
        }
      }
    }
    if (ownership.some(([key,value]) => value && manager[key] && value !== manager[key])) return {state:'mismatch'};
    if (!matched || incomplete || ownership.some(([key,value]) => !value || !manager[key]) ||
        root.closest('[aria-busy="true"]') || [...root.querySelectorAll('[aria-busy="true"]')].some(visible)) return empty;
    function readPaging() {
      const pager = [...root.querySelectorAll('nav[aria-label="分页"],[role="navigation"][aria-label="分页"]')]
        .filter(node => visible(node) && belongs(node) && node.closest(boundaries) === root &&
          (node.getAttribute('aria-controls')?.trim() === table.id && !!table.id || node === table.nextElementSibling && !node.hasAttribute('aria-controls')));
      if (pager.length !== 1) return {value:null,present:pager.length > 0};
      const current = [...pager[0].querySelectorAll('[aria-current="page"]')].filter(visible);
      const page = current.length === 1 ? visibleText(current[0],10,true,true) : '';
      const next = [...pager[0].querySelectorAll('button[aria-label="下一页"],a[rel="next"],a[aria-label="下一页"]')].filter(visible);
      const number = /^[1-9]\d{0,8}$/.test(page) ? Number(page) : null;
      const hasNext = next.length === 1 ? !next[0].matches(':disabled') && !next[0].closest('[aria-disabled="true"]') : null;
      return {value:number === null && hasNext === null ? null : {page:number,has_next:hasNext},present:true};
    }
    const pagination = readPaging();
    if (groups) {
      const orders = groups.filter(group => belongs(group.row));
      if (!orders.length) {
        const states = [...table.querySelectorAll('[role="status"]')].filter(node => visible(node) && !node.closest(outside) && belongs(node));
        if (states.length === 1 && /^暂无订单$/.test(visibleText(states[0],24,true,true))) {
          return {...empty,state:'empty',pagination:pagination.value,truncated:pagination.present};
        }
        return empty;
      }
      return {state:'results',rows:orders.slice(0,limit).map(group => group.values),
        observed_rows:orders.length,pagination:pagination.value,truncated:pagination.present || hidden === true};
    }
    const physical = tableRows(table);
    const currentRows = physical.filter(row => visible(row) && !row.closest(outside));
    if (currentRows.length === 1 && physical.length === 1) {
      const [row] = currentRows;
      const [cell] = row.cells;
      if (row.cells.length === 1 && cell.colSpan === columns.length && belongs(row) && !cell.querySelector(outside + ',button,[role="button"],a[href]') &&
          /^(?:暂无数据|暂无订单|暂无商品)$/.test(visibleText(cell,24,true,true))) {
        return {...empty,state:'empty',pagination:pagination.value,truncated:pagination.present};
      }
    }
    if (!currentRows.length) return empty;
    const rows = [];
    for (const row of currentRows.slice(0,limit)) {
      if (!belongs(row) || row.cells.length !== columns.length || [...row.cells].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) continue;
      const result = Object.create(null);
      for (const [index,key] of columns.entries()) {
        if (!key) continue;
        const cell = row.cells[index];
        if (!visible(cell) || cell.querySelector(nestedReportContent + ',button,[role="button"],input,textarea,select,form,dialog,[role="dialog"]')) continue;
        const text = visibleText(cell,240,true,true);
        if (text.length <= 240) result[key] = text;
      }
      rows.push(result);
    }
    return {state:'results',rows,observed_rows:currentRows.length,pagination:pagination.value,
      truncated:pagination.present || currentRows.length !== physical.length};
  })()`,'isolated',180_000) as RawList | {state:'mismatch'};
  if (!raw) throw new CdpPageError('PAGE_READ_FAILED');
  if (raw.state === 'mismatch') throw new CdpPageError('IDENTITY_MISMATCH');
  return raw;
}

type Clean = (value:string) => string;
function cleanText(display: string | undefined, clean: Clean) {
  return display && !/^[-–—]+$/.test(display) && clean(display) === display ? display : null;
}
function stock(display: string | null, clean: Clean) {
  const value = display && /^-?(?:\d+|\d{1,3}(?:,\d{3})+)\s*(?:件|个)?$/.test(display) ?
    Number(display.replace(/[,件个\s]/g,'')) : NaN;
  return Number.isSafeInteger(value) && clean(String(value)) === String(value) ? value : null;
}
function fen(display: string | null, clean: Clean) {
  const amount = /^(?:[¥￥]\s*)?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?\s*元?$/.exec(display ?? '');
  if (!amount) return null;
  const exact = BigInt(amount[1].replaceAll(',','')) * 100n + BigInt((amount[2] ?? '').padEnd(2,'0'));
  return exact <= BigInt(Number.MAX_SAFE_INTEGER) && clean(String(exact)) === String(exact) ? Number(exact) : null;
}
function listResult(raw: RawList, returned: number, clean: Clean) {
  const skipped_rows = raw.observed_rows - returned;
  const pagination = raw.pagination;
  const page = pagination?.page;
  const safePagination = pagination && page != null && clean(String(page)) !== String(page) ?
    (pagination.has_next === null ? null : {page:null,has_next:pagination.has_next}) : pagination;
  return {status:raw.state === 'results' && !returned ? 'unrecognized' : raw.state,
    observed_rows:raw.observed_rows,skipped_rows,truncated:raw.truncated || skipped_rows > 0,pagination:safePagination};
}

export async function readJdShopProducts(page: PageProbe,identity: PageIdentity,maxRows: number,clean: Clean) {
  const raw = await readList(page,identity,'products',maxRows);
  const rows = raw.rows.flatMap(row => {
    const sku = jdId.safeParse(cleanText(row.sku_id,clean));
    if (!sku.success) return [];
    const spu = jdId.safeParse(cleanText(row.spu_id,clean));
    return [{sku_id:sku.data,spu_id:spu.data ?? null,product_code:cleanText(row.product_code,clean),title:cleanText(row.title,clean),
      listing_status:cleanText(row.listing_status,clean),total_stock:stock(cleanText(row.total_stock,clean),clean),
      available_stock:stock(cleanText(row.available_stock,clean),clean)}];
  });
  return jdShopProductsOutput.parse({...listResult(raw,rows.length,clean),rows});
}

export async function readJdShopOrders(page: PageProbe,identity: PageIdentity,maxRows: number,clean: Clean) {
  const raw = await readList(page,identity,'orders',maxRows);
  const rows = raw.rows.flatMap(row => {
    const order = jdId.safeParse(cleanText(row.order_id,clean));
    if (!order.success) return [];
    const date = /^(\d{4}-\d{2}-\d{2}) (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(cleanText(row.ordered_at,clean) ?? '');
    return [{order_id:order.data,status:cleanText(row.status,clean),ordered_at:date && z.iso.date().safeParse(date[1]).success ? date[0] : null,
      paid_amount_fen:fen(cleanText(row.paid_amount,clean),clean)}];
  });
  return jdShopOrdersOutput.parse({...listResult(raw,rows.length,clean),rows});
}

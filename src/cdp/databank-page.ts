import { REQUEST_TIMEOUT } from '../config.js';
import { browserHasVerificationNotice,CdpPageError,verificationNoticePattern } from './page-errors.js';
import { evaluateUntilVerification,MAX_BOUNDED_RESULT_CHARS,type PageDefinition,type PageProbe } from './page-session.js';
import { taobaoPageDefinition,taobaoVerificationRet } from './taobao-page.js';

export const databankOrigin = 'https://databank.tmall.com';
const databankPaasPath = '/api/paasapi';
export const databankBrandExchange = `${databankOrigin}/api/smartapi`;
export const databankAssetExchange = `${databankOrigin}/api/ecapi`;
export const databankPaasExchange = `${databankOrigin}${databankPaasPath}`;

const brandIdFunction = String.raw`
  function brandId(value) {
    if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return null;
    return (typeof value === 'string' || typeof value === 'number') && /^(?!0+$)\d{1,32}$/.test(String(value))
      ? String(value) : null;
  }
`;
const databankReplyFailureFunction = String.raw`
  const databankTextNotice = Symbol();
  function databankReplyFailure(reply) {
    const reason = typeof reply?.errMsg === 'string' ? reply.errMsg : '';
    const code = reply?.errCode;
    if (${taobaoVerificationRet}.test(reason.toUpperCase()) || /人机验证|安全验证/.test(reason) ||
        ${verificationNoticePattern}.test(reason.trim()) ||
        (typeof code === 'string' && ${taobaoVerificationRet}.test(code))) return 'PLATFORM_VERIFICATION';
    if (/未登录|登录(?:已)?(?:失效|过期)/.test(reason)) return 'AUTH_EXPIRED';
    // The native client distinguishes read-only groups, allowlists and unavailable shop authorization.
    if ([477021001003, 577021004003, 477001000110, '477021001003', '577021004003', '477001000110'].includes(code) ||
        /没有权限|无权限|权限不足|无权访问/.test(reason)) return 'PERMISSION_DENIED';
    return null;
  }
  function databankAssetReplyFailure(reply) {
    // The native client returns to the entrance for an unexplained 302.
    return reply?.[databankTextNotice] ?? databankReplyFailure(reply) ?? (reply?.errCode === 302 ? 'AUTH_UNVERIFIED' : null);
  }
  function databankPlainReply(body) {
    const notice = databankReplyFailure({ errMsg: body.replace(/<[^<>]*>/g, '') });
    return notice === 'PLATFORM_VERIFICATION' || notice === 'AUTH_EXPIRED' ? { [databankTextNotice]: notice } : null;
  }
  async function databankReadReply(response, reviver) {
    let body;
    try {
      body = await response.text();
      const reply = JSON.parse(body, reviver);
      return typeof reply === 'string' ? databankPlainReply(reply) ?? reply : reply;
    } catch (error) {
      const notice = body && databankPlainReply(body);
      if (notice) return notice;
      if (response.ok) throw error;
      return null;
    }
  }
  function databankReadFailure(response, reply) {
    const failure = databankAssetReplyFailure(reply);
    if (failure === 'PLATFORM_VERIFICATION' || ${browserHasVerificationNotice}) return stopForVerification();
    if (response.status === 401) return 'AUTH_EXPIRED';
    if (response.status === 403) return 'PERMISSION_DENIED';
    if (response.type === 'opaqueredirect') return stopForReadRedirect();
    return failure;
  }
`;
const pageContextExpression = String.raw`(() => {
  ${brandIdFunction}
  if (location.origin !== ${JSON.stringify(databankOrigin)}) return { state: 'unverified' };
  if (${browserHasVerificationNotice}) return { state: 'verification' };
  const config = window.baseConfig;
  if (config == null) return { state: 'absent' };
  if (config.isGroupExpired || config.versionInfo?.brandStatus === 'INVALID') return { state: 'forbidden' };
  const account = config.nick || config.accountName;
  const id = brandId(config.currentBrandId);
  if (config.isDemo || typeof account !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u.test(account) || !id) {
    return { state: 'unverified' };
  }
  return { state: 'ok', accountId: account, brandId: id };
})()`;

type BrandContext = { state: 'unverified' | 'absent' | 'forbidden' | 'verification' } | { state: 'ok'; accountId: string; brandId: string };
type DatabankAccessFailure = 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION';
const permissionPaths = /^\/(?:comingSoon|groupExpired|errorPage\/noGroupAuth)\/?$/;

export function databankPageDefinition(legacy: PageDefinition): PageDefinition {
  return {
    classify(url) {
      if (taobaoPageDefinition.classify(url) === 'verification') return 'verification';
      if (url.origin === databankOrigin && !url.username && !url.password) {
        if (/^\/welcome\/?$/.test(url.pathname)) return 'login';
        if (permissionPaths.test(url.pathname) || permissionPaths.test(url.hash.slice(1).split('?', 1)[0])) return 'permission';
      }
      return legacy.classify(url);
    },
    async identify(page) {
      const before = await page.evaluate(pageContextExpression, 'main') as BrandContext | undefined;
      if (before?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (before?.state === 'forbidden') throw new CdpPageError('PERMISSION_DENIED');
      if (before?.state !== 'ok') throw new CdpPageError('AUTH_UNVERIFIED');
      const { accountId } = await taobaoPageDefinition.identify(page);
      const after = await page.evaluate(pageContextExpression, 'main') as BrandContext | undefined;
      if (after?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (after?.state === 'forbidden') throw new CdpPageError('PERMISSION_DENIED');
      if (after?.state !== 'ok') throw new CdpPageError('AUTH_UNVERIFIED');
      if (accountId !== before.accountId || accountId !== after.accountId || before.brandId !== after.brandId) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      return { accountId, brandId: before.brandId };
    },
  };
}

export interface DatabankBrandRow { brandId: string; brandName: string | null; statusCode: number | null }

const brandListExpression = String.raw`(async () => {
  ${brandIdFunction}
  ${databankReplyFailureFunction}
  if (location.origin !== ${JSON.stringify(databankOrigin)}) return { state: 'failed' };
  const router = 'assetOverview';
  const url = new URL('/api/smartapi', location.origin);
  url.search = new URLSearchParams({ path: '/api/v1/user/getBrandsV2', containDisable: 'true', pageSize: '9999', pageNum: '1' });
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'manual', signal: readSignal,
    headers: { 'x-requested-with': 'XMLHttpRequest', 'x-custom-router': 'databank-' + router } });
  const reply = await databankReadReply(response);
  const failure = databankReadFailure(response, reply);
  if (failure) return { state: 'failed', failure };
  if (!response.ok || (reply?.errCode !== 0 && reply?.errCode !== '0')) return { state: 'failed' };
  if (!Array.isArray(reply.data) || reply.data.length > 9999) return { state: 'failed' };
  const brands = reply.data.map(row => ({
    brandId: brandId(row?.brandId), brandName: typeof row?.brandName === 'string' ? row.brandName : null,
    statusCode: Number.isSafeInteger(row?.statusCode) ? row.statusCode : null,
  }));
  if (brands.some(row => row.brandId === null) || new Set(brands.map(row => row.brandId)).size !== brands.length) return { state: 'failed' };
  return { state: 'ok', brands };
})()`;

export async function readDatabankBrands(page: PageProbe): Promise<DatabankBrandRow[]> {
  const result = await evaluateUntilVerification(page, brandListExpression, 'main', 2_000_000) as {
    state: string; brands?: DatabankBrandRow[]; failure?: DatabankAccessFailure;
  } | undefined;
  if (result?.failure) throw new CdpPageError(result.failure);
  if (result?.state !== 'ok' || !Array.isArray(result.brands)) throw new CdpPageError('PAGE_READ_FAILED');
  return result.brands;
}

const databankValueFunctions = String.raw`
  function own(object, key) {
    return object == null ? undefined : Object.getOwnPropertyDescriptor(object, key)?.value;
  }
  function numberValue(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
  function dateValue(value) {
    return typeof value === 'string' && /^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(value) ? value : numberValue(value);
  }
`;

const assetGetFunction = String.raw`
  function databankReadHeaders(path) {
    // Match the official endpoint's module independently of the managed document URL.
    const router = ({ '/customizeReport/getInnerPurchaseReport': 'memberfans',
      '/api/item/report/list': 'commodityAnalysisReport', '/api/item/list': 'commodityAssetsList' })[path];
    if (!router) throw new Error('Unsupported DataBank endpoint');
    return { 'x-requested-with': 'XMLHttpRequest', 'x-custom-router': 'databank-' + router };
  }
  async function databankGet(exchange, params, signal) {
    const url = new URL(exchange, location.origin);
    url.search = new URLSearchParams(params);
    return fetch(url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store',
      headers: databankReadHeaders(params.path), signal: readSignalWithDeadline(signal) });
  }
  function assetGet(params) {
    return databankGet('/api/ecapi', params);
  }
`;

const databankPaasFunctions = String.raw`
  ${assetGetFunction}
  function databankCsrf() {
    const candidates = document.getElementsByName('_csrf');
    if (!candidates.length) return null;
    const node = candidates[0];
    const token = candidates.length === 1 && document.head.contains(node) ? node.getAttribute('token') : null;
    // Keep invalid metadata distinct from absence. POST headers must contain printable ASCII without spaces.
    return typeof token === 'string' && /^[!-~]{1,2048}$/.test(token) ? token : undefined;
  }
  function csrfShield(token) {
    let decoded = token;
    try { decoded = decodeURIComponent(token); } catch {}
    const normalizeEscapes = value => String(value).replace(/%[0-9a-f]{2}/gi, escape => escape.toUpperCase());
    const secrets = [...new Set([token, encodeURIComponent(token), decoded, encodeURIComponent(decoded)])]
      .filter(Boolean).map(normalizeEscapes);
    return value => !secrets.some(secret => normalizeEscapes(value).includes(secret));
  }
  function safeDatabankIdentity(safe) {
    const accountInfo = window.baseConfig;
    return [accountInfo?.nick || accountInfo?.accountName, accountInfo?.currentBrandId].every(safe);
  }
  function databankPaasPost(path, params, token, signal) {
    return fetch(${JSON.stringify(databankPaasExchange)}, {
      method: 'POST', credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal: readSignalWithDeadline(signal),
      headers: { ...databankReadHeaders(path), 'content-type': 'application/json', 'x-csrf-token': token },
      body: JSON.stringify({ path, contentType: 'application/json', ...params }),
    });
  }
`;

const databankCalendarFunctions = String.raw`
  function calendarDay(value) {
    const day = String(dateValue(value)).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const parsed = new Date(day + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
  }
  function localDay(value) {
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return null;
    const format = (number, width) => String(number).padStart(width, '0');
    return calendarDay(format(value.getFullYear(), 4) + '-' + format(value.getMonth() + 1, 2) + '-' + format(value.getDate(), 2));
  }
`;

const databankCrowdIdFunction = String.raw`
  function crowdIdentifier(value) {
    if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return null;
    return (typeof value === 'string' || typeof value === 'number') && /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u.test(String(value))
      ? String(value) : null;
  }
`;

const databankTimestampDayFunction = String.raw`
  function timestampDay(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) ? localDay(new Date(value)) : null;
    if (typeof value !== 'string') return null;
    const day = calendarDay(value);
    if (day) return day;
    if (/^\d{13}$/.test(value)) return localDay(new Date(Number(value)));
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(value) ||
        !calendarDay(value.slice(0, 10))) return null;
    return localDay(new Date(value.replace(' ', 'T')));
  }
`;
export const databankCalendarLimit = 4096;

const databankPaasDataFunction = String.raw`
  async function readPaasResponse(response, readJson = databankReadReply, requireExplicitPermission = false) {
    if (response.type === 'opaqueredirect') return { failure: stopForReadRedirect() };
    const reply = await readJson(response).catch(error => {
      if (response.ok) throw error;
      return null;
    });
    const failure = databankAssetReplyFailure(reply);
    if (failure === 'PLATFORM_VERIFICATION' || ${browserHasVerificationNotice}) return { failure: stopForVerification() };
    if (requireExplicitPermission && (failure === 'AUTH_EXPIRED' || failure === 'AUTH_UNVERIFIED')) return { failure };
    if (response.status === 401) return { failure: 'AUTH_EXPIRED' };
    if (response.status === 403 && (!requireExplicitPermission || failure === 'PERMISSION_DENIED')) {
      return { failure: 'PERMISSION_DENIED' };
    }
    if (!response.ok) return { failure: 'PAGE_READ_FAILED' };
    if (failure) return { failure };
    return reply?.errCode === 0 || reply?.errCode === '0' ? { data: reply.data } : { failure: 'PAGE_READ_FAILED' };
  }
  async function loadPaasData(params, signal) {
    return readPaasResponse(await databankGet(${JSON.stringify(databankPaasPath)}, params, signal));
  }
`;

type PurchasedMemberReportRow = { reportId: string; reportName: string };
type PurchasedMemberReportSnapshot =
  | { kind: 'list'; total: number; currentId: string | null; rows: PurchasedMemberReportRow[] }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

type PurchasedMemberReportRead = { offset: number; limit: number };

const purchasedMemberReportExpression = (expectedBrand: string, request: PurchasedMemberReportRead) => String.raw`(async () => {
  ${databankValueFunctions}
  ${databankCalendarFunctions}
  ${brandIdFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankPaasDataFunction}
  const hasVerificationNotice = () => ${browserHasVerificationNotice};
  const expectedBrand = ${JSON.stringify(expectedBrand)};
  const request = ${JSON.stringify(request)};
  const resultLimit = ${databankCalendarLimit};

  function nativeId(value) {
    const id = brandId(value);
    return id && Number.isSafeInteger(Number(id)) && String(Number(id)) === id ? id : null;
  }
  function view() {
    if (location.origin !== ${JSON.stringify(databankOrigin)} ||
        brandId(window.baseConfig?.currentBrandId) !== expectedBrand) return null;
    const route = /^#\/member[Ff]ans\/purchasedReports(?:\/(\d+))?\/?$/.exec(location.hash.split('?', 1)[0]);
    if (!route) return null;
    return { href: location.href };
  }
  function sameView(before, after) { return after && before.href === after.href; }
  function catalogRow(value) {
    const reportId = nativeId(own(value, 'id'));
    const reportName = own(value, 'name');
    return reportId && typeof reportName === 'string' && reportName.trim() && reportName.length <= 240
      ? { reportId, reportName } : null;
  }
  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const before = view();
  if (!before) return null;
  const catalog = await loadPaasData({ path: '/customizeReport/getInnerPurchaseReport', source: 'CUSTOM', menu: 'memberFans' });
  if (catalog.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  if (!sameView(before, view())) return null;
  if (catalog.failure) return catalog;
  if (!Array.isArray(catalog.data)) return { failure: 'PAGE_READ_FAILED' };
  if (catalog.data.length > resultLimit) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  const rows = catalog.data.map(catalogRow);
  if (rows.includes(null) || new Set(rows.map(row => row.reportId)).size !== rows.length) return { failure: 'PAGE_READ_FAILED' };
  return { kind: 'list', total: rows.length, currentId: null,
    rows: rows.slice(request.offset, request.offset + request.limit) };
})()`;

export async function readDatabankPurchasedMemberReports(page: PageProbe, brandId: string, request: PurchasedMemberReportRead) {
  // A full catalog page can contain 100 names of 240 characters, with up to six JSON characters per code unit.
  const result = await evaluateUntilVerification(page, purchasedMemberReportExpression(brandId, request), 'main', 160_000) as PurchasedMemberReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}
export const databankContentReportStates = {
  CREATING: '计算中', UPDATING: '更新中', SUCCESS: '计算完成', FAILED: '计算失败',
  UNPROCESS: '未处理', TRACKING_STOPPED: '停止追踪', DELETED: '已删除',
} as const;

type ContentReportMetadata = { name: string | null; startDate: string | null; endDate: string | null; createdDate: string | null };

const databankReportReadFunctions = (expectedBrand: string) => String.raw`
  ${databankValueFunctions}
  ${databankCalendarFunctions}
  ${databankTimestampDayFunction}
  ${databankCrowdIdFunction}
  ${brandIdFunction}
  ${databankPaasFunctions}
  ${databankReplyFailureFunction}
  ${databankPaasDataFunction}
  const hasVerificationNotice = () => ${browserHasVerificationNotice};
  const expectedBrand = ${JSON.stringify(expectedBrand)};
  function validReportName(name) {
    return typeof name === 'string' && !!name.trim() && name.length <= 240;
  }
  async function readReportPaas(params, deadline, hasVerification) {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) return { failure: 'PAGE_READ_FAILED' };
    const signal = AbortSignal.timeout(remaining);
    try {
      return await loadPaasData(params, signal);
    } catch (error) {
      if (hasVerification()) return { failure: 'PLATFORM_VERIFICATION' };
      if (signal.aborted) return { failure: 'PAGE_READ_FAILED' };
      throw error;
    }
  }
`;

export const databankCommodityReportPageSize = 10;
export const databankCommodityReportItemTypes = ['Item', 'ItemSet'] as const;
export const databankCommodityReportCycles = ['ONCE', 'CYCLE'] as const;
export const databankCommodityReportFilters = ['SUCCESS', 'UPDATING', 'FAILED', 'TRACKING_STOPPED'] as const;
export const databankCommodityReportSearchFields = ['Report', 'Item', 'ItemId'] as const;
export const databankCommodityReportSortFields = ['CREATE_TIME', 'MODIFIED_TIME'] as const;
export const databankCommodityReportSortDirections = ['ASC', 'DESC'] as const;

export type DatabankCommodityReportQuery = {
  page: number;
  itemType?: (typeof databankCommodityReportItemTypes)[number];
  cycle?: (typeof databankCommodityReportCycles)[number];
  status?: (typeof databankCommodityReportFilters)[number];
  searchBy?: (typeof databankCommodityReportSearchFields)[number];
  keyword?: string;
  sortBy: (typeof databankCommodityReportSortFields)[number];
  sortDirection: (typeof databankCommodityReportSortDirections)[number];
};
export type CommodityReportRow = ContentReportMetadata & {
  id: string | null; itemId: string | null; itemName: string | null;
  itemType: (typeof databankCommodityReportItemTypes)[number]; cycle: (typeof databankCommodityReportCycles)[number];
  state: keyof typeof databankContentReportStates; updatedDate: string | null; canView: boolean;
};
type CommodityReportSnapshot =
  | { kind: 'list'; total: number | null; hasMore: boolean; rows: CommodityReportRow[] }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

const commodityReportExpression = (expectedBrand: string, query: DatabankCommodityReportQuery) => String.raw`(async () => {
  ${databankReportReadFunctions(expectedBrand)}
  const query = ${JSON.stringify(query)};
  const pageSize = ${databankCommodityReportPageSize};
  const states = ${JSON.stringify(databankContentReportStates)};
  const itemTypes = ${JSON.stringify(databankCommodityReportItemTypes)};
  const cycles = ${JSON.stringify(databankCommodityReportCycles)};
  const reportPath = '/api/item/report/list';
  const deadline = performance.now() + ${REQUEST_TIMEOUT - 1_000};

  function date(value) {
    return calendarDay(typeof value === 'string' ? value.replaceAll('.', '-') : value);
  }
  function record(raw) {
    const id = crowdIdentifier(own(raw, 'reportId'));
    const itemId = crowdIdentifier(own(raw, 'itemId'));
    const name = own(raw, 'reportName');
    const itemName = own(raw, 'itemName');
    const itemType = own(raw, 'itemType');
    const cycle = own(raw, 'cycle');
    const state = own(raw, 'reportStatus');
    const rawStart = own(raw, 'startDate');
    const rawEnd = own(raw, 'endDate');
    const startDate = date(rawStart);
    const endDate = date(rawEnd);
    const rawCreated = own(raw, 'gmtCreate');
    const createdDate = timestampDay(rawCreated);
    const rawUpdated = ['CREATING', 'UNPROCESS'].includes(state) ? null : own(raw, 'statusLastModifiedTime') || null;
    const updatedDate = timestampDay(rawUpdated);
    if (!id || !itemId || !validReportName(name) || (itemName != null && !validReportName(itemName)) ||
        !itemTypes.includes(itemType) || (cycle !== 0 && cycle !== 1) || typeof state !== 'string' || !own(states, state) ||
        (rawStart && !startDate) || (rawEnd && !endDate) || (startDate && endDate && startDate > endDate) ||
        (rawCreated != null && !createdDate) || (rawUpdated != null && !updatedDate)) return null;
    if (own(raw, 'brandId') !== undefined && brandId(own(raw, 'brandId')) !== expectedBrand) return null;
    return { id, itemId, name, itemName: itemName ?? null, itemType, cycle: cycles[cycle], state, startDate, endDate,
      createdDate, updatedDate, canView: state === 'SUCCESS' || state === 'TRACKING_STOPPED' };
  }
  function safeFields(row, safe) {
    const { id, itemId, name, itemName, startDate, endDate, createdDate, updatedDate, itemType, cycle, state, canView } = row;
    const value = field => field !== null && safe(field) ? field : null;
    return { itemType, cycle, state, canView, id: value(id), itemId: value(itemId), name: value(name), itemName: value(itemName),
      startDate: value(startDate), endDate: value(endDate), createdDate: value(createdDate), updatedDate: value(updatedDate) };
  }
  function pageRows(data, page) {
    const total = own(data, 'total');
    const raw = own(data, 'list');
    const observedPage = own(data, 'page');
    if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(raw) ||
        (observedPage !== undefined && observedPage !== page && observedPage !== String(page)) ||
        raw.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize))) return null;
    const rows = raw.map(record);
    if (rows.some(row => !row) || new Set(rows.map(row => row.id)).size !== rows.length) return null;
    return { total, rows, raw };
  }
  function route() {
    if (location.origin !== ${JSON.stringify(databankOrigin)} ||
        brandId(window.baseConfig?.currentBrandId) !== expectedBrand ||
        !/^#\/commodityAnalysisReport\/?$/.test(location.hash.split('?', 1)[0])) return null;
    return location.href;
  }
  function catalogView() {
    const href = route();
    return href ? { href } : null;
  }
  function listParams(page, args) {
    const params = { path: reportPath, pageIndex: String(page), pageSize: String(pageSize),
      orderColumn: args.sortBy, orderType: args.sortDirection };
    if (args.itemType) params.itemType = args.itemType;
    if (args.cycle) params.cycle = args.cycle;
    if (args.status) params.status = args.status;
    if (args.keyword) {
      params.fuzzyName = args.keyword;
      params.fuzzyType = args.searchBy ?? 'Report';
    }
    return params;
  }
  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const before = catalogView();
  if (!before) return null;
  const token = databankCsrf();
  if (token === undefined) return { failure: 'AUTH_UNVERIFIED' };
  const safe = token ? csrfShield(token) : () => true;
  if (!safeDatabankIdentity(safe) || !safe(query.keyword ?? '')) return { failure: 'AUTH_UNVERIFIED' };
  const reply = await readReportPaas(listParams(query.page, query), deadline, hasVerificationNotice);
  if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
  const after = catalogView();
  if (!after || after.href !== before.href) return null;
  if (reply.failure) return reply;
  const result = pageRows(reply.data, query.page);
  if (!result) return { failure: 'PAGE_READ_FAILED' };
  const { rows, total } = result;
  return { kind: 'list', total: safe(total) ? total : null, hasMore: pageSize * query.page < total, rows: rows.map(row => safeFields(row, safe)) };

})()`;

export async function readDatabankCommodityReports(page: PageProbe, brandId: string, query: DatabankCommodityReportQuery) {
  const result = await evaluateUntilVerification(page, commodityReportExpression(brandId, query), 'main', 50_000) as CommodityReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export const databankItemSetPageSize = 10;
export const databankItemSetRuleLimit = 30;

type ItemSetRow = {
  id: string | null; name: string | null; source: string | null; state: string | null;
  itemCount: number | '10,000+' | null; createdDate: string | null;
};
type ItemSetSnapshot =
  | { kind: 'list'; total: number | null; hasMore: boolean; rows: ItemSetRow[] }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

const itemSetExpression = (expectedBrand: string, query: { page: number; keyword: string }) => String.raw`(async () => {
  ${databankReportReadFunctions(expectedBrand)}
  const query = ${JSON.stringify(query)};
  const pageSize = ${databankItemSetPageSize};
  const deadline = performance.now() + ${REQUEST_TIMEOUT - 1_000};

  const hasItemSetVerification = hasVerificationNotice;
  function listView() {
    if (location.origin !== ${JSON.stringify(databankOrigin)} ||
        brandId(window.baseConfig?.currentBrandId) !== expectedBrand ||
        !/^#\/commodityAssetsList\/?$/.test(location.hash.split('?', 1)[0])) return null;
    return { href: location.href };
  }
  function count(raw, state) {
    if (state === 'CREATING' || state === 'CREATE_FAILED' || raw == null) return null;
    if (typeof raw === 'string') {
      if (!/^\d{1,32}$/.test(raw)) return null;
      return BigInt(raw) > 10000n ? '10,000+' : Number(raw);
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return null;
    return raw > 10000 ? '10,000+' : raw;
  }
  function listRows(data, safe) {
    const rows = own(data, 'contents');
    const page = own(data, 'pageIndex') ?? 1;
    const total = own(data, 'totalCount');
    const keyword = own(data, 'searchWord');
    if (!Array.isArray(rows) || (page !== query.page && page !== String(query.page)) ||
        !Number.isSafeInteger(total) || total < 0 || (keyword != null && keyword !== query.keyword) ||
        rows.length !== Math.min(pageSize, Math.max(0, total - (query.page - 1) * pageSize))) return null;
    const ids = new Set();
    const value = field => field != null && safe(field) ? field : null;
    const mapped = [];
    for (const raw of rows) {
      const id = crowdIdentifier(own(raw, 'id'));
      const name = own(raw, 'name');
      const source = own(raw, 'source');
      const state = own(raw, 'status');
      const rawBrand = own(raw, 'brandId');
      if (!id || ids.has(id) || !validReportName(name) || (rawBrand !== undefined && brandId(rawBrand) !== expectedBrand)) return null;
      ids.add(id);
      const itemCount = count(own(raw, 'count'), state);
      const created = own(raw, 'gmtCreate');
      const createdDate = created && (typeof created === 'string' || Number.isSafeInteger(created)) ? localDay(new Date(created)) : null;
      mapped.push({ id: value(id), name: value(name), source: value(crowdIdentifier(source)), state: value(crowdIdentifier(state)),
        itemCount: value(itemCount), createdDate: value(createdDate) });
    }
    return { kind: 'list', total: value(total), hasMore: query.page * pageSize < total, rows: mapped };
  }
  if (hasItemSetVerification()) return { failure: 'PLATFORM_VERIFICATION' };
  const view = listView;
  const before = view();
  if (!before) return null;
  const token = databankCsrf();
  if (token === undefined) return { failure: 'AUTH_UNVERIFIED' };
  const safe = token ? csrfShield(token) : () => true;
  if (!safeDatabankIdentity(safe) || !safe(query.keyword)) {
    return { failure: 'AUTH_UNVERIFIED' };
  }
  const params = { path: '/api/item/list', fuzzyName: query.keyword, pageIndex: String(query.page), pageSize: String(pageSize) };
  const reply = await readReportPaas(params, deadline, hasItemSetVerification);
  if (reply.failure === 'PLATFORM_VERIFICATION' || hasItemSetVerification()) return { failure: 'PLATFORM_VERIFICATION' };
  if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
  const after = view();
  if (!after || after.href !== before.href) return null;
  if (reply.failure) return reply;
  const result = listRows(reply.data, safe);
  return result ?? { failure: 'PAGE_READ_FAILED' };
})()`;

export async function readDatabankItemSets(page: PageProbe, brandId: string, query: { page: number; keyword: string }) {
  const result = await evaluateUntilVerification(page, itemSetExpression(brandId, query), 'main', MAX_BOUNDED_RESULT_CHARS) as ItemSetSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

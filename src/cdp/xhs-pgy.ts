import { randomUUID } from 'node:crypto';
import { browserHasVerificationNotice, CdpPageError, isBrowserVerificationResult } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';
import { xhsMerchantRequestGuard, xhsReadMarkerHeader } from './xhs-merchant-request.js';
import { xhsNoteId, xhsNoteUrl } from './xhs-note-page.js';

export const pgyOrigin = 'https://pgy.xiaohongshu.com';
const contentApiOrigin = 'https://edith.xiaohongshu.com';
const inspirePage = /^\/microapp\/creativity\/inspire\/?$/;
const routes = {
  profile: '/api/solar/user/info',
  brandPermission: '/api/solar/common/whitelist/logic_check_with_extend',
  agentPermission: '/api/solar/common/whitelist/contentsquare_b/user_id_in',
  stats: '/api/solar/content_square/search_word_stat_data',
  daily: '/api/solar/content_square/search_word_daily_data',
  filters: '/api/pgy/content_square/attribute/item/list',
  tree: '/api/pgy/content_square/attribute/item/detail',
  notes: '/api/pgy/content_square/search_note_v2',
  detail: '/api/solar/note/',
} as const;
const contentApiPaths = new Set<string>([routes.filters, routes.tree, routes.notes]);
const requestUrl = (path: string) => (contentApiPaths.has(path) ? contentApiOrigin : pgyOrigin) + path;
export const pgyCookieUrls = Object.values(routes).map(requestUrl);
export const pgyScopedCookiePaths = [{ origin: pgyOrigin, path: /^\/api\/solar\/note\/[a-f0-9]{24}(?:\/(?:detail)?)?$/ }];
const isPgyInspirePage = (url: URL) => url.origin === pgyOrigin && inspirePage.test(url.pathname);

type Dict = Record<string, unknown>;
type Clean = (value: string) => string;
type Wire = string | number;
type PgyRole = 'brand' | 'agent';
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dict : undefined;
const pageSize = 34;
export const pgyMaxPage = Math.floor(Number.MAX_SAFE_INTEGER / pageSize);
const dataOnly = ['searchWord', 'dateType', 'pageNum', 'pageSize', 'bizType', 'platform', 'sort', 'accountId', 'brandId', 'noteId'] as const;

function scalar(value: unknown): Wire | undefined {
  return typeof value === 'string' && value.length <= 256 && value.length && !/[\u0000-\u001f\u007f]/.test(value) ? value
    : typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

function code(value: unknown) {
  const raw = scalar(value);
  const id = raw === undefined ? '' : String(raw);
  return /^[\p{L}\p{N}][\p{L}\p{N}_.:#-]{0,127}$/u.test(id) && !/^(?:null|undefined|nan)$/i.test(id) ? id : undefined;
}

function text(value: unknown, clean: Clean, limit = 240): string | null {
  if (typeof value !== 'string' || value.length > limit || clean(value) !== value) return null;
  const normalized = value.trim();
  return normalized && normalized !== '-' && normalized !== '--' ? normalized : null;
}

function metric(value: unknown, clean: Clean) {
  return text(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? String(value) : value, clean, 80);
}

function day(value: unknown, clean: Clean) {
  if (typeof value !== 'string' || clean(value) !== value) return null;
  const date = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-') || clean(date) !== date) return null;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? date : null;
}

async function request(page: PageProbe, path: string, method: 'get' | 'post', params?: Dict, extraScope: string[] = []) {
  const scopeFields = [...new Set([...dataOnly, ...Object.keys(params ?? {}), ...extraScope])];
  const target = requestUrl(path);
  const api = contentApiPaths.has(path) ? target.slice('https:'.length) : path;
  const marker = randomUUID();
  const response = object(await page.evaluate(`(async () => {
    if (location.origin !== ${JSON.stringify(pgyOrigin)} || !${inspirePage}.test(location.pathname)) return { state: 'unsupported' };
    if (${browserHasVerificationNotice}) return {verification:true};
    const roots = document.querySelectorAll('#app-creativity-center');
    const provided = roots.length === 1 ? roots[0]._vnode?.component?.provides : undefined;
    const transports = provided ? Object.getOwnPropertySymbols(provided).filter(key => key.description === 'HTTP') : [];
    const http = transports.length === 1 && provided[transports[0]];
    if (typeof http?.get !== 'function' || typeof http?.post !== 'function' || typeof http?.makeUri !== 'function') {
      return { state: 'unavailable' };
    }
    const path = ${JSON.stringify(path)};
    const api = ${JSON.stringify(api)};
    const input = ${JSON.stringify(params ?? {})};
    const method = ${JSON.stringify(method)};
    try {
      if (new URL(http.makeUri(api), location.origin).href !== ${JSON.stringify(target)}) return { state: 'unavailable' };
      const options = { extractData:false, transform:false, withCredentials:true, timeout:9500,
        headers:{[${JSON.stringify(xhsReadMarkerHeader)}]:${JSON.stringify(marker)}} };
      const reply = method === 'get' ? await http.get(api, { ...options, params: input }) : await http.post(api, input, options);
      if (${browserHasVerificationNotice}) return {verification:true};
      const scope = Object.fromEntries(${JSON.stringify(scopeFields)}.filter(field => reply?.[field] !== undefined).map(field => [field, reply[field]]));
      const data = reply?.data;
      const selected = path === ${JSON.stringify(routes.profile)} ? { userId: data?.userId, role: data?.role } : data;
      return { state: 'response', code: reply?.code, success: reply?.success, scope, data: selected };
    } catch (error) {
      return { state: 'failure', status: error?.status || error?.statusCode, code: error?.code ?? error?.data?.code };
    }
  })()`, 'main', path === routes.profile ? 12_000 : 2_000_000, isBrowserVerificationResult, undefined, 20_000,
    xhsMerchantRequestGuard(target, method === 'get' ? 'GET' : 'POST', marker, params)));
  if (response?.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (response?.state === 'unavailable') throw new CdpPageError(path === routes.profile ? 'AUTH_UNVERIFIED' : 'PAGE_READ_FAILED');
  const apiCode = String(response?.code ?? '');
  if (response?.status === 401 || response?.status === 465 || apiCode === '-100' || apiCode === '-101') throw new CdpPageError('AUTH_EXPIRED');
  if (response?.status === 403) throw new CdpPageError('PERMISSION_DENIED');
  if (typeof response?.status === 'number' && [406, 461, 462, 471].includes(response.status)) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (response?.state !== 'response' || (response.success != null && response.success !== true) || !['0', 'N/A'].includes(apiCode)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return { data: response.data, scope: object(response.scope) };
}

export function pgyPageDefinition(base: PageDefinition): PageDefinition {
  return {
    ...base,
    classify(url) {
      const state = base.classify(url);
      return state === 'supported' && !isPgyInspirePage(url) ? undefined : state;
    },
    async identify(page) {
      const profile = object((await request(page, routes.profile, 'get')).data);
      const accountId = code(profile?.userId);
      if (!accountId || accountId === '0') throw new CdpPageError('AUTH_UNVERIFIED');
      const role = profile?.role;
      if (role !== 'brand' && role !== 'agent') throw new CdpPageError('PERMISSION_DENIED');
      const allowed = role === 'brand'
        ? object(object((await request(page, routes.brandPermission, 'post', { query: ['contentSquare'] })).data)?.contentSquare)?.result === true
        : (await request(page, routes.agentPermission, 'get')).data === true;
      if (!allowed) throw new CdpPageError('PERMISSION_DENIED');
      return { accountId, brandId: role === 'brand' ? accountId : undefined, authorizationScope: role };
    },
  };
}

function assertPgyScope(scope: Dict | undefined, identity: PageIdentity) {
  if (scope?.accountId !== undefined && code(scope.accountId) !== identity.accountId) throw new CdpPageError('IDENTITY_MISMATCH');
  if (scope?.brandId != null && (!identity.brandId || code(scope.brandId) !== identity.brandId)) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

function reportData(response: Awaited<ReturnType<typeof request>>, identity: PageIdentity, expected: Dict) {
  const data = object(response.data);
  if (!data) throw new CdpPageError('PAGE_READ_FAILED');
  for (const scope of [response.scope, data]) {
    assertPgyScope(scope, identity);
    for (const [key, value] of Object.entries(expected)) {
      if (scope?.[key] === undefined) continue;
      if (scope[key] === value) continue;
      if (key === 'noteId' && scope[key] !== value) throw new CdpPageError('IDENTITY_MISMATCH');
      if (value === null && (scope[key] === '' || (Array.isArray(scope[key]) && scope[key].length === 0))) continue;
      if (scalar(scope[key]) === undefined || String(scope[key]) !== String(value)) throw new CdpPageError('PAGE_CHANGED');
    }
  }
  return data;
}

export function pgyRole(identity: PageIdentity): PgyRole {
  if (identity.authorizationScope === 'brand' || identity.authorizationScope === 'agent') return identity.authorizationScope;
  throw new CdpPageError('AUTH_UNVERIFIED');
}

const keywordFields = {
  search_index: 'searchScore', impressions: 'impNum', reads: 'readNum', engagements: 'engageNum', notes: 'noteNum', authors: 'userNum',
} as const;
const interactionFields = { impressions: 'impNum', reads: 'readNum', likes: 'likeNum', favorites: 'favNum', comments: 'cmtNum',
  shares: 'shareNum', follows: 'followCnt' } as const;

function metrics<T extends Record<string, string>>(fields: T, raw: Dict | undefined, clean: Clean): Record<keyof T, string | null> {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, metric(raw?.[field], clean)])) as Record<keyof T, string | null>;
}

const dateTypes = { 7: 1, 15: 2, 30: 3, 60: 4, 90: 5 } as const;
export type PgyKeywordPeriod = keyof typeof dateTypes;

export async function readPgyKeywordHeat(page: PageProbe, identity: PageIdentity, clean: Clean, keyword: string, period_days: PgyKeywordPeriod) {
  if (!text(keyword, clean) || /[,，]/u.test(keyword)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const query = { searchWord: keyword, dateType: dateTypes[period_days] };
  const summary = reportData(await request(page, routes.stats, 'get', query), identity, query);
  const raw = object(summary.searchWordData);
  if (summary.searchWordData != null && !raw) throw new CdpPageError('PAGE_READ_FAILED');
  const brandTag = code(raw?.brandTag);
  if (brandTag === '2') throw new CdpPageError('PERMISSION_DENIED');
  if (raw?.brandTag != null && brandTag !== '0' && brandTag !== '1') throw new CdpPageError('PAGE_READ_FAILED');
  if (summary.searchWordData === undefined && Object.keys(summary).some(field => ![...dataOnly, 'wordKolProfile'].includes(field))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const totals = { ...metrics(keywordFields, raw, clean), ...metrics(interactionFields, raw, clean) };
  const changes = period_days >= 30 ? raw : undefined;
  const change_30d = { search_index: metric(changes?.searchScore30bm, clean), impressions: metric(changes?.impNum30bm, clean),
    reads: metric(changes?.readNum30bm, clean), engagements: metric(changes?.engageNum30bm, clean), notes: metric(changes?.noteNum30bm, clean),
    authors: metric(changes?.userNum30bm, clean) };
  const dailyScope = { searchWord: keyword };
  let daily_status: 'results' | 'empty' | 'unavailable' | 'permission_denied' = 'empty';
  let daily: (Record<keyof typeof keywordFields, string | null> & { date: string })[] = [];
  try {
    const data = reportData(await request(page, routes.daily, 'get', dailyScope), identity, dailyScope);
    if (!Array.isArray(data.dailyData)) throw new CdpPageError('PAGE_READ_FAILED');
    const dates = new Set<string>();
    daily = data.dailyData.map(item => {
      const point = object(item);
      const date = day(point?.dateKey, clean);
      if (!date || dates.has(date)) throw new CdpPageError('PAGE_READ_FAILED');
      dates.add(date);
      return { date, ...metrics(keywordFields, point, clean) };
    });
    daily_status = daily.length ? 'results' : 'empty';
  } catch (error) {
    if (!(error instanceof CdpPageError) || !['PAGE_READ_FAILED', 'PERMISSION_DENIED'].includes(error.code)) throw error;
    daily_status = error.code === 'PERMISSION_DENIED' ? 'permission_denied' : 'unavailable';
  }
  const available_date = daily.reduce<string | null>((latest, row) => latest === null || row.date > latest ? row.date : latest, null);
  const hasResults = daily.length > 0 || Object.values(totals).some(value => value !== null);
  if (!hasResults && daily_status === 'unavailable') throw new CdpPageError('PAGE_READ_FAILED');
  if (!hasResults && daily_status === 'permission_denied') throw new CdpPageError('PERMISSION_DENIED');
  return { status: hasResults ? 'results' as const : 'empty' as const,
    keyword, period_days, available_date, timezone: 'Asia/Shanghai' as const, totals, change_30d, daily_status, daily };
}

export const pgyCategoryFields = ['noteContentCategory', 'spuIndustry', 'eCommerceIndustry'] as const;
type CategoryField = typeof pgyCategoryFields[number];
type Option = { code: string; label: string | null; wire: Wire; raw: Dict };

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function optionList(value: unknown, clean: Clean): Option[] {
  const known = new Set<string>();
  return list(value).map(item => {
    const raw = object(item);
    const wire = scalar(raw?.itemValue);
    const id = code(wire);
    if (!raw || wire === undefined || !id || clean(id) !== id || known.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
    known.add(id);
    return { code: id, label: text(raw.label, clean), wire, raw };
  });
}

function supportsBoard(entry: Dict, board: string) {
  if (entry.bizType == null) return true;
  if (!Array.isArray(entry.bizType)) throw new CdpPageError('PAGE_READ_FAILED');
  return entry.bizType.length === 0 || entry.bizType.some(item => code(item) === board);
}

function selectorKey(tab: Dict | undefined) {
  const key = tab?.itemKey;
  if (typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z\d_]{0,63}$/.test(key) ||
      ['searchWord', 'pageNum', 'pageSize', 'bizType', 'platform', 'sort', 'accountId', 'brandId', 'noteId', 'constructor', 'prototype'].includes(key)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return key;
}

function categoryOptions(value: unknown[], field: CategoryField, board: string, clean: Clean, parent_code: string | null = null, depth = 0) {
  if (depth > 8) throw new CdpPageError('PAGE_READ_FAILED');
  type Category = { field: CategoryField; code: string; label: string | null; parent_code: string | null; wire: Wire };
  const result: Category[] = [];
  for (const option of optionList(value, clean)) {
    if (!supportsBoard(option.raw, board)) continue;
    const wire = parent_code ? `${parent_code}#${option.wire}` : option.wire;
    const id = code(wire);
    if (!id || clean(id) !== id) throw new CdpPageError('PAGE_READ_FAILED');
    result.push({ field, code: id, label: option.label, parent_code, wire });
    if (option.raw.children != null) result.push(...categoryOptions(list(option.raw.children), field, board, clean, id, depth + 1));
  }
  return result;
}

function choose(options: Option[], requested: string | undefined) {
  const selected = requested === undefined ? options[0] : options.find(option => option.code === requested);
  if (!selected) throw new CdpPageError('REPORT_FILTER_INVALID');
  return selected;
}

function summarize(options: Option[]) {
  return options.map(({ code, label }) => ({ code, label }));
}

function totalCount(value: unknown) {
  const n = typeof value === 'string' && /^\d{1,16}$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function noteUrl(value: unknown, id: string, clean: Clean) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const canonical = xhsNoteUrl(new URL(value));
    if (!canonical) return null;
    if (new URL(canonical).pathname.split('/').filter(Boolean).at(-1) !== id) throw new CdpPageError('IDENTITY_MISMATCH');
    return clean(canonical) === canonical ? canonical : null;
  } catch (error) {
    if (error instanceof CdpPageError) throw error;
    return null;
  }
}

function noteMetrics(data: Dict, clean: Clean) {
  const counts = metrics(interactionFields, data, clean);
  const hidden = (Object.keys(interactionFields) as (keyof typeof interactionFields)[]).filter(key => {
    const value = data[interactionFields[key]];
    return value === -1 || value === '-1';
  });
  for (const name of hidden) counts[name] = null;
  return { metrics: counts, masked_metrics: hidden };
}

export type PgyNoteListArgs = { keyword?: string; board?: string; sort?: string; period?: string; page?: number;
  category?: { field: CategoryField; code: string } };

export async function listPgyNotes(page: PageProbe, identity: PageIdentity, clean: Clean, args: PgyNoteListArgs) {
  const keyword = args.keyword ?? '';
  if (keyword && !text(keyword, clean)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const query = { platform: 1 };
  const catalog = reportData(await request(page, routes.filters, 'get', query), identity, query);
  const boards = optionList(object(catalog.titleTabs)?.itemList, clean);
  const board = choose(boards, args.board);
  const sorted = object(catalog.sortTabs);
  const dates = object(catalog.sortDayTabs);
  const sortKey = selectorKey(sorted);
  const periodKey = selectorKey(dates);
  if (sortKey !== 'orderBy' || sortKey === periodKey || !sorted || !dates) throw new CdpPageError('PAGE_READ_FAILED');
  const filters = list(catalog.filterTabs).map(item => {
    const filter = object(item);
    if (!filter) throw new CdpPageError('PAGE_READ_FAILED');
    return filter;
  }).filter(filter => supportsBoard(filter, board.code));
  const categoryTabs = filters.filter(filter => filter.type === 'tree' && pgyCategoryFields.some(field => field === filter.itemKey));
  const categories: ReturnType<typeof categoryOptions> = [];
  for (const filter of categoryTabs) {
    const field = filter.itemKey as CategoryField;
    let response;
    try {
      response = await request(page, routes.tree, 'get', { ...query, type: 'tree', itemKey: field });
    } catch (error) {
      if (args.category?.field !== field && error instanceof CdpPageError &&
          ['PERMISSION_DENIED', 'PAGE_READ_FAILED'].includes(error.code)) continue;
      throw error;
    }
    assertPgyScope(response.scope, identity);
    if (response.scope?.itemKey !== undefined && response.scope.itemKey !== field) throw new CdpPageError('PAGE_CHANGED');
    categories.push(...categoryOptions(list(response.data), field, board.code, clean));
  }
  const filtersByKey: Record<string, Wire> = {};
  for (const filter of filters) {
    if (filter.type !== 'requiredSelect' || filter.defaultValue == null || (Array.isArray(filter.defaultValue) && !filter.defaultValue.length)) continue;
    const key = selectorKey(filter);
    if (key === sortKey || key === periodKey || Object.hasOwn(filtersByKey, key)) throw new CdpPageError('PAGE_READ_FAILED');
    const value = scalar(Array.isArray(filter.defaultValue) ? filter.defaultValue[0] : filter.defaultValue);
    if (value === undefined || clean(String(value)) !== String(value)) throw new CdpPageError('PAGE_READ_FAILED');
    filtersByKey[key] = value;
  }
  if (args.category) {
    const selected = categories.find(item => item.field === args.category?.field && item.code === args.category.code);
    if (!selected) throw new CdpPageError('REPORT_FILTER_INVALID');
    filtersByKey[selected.field] = selected.wire;
  }
  const periods = supportsBoard(dates, board.code) ? optionList(dates.itemList, clean).filter(item => supportsBoard(item.raw, board.code)) : [];
  const period = choose(periods, args.period);
  filtersByKey[periodKey] = period.wire;
  const sorts = supportsBoard(sorted, board.code) ? optionList(sorted.itemList, clean).filter(item => {
    if (!supportsBoard(item.raw, board.code)) return false;
    if (item.raw.filterType == null) return true;
    return list(item.raw.filterType).every(rule => {
      const item = object(rule);
      const key = selectorKey(item);
      return list(item?.itemValue).some(value => scalar(value) !== undefined && scalar(value) === filtersByKey[key]);
    });
  }) : [];
  const sort = choose(sorts, args.sort);
  const direction = scalar(sort.raw.sort);
  if (sort.raw.sort != null && (direction === undefined || clean(String(direction)) !== String(direction))) throw new CdpPageError('PAGE_READ_FAILED');
  const pageNumber = args.page ?? 1;
  const body = { platform: 1, searchWord: keyword, bizType: board.wire, pageNum: pageNumber, pageSize,
    [sortKey]: sort.wire, ...(direction !== undefined && { sort: direction }), ...filtersByKey };
  const filterKeys = [...new Set([...pgyCategoryFields, ...filters.map(selectorKey)])];
  const expected = { ...Object.fromEntries(filterKeys.map(key => [key, null])), ...body };
  const result = reportData(await request(page, routes.notes, 'post', body, filterKeys), identity, expected);
  const records = list(result.noteList);
  const total = totalCount(result.total);
  if (result.total != null && total === null) throw new CdpPageError('PAGE_READ_FAILED');
  const offset = (pageNumber - 1) * pageSize;
  const expectedRows = total === null ? null : Math.min(pageSize, Math.max(0, total - offset));
  if (records.length > (expectedRows ?? pageSize)) throw new CdpPageError('PAGE_READ_FAILED');
  const coverage = expectedRows === null ? 'unknown' : records.length < expectedRows ? 'partial' : 'complete';
  const ids = new Set<string>();
  const rows = records.map((entry, index) => {
    const row = object(entry);
    const note = object(row?.noteInfo);
    const author = object(row?.userInfo);
    const id = typeof note?.noteId === 'string' ? note.noteId : '';
    if (!note || !xhsNoteId.test(id) || clean(id) !== id || ids.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
    ids.add(id);
    const kind = code(note.noteType);
    return { rank: offset + index + 1, note_id: id, title: text(note.title, clean), note_url: noteUrl(note.noteLink, id, clean),
      note_type: kind === '1' ? 'image' as const : kind === '2' ? 'video' as const : null,
      author_name: text(author?.nickName, clean), follower_count: metric(author?.fansNum, clean), ...noteMetrics(note, clean) };
  });
  const has_next = total !== null && pageNumber < pgyMaxPage && pageNumber * pageSize < total;
  return { status: rows.length ? 'results' as const : 'empty' as const, keyword, board: board.code, sort: sort.code, period: period.code,
    category: args.category ?? null, boards: summarize(boards), sorts: summarize(sorts), periods: summarize(periods),
    categories: categories.map(({ wire: _wire, ...item }) => item), pagination: { page: pageNumber, page_size: pageSize, total, coverage, has_next,
      next_page: has_next ? pageNumber + 1 : null }, rows };
}

export async function readPgyNoteInteractions(page: PageProbe, identity: PageIdentity, clean: Clean, id: string) {
  if (!xhsNoteId.test(id) || clean(id) !== id) throw new CdpPageError('REPORT_FILTER_INVALID');
  const query = { bizCode: '' };
  const data = reportData(await request(page, `${routes.detail}${id}/detail`, 'get', query), identity, { ...query, noteId: id });
  const note_url = noteUrl(data.noteLink, id, clean);
  const { metrics, masked_metrics } = noteMetrics(data, clean);
  const status = Object.values(metrics).some(value => value !== null) ? 'results' as const : 'empty' as const;
  if (status === 'empty' && !masked_metrics.length && typeof data.title !== 'string' && data.noteId === undefined && note_url === null &&
      Object.keys(data).some(field => !dataOnly.some(known => known === field))) throw new CdpPageError('PAGE_READ_FAILED');
  return { status, note_id: id, title: text(data.title, clean), note_url, metrics, masked_metrics };
}

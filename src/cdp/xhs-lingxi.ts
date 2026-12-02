import { randomUUID } from 'node:crypto';
import { browserHasVerificationNotice, CdpPageError, isBrowserVerificationResult } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';
import { xhsMerchantRequestGuard, xhsReadMarkerHeader } from './xhs-merchant-request.js';

export const lingxiOrigin = 'https://idea.xiaohongshu.com';
const searchPath = /^\/idea\/creativity\/searchInsight\/?$/;
const routes = {
  profile: ['USER_OUT_INFO', '/api/idea/outer/user/info'],
  constants: ['SEARCH_INSIGHT_CONSTANTS', '/api/idea/searchInsight/constants'],
  validate_words: ['SEARCH_INSIGHT_WORDPACKAGE_VALIDATE', '/api/idea/searchInsight/wordValidate'],
  related: ['SEARCH_INSIGHT_UP_DOWN_STREAM_WORD', '/api/idea/searchInsight/upDownStreamWord'],
  word_attributes: ['SEARCH_INSIGHT_ATTRIBUTE', '/api/idea/searchInsight/mappingAttribute'],
  search_word_rank: ['SEARCH_INSIGHT_HOT_WORD_RANKTOTAL_V2', '/api/idea/searchInsight/rankTotalV2'],
  attribute_proportions: ['SEARCH_INSIGHT_ATTR_WORD_FLOWRATE', '/api/idea/trend/1002'],
  attribute_trends: ['SEARCH_INSIGHT_ATTR_WORD_TREND', '/api/idea/trend/2002'],
} as const;
export const lingxiCookieUrls = Object.values(routes).map(([, pathname]) => lingxiOrigin + pathname);
export const isLingxiSearchPage = (url: URL) => url.origin === lingxiOrigin && searchPath.test(url.pathname);

type Dict = Record<string, unknown>;
type Clean = (value: string) => string;
const object = (value: unknown): Dict | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dict : undefined;
const codePattern = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u;
const permissions = {
  search: 'idea_search_insight_view',
  related: 'idea_upstream_downstream',
  keywords: 'keyword_insight',
  extended_dates: 'idea_length_of_time',
  hot_words: 'idea_hotwords',
  word_attribute_filters: 'idea_hotwords_attribute',
  flat_words_only: 'idea_nodropdown',
} as const;
const scopeFields = ['accountId', 'buserId', 'brandId', 'taxonomyCodes', 'keywords', 'startTime', 'endTime', 'timePartition',
  'regionCodes', 'wordPackageIds', 'userGroupCode', 'filterIndustryCodes', 'sortIndex', 'top', 'onlyBrand', 'version', 'type', 'isStructured', 'attributeCodes', 'dimensionIndex',
  'attributeTypeRequestVersion', 'attributeTypeV2RequestLevel', 'selectedCodes', 'secondSelectedCodes', 'normalizedFlag', 'lastYearComparePeriod'];
const dayMs = 86_400_000;

function code(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && codePattern.test(value) && !/^(?:null|undefined|nan)$/i.test(value) ? value : undefined;
}

const absentId = (value: unknown) => value == null || value === '' || value === 0 || value === '0';

function text(value: unknown, clean: Clean, max = 200) {
  if (typeof value !== 'string' || value.length > max || clean(value) !== value) return null;
  const trimmed = value.trim();
  return trimmed && trimmed !== '-' && trimmed !== '--' ? trimmed : null;
}

function date(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
}

function isAllowed(identity: PageIdentity, permission: keyof typeof permissions) {
  return identity.authorizationScope?.split(',').includes(permission) === true;
}

export const canReadLingxiSearchReport = (identity: PageIdentity) => isAllowed(identity, 'search');

async function request(page: PageProbe, route: keyof typeof routes, body?: Dict) {
  const [api, pathname] = routes[route];
  const marker = randomUUID();
  const reported = object(await page.evaluate(`(async () => {
    if (location.origin !== ${JSON.stringify(lingxiOrigin)}) return { state: 'unsupported' };
    if (${browserHasVerificationNotice}) return {verification:true};
    const provided = document.getElementById('app')?._vnode?.component?.provides;
    const transports = provided ? Object.getOwnPropertySymbols(provided).filter(key => key.description === 'HTTP') : [];
    const http = transports.length === 1 && provided[transports[0]];
    if (typeof http?.get !== 'function' || typeof http?.post !== 'function' || typeof http?.makeUri !== 'function') {
      return { state: 'unavailable' };
    }
    try {
      const api = ${JSON.stringify(api)};
      if (new URL(http.makeUri(api), location.origin).href !== ${JSON.stringify(lingxiOrigin + pathname)}) {
        return { state: 'unavailable' };
      }
      const options = { extractData:false, transform:false, withCredentials:true, timeout:12000,
        headers:{[${JSON.stringify(xhsReadMarkerHeader)}]:${JSON.stringify(marker)}} };
      const body = ${JSON.stringify(body ?? null)};
      const reply = body === null ? await http.get(api, options) : await http.post(api, body, options);
      if (${browserHasVerificationNotice}) return {verification:true};
      const data = reply?.data;
      if (${JSON.stringify(route)} === 'profile') {
        const roles = Array.isArray(data?.permissions) ? data.permissions : [];
        const authorizationScope = Object.entries(${JSON.stringify(permissions)}).filter(([, permission]) => roles.includes(permission))
          .map(([feature]) => feature).join(',');
        return { state: 'response', code: reply?.code, success: reply?.success, data: {
          buserId: data?.buserId, userId: data?.userId, brandId: data?.brandId,
          authorizationScope,
        } };
      }
      const scope = Object.fromEntries(${JSON.stringify(scopeFields)}
        .filter(key => reply?.[key] !== undefined).map(key => [key, reply[key]]));
      return { state: 'response', code: reply?.code, success: reply?.success, scope, data };
    } catch (error) {
      return { state: 'failure', status: error?.status || error?.statusCode, code: error?.code ?? error?.data?.code };
    }
  })()`, 'main', route === 'profile' ? 8_000 : 2_000_000, isBrowserVerificationResult, undefined, 20_000,
    xhsMerchantRequestGuard(lingxiOrigin + pathname, body === undefined ? 'GET' : 'POST', marker, body)));
  if (reported?.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (reported?.state === 'unavailable') throw new CdpPageError(route === 'profile' ? 'AUTH_UNVERIFIED' : 'PAGE_READ_FAILED');
  const apiCode = String(reported?.code ?? '');
  if (reported?.status === 403 || apiCode === '90180105') throw new CdpPageError('PERMISSION_DENIED');
  if (reported?.status === 401 || apiCode === '90180103' || apiCode === '-101') throw new CdpPageError('AUTH_EXPIRED');
  if (reported?.status === 406 || reported?.status === 461 || reported?.status === 471) throw new CdpPageError('PLATFORM_VERIFICATION');
  if (reported?.state !== 'response' || (reported.success != null && reported.success !== true) || !['0', 'N/A'].includes(apiCode)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return { data: reported.data, scope: object(reported.scope) };
}

function optionalBrand(value: unknown, error: 'AUTH_UNVERIFIED' | 'IDENTITY_MISMATCH') {
  if (absentId(value)) return;
  const id = code(value);
  if (!id) throw new CdpPageError(error);
  return id;
}

export function lingxiPageDefinition(base: PageDefinition): PageDefinition {
  return {
    ...base,
    classify(url) {
      const state = base.classify(url);
      if (state === 'supported' && /^\/notPermission\/?$/.test(url.pathname)) return 'permission';
      return state;
    },
    async identify(page) {
      const data = object((await request(page, 'profile')).data);
      const accountId = code(absentId(data?.buserId) ? data?.userId : data?.buserId);
      if (!accountId || absentId(accountId)) throw new CdpPageError('AUTH_UNVERIFIED');
      const brandId = optionalBrand(data?.brandId, 'AUTH_UNVERIFIED');
      if (typeof data?.authorizationScope !== 'string') throw new CdpPageError('AUTH_UNVERIFIED');
      return { accountId, brandId, authorizationScope: data.authorizationScope };
    },
  };
}

function verifyIdentity(scope: Dict | undefined, identity: PageIdentity) {
  for (const field of ['accountId', 'buserId']) {
    if (scope?.[field] !== undefined && code(scope[field]) !== identity.accountId) throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (scope?.brandId !== undefined && optionalBrand(scope.brandId, 'IDENTITY_MISMATCH') !== identity.brandId) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

type Option = { code: string; name: string | null; wire: string | number; selected: boolean };
type Category = Option & { parent_code: string | null; selectable: boolean };

function categories(raw: unknown, clean: Clean) {
  if (raw === null) return new Map<string, Category>();
  if (!Array.isArray(raw)) throw new CdpPageError('PAGE_READ_FAILED');
  const entries = new Map<string, Category>();
  function visit(nodes: unknown[], parent_code: string | null, depth: number) {
    if (depth > 16) throw new CdpPageError('PAGE_READ_FAILED');
    for (const node of nodes) {
      const item = object(node);
      const wire = item?.code;
      const id = code(wire);
      if (!item || !id || (typeof wire !== 'number' && typeof wire !== 'string') || entries.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
      if (clean(id) !== id) throw new CdpPageError('PAGE_READ_FAILED');
      entries.set(id, { code: id, wire, name: text(item.name, clean), parent_code,
        selectable: item.enable === true || item.enable === 1 || item.enable === '1', selected: Boolean(item.selected) });
      if (item.children == null) continue;
      if (!Array.isArray(item.children)) throw new CdpPageError('PAGE_READ_FAILED');
      visit(item.children, id, depth + 1);
    }
  }
  visit(raw, null, 1);
  return entries;
}

function options(raw: unknown, clean: Clean): Option[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new CdpPageError('PAGE_READ_FAILED');
  const seen = new Set<string>();
  return raw.flatMap(item => {
    const option = object(item);
    const wire = option?.code;
    if (!option || (typeof wire !== 'number' && typeof wire !== 'string') || !code(wire)) throw new CdpPageError('PAGE_READ_FAILED');
    const id = String(wire);
    if (clean(id) !== id || seen.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
    seen.add(id);
    return option.enable === false || option.enable === 0 || option.enable === '0' ? []
      : [{ code: id, name: text(option.name, clean), wire, selected: Boolean(option.selected) }];
  });
}

async function searchContext(page: PageProbe, identity: PageIdentity, clean: Clean) {
  if (!canReadLingxiSearchReport(identity)) throw new CdpPageError('PERMISSION_DENIED');
  const reply = await request(page, 'constants');
  const data = object(reply.data);
  verifyIdentity(reply.scope, identity);
  verifyIdentity(data, identity);
  if (!data) throw new CdpPageError('PAGE_READ_FAILED');
  const taxonomy = categories(data.taxonomyTree, clean);
  const available_date = date(data.endTime);
  const startDate = date(data.startTime);
  if ([data.endTime, data.startTime].some(value => value != null && value !== '' && !date(value))) throw new CdpPageError('PAGE_READ_FAILED');
  if ([available_date, startDate].some(value => value !== null && clean(value) !== value)) throw new CdpPageError('PAGE_READ_FAILED');
  if (startDate && available_date && startDate > available_date) throw new CdpPageError('PAGE_READ_FAILED');
  const timePartitions = data.timePartition;
  const partitionMap = object(timePartitions);
  if (timePartitions != null && !Array.isArray(timePartitions) && !partitionMap) throw new CdpPageError('PAGE_READ_FAILED');
  const partitionOptions = Array.isArray(timePartitions) ? timePartitions : Object.values(partitionMap ?? {});
  const dailyPartition = timePartitions == null ? '1' : options(partitionOptions, clean).find(option => option.code === '1')?.wire;
  // The ordinary daily picker uses the last 90 days ending on the platform date.
  const dayFloor = available_date && dailyPartition !== undefined
    ? new Date(Date.parse(available_date) - 90 * dayMs).toISOString().slice(0, 10) : null;
  const earliest_daily_date = dayFloor && startDate && startDate > dayFloor ? startDate : dayFloor;
  const dayLimit = data.timeRange || 185;
  const platformLimit = typeof dayLimit === 'string' && /^\d+$/.test(dayLimit) ? Number(dayLimit) : dayLimit;
  const max_day_window = isAllowed(identity, 'extended_dates') ? platformLimit : 122;
  if (typeof max_day_window !== 'number' || !Number.isSafeInteger(max_day_window) || max_day_window < 1 ||
      clean(String(max_day_window)) !== String(max_day_window)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const sortIndexes = options(data.statisticalIndex, clean);
  const topSizes = options(data.topSize, clean);
  if (taxonomy.size && !available_date) throw new CdpPageError('PAGE_READ_FAILED');
  return { taxonomy, available_date, earliest_daily_date, dailyPartition, max_day_window, sortIndexes, topSizes, constants: data };
}

export async function readLingxiSearchContext(page: PageProbe, identity: PageIdentity, clean: Clean) {
  const { taxonomy, available_date, earliest_daily_date, max_day_window, sortIndexes, topSizes } = await searchContext(page, identity, clean);
  const summary = ({ code, name }: Option) => ({ code, name });
  return { status: [...taxonomy.values()].some(entry => entry.selectable) ? 'results' as const : 'empty' as const,
    available_date, earliest_daily_date, max_day_window, categories: [...taxonomy.values()].map(({ code, name, parent_code, selectable }) =>
      ({ code, name, parent_code, selectable })),
    sort_indexes: sortIndexes.map(summary), top_sizes: topSizes.map(summary) };
}

export type LingxiSearchArgs = { category_codes: string[]; keywords?: string[]; start_date?: string; end_date?: string };

export type LingxiRelatedArgs = LingxiSearchArgs & {
  sort_index?: string; top_size?: string; brand_words_only?: boolean };

function verifyReportScope(scope: Dict | undefined, identity: PageIdentity, body: Dict) {
  verifyIdentity(scope, identity);
  for (const field of scopeFields) {
    const value = scope?.[field];
    if (value === undefined || !Object.hasOwn(body, field)) continue;
    const expected = body[field];
    if ((field === 'userGroupCode' && expected === null && absentId(value)) ||
        (field === 'wordPackageIds' && Array.isArray(expected) && !expected.length && value === null)) continue;
    const matches = Array.isArray(expected)
      ? Array.isArray(value) && value.length === expected.length && value.every((item, index) =>
        field === 'keywords' ? item === expected[index] : code(item) !== undefined && code(item) === code(expected[index]))
      : (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') && String(value) === String(expected);
    if (!matches) throw new CdpPageError('PAGE_CHANGED');
  }
}

function reportData(reply: Awaited<ReturnType<typeof request>>, identity: PageIdentity, body: Dict) {
  const data = object(reply.data);
  const expected = { wordPackageIds: [], userGroupCode: null, ...body };
  verifyReportScope(reply.scope, identity, expected);
  verifyReportScope(data, identity, expected);
  if (!data) throw new CdpPageError('PAGE_READ_FAILED');
  return data;
}

function display(value: unknown, clean: Clean) {
  return text(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? String(value) : value, clean, 80);
}

function responseList(raw: unknown): unknown[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new CdpPageError('PAGE_READ_FAILED');
  return raw;
}

function metricDetails(raw: unknown, clean: Clean) {
  return responseList(raw).flatMap(detail => {
    const metric = object(detail);
    if (!metric || typeof metric.name !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
    const label = text(metric.name, clean);
    return label ? [{ label, value_text: display(metric.value, clean) }] : [];
  });
}

function rankedRows(raw: unknown, clean: Clean) {
  return responseList(raw).flatMap((raw, index) => {
    const row = object(raw);
    if (!row || typeof row.name !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
    const details = metricDetails(row.detailData, clean);
    const keyword = text(row.name, clean);
    if (!keyword) return [];
    const value = object(row.value)?.value ?? row.value;
    return [{ rank: index + 1, keyword, value_text: display(value, clean), details }];
  });
}

function relatedRows(raw: unknown, sort: string, clean: Clean) {
  if (raw == null) return [];
  const bySort = object(raw);
  if (!bySort) throw new CdpPageError('PAGE_READ_FAILED');
  return rankedRows(Object.hasOwn(bySort, sort) ? bySort[sort] : undefined, clean);
}

async function searchQuery(page: PageProbe, identity: PageIdentity, clean: Clean, args: LingxiSearchArgs) {
  const keywords = args.keywords ?? [];
  if (keywords.length && !isAllowed(identity, 'keywords')) throw new CdpPageError('PERMISSION_DENIED');
  const context = await searchContext(page, identity, clean);
  const { taxonomy, available_date, earliest_daily_date, dailyPartition, max_day_window } = context;
  const requested = new Set(args.category_codes);
  const rootCodes = new Set<string>();
  const taxonomyCodes: (string | number)[] = [];
  for (const id of requested) {
    const entry = taxonomy.get(id);
    if (!entry?.selectable) throw new CdpPageError('PERMISSION_DENIED');
    taxonomyCodes.push(entry.wire);
    let ancestor = entry;
    while (ancestor.parent_code !== null) {
      if (requested.has(ancestor.parent_code)) throw new CdpPageError('REPORT_FILTER_INVALID');
      ancestor = taxonomy.get(ancestor.parent_code)!;
    }
    rootCodes.add(ancestor.code);
  }
  if (rootCodes.size > 3) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (dailyPartition === undefined) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (!available_date || !earliest_daily_date) throw new CdpPageError('PAGE_READ_FAILED');
  const end_date = args.end_date ?? available_date;
  const defaultStart = new Date(Date.parse(end_date) - (Math.min(7, max_day_window) - 1) * dayMs).toISOString().slice(0, 10);
  const start_date = args.start_date ?? (defaultStart > earliest_daily_date ? defaultStart : earliest_daily_date);
  if (start_date > end_date || end_date > available_date || start_date < earliest_daily_date ||
      (Date.parse(end_date) - Date.parse(start_date)) / dayMs + 1 > max_day_window ||
      [start_date, end_date].some(value => clean(value) !== value)) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (keywords.some(keyword => !text(keyword, clean))) throw new CdpPageError('REPORT_FILTER_INVALID');
  return { context, rootCodes, body: { taxonomyCodes, keywords, startTime: start_date, endTime: end_date, timePartition: dailyPartition, regionCodes: [] },
    output: { available_date, start_date, end_date, timezone: 'Asia/Shanghai' as const, category_codes: args.category_codes, keywords } };
}

async function validateKeywords(page: PageProbe, keywords: string[]) {
  if (keywords.length) await request(page, 'validate_words', { wordPackageIds: [], keywords });
}

export async function readLingxiRelatedWords(page: PageProbe, identity: PageIdentity, clean: Clean, args: LingxiRelatedArgs) {
  if (!isAllowed(identity, 'related')) throw new CdpPageError('PERMISSION_DENIED');
  const query = await searchQuery(page, identity, clean, args);
  const { sortIndexes, topSizes } = query.context;
  const selectedSort = args.sort_index ? sortIndexes.find(option => option.code === args.sort_index) : sortIndexes[0];
  const selectedTop = args.top_size ? topSizes.find(option => option.code === args.top_size) : topSizes[0];
  if (!selectedSort || !selectedTop) throw new CdpPageError('REPORT_FILTER_INVALID');
  const brand_words_only = args.brand_words_only === true;
  const body = { ...query.body, sortIndex: selectedSort.wire, top: selectedTop.wire, onlyBrand: brand_words_only,
    attributeCodes: [brand_words_only ? '品牌' : '全部'], filterIndustryCodes: [] };
  await validateKeywords(page, query.body.keywords);
  const data = reportData(await request(page, 'related', body), identity, body);
  if (!Object.hasOwn(data, 'upStreamWord') && !Object.hasOwn(data, 'downStreamWord') &&
      Object.keys(data).some(field => !scopeFields.includes(field))) throw new CdpPageError('PAGE_READ_FAILED');
  const upstream = relatedRows(data.upStreamWord, selectedSort.code, clean);
  const downstream = relatedRows(data.downStreamWord, selectedSort.code, clean);
  return { status: upstream.length || downstream.length ? 'results' as const : 'empty' as const, ...query.output,
    sort_index: selectedSort.code, top_size: selectedTop.code, brand_words_only, upstream, downstream };
}

export type LingxiSearchWordArgs = LingxiSearchArgs & {
  ranking?: 'popular' | 'rising';
  top_size?: string;
  structured?: boolean;
  attribute_codes?: string[];
};

export async function readLingxiSearchWords(page: PageProbe, identity: PageIdentity, clean: Clean, args: LingxiSearchWordArgs) {
  if (!isAllowed(identity, 'hot_words')) throw new CdpPageError('PERMISSION_DENIED');
  const canFilter = isAllowed(identity, 'word_attribute_filters');
  if (args.attribute_codes?.length && !canFilter) throw new CdpPageError('PERMISSION_DENIED');
  const ranking = args.ranking ?? 'popular';
  const structured = args.structured === true;
  const flatOnly = isAllowed(identity, 'flat_words_only');
  if (flatOnly && (structured || ranking === 'rising')) throw new CdpPageError('PERMISSION_DENIED');
  const query = await searchQuery(page, identity, clean, args);
  const { constants } = query.context;
  const offeredTopSizes = options(constants.structuredTopSize, clean);
  const defaultTop = offeredTopSizes.find(option => option.selected) ?? offeredTopSizes[0];
  if (flatOnly && args.top_size && args.top_size !== defaultTop?.code) throw new CdpPageError('PERMISSION_DENIED');
  const top = args.top_size ? offeredTopSizes.find(option => option.code === args.top_size) : defaultTop;
  if (!top) throw new CdpPageError('REPORT_FILTER_INVALID');
  const topSizes = flatOnly ? [top] : offeredTopSizes;
  if (structured) {
    const supported = new Set(options(constants.attributeSupportTaxonomy, clean).map(option => option.code));
    if (query.rootCodes.size !== 1 || ![...query.rootCodes].every(root => supported.has(root))) throw new CdpPageError('REPORT_FILTER_INVALID');
  }

  await validateKeywords(page, query.body.keywords);
  const mapping = { taxonomyCodes: query.body.taxonomyCodes, version: 2 };
  const catalog = reportData(await request(page, 'word_attributes', mapping), identity, mapping);
  if (catalog.attributeList === undefined && Object.keys(catalog).some(field => !scopeFields.includes(field))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const attributes = categories(catalog.attributeList ?? [], clean);
  const entries = [...attributes.values()];
  const selected = args.attribute_codes ?? entries.filter(item => item.selectable && item.selected).map(item => item.code);
  for (const id of selected) {
    if (!attributes.get(id)?.selectable) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const all = selected.filter(id => id === '全部' || id === '全部属性');
  if (all.length && selected.length > 1) throw new CdpPageError('REPORT_FILTER_INVALID');
  const parents = new Set(entries.map(item => item.parent_code));
  const attribute_codes = all.length ? entries.filter(item => item.selectable && !item.code.includes('全部') && !parents.has(item.code)).map(item => item.code) : selected;
  let rows: ReturnType<typeof rankedRows> = [];
  if (attribute_codes.length) {
    const body = { ...query.body, top: top.wire, type: ranking === 'popular' ? '1' : '2',
      attributeCodes: attribute_codes.map(id => attributes.get(id)!.wire), ...(structured && { isStructured: true }) };
    const data = reportData(await request(page, 'search_word_rank', body), identity, { ...body, isStructured: structured,
      selectedCodes: [], secondSelectedCodes: [], normalizedFlag: false });
    if (data.dataList === undefined && Object.keys(data).some(field => !scopeFields.includes(field))) throw new CdpPageError('PAGE_READ_FAILED');
    rows = rankedRows(data.dataList, clean);
  }
  return { status: rows.length ? 'results' as const : 'empty' as const, ...query.output, ranking, structured, top_size: top.code,
    top_sizes: topSizes.map(({ code, name }) => ({ code, name })), attribute_codes: canFilter ? attribute_codes : [],
    attributes: canFilter ? entries.map(({ code, name, parent_code, selectable }) => ({ code, name, parent_code, selectable })) : [], rows };
}

export type LingxiDemandAttributeArgs = LingxiSearchArgs & {
  dimension_index?: string;
  attribute_level?: '1' | '2';
  attribute_code?: string;
  compare_last_year?: boolean;
};

function dimensionData<T>(data: Dict, dimension: string, available: Set<string>, clean: Clean, decode: (chart: Dict) => T) {
  let selected: { title: string | null; data: T } | undefined;
  for (const [key, value] of Object.entries(data)) {
    if (!available.has(key) || value == null) continue;
    const chart = object(value);
    if (!chart || !Array.isArray(chart.dataList)) throw new CdpPageError('PAGE_READ_FAILED');
    const decoded = decode(chart);
    if (key === dimension) selected = { title: text(chart.trendName, clean), data: decoded };
  }
  if (selected) return selected;
  if (Object.keys(data).some(field => !available.has(field) && !scopeFields.includes(field))) throw new CdpPageError('PAGE_READ_FAILED');
  return { title: null, data: decode({}) };
}

type AttributeRow = {
  attribute_code: string | null;
  parent_attribute_code: string | null;
  wire: string | number | null;
  label: string;
  value_text: string | null;
  details: ReturnType<typeof metricDetails>;
};

function attributeRows(raw: unknown, clean: Clean, parent: string | null = null, depth = 0): AttributeRow[] {
  if (raw == null) return [];
  if (depth > 8) throw new CdpPageError('PAGE_READ_FAILED');
  return responseList(raw).flatMap(entry => {
    const row = object(entry);
    if (!row || (typeof row.name !== 'string' && !Array.isArray(row.children))) throw new CdpPageError('PAGE_READ_FAILED');
    const wire = typeof row.code === 'string' || typeof row.code === 'number' ? row.code : null;
    const id = code(wire);
    const attribute_code = id && clean(id) === id ? id : null;
    const label = text(row.name, clean);
    const details = metricDetails(row.detailData, clean);
    const item = label ? [{ attribute_code, parent_attribute_code: parent, wire: attribute_code ? wire : null, label,
      value_text: display(row.value, clean), details }] : [];
    return [...item, ...attributeRows(row.children, clean, label && attribute_code ? attribute_code : parent, depth + 1)];
  });
}

function proportionGroups(raw: unknown, clean: Clean) {
  return responseList(raw).map(entry => {
    const group = object(entry);
    if (!group || !Array.isArray(group.dataList)) throw new CdpPageError('PAGE_READ_FAILED');
    return { label: text(group.name, clean), rows: attributeRows(group.dataList, clean) };
  });
}

function trendSeries(chart: Dict, clean: Clean) {
  const labels = responseList(chart.axisNames);
  return responseList(chart.dataList).flatMap(entry => {
    const series = object(entry);
    if (!series || typeof series.indexName !== 'string' || !Array.isArray(series.dataList)) throw new CdpPageError('PAGE_READ_FAILED');
    const points = series.dataList.map((entry, index) => {
      const point = object(entry);
      if (!point) throw new CdpPageError('PAGE_READ_FAILED');
      const axis_label = text(labels[index], clean);
      const peak = point.peakFlag;
      const peak_flag = peak === true || peak === 1 || peak === '1' ? true : peak === false || peak === 0 || peak === '0' ? false : null;
      return { axis_label, value_text: display(point.value, clean), peak_flag };
    });
    const label = text(series.indexName, clean);
    return label ? [{ label, axis_name: text(series.valueAxisName, clean), points }] : [];
  });
}

export async function readLingxiDemandAttributes(page: PageProbe, identity: PageIdentity, clean: Clean, args: LingxiDemandAttributeArgs) {
  const query = await searchQuery(page, identity, clean, args);
  const { sortIndexes } = query.context;
  const dimension = args.dimension_index ? sortIndexes.find(option => option.code === args.dimension_index) : sortIndexes[0];
  if (!dimension) throw new CdpPageError('REPORT_FILTER_INVALID');
  const dimension_index = dimension.code;
  const attribute_level = args.attribute_level ?? '1';
  const compare_last_year = args.compare_last_year === true;
  const attribute_code = args.attribute_code ?? null;
  const dimensions = new Set(sortIndexes.map(option => option.code));
  const body = { ...query.body, attributeTypeRequestVersion: '2', attributeTypeV2RequestLevel: attribute_level };
  await validateKeywords(page, query.body.keywords);
  async function readProportions(filters: Dict) {
    const data = reportData(await request(page, 'attribute_proportions', filters), identity, { selectedCodes: [], ...filters });
    return dimensionData(data, dimension_index, dimensions, clean, chart => proportionGroups(chart.dataList, clean));
  }
  let distribution = await readProportions(body);
  const selectedCodes: (string | number)[] = [];
  if (attribute_code) {
    const candidates = new Set(distribution.data.flatMap(group => group.rows).filter(row => row.attribute_code === attribute_code).map(row => row.wire));
    const [wire] = candidates;
    if (candidates.size !== 1 || wire == null) throw new CdpPageError('REPORT_FILTER_INVALID');
    selectedCodes.push(wire);
    distribution = await readProportions({ ...body, selectedCodes });
  }
  const trendBody = { ...body, selectedCodes, lastYearComparePeriod: Number(compare_last_year) };
  const data = reportData(await request(page, 'attribute_trends', trendBody), identity, trendBody);
  const trend = dimensionData(data, dimension_index, dimensions, clean, chart => trendSeries(chart, clean));
  const hasResults = distribution.data.some(group => group.rows.length) || trend.data.some(item => item.points.length);
  return { status: hasResults ? 'results' as const : 'empty' as const,
    ...query.output, dimension_index, attribute_level, attribute_code, compare_last_year,
    proportions: { title: distribution.title, groups: distribution.data.map(({ label, rows }) => ({ label,
      rows: rows.map(({ wire: _wire, ...row }) => row) })) },
    trends: { title: trend.title, series: trend.data } };
}

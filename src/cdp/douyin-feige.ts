import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import { confirmIdentity, MAX_BOUNDED_RESULT_CHARS, type PageDefinition, type PageIdentity, type PageProbe } from './page-session.js';

export const feigeOrigin = 'https://im.jinritemai.com';
const apiOrigin = 'https://pigeon.jinritemai.com';
const shopIdFields = ['shop_id', 'ShopId', 'shopId'] as const;
const shopPeriodFields = [...shopIdFields, 'startDay', 'endDay', 'is_offline'];
const staffViewFields = ['startTime', 'endTime', 'queryType', 'page', 'size', 'staffStatus', 'isAlert', 'sortType', 'sortKeyName'] as const;
const staffQueryFields = [...staffViewFields, 'groupId', 'queryStaff'];
const shopDataPath = '/pc_seller_v2/main/data/shopData/index';
const staffDataPath = '/pc_seller_v2/main/data/customerService/index';
const shopPaths = [shopDataPath, `${shopDataPath}/`];
const staffPaths = [staffDataPath, `${staffDataPath}/`];
const reportPaths = [...shopPaths, ...staffPaths];
export const feigeApiEntryUrls = [shopDataPath, staffDataPath].map(path => feigeOrigin + path);
const routes = {
  account: '/backstage/currentuser',
  menu: '/backstage/menu/permission_list',
  flags: '/backstage/shop/gray',
  overview: '/backstage/data/shop_core_data',
  indicators: '/backstage/data/indicator_meta_info',
  details: '/backstage/data/shop_data_list_v2',
  staffAccess: '/backstage/getCustomerServiceAllPermission',
  staffFlags: '/backstage/shop/gray',
  staffGroups: '/backstage/data/groupQuery',
  staffPerformance: '/backstage/queryStaffData',
} as const;
export const feigeMerchantCookieUrls = [...new Set(Object.values(routes))].map(route => apiOrigin + route);
export const feigeMerchantIdentityCookieUrls = [apiOrigin + routes.account];
export const isFeigeShopDataPage = (url: URL) => url.origin === feigeOrigin && shopPaths.includes(url.pathname);
export const isFeigeStaffDataPage = (url: URL) => url.origin === feigeOrigin && staffPaths.includes(url.pathname);
export const feigeIdentifier = /^[1-9]\d{0,31}$/;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function identifier(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && feigeIdentifier.test(value) ? value : undefined;
}

function number(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && Math.abs(parsed) <= Number.MAX_SAFE_INTEGER ? parsed : null;
}

type WirePeriod = { is_offline: boolean; startDay: number; endDay: number };
type DetailPeriod = WirePeriod & { listType: 0 | 1 };
type FeigeQuery = Record<string, string | number | boolean>;
type RequestOptions = { body?: WirePeriod | DetailPeriod; query?: FeigeQuery; resultLimit?: number };

async function request(page: PageProbe, route: keyof typeof routes, { body, query = {}, resultLimit = 1_500_000 }: RequestOptions = {}) {
  const url = new URL(routes[route], apiOrigin);
  const staffRoute = route.startsWith('staff');
  const method = route === 'account' || route === 'menu' || route === 'flags' || staffRoute ? 'GET' : 'POST';
  const allowedPaths = staffRoute ? staffPaths : route === 'account' || route === 'indicators' ? reportPaths : shopPaths;
  url.searchParams.set('_pms', '1');
  if (method === 'GET' && route !== 'staffPerformance') {
    url.searchParams.set('biz_type', '4');
    if (!staffRoute) url.searchParams.set('device_platform', 'web');
    url.searchParams.set('PIGEON_BIZ_TYPE', '2');
    url.searchParams.set('FUSION', 'true');
  }
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  const result = object(await page.evaluate(`(async () => {
    if (location.origin !== ${JSON.stringify(feigeOrigin)} || !${JSON.stringify(allowedPaths)}.includes(location.pathname)) {
      return { outsidePage: true };
    }
    const method = ${JSON.stringify(method)};
    const body = ${JSON.stringify(body ?? null)};
    const verification = () => ${browserHasVerificationNotice};
    if (verification()) return { verification: true };
    const response = await fetch(${JSON.stringify(url.href)}, {
      method, credentials: 'include', redirect: 'manual', cache: 'no-store',
      ...(body === null ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (verification()) return { verification: true };
    if (response.type === 'opaqueredirect') return { opaqueRedirect: true };
    const json = await response.text();
    if (verification()) return { verification: true };
    const oversized = json.length > ${resultLimit};
    const hasVerificationPayload = ${browserHasVerificationPayload};
    function revive(key, value, context) {
      if (['id', 'ShopId', 'shop_id', 'shopId', 'staffId', 'groupId', 'staffGroupId'].includes(key) && typeof value === 'number') {
        const raw = context?.source;
        if (key === 'groupId' && raw === '-1') return raw;
        return typeof raw === 'string' && /^[1-9]\\d{0,31}$/.test(raw) ? raw : 'invalid-id';
      }
      return value;
    }
    let payload;
    try { payload = JSON.parse(json, oversized ? undefined : revive); } catch { /* A malformed body has no usable report. */ }
    if (verification() || hasVerificationPayload(payload) || String(payload?.code) === '10026') return { verification: true };
    if (!response.ok) return { httpStatus: response.status };
    if (oversized) return { tooLarge: true };
    if (${JSON.stringify(route)} === 'account') return { code: payload?.code, data: {
      ShopId: payload?.data?.ShopId, id: payload?.data?.CustomerServiceInfo?.id, screen_name: payload?.data?.CustomerServiceInfo?.screen_name,
    } };
    const fields = ${JSON.stringify([...shopPeriodFields, 'listType', ...staffQueryFields])};
    return { code: payload?.code, data: payload?.data, ...Object.fromEntries(fields.map(field => [field, payload?.[field]])) };
  })()`, 'isolated', route === 'account' ? undefined : resultLimit, isBrowserVerificationResult, isBrowserOpaqueRedirect));
  if (result?.outsidePage) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (result?.tooLarge) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const code = number(result?.code);
  if (result?.httpStatus === 401 || code === 10005 || code === 0x244cebe5 || code === 0x244cf801) {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  if (result?.httpStatus === 403 || code === 0x244cf802 || code === 0x244cf803 ||
      code === 10011 || code === 10012 || code === 10020 || code === 10040) throw new CdpPageError('PERMISSION_DENIED');
  if (code !== 0 || !result) throw new CdpPageError(route === 'account' ? 'AUTH_UNVERIFIED' : 'PAGE_READ_FAILED');
  return result;
}

export function feigePageDefinition(definition: PageDefinition): PageDefinition {
  return {
    ...definition,
    classify(url) {
      const state = definition.classify(url);
      if (url.origin !== feigeOrigin || state !== 'supported') return state;
      return isFeigeShopDataPage(url) || isFeigeStaffDataPage(url) ? 'supported' : undefined;
    },
    async identify(page) {
      if (await page.evaluate('location.origin') !== feigeOrigin) throw new CdpPageError('PAGE_UNSUPPORTED');
      return readFeigeIdentity(page);
    },
  };
}

async function readFeigeIdentity(page: PageProbe): Promise<PageIdentity> {
  const current = object((await request(page, 'account')).data);
  const accountId = identifier(current?.id);
  const storeId = identifier(current?.ShopId);
  if (!accountId || !storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { accountId, storeId };
}

/** Report access is independent from authentication and must remain valid through the read. */
export async function withFeigeReportAccess<T>(page: PageProbe, identity: PageIdentity, staff: boolean,
  read: (authorized: PageIdentity) => Promise<T>): Promise<T> {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const permission = () => staff ? readStaffAccess(page, identity.storeId!) : requireShopDataPermission(page, identity.storeId!);
  const before = await permission();
  const result = await read({ ...identity, ...(before && { authorizationScope: before }) });
  confirmIdentity(await readFeigeIdentity(page), identity);
  if (await permission() !== before) throw new CdpPageError('PERMISSION_DENIED');
  return result;
}

export const feigeReportPeriods = ['today', 'yesterday', 'last_7_days', 'last_30_days'] as const;
const presetDays = { today: 0, yesterday: 1, last_7_days: 7, last_30_days: 30 } as const;
export type FeigePeriodArgs = { period?: typeof feigeReportPeriods[number]; start_date?: string; end_date?: string };
const dayMs = 86_400_000;
const beijingOffset = 8 * 3_600_000;
const isoDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);
const dayNumber = (date: string) => Number(date.replaceAll('-', ''));

function periodFor(args: FeigePeriodArgs, defaultPeriod: typeof feigeReportPeriods[number] = 'last_7_days') {
  const now = Date.now() + beijingOffset;
  const iso = (offset: number) => isoDay(now - offset * dayMs);
  const today = iso(0);
  const period = args.period ?? defaultPeriod;
  const days = presetDays[period];
  const start_date = args.start_date ?? iso(days);
  const end_date = args.end_date ?? iso(days === 0 ? 0 : 1);
  const dateSpan = (Date.parse(end_date) - Date.parse(start_date)) / dayMs + 1;
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (start_date < iso(364) || start_date < '2025-01-01' || dateSpan < 1 || dateSpan > 30 ||
      (end_date === today && start_date !== today)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const is_offline = end_date !== today;
  return { wire: { is_offline, startDay: dayNumber(start_date), endDay: dayNumber(end_date) }, now,
    dates: { start_date, end_date, mode: is_offline ? 'historical' as const : 'today' as const, timezone: 'Asia/Shanghai' as const } };
}

function reportDate(value: unknown): string | null {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof raw !== 'string') return null;
  const iso = /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : raw.replaceAll('/', '-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === iso ? iso : null;
}

function verifyScope(scope: Record<string, unknown>, shopId: string, period?: WirePeriod | DetailPeriod) {
  for (const field of shopIdFields) {
    if (scope[field] !== undefined && identifier(scope[field]) !== shopId) throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (!period) return;
  for (const field of ['startDay', 'endDay'] as const) {
    if (scope[field] !== undefined && number(scope[field]) !== period[field]) throw new CdpPageError('PAGE_CHANGED');
  }
  if (scope.is_offline !== undefined && scope.is_offline !== period.is_offline && number(scope.is_offline) !== Number(period.is_offline)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  if ('listType' in period && scope.listType !== undefined && number(scope.listType) !== period.listType) {
    throw new CdpPageError('PAGE_CHANGED');
  }
}

function reportPayload(envelope: Record<string, unknown>, shopId: string, period?: WirePeriod | DetailPeriod) {
  verifyScope(envelope, shopId, period);
  if (envelope.data === null) return null;
  const data = object(envelope.data);
  if (!data) throw new CdpPageError('PAGE_READ_FAILED');
  verifyScope(data, shopId, period);
  return data;
}

async function readStaffAccess(page: PageProbe, shopId: string) {
  const permission = reportPayload(await request(page, 'staffAccess', { query: { _ts: Date.now() } }), shopId)?.customerService;
  if (permission === true || permission === 1) return 'shop' as const;
  if (permission === false || permission === 0) return 'self' as const;
  throw new CdpPageError('PERMISSION_DENIED');
}

async function requireShopDataPermission(page: PageProbe, shopId: string) {
  const menu = reportPayload(await request(page, 'menu'), shopId)?.menu_permission_list;
  if (!Array.isArray(menu)) throw new CdpPageError('PERMISSION_DENIED');
  const matching: Record<string, unknown>[] = [];
  for (const item of menu) {
    const section = object(item);
    if (section?.name !== 'data' || !Array.isArray(section.sub_permission_list)) continue;
    for (const child of section.sub_permission_list) {
      const entry = object(child);
      if (entry?.desc === '店铺数据') matching.push(entry);
    }
  }
  if (matching.length !== 1 || matching[0].status !== 1) throw new CdpPageError('PERMISSION_DENIED');
}

type Clean = (text: string) => string;
const metricKey = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const units = { count: 'count', percent: 'ratio', currency: 'currency_yuan', date: 'seconds' } as const;
export const feigeMetricUnits = ['count', 'ratio', 'currency_yuan', 'seconds'] as const;
export const feigeOverviewGroups = ['consult_serve', 'serve_response', 'sale_convert'] as const;

function text(value: unknown, clean: Clean) {
  return typeof value === 'string' && value.length <= 120 && clean(value) === value && value.trim() && value !== '-'
    ? value : null;
}

function metricNumber(value: unknown, clean: Clean) {
  const parsed = number(value);
  return parsed !== null && clean(String(value)) === String(value) && clean(String(parsed)) === String(parsed) ? parsed : null;
}

function readTableMetrics(row: Record<string, unknown>, meta: Record<string, unknown>, clean: Clean, normalizePlaceholder = false) {
  return Object.entries(row).flatMap(([key, rawValue]) => {
    const code = text(key, clean);
    const label = text(Object.hasOwn(meta, key) ? object(meta[key])?.index_display : undefined, clean);
    const cell = object(rawValue);
    if (!code || !label || !metricKey.test(code) || (!cell && !(normalizePlaceholder && rawValue === null))) return [];
    const display = text(cell?.value_display, clean);
    const value_text = normalizePlaceholder && display && ['-', '--'].includes(display.trim()) ? null : display;
    return [{ code, label, value: metricNumber(cell?.value, clean), value_text }];
  });
}

async function readIndicatorMeta(page: PageProbe, shopId: string, field: 'data' | 'staffData' = 'data') {
  const meta = object(reportPayload(await request(page, 'indicators'), shopId)?.[field]);
  if (!meta) throw new CdpPageError('PAGE_READ_FAILED');
  return meta;
}

function detailRows(data: Record<string, unknown> | null): unknown[] {
  if (!data) return [];
  const { list, fix_list } = data;
  if (list == null) {
    const fields = ['list', 'fix_list', ...shopPeriodFields, 'listType'];
    if ((fix_list != null && !Array.isArray(fix_list)) || Object.keys(data).some(key => !fields.includes(key))) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    return [];
  }
  if (!Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
  return list;
}

export async function readFeigeShopOverview(page: PageProbe, shopId: string, clean: Clean, args: FeigePeriodArgs) {
  const { wire, dates } = periodFor(args);
  const data = reportPayload(await request(page, 'overview', { body: wire }), shopId, wire);
  const groups = feigeOverviewGroups.flatMap(group => {
    const cards = data?.[group];
    if (cards == null) return [];
    if (!Array.isArray(cards)) throw new CdpPageError('PAGE_READ_FAILED');
    const indicators = cards.flatMap(raw => {
      const card = object(raw);
      const code = text(card?.index_name, clean);
      const label = text(card?.index_display, clean);
      if (!code || !label || !metricKey.test(code)) return [];
      const kind = card?.index_display_type;
      const unit = typeof kind === 'string' && Object.hasOwn(units, kind) ? units[kind as keyof typeof units] : null;
      const value = metricNumber(card?.index_value, clean);
      return [{ code, label, unit, value, value_text: value === null ? text(card?.index_value, clean) : null }];
    });
    return [{ group, indicators }];
  });
  if (data && !groups.length && Object.keys(data).some(key => !shopPeriodFields.includes(key))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const status = groups.some(({ indicators }) => indicators.some(metric => metric.value !== null || metric.value_text !== null))
    ? 'results' as const : 'empty' as const;
  return { ...dates, status, groups };
}

export async function readFeigeShopDaily(page: PageProbe, shopId: string, clean: Clean, args: FeigePeriodArgs) {
  const { wire, dates } = periodFor(args);
  const period = { ...wire, listType: 0 } as const;
  const data = reportPayload(await request(page, 'details', { body: period }), shopId, period);
  const list = detailRows(data);
  if (list.length > 30) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  if (!list.length) return { ...dates, status: 'empty' as const, rows: [] };
  const meta = await readIndicatorMeta(page, shopId);
  const seen = new Set<string>();
  const rows = list.map(raw => {
    const row = object(raw);
    const date = reportDate(row?.date);
    if (!date || !row || seen.has(date)) throw new CdpPageError('PAGE_READ_FAILED');
    if (date < dates.start_date || date > dates.end_date) throw new CdpPageError('PAGE_CHANGED');
    verifyScope(row, shopId);
    seen.add(date);
    return { date, metrics: readTableMetrics(row, meta, clean) };
  });
  const status = rows.some(row => row.metrics.some(metric => metric.value !== null || metric.value_text !== null))
    ? 'results' as const : 'empty' as const;
  return { ...dates, status, rows };
}

function normalizeFeigeHour(value: string, start_date: string, end_date: string) {
  const compact = /^(\d{8})(\d{2})(?:00(?:00)?)?$/.exec(value.trim());
  const candidate = compact && reportDate(compact[1]) ? `${compact[1]} ${compact[2]}:00` : value.trim();
  const match = /^(?:(\d{4}[-/]\d{2}[-/]\d{2}|\d{8}|\d{2}[-/]\d{2})[ T]+)?(\d{1,2})(?::00(?::00)?)?(?:\s*[时点])?(?:\s*[~～—–至-]\s*(\d{1,2})(?::([0-5]\d)(?::([0-5]\d))?)?(?:\s*[时点])?)?$/.exec(candidate);
  if (!match) return null;
  const [, dateText, startHour, endHour, endMinute, endSecond] = match;
  const hour = Number(startHour);
  if (hour > 23) return null;
  if (endHour) {
    const end = Number(endHour);
    const nextHour = end === hour + 1 || (hour === 23 && end === 0);
    const adjacent = nextHour && Number(endMinute ?? 0) === 0 && Number(endSecond ?? 0) === 0;
    const inclusive = end === hour && endMinute === '59' && (endSecond === undefined || endSecond === '59');
    if (!adjacent && !inclusive) return null;
  }
  let date = dateText ? reportDate(dateText) : start_date === end_date ? start_date : null;
  if (dateText && /^\d{2}[-/]\d{2}$/.test(dateText)) {
    const matches = [...new Set([start_date.slice(0, 4), end_date.slice(0, 4)])]
      .map(year => reportDate(`${year}-${dateText.replace('/', '-')}`))
      .filter(candidate => candidate && candidate >= start_date && candidate <= end_date);
    date = matches.length === 1 ? matches[0] : null;
  }
  return date ? `${date} ${startHour.padStart(2, '0')}:00` : null;
}

export async function readFeigeShopHourly(page: PageProbe, shopId: string, clean: Clean, args: FeigePeriodArgs) {
  const { wire, dates, now } = periodFor(args);
  if (!wire.is_offline) {
    const flags = reportPayload(await request(page, 'flags'), shopId);
    if (flags?.shop_data_update !== 1) throw new CdpPageError('PERMISSION_DENIED');
  }
  const currentHour = new Date(now).toISOString().slice(0, 13).replace('T', ' ') + ':00';
  type Hour = { time: string; time_text: string; row: Record<string, unknown> };
  async function readInterval(start: string, end: string, resultLimit?: number): Promise<Hour[]> {
    const period = { is_offline: wire.is_offline, startDay: dayNumber(start), endDay: dayNumber(end), listType: 1 } as const;
    let data: ReturnType<typeof reportPayload>;
    try {
      data = reportPayload(await request(page, 'details', { body: period, resultLimit }), shopId, period);
    } catch (error) {
      if (!(error instanceof CdpPageError) || error.code !== 'PAGE_RESULT_TOO_LARGE' || resultLimit) throw error;
      if (start === end) return readInterval(start, end, MAX_BOUNDED_RESULT_CHARS);
      // The hourly rows are independent of the summary cards, so keep their original values when reading smaller date ranges.
      const middle = Date.parse(start) + Math.floor((Date.parse(end) - Date.parse(start)) / (2 * dayMs)) * dayMs;
      const first = await readInterval(start, isoDay(middle));
      const second = await readInterval(isoDay(middle + dayMs), end);
      return [...first, ...second];
    }
    const list = detailRows(data);
    if (list.length > 24 * ((Date.parse(end) - Date.parse(start)) / dayMs + 1)) throw new CdpPageError('PAGE_CHANGED');
    return list.map(entry => {
      const row = object(entry);
      if (!row) throw new CdpPageError('PAGE_READ_FAILED');
      verifyScope(row, shopId, period);
      const wireTime = typeof row.date === 'number' && Number.isSafeInteger(row.date) ? String(row.date) : row.date;
      const time_text = text(wireTime, clean);
      const time = time_text && normalizeFeigeHour(time_text, start, end);
      if (!time || !time_text) throw new CdpPageError('PAGE_READ_FAILED');
      if (time.slice(0, 10) < start || time.slice(0, 10) > end || time > currentHour) throw new CdpPageError('PAGE_CHANGED');
      return { time, time_text, row };
    });
  }

  const hours = await readInterval(dates.start_date, dates.end_date);
  if (!hours.length) return { ...dates, status: 'empty' as const, rows: [] };
  if (new Set(hours.map(({ time }) => time)).size !== hours.length) throw new CdpPageError('PAGE_CHANGED');
  const meta = await readIndicatorMeta(page, shopId);
  const rows = hours.sort((left, right) => left.time.localeCompare(right.time))
    .map(({ time, time_text, row }) => ({ time, time_text, metrics: readTableMetrics(row, meta, clean, true) }));
  const status = rows.some(row => row.metrics.some(metric => metric.value !== null || metric.value_text !== null))
    ? 'results' as const : 'empty' as const;
  return { ...dates, status, rows };
}

export const feigeStaffStatuses = ['break', 'online', 'offline'] as const;
const staffStatusValues = { break: 0, online: 1, offline: 2 } as const;
const staffAlertValues = { below_target: 1, meets_target: 2, not_served: 3 } as const;
export const feigeStaffMetricKey = metricKey;
export type FeigeStaffPerformanceArgs = FeigePeriodArgs & {
  page?: number;
  page_size?: number;
  group_id?: string;
  nickname?: string;
  staff_status?: typeof feigeStaffStatuses[number];
  alert?: keyof typeof staffAlertValues;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
};

function readStaffIdentity(row: Record<string, unknown>, clean: Clean, requiredId?: string) {
  const user = object(row.staffUserInfo);
  const ids = [row.staffId, user?.staffId].filter(id => id != null);
  const staff_id = identifier(ids[0]);
  if (requiredId && (!staff_id || ids.some(id => identifier(id) !== requiredId))) throw new CdpPageError('IDENTITY_MISMATCH');
  if (ids.length && (!staff_id || ids.some(id => identifier(id) !== staff_id))) throw new CdpPageError('PAGE_READ_FAILED');
  return { staff_id: text(staff_id, clean), nickname: text(user?.staffNickName ?? row.staffNickName, clean) };
}

function verifyStaffQuery(scope: Record<string, unknown>, shopId: string, query: FeigeQuery) {
  verifyScope(scope, shopId);
  if (scope.groupId !== undefined) {
    const matches = query.groupId === undefined ? number(scope.groupId) === -1 : identifier(scope.groupId) === query.groupId;
    if (!matches) throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (scope.queryStaff !== undefined && scope.queryStaff !== (query.queryStaff ?? '')) throw new CdpPageError('IDENTITY_MISMATCH');
  for (const field of staffViewFields) {
    const actual = scope[field];
    const expected = query[field];
    if (actual === undefined) continue;
    if (expected === undefined && ((['staffStatus', 'isAlert'].includes(field) && number(actual) === -1) ||
        (field === 'sortType' && number(actual) === 0) || (field === 'sortKeyName' && actual === ''))) continue;
    if (typeof expected === 'number' ? number(actual) !== expected : actual !== expected) throw new CdpPageError('PAGE_CHANGED');
  }
}

const staffPayloadFields = ['total', 'staffDataModel', 'shopSumDetailModel', 'shopAvgDetailModel', 'staffCoreDataModel', ...shopIdFields, ...staffQueryFields];

async function readStaffReportPayload(page: PageProbe, shopId: string, query: FeigeQuery) {
  const response = await request(page, 'staffPerformance', { query });
  verifyStaffQuery(response, shopId, query);
  const data = reportPayload(response, shopId);
  if (data) {
    verifyStaffQuery(data, shopId, query);
    if (data.staffDataModel == null && Object.keys(data).some(key => !staffPayloadFields.includes(key))) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
  }
  return data;
}

function staffMetricLabel(meta: Record<string, unknown>, key: string, clean: Clean) {
  if (!Object.hasOwn(meta, key)) return null;
  const metric = object(meta[key]);
  const realtime = object(object(metric?.hover_tip_rt)?.formula);
  return text(metric?.index_display, clean) ?? text(realtime?.index_display, clean);
}

function readStaffMetrics(row: Record<string, unknown>, meta: Record<string, unknown>, clean: Clean) {
  return Object.entries(row).flatMap(([key, raw]) => {
    const code = text(key, clean);
    const label = staffMetricLabel(meta, key, clean);
    const cell = object(raw);
    if (!code || !label || !metricKey.test(code) || (!cell && raw !== null && typeof raw !== 'number' && typeof raw !== 'string')) return [];
    const field = cell ? cell.fieldValue : raw;
    const display = text(typeof field === 'number' ? String(field) : field, clean);
    const alert = cell?.isAlert;
    const below_target = alert === true || alert === 1 ? true : alert === false || alert === 0 ? false : null;
    const value_text = display && ['-', '--'].includes(display.trim()) ? null : display;
    return [{ code, label, value: metricNumber(field, clean), value_text, below_target }];
  });
}

function staffAccessFor({ authorizationScope }: PageIdentity) {
  if (authorizationScope === 'shop' || authorizationScope === 'self') return authorizationScope;
  throw new CdpPageError('PERMISSION_DENIED');
}

export const feigeStaffPerformanceViews = ['staff', 'group'] as const;
type StaffPerformanceView = typeof feigeStaffPerformanceViews[number];
export type FeigeStaffCoreArgs = FeigePeriodArgs & { view?: StaffPerformanceView; group_id?: string };

function chartDate(value: unknown, start: string, end: string) {
  const fullDate = reportDate(value);
  if (fullDate || typeof value !== 'string' || !/^\d{2}[-/]\d{2}$/.test(value)) return fullDate;
  const candidates = [...new Set([start.slice(0, 4), end.slice(0, 4)])]
    .map(year => reportDate(`${year}-${value}`)).filter(date => date && date >= start && date <= end);
  return candidates.length === 1 ? candidates[0] : null;
}

export async function readFeigeStaffCore(page: PageProbe, shopId: string, clean: Clean, args: FeigeStaffCoreArgs, identity: PageIdentity) {
  const access_scope = staffAccessFor(identity);
  if (access_scope !== 'shop') throw new CdpPageError('PERMISSION_DENIED');
  const { wire, dates } = periodFor(args, 'today');
  if (args.group_id && !text(args.group_id, clean)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const view = args.view ?? 'staff';
  const group_id = args.group_id ?? null;
  const query: FeigeQuery = { shopId, queryType: view === 'staff' ? 1 : 2, startTime: wire.startDay, endTime: wire.endDay, page: 1, size: 20 };
  if (group_id) query.groupId = group_id;
  const data = await readStaffReportPayload(page, shopId, query);

  function scopedObject(raw: unknown) {
    if (raw == null) return null;
    const entry = object(raw);
    if (!entry) throw new CdpPageError('PAGE_READ_FAILED');
    verifyStaffQuery(entry, shopId, query);
    return entry;
  }
  function chartPoints(raw: unknown) {
    const chart = scopedObject(raw);
    const points = chart?.data;
    if (points == null) return [];
    if (!Array.isArray(points)) throw new CdpPageError('PAGE_READ_FAILED');
    return points.map(point => {
      const entry = scopedObject(point);
      if (!entry) throw new CdpPageError('PAGE_READ_FAILED');
      return entry;
    });
  }
  function metricValue(raw: unknown, unit?: typeof feigeMetricUnits[number] | null) {
    const value = metricNumber(raw, clean);
    if (unit === 'seconds' && value !== null && value < 0) return { value: null, value_text: null };
    const display = value === null ? text(raw, clean) : null;
    const value_text = display && ['-', '--'].includes(display.trim()) ? null : display;
    return { value, value_text };
  }
  function metricCode(raw: unknown) {
    return typeof raw === 'string' && metricKey.test(raw) ? text(raw, clean) : null;
  }

  const core = scopedObject(data?.staffCoreDataModel);
  const stagePoints = chartPoints(scopedObject(core?.coreChartInfo)?.chart_info);
  const meta = stagePoints.length ? await readIndicatorMeta(page, shopId, 'staffData') : {};
  const stages = new Set<string>();
  const funnel = stagePoints.flatMap(point => {
    const code = metricCode(point.index_name);
    if (!code) return [];
    if (stages.has(code)) throw new CdpPageError('PAGE_READ_FAILED');
    stages.add(code);
    return [{ code, label: staffMetricLabel(meta, code, clean), ...metricValue(point.y) }];
  });

  function readDuration(raw: unknown) {
    const card = scopedObject(raw);
    if (!card) return null;
    const code = metricCode(card.index_name);
    const label = text(card.index_display, clean);
    const type = card.index_display_type;
    const unit = typeof type === 'string' && Object.hasOwn(units, type) ? units[type as keyof typeof units] : null;
    const trend: { date: string; value: number | null; value_text: string | null }[] = [];
    if (dates.start_date !== dates.end_date && card.chart_info != null) {
      if (!Array.isArray(card.chart_info)) throw new CdpPageError('PAGE_READ_FAILED');
      const line = card.chart_info.map(scopedObject).find(chart => chart?.type === 'line');
      const seen = new Set<string>();
      for (const point of chartPoints(line?.chart_info)) {
        const date = chartDate(point.x, dates.start_date, dates.end_date);
        if (!date || seen.has(date) || (code && point.index_name !== undefined && point.index_name !== code)) {
          throw new CdpPageError('PAGE_READ_FAILED');
        }
        if (date < dates.start_date || date > dates.end_date) throw new CdpPageError('PAGE_CHANGED');
        seen.add(date);
        trend.push({ date, ...metricValue(point.y, unit) });
      }
    }
    return { code, label, unit, ...metricValue(card.index_value, unit), trend };
  }
  const average_online = readDuration(core?.avgOnlineInfo);
  const average_break = readDuration(core?.avgNapInfo);
  const populated = [...funnel, average_online, average_break, ...(average_online?.trend ?? []), ...(average_break?.trend ?? [])]
    .some(metric => metric && (metric.value !== null || metric.value_text !== null));
  return { ...dates, access_scope, view, group_id, status: populated ? 'results' as const : 'empty' as const,
    funnel, average_online, average_break };
}

export async function readFeigeStaffGroups(page: PageProbe, shopId: string, clean: Clean, identity: PageIdentity) {
  const access_scope = staffAccessFor(identity);
  const queryType = access_scope === 'shop' ? 1 : 0;
  const response = await request(page, 'staffGroups', { query: { queryType, _ts: Date.now() } });
  verifyStaffQuery(response, shopId, { queryType });
  if (response.data !== null && !Array.isArray(response.data)) throw new CdpPageError('PAGE_READ_FAILED');
  const seen = new Set<string>();
  const rows = (response.data ?? []).map(raw => {
    const row = object(raw);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyScope(row, shopId);
    const group_id = text(identifier(row.groupId), clean);
    if (!group_id || seen.has(group_id)) throw new CdpPageError('PAGE_READ_FAILED');
    seen.add(group_id);
    return { group_id, name: text(row.groupName, clean) };
  });
  return { access_scope, status: rows.length ? 'results' as const : 'empty' as const, rows };
}

export async function readFeigeStaffPerformance(page: PageProbe, shopId: string, clean: Clean, args: FeigeStaffPerformanceArgs,
  identity: PageIdentity, kind: StaffPerformanceView) {
  const { wire, dates } = periodFor(args, 'today');
  if (args.staff_status && wire.is_offline) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { accountId } = identity;
  const access_scope = staffAccessFor(identity);
  const self = access_scope === 'self';
  if (self && kind === 'group') throw new CdpPageError('PERMISSION_DENIED');
  let nickname = args.nickname ?? null;
  if (self) {
    const own = reportPayload(await request(page, 'account'), shopId);
    if (identifier(own?.id) !== accountId) throw new CdpPageError('IDENTITY_MISMATCH');
    const currentNickname = text(own?.screen_name, clean);
    if (!currentNickname) throw new CdpPageError('AUTH_UNVERIFIED');
    if (nickname !== null && nickname !== currentNickname) throw new CdpPageError('PERMISSION_DENIED');
    nickname = currentNickname;
  }
  if ((nickname && !text(nickname, clean)) || (args.sort_by && !text(args.sort_by, clean)) ||
      (args.group_id && !text(args.group_id, clean))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }

  const currentPage = args.page ?? 1;
  const page_size = args.page_size ?? 20;
  const sort_order = args.sort_by ? args.sort_order ?? 'desc' : null;
  const query: FeigeQuery = { shopId, queryType: kind === 'staff' ? 1 : 2,
    startTime: wire.startDay, endTime: wire.endDay, page: currentPage, size: page_size };
  if (nickname) query.queryStaff = nickname;
  if (args.group_id) query.groupId = args.group_id;
  if (args.staff_status) query.staffStatus = staffStatusValues[args.staff_status];
  if (args.alert) query.isAlert = staffAlertValues[args.alert];

  let meta = args.sort_by ? await readIndicatorMeta(page, shopId, 'staffData') : undefined;
  if (args.sort_by) {
    if (!meta || !staffMetricLabel(meta, args.sort_by, clean)) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
    query.sortType = sort_order === 'asc' ? 2 : 1;
    query.sortKeyName = args.sort_by;
  }
  const data = await readStaffReportPayload(page, shopId, query);
  const list = data?.staffDataModel ?? [];
  if (!Array.isArray(list)) throw new CdpPageError('PAGE_READ_FAILED');
  const total_count = data?.total == null && list.length === 0 ? 0 : metricNumber(data?.total, clean);
  const offset = (currentPage - 1) * page_size;
  if (total_count === null || !Number.isSafeInteger(total_count) || total_count < 0 ||
      list.length !== Math.min(page_size, Math.max(0, total_count - offset))) throw new CdpPageError('PAGE_READ_FAILED');
  if (self && total_count > 1) throw new CdpPageError('IDENTITY_MISMATCH');
  const showSummary = total_count > 0 && kind === 'staff' && !self && !nickname;
  let totalModel: unknown;
  if (showSummary && data?.shopSumDetailModel != null) {
    const flags = reportPayload(await request(page, 'staffFlags', { query: { _ts: Math.floor(Date.now() / 1000) } }), shopId);
    if (number(flags?.common_gray_staff_data_v2) === 1) totalModel = data.shopSumDetailModel;
  }
  const averageModel = showSummary ? data?.shopAvgDetailModel : null;
  if (list.length || totalModel != null || averageModel != null) meta ??= await readIndicatorMeta(page, shopId, 'staffData');
  const withMetrics = (row: Record<string, unknown>) => readStaffMetrics(row, meta ?? {}, clean);
  const seenStaffIds = new Set<string>();
  const rows = list.map(raw => {
    const row = object(raw);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyScope(row, shopId);
    for (const field of ['startTime', 'endTime', 'queryType']) {
      if (row[field] !== undefined && number(row[field]) !== query[field]) throw new CdpPageError('PAGE_CHANGED');
    }
    const metrics = withMetrics(row);
    const rankValue = metricNumber(row.rank, clean);
    const rank = rankValue !== null && Number.isSafeInteger(rankValue) && rankValue > 0 ? rankValue : null;
    if (kind === 'staff') {
      if (args.group_id && row.groupId !== undefined && identifier(row.groupId) !== args.group_id) throw new CdpPageError('IDENTITY_MISMATCH');
      const user = object(row.staffUserInfo);
      if (user) verifyScope(user, shopId);
      const identity = readStaffIdentity(row, clean, self ? accountId : undefined);
      const { staff_id } = identity;
      if (!staff_id || seenStaffIds.has(staff_id)) throw new CdpPageError('PAGE_READ_FAILED');
      seenStaffIds.add(staff_id);
      const statusValue = metricNumber(row.staffStatus, clean);
      const status = feigeStaffStatuses.find(key => staffStatusValues[key] === statusValue) ?? null;
      const onlineDays = metricNumber(row.staffOnlineDays, clean);
      const online_days = onlineDays !== null && Number.isSafeInteger(onlineDays) && onlineDays >= 0 ? onlineDays : null;
      const duration = (value: unknown) => text(typeof value === 'number' && Number.isFinite(value) ? String(value) : value, clean);
      return { kind, staff_id, nickname: identity.nickname, rank, staff_status: status, account_status: metricNumber(user?.staffAccountStatus, clean),
        online_days, online_duration_text: duration(row.staffOnlineTotalDuration), break_duration_text: duration(row.staffNapTotalDuration), metrics };
    }
    const group_id = identifier(row.staffGroupId ?? row.groupId) ?? null;
    if (group_id && row.staffGroupId !== undefined && row.groupId !== undefined && identifier(row.groupId) !== group_id) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    if (args.group_id && (row.groupId !== undefined || row.staffGroupId !== undefined) && group_id !== args.group_id) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    const members = row.staffUserInfos ?? [];
    const member_count = metricNumber(row.staffGroupCount, clean);
    if (!Array.isArray(members) || (member_count !== null && (!Number.isSafeInteger(member_count) || member_count < members.length))) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    return { kind, group_id: text(group_id, clean), rank, name: text(row.staffGroupName, clean), member_count, members: members.map(rawMember => {
      const member = object(rawMember);
      if (!member) throw new CdpPageError('PAGE_READ_FAILED');
      verifyScope(member, shopId);
      const identity = readStaffIdentity(member, clean);
      if (!identity.staff_id && !identity.nickname) throw new CdpPageError('PAGE_READ_FAILED');
      return identity;
    }), metrics };
  });
  const summaryMetrics = (raw: unknown) => {
    if (raw == null) return null;
    const row = object(raw);
    if (!row) throw new CdpPageError('PAGE_READ_FAILED');
    verifyScope(row, shopId);
    return withMetrics(row);
  };
  const shop_total = summaryMetrics(totalModel);
  const shop_average = summaryMetrics(averageModel);
  return { ...dates, access_scope, status: rows.length || shop_total?.length || shop_average?.length ? 'results' as const : 'empty' as const,
    page: currentPage, page_size, total_count, has_more: offset + page_size < total_count, nickname, group_id: args.group_id ?? null,
    staff_status: args.staff_status ?? null, alert: args.alert ?? null, sort_by: args.sort_by ?? null, sort_order,
    shop_total, shop_average, rows };
}

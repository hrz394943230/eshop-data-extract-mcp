import { createHash, randomBytes } from 'node:crypto';
import { browserHasVerificationNotice, browserHasVerificationPayload, CdpPageError,
  isBrowserOpaqueRedirect, isBrowserVerificationResult } from './page-errors.js';
import type { PageDefinition, PageProbe } from './page-session.js';
import { isReportCredentialField } from './report-sanitizer.js';

export const qianchuanOrigin = 'https://qianchuan.jinritemai.com';
const materialPaths = ['/dataV2/material-analysis', '/dataV2/material-analysis/', '/data/material-analysis', '/data/material-analysis/'];
const roi2MaterialPaths = ['/dataV3/roi2-material-analysis', '/dataV3/roi2-material-analysis/'];
const roi2LegacyMaterialPaths = ['/dataV2/roi2-material-analysis', '/dataV2/roi2-material-analysis/'];
const promotionPaths = ['/dataV3/overall-promotion', '/dataV3/overall-promotion/', '/dataV2/overall-promotion', '/dataV2/overall-promotion/'];
const productPaths = ['/dataV3/roi2-product-analysis', '/dataV3/roi2-product-analysis/'];
const livePaths = ['/dataV3/roi2-live-analysis', '/dataV3/roi2-live-analysis/'];
export const isQianchuanMaterialPage = (url: URL) => url.origin === qianchuanOrigin && materialPaths.includes(url.pathname);
export const isQianchuanRoi2MaterialPage = (url: URL) => url.origin === qianchuanOrigin && roi2MaterialPaths.includes(url.pathname);
export const isQianchuanRoi2LegacyMaterialPage = (url: URL) => url.origin === qianchuanOrigin && roi2LegacyMaterialPaths.includes(url.pathname);
export const isQianchuanPromotionPage = (url: URL) => url.origin === qianchuanOrigin && promotionPaths.includes(url.pathname);
export const isQianchuanProductPage = (url: URL) => url.origin === qianchuanOrigin && productPaths.includes(url.pathname);
export const isQianchuanLivePage = (url: URL) => url.origin === qianchuanOrigin && livePaths.includes(url.pathname);
const surfacePaths = { material: materialPaths, roi2: roi2MaterialPaths, roi2Legacy: roi2LegacyMaterialPaths,
  promotion: promotionPaths, product: productPaths, live: livePaths };
export const qianchuanMaterialEntryUrl = qianchuanOrigin + materialPaths[0] + '?mar-goal=2';
export const qianchuanApiEntryUrls = Object.entries(surfacePaths).map(([surface, paths]) =>
  surface === 'material' ? qianchuanMaterialEntryUrl : qianchuanOrigin + paths[0] + (surface === 'roi2Legacy' ? '?mar-goal=2' : ''));
type Surface = keyof typeof surfacePaths;
function surfaceForUrl(url: URL) {
  return url.origin === qianchuanOrigin ? (Object.keys(surfacePaths) as Surface[])
    .find(surface => surfacePaths[surface].includes(url.pathname)) : undefined;
}
export const qianchuanId = /^[1-9]\d{0,31}$/;
export const qianchuanMaterialTypes = ['video', 'image', 'title', 'carousel'] as const;
const materialReports = {
  video: { type: '3', dataset: 'material_analyse_live', module: '17000' },
  image: { type: '2', dataset: 'material_analyse_image', module: '17001' },
  title: { type: '1', dataset: 'material_analyse_title', module: '7266044149105688613' },
  carousel: { type: '4', dataset: 'material_analyse_carousel', module: '7276040080857235515' },
} as const;
const relatedPlans = { dataset: 'material_related_ads', module: '17010' } as const;
const routes = {
  account: '/ad/api/v1/account/user/info',
  whitelist: '/ad/api/v1/account/user/get-whitelist',
  latest: '/ad/api/data/agw/getReportRecentDate',
  config: '/ad/api/data/v1/common/getUserConfAndDataSet',
  stat: '/ad/api/data/v1/common/statQuery',
} as const;
export const qianchuanMaterialCookieUrls = Object.values(routes).map(path => qianchuanOrigin + path);
export const qianchuanIdentityCookieUrls = [qianchuanOrigin + routes.account];

/** A home route may omit the advertiser query. Discover only an account already
 * requested by the native client, then independently verify its identity endpoint.
 */
export const qianchuanObservedAdvertiserExpression = `(() => {
  const origin = ${JSON.stringify(qianchuanOrigin)};
  if (location.origin !== origin) return null;
  const entries = performance.getEntriesByType('resource').slice().sort((a, b) => b.startTime - a.startTime);
  for (const entry of entries) {
    try {
      const url = new URL(entry.name);
      if (url.origin !== origin || url.pathname !== ${JSON.stringify(routes.account)}) continue;
      const values = url.searchParams.getAll('aavid');
      if (values.length !== 1 || !/^[1-9]\\d{0,31}$/.test(values[0])) continue;
      return values[0];
    } catch {}
  }
  return null;
})()`;

export type RecordValue = Record<string, unknown>;
export type Clean = (text: string) => string;
export type Scope = { advertiserId: string; shopId: string | null };
const associationFields = ['material_id', 'materialId', 'material_type', 'materialType', 'marketing_goal', 'marketingGoal', 'adlab_mode_fork', 'group_type'];
const promotionFields = ['adlab_scene_fork', 'is_overall_roi', 'qianchuan_product_id', 'anchor_id', 'ecp_app_id', 'ad_id', 'is_product_card_fork', 'is_product_card'];
const productFields = ['product_id', 'anchor_show_id'];
const liveFields = ['room_id', 'room_status'];

function object(value: unknown): RecordValue | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
}

function identifier(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && qianchuanId.test(value) ? value : undefined;
}

function numeric(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : null;
}

function rowCount(value: unknown) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) ? count : null;
}

function text(value: unknown, clean: Clean, limit = 240) {
  return typeof value === 'string' && value.length <= limit && value.trim() && value !== '-' && clean(value) === value ? value : null;
}

async function request(page: PageProbe, route: keyof typeof routes, advertiserId?: string,
  body?: RecordValue, query: Record<string, string> = {}, surface: Surface = 'material', resultLimit = 1_500_000) {
  const url = new URL(routes[route], qianchuanOrigin);
  url.search = new URLSearchParams({ ...query, ...(advertiserId ? { aavid: advertiserId } : {}) }).toString();
  const method = body === undefined ? 'GET' : 'POST';
  const legacyPromotion = surface === 'promotion' && String(await page.evaluate('location.pathname')).startsWith('/dataV2/');
  const payload = body === undefined ? null : JSON.stringify(surface === 'material' || legacyPromotion ? { ...body, aavid: advertiserId } : body);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (payload !== null) {
    const nonce = randomBytes(4).toString('hex');
    const timestamp = String(Date.now());
    // The official Axios client computes the query checksum before appending aavid.
    const checksum = [nonce, [JSON.stringify(body), method, routes[route], timestamp].join('M#N'), nonce].join('X&Y');
    Object.assign(headers, { 'Content-Type': 'application/json', 'qc-date': timestamp, 'qc-key': nonce,
      'qc-auth': createHash('md5').update(checksum.toUpperCase()).digest('hex') });
  }
  const version = await page.evaluate('window.gfdatav1?.ver', 'main');
  url.searchParams.set('gfversion', typeof version === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(version) ? version : 'dev');
  const response = object(await page.evaluate(`(async () => {
    if (location.origin !== ${JSON.stringify(qianchuanOrigin)} || !${JSON.stringify(route === 'account' ? [...surfacePaths[surface], '/uni-prom', '/uni-prom/'] : surfacePaths[surface])}.includes(location.pathname)) {
      return { outsidePage: true };
    }
    const verification = () => ${browserHasVerificationNotice};
    if (verification()) return { verification: true };
    const headers = ${JSON.stringify(headers)};
    const csrf = document.cookie.split('; ').find(pair => pair.startsWith('csrftoken='));
    headers['X-CSRFToken'] = csrf ? decodeURIComponent(csrf.slice('csrftoken='.length)) : '';
    const response = await fetch(${JSON.stringify(url.href)}, {
      method: ${JSON.stringify(method)}, headers, body: ${JSON.stringify(payload)} ?? undefined,
      credentials: 'same-origin', redirect: 'manual', cache: 'no-store',
    });
    if (verification()) return { verification: true };
    if (response.type === 'opaqueredirect') return { opaqueRedirect: true };
    const raw = await response.text();
    if (verification()) return { verification: true };
    const oversized = raw.length > ${resultLimit};
    const scopeKeys = ['aavid', 'advertiser_id', 'advId', 'shopId', 'shop_id'];
    const associationFields = ${JSON.stringify(associationFields)};
    const scopeFields = ${JSON.stringify([...promotionFields, ...liveFields, ...productFields])};
    const identityDimensions = [...scopeKeys, ...associationFields, ...scopeFields, 'group_type', 'room_with_anchor_show_id', 'is_top_aigc_fork',
      'stat_time_day', 'stat_time_hour', 'range_stat_time_hour', 'stat_time_5_minute'];
    const cellTokens = new WeakMap();
    function revive(key, value, context) {
      if (typeof value === 'number') {
        const token = context?.source ?? '';
        if (scopeKeys.includes(key) || associationFields.includes(key) || scopeFields.includes(key) ||
            ['TotalCount', 'ModuleId', 'Offset', 'Limit'].includes(key)) return token;
        if (key === 'Value' || key === 'ValueStr') {
          const tokens = cellTokens.get(this) ?? {};
          tokens[key] = token;
          cellTokens.set(this, tokens);
        }
      }
      if (key === 'Dimensions' && value && typeof value === 'object') {
        for (const name of identityDimensions) {
          const cell = Object.hasOwn(value, name) ? value[name] : undefined;
          const tokens = cell && cellTokens.get(cell);
          if (tokens) Object.assign(cell, tokens);
        }
      }
      return value;
    }
    let data;
    try { data = JSON.parse(raw, oversized ? undefined : revive); } catch { /* A malformed body has no usable report. */ }
    const hasVerificationPayload = ${browserHasVerificationPayload};
    if (verification() || hasVerificationPayload(data)) return { verification: true };
    if (!response.ok) return { httpStatus: response.status };
    if (oversized) return { tooLarge: true };
    const roi2 = ${surface !== 'material'};
    const code = data?.status_code ?? (roi2 ? data?.code ?? data?.message : undefined);
    if (${JSON.stringify(route)} === 'account') return { code, data: {
      advId: data?.data?.accountInfo?.advId, shopId: data?.data?.shopInfo?.shopId,
      parameters: roi2 ? data?.data?.abInfo?.parameters : undefined,
    } };
    return { code, data: data?.data, aavid: data?.aavid, advertiser_id: data?.advertiser_id,
      advId: data?.advId, shopId: data?.shopId, shop_id: data?.shop_id, StartTime: data?.StartTime, EndTime: data?.EndTime,
      Dimensions: ${JSON.stringify(route)} === 'stat' ? data?.Dimensions : undefined,
      ...Object.fromEntries([...associationFields, ...scopeFields, 'DataSetKey', 'PageParams', 'ComparisonParams', 'DrillDimensions', 'Extra'].map(key => [key, data?.[key]])),
    };
  })()`, 'isolated', route === 'account' ? undefined : resultLimit, isBrowserVerificationResult, isBrowserOpaqueRedirect));
  if (response?.outsidePage) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (response?.tooLarge) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  const code = numeric(response?.code);
  if (response?.httpStatus === 401 || code === 401 || code === 997) throw new CdpPageError('AUTH_EXPIRED');
  if (response?.httpStatus === 403 || code === 403 || code === 40002 || code === 998) throw new CdpPageError('PERMISSION_DENIED');
  if (code === 996 || code === 999) throw new CdpPageError('PAGE_CHANGED');
  if (!response || (code !== 0 && (surface === 'material' || (code !== 200 && response.code !== 'success')))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return response;
}

export function qianchuanMaterialPageDefinition(definition: PageDefinition): PageDefinition {
  return {
    ...definition,
    ignoreEmptyFragment: true,
    classify(url) {
      const state = definition.classify(url);
      if (state !== 'supported') return state;
      return surfaceForUrl(url) || (url.origin === qianchuanOrigin && ['/uni-prom', '/uni-prom/'].includes(url.pathname))
        ? 'supported' : undefined;
    },
    acceptsImplicitTab(url) {
      const state = definition.classify(url);
      return !!surfaceForUrl(url) || (url.origin === qianchuanOrigin && ['/uni-prom', '/uni-prom/'].includes(url.pathname)) || state === 'login' || state === 'verification';
    },
    async identify(page) {
      const href = await page.evaluate('location.href');
      if (typeof href !== 'string') throw new CdpPageError('PAGE_UNSUPPORTED');
      const url = new URL(href);
      const surface = surfaceForUrl(url);
      const homepage = url.origin === qianchuanOrigin && ['/uni-prom', '/uni-prom/'].includes(url.pathname);
      if (!surface && !homepage) throw new CdpPageError('PAGE_UNSUPPORTED');
      const requested = url.searchParams.getAll('aavid');
      if (requested.length > 1 || (requested.length === 1 && !identifier(requested[0]))) throw new CdpPageError('AUTH_UNVERIFIED');
      const observed = requested[0] ?? await page.evaluate(qianchuanObservedAdvertiserExpression);
      const selected = identifier(observed);
      if (!selected) throw new CdpPageError('AUTH_UNVERIFIED');
      const account = object((await request(page, 'account', selected, undefined, {}, surface ?? 'material')).data);
      const accountId = identifier(account?.advId);
      const storeId = identifier(account?.shopId);
      if (!accountId || (account?.shopId != null && !storeId)) throw new CdpPageError('AUTH_UNVERIFIED');
      if (selected && selected !== accountId) throw new CdpPageError('IDENTITY_MISMATCH');
      if (homepage) return { accountId, ...(storeId ? { storeId } : {}) };
      if (!surface) throw new CdpPageError('PAGE_UNSUPPORTED');
      return { accountId, ...(storeId ? { storeId } : {}) };
    },
  };
}

function scopeFields(scope: Scope) {
  return [['aavid', scope.advertiserId], ['advertiser_id', scope.advertiserId], ['advId', scope.advertiserId],
    ['shopId', scope.shopId], ['shop_id', scope.shopId]] as const;
}

function verifyScope(value: RecordValue, scope: Scope) {
  for (const [key, expected] of scopeFields(scope)) {
    const actual = value[key];
    if (actual === undefined || (actual === null && expected === null)) continue;
    if (identifier(actual) !== expected) throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

function scopedData(response: RecordValue, scope: Scope) {
  verifyScope(response, scope);
  const data = object(response.data);
  if (!data) throw new CdpPageError('PAGE_READ_FAILED');
  verifyScope(data, scope);
  return data;
}

/** The official router selects the promotion application from this native flag.
 * Absence is false in both official clients; malformed supplied values are not.
 */
export async function qianchuanPromotionEntry(page: PageProbe, scope: Scope): Promise<URL> {
  const data = scopedData(await request(page, 'whitelist', scope.advertiserId), scope);
  if (typeof data.dataReportVisible !== 'boolean') throw new CdpPageError('PAGE_READ_FAILED');
  const flag = data.qc_data_update_v3_overall;
  if (flag !== undefined && typeof flag !== 'boolean') throw new CdpPageError('PAGE_READ_FAILED');
  const entry = new URL(flag === true ? promotionPaths[0] : promotionPaths[2], qianchuanOrigin);
  entry.searchParams.set('mar-goal', '2');
  entry.searchParams.set('aavid', scope.advertiserId);
  return entry;
}

export const qianchuanMaterialPeriods = ['today', 'yesterday', 'last_7_days', 'last_30_days'] as const;
type Period = { period?: typeof qianchuanMaterialPeriods[number]; start_date?: string; end_date?: string };
const dayMs = 86_400_000;
const chinaOffsetMs = 8 * 3600_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
type Window = Awaited<ReturnType<typeof materialWindow>>;

async function materialWindow(page: PageProbe, scope: Scope, args: Period) {
  const now = Date.now() + chinaOffsetMs;
  const today = isoDay(now);
  const data = scopedData(await request(page, 'latest', scope.advertiserId, undefined,
    { business_report_name: 'qianchuan_material_audience_report' }), scope);
  const rawLatest = object(entries(data.results)[0])?.recentTimestamp;
  const latest = rawLatest == null ? 0 : numeric(rawLatest);
  if (latest === null || !Number.isSafeInteger(latest) || latest < 0 || latest * 1000 > now) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const latest_available_date = latest ? isoDay(latest * 1000 + chinaOffsetMs) : null;
  const anchor = latest_available_date ?? today;
  if (anchor > today) throw new CdpPageError('PAGE_READ_FAILED');
  const preset = args.period ?? 'last_7_days';
  const start_date = args.start_date ?? (preset === 'last_7_days' ? isoDay(Date.parse(anchor) - 6 * dayMs) :
    preset === 'last_30_days' ? isoDay(Date.parse(anchor) - 29 * dayMs) : isoDay(now - (preset === 'today' ? 0 : dayMs)));
  const end_date = args.end_date ?? (preset === 'today' || preset === 'yesterday' ? start_date : anchor);
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (start_date > end_date || start_date < isoDay(now - 180 * dayMs)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  return { dates: { start_date, end_date, latest_available_date, timezone: 'Asia/Shanghai' as const },
    wire: { StartTime: `${start_date} 00:00:00`, EndTime: `${end_date} 23:59:59` } };
}

const metricCode = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
export const isQianchuanMetricCode = (code: string) => metricCode.test(code) && !isReportCredentialField(code);
export const qianchuanMetricUnits = ['billing', 'currency_fen', 'currency_yuan', 'percent'] as const;
type Metric = { code: string; label: string; unit: typeof qianchuanMetricUnits[number] | null };
const metricUnits: Readonly<Record<string, NonNullable<Metric['unit']>>> = {
  '1': 'billing', '2': 'currency_fen', '3': 'currency_yuan', '10': 'percent',
};

function entries(raw: unknown): unknown[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new CdpPageError('PAGE_READ_FAILED');
  return raw;
}

function groupedMetricEntries(groups: unknown, requireRecords = false): unknown[] {
  return entries(groups).flatMap(group => {
    const entry = object(group);
    const metrics = entries(entry?.MetricOrDimension);
    if (requireRecords && (!entry || metrics.some(metric => !object(metric)))) throw new CdpPageError('PAGE_READ_FAILED');
    return [...metrics, ...groupedMetricEntries(entry?.Groups, requireRecords)];
  });
}

type MetricConfigurationOptions = { selectedOnly: boolean; useFrozen?: boolean; authoritative?: boolean; selection?: ReadonlySet<string> | 'all' };

function metricConfiguration(data: RecordValue, report: { module: string; dataset?: string }, clean: Clean,
  { selectedOnly, useFrozen = false, authoritative = false, selection }: MetricConfigurationOptions) {
  const info = object(data.ModuleInfo);
  const dataset = object(info?.DataSetInfo);
  if (!info || (info.ModuleId !== undefined && identifier(info.ModuleId) !== report.module) ||
      (report.dataset && dataset?.Identifier !== undefined && dataset.Identifier !== report.dataset)) throw new CdpPageError('PAGE_READ_FAILED');
  const useLegacyCatalog = selection !== 'all' &&
    ((!selectedOnly && !authoritative && info.AllMetricOrDimension != null) || dataset?.DataSetGroupInfos == null);
  const catalog = useLegacyCatalog
    ? entries(info.AllMetricOrDimension) : groupedMetricEntries(dataset?.DataSetGroupInfos, selection === 'all');
  const configured = new Map<string, Metric & { dimension: boolean; default: boolean; frozen: boolean; locked: boolean;
    sortable: boolean; attributes: unknown; definitionType: unknown }>();
  const groupNames = selection === 'all' ? new Set<string>() : undefined;
  for (const raw of catalog) {
    const entry = object(raw);
    if (groupNames && typeof entry?.Name === 'string' && entry.Name) {
      if (groupNames.has(entry.Name)) throw new CdpPageError('PAGE_READ_FAILED');
      groupNames.add(entry.Name);
    }
    const code = text(entry?.Name, clean, 80);
    const label = text(entry?.NameZh, clean, 120) ?? (useFrozen ? code : null);
    if (!code || !label || !isQianchuanMetricCode(code) || configured.has(code)) continue;
    const type = object(entry?.MetricItemInfo);
    const unit = type && Object.hasOwn(metricUnits, String(type.Unit)) ? metricUnits[String(type.Unit)] : null;
    const dimension = entry?.Type === 2 || !!entry?.DimensionItemInfo;
    if (dimension || type || entry?.Type === 1) configured.set(code, { code, label, unit, dimension,
      default: entry?.AsDefault === true, frozen: entry?.FrozenDefault === true, locked: entry?.LockDefault === true,
      sortable: entry?.Sortable === true, attributes: entry?.CustomAttrs, definitionType: entry?.Type });
  }
  const configuredItems = [...configured.values()];
  const selected = entries(info.SelectInfos).map(object);
  let codes = [...configured.keys()];
  if (selectedOnly) {
    const names = (selection: (typeof selected)[number]) => typeof selection?.SelectMetricsOrDimension === 'string'
      ? [selection.SelectMetricsOrDimension] : [];
    const defaults = configuredItems.filter(item => item.default).map(item => item.code);
    codes = selected.length ? selected.flatMap(names) : defaults;
    if (useFrozen) {
      const frozen = authoritative && selected.length ? [] : configuredItems.filter(item => item.frozen).map(item => item.code);
      const always = configuredItems.filter(item => (item.locked && (!authoritative || !codes.includes(item.code))) ||
        (!selected.length && item.default)).map(item => item.code);
      const saved = selected.length ? codes : [];
      codes = [...new Set([...frozen, ...selected.filter(item => item?.IsFrozen === true).flatMap(names), ...always, ...saved])];
      const limit = numeric(info.MaxMetricNumber);
      if (limit !== null && Number.isSafeInteger(limit) && limit >= 0) codes = codes.slice(0, limit);
    }
  }
  const requestedCodes = selection === 'all' ? undefined : selection;
  const candidates = [...new Set(requestedCodes ?? codes)].flatMap(code => configured.has(code) ? [configured.get(code)!] : []);
  if (requestedCodes && candidates.length !== requestedCodes.size) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (!candidates.length && selection !== 'all') throw new CdpPageError('PERMISSION_DENIED');
  if (candidates.length > 80) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  return { candidates, dataset: dataset?.Identifier };
}

async function reportConfig(page: PageProbe, scope: Scope, report: { module: string; dataset: string }, clean: Clean, selectedOnly: boolean) {
  const data = scopedData(await request(page, 'config', scope.advertiserId, { ModuleId: report.module }), scope);
  return metricConfiguration(data, report, clean, { selectedOnly }).candidates;
}

export const condition = (Field: string, value: string) => ({ Field, Operator: 7, Values: [value] });

export function verifyPagedReport(context: RecordValue, dataset: string, wire: Window['wire'], page: Record<string, string>) {
  if (context.DataSetKey !== undefined && context.DataSetKey !== dataset) throw new CdpPageError('PAGE_CHANGED');
  if (Object.entries(wire).some(([key, expected]) => context[key] !== undefined && context[key] !== expected)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  if (context.PageParams !== undefined) {
    const echoed = object(context.PageParams);
    if (!echoed || Object.entries(page).some(([key, expected]) => echoed[key] !== undefined && echoed[key] !== expected)) {
      throw new CdpPageError('PAGE_CHANGED');
    }
  }
}

export function verifyReportBindings(context: RecordValue, bindings: ReadonlyArray<readonly [string, string]>, cells?: RecordValue) {
  for (const [key, expected] of bindings) {
    if (context[key] !== undefined && context[key] !== expected) throw new CdpPageError('IDENTITY_MISMATCH');
    if (!cells || !Object.hasOwn(cells, key)) continue;
    const cell = object(cells[key]);
    // Material type cells carry the enum in Value and a translated label in ValueStr.
    // Keep identifiers strict, and still reject a conflicting numeric display code.
    if ((key === 'material_type' || key === 'materialType') && cell?.Value != null) {
      const display = cell.ValueStr;
      if (cell.Value !== expected || (display != null && (typeof display !== 'string' ||
          (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(display.trim()) && display !== expected)))) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      continue;
    }
    const values = [cell?.ValueStr, cell?.Value].filter(value => value != null);
    if (!values.length || values.some(value => value !== expected)) throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

export function exactPageTotal(stats: RecordValue, rows: unknown[], offset: number, limit: number) {
  const total = stats.TotalCount == null && rows.length === 0 ? 0 : rowCount(stats.TotalCount);
  if (total === null || rows.length !== Math.min(limit, Math.max(0, total - offset))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return total;
}

type StatsVerifier = (context: RecordValue, dimensions?: RecordValue) => void;

async function requestStats(page: PageProbe, scope: Scope, wire: Window['wire'], body: RecordValue, from: string | undefined,
  surface: Surface, verify?: StatsVerifier, resultLimit?: number) {
  const response = await request(page, 'stat', scope.advertiserId, { ...body, ...wire }, from ? { reqFrom: from } : {}, surface, resultLimit);
  const data = scopedData(response, scope);
  const stats = object(data.StatsData);
  if (!stats || data.message) throw new CdpPageError('PAGE_READ_FAILED');
  const totals = object(stats.Totals);
  if (surface !== 'material' && stats.Totals != null && !totals) throw new CdpPageError('PAGE_READ_FAILED');
  for (const context of [response, data, stats, ...(totals ? [totals] : [])]) {
    const dimensions = object(context.Dimensions);
    verifyQianchuanReportScope(context, scope, dimensions);
    verify?.(context, dimensions);
    for (const key of ['StartTime', 'EndTime'] as const) {
      if (context[key] !== undefined && context[key] !== wire[key]) throw new CdpPageError('PAGE_CHANGED');
    }
  }
  const rows = entries(stats.Rows);
  return { stats, rows, summary: surface === 'material' ? null : totals ?? null };
}

async function readStats(page: PageProbe, scope: Scope, window: Window, body: RecordValue, from?: string,
  surface: Surface = 'material', verify?: StatsVerifier) {
  const { stats, rows, summary } = await requestStats(page, scope, window.wire, body, from, surface, verify);
  const total = stats.TotalCount == null && rows.length === 0 ? 0 : rowCount(stats.TotalCount);
  if (total === null) throw new CdpPageError('PAGE_READ_FAILED');
  if (stats.Rows == null && total !== 0) throw new CdpPageError('PAGE_READ_FAILED');
  return { total, rows, summary };
}

function dimensionIds(raw: unknown) {
  const cell = object(raw);
  if (raw != null && !cell) throw new CdpPageError('IDENTITY_MISMATCH');
  return [cell?.ValueStr, cell?.Value].filter(value => value != null).map(value => {
    const id = identifier(value);
    if (!id) throw new CdpPageError('IDENTITY_MISMATCH');
    return id;
  });
}

export function verifyQianchuanReportScope(context: RecordValue, scope: Scope, dimensions?: RecordValue) {
  verifyScope(context, scope);
  if (!dimensions) return;
  for (const [field, expected] of scopeFields(scope)) {
    if (!Object.hasOwn(dimensions, field)) continue;
    const ids = dimensionIds(dimensions[field]);
    if ((expected && !ids.length) || ids.some(candidate => candidate !== expected)) throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

function unpackRow(raw: unknown, scope: Scope) {
  const row = object(raw);
  const dimensions = object(row?.Dimensions);
  const metrics = row?.Metrics == null ? {} : object(row.Metrics);
  if (!row || !dimensions || !metrics) throw new CdpPageError('PAGE_READ_FAILED');
  verifyQianchuanReportScope(row, scope, dimensions);
  return { dimensions, metrics, row };
}

function dimensionsText(values: RecordValue, key: string, clean: Clean, limit?: number) {
  return text(object(values[key])?.ValueStr, clean, limit);
}

function dimensionId(values: RecordValue, key: string, clean: Clean) {
  const [id, alternateId] = dimensionIds(values[key]);
  if (alternateId && id !== alternateId) throw new CdpPageError('IDENTITY_MISMATCH');
  if (!id || clean(id) !== id) throw new CdpPageError('PAGE_READ_FAILED');
  return id;
}

function readMetrics(values: RecordValue, catalog: Metric[], clean: Clean) {
  return catalog.map(({ code, label, unit }) => {
    const entry = object(values[code]);
    const raw = numeric(entry?.Value);
    const value = raw !== null && clean(String(entry?.Value)) === String(entry?.Value) && clean(String(raw)) === String(raw) ? raw : null;
    return { code, label, unit, value, value_text: text(entry?.ValueStr, clean) };
  });
}

export function reportDisplay(value: string | null) {
  return value && ['-', '--'].includes(value.trim()) ? null : value;
}

export function embeddedQianchuanJson(cells: RecordValue, field: string) {
  const cell = object(cells[field]);
  const raw = cell?.ValueStr || cell?.Value;
  if (typeof raw !== 'string' || raw.length > 16_384) return undefined;
  try { return JSON.parse(raw) as unknown; } catch { return undefined; }
}

export function qianchuanDimensionImage(cells: RecordValue, field: string, clean: Clean) {
  const urls = object(embeddedQianchuanJson(cells, field))?.UrlList;
  return publicThumbnail(text(Array.isArray(urls) ? urls[0] : undefined, clean, 2_048), clean);
}

export function qianchuanAnchorPresentation(cells: RecordValue, clean: Clean) {
  const auth = embeddedQianchuanJson(cells, 'anchor_auth_type');
  const auth_types = Array.isArray(auth) ? auth.flatMap(raw => {
    const value = numeric(raw);
    return value !== null && Number.isSafeInteger(value) && value >= 0 && clean(String(raw)) === String(raw) ? [value] : [];
  }) : [];
  const display = (field: string) => {
    const cell = object(cells[field]);
    return reportDisplay(text(cell?.ValueStr || cell?.Value, clean));
  };
  return { display_id: display('anchor_show_id'), name: display('anchor_name'),
    avatar_url: qianchuanDimensionImage(cells, 'anchor_icon', clean), auth_types };
}

function comparisonValue(value: unknown, clean: Clean) {
  if ((typeof value !== 'number' && typeof value !== 'string') || clean(String(value)) !== String(value)) return null;
  return numeric(value);
}

export function readComparisonMetrics(values: RecordValue, catalog: Metric[], clean: Clean) {
  return readMetrics(values, catalog, clean).map(metric => {
    const comparison = object(object(values[metric.code])?.Comparison);
    return { ...metric, value_text: reportDisplay(metric.value_text), comparison: comparison ? {
      value: comparisonValue(comparison.Value, clean), value_text: reportDisplay(text(comparison.ValueStr, clean)),
      ratio: comparisonValue(comparison.Ratio, clean), ratio_text: reportDisplay(text(comparison.RatioStr, clean)),
    } : null };
  });
}

export function hasComparisonMetricValue(metric: ReturnType<typeof readComparisonMetrics>[number]) {
  const { comparison } = metric;
  return metric.value !== null || metric.value_text !== null || (comparison !== null &&
    [comparison.value, comparison.value_text, comparison.ratio, comparison.ratio_text].some(value => value !== null));
}

export function readTimeCell(raw: unknown, clean: Clean, parse: (value: string | null) => string | null) {
  const cell = object(raw);
  const times = [cell?.ValueStr, cell?.Value]
    .filter(value => value != null && !(typeof value === 'string' && ['', '-', '--'].includes(value.trim())))
    .map(value => parse(text(value, clean)));
  const time = times[0];
  if (!time || times.includes(null)) throw new CdpPageError('PAGE_READ_FAILED');
  if (times.some(value => value !== time)) throw new CdpPageError('PAGE_CHANGED');
  return time;
}

export function parseQianchuanBeijingTime(value: string | null, requireClock: boolean) {
  const wire = value?.trim();
  if (!wire) return null;
  let localTime: number;
  if (/^\d{1,13}$/.test(wire)) {
    const numeric = Number(wire);
    localTime = (numeric < 1e10 ? numeric * 1_000 : numeric) + chinaOffsetMs;
  } else {
    const match = wire.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2})(?::(\d{2})(?::(\d{2})(\.\d{1,3})?)?)?(Z|[+-]\d{2}:\d{2})?)?$/);
    if (!match) return null;
    const [, date, hour, minute = '00', second = '00', fraction = '', zone = '+08:00'] = match;
    const dateValue = Date.parse(date);
    if (!Number.isFinite(dateValue) || isoDay(dateValue) !== date || (requireClock && !hour) ||
        Number(hour ?? 0) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
    localTime = Date.parse(`${date}T${(hour ?? '00').padStart(2, '0')}:${minute}:${second}${fraction}${zone}`) + chinaOffsetMs;
  }
  const datetime = new Date(localTime);
  return Number.isFinite(datetime.getTime()) ? datetime : null;
}

export function qianchuanTimeBucket(value: string | null, granularity: 'day' | 'hour' | 'five_minute') {
  const datetime = parseQianchuanBeijingTime(value, granularity !== 'day');
  if (!datetime) return null;
  if (granularity === 'day') return isoDay(datetime.getTime());
  const interval = granularity === 'hour' ? 60 : 5;
  if (datetime.getUTCMinutes() % interval || datetime.getUTCSeconds() || datetime.getUTCMilliseconds()) return null;
  return datetime.toISOString().slice(0, 16).replace('T', ' ');
}

export function qianchuanCalendarTime(value: string | null, hourly: boolean) {
  const normalized = value?.replace(/^(\d{8})(\d{2})$/, '$1 $2');
  const match = normalized?.match(/^(\d{4})([-/]?)(\d{2})\2(\d{2})(?:[ T](\d{2})(?::(\d{2})(?::(\d{2}))?)?)?$/);
  if (!match) return null;
  const [, year, , month, date, hour, minute, second] = match;
  if ((hourly && (hour === undefined || Number(minute ?? 0) !== 0 || Number(second ?? 0) !== 0)) || Number(hour ?? 0) > 23 ||
      Number(minute ?? 0) > 59 || Number(second ?? 0) > 59) return null;
  const day = `${year}-${month}-${date}`;
  const timestamp = Date.parse(day);
  if (!Number.isFinite(timestamp) || isoDay(timestamp) !== day) return null;
  return hourly ? `${day} ${hour}:00` : day;
}

export function qianchuanDetailHour(value: string | null, date: string) {
  const explicit = qianchuanCalendarTime(value, true);
  if (explicit) return explicit;
  const match = value?.match(/^\s*(\d{1,2})(?::00(?::00)?)?(?:\s*[-~～—–至]\s*(\d{1,2}):([0-5]\d)(?::([0-5]\d))?)?\s*$/);
  if (!match) return null;
  const [, start, end, minute, second] = match;
  const hour = Number(start);
  if (hour > 23) return null;
  if (end !== undefined) {
    const endHour = Number(end);
    const nextHour = endHour === hour + 1 || (hour === 23 && endHour === 0);
    const halfOpen = nextHour && minute === '00' && Number(second ?? 0) === 0;
    const inclusive = endHour === hour && minute === '59' && (second === undefined || second === '00' || second === '59');
    if (!halfOpen && !inclusive) return null;
  }
  return `${date} ${start.padStart(2, '0')}:00`;
}

export type QianchuanMaterialsArgs = Period & {
  material_type?: typeof qianchuanMaterialTypes[number];
  keyword?: string;
  page?: number;
  page_size?: number;
};

const baseDimensions = ['material_id', 'material_title', 'material_create_time', 'material_width', 'material_height', 'material_duration'];
const maximumMaterialRows = 10_000;

export async function readQianchuanMaterials(page: PageProbe, scope: Scope, clean: Clean, args: QianchuanMaterialsArgs) {
  const material_type = args.material_type ?? 'video';
  const report = materialReports[material_type];
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if (offset >= maximumMaterialRows) throw new CdpPageError('REPORT_FILTER_INVALID');
  const limit = Math.min(pageSize, maximumMaterialRows - offset);
  const window = await materialWindow(page, scope, args);
  const catalog = await reportConfig(page, scope, report, clean, true);
  const metrics = catalog.filter(entry => !entry.dimension);
  const configuredDimensions = catalog.filter(entry => entry.dimension && !baseDimensions.includes(entry.code) && entry.code !== 'material_tag_list');
  const dimensions = [...new Set([...baseDimensions, ...(material_type === 'title' ? [] : ['material_tag_list']),
    ...configuredDimensions.map(entry => entry.code)])];
  const pageEcho = { Limit: String(limit), Offset: String(offset) };
  const binding = [['material_type', report.type], ['materialType', report.type]] as const;
  const { total, rows } = await readStats(page, scope, window, {
    DataSetKey: report.dataset, Metrics: [...new Set([...metrics.map(entry => entry.code), 'related_ad_cnt'])], Dimensions: dimensions,
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('pricing_category', '2'), condition('material_type', report.type),
      condition('advertiser_id', scope.advertiserId), ...(args.keyword ? [condition('material_keyword', args.keyword)] : [])] },
    OrderBy: [{ Field: 'material_create_time', Type: 2 }], PageParams: { Limit: limit, Offset: offset },
    refer: `ecp,7264481899911839804,${report.module},${report.dataset}`,
  }, 'material_list', 'material', (context, dimensions) => {
    verifyReportBindings(context, binding, dimensions);
    verifyPagedReport(context, report.dataset, window.wire, pageEcho);
  });
  if (rows.length > limit || (rows.length > 0 && rows.length + offset > total)) throw new CdpPageError('PAGE_READ_FAILED');
  const materials = rows.map(raw => {
    const { dimensions, metrics: values, row } = unpackRow(raw, scope);
    verifyReportBindings(row, binding, dimensions);
    verifyPagedReport(row, report.dataset, window.wire, pageEcho);
    const material_id = dimensionId(dimensions, 'material_id', clean);
    verifyReportBindings(row, [['material_id', material_id], ['materialId', material_id]]);
    const related = numeric(object(values.related_ad_cnt)?.Value);
    const related_plan_count = related !== null && Number.isSafeInteger(related) && related >= 0 && clean(String(related)) === String(related) ? related : null;
    return { material_id, title: dimensionsText(dimensions, 'material_title', clean),
      created_at_text: dimensionsText(dimensions, 'material_create_time', clean),
      width_text: dimensionsText(dimensions, 'material_width', clean), height_text: dimensionsText(dimensions, 'material_height', clean),
      duration_text: dimensionsText(dimensions, 'material_duration', clean), tags_text: dimensionsText(dimensions, 'material_tag_list', clean),
      related_plan_count, metrics: readMetrics(values, metrics, clean),
      dimensions: configuredDimensions.map(({ code, label }) => ({ code, label, value_text: dimensionsText(dimensions, code, clean) })),
    };
  });
  return { ...window.dates, status: materials.length ? 'results' as const : 'empty' as const, material_type,
    page: currentPage, page_size: pageSize, total_count: total, has_more: offset + limit < Math.min(total, maximumMaterialRows),
    capped: total > maximumMaterialRows, materials };
}

export async function readQianchuanMaterialPlans(page: PageProbe, scope: Scope, clean: Clean, args: Period & { material_id: string }) {
  const window = await materialWindow(page, scope, args);
  const catalog = await reportConfig(page, scope, relatedPlans, clean, false);
  const metrics = catalog.filter(entry => !entry.dimension);
  const goals = [['live', '2'], ['product', '1']] as const;
  const groups = [];
  for (const [marketing_goal, code] of goals) {
    const binding = [['material_id', args.material_id], ['materialId', args.material_id],
      ['marketing_goal', code], ['marketingGoal', code]] as const;
    const { total, rows } = await readStats(page, scope, window, {
      DataSetKey: relatedPlans.dataset, Dimensions: ['ad_id', 'ad_name'], Metrics: metrics.map(entry => entry.code),
      Filters: { ConditionRelationshipType: 1, Conditions: [condition('pricing_category', '2'), condition('marketing_goal', code),
        condition('advertiser_id', scope.advertiserId), condition('material_id', args.material_id)] },
      OrderBy: [{ Field: 'stat_cost', Type: 2 }], refer: `ecp,7309828656950509606,${relatedPlans.module},${relatedPlans.dataset}`,
    }, undefined, 'material', (context, dimensions) => {
      verifyReportBindings(context, binding, dimensions);
      verifyPagedReport(context, relatedPlans.dataset, window.wire, {});
    });
    if (rows.length > 2000) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
    if (rows.length > total) throw new CdpPageError('PAGE_READ_FAILED');
    const plans = rows.map(raw => {
      const { dimensions, metrics: values, row } = unpackRow(raw, scope);
      verifyReportBindings(row, binding, dimensions);
      verifyPagedReport(row, relatedPlans.dataset, window.wire, {});
      const plan_id = dimensionId(dimensions, 'ad_id', clean);
      verifyReportBindings(row, [['ad_id', plan_id]]);
      return { plan_id, name: dimensionsText(dimensions, 'ad_name', clean), metrics: readMetrics(values, metrics, clean) };
    });
    groups.push({ marketing_goal, total_count: total, partial: plans.length < total, plans });
  }
  return { ...window.dates, status: groups.some(group => group.plans.length) ? 'results' as const : 'empty' as const,
    material_id: args.material_id, groups };
}

export const qianchuanRoi2MaterialTypes = ['video', 'image', 'title', 'carousel', 'live_room'] as const;
export const qianchuanRoi2MaterialPeriods = ['yesterday', 'last_7_days', 'last_30_days'] as const;
type Roi2MaterialType = typeof qianchuanRoi2MaterialTypes[number];
type Roi2Goal = 'live' | 'product';
type Roi2Period = Omit<Period, 'period'> & { period?: typeof qianchuanRoi2MaterialPeriods[number] };
export type QianchuanRoi2MaterialsArgs = Roi2Period & {
  material_type?: Roi2MaterialType; marketing_goal?: Roi2Goal; keyword?: string; page?: number; page_size?: number;
  version?: 'v2' | 'v3';
};

const roi2MaterialBase = ['material_id', 'material_name_v2'];
const roi2MaterialExtra = ['material_source_v2', 'material_content_v2', 'material_create_time_v2', 'material_tag_list'];
const roi2MaterialReports = {
  video: { type: '3', live: '7406240954379698203', product: '7415974066011062323', dimensions: [
    'material_type', ...roi2MaterialBase, ...roi2MaterialExtra, 'material_image_mode_v2', 'material_duration_v2',
    'material_suggest_v2', 'material_suggest_reason_v2',
  ] },
  image: { type: '2', live: null, product: '7418840603286028339', dimensions: [
    ...roi2MaterialBase, ...roi2MaterialExtra, 'material_suggest_v2', 'material_image_mode_v2',
  ] },
  title: { type: '1', live: '7406240954379730971', product: '7415706506928078858', dimensions: roi2MaterialBase },
  carousel: { type: '4', live: '7451625382798852146', product: '7451625382798852146', dimensions: [
    ...roi2MaterialBase, ...roi2MaterialExtra, 'material_desc_v2',
  ] },
  live_room: { type: '304', live: '7413251563248386075', product: null, dimensions: ['anchor_name', 'anchor_show_id', 'anchor_icon'] },
} as const;
const roi2Source = 'roi2_material_list';
const roi2DateReport = 'qianchuan_roi2_material_report';
const roi2WhiteList = ['inSmartInstallmentWhiteList', 'isHitLiveCofundedAdWhiteList', 'hitCommissionFreeUpgrade',
  'inOverallMarketingWhiteList', 'inStarOrAllianceWhiteList', 'inFrozenStarOrAllianceWhiteList', 'inFrozenStarWhiteList',
  'Hit24PurPayROI', 'uni_net_roi_shop_id', 'overallAssistKey51', 'uniPromProductSupportAtlas', 'feat_live_image'];

async function roi2Publication(page: PageProbe, scope: Scope, reportName: string, surface: Surface) {
  const data = scopedData(await request(page, 'latest', scope.advertiserId, undefined,
    { business_report_name: reportName }, surface), scope);
  const matches = entries(data.results).map(object).filter(row => row?.businessReportName === reportName);
  if (matches.length > 1) throw new CdpPageError('PAGE_READ_FAILED');
  if (matches[0]) verifyScope(matches[0], scope);
  return matches[0]?.recentTimestamp;
}

async function roi2Window(page: PageProbe, scope: Scope, args: Roi2Period,
  { surface, reportName, includeToday } = { surface: 'roi2' as Surface, reportName: roi2DateReport, includeToday: false }): Promise<Window> {
  const timestamp = numeric(await roi2Publication(page, scope, reportName, surface));
  if (timestamp === null || !Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const now = Date.now() + chinaOffsetMs;
  const today = isoDay(now);
  const yesterday = isoDay(now - dayMs);
  if (timestamp * 1_000 + chinaOffsetMs > now) throw new CdpPageError('PAGE_READ_FAILED');
  const latest = isoDay(timestamp * 1_000 + chinaOffsetMs);
  const anchor = includeToday || latest < yesterday ? latest : yesterday;
  const days = args.period === 'last_30_days' ? 29 : 6;
  const start_date = args.start_date ?? (args.period === 'yesterday' ? yesterday : isoDay(Date.parse(anchor) - days * dayMs));
  const end_date = args.end_date ?? (args.period === 'yesterday' ? yesterday : anchor);
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (end_date > anchor || start_date > end_date || start_date < isoDay(Date.parse(latest) - 179 * dayMs)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const endTime = end_date === today ? new Date(now).toISOString().slice(0, 19).replace('T', ' ') : `${end_date} 23:59:59`;
  return { dates: { start_date, end_date, latest_available_date: latest, timezone: 'Asia/Shanghai' },
    wire: { StartTime: `${start_date} 00:00:00`, EndTime: endTime } };
}

function roi2CommonParameters(flags: RecordValue, goal: Roi2Goal) {
  const params: Record<string, string[]> = {};
  const set = (key: string, value: string) => { params[key] = [value]; };
  const product = goal === 'product';
  const commission = flags.hitCommissionFreeUpgrade;
  const overall = flags.inOverallMarketingWhiteList;
  const alliance = flags.inStarOrAllianceWhiteList;
  const frozenAlliance = flags.inFrozenStarOrAllianceWhiteList;
  const estimate = 'shop_estimated_comission_cost';
  const stipend = commission ? 'free_policy_upgrade_whitelist_text' : 'whitelist_text';
  const goalLabel = commission ? 'free_policy_upgrade_include_talent_roi_metric_desc_for_mar_goal' : 'include_talent_roi_metric_desc_for_mar_goal';
  if (flags.inSmartInstallmentWhiteList) set('smart_installment', '1');
  if (!product) set('live_cofunded_metrics_enabled', flags.isHitLiveCofundedAdWhiteList ? '1' : '0');
  if (commission) {
    set('free_policy_upgrade_common', '1');
    set('metric_platform_service_fee', '1');
  }
  if (!overall && (product ? !frozenAlliance : !flags.inFrozenStarWhiteList)) {
    set('not_in_whitelist', 'talent_roi_and_overall');
    set('include_talent_roi', '0');
  }
  if (product && (overall ? alliance : frozenAlliance)) set(stipend, estimate);
  if (overall && !alliance) {
    set(goalLabel, '2');
    set('not_in_whitelist', 'talent_roi');
  }
  if (flags.Hit24PurPayROI) {
    set('net_settlement_24h', 'true');
    set('free_policy_upgrade_common', '1');
    set('free_policy_upgrade_whitelist_text', estimate);
    set('free_policy_upgrade_include_talent_roi_metric_desc_for_mar_goal', '2');
  }
  return params;
}

function roi2ReportParameters(flags: RecordValue, ab: RecordValue, type: Roi2MaterialType, goal: Roi2Goal) {
  const params = roi2CommonParameters(flags, goal);
  const set = (key: string, value: string) => { params[key] = [value]; };
  const product = goal === 'product';
  if (product || ab.assist_pure_roi_allcut === undefined) set('pure_roi_sub', '1');
  if (product) {
    set('settle_assist_sub', '1');
    if (type !== 'title' && !flags.uni_net_roi_shop_id) set('pure_settle', '1');
    if (type === 'video' && flags.overallAssistKey51) set('material_analysis_assist', '1');
  }
  if (type === 'video' || type === 'title') {
    const qcpx = type === 'video' && (object(ab.uni_live_nobid_material_heat_upgrade)?.value === 2 ||
      object(ab.uni_live_nobid_material_heat_upgrade_qcpx)?.value === 2);
    set('mar_goal', product ? '1' : '2');
    set('qcpx', qcpx ? '1' : '0');
  }
  if (type === 'video' || type === 'title' || type === 'live_room') {
    const heatSupportBid = !product && type !== 'title' && object(ab['uni-live-material-heat-support-bid'])?.value === 1;
    set('heatSupportBid', heatSupportBid ? '1' : '0');
    if (!product) set('include_talent_roi_live', '0');
  }
  if (type === 'live_room') set('stat_cost_include_talent_roi', '2');
  return params;
}

async function readQianchuanFlags(page: PageProbe, keys: readonly string[]) {
  const flags = object(await page.evaluate(`(() => {
    const source = window.whiteList;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
    return Object.fromEntries(${JSON.stringify(keys)}.map(key => [key, Object.hasOwn(source, key) && source[key] === true]));
  })()`, 'main'));
  if (!flags) throw new CdpPageError('PAGE_UNSUPPORTED');
  return flags;
}

async function roi2Features(page: PageProbe, scope: Scope, keys = roi2WhiteList, surface: Surface = 'roi2') {
  const flags = await readQianchuanFlags(page, keys);
  const account = scopedData(await request(page, 'account', scope.advertiserId, undefined, {}, surface), scope);
  if (identifier(account.advId) !== scope.advertiserId) throw new CdpPageError('IDENTITY_MISMATCH');
  let ab: RecordValue = {};
  if (typeof account.parameters === 'string') {
    try { ab = object(JSON.parse(account.parameters)) ?? {}; } catch { /* The web app also defaults to no experiments. */ }
  }
  return { flags, ab };
}

function roi2CarouselLive(flags: RecordValue, ab: RecordValue) {
  return flags.feat_live_image === true || object(ab.qc_live_r2_image_material)?.value === 1;
}

export function requireQianchuanDataset(value: unknown, clean: Clean) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]{1,120}$/.test(value) || clean(value) !== value) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return value;
}

async function roi2MetricConfig(page: PageProbe, scope: Scope, clean: Clean, module: string, source: string | undefined,
  params: Record<string, string[]>, surface: Surface = 'roi2', selection?: ReadonlySet<string> | 'all') {
  const config = scopedData(await request(page, 'config', scope.advertiserId, { ModuleId: module, FilterParams: params },
    source ? { reqFrom: source } : {}, surface), scope);
  const requestedCodes = selection === 'all' ? undefined : selection;
  const { candidates, dataset } = metricConfiguration(config, { module }, clean,
    { selectedOnly: selection === undefined, useFrozen: true, authoritative: selection !== undefined, selection });
  const datasetKey = requireQianchuanDataset(dataset, clean);
  const catalog = candidates.filter(item => !item.dimension);
  if (requestedCodes && catalog.length !== requestedCodes.size) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (!catalog.length && selection !== 'all') throw new CdpPageError('PERMISSION_DENIED');
  return { catalog, dataset: datasetKey };
}

function roi2DimensionsText(dimensions: RecordValue, key: string, clean: Clean, limit?: number) {
  const cell = object(dimensions[key]);
  return text(cell?.ValueStr ?? cell?.Value, clean, limit);
}

export async function readQianchuanRoi2Materials(page: PageProbe, scope: Scope, clean: Clean, args: QianchuanRoi2MaterialsArgs) {
  const legacy = args.version === 'v2';
  const surface = legacy ? 'roi2Legacy' : 'roi2';
  const material_type = args.material_type ?? 'video';
  const { flags, ab } = await roi2Features(page, scope, roi2WhiteList, surface);
  const carousel = material_type === 'carousel';
  if (carousel && !flags.uniPromProductSupportAtlas) throw new CdpPageError('PERMISSION_DENIED');
  const carouselLive = roi2CarouselLive(flags, ab);
  const productOnly = material_type === 'image' || (carousel && !carouselLive);
  const marketing_goal = args.marketing_goal ?? (productOnly ? 'product' : 'live');
  const selected = roi2MaterialReports[material_type];
  const module = selected[marketing_goal];
  const liveRoom = material_type === 'live_room';
  if (!module || (productOnly && marketing_goal !== 'product') || (args.keyword && (liveRoom || (carousel && productOnly)))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await roi2Window(page, scope, args, { surface, reportName: roi2DateReport, includeToday: legacy });
  const { catalog, dataset } = await roi2MetricConfig(page, scope, clean, module, roi2Source,
    roi2ReportParameters(flags, ab, material_type, marketing_goal), surface);
  const sortField = catalog.find(item => item.code === 'stat_cost_for_roi2')?.code ?? catalog.find(item => item.sortable)?.code;
  const goal = marketing_goal === 'product' ? '1' : '2';
  const listCounts = marketing_goal === 'product' ? ['material_related_ad_cnt', 'material_related_product_cnt'] : [];
  const pageEcho = { Offset: String(offset), Limit: String(pageSize) };
  const materialBinding = liveRoom ? [['group_type', selected.type]] as const :
    [['material_type', selected.type], ['materialType', selected.type]] as const;
  const binding = [['marketing_goal', goal], ['marketingGoal', goal], ['adlab_mode_fork', '1'], ...materialBinding] as const;
  const { total, rows, summary } = await readStats(page, scope, window, {
    DataSetKey: dataset, Metrics: [...new Set([...catalog.map(item => item.code), ...listCounts])], Dimensions: selected.dimensions,
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('marketing_goal', goal), condition('adlab_mode_fork', '1'),
      condition(liveRoom ? 'group_type' : 'material_type', selected.type),
      ...(material_type === 'image' ? [condition('fill_stat_time', 'off')] : []),
      ...(args.keyword ? [condition('material_name_v2', args.keyword)] : []),
    ] },
    ...(sortField && { OrderBy: [{ Field: sortField, Type: 2 }] }),
    ...(liveRoom && { DrillDimensions: [['stat_time_day']] }),
    PageParams: { Offset: offset, Limit: pageSize }, refer: `ecp,7406240954379714587,${module}`,
    ...(!legacy && { aavid: scope.advertiserId, reqFrom: roi2Source }),
  }, roi2Source, surface, (context, dimensions) => {
    verifyReportBindings(context, binding, dimensions);
    verifyPagedReport(context, dataset, window.wire, pageEcho);
  });
  if (rows.length > pageSize || (rows.length > 0 && rows.length + offset > total)) throw new CdpPageError('PAGE_READ_FAILED');
  const items = rows.map(raw => {
    const { dimensions, metrics, row } = unpackRow(raw, scope);
    verifyReportBindings(row, binding, dimensions);
    verifyPagedReport(row, dataset, window.wire, pageEcho);
    const cell = object(dimensions.material_id);
    const aigc = object(dimensions.is_top_aigc_fork);
    const flag = aigc?.ValueStr ?? aigc?.Value;
    const dynamicCreative = !liveRoom && ((cell?.Value ?? cell?.ValueStr) === '-2' || flag === true ||
      (typeof flag === 'string' && (flag === '1' || flag.toLowerCase() === 'true')));
    const dimension = (key: string) => roi2DimensionsText(dimensions, key, clean);
    const anchor = liveRoom ? dimension('anchor_show_id') : null;
    const count = (key: string) => {
      const value = numeric(object(metrics[key])?.Value);
      return value !== null && Number.isSafeInteger(value) && value >= 0 && clean(String(value)) === String(value) ? value : null;
    };
    return { kind: liveRoom ? 'live_room' as const : dynamicCreative ? 'aigc_dynamic' as const : 'material' as const,
      material_id: liveRoom || dynamicCreative ? null : dimensionId(dimensions, 'material_id', clean), anchor_display_id: anchor,
      title: dimension(liveRoom ? 'anchor_name' : 'material_name_v2'), created_at_text: dimension('material_create_time_v2'),
      duration_text: dimension('material_duration_v2'), source_text: dimension('material_source_v2'), tags_text: dimension('material_tag_list'),
      related_plan_count: count('material_related_ad_cnt'), related_product_count: count('material_related_product_cnt'),
      metrics: readMetrics(metrics, catalog, clean),
    };
  });
  return { ...window.dates, material_type, marketing_goal, page: currentPage, page_size: pageSize, total_count: total,
    has_more: offset + pageSize < total, status: items.length ? 'results' as const : 'empty' as const, items, sort_metric: sortField ?? null,
    summary_metrics: summary ? readMetrics(summary, catalog, clean) : null };
}

type RelatedMaterialType = typeof qianchuanMaterialTypes[number];
type Roi2Relation = 'plan' | 'product';
type Roi2AssociationArgs = Roi2Period & {
  material_id: string; material_type?: RelatedMaterialType; marketing_goal?: Roi2Goal; page?: number; page_size?: number;
  version?: 'v2' | 'v3';
};

const roi2AssociationReports = {
  plan: { module: '7508393534668406822', source: 'roi2-material-analysis-associated-ad', id: 'ad_id', name: 'ad_name' },
  product: { module: '7507152765735436326', source: 'roi2-material-analysis-associated-product', id: 'qianchuan_product_id',
    name: 'qianchuan_product_name' },
} as const;
const roi2ProductVariants = { video: 'product_video', image: 'product_image', title: 'product_title', carousel: 'product_carousel' };

function publicThumbnail(value: string | null, clean: Clean) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && clean(url.href) === url.href
      ? url.href : null;
  } catch { return null; }
}

async function readRoi2Association(page: PageProbe, scope: Scope, clean: Clean, args: Roi2AssociationArgs, relation: Roi2Relation) {
  const legacy = args.version === 'v2';
  const surface = legacy ? 'roi2Legacy' : 'roi2';
  const { material_id } = args;
  const material_type = args.material_type ?? 'video';
  const marketing_goal = args.marketing_goal ?? 'product';
  if (clean(material_id) !== material_id || (marketing_goal === 'live' && material_type !== 'carousel') ||
      (relation === 'product' && material_type === 'title')) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { flags, ab } = await roi2Features(page, scope, roi2WhiteList, surface);
  if (material_type === 'carousel') {
    if (!flags.uniPromProductSupportAtlas) throw new CdpPageError('PERMISSION_DENIED');
    if (marketing_goal === 'live' && !roi2CarouselLive(flags, ab)) throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await roi2Window(page, scope, args, { surface, reportName: roi2DateReport, includeToday: legacy });
  const goal = marketing_goal === 'product' ? '1' : '2';
  const type = roi2MaterialReports[material_type].type;
  const { module, source, id, name } = roi2AssociationReports[relation];
  const params = roi2CommonParameters(flags, marketing_goal);
  if (marketing_goal === 'product') {
    params.total_pay_order_gmv_include_coupon_for_roi2 = [roi2ProductVariants[material_type]];
    params.pure_settle = [flags.uni_net_roi_shop_id ? '0' : '1'];
  }
  const { dataset, catalog } = await roi2MetricConfig(page, scope, clean, module, source, params, surface);
  const dimensions = [id, name, ...(relation === 'product' ? ['qianchuan_product_image'] : [])];
  const sort_metric = 'stat_cost_for_roi2' as const;
  if (!catalog.some(metric => metric.code === sort_metric)) throw new CdpPageError('PAGE_READ_FAILED');
  const binding = [['material_id', material_id], ['materialId', material_id], ['material_type', type], ['materialType', type],
    ['marketing_goal', goal], ['marketingGoal', goal], ['adlab_mode_fork', '1']] as const;
  const pageParams = { Offset: String(offset), Limit: String(pageSize) };
  function verifySelection(context: RecordValue, dimensions?: RecordValue) {
    verifyReportBindings(context, binding, dimensions);
    verifyPagedReport(context, dataset, window.wire, pageParams);
  }
  const { total, rows, summary } = await readStats(page, scope, window, {
    DataSetKey: dataset, Metrics: catalog.map(metric => metric.code), Dimensions: dimensions,
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('marketing_goal', goal), condition('adlab_mode_fork', '1'), condition('material_type', type), condition('material_id', material_id)] },
    OrderBy: [{ Field: sort_metric, Type: 2 }],
    ...(legacy ? { PageParams: { Offset: offset, Limit: pageSize } } :
      { PageParams: pageParams, refer: `ecp,7406240954379714587,${module}`, reqFrom: source }),
  }, source, surface, verifySelection);
  if (rows.length > pageSize || (rows.length > 0 && rows.length + offset > total)) throw new CdpPageError('PAGE_READ_FAILED');
  const records = rows.map(raw => {
    const { dimensions, metrics, row } = unpackRow(raw, scope);
    verifyReportBindings(row, binding, dimensions);
    verifyPagedReport(row, dataset, window.wire, pageParams);
    const identifier = dimensionId(dimensions, id, clean);
    verifyReportBindings(row, [[id, identifier]]);
    return { id: identifier, name: roi2DimensionsText(dimensions, name, clean),
      image_url: relation === 'product' ? publicThumbnail(roi2DimensionsText(dimensions, 'qianchuan_product_image', clean, 2_048), clean) : null,
      metrics: readMetrics(metrics, catalog, clean) };
  });
  return { ...window.dates, material_id, material_type, marketing_goal, page: currentPage, page_size: pageSize,
    total_count: total, has_more: offset + pageSize < total, status: records.length ? 'results' as const : 'empty' as const,
    sort_metric, summary_metrics: summary ? readMetrics(summary, catalog, clean) : null, records };
}

export async function readQianchuanRoi2RelatedPlans(page: PageProbe, scope: Scope, clean: Clean, args: Roi2AssociationArgs) {
  const { records, ...report } = await readRoi2Association(page, scope, clean, args, 'plan');
  return { ...report, plans: records.map(({ id, name, metrics }) => ({ plan_id: id, name, metrics })) };
}

export async function readQianchuanRoi2RelatedProducts(page: PageProbe, scope: Scope, clean: Clean, args: Roi2AssociationArgs) {
  const { records, ...report } = await readRoi2Association(page, scope, clean, args, 'product');
  return { ...report, products: records.map(({ id, name, image_url, metrics }) => ({ product_id: id, name, image_url, metrics })) };
}

export { request, requestStats, scopedData, metricConfiguration, dimensionId, roi2DimensionsText, unpackRow,
  readMetrics, object, numeric, text, rowCount, entries, readQianchuanFlags, roi2CommonParameters, roi2MetricConfig,
  roi2Features, roi2Publication, roi2Window, publicThumbnail };
export type { Roi2Period };

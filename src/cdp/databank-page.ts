import { createHash } from 'node:crypto';
import { REQUEST_TIMEOUT } from '../config.js';
import type { CookieEntry } from '../cookie/types.js';
import { inspectMerchantDomIdentity, visibleFunctions } from './merchant-page.js';
import { browserHasVerificationNotice, CdpPageError, verificationNoticePattern } from './page-errors.js';
import { evaluateUntilVerification, MAX_BOUNDED_RESULT_CHARS, type PageDefinition, type PageProbe } from './page-session.js';
import { browserCommittedReactContextFunction, browserReactHostFunctions } from './react-context.js';
import { taobaoPageDefinition, taobaoVerificationRet } from './taobao-page.js';

export const databankOrigin = 'https://databank.tmall.com';
const databankPaasPath = '/api/paasapi';
const databankAssetIndicator = '.data-indicator___3J9d1';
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
      if (before?.state === 'absent') return legacy.identify(page);
      if (before?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (before?.state === 'forbidden') throw new CdpPageError('PERMISSION_DENIED');
      if (before?.state !== 'ok') throw new CdpPageError('AUTH_UNVERIFIED');
      const dom = await inspectMerchantDomIdentity(page);
      const { accountId } = await taobaoPageDefinition.identify(page);
      const after = await page.evaluate(pageContextExpression, 'main') as BrandContext | undefined;
      if (after?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (after?.state === 'forbidden') throw new CdpPageError('PERMISSION_DENIED');
      if (after?.state !== 'ok') throw new CdpPageError('AUTH_UNVERIFIED');
      if (accountId !== before.accountId || accountId !== after.accountId || before.brandId !== after.brandId ||
          (dom && accountId !== dom.accountId)) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      return { ...dom, accountId, brandId: before.brandId };
    },
  };
}

export interface DatabankBrandRow { brandId: string; brandName: string | null; statusCode: number | null }

const brandListExpression = String.raw`(async () => {
  ${brandIdFunction}
  ${databankReplyFailureFunction}
  if (location.origin !== ${JSON.stringify(databankOrigin)}) return { state: 'failed' };
  const router = location.pathname.match(/^\/(\w+)/)?.[1] ?? location.hash.match(/^#\/(\w+)/)?.[1] ?? 'null';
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

export const databankAssetLabels = ['消费者资产', '认知', '兴趣', '购买', '忠诚'] as const;

const assetCardsExpression = String.raw`(() => {
  ${visibleFunctions}
  const selector = '#assert-overview-container';
  const roots = [...document.querySelectorAll(selector)];
  const root = roots[0];
  if (roots.length !== 1 || !visible(root) || root.closest(auxiliarySelector)) return null;
  const exactlyOne = (nodes) => {
    const displayed = [...nodes].filter(node => !node.closest(auxiliarySelector) && visible(node));
    return displayed.length === 1 ? displayed[0] : null;
  };
  const values = Object.create(null);
  const cards = root.querySelectorAll('[class~="card1___3WD8K"]');
  const total = exactlyOne([...cards].filter(card => visibleText(card.querySelector('h2 > span')) === '消费者资产'));
  const indicator = ${JSON.stringify(databankAssetIndicator)};
  if (total) values['消费者资产'] = visibleText(exactlyOne(total.querySelectorAll('[class~="middle-flex___11PjE"] > '+indicator)), 48, true);
  for (const label of ${JSON.stringify(databankAssetLabels.slice(1))}) {
    const card = exactlyOne([...root.querySelectorAll('[class~="cards-group___1zjMG"] [class~="card___3sAiJ"]')]
      .filter(node => visibleText(node.querySelector('h4')) === label));
    if (card) values[label] = visibleText(exactlyOne(card.querySelectorAll('p'+indicator)), 48, true);
  }
  const dateControl = exactlyOne(root.querySelectorAll('[data-glog-id="main-date"]'));
  const dateInputSelector = 'input[type="text"],input[type="date"],input:not([type])';
  const input = dateControl?.matches(dateInputSelector) ? dateControl : exactlyOne(dateControl?.querySelectorAll(dateInputSelector) ?? []);
  const date = input && visible(input) && !hasUnmodelledClip(input) ? input.value.slice(0, 25) : visibleText(dateControl, 24, true);
  const groupSelector = '[class~="cards-group___1zjMG"]';
  const statuses = [...root.querySelectorAll('[role="status"]')]
    .filter(node => !node.closest(auxiliarySelector) && (node.parentElement === root || node.closest(groupSelector)))
    .map(node => visibleText(node));
  const loading = Boolean(root.closest('[aria-busy="true"]') || root.querySelector(groupSelector + '[aria-busy="true"]')) ||
    statuses.some(text => /^(?:加载中|正在加载|loading)[.…\s]*$/i.test(text));
  return { values, date, loading, empty: statuses.includes('暂无数据') };
})()`;

export async function readDatabankAssetCards(page: PageProbe) {
  return await evaluateUntilVerification(page, assetCardsExpression, 'isolated', 4000) as {
    values: Record<string, string>; date: string; loading: boolean; empty: boolean;
  } | null;
}

export const databankTrendMetrics = {
  consumer_assets: 'customerVolume',
  predicted_consumer_value: 'customerProperty',
  asset_benchmark_rate: 'customerPenetrationRate',
  week_over_week_growth_rate: 'customerGrowthRate',
  unpurchased_to_purchased_ratio: 'customerStructure',
  weekly_relationship_deepening_rate: 'customerRelationRate',
  predicted_value_moving_average_60_days: 'customerPropertyStageAverageValue',
} as const;

const trendFields = ['thedate', ...Object.values(databankTrendMetrics)] as const;
type TrendPoint = { thedate: number | string | null } &
  Record<(typeof databankTrendMetrics)[keyof typeof databankTrendMetrics], number | null>;
type TrendSnapshot = { points: TrendPoint[] } | { tooLarge: true };

const assetChartFunctions = String.raw`
  ${visibleFunctions}
  const lineSelector = ':scope > .container___Yp6bt';
  const klineSelector = ':scope > .kline___3UdmQ';
  function assetChartHost() {
    const roots = document.querySelectorAll('#assert-overview-container');
    if (roots.length !== 1) return null;
    const hosts = roots[0].querySelectorAll('.chart-container___raBFB');
    return hosts.length === 1 ? hosts[0] : null;
  }
  ${browserReactHostFunctions}
  function chartInstance(container, selector) {
    const charts = container.querySelectorAll(selector);
    if (charts.length !== 1) return null;
    const chart = charts[0];
    if (!visible(chart) || chart.closest(auxiliarySelector) || hasUnmodelledClip(chart) ||
        chart.closest('[aria-busy="true"]')) return null;
    return componentInstance(chart);
  }
  function componentInstance(node) {
    const host = componentFiber(node);
    const instance = host?.return?.stateNode;
    return typeof instance?.render === 'function' ? instance : null;
  }
  function numberValue(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
  function dateValue(value) {
    return typeof value === 'string' && /^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(value) ? value : numberValue(value);
  }
`;

const assetGetFunction = String.raw`
  function databankReadHeaders() {
    const router = location.pathname.match(/^\/(\w+)/)?.[1] ?? location.hash.match(/^#\/(\w+)/)?.[1] ?? 'null';
    return { 'x-requested-with': 'XMLHttpRequest', 'x-custom-router': 'databank-' + router };
  }
  async function databankGet(exchange, params, signal) {
    const url = new URL(exchange, location.origin);
    url.search = new URLSearchParams(params);
    return fetch(url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store',
      headers: databankReadHeaders(), signal: readSignalWithDeadline(signal) });
  }
  function assetGet(params) {
    return databankGet('/api/ecapi', params);
  }
`;

// Both chart classes receive updates even when React skips updating DOM props.
const assetTrendExpression = String.raw`(() => {
  ${assetChartFunctions}
  const host = assetChartHost();
  if (!host || [...host.querySelectorAll(klineSelector)].some(visible)) return null;
  const props = own(chartInstance(host, lineSelector), 'props');
  if (!Object.hasOwn(props ?? {}, 'date') || !Array.isArray(props.data)) return null;
  const points = props.data;
  if (points.length > 4096) return { tooLarge: true };
  return { points: Array.from(points, point => Object.fromEntries(${JSON.stringify(trendFields)}.map(key =>
    [key, key === 'thedate' ? dateValue(own(point, key)) : numberValue(own(point, key))]
  ))) };
})()`;

export async function readDatabankAssetTrend(page: PageProbe): Promise<TrendPoint[] | null> {
  const result = await evaluateUntilVerification(page, assetTrendExpression, 'main', 2_000_000) as TrendSnapshot | null;
  if (!result) return null;
  if ('tooLarge' in result) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  if (!Array.isArray(result.points)) throw new CdpPageError('PAGE_READ_FAILED');
  return result.points;
}

type KlinePoint = {
  label: number | string | null;
  start: number | string | null;
  end: number | string | null;
  open: number | null;
  close: number | null;
  low: number | null;
  high: number | null;
  movingAverage: number | null;
};
type KlineMode = 'W' | 'M';
type KlineSnapshot = { granularity: 'week' | 'month'; points: KlinePoint[] } |
  { failure: 'PAGE_RESULT_TOO_LARGE' | DatabankAccessFailure };

const assetKlineFunctions = String.raw`
  ${assetChartFunctions}
  function klineView() {
    const host = assetChartHost();
    if (!host) return null;
    const props = own(chartInstance(host, klineSelector), 'props');
    if (props?.show !== true || props.loading !== false || props.errMsg || !Array.isArray(props.data)) return null;
    const line = chartInstance(host, lineSelector);
    const active = own(own(line, 'state'), 'tipStatus');
    const mode = props.kType;
    if ((mode !== 'W' || active !== 'CUSTOMER_PROPERTY_WEEK_KLINE') &&
        (mode !== 'M' || active !== 'CUSTOMER_PROPERTY_MONTH_KLINE')) return null;
    return { mode, date: dateValue(own(own(line, 'props'), 'date')), data: props.data };
  }
  function klinePoints(data) {
    const points = [];
    for (const point of data) {
      const values = own(point, 'customerPropertyKLineValue');
      if (values == null) continue;
      points.push({
        label: dateValue(own(point, 'thedate')),
        start: dateValue(own(values, 'startDate')),
        end: dateValue(own(values, 'endDate')),
        open: numberValue(own(values, 'startDateValue')),
        close: numberValue(own(values, 'endDateValue')),
        low: numberValue(own(values, 'minValue')),
        high: numberValue(own(values, 'maxValue')),
        movingAverage: numberValue(own(point, 'customerPropertyStageAverageValue')),
      });
    }
    return points;
  }
`;

const assetKlineContext = String.raw`(() => {
  ${assetKlineFunctions}
  const view = klineView();
  return view && { mode: view.mode, date: view.date };
})()`;

export async function readDatabankConsumerValueKline(page: PageProbe, validatedDate: (date: number | string | null) => string | undefined) {
  const context = await evaluateUntilVerification(page, assetKlineContext, 'main') as { mode: KlineMode; date: number | string | null } | null;
  const date = context && validatedDate(context.date);
  if (!date || !context || (context.mode !== 'W' && context.mode !== 'M')) return null;
  const expected = { mode: context.mode, date: date.replaceAll('-', '') };
  // The app preserves its previous K-line data while starting a new request.
  // Only release data still on the chart and confirmed for its current date.
  const verify = String.raw`(async () => {
    ${assetKlineFunctions}
    ${assetGetFunction}
    ${databankReplyFailureFunction}
    const expected = ${JSON.stringify(expected)};
    const matches = view => view?.mode === expected.mode && String(view.date).replaceAll('-', '') === expected.date;
    const before = klineView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || !matches(before)) return null;
    if (before.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const response = await assetGet({ path: '/quick/v1/asset/customerPropertyTrend', date: expected.date, kType: expected.mode });
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    if (!response.ok || reply?.errCode !== 0 || !Array.isArray(reply.data)) return null;
    const after = klineView();
    if (!matches(after)) return null;
    if (after.data.length > 4096 || reply.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const points = klinePoints(after.data);
    if (JSON.stringify(points) !== JSON.stringify(klinePoints(reply.data))) return null;
    return { granularity: expected.mode === 'W' ? 'week' : 'month', points };
  })()`;
  const result = await evaluateUntilVerification(page, verify, 'main', 2_000_000) as KlineSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.points)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

type CategoryContext = { date: number | string | null; search: string | null };
type CategoryAssetRow = {
  id: string;
  name: string | null;
  assets: string | null;
  growth: string | null;
  ratio: string | null;
  deepening: string | null;
};
type CategorySnapshot = { rows: CategoryAssetRow[] } |
  { failure: 'PAGE_RESULT_TOO_LARGE' | 'PAGE_READ_FAILED' | DatabankAccessFailure };

const categoryValueFunctions = String.raw`
  ${assetChartFunctions}
  ${brandIdFunction}
  function countDisplay(value) {
    if (typeof value === 'string') return value;
    const count = numberValue(value);
    return count === null ? null : String(Math.round(count)).replace(/(\d)(?=(?:\d{3})+$)/g, '$1,');
  }
  const decimalPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  function decimalValue(value) {
    if (typeof value === 'string') {
      const text = value.trim();
      return decimalPattern.test(text) ? numberValue(Number(text)) : null;
    }
    return numberValue(value);
  }
`;

const categoryAssetFunctions = String.raw`
  ${categoryValueFunctions}
  function categoryView() {
    const roots = document.querySelectorAll('#assert-overview-container');
    if (roots.length !== 1) return null;
    const root = roots[0];
    const headings = [...root.querySelectorAll('.content-title___3ShG4 > span')].filter(node =>
      !node.closest(auxiliarySelector) && visibleText(node) === '各二级类目消费者资产详情');
    if (headings.length !== 1) return null;
    for (let node = headings[0].parentElement; node && node !== root; node = node.parentElement) {
      const instance = componentInstance(node);
      const props = own(instance, 'props');
      const list = own(props, 'consumerSecondLevelCategoryDetailList');
      if (!list) continue;
      const state = own(instance, 'state');
      const rendered = own(state, 'categoryListDataSource');
      if (list.loading !== false || list.errCode !== 0 || !Array.isArray(list.data) ||
          !Array.isArray(rendered) || rendered.length > list.data.length ||
          (list.data.length > 0 && rendered.length === 0) ||
          own(state, 'isShowPagination') !== (rendered.length < list.data.length) ||
          rendered.some((row, index) => row !== list.data[index])) return null;
      if (!visible(node) || hasUnmodelledClip(node) || node.closest('[aria-busy="true"]')) return null;
      return { date: dateValue(own(props, 'date')), data: list.data, node, rendered, state, props };
    }
    return null;
  }
  function percentDisplay(value, fromApi) {
    if (!fromApi) return typeof value === 'string' ? value : null;
    if (value == null) return '-';
    const amount = decimalValue(value);
    return amount === null || !Number.isFinite(100 * amount) ? null : (100 * amount).toFixed(2);
  }
  function structureDisplay(value) {
    if (typeof value === 'string') return value;
    const amount = numberValue(value);
    return amount === null ? null : amount.toFixed(2);
  }
  function categoryDisplayRows(data, fromApi) {
    return data.map(row => {
      const sourceName = own(row, 'cateName');
      const name = fromApi ? sourceName || '' : sourceName;
      const volume = own(row, fromApi ? 'customerVolume' : 'volumeValue');
      const ratio = own(row, fromApi ? 'customerStructure' : 'structureDistribution');
      const assets = countDisplay(volume || '-');
      const growth = percentDisplay(own(row, fromApi ? 'customerGrowthRate' : 'growthRate'), fromApi);
      const structure = structureDisplay(ratio || '-');
      const deepening = percentDisplay(own(row, fromApi ? 'customerRelationRate' : 'relationRate'), fromApi);
      if (typeof name !== 'string' || assets === null || growth === null || structure === null || deepening === null) return null;
      return { id: brandId(own(row, 'cateId')), name, assets, growth, ratio: structure, deepening };
    });
  }
  // Resource Timing supplies a candidate for rechecking the loaded table.
  // It can omit requests, for example when its resource buffer fills.
  function nativeCategorySearch(date) {
    let search = null;
    let lastResponse = 0;
    for (const entry of performance.getEntriesByType('resource')) {
      if (entry.responseEnd <= 0 || entry.responseEnd < lastResponse || entry.responseStatus >= 400) continue;
      const url = new URL(entry.name);
      if (url.origin !== location.origin || url.pathname !== '/api/ecapi') continue;
      // The frontend sends the path literally. Our verification uses
      // URLSearchParams, so its encoded path cannot become the selected filter.
      if (!url.search.slice(1).split('&').includes('path=/quick/v1/asset/cateCustomerList')) continue;
      const params = url.searchParams;
      const filters = params.getAll('cateName');
      if (params.getAll('path').length !== 1 || params.getAll('date').length !== 1 ||
          params.get('date') !== date || filters.length > 1) continue;
      search = filters[0] ?? '';
      lastResponse = entry.responseEnd;
    }
    return search;
  }
`;

const categoryAssetContext = String.raw`(() => {
  ${categoryAssetFunctions}
  const view = categoryView();
  if (!view) return null;
  const search = nativeCategorySearch(String(view.date).replaceAll('-', ''));
  return { date: view.date, search: search !== null && search.length <= 240 ? search : null };
})()`;

export async function readDatabankCategoryAssets(
  page: PageProbe,
  validate: (context: CategoryContext) => { date: string; search: string } | undefined,
) {
  const context = await evaluateUntilVerification(page, categoryAssetContext, 'main') as CategoryContext | null;
  const scope = context && validate(context);
  if (!scope) return null;
  const expected = { date: scope.date.replaceAll('-', ''), search: scope.search };
  const verify = String.raw`(async () => {
    ${categoryAssetFunctions}
    ${assetGetFunction}
    ${databankReplyFailureFunction}
    const expected = ${JSON.stringify(expected)};
    const matches = view => view !== null && String(view.date).replaceAll('-', '') === expected.date;
    const before = categoryView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || !matches(before)) return null;
    const recorded = nativeCategorySearch(expected.date);
    if (before.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const params = { path: '/quick/v1/asset/cateCustomerList', date: expected.date };
    if (expected.search) params.cateName = expected.search;
    const response = await assetGet(params);
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    if (!response.ok || reply?.errCode !== 0 || !Array.isArray(reply.data)) return null;
    const after = categoryView();
    if (!matches(after) || nativeCategorySearch(expected.date) !== recorded) return null;
    if (after.data.length > 4096 || reply.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const display = categoryDisplayRows(after.data, false);
    const server = categoryDisplayRows(reply.data, true);
    if (display.length !== server.length || display.some((row, index) =>
      row === null || JSON.stringify(row) !== JSON.stringify(server[index]))) return null;
    if (display.some(row => row.id === null) || new Set(display.map(row => row.id)).size !== display.length) {
      return { failure: 'PAGE_READ_FAILED' };
    }
    const boundedMetric = value => value.length <= 48 ? value : null;
    return { rows: display.map(row => ({
      id: row.id, name: row.name.length <= 240 ? row.name : null, assets: boundedMetric(row.assets),
      growth: boundedMetric(row.growth), ratio: boundedMetric(row.ratio), deepening: boundedMetric(row.deepening),
    })) };
  })()`;
  const result = await evaluateUntilVerification(page, verify, 'main', 2_000_000) as CategorySnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return { ...scope, rows: result.rows };
}

const databankCategoryDetailMetrics = {
  week_over_week_growth_rate: ['消费者周增长率', 'customerGrowthRate', 'cmpCustomerGrowthRate'],
  unpurchased_to_purchased_ratio: ['潜客-顾客比', 'customerStructure', 'cmpCustomerStructure'],
  weekly_relationship_deepening_rate: ['关系周加深率', 'customerRelationRate', 'cmpCustomerRelationRate'],
  predicted_consumer_value: ['消费者价值预测', 'customerProperty', 'cmpCustomerProperty'],
} as const;

type CategoryDetailMetric = keyof typeof databankCategoryDetailMetrics;
type CategoryDetailContext = { date: number | string | null; id: string; metric: CategoryDetailMetric };
type CategoryDetailValues = { own: string | null; benchmark: string | null };
type CategoryDetailSnapshot = {
  name: string | null;
  overview: (CategoryDetailValues & { metric: Exclude<CategoryDetailMetric, 'predicted_consumer_value'> })[];
  points: (CategoryDetailValues & { date: number | string | null })[];
  selection: { own: boolean; benchmark: boolean };
} | { failure: 'PAGE_RESULT_TOO_LARGE' | 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' };

const categoryDetailFunctions = String.raw`
  ${categoryAssetFunctions}
  const metrics = ${JSON.stringify(databankCategoryDetailMetrics)};
  const forecast = 'predicted_consumer_value';
  const summaryMetrics = Object.keys(metrics).filter(key => key !== forecast);
  function detailView() {
    const view = categoryView();
    if (!view) return null;
    const expanded = own(view.state, 'expandedRowKeys');
    if (!(expanded instanceof Set) || expanded.size !== 1) return null;
    const [key] = expanded;
    const rendered = view.rendered.filter(row => own(row, 'id') === key && own(row, 'cateId') === key);
    const id = brandId(key);
    if (!id || rendered.length !== 1) return null;
    const name = own(rendered[0], 'cateName');
    const chart = chartInstance(view.node, '.container___1nVsC');
    const props = own(chart, 'props');
    const center = own(props, 'centerText');
    if (typeof name !== 'string' || !Array.isArray(center) || center.length !== 2 ||
        center[0] !== '二级类目' || center[1] !== name) return null;
    const overview = own(props, 'currentDayConsumerHealthState');
    const trend = own(props, 'consumerHealthState');
    if (overview !== own(own(view.props, 'currentDayConsumerHealthState'), id) ||
        trend !== own(own(view.props, 'consumerHealthState'), id) ||
        ![overview, trend].every(state => state?.loading === false && Array.isArray(state.data)) ||
        overview.errCode !== trend.errCode) return null;
    const failed = overview.errCode !== 0;
    if (failed && (overview.errCode == null || overview.data.length || trend.data.length)) return null;
    const active = own(own(chart, 'state'), 'consumerHealthCateName');
    const metric = Object.keys(metrics).find(key => metrics[key][0] === active);
    const hosts = view.node.querySelectorAll('.container___1nVsC > .right-chart-container___8QroW');
    if (!metric || hosts.length !== 1 || !visible(hosts[0]) || hosts[0].closest(auxiliarySelector)) return null;
    return { date: view.date, id, name, metric, overview: overview.data, trend: trend.data, host: hosts[0], failed };
  }
  function displayValue(value, metric, fromApi, missing) {
    if (!fromApi) return typeof value === 'string' ? value : numberValue(value)?.toString() ?? null;
    if (value == null) return missing;
    if (metric === 'unpurchased_to_purchased_ratio') return numberValue(value)?.toFixed(2) ?? null;
    const number = decimalValue(value);
    if (number === null) return null;
    if (metric === forecast) return String(Math.round(number));
    return Number.isFinite(100 * number) ? (100 * number).toFixed(2) : null;
  }
  function detailPair(row, metric, fromApi, missing) {
    const [, self, benchmark] = metrics[metric];
    return {
      own: displayValue(own(row, fromApi ? self : 'selfValue'), metric, fromApi, missing),
      benchmark: displayValue(own(row, fromApi ? benchmark : 'competitiveProductValue'), metric, fromApi, missing),
    };
  }
  function summaryRows(overview, fromApi) {
    if (fromApi ? overview == null || typeof overview !== 'object' : overview.length === 0) return [];
    const rows = [];
    for (const metric of summaryMetrics) {
      const matches = fromApi ? [overview] : overview.filter(row => own(row, 'name') === metrics[metric][0]);
      if (matches.length !== 1) return null;
      const pair = detailPair(matches[0], metric, fromApi, '--');
      if (pair.own === null || pair.benchmark === null) return null;
      rows.push({ metric, ...pair });
    }
    return rows;
  }
  function trendRows(data, metric, fromApi) {
    const active = fromApi ? data : data.filter(row => own(row, 'name') === metrics[metric][0]);
    const rows = [];
    for (const row of active) {
      if (fromApi && (row == null || typeof row !== 'object')) continue;
      const pair = detailPair(row, metric, fromApi, '-');
      if (pair.own === null || pair.benchmark === null) return null;
      const displayDate = String(dateValue(own(row, fromApi ? 'thedate' : 'date')));
      const date = displayDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      rows.push({ date, ...pair });
    }
    const ownFirst = rows.findIndex(row => row.own !== '-');
    const benchmarkFirst = rows.findIndex(row => row.benchmark !== '-');
    if (!rows.length || (metric === forecast && ownFirst < 0 && benchmarkFirst < 0)) {
      return { benchmark: false, points: [] };
    }
    if (metric === forecast && ownFirst >= 0) {
      return { benchmark: false, points: rows.map(row => ({ ...row, benchmark: null })) };
    }
    const first = Math.min(Math.max(ownFirst, 0), Math.max(benchmarkFirst, 0));
    return { benchmark: true, points: rows.slice(first) };
  }
  function trendSelection(host, trend) {
    const candidates = [...host.children].map(node => {
      const component = componentInstance(node);
      return { node, chart: own(component, 'line'), dom: own(component, 'dom') };
    }).filter(candidate => candidate.chart || candidate.dom);
    if (!trend.points.length) return candidates.length ? null : { own: false, benchmark: false };
    if (candidates.length !== 1) return null;
    const { node, chart, dom } = candidates[0];
    if (node !== dom || !visible(node) || hasUnmodelledClip(node) || node.closest('[aria-busy="true"]') ||
        chart?.getDom?.() !== node || chart.isDisposed?.()) return null;
    // ECharts keeps the full source series in getOption even when the legend hides one.
    const option = chart.getOption?.();
    const axis = option?.xAxis;
    const legends = option?.legend;
    const series = option?.series;
    const plotted = [['自有品牌', 'own']];
    if (trend.benchmark) plotted.push(['Benchmark', 'benchmark']);
    if (axis?.length !== 1 || legends?.length !== 1 || !Array.isArray(series) || series.length !== plotted.length) return null;
    const dates = axis[0]?.data;
    if (!Array.isArray(dates) || dates.length !== trend.points.length ||
        trend.points.some((point, index) => dates[index] !== point.date)) return null;
    for (const [index, [name, value]] of plotted.entries()) {
      const line = series[index];
      if (line?.type !== 'line' || line.name !== name || !Array.isArray(line.data) || line.data.length !== dates.length ||
          trend.points.some((point, row) => String(own(line.data[row], 'value')) !== point[value])) return null;
    }
    const selected = legends[0]?.selected;
    if (selected == null || typeof selected !== 'object' || Array.isArray(selected)) return null;
    const enabled = plotted.map(([name]) => own(selected, name));
    if (enabled.some(value => value !== undefined && typeof value !== 'boolean')) return null;
    return { own: enabled[0] !== false, benchmark: trend.benchmark && enabled[1] !== false };
  }
`;

const categoryDetailContext = String.raw`(() => {
  ${categoryDetailFunctions}
  const detail = detailView();
  return detail && { date: detail.date, id: detail.id, metric: detail.metric };
})()`;

export async function readDatabankCategoryAssetDetail(
  page: PageProbe,
  validate: (context: CategoryDetailContext) => string | undefined,
) {
  const context = await evaluateUntilVerification(page, categoryDetailContext, 'main') as CategoryDetailContext | null;
  const date = context && validate(context);
  if (!context || !date || !Object.hasOwn(databankCategoryDetailMetrics, context.metric)) return null;
  const expected = { date: date.replaceAll('-', ''), id: context.id, metric: context.metric };
  const verify = String.raw`(async () => {
    ${categoryDetailFunctions}
    ${assetGetFunction}
    ${databankReplyFailureFunction}
    const expected = ${JSON.stringify(expected)};
    const matches = view => view?.id === expected.id && view.metric === expected.metric &&
      String(view.date).replaceAll('-', '') === expected.date;
    const before = detailView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || !matches(before)) return null;
    if (before.trend.length > 4096 || before.overview.length > 32) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const beforeTrend = trendRows(before.trend, expected.metric, false);
    const beforeSelection = beforeTrend && trendSelection(before.host, beforeTrend);
    if (!beforeSelection) return null;
    const response = await assetGet({ path: '/quick/v1/asset/customerOverviewByCate', date: expected.date, cateId: expected.id });
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    const after = detailView();
    if (!matches(after) || before.name !== after.name || before.host !== after.host) return null;
    if (!response.ok || reply?.errCode !== 0) return null;
    if (before.failed || after.failed || (reply.data != null && typeof reply.data !== 'object')) return null;
    const remote = reply.data?.trend;
    if (after.trend.length > 4096 || after.overview.length > 32 ||
        (Array.isArray(remote) && remote.length > 4096)) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const overview = summaryRows(after.overview, false);
    const trend = trendRows(after.trend, expected.metric, false);
    const selection = trend && trendSelection(after.host, trend);
    if (!overview || !trend ||
        !selection || selection.own !== beforeSelection.own || selection.benchmark !== beforeSelection.benchmark ||
        JSON.stringify(trend) !== JSON.stringify(beforeTrend) ||
        JSON.stringify(overview) !== JSON.stringify(summaryRows(reply.data?.overview, true)) ||
        JSON.stringify(trend) !== JSON.stringify(trendRows(Array.isArray(remote) ? remote : [], expected.metric, true))) return null;
    const bounded = value => value !== null && value.length <= 48 ? value : null;
    const sanitizeSize = row => ({ ...row, own: bounded(row.own), benchmark: bounded(row.benchmark) });
    return { name: after.name.length <= 240 ? after.name : null, overview: overview.map(sanitizeSize),
      selection, points: trend.points.map(point => sanitizeSize({ date: point.date,
        own: selection.own ? point.own : null, benchmark: selection.benchmark ? point.benchmark : null })) };
  })()`;
  const result = await evaluateUntilVerification(page, verify, 'main', 2_000_000) as CategoryDetailSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.overview) || !Array.isArray(result.points)) throw new CdpPageError('PAGE_READ_FAILED');
  return { date, id: context.id, metric: context.metric, ...result };
}

type CategoryChartKind = 'volumes' | 'overlap';
type CategoryChartContext = { date: number | string | null; categoryId: string | null; unscopedError: boolean };
type CategoryChartRow = { id: string | null; name: string | null; value: string | null; source: string | null };
type CategoryChartSnapshot = { rows: CategoryChartRow[]; totalCount: number; category: { id: string; name: string | null } | null } |
  { failure: 'PAGE_RESULT_TOO_LARGE' | 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' };

const categoryChartFunctions = String.raw`
  ${categoryValueFunctions}
  function categoryChartOwner(node) {
    let fiber = componentFiber(node);
    for (let depth = 0; fiber && depth < 40; depth++, fiber = fiber.return) {
      const instance = fiber.stateNode;
      const props = own(instance, 'props');
      if (typeof instance?.render === 'function' && typeof instance?.handleChartClick === 'function' &&
          props?.consumerSummationState && props.consumerContactRatioState) return instance;
    }
    return null;
  }
  function chartPanel(node) {
    return !!node && visible(node) && !hasUnmodelledClip(node) &&
      !node.closest(auxiliarySelector + ',[aria-busy="true"]');
  }
  function categoryChartView() {
    const roots = document.querySelectorAll('#assert-overview-container');
    if (roots.length !== 1) return null;
    const root = roots[0];
    const headings = [...root.querySelectorAll('.content-title___c-nFo > span')]
      .filter(node => chartPanel(node) && visibleText(node) === '各二级类目消费者资产');
    const panels = root.querySelectorAll('.box-container___3gwFV');
    if (headings.length !== 1 || panels.length !== 1 || !chartPanel(panels[0])) return null;
    const owner = categoryChartOwner(panels[0]);
    if (!owner || owner !== categoryChartOwner(headings[0])) return null;
    const { date, consumerSummationState: volumes, consumerContactRatioState: overlap } = own(owner, 'props');
    const left = panels[0].querySelectorAll('.total-consumer-chart-container___2Em5a > .left___xCxmr');
    const right = panels[0].querySelectorAll('.total-consumer-chart-container___2Em5a > .right___2YXyf');
    if (left.length !== 1 || right.length !== 1 || !chartPanel(left[0])) return null;
    if (!settled(volumes)) return null;
    return { date: dateValue(date), owner, volumes, overlap, left: left[0], right: right[0] };
  }
  function settled(state) {
    return state?.loading === false && Array.isArray(state.data) &&
      (state.errCode === 0 || (state.errCode != null && state.data.length === 0));
  }
  function chartStateFailure(state) {
    return settled(state) && state.errCode !== 0 ? databankAssetReplyFailure(state) : null;
  }
  function reportsNoData(message) {
    return typeof message === 'string' && /^暂无数据(?:【TraceId：[^】\r\n]*】)?$/.test(message);
  }
  function noReportedData(state) {
    return state.data.length === 0 && (state.errCode === 0 || reportsNoData(state.errMsg));
  }
  function chartTooLarge(view, includeOverlap) {
    return overLimit(view.volumes.data) ||
      (includeOverlap && Array.isArray(view.overlap.data) && overLimit(view.overlap.data));
  }
  function volumeRows(data, fromApi) {
    return data.map(row => {
      const id = brandId(own(row, 'cateId'));
      const name = own(row, fromApi ? 'cateName' : 'name') ?? '--';
      const raw = own(row, fromApi ? 'customerVolume' : 'value') ?? '--';
      const value = countDisplay(raw);
      return typeof name === 'string' && value !== null ? { id, name, value, source: String(raw) } : null;
    });
  }
  function activeCategory(view) {
    if (view.volumes.errCode !== 0 || !settled(view.overlap) ||
        (view.overlap.errCode !== 0 && !noReportedData(view.overlap))) return null;
    const rows = view.volumes.data;
    if (rows.length > 4096) return null;
    const name = own(view.overlap, 'cateName');
    // The reducer keeps the selected name. The class click id can survive a date change.
    const candidates = typeof name === 'string' && name !== '' && name !== '--'
      ? rows.filter(row => own(row, 'name') === name)
      : rows.length === 1 && view.overlap.data.length === 0 ? rows : [];
    if (candidates.length !== 1) return null;
    const id = brandId(own(candidates[0], 'cateId'));
    const label = own(candidates[0], 'name');
    return id && typeof label === 'string' && label !== '' && label !== '--' ? { id, name: label } : null;
  }
  function verifyTreemap(view, rows) {
    const mounted = view.left.querySelectorAll(':scope > div > div');
    if (!rows.length) return ![...mounted].some(node => own(componentInstance(node), 'chart'));
    const tree = chartInstance(view.left, ':scope > div > div');
    const chart = own(tree, 'chart');
    const element = own(tree, 'container');
    if (!chart || !element || element !== mounted[0] || chart.getDom?.() !== element || chart.isDisposed?.() ||
        own(own(tree, 'props'), 'data') !== view.volumes.data) return false;
    const series = chart.getOption?.()?.series;
    if (!Array.isArray(series) || series.length !== 1 || series[0]?.type !== 'treemap' ||
        series[0].name !== '消费者资产' || !Array.isArray(series[0].data) ||
        series[0].data.length !== rows.length) return false;
    return JSON.stringify(rows) === JSON.stringify(volumeRows(series[0].data, false));
  }
  function overlapRows(data, fromApi) {
    return data.map(row => {
      const name = own(row, fromApi ? 'cate2Name' : 'name') ?? '--';
      const raw = own(row, fromApi ? 'customerOverlapRatio' : 'value');
      let value = raw ?? '--';
      if (fromApi && raw != null) {
        const numeric = typeof raw === 'number' || (typeof raw === 'string' && decimalPattern.test(raw.trim()));
        value = numeric ? (100 * Number(raw)).toFixed(2) : null;
      }
      // Old engines without JSON.parse source must not infer exact boundary values from rounded numbers.
      const source = fromApi && (raw === 0 || raw === 1) ? null : raw == null ? '--' : String(raw);
      return typeof name === 'string' && typeof value === 'string'
        ? { id: null, name, value, source } : null;
    });
  }
  function verifyOverlapTable(view, rows, category) {
    const elements = view.right.querySelectorAll('.table-bar');
    if (!rows.length && elements.length === 0) return view.volumes.data.length !== 1;
    const table = chartInstance(view.right, '.table-bar');
    if (!table || own(own(table, 'props'), 'data') !== view.overlap.data) return false;
    const element = elements[0];
    if (!rows.length) {
      return view.volumes.data.length === 1 && !element.querySelector('table') &&
        visibleText(element.querySelector('.table-bar-content-container')).includes('品牌下只有一个二级类目，没有重合度');
    }
    const title = element.querySelector('.table-bar-content-title > span');
    const label = '各二级类目消费者与' + category.name + '的重合度';
    if (!chartPanel(title) || clean(title.textContent, Infinity) !== clean(label, Infinity)) return false;
    const tableRows = [...element.querySelectorAll('.table-bar-content-container > table > tbody > tr')];
    return tableRows.length === rows.length && tableRows.every((row, index) => {
      const name = row.querySelector('.item-name .item-name-content');
      const value = row.querySelector('.item-value');
      // The platform renders all rows in a scrollable table, with full names in its row tooltip.
      return !!name && !!value && hasVisibleStyle(name) && hasVisibleStyle(value) &&
        !hasUnmodelledClip(name) && !hasUnmodelledClip(value) && !name.childElementCount && !value.childElementCount &&
        name.textContent === rows[index].name && value.textContent === rows[index].value + '%';
    });
  }
  const overLimit = rows => rows.length > 4096;
  const measures = rows => rows.map(({ id, name, value }) => ({ id, name, value }));
  function boundedRows(rows) {
    return rows.map(row => ({
      id: row.id, name: row.name.length <= 240 ? row.name : null,
      value: row.value.length <= 48 ? row.value : null,
      source: row.source !== null && row.source.length <= 48 ? row.source : null,
    }));
  }
`;

export async function readDatabankCategoryChart(
  page: PageProbe,
  kind: CategoryChartKind,
  pagination: { page: number; page_size: number },
  validate: (context: CategoryChartContext) => string | undefined,
) {
  const context = await evaluateUntilVerification(page, String.raw`(() => {
    ${categoryChartFunctions}
    ${databankReplyFailureFunction}
    const view = categoryChartView();
    if (!view) return null;
    const overlap = ${kind === 'overlap'};
    const unscopedError = overlap &&
      (chartTooLarge(view, true) || Boolean(chartStateFailure(view.volumes) ?? chartStateFailure(view.overlap)));
    const categoryId = overlap && !unscopedError ? activeCategory(view)?.id ?? null : null;
    return { date: view.date, categoryId, unscopedError };
  })()`, 'main') as CategoryChartContext | null;
  const date = context && validate(context);
  if (!context || !date) return null;
  const start = (pagination.page - 1) * pagination.page_size;
  const config = { date: date.replaceAll('-', ''), id: context.categoryId, kind, start, end: start + pagination.page_size };
  const result = await evaluateUntilVerification(page, String.raw`(async () => {
    ${categoryChartFunctions}
    ${assetGetFunction}
    ${databankReplyFailureFunction}
    const config = ${JSON.stringify(config)};
    const overlap = config.kind === 'overlap';
    const resultPage = (rows, category = null) => ({
      rows: boundedRows(rows.slice(config.start, config.end)), totalCount: rows.length, category,
    });
    const before = categoryChartView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || !before ||
        String(before.date).replaceAll('-', '') !== config.date ||
        (overlap && !chartPanel(before.right))) return null;
    const failure = chartStateFailure(before.volumes) ?? (overlap ? chartStateFailure(before.overlap) : null);
    if (failure) return { failure };
    if (chartTooLarge(before, overlap)) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    if (overlap && (!settled(before.overlap) || (activeCategory(before)?.id ?? null) !== config.id)) return null;
    const stillCurrent = view => view?.owner === before.owner && view.date === before.date && view.left === before.left &&
      view.volumes === before.volumes && (!overlap ||
        (view.right === before.right && view.overlap === before.overlap && chartPanel(view.right) &&
          (activeCategory(view)?.id ?? null) === config.id));
    async function load(path, params) {
      const response = await assetGet({ path, thedate: config.date, ...params });
      const reply = await databankReadReply(response, path === '/asset/cate/overlap' ? (key, value, context) =>
        key === 'customerOverlapRatio' && typeof value === 'number' ? context?.source ?? value : value : undefined);
      const failure = databankReadFailure(response, reply);
      if (failure) return { failure };
      if (!stillCurrent(categoryChartView())) return null;
      if (!response.ok) return null;
      if (reply?.errCode !== 0) {
        if (path === '/asset/cate/overlap' && reportsNoData(reply?.errMsg) &&
            (reply.data == null || (Array.isArray(reply.data) && reply.data.length === 0))) return { rows: [] };
        return null;
      }
      const rows = reply.data ?? [];
      if (!Array.isArray(rows)) return null;
      return overLimit(rows) ? { failure: 'PAGE_RESULT_TOO_LARGE' } : { rows };
    }
    const observed = await load('/asset/cate/volumes');
    if (!observed || observed.failure) return observed;
    const volumes = volumeRows(observed.rows, true);
    if (before.volumes.errCode !== 0 || volumes.some(row => row === null) ||
        JSON.stringify(volumes) !== JSON.stringify(volumeRows(before.volumes.data, false)) ||
        !verifyTreemap(before, volumes)) return null;
    const ids = volumes.flatMap(row => row.id === null ? [] : [row.id]);
    if (new Set(ids).size !== ids.length) return null;
    if (!overlap) return resultPage(volumes);
    const category = activeCategory(before);
    if (!category) {
      if (!volumes.length && noReportedData(before.overlap) && verifyOverlapTable(before, [], null)) {
        return resultPage([]);
      }
      return null;
    }
    const compared = await load('/asset/cate/overlap', { cateId: category.id });
    if (!compared || compared.failure) return compared;
    const remote = overlapRows(compared.rows, true);
    const rendered = overlapRows(before.overlap.data, false);
    if ((before.overlap.errCode !== 0 && (volumes.length !== 1 || remote.length !== 0 || !noReportedData(before.overlap))) ||
        remote.some(row => row === null) || rendered.some(row => row === null) ||
        JSON.stringify(measures(remote)) !== JSON.stringify(measures(rendered)) ||
        !verifyTreemap(before, volumes) || !verifyOverlapTable(before, rendered, category)) return null;
    return resultPage(remote, { id: category.id, name: category.name.length <= 240 ? category.name : null });
  })()`, 'main', 2_000_000) as CategoryChartSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return { date, ...result };
}

const databankOpportunityGroups = {
  high_potential: { title: '高潜机会人群', field: 'hipoVolume', segments: [] },
  content: {
    title: '内容机会人群', field: 'contentChanceVolume', segments: [
      ['content_engagement_30_days', '近30天有过种草行为', 'contentRecomBhv30Volume', 'contentRecomBhv30VolumeRate'],
      ['content_purchase_365_days', '近1年有过种草成交行为', 'contentRecomPay365Volume', 'contentRecomPay365VolumeRate'],
    ],
  },
  lapsed_purchase_loyalty: {
    title: '品牌流失的购买与忠诚人群', field: 'lossPlVolume', segments: [
      ['industry_purchase_365_days', '近1年在行业内有过购买', 'lossPlPay365Volume', 'lossPlPay365VolumeRate'],
      ['industry_active_unpurchased_30_days', '近30天在行业内活跃未购', 'lossPlView30Volume', 'lossPlView30VolumeRate'],
    ],
  },
} as const;

type OpportunityGroup = keyof typeof databankOpportunityGroups;
type OpportunitySegment = (typeof databankOpportunityGroups)[OpportunityGroup]['segments'][number][0];
type OpportunityValue = { text: string; source: string };
type OpportunitySnapshot = {
  rows: Array<{
    group: OpportunityGroup;
    state: 'available' | 'below_threshold' | 'calculating' | 'unavailable';
    count: OpportunityValue | null;
    segments: Array<{ metric: OpportunitySegment; count: OpportunityValue | null; share: OpportunityValue | null }>;
  }>;
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' };

const assetOverviewFunctions = String.raw`
  ${categoryValueFunctions}
  const compactDate = value => String(dateValue(value)).replaceAll('-', '');
  function overviewNode(node) {
    return !!node && visible(node) && !hasUnmodelledClip(node) &&
      !node.closest(auxiliarySelector + ',[aria-busy="true"]');
  }
  function overviewView() {
    const roots = document.querySelectorAll('#assert-overview-container');
    if (roots.length !== 1) return null;
    const root = roots[0];
    const owner = componentInstance(root);
    const dates = root.querySelectorAll('[data-glog-id="main-date"]');
    if (!owner || dates.length !== 1) return null;
    const inputs = dates[0].matches('input') ? [dates[0]] : dates[0].querySelectorAll('input');
    const inputsVisible = [...inputs].filter(overviewNode);
    const date = compactDate(own(own(owner, 'state'), 'date'));
    if (inputsVisible.length !== 1 || !/^\d{8}$/.test(date) || date !== compactDate(inputsVisible[0].value)) return null;
    return { root, owner, date };
  }
  function boundedValue(text, raw) {
    const source = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
    return source && source.length <= 48 && text.length <= 48 ? { text, source } : null;
  }
  function showsWithoutCarouselPosition(node, carousel) {
    if (!node || node.closest(auxiliarySelector) || hasUnmodelledClip(node)) return false;
    for (let element = node; element && element !== carousel; element = element.parentElement) {
      const style = styleFor(element);
      if (hidesContents(element) || style.visibility !== 'visible' || element.hasAttribute('hidden') ||
          (element.getAttribute('aria-hidden') === 'true' && !element.matches('.slick-slide'))) return false;
    }
    return true;
  }
  function committedTooltip(trigger, slide, project) {
    const attached = componentFiber(trigger);
    if (!attached) return null;
    let root = attached;
    for (let depth = 0; root.return && depth < 80; depth++) root = root.return;
    const current = root.stateNode?.current;
    if (!current) return null;
    // React may give both alternates the same parent. Find the trigger along
    // the committed child tree and read only the tooltip on its own slide.
    const stack = [[current, false, null]];
    for (let scanned = 0; stack.length && scanned < 4096; scanned++) {
      const [fiber, inside, text] = stack.pop();
      if (fiber.sibling) stack.push([fiber.sibling, inside, text]);
      const element = fiber.stateNode;
      if (element === trigger) return inside ? text : null;
      if (element instanceof Element && !element.contains(trigger)) continue;
      const inSlide = inside || element === slide;
      const content = own(own(fiber, 'memoizedProps'), 'content');
      if (fiber.child) stack.push([fiber.child, inSlide, inSlide ? project(content) ?? text : null]);
    }
    return null;
  }
`;

const opportunityFunctions = String.raw`
  ${assetOverviewFunctions}
  const opportunities = ${JSON.stringify(databankOpportunityGroups)};
  function opportunityView() {
    const overview = overviewView();
    if (!overview) return null;
    const panels = overview.root.querySelectorAll('.opportunity-crowd___Sv6Ac');
    const state = own(own(overview.owner, 'props'), 'opportunityCrowdInfo');
    if (panels.length !== 1 || !overviewNode(panels[0]) || typeof state?.loading !== 'boolean') return null;
    const titles = [...panels[0].querySelectorAll('span')].filter(node =>
      !node.childElementCount && overviewNode(node) && visibleText(node) === '品牌增长机会发现');
    const bodies = panels[0].querySelectorAll('.opportunity-crowd');
    if (titles.length !== 1 || bodies.length !== 1 || !overviewNode(bodies[0])) return null;
    return { ...overview, body: bodies[0], state };
  }
  function countState(raw, group, date) {
    if (raw === 0) return { state: 'below_threshold', text: '人数不足2000', count: null };
    if (raw) {
      const base = countDisplay(raw);
      if (base === null) return null;
      const text = base + (group === 'high_potential' && Number(raw) === 100000000 ? '+' : '');
      return base === '-'
        ? { state: 'unavailable', text, count: null }
        : { state: 'available', text, count: boundedValue(text, raw) };
    }
    const cutoff = group === 'content' ? '20220428' : '20220228';
    return date > cutoff ? { state: 'calculating', text: '计算中，请稍后查看', count: null }
      : { state: 'unavailable', text: '-', count: null };
  }
  function tooltipCount(content) {
    const parts = own(own(content, 'props'), 'children');
    if (content?.type !== 'div' || !Array.isArray(parts) || parts.length !== 2 ||
        typeof parts[1] !== 'string' || parts[1].trim() !== '人') return null;
    const props = own(parts[0], 'props');
    return parts[0]?.type === 'span' && props?.className === 'crowd-tip-num' &&
      typeof props.children === 'string' ? props.children : null;
  }
  function audienceSegments(block, segments, local, remote, exposeCounts) {
    if (!segments.length) return [];
    const carousels = block.querySelectorAll(':scope > .crowdInfoParent');
    if (carousels.length !== 1 || !overviewNode(carousels[0])) return null;
    const carousel = carousels[0];
    const slides = [...carousel.querySelectorAll('.slick-track > .slick-slide:not(.slick-cloned)')];
    if (slides.length !== segments.length) return null;
    const result = [];
    for (const [index, [metric, label, countKey, shareKey]] of segments.entries()) {
      const slide = slides[index];
      const items = slide.querySelectorAll('.crowd-info');
      const percents = slide.querySelectorAll('.crowd-info .crowd-percent');
      if (items.length !== 1 || percents.length !== 1) return null;
      const amount = own(remote, shareKey);
      const scaled = typeof amount === 'number' ? Math.round(10000 * amount) / 100 : '-';
      const text = String(scaled) + '%';
      const trigger = percents[0];
      if (!showsWithoutCarouselPosition(items[0], carousel) || !showsWithoutCarouselPosition(trigger, carousel) ||
          trigger.childElementCount || trigger.textContent !== text || clean(items[0].textContent, Infinity) !== text + label ||
          !Object.is(own(local, shareKey), amount)) return null;
      const rawCount = own(remote, countKey);
      const formatted = countDisplay(rawCount);
      const count = exposeCounts && formatted !== null && Object.is(own(local, countKey), rawCount) &&
        committedTooltip(trigger, slide, tooltipCount) === formatted ? boundedValue(formatted, rawCount) : null;
      const share = typeof scaled === 'number' ? boundedValue(text, amount) : null;
      result.push({ metric, count, share });
    }
    return result;
  }
  function opportunityRows(view, remote) {
    const blocks = [...view.body.querySelectorAll(':scope > div')]
      .filter(node => node.querySelector(':scope > .crowd-name'));
    if (blocks.length !== Object.keys(opportunities).length) return null;
    const local = view.state.data;
    const rows = [];
    for (const [index, [group, definition]] of Object.entries(opportunities).entries()) {
      const block = blocks[index];
      const raw = own(remote, definition.field);
      const labels = block.querySelectorAll(':scope > .crowd-name');
      if (labels.length !== 1 || visibleText(labels[0]) !== definition.title || !Object.is(own(local, definition.field), raw)) return null;
      const status = countState(raw, group, view.date);
      const values = [...block.querySelectorAll(':scope > .crowd-number, :scope > .crowd-number-none')].filter(overviewNode);
      if (!status || values.length !== 1 || visibleText(values[0], 48, true) !== status.text) return null;
      const segments = audienceSegments(block, definition.segments, local, remote, status.state === 'available');
      if (!segments) return null;
      rows.push({ group, state: status.state, count: status.count, segments });
    }
    return rows;
  }
`;

export async function readDatabankOpportunityAudiences(
  page: PageProbe,
  validateDate: (date: string) => string | undefined,
) {
  const date = await evaluateUntilVerification(page, String.raw`(() => {
    ${opportunityFunctions}
    return opportunityView()?.date ?? null;
  })()`, 'main');
  const reportDate = typeof date === 'string' && validateDate(date);
  if (!reportDate) return null;
  const read = String.raw`(async () => {
    ${opportunityFunctions}
    ${assetGetFunction}
    ${databankReplyFailureFunction}
    const expected = ${JSON.stringify(reportDate.replaceAll('-', ''))};
    const before = opportunityView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || before?.date !== expected) return null;
    const response = await databankGet(${JSON.stringify(databankPaasPath)}, { path: '/api/v1/brand/chance/customer', ds: expected });
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    const after = opportunityView();
    if (!after || after.date !== expected || after.owner !== before.owner || after.body !== before.body ||
        after.state !== before.state) return null;
    if (!response.ok || reply?.errCode !== 0) return null;
    if (after.state.loading || (reply.data != null && (typeof reply.data !== 'object' || Array.isArray(reply.data)))) return null;
    const rows = opportunityRows(after, reply.data);
    return rows && { rows };
  })()`;
  const result = await evaluateUntilVerification(page, read, 'main', 12_000) as OpportunitySnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return { date: reportDate, rows: result.rows };
}

type IndustryRankingSnapshot = {
  totalCount: number;
  rows: Array<{ name: string | null; complete: boolean; rank: string | null }>;
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_RESULT_TOO_LARGE' };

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
      headers: { ...databankReadHeaders(), 'content-type': 'application/json', 'x-csrf-token': token },
      body: JSON.stringify({ path, contentType: 'application/json', ...params }),
    });
  }
`;

const industryRankingFunctions = String.raw`
  ${assetOverviewFunctions}
  function industryRankingView() {
    const overview = overviewView();
    if (!overview) return null;
    const cards = [...overview.root.querySelectorAll('.cards-group___1zjMG > .card1___3WD8K')]
      .filter(card => overviewNode(card) && visibleText(card.querySelector('h2 > span')) === '消费者资产');
    if (cards.length !== 1) return null;
    const sliders = cards[0].querySelectorAll('.industry-rank-area___3olIl > .industry-rank-slider___13EUo');
    const state = own(own(overview.owner, 'props'), 'industryRank');
    if (sliders.length !== 1 || !overviewNode(sliders[0]) || typeof state?.loading !== 'boolean' ||
        !Array.isArray(state.data)) return null;
    return { ...overview, slider: sliders[0], state };
  }
  function rankingSlideText(slide, slider) {
    const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
    const text = [];
    for (let part = walker.nextNode(); part; part = walker.nextNode()) {
      if (showsWithoutCarouselPosition(part.parentElement, slider)) text.push(part.data);
    }
    return clean(text.join(''), Infinity);
  }
  function rankingLabel(slide, slider, entry, resolveFullName) {
    const name = own(entry, 'name');
    const rank = own(entry, 'rank');
    const indicators = slide.querySelectorAll(${JSON.stringify(databankAssetIndicator)});
    if (typeof name !== 'string' || !name.trim() || (rank != null && typeof rank !== 'string' &&
        (typeof rank !== 'number' || !Number.isFinite(rank))) || indicators.length !== 1) return null;
    const indicator = indicators[0];
    if (!showsWithoutCarouselPosition(indicator, slider) || indicator.childElementCount) return null;
    const displayRank = clean(String(rank || '-'), Infinity);
    const text = rankingSlideText(slide, slider);
    const suffix = '行业排名 ' + displayRank;
    if (clean(indicator.textContent, Infinity) !== displayRank || !text.endsWith(suffix)) return null;
    const shown = text.slice(0, -suffix.length).trimEnd();
    const full = clean(name, Infinity);
    const clipped = shown.endsWith('...') && full.startsWith(shown.slice(0, -3));
    if (shown !== full && !clipped) return null;
    const complete = shown === full || (resolveFullName &&
      committedTooltip(indicator, slide, content => typeof content === 'string' ? content : null) ===
        name + '行业排名 ' + String(rank));
    return { name: complete ? full : shown, complete, rank: displayRank };
  }
`;

export async function readDatabankIndustryRanking(
  page: PageProbe,
  pagination: { page: number; page_size: number },
  validateDate: (date: string) => string | undefined,
) {
  const date = await evaluateUntilVerification(page, String.raw`(() => {
    ${industryRankingFunctions}
    return industryRankingView()?.date ?? null;
  })()`, 'main');
  const reportDate = typeof date === 'string' && validateDate(date);
  if (!reportDate) return null;
  const start = (pagination.page - 1) * pagination.page_size;
  const config = { date: reportDate, compact: reportDate.replaceAll('-', ''), start, end: start + pagination.page_size };
  const result = await evaluateUntilVerification(page, String.raw`(async () => {
    ${industryRankingFunctions}
    ${databankPaasFunctions}
    ${databankReplyFailureFunction}
    const config = ${JSON.stringify(config)};
    const before = industryRankingView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || before?.date !== config.compact) return null;
    if (before.state.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const token = databankCsrf();
    if (!token) return { failure: 'AUTH_UNVERIFIED' };
    const safe = csrfShield(token);
    if (!safeDatabankIdentity(safe) || !safe(config.date) || !safe(config.compact)) return { failure: 'AUTH_UNVERIFIED' };
    const response = await databankPaasPost('/ranking/clv/brand/industry', { ds: config.compact }, token);
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    const after = industryRankingView();
    if (!after || after.date !== config.compact || after.owner !== before.owner || after.slider !== before.slider ||
        after.state !== before.state) return null;
    if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
    if (!response.ok || reply?.errCode !== 0) return null;
    const rows = reply.data;
    if (after.state.loading || !Array.isArray(rows)) return null;
    if (rows.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const slides = after.slider.querySelectorAll('.slick-track > .slick-slide:not(.slick-cloned)');
    if (rows.length !== after.state.data.length || rows.length !== slides.length) return null;
    const picked = [];
    for (const [index, row] of rows.entries()) {
      const native = after.state.data[index];
      if (own(row, 'name') !== own(native, 'name') || !Object.is(own(row, 'rank'), own(native, 'rank'))) return null;
      const inPage = index >= config.start && index < config.end;
      const label = rankingLabel(slides[index], after.slider, row, inPage);
      if (!label) return null;
      if (inPage) {
        const name = label.name.length <= 240 && safe(row.name) && safe(label.name) ? label.name : null;
        const rank = label.rank.length <= 48 && safe(row.rank) && safe(label.rank) ? label.rank : null;
        picked.push({ name, complete: name !== null && label.complete, rank });
      }
    }
    return { rows: picked, totalCount: rows.length };
  })()`, 'main', 180_000) as IndustryRankingSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return { date: reportDate, ...result };
}

const databankForecastWarnings = {
  consumer_assets_down: ['消费者资产数量较前日下降', 'custumerHb'],
  predicted_asset_value_down: ['消费者资产预测价值较前日下降', 'custumerClvHb'],
} as const;

type ForecastIndustry = { id: string | null; name: string | null };
type ForecastSnapshot = {
  rows: ForecastIndustry[];
  totalCount: number;
  selected: ForecastIndustry | null;
  sheet: 'initializing' | 'bridge_ready';
  warnings: {
    status: 'not_shown' | 'verified' | 'unrecognized' | 'permission_denied';
    items: (keyof typeof databankForecastWarnings)[];
  };
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_RESULT_TOO_LARGE' };

const forecastContextFunctions = String.raw`
  ${assetOverviewFunctions}
  const forecastSheet = '21842';
  const warningFields = ${JSON.stringify(databankForecastWarnings)};
  function forecastEngine(modal) {
    const containers = modal.querySelectorAll('.insight-engine-container');
    if (containers.length !== 1 || !overviewNode(containers[0])) return null;
    const frames = containers[0].querySelectorAll(':scope > iframe[title="21842"]');
    const frame = frames[0];
    const engine = componentInstance(containers[0]);
    const props = own(engine, 'props');
    const loaded = own(engine, 'inited');
    if (frames.length !== 1 || !frame.hasAttribute('src') || own(engine, 'frame') !== frame ||
        String(props?.sheetId) !== forecastSheet || String(props.appId) !== '6' || typeof loaded !== 'boolean') return null;
    const domain = window.baseConfig?.nextBi?.url;
    if (typeof domain !== 'string' || typeof props.domain !== 'string' || domain !== props.domain) return null;
    let target, expected;
    try {
      target = new URL(frame.src);
      expected = new URL(domain.replace(/\/$/, '') + '/report.htm', location.origin);
    } catch { return null; }
    const details = target.searchParams;
    if (target.protocol !== 'https:' || target.username || target.password || target.origin !== expected.origin ||
        target.pathname !== expected.pathname || target.hash || details.getAll('appId').join(',') !== '6' ||
        details.getAll('sheetId').join(',') !== forecastSheet || details.getAll('uuid').join(',') !== String(engine.uuid) ||
        !/^\d+$/.test(String(engine.uuid))) return null;
    const scope = Object.create(null);
    const selections = props.selections;
    if (!Array.isArray(selections) || selections.length < 3 || selections.length > 4) return null;
    for (const entry of selections) {
      const key = own(entry, 'dimensionName');
      const limits = own(entry, 'restrictList');
      if (!['ds', 'brandId', 'industryLv2Id', 'env'].includes(key) || Object.hasOwn(scope, key) ||
          !Array.isArray(limits) || limits.length !== 1 || limits[0]?.hide !== 1 || limits[0].oper !== 'eq') return null;
      scope[key] = own(limits[0], 'value');
    }
    if (!['ds', 'brandId', 'industryLv2Id'].every(key => Object.hasOwn(scope, key)) ||
        (Object.hasOwn(scope, 'env') && scope.env !== '//' + location.host)) return null;
    const brand = brandId(scope.brandId);
    const industryId = scope.industryLv2Id;
    if (!brand || brand !== brandId(window.baseConfig?.currentBrandId) ||
        (industryId != null && !brandId(industryId))) return null;
    return { engine, frame, source: frame.src, date: compactDate(scope.ds), rawDate: scope.ds, industryId, brand, loaded };
  }
  function filterTitle(node, label) {
    return [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE &&
      clean(child.textContent, 10).replace(/:$/, '：') === label);
  }
  function industryLabels(control) {
    const values = new Set();
    const text = visibleText(control, 240).replace(/^行业[：:]\s*/, '').trim();
    if (text) values.add(text);
    for (const node of control.querySelectorAll('input,[title],select')) {
      if (!overviewNode(node)) continue;
      const value = node.matches('select') ? node.selectedOptions[0]?.textContent :
        node.matches('input') ? node.value : node.getAttribute('title');
      if (value) values.add(clean(value, 241));
    }
    return [...values];
  }
  function forecastChoices(control, selected) {
    const selects = [...control.querySelectorAll('select')].filter(overviewNode);
    let options, project;
    if (selects.length) {
      if (selects.length !== 1 || selects[0].disabled || (selects[0].value || null) !== brandId(selected)) return null;
      options = selects[0].options;
      project = option => ({ id: option.disabled || option.hidden ? null : brandId(option.value), name: option.textContent });
    } else {
      const widgets = [...control.querySelectorAll('.dt-oui-select')].filter(overviewNode);
      if (widgets.length !== 1) return null;
      let props;
      for (let fiber = componentFiber(widgets[0]), depth = 0;
        fiber && fiber.stateNode !== control && depth < 24; fiber = fiber.return, depth++) {
        const instance = fiber.stateNode;
        const candidate = own(instance, 'props');
        if (typeof instance?.render === 'function' && candidate?.prefixCls === 'dt-oui-select' &&
            Array.isArray(candidate.children)) {
          props = candidate;
          break;
        }
      }
      if (!props || props.disabled === true || !Object.is(props.value, selected)) return null;
      options = props.children;
      project = option => {
        const entry = own(option, 'props');
        return { id: entry?.disabled || entry?.hidden ? null : brandId(own(entry, 'value')), name: own(entry, 'children') };
      };
    }
    if (options.length > 4096) return { tooLarge: true };
    const rows = Array.from(options, project);
    return rows.every(row => row.id && typeof row.name === 'string') ? { rows } : null;
  }
  function forecastWarnings(modal) {
    const panels = [...modal.querySelectorAll('.intelligence-tips')].filter(overviewNode);
    if (!panels.length) return [];
    if (panels.length !== 1) return null;
    const labels = [...panels[0].querySelectorAll('.content .reason')].filter(overviewNode).map(node => visibleText(node));
    const items = labels.map(label => Object.keys(warningFields).find(key => warningFields[key][0] === label));
    return items.length > 0 && items.every(Boolean) && new Set(items).size === items.length ? items : null;
  }
  function forecastView() {
    const root = document.querySelectorAll('#assert-overview-container');
    if (root.length !== 1 || root[0].querySelectorAll('[data-glog-id="consumer-asset-predict-rank-btn"]').length !== 1) return null;
    const modals = [...document.querySelectorAll('.consumer-asset-predict-container')].filter(overviewNode);
    if (modals.length !== 1 || !modals[0].closest('[role="dialog"]')) return null;
    const modal = modals[0];
    const title = [...modal.querySelectorAll('span')].filter(node =>
      !node.childElementCount && visibleText(node) === '消费者资产价值预测');
    const sheetTitles = [...modal.querySelectorAll('.sub-title')].filter(node => visibleText(node) === '消费者近30天价值预测');
    const controls = [...modal.querySelectorAll('.title-select')].filter(overviewNode);
    const dates = controls.filter(node => filterTitle(node, '时间：'));
    const industries = controls.filter(node => filterTitle(node, '行业：'));
    if (title.length !== 1 || sheetTitles.length !== 1 || dates.length !== 1 || industries.length !== 1) return null;
    const inputs = [...dates[0].querySelectorAll('input')].filter(overviewNode);
    if (inputs.length !== 1) return null;
    const engine = forecastEngine(modal);
    if (!engine || !/^\d{8}$/.test(engine.date) || engine.date !== compactDate(inputs[0].value)) return null;
    const choices = forecastChoices(industries[0], engine.industryId);
    if (!choices) return null;
    return { ...engine, modal, choices, labels: industryLabels(industries[0]), warnings: forecastWarnings(modal) };
  }
`;

export async function readDatabankForecastContext(
  page: PageProbe,
  pagination: { page: number; page_size: number },
  validateDate: (date: string) => string | undefined,
) {
  const date = await evaluateUntilVerification(page, String.raw`(() => {
    ${forecastContextFunctions}
    return forecastView()?.date ?? null;
  })()`, 'main');
  const reportDate = typeof date === 'string' && validateDate(date);
  if (!reportDate) return null;
  const start = (pagination.page - 1) * pagination.page_size;
  const config = { date: reportDate, compact: reportDate.replaceAll('-', ''), start, end: start + pagination.page_size };
  const snapshot = await evaluateUntilVerification(page, String.raw`(async () => {
    ${forecastContextFunctions}
    ${databankPaasFunctions}
    ${databankReplyFailureFunction}
    const config = ${JSON.stringify(config)};
    // Finish before the CDP deadline so a slow hint cannot discard the verified directory.
    const deadline = performance.now() + ${REQUEST_TIMEOUT - 1_000};
    const before = forecastView();
    if (location.origin !== ${JSON.stringify(databankOrigin)} || before?.date !== config.compact) return null;
    if (before.choices.tooLarge) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const token = databankCsrf();
    if (!token) return { failure: 'AUTH_UNVERIFIED' };
    const safe = csrfShield(token);
    if (!safeDatabankIdentity(safe) || ![config.date, before.rawDate, before.industryId].every(safe)) {
      return { failure: 'AUTH_UNVERIFIED' };
    }
    function agrees(current) {
      return current && current.modal === before.modal && current.engine === before.engine &&
        current.frame === before.frame && current.source === before.source && current.date === before.date &&
        Object.is(current.rawDate, before.rawDate) && current.brand === before.brand &&
        Object.is(current.industryId, before.industryId) &&
        JSON.stringify(current.choices) === JSON.stringify(before.choices) &&
        JSON.stringify(current.labels) === JSON.stringify(before.labels);
    }
    async function load(path, params) {
      if (!agrees(forecastView())) return { changed: true };
      if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) return { unavailable: true };
      let response, reply;
      try {
        response = await databankPaasPost(path, params, token, AbortSignal.timeout(remaining));
        reply = await databankReadReply(response);
      } catch { /* A failed optional hint response does not invalidate the verified industry directory. */ }
      const failure = response && databankReadFailure(response, reply);
      if (failure) return { failure };
      if (!agrees(forecastView())) return { changed: true };
      if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
      if (!response?.ok || reply?.errCode !== 0) return { unavailable: true };
      return { data: reply.data };
    }
    const response = await load('/ranking/clv/dim/query', { ds: before.rawDate });
    if (response.failure) return { failure: response.failure };
    if (!Array.isArray(response.data)) return null;
    if (response.data.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const directory = new Map();
    for (const row of response.data) {
      const raw = own(row, 'id');
      const id = brandId(raw);
      const name = own(row, 'name');
      if (!id || directory.has(id) || typeof name !== 'string' || !name.trim()) return null;
      directory.set(id, { id, name, raw });
    }
    const choices = before.choices.rows;
    if (choices.length !== directory.size || [...directory.values()].some((row, index) =>
        choices[index].id !== row.id || choices[index].name !== row.name)) return null;
    const selected = directory.get(brandId(before.industryId));
    if ((directory.size && (!selected || !Object.is(selected.raw, before.industryId) ||
         !before.labels.includes(clean(selected.name, 241)))) ||
        (!directory.size && before.industryId != null)) return null;
    const sanitize = item => ({
      id: safe(item.id) ? item.id : null,
      name: item.name.length <= 240 && safe(item.name) ? item.name : null,
    });
    const hintView = forecastView();
    if (!agrees(hintView)) return null;
    const shownWarnings = hintView.warnings;
    let warnings = { status: 'unrecognized', items: [] };
    if (selected && shownWarnings?.length) {
      const detail = await load('/ranking/clv/data/query', { ds: before.rawDate, industryLv2Id: selected.raw });
      if (detail.changed) return null;
      if (detail.failure && detail.failure !== 'PERMISSION_DENIED') return { failure: detail.failure };
      warnings = { status: detail.failure ? 'permission_denied' : 'unrecognized', items: [] };
      if (Array.isArray(detail.data) && detail.data[0] && typeof detail.data[0] === 'object') {
        const matched = Object.keys(warningFields).filter(key => {
          const value = decimalValue(own(detail.data[0], warningFields[key][1]));
          return value !== null && value < 0;
        });
        if (matched.length === shownWarnings.length && matched.every(item => shownWarnings.includes(item))) {
          warnings = { status: 'verified', items: shownWarnings };
        }
      }
    }
    const after = forecastView();
    if (!agrees(after)) return null;
    if (after.warnings?.length === 0) {
      warnings = { status: 'not_shown', items: [] };
    } else if (JSON.stringify(after.warnings) !== JSON.stringify(shownWarnings)) {
      warnings = { status: 'unrecognized', items: [] };
    }
    return {
      totalCount: directory.size, rows: [...directory.values()].slice(config.start, config.end).map(sanitize),
      selected: selected ? sanitize(selected) : null, warnings,
      sheet: after.loaded ? 'bridge_ready' : 'initializing',
    };
  })()`, 'main', 180_000) as ForecastSnapshot | null;
  if (!snapshot) return null;
  if ('failure' in snapshot) throw new CdpPageError(snapshot.failure);
  if (!Array.isArray(snapshot.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return { date: reportDate, ...snapshot };
}

export const databankJourneyStages = {
  1010: ['awareness', '认知'],
  1020: ['interest', '兴趣'],
  1030: ['purchase', '购买'],
  1040: ['loyalty', '忠诚'],
} as const;

type JourneyStage = keyof typeof databankJourneyStages;
type JourneyPoint = {
  date: string;
  available: boolean;
  total: string | null;
  added: string | null;
  decreased: string | null;
  active: string | null;
};
type JourneySnapshot = {
  reportDate: string;
  categoryId: string | null;
  categoryName: string;
  stage: JourneyStage;
  points: JourneyPoint[];
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
    'PAGE_RESULT_TOO_LARGE' | 'PAGE_READ_FAILED' };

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

const databankExactCountFunction = String.raw`
  function exactCount(raw) {
    if (typeof raw !== 'string' || raw.length > 48) return null;
    const text = raw.trim();
    const match = /^\+?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
    if (!match) return null;
    const [, whole, fraction = '', exponent = '0'] = match;
    const digits = (whole + fraction).replace(/^0+/, '');
    const scale = Number(exponent) - fraction.length;
    // Check the original decimal before Number can lose a fractional part or underflow to zero.
    if (digits && (!Number.isSafeInteger(scale) ||
        (scale < 0 && (-scale >= digits.length || /[1-9]/.test(digits.slice(scale)))))) return null;
    return Number.isSafeInteger(Number(text)) ? raw : null;
  }
`;

const journeyTrendExpression = String.raw`(async () => {
  ${assetOverviewFunctions}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankCalendarFunctions}
  const stages = ${JSON.stringify(databankJourneyStages)};
  const route = '#/fullLinkDistribution';
  function filters(owner) {
    const state = own(own(owner, 'props'), 'fldState');
    const reportDate = calendarDay(own(state, 'selectDate'));
    const category = own(state, 'cateId');
    const categoryKey = own(category, 'cateId');
    const categoryName = own(category, 'name');
    const stage = own(own(state, 'switchSelect'), 'key');
    if (!reportDate || (!brandId(categoryKey) && categoryKey !== '-1') ||
        typeof categoryName !== 'string' || !categoryName.trim() || categoryName.length > 240 ||
        !Number.isInteger(stage) || !Object.hasOwn(stages, stage) || own(state.switchSelect, 'name') !== stages[stage][1]) return null;
    return { reportDate, categoryKey, categoryName, stage };
  }
  function plottedTrend(host, stage, size) {
    const plot = componentInstance(host);
    if (own(plot, 'chart') !== host) return null;
    const chart = window['databank-vendors']?.echarts?.getInstanceByDom?.(host);
    if (chart?.getDom?.() !== host || chart.isDisposed?.()) return null;
    const option = chart.getOption?.();
    const name = '"' + stages[stage][1] + '"';
    if (option?.title?.length !== 1 || own(option.title[0], 'text') !== name + '消费者变化趋势' ||
        option.xAxis?.length !== 1) return null;
    const expected = { total: name + '消费者总量', added: '当天新增', decreased: '当天减少' };
    if (stage === 1030) expected.active = '活跃"购买"消费者';
    const dates = own(option.xAxis[0], 'data');
    const series = own(option, 'series');
    if (!Array.isArray(dates) || dates.length !== size || !Array.isArray(series) ||
        series.length !== Object.keys(expected).length) return null;
    const values = Object.create(null);
    for (const [key, label] of Object.entries(expected)) {
      const matching = series.filter(item => own(item, 'name') === label && own(item, 'type') === 'line');
      const data = own(matching[0], 'data');
      if (matching.length !== 1 || !Array.isArray(data) || data.length !== size) return null;
      values[key] = data;
    }
    return { host, dates, values };
  }
  function journeyView() {
    if (location.hash.split('?', 1)[0].replace(/\/$/, '') !== route) return null;
    const roots = [...document.querySelectorAll('.fullLinkDistributionContainer___18zzX')].filter(overviewNode);
    if (roots.length !== 1) return null;
    const root = roots[0];
    const lines = [...root.querySelectorAll('.chartContainer___3ulk2 > div > .lineGrounpTrend___2zRJ_')].filter(overviewNode);
    if (lines.length !== 1) return null;
    const line = lines[0];
    const owner = componentInstance(root);
    const chart = componentInstance(line.parentElement);
    const applied = filters(owner);
    if (!applied || JSON.stringify(filters(chart)) !== JSON.stringify(applied)) return null;
    const brand = brandId(window.baseConfig?.currentBrandId);
    const calendar = [...root.parentElement.querySelectorAll('input[data-glog-id="topTimeBar-datePicker"]')].filter(overviewNode);
    if (!brand || calendar.length !== 1 || calendarDay(calendar[0].value) !== applied.reportDate) return null;
    const trend = own(own(own(chart, 'props'), 'crowdTrendState'), 'crowTrendInfo');
    const points = own(trend, 'items');
    if (own(trend, 'loading') !== false || !Array.isArray(points)) return null;
    const cards = [...root.querySelectorAll('.tabOverview___1j-t6 .activeLi___3yt27 > .item___3nUWd')].filter(overviewNode);
    const contents = [...line.children].filter(overviewNode);
    if (contents.length !== 1) return null;
    const content = contents[0];
    const noData = content.matches('.noData___3ZlyK') && visibleText(content) === '暂无数据';
    if (cards.length > 1 || (cards[0] && cards[0].getAttribute('data-glog-id') !== stages[applied.stage][1]) ||
        (points.length ? !cards.length || noData : !noData)) return null;
    const drawn = points.length ? plottedTrend(content, applied.stage, points.length) : null;
    if (points.length && !drawn) return null;
    return { line, chart, owner, brand, applied, points, drawn };
  }
  function countSource(raw, signed = false) {
    const count = decimalValue(raw);
    return Number.isSafeInteger(count) && (signed || count >= 0) && String(raw).length <= 48 ? String(raw) : null;
  }
  function stageRow(row, stage) {
    const status = own(row, 'statusId');
    return status === stage || status === String(stage);
  }
  function project(row, available, date, stage, displayed) {
    return {
      date, available,
      total: available ? countSource(own(row, displayed ? 'value' : 'uv')) : null,
      added: available ? countSource(own(row, 'addUv')) : null,
      decreased: available ? countSource(own(row, 'subUv'), true) : null,
      active: available && stage === 1030 ? countSource(own(row, 'activeUv')) : null,
    };
  }
  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = journeyView();
  if (!before) return null;
  if (before.points.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  const { reportDate, stage, categoryKey, categoryName } = before.applied;
  const query = { path: '/datatable/fulllink/trend', thedate: reportDate.replaceAll('-', ''), statusId: String(stage) };
  if (categoryKey !== '-1') query.cateId = String(categoryKey);
  const response = await assetGet(query);
  const reply = await databankReadReply(response);
  const failure = databankReadFailure(response, reply);
  if (failure) return { failure };
  const after = journeyView();
  if (!after || after.line !== before.line || after.chart !== before.chart || after.owner !== before.owner ||
      after.drawn?.host !== before.drawn?.host || after.brand !== before.brand ||
      JSON.stringify(after.applied) !== JSON.stringify(before.applied)) return null;
  if (!response.ok || (reply?.errCode !== 0 && reply?.errCode !== '0')) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  const rows = reply.data == null && !after.points.length ? [] : reply.data;
  if (!Array.isArray(rows)) return { failure: 'PAGE_READ_FAILED' };
  if (rows.length > 4096 || after.points.length > 4096) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  if (rows.length !== after.points.length) return null;
  const points = [];
  const dates = new Set();
  for (const [index, row] of rows.entries()) {
    const shown = after.points[index];
    const date = calendarDay(own(row, 'thedate'));
    const flag = own(row, 'available');
    if (!date || date > reportDate || dates.has(date) || date !== calendarDay(own(shown, 'x')) ||
        date !== calendarDay(after.drawn.dates[index]) ||
        !stageRow(row, stage) || !stageRow(shown, stage) || ![true, false, 1, 0].includes(flag)) return null;
    const available = flag === true || flag === 1;
    const point = project(row, available, date, stage, false);
    const displayed = project(shown, true, date, stage, true);
    if (['total', 'added', 'decreased', 'active'].some(key => {
      const fromApi = decimalValue(point[key]);
      const drawn = own(after.drawn.values[key]?.[index], 'value');
      return fromApi !== decimalValue(displayed[key]) || fromApi !== decimalValue(drawn);
    })) return null;
    dates.add(date);
    points.push(point);
  }
  return { reportDate, categoryName, categoryId: brandId(categoryKey), stage, points };
})()`;

export async function readDatabankJourneyTrend(page: PageProbe) {
  const result = await evaluateUntilVerification(page, journeyTrendExpression, 'main', 2_000_000) as JourneySnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.points)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

type AssetFlowStage = (typeof databankJourneyStages)[JourneyStage][0];
type AssetFlowScope = {
  startDate: string;
  endDate: string;
  categoryId: string | null;
  categoryName: string;
};
type AssetFlowFailure = { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' |
  'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };
type AssetFlowSnapshot = AssetFlowScope & {
  cohorts: Array<{ stage: AssetFlowStage; initial: string | null; final: string | null }>;
} | AssetFlowFailure;

const assetFlowFunctions = String.raw`
  ${assetOverviewFunctions}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankCalendarFunctions}
  ${databankExactCountFunction}
  const phases = Object.values(${JSON.stringify(databankJourneyStages)}).map(([stage, name]) =>
    ({ stage, name, key: stage === 'awareness' ? 'aware' : stage === 'loyalty' ? 'loyal' : stage }));

  function flowDates(props) {
    const dates = own(props, 'pageDate');
    return [localDay(own(dates, 'startDate')), localDay(own(dates, 'endDate'))];
  }
  function matchingAncestor(node, boundary, matches) {
    for (let fiber = componentFiber(node), depth = 0; fiber && fiber.stateNode !== boundary && depth < 32;
      fiber = fiber.return, depth++) {
      const instance = fiber.stateNode;
      if (typeof instance?.render === 'function' && matches(instance)) return instance;
    }
    return null;
  }
  function displayedDate(root, key) {
    const fields = [...root.querySelectorAll('input[data-glog-id="' + key + '"]')].filter(overviewNode);
    return fields.length === 1 ? calendarDay(fields[0].value) : null;
  }
  function flowCategory(root, pageProps) {
    const category = own(pageProps, 'selectedCategoryData');
    const key = own(category, 'id');
    const name = own(category, 'name');
    if ((!brandId(key) && key !== '-1') || typeof name !== 'string' || !name.trim() || name.length > 240) return null;
    const widgets = [...root.querySelectorAll('.secondCategory___1a4tL .dt-oui-select')].filter(overviewNode);
    if (widgets.length !== 1) return null;
    const widget = widgets[0];
    const select = matchingAncestor(widget, root, instance => own(instance.props, 'prefixCls') === 'dt-oui-select' &&
      Array.isArray(own(instance.props, 'children')));
    const props = own(select, 'props');
    if (own(props, 'value') !== String(key)) return null;
    const options = props.children.filter(option => {
      const optionProps = own(option, 'props');
      const value = own(optionProps, 'value');
      return (typeof value === 'string' || typeof value === 'number') && String(value) === String(key);
    });
    if (options.length !== 1 || own(options[0].props, 'children') !== name || own(options[0].props, 'disabled')) return null;
    const selected = [...widget.querySelectorAll('.dt-oui-select-selection-item')].filter(overviewNode);
    if (selected.length !== 1 || (visibleText(selected[0], 240) !== clean(name, 240) && selected[0].title !== name)) return null;
    return { key, name };
  }
  function cohortRecord(row, cat) {
    const name = own(row, 'name');
    const id = own(row, 'crowdId');
    const count = own(row, 'cnt');
    const phase = phases.find(item => item.name === name);
    if (!phase || own(row, 'cat') !== cat || !(typeof id === 'string' && /^\S{1,128}$/.test(id) ||
        Number.isSafeInteger(id) && id >= 0) || !(count == null ||
        typeof count === 'string' && count.length <= 48 || numberValue(count) !== null)) return null;
    return { key: phase.key, id, count: count ?? null };
  }
  function loadedCohorts(infoProps) {
    const source = own(infoProps, 'crowdData');
    const byPeriod = own(source, 'ary');
    const byName = own(source, 'mapName');
    const periods = [];
    for (const [index, side] of ['from', 'to'].entries()) {
      const rows = own(byPeriod, side);
      const group = own(byName, side);
      if (!Array.isArray(rows) || rows.length > phases.length || !group || typeof group !== 'object') return null;
      const cohorts = new Map();
      for (const row of rows) {
        const model = cohortRecord(row, index);
        if (!model || cohorts.has(model.key) || own(group, model.key) !== row ||
            !Object.is(own(row, 'value'), own(row, 'cnt'))) return null;
        cohorts.set(model.key, model);
      }
      if (phases.some(({ key }) => own(group, key) != null && !cohorts.has(key))) return null;
      periods.push(cohorts);
    }
    return periods;
  }
  function flowCards(box, compact, initial) {
    const panels = [...box.querySelectorAll('.pannel-left___1HmWB')].filter(overviewNode);
    if (panels.length !== phases.length) return null;
    const checked = new Map();
    for (const panel of panels) {
      const node = panel.parentElement;
      const data = own(own(componentInstance(node), 'props'), 'data');
      const phase = phases.find(item => item.key === own(data, 'key'));
      if (!phase || checked.has(phase.key)) return null;
      const row = initial.get(phase.key);
      const expectedName = row || compact ? phase.name : '--';
      const expectedCount = row ? row.count : compact ? null : '--';
      const cardValue = own(data, 'value') ?? null;
      const labels = panel.querySelectorAll(':scope > .pannel-left-name___YCQYj');
      const values = panel.querySelectorAll(':scope > .pannel-left-num___2I6_E');
      if (own(data, 'name') !== expectedName || !Object.is(cardValue, expectedCount) || labels.length !== 1 ||
          values.length !== 1 || visibleText(labels[0]) !== expectedName ||
          visibleText(values[0]) !== clean(cardValue ? cardValue.toLocaleString() : '--', 96)) return null;
      checked.set(phase.key, { node, data });
    }
    return checked;
  }
  function flowView() {
    if (location.hash.split('?', 1)[0].replace(/\/$/, '') !== '#/linkflow') return null;
    const roots = [...document.querySelectorAll('.link-flow-page___3rjgo')].filter(overviewNode);
    if (roots.length !== 1) return null;
    const root = roots[0];
    const boxes = [...root.querySelectorAll('.link-flow-content___FS151 .flowInfoBox___2ndHC')].filter(overviewNode);
    if (boxes.length !== 1) return null;
    const box = boxes[0];
    const page = componentInstance(root);
    const info = matchingAncestor(box, root, instance => own(instance.props, 'crowdData') && own(instance.props, 'flowData'));
    const pageProps = own(page, 'props');
    const infoProps = own(info, 'props');
    if (own(own(infoProps, 'isSystemBusy'), 'status') === true ||
        [...box.querySelectorAll('.retry-overlayer___1Bjka')].some(overviewNode)) return null;
    const [startDate, endDate] = flowDates(pageProps);
    const [infoStart, infoEnd] = flowDates(infoProps);
    const band = [...box.querySelectorAll('.pannel-time-wrapper___1JPNJ')].filter(overviewNode);
    const category = flowCategory(root, pageProps);
    const brand = brandId(window.baseConfig?.currentBrandId);
    if (!brand || !startDate || !endDate || startDate >= endDate || !category ||
        startDate !== infoStart || endDate !== infoEnd || band.length !== 2 ||
        displayedDate(root, 'topBar-startDatePicker') !== startDate || displayedDate(root, 'topBar-endDatePicker') !== endDate ||
        band.some(node => visibleText(node.querySelector(':scope > .pannel-time-left___1VsoD')) !== startDate ||
          visibleText(node.querySelector(':scope > .pannel-time-right___K3uvy')) !== endDate)) return null;
    const cohorts = loadedCohorts(infoProps);
    const compact = own(own(info, 'state'), 'isShowMore');
    if (!cohorts || typeof compact !== 'boolean') return null;
    const cards = flowCards(box, compact, cohorts[0]);
    if (!cards) return null;
    return { page, info, infoProps, box, brand, startDate, endDate, category, cohorts, compact, cards };
  }
  async function readFlowView() {
    if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
    const before = flowView();
    if (!before) return null;
    const { startDate, endDate, category } = before;
    const query = { path: '/databank/crowdFullLink/detail', beginTheDate: startDate.replaceAll('-', ''),
      endTheDate: endDate.replaceAll('-', '') };
    if (category.key !== '-1') query.cateId = String(category.key);
    const response = await assetGet(query);
    const exactCounts = new WeakMap();
    const reply = await databankReadReply(response, function (key, value, context) {
      if (key === 'cnt' && typeof value === 'number') exactCounts.set(this, context?.source);
      return value;
    });
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    const view = flowView();
    if (!view || view.page !== before.page || view.info !== before.info || view.box !== before.box ||
        view.brand !== before.brand || view.startDate !== startDate || view.endDate !== endDate ||
        !Object.is(view.category.key, category.key) || view.category.name !== category.name) return null;
    if (!response.ok || reply?.errCode !== 0 || !Array.isArray(reply.data)) return { failure: 'PAGE_READ_FAILED' };
    const [initial, final] = view.cohorts;
    if (reply.data.length !== initial.size + final.size || reply.data.length > phases.length * 2) return null;
    const verified = [new Map(), new Map()];
    for (const row of reply.data) {
      const cat = own(row, 'cat');
      if (cat !== 0 && cat !== 1) return null;
      const observed = cohortRecord(row, cat);
      if (!observed) return null;
      const loaded = view.cohorts[cat].get(observed.key);
      if (verified[cat].has(observed.key) || !loaded || !Object.is(observed.id, loaded.id) ||
          !Object.is(observed.count, loaded.count)) return null;
      const source = typeof observed.count === 'number' ? exactCounts.get(row) : observed.count;
      verified[cat].set(observed.key, exactCount(source));
    }
    return { view, verified, scope: { startDate, endDate, categoryId: brandId(category.key), categoryName: category.name } };
  }
`;

const assetFlowCohortExpression = String.raw`(async () => {
  ${assetFlowFunctions}
  const observed = await readFlowView();
  if (!observed || observed.failure) return observed;
  const { verified, scope } = observed;
  const cohorts = phases.filter(({ key }) => verified[0].has(key) || verified[1].has(key)).map(({ key, stage }) =>
    ({ stage, initial: verified[0].get(key) ?? null, final: verified[1].get(key) ?? null }));
  return { ...scope, cohorts };
})()`;

export async function readDatabankAssetFlowCohorts(page: PageProbe) {
  const result = await evaluateUntilVerification(page, assetFlowCohortExpression, 'main', 12_000) as AssetFlowSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.cohorts)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

type AssetFlowTransitions = AssetFlowScope & {
  mode: 'compact' | 'expanded';
  pending: AssetFlowStage[];
  rows: Array<{ from: AssetFlowStage; to: AssetFlowStage | 'loss'; count: string | null;
    rate: string | null; comparisonRate: string | null }>;
} | AssetFlowFailure;

const assetFlowTransitionsExpression = String.raw`(async () => {
  ${assetFlowFunctions}
  const nextStage = { aware: 'interest', interest: 'purchase', purchase: 'loyal', loyal: 'purchase' };

  function onlyChild(parent, selector) {
    const children = parent ? [...parent.querySelectorAll(':scope > ' + selector)].filter(overviewNode) : [];
    return children.length === 1 ? children[0] : null;
  }
  function sameCrowdId(source, current) {
    return current != null && (typeof source === 'string' || Number.isSafeInteger(source)) && String(source) === String(current);
  }
  function shownMetric(value, node, percentage = false) {
    if (!(value == null || typeof value === 'number' && Number.isFinite(value) ||
        typeof value === 'string' && value.length <= 48)) return null;
    const display = value ? percentage ? String(value) + '%' : value.toLocaleString() : '--';
    if (!node || visibleText(node, 64) !== clean(display, 64)) return null;
    const raw = value ? String(value) : null;
    if (!percentage) return { value: exactCount(raw) };
    const parts = raw && /^(\d+)(?:\.(\d+))?(?:e([+-]?\d{1,3}))?$/i.exec(raw.trim());
    if (!parts) return { value: null };
    const [, whole, fraction = '', exponent = '0'] = parts;
    const digits = (whole + fraction).replace(/^0+/, '');
    const integerDigits = digits.length + Number(exponent) - fraction.length;
    const valid = !digits || integerDigits < 3 || (integerDigits === 3 && /^10*$/.test(digits));
    return { value: valid ? raw : null };
  }
  function readTransitionRow(node, label, raw) {
    const wrap = onlyChild(node, '.pannel-right-content-wrapper___3NDvX');
    const content = onlyChild(wrap, '.pannel-right-content___68yeg');
    const name = content?.firstElementChild;
    if (!name || name.tagName !== 'DIV' || visibleText(name).replace(/\s/g, '') !== label) return null;
    const count = shownMetric(own(raw, 'toCnt'), onlyChild(content, '.pannel-right-content-num___1ekrQ'));
    const rateBoxes = [...content.querySelectorAll(':scope > .pannel-rate-wrapper___S5x5X')].filter(overviewNode);
    const rateLabel = box => visibleText(onlyChild(box, '.rate-label___16Uv9')).replace(/\s/g, '');
    if (rateBoxes.length !== 2 || rateLabel(rateBoxes[0]) !== '流转率' || rateLabel(rateBoxes[1]) !== '环比流转率') return null;
    const rate = shownMetric(own(raw, 'toCntPercent'), onlyChild(rateBoxes[0], '.rate-num___2plCL'), true);
    const comparison = shownMetric(own(raw, 'toChainCntPercent'), onlyChild(rateBoxes[1], '.rate-num___2plCL'), true);
    return count && rate && comparison ? { count: count.value, rate: rate.value, comparisonRate: comparison.value } : null;
  }

  const observed = await readFlowView();
  if (!observed || observed.failure) return observed;
  const { view, scope } = observed;
  const current = own(view.infoProps, 'flowData');
  const previous = own(view.infoProps, 'chainData');
  const [initial, final] = view.cohorts;
  const rows = [];
  const pending = [];
  for (const phase of phases) {
    const { node, data } = view.cards.get(phase.key);
    const panel = onlyChild(node, '.pannel-right____I4kc');
    const list = own(data, 'list');
    if (!panel || !Array.isArray(list) || list.length > phases.length + 1) return null;
    const visible = [...panel.querySelectorAll(':scope > .pannel-right-info___I6qrD')].filter(overviewNode);
    if (visible.length !== list.length) return null;
    const source = own(current, phase.key);
    if (!list.length) {
      const waiting = onlyChild(panel, '.wait-caculate-wrapper___bTj3V');
      if (source != null || visibleText(onlyChild(waiting, '.wait-caculate-tip___g75pZ')) !== '数据计算中...') return null;
      pending.push(phase.stage);
      continue;
    }
    if (onlyChild(panel, '.wait-caculate-wrapper___bTj3V') ||
        !sameCrowdId(own(source, 'fromCrowdId'), initial.get(phase.key)?.id)) return null;
    const targets = own(source, 'interCrowdInfo');
    if (!Array.isArray(targets) || targets.length > phases.length) return null;
    const targetIndexes = view.compact ? [targets.findIndex(row => own(row, 'key') === nextStage[phase.key])]
      : targets.map((_row, index) => index);
    if (list.length !== targetIndexes.length + (view.compact ? 0 : 1)) return null;
    const checked = new Set();
    const comparison = own(previous, phase.key);
    const comparableSource = sameCrowdId(own(comparison, 'fromCrowdId'), initial.get(phase.key)?.id);
    for (const [index, targetIndex] of targetIndexes.entries()) {
      const target = targets[targetIndex];
      if (!target || list[index] !== target) return null;
      const dest = phases.find(item => item.key === own(target, 'key'));
      const toId = own(target, 'toCrowdId');
      if (!dest || checked.has(dest.key) || !sameCrowdId(toId, final.get(dest.key)?.id)) return null;
      const label = phase.key === 'loyal' && dest.key === 'purchase' ? '回退购买' : dest.name;
      const row = readTransitionRow(visible[index], label, target);
      if (!row) return null;
      const prior = own(comparison, 'interCrowdInfo')?.[targetIndex];
      const priorId = own(prior, 'toCrowdId');
      if (!comparableSource || !sameCrowdId(priorId, toId) || !Object.is(own(prior, 'toCntPercent'), own(target, 'toChainCntPercent'))) {
        row.comparisonRate = null;
      }
      rows.push({ from: phase.stage, to: dest.stage, ...row });
      checked.add(dest.key);
    }
    if (!view.compact) {
      const loss = list.at(-1);
      if (own(loss, 'key') !== 'loss' || !Object.is(own(loss, 'toCnt'), own(source, 'runAwayCnt')) ||
          !Object.is(own(loss, 'toCntPercent'), own(source, 'runAwayCntPercent'))) return null;
      const row = readTransitionRow(visible.at(-1), '流失', loss);
      if (!row) return null;
      if (!comparableSource || !Object.is(own(loss, 'toChainCntPercent'), own(comparison, 'runAwayCntPercent'))) row.comparisonRate = null;
      rows.push({ from: phase.stage, to: 'loss', ...row });
    }
  }
  return { ...scope, mode: view.compact ? 'compact' : 'expanded', pending, rows };
})()`;

export async function readDatabankAssetFlowTransitions(page: PageProbe) {
  const result = await evaluateUntilVerification(page, assetFlowTransitionsExpression, 'main', 32_000) as AssetFlowTransitions | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows) || !Array.isArray(result.pending)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

type CampaignActivityType = 'marketing_platform' | 'live' | 'short_video';
type CampaignCrowdState = 'calculating' | 'ready' | 'failed' | 'insufficient_sample';
type LiveVideoReportLink = { id: string; createdDate: string | null };
type CampaignCrowdRow = {
  id: string;
  name: string | null;
  activity: CampaignActivityType | null;
  state: CampaignCrowdState | null;
  stateCode: number | null;
  countDisplay: string | null;
  createdDate: string | null;
  liveVideoReport?: LiveVideoReportLink;
};
type CampaignCrowdSnapshot = {
  page: number;
  total: number;
  keyword: string;
  rows: CampaignCrowdRow[];
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

export const databankCampaignPageSize = 10;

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
const databankLiveVideoReportFunctions = String.raw`
  ${databankTimestampDayFunction}
  function liveVideoReport(row) {
    const type = own(row, 'category2');
    const reports = own(row, 'crowdMarketingReports');
    if ((type !== 'LIVE' && type !== 'SHORT_VIDEO') || own(row, 'category3') === 'LIVE_SHORT_VIDEO_QUICK_TARGETING' ||
        !Array.isArray(reports) || reports.length > 256) return null;
    // The native list opens the first successful report of this type.
    const report = reports.find(item => own(item, 'reportType') === 'LIVE_VIDEO_REPORT' && own(item, 'reportStatus') === 'SUCCESS');
    const id = crowdIdentifier(own(report, 'reportId'));
    const created = own(report, 'reportCreateTime');
    if (!id) return null;
    const createdKey = created == null || (typeof created === 'number' && Number.isSafeInteger(created)) ||
      (typeof created === 'string' && created.length <= 64) ? String(created) : null;
    return { id, createdKey, createdDate: timestampDay(created) };
  }
`;

const campaignCrowdsExpression = String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankCrowdIdFunction}
  ${databankLiveVideoReportFunctions}
  const pageSize = ${databankCampaignPageSize};
  const headings = ['人群名称', '活动类型', '活动覆盖消费者', '状态', '创建时间'];
  const activities = new Map([
    ['MARKETING', ['marketing_platform', '营销平台']], ['MARKETING_PLATFORM', ['marketing_platform', '营销平台']],
    ['LIVE', ['live', '直播活动']], ['SHORT_VIDEO', ['short_video', '短视频']],
  ]);
  const statuses = new Map([[0, ['calculating', '计算中']], [1, ['failed', '失败']], [2, ['ready', '计算完成']], [5, ['ready', '计算完成']]]);

  function mountedText(node, limit = 240) {
    return node && hasVisibleStyle(node) && !hasUnmodelledClip(node) ? clean(node.textContent, limit + 1) : null;
  }
  function campaignRecord(row) {
    const id = crowdIdentifier(own(row, 'crowdId'));
    const name = own(row, 'crowdName');
    const activity = own(row, 'category2');
    const status = own(row, 'status');
    const error = own(row, 'crowdErrCode');
    const count = status === 0 || status === 1 ? null : own(row, 'count');
    const created = own(row, 'createTime');
    if (!id || typeof name !== 'string' || !name.trim() || name.length > 1024 ||
        !(status == null || Number.isSafeInteger(status) || typeof status === 'string' && status.length <= 64) ||
        !(count == null || numberValue(count) !== null || typeof count === 'string' && count.length <= 64) ||
        !(created == null || Number.isSafeInteger(created) || typeof created === 'string' && created.length <= 64)) return null;
    const statusInfo = status === 1 && [10001, 10000002, '10001', '10000002'].includes(error)
      ? ['insufficient_sample', '人数不足'] : statuses.get(status) ?? [null, String(status ?? '')];
    const activityInfo = activities.get(activity) ?? [null, ''];
    const countText = status === 0 || status === 1 ? '-' : countDisplay(count) ?? '';
    const createdDate = created ? localDay(new Date(created)) : null;
    if (created && !createdDate) return null;
    return { id, name, activity: activityInfo[0], activityLabel: activityInfo[1], state: statusInfo[0], stateLabel: statusInfo[1],
      stateCode: Number.isSafeInteger(status) ? status : null, countText, createdDate, report: liveVideoReport(row) };
  }
  function resolveTable(host) {
    const candidates = [...host.querySelectorAll('table')].filter(overviewNode);
    const tables = [];
    for (const table of candidates) {
      if (table.tHead?.rows.length !== 1 || table.tBodies.length !== 1) continue;
      const titles = Array.from(table.tHead.rows[0].cells, node => mountedText(node));
      if (headings.some(label => titles.filter(title => title === label).length !== 1)) continue;
      const reportColumn = titles.filter(title => title === '人群分析和应用').length === 1 ? titles.indexOf('人群分析和应用') : -1;
      tables.push({ table, columns: headings.map(label => titles.indexOf(label)), reportColumn, width: titles.length });
    }
    return tables.length === 1 ? tables[0] : null;
  }
  function tableMatches(surface, rows) {
    const body = surface.table.tBodies[0];
    const data = [...body.rows].filter(row => row.hasAttribute('data-row-key') && hasVisibleStyle(row));
    if (data.length !== rows.length) return false;
    if (!rows.length) {
      const placeholders = [...body.querySelectorAll('.dt-oui-table-placeholder')].filter(overviewNode);
      return placeholders.length === 1 && visibleText(placeholders[0]) === '暂无数据';
    }
    return rows.every((model, index) => {
      const row = data[index];
      if (row.getAttribute('data-row-key') !== model.id || row.cells.length !== surface.width) return false;
      const [name, activity, count, status, created] = surface.columns.map(column => row.cells[column]);
      const labels = [...name.querySelectorAll(':scope > div[title]')].filter(hasVisibleStyle);
      const state = model.state === 'failed' || model.state === 'insufficient_sample'
        ? status.querySelector('.fail___7Xicg') : status;
      return labels.length === 1 && labels[0].title === model.name && mountedText(labels[0], 1024) === clean(model.name, 1024) &&
        mountedText(activity) === model.activityLabel && mountedText(count) === clean(model.countText, 64) &&
        mountedText(state) === model.stateLabel && mountedText(created) === (model.createdDate ?? '');
    });
  }
  function mountedReport(surface, row, index) {
    const host = [...surface.table.tBodies[0].rows].filter(item => item.hasAttribute('data-row-key') && hasVisibleStyle(item))[index];
    const cell = host?.cells[surface.reportColumn];
    if (!row.report || !cell) return undefined;
    const actions = [...cell.querySelectorAll('span.oprBtn___2HOae.enable___2skDP')].filter(node => mountedText(node) === '查看报告');
    if (actions.length !== 1 || typeof own(own(componentFiber(actions[0]), 'memoizedProps'), 'onClick') !== 'function') return undefined;
    return { id: row.report.id, createdDate: row.report.createdDate };
  }
  function campaignRows(source, page, total) {
    if (!Array.isArray(source) || !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(total) || total < 0 ||
        page > Math.max(1, Math.ceil(total / pageSize)) ||
        source.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize))) return null;
    const rows = source.map(campaignRecord);
    return rows.every(Boolean) && new Set(rows.map(row => row.id)).size === rows.length ? rows : null;
  }
  function campaignView() {
    const path = location.hash.split('?', 1)[0].replace(/\/$/, '');
    if (path !== '#/campaignDeposit' && path !== '#/customAnalysis') return null;
    const roots = [...document.querySelectorAll('.box-container.crowd-precipitation')].filter(overviewNode);
    if (roots.length !== 1) return null;
    const root = roots[0];
    const owner = componentInstance(root);
    const brand = brandId(window.baseConfig?.currentBrandId);
    const search = [...root.querySelectorAll('.search-container___1iAXQ input')].filter(overviewNode);
    const slots = [...root.querySelectorAll('.crowdPrecipitation-table___2SQk3 > .tablelist-container')].filter(overviewNode);
    if (!brand || search.length !== 1 || slots.length !== 1) return null;
    const host = slots[0];
    const props = own(componentInstance(host), 'props');
    const info = own(own(owner, 'props'), 'tableInfo');
    const source = own(info, 'crowds');
    const keyword = own(own(owner, 'state'), 'keyword') ?? '';
    const currentPage = own(info, 'currentPage');
    const total = own(info, 'totalCount');
    const pagination = own(props, 'pagination');
    if (typeof keyword !== 'string' || keyword.length > 240 ||
        own(info, 'loading') !== false || own(props, 'loading') !== false || own(props, 'dataSource') !== source ||
        own(props, 'rowKey') !== 'crowdId' || own(pagination, 'current') !== currentPage || own(pagination, 'total') !== total ||
        own(pagination, 'pageSize') !== pageSize) return null;
    // The native failure reducer clears results and leaves the previous page number intact.
    const missingOrOutOfRange = currentPage === undefined || (Number.isSafeInteger(currentPage) && currentPage > 1);
    const diagnostic = missingOrOutOfRange && total === 0 && Array.isArray(source) && source.length === 0;
    const page = diagnostic ? 1 : currentPage;
    const active = [...host.querySelectorAll('.dt-oui-pagination-item-active')].filter(overviewNode);
    if (active.length > 1 || (!diagnostic && ((active.length && visibleText(active[0]) !== String(page)) ||
        (total > pageSize && !active.length)))) return null;
    const table = resolveTable(host);
    const rows = campaignRows(source, page, total);
    return table && rows && tableMatches(table, rows)
      ? { root, owner, table: table.table, brand, keyword, page, currentPage, total, rows, diagnostic,
          mountedReports: rows.map((row, index) => mountedReport(table, row, index)) } : null;
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = campaignView();
  if (!before) return null;
  const { keyword, page } = before;
  const response = await assetGet({ path: '/crowd/marketing/list', page: String(page), pageSize: String(pageSize), keyword });
  const reply = await databankReadReply(response);
  const failure = databankReadFailure(response, reply);
  if (failure) return { failure };
  const after = campaignView();
  if (!after || after.root !== before.root || after.owner !== before.owner || after.table !== before.table ||
      after.brand !== before.brand || after.keyword !== keyword || after.currentPage !== before.currentPage ||
      after.diagnostic !== before.diagnostic || JSON.stringify(after.mountedReports) !== JSON.stringify(before.mountedReports)) return null;
  if (after.diagnostic) return null;
  if (!response.ok || (reply?.errCode !== 0 && reply?.errCode !== '0')) return { failure: 'PAGE_READ_FAILED' };
  const total = own(reply.data, 'total');
  if (own(reply.data, 'page') !== page || total !== after.total) return null;
  const rows = campaignRows(own(reply.data, 'list'), page, total);
  if (!rows || JSON.stringify(rows) !== JSON.stringify(after.rows)) return null;
  return { page, total, keyword, rows: rows.map((row, index) => ({ id: row.id, name: row.name.length <= 240 ? row.name : null,
    activity: row.activity, state: row.state, stateCode: row.stateCode, countDisplay: row.countText || null,
    createdDate: row.createdDate, liveVideoReport: after.mountedReports[index] })) };
})()`;

export async function readDatabankCampaignCrowds(page: PageProbe) {
  const result = await evaluateUntilVerification(page, campaignCrowdsExpression, 'main', 24_000) as CampaignCrowdSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

export const databankMarketingCohorts = [
  ['all_consumers', '全部消费者'], ['new_consumers', '新增消费者'], ['retained_consumers', '留存消费者'],
] as const;
type MarketingCohort = (typeof databankMarketingCohorts)[number][0];
type MarketingInsightSnapshot = {
  crowdId: string;
  displayedName: string | null;
  startDate: string;
  endDate: string;
  selected: MarketingCohort;
  cohorts: Array<{ cohort: MarketingCohort; count: string | null; latestDate: string | null; available: boolean }>;
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

const marketingInsightExpression = String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankCrowdIdFunction}
  ${databankExactCountFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  const cohorts = ${JSON.stringify(databankMarketingCohorts)};
  const permissionTitle = '该人群包中带有以下触点血缘，不可查看报告。';

  function cohortIndex(value) {
    return [0, 1, 2, '0', '1', '2'].includes(value) ? Number(value) : null;
  }
  function reportDay(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) ? localDay(new Date(value)) : null;
    if (typeof value !== 'string' || value.length > 40) return null;
    const day = calendarDay(value);
    if (day) return day;
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(value) ||
        !calendarDay(value.slice(0, 10))) return null;
    return localDay(new Date(value.replace(' ', 'T')));
  }
  function countValue(value) {
    return value == null || numberValue(value) !== null || typeof value === 'string' && value.length <= 48;
  }
  function compactText(node) {
    return visibleText(node).replace(/\s/g, '');
  }
  function renderedSelection(owner, brand, crowdId, selected) {
    const selections = own(owner, 'selectionList');
    if (!Array.isArray(selections) || selections.length > 20) return false;
    const expected = { brandId: brand, crowdId, customerType: String(selected) };
    return Object.entries(expected).every(([key, value]) => {
      const entries = selections.filter(selection => own(selection, 'dimensionName') === key);
      const restrictions = own(entries[0], 'restrictList');
      const selectedValue = own(restrictions?.[0], 'value');
      return entries.length === 1 && Array.isArray(restrictions) && restrictions.length === 1 &&
        own(restrictions[0], 'oper') === 'eq' && own(restrictions[0], 'hide') === 1 &&
        (typeof selectedValue === 'string' || typeof selectedValue === 'number') && String(selectedValue) === value;
    });
  }
  function routeCrowdId() {
    const hashPath = location.hash.split('?', 1)[0].replace(/\/$/, '');
    return crowdIdentifier(/^#\/marketingInsight\/([^/]+)$/.exec(hashPath)?.[1]);
  }
  function touchDenialView(crowdId) {
    if (routeCrowdId() !== crowdId || document.querySelector('.marketing-insight___1cd7P')) return null;
    const brand = brandId(window.baseConfig?.currentBrandId);
    if (!brand) return null;
    // The independently mounted error dialog can be dismissed or survive a
    // route change. Find the guard in the committed application tree instead.
    const mount = document.getElementById('content_container');
    const current = own(own(own(mount, '_reactRootContainer'), '_internalRoot'), 'current');
    if (!current) return null;
    const pending = [current];
    let match;
    for (let scanned = 0; pending.length && scanned < 4096; scanned++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      if (fiber.child) pending.push(fiber.child);
      const guard = fiber.stateNode;
      const props = own(guard, 'props');
      if (typeof guard?.check === 'function' && own(props, 'checkOnMount') === true &&
          own(props, 'operation') === 'REPORT' && own(props, 'noPermissionTitle') === permissionTitle &&
          crowdIdentifier(own(props, 'crowdId')) === crowdId && own(own(guard, 'state'), 'checkStatus') === 'denied') {
        if (match) return null;
        match = guard;
      }
    }
    return match && pending.length === 0 ? { guard: match, brand } : null;
  }
  async function checkTouchPermission(crowdId) {
    try {
      const response = await databankGet(${JSON.stringify(databankPaasPath)},
        { path: '/api/v1/crowd/touchCheck', crowdId, operation: 'REPORT' });
      const reply = await databankReadReply(response);
      const failure = databankReadFailure(response, reply);
      if (failure) return { failure };
      if (!response.ok) return null;
      const code = own(reply, 'errCode');
      if (code === 0) return { allowed: true };
      const touches = own(reply, 'data');
      return Number.isSafeInteger(code) && code !== 0 && Array.isArray(touches) && touches.length > 0 &&
        touches.every(touch => typeof touch === 'string' && touch.trim()) ? { failure: 'PERMISSION_DENIED' } : null;
    } catch {
      return null;
    }
  }
  function insightView(crowdId, roots) {
    if (!crowdId || roots.length !== 1) return null;
    const root = roots[0];
    const owner = componentInstance(root);
    const state = own(owner, 'state');
    const selected = cohortIndex(own(state, 'customerType'));
    const brand = brandId(window.baseConfig?.currentBrandId);
    if (!brand || crowdIdentifier(own(own(own(owner, 'props'), 'params'), 'crowdId')) !== crowdId ||
        own(state, 'loadingData') !== false || selected === null || !renderedSelection(owner, brand, crowdId, selected)) return null;
    const top = root.querySelectorAll('.marketingInsight-topBar___1cA-G');
    const names = top[0]?.querySelectorAll('.text__ellipsis___3bGnq[title]');
    if (top.length !== 1 || !overviewNode(top[0]) || names.length !== 1 || !overviewNode(names[0])) return null;
    const name = names[0].title;
    if (clean(name, 1025) !== clean(names[0].textContent, 1025)) return null;
    const displayedName = name !== 'undefined' && name.trim() && name.length <= 240 ? name : null;
    const dateLabels = top[0].querySelectorAll('.secondaryText___3HH86 > .textLabel___2fxiP');
    const shells = root.querySelectorAll('.nextBiContainer___1SKW5');
    const tabs = [...(shells[0]?.querySelectorAll('[role="tab"]') ?? [])].filter(overviewNode);
    if (dateLabels.length !== 2 || !/^活动时间[：:]$/.test(compactText(dateLabels[0])) || shells.length !== 1 ||
        tabs.length !== cohorts.length || tabs.filter(tab => tab.getAttribute('aria-selected') === 'true').length !== 1 ||
        tabs[selected].getAttribute('aria-selected') !== 'true') return null;
    const startDate = calendarDay(own(state, 'startDate'));
    const endDate = calendarDay(own(state, 'endDate'));
    const info = own(state, 'customerInfoObj');
    const list = own(state, 'list');
    if (!Array.isArray(list) || list.length !== cohorts.length || !info || typeof info !== 'object') return null;
    const context = { root, owner, brand, crowdId, displayedName, selected };
    // A failed native load still mounts the cohort tabs and leaves the report context empty.
    if (!startDate || !endDate) {
      return Object.keys(info).length === 0 ? { ...context, report: null } : null;
    }
    if (startDate > endDate || compactText(dateLabels[1]) !== startDate + '至' + endDate) return null;
    const rows = [];
    for (const [index, [cohort, label]] of cohorts.entries()) {
      const entry = own(info, String(index));
      const options = list[index];
      const total = own(entry, 'total');
      const disabled = own(options, 'disabled');
      const labels = [...tabs[index].querySelectorAll('.radioLabel___2jO3u')].filter(overviewNode);
      const disabledTab = tabs[index].getAttribute('aria-disabled') === 'true' ||
        !!tabs[index].closest('.dt-oui-tabs-tab-disabled');
      if (!entry || !countValue(total) || typeof disabled !== 'boolean' || disabled !== disabledTab ||
          (index === selected && disabled) || (index === 0 && disabled) || cohortIndex(own(options, 'value')) !== index ||
          own(options, 'text') !== label || labels.length !== 1) return null;
      const expected = total ? label + '（共' + countDisplay(total) + '人）' : label;
      if (compactText(labels[0]) !== expected.replace(/\s/g, '')) return null;
      rows.push({ cohort, total, latestDate: reportDay(own(entry, 'endDate')), available: !disabled });
    }
    return { ...context, report: { startDate, endDate, rows } };
  }
  function sameInsightView(before, after) {
    return after && after.root === before.root && after.owner === before.owner && after.crowdId === before.crowdId &&
      after.brand === before.brand && after.selected === before.selected && after.displayedName === before.displayedName &&
      JSON.stringify(after.report) === JSON.stringify(before.report);
  }
  async function load(exchange, params, exactSums) {
    try {
      const response = await databankGet(exchange, params);
      const reply = await databankReadReply(response, exactSums ? function (key, value, context) {
        if (key === 'sum' && typeof value === 'number') exactSums.set(this, context?.source);
        return value;
      } : undefined);
      const failure = databankReadFailure(response, reply);
      if (failure) return { failure };
      return response.ok && (reply?.errCode === 0 || reply?.errCode === '0')
        ? { data: reply.data } : { failure: 'PAGE_READ_FAILED' };
    } catch {
      return { failure: 'PAGE_READ_FAILED' };
    }
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const crowdId = routeCrowdId();
  if (!crowdId) return null;
  const initialRoots = document.querySelectorAll('.marketing-insight___1cd7P');
  if (!initialRoots.length) {
    const denial = touchDenialView(crowdId);
    if (!denial) return null;
    const permission = await checkTouchPermission(crowdId);
    if (permission?.failure === 'PLATFORM_VERIFICATION') return permission;
    const current = touchDenialView(crowdId);
    return permission?.failure && current && current.guard === denial.guard &&
      current.brand === denial.brand ? permission : null;
  }
  const before = insightView(crowdId, [...initialRoots].filter(overviewNode));
  if (!before) return null;
  // A guard may keep its previous state on navigation even as both its props
  // and the mounted report refer to the new crowd. Check before requesting data.
  const permission = await checkTouchPermission(crowdId);
  const currentView = () => insightView(routeCrowdId(),
    [...document.querySelectorAll('.marketing-insight___1cd7P')].filter(overviewNode));
  if (permission?.failure === 'PLATFORM_VERIFICATION') return permission;
  if (!sameInsightView(before, currentView()) || !permission) return null;
  if (permission.failure) return permission;
  const exactSums = new WeakMap();
  const [activity, coverage, quota] = await Promise.all([
    load('/api/ecapi', { path: '/crowd/marketing/activityDate', crowdId }),
    load(${JSON.stringify(databankPaasPath)}, { path: '/crowd/marketing/report/customer/get', crowdId }, exactSums),
    load('/api/smartapi', { path: '/v1/smart/api/crowd/count/limit', crowdId, scenarioName: 'ANALYSIS' }),
  ]);
  const after = currentView();
  if (!sameInsightView(before, after)) return null;
  const blocked = [activity, coverage, quota].find(result => result.failure && result.failure !== 'PAGE_READ_FAILED');
  if (blocked) return blocked;
  if (!after.report) return null;
  if (activity.failure || coverage.failure || quota.failure) return { failure: 'PAGE_READ_FAILED' };
  const { startDate, endDate, rows } = after.report;
  const rawMinimum = Array.isArray(quota.data) ? own(quota.data[0], 'min') : null;
  const minimum = typeof rawMinimum === 'string' && exactCount(rawMinimum) !== null ? Number(rawMinimum) : rawMinimum;
  if (reportDay(own(activity.data, 'start')) !== startDate || reportDay(own(activity.data, 'end')) !== endDate ||
      !Array.isArray(coverage.data) || coverage.data.length !== cohorts.length ||
      !Number.isSafeInteger(minimum) || minimum < 0) return null;
  const results = new Map();
  for (const record of coverage.data) {
    const index = cohortIndex(own(record, 'type'));
    const total = own(record, 'sum');
    const latestDate = reportDay(String(own(record, 'endDate')));
    if (index === null || results.has(index) || !Object.is(rows[index].total, total) || rows[index].latestDate !== latestDate ||
        rows[index].available !== !(index !== 0 && total < minimum)) return null;
    const source = typeof total === 'number' ? exactSums.get(record) : total;
    results.set(index, exactCount(source));
  }
  return { crowdId: after.crowdId, displayedName: after.displayedName, startDate, endDate, selected: cohorts[after.selected][0],
    cohorts: rows.map(({ cohort, latestDate, available }, index) => ({ cohort, latestDate, available, count: results.get(index) })) };
})()`;

export async function readDatabankMarketingInsight(page: PageProbe) {
  const result = await evaluateUntilVerification(page, marketingInsightExpression, 'main', 12_000) as MarketingInsightSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.cohorts)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

type CampaignSourceConfig = {
  name: string;
  startDate: string;
  endDate: string;
  sourceScope: 'all' | 'selected';
  sourceIds: string[];
};
export const databankCampaignMarketingRuleLimit = 100;
export const databankCampaignTouchpointLimit = 50;
export const databankCampaignMarketingPageSize = 20;
type CampaignMarketingRule = {
  startDate: string;
  endDate: string;
  touchpointLevels: Array<Array<{ id: string; name: string | null }>>;
};
type CampaignSourceSnapshot = (CampaignSourceConfig & { crowdId: string; type: 'live' | 'short_video' }) |
  { crowdId: string; name: string; type: 'marketing_platform'; marketingRules: CampaignMarketingRule[];
    ruleOffset: number; ruleTotal: number } |
  { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

const databankLiveVideoSourceFunctions = String.raw`
  const liveVideoTypes = {
    LIVE: { type: 'live', tab: 'zhibohuodong', form: 'LiveAction', field: 'live_feed_id', max: 10,
      rules: ['7730#|#cate_7340', '7659#|#cate_7341'] },
    SHORT_VIDEO: { type: 'short_video', tab: 'duanshipin', form: 'ShortVideo', field: 'feed', max: 50,
      rules: ['MICROVIDEO'] },
  };
  function campaignSourceId(value) {
    if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return null;
    const id = typeof value === 'number' ? String(value) : value;
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:#|+-]{0,127}$/.test(id) ? id : null;
  }
  function configuration(name, startDate, endDate, source, type) {
    if (typeof name !== 'string' || !name.trim() || name.length > 240 || !startDate || !endDate || startDate > endDate ||
        !Array.isArray(source) || !source.length || source.length > type.max) return null;
    if (source.length === 1 && source[0] === 'ALL') return { name, startDate, endDate, sourceScope: 'all', sourceIds: [] };
    const sourceIds = source.map(campaignSourceId);
    if (!sourceIds.every(Boolean) || sourceIds.includes('ALL') || new Set(sourceIds).size !== sourceIds.length) return null;
    return { name, startDate, endDate, sourceScope: 'selected', sourceIds };
  }
  function belongsToCampaign(data, crowdId) {
    const id = own(data, 'crowdId');
    return id === undefined || crowdIdentifier(id) === crowdId;
  }
  function savedFeedConfiguration(data, type, crowdId) {
    if (!belongsToCampaign(data, crowdId)) return null;
    const rules = own(data, 'list');
    if (!Array.isArray(rules) || rules.length !== type.rules.length) return null;
    const remaining = new Set(type.rules);
    const name = own(data, 'crowdName');
    let config;
    for (const rule of rules) {
      const level1 = own(rule, 'selectionLv1');
      const level2 = own(rule, 'selectionLv2');
      const details = own(rule, 'selectionLv3');
      if (own(rule, 'op') !== 'UNION' || !Array.isArray(level1) || level1.length !== 2 ||
          level1[0] !== 'FIELD' || level1[1] !== 'LIVE_SHORT_VIDEO' || !Array.isArray(level2) || level2.length !== 1 ||
          !remaining.delete(level2[0]) || own(details, 'dateType') !== 'ABSOLUTE_DATE_RANGE') return null;
      const otherField = type.field === 'feed' ? 'live_feed_id' : 'feed';
      if (own(details, otherField) !== undefined) return null;
      const range = own(details, 'dateValue');
      const current = configuration(name, calendarDay(own(range, 'from')), calendarDay(own(range, 'to')),
        own(details, type.field), type);
      if (!current || (config && JSON.stringify(config) !== JSON.stringify(current))) return null;
      config = current;
    }
    return config;
  }
`;

const campaignSourceExpression = (ruleOffset: number, ruleLimit: number) => String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankCrowdIdFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankLiveVideoSourceFunctions}
  const marketingType = { type: 'marketing_platform', tab: 'yingxiaopingtai' };
  const types = { ...liveVideoTypes, MARKETING: marketingType, MARKETING_PLATFORM: marketingType };
  function marketingRule(rule) {
    const source = own(own(rule, 'editUsefulData'), 'marketingEvents');
    const displayRange = own(source, 'rangeDate');
    const from = own(displayRange, 'from');
    const to = own(displayRange, 'to');
    const startDate = typeof from === 'string' ? calendarDay(from) : null;
    const endDate = typeof to === 'string' ? calendarDay(to) : null;
    const details = own(rule, 'selectionLv3');
    const savedRange = own(details, 'dateValue');
    const selections = own(source, 'valueIndex');
    if (own(rule, 'op') !== 'UNION' || own(details, 'dateType') !== 'ABSOLUTE_DATE_RANGE' || !startDate || !endDate ||
        startDate > endDate || startDate !== calendarDay(own(savedRange, 'from')) || endDate !== calendarDay(own(savedRange, 'to')) ||
        !Array.isArray(selections) || !selections.length) return null;
    // The platform uses the first two selectors as its touchpoint directory.
    // Further levels are activity filters and have different meanings by channel.
    const levels = selections.slice(0, 2).map((entry, level) => {
      const value = own(entry, 'value');
      const ids = level === 1 && Array.isArray(value) ? value : [value];
      if (!ids.length || ids.length > ${databankCampaignTouchpointLimit}) return null;
      const normalized = ids.map(campaignSourceId);
      return normalized.every(Boolean) && new Set(normalized).size === normalized.length ? normalized : null;
    });
    return levels.every(Boolean) ? { startDate, endDate, levels } : null;
  }
  function marketingConfiguration(name, conditions) {
    if (typeof name !== 'string' || !name.trim() || name.length > 240 || !Array.isArray(conditions) ||
        !conditions.length || conditions.length > ${databankCampaignMarketingRuleLimit}) return null;
    const rules = conditions.map(marketingRule);
    return rules.every(Boolean) ? { name, rules } : null;
  }
  function directoryEntry(directory, id) {
    if (!Array.isArray(directory) || directory.length > 4096) return null;
    const matches = directory.filter(entry => campaignSourceId(own(entry, 'aid')) === id);
    return matches.length === 1 ? matches[0] : null;
  }
  function marketingLabels(panel, conditions, config) {
    const hosts = [...panel.querySelectorAll('.conditionArea___3OtBb > .line___3RfDR')].filter(overviewNode);
    if (hosts.length !== conditions.length) return null;
    const names = hosts.map((host, index) => {
      const state = own(componentInstance(host), 'state');
      const condition = own(state, 'crowdPickerData');
      const rule = config.rules[index];
      if (JSON.stringify(marketingRule(condition)) !== JSON.stringify(rule)) return null;
      const directory = own(state, 'demensionsDataTree');
      const first = directoryEntry(directory, rule.levels[0][0]);
      return rule.levels.map((ids, level) => ids.map(id => {
        const entry = level === 0 ? first : directoryEntry(own(first, 'children'), id);
        const name = own(entry, 'name');
        return typeof name === 'string' && name.trim() && name.length <= 240 ? name : null;
      }));
    });
    return names.every(Boolean) ? names : null;
  }
  function momentDay(value) {
    return own(value, '_isAMomentObject') === true ? localDay(own(value, '_d')) : null;
  }
  function formInstance(input, type) {
    let fiber = componentFiber(input);
    for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
      const owner = fiber.stateNode;
      if (typeof owner?.render !== 'function') continue;
      if (type === marketingType
        ? typeof owner.checkAll === 'function' && typeof owner.getInitCondition === 'function'
        : typeof owner.requestCrowdData === 'function' && typeof owner.onSave === 'function') return owner;
    }
    return null;
  }
  function sourceView() {
    const hash = location.hash;
    const separator = hash.indexOf('?');
    if (separator < 0) return null;
    const path = hash.slice(0, separator);
    if (!/^#\/fetchCrowd\/?$/.test(path)) return null;
    const params = new URLSearchParams(hash.slice(separator + 1));
    const ids = params.getAll('crowdId');
    const codes = params.getAll('type');
    const crowdId = ids.length === 1 ? crowdIdentifier(ids[0]) : null;
    const type = codes.length <= 1 ? own(types, codes[0] ?? 'MARKETING') : null;
    const brand = brandId(window.baseConfig?.currentBrandId);
    if (!crowdId || !type || !brand) return null;
    const boxes = [...document.querySelectorAll('.main-box___7JfLt')].filter(overviewNode);
    if (boxes.length !== 1) return null;
    const box = boxes[0];
    const root = box.closest('.box-container');
    if (!root) return null;
    const routeOwner = componentInstance(root);
    const overlays = [...box.querySelectorAll(':scope > .overLayer___PvWpD')].filter(overviewNode);
    if (overlays.length !== 1 || crowdIdentifier(own(routeOwner, 'crowdId')) !== crowdId || own(routeOwner, 'type') !== codes[0]) return null;
    const panels = [...box.querySelectorAll('.radioContainer___1-CTg')].filter(overviewNode);
    if (panels.length !== 1) return null;
    const panel = panels[0];
    const radio = componentInstance(panel.parentElement);
    if (own(own(radio, 'props'), 'active') !== type.tab || own(own(radio, 'state'), 'activeKey') !== type.tab) return null;
    const inputs = [...panel.querySelectorAll('input[data-glog-id="fetchCrowd-crowdNameInput"], ' +
      '[data-glog-id="fetchCrowd-crowdNameInput"] input, input.crowd-name___1n4Q_, .crowd-name___1n4Q_ input')].filter(overviewNode);
    if (inputs.length !== 1) return null;
    const input = inputs[0];
    const form = formInstance(input, type);
    const props = own(form, 'props');
    if (crowdIdentifier(own(props, 'crowdId')) !== crowdId) return null;
    const state = own(form, 'state');
    const name = own(state, 'crowdName');
    if (input.value !== (name ?? '')) return null;
    const context = { box, routeOwner, radio, panel, input, form, brand, crowdId, type };
    if (type === marketingType) {
      const conditions = own(state, 'conditionList');
      const config = marketingConfiguration(name, conditions);
      const labels = config && marketingLabels(panel, conditions, config);
      if (config && labels) return { ...context, config, labels };
      return name === '' && Array.isArray(conditions) && !conditions.length ? { ...context, config: null } : null;
    }
    if (own(props, 'type') !== type.form) return null;
    const start = own(state, 'startTime');
    const end = own(state, 'endTime');
    const sources = own(state, 'filter1');
    const config = configuration(name, momentDay(start), momentDay(end), sources, type);
    if (!config && !(name === null && start === null && end === null && sources === null)) return null;
    return { ...context, config };
  }
  function responseConfiguration(data, view) {
    if (view.type !== marketingType) return savedFeedConfiguration(data, view.type, view.crowdId);
    return belongsToCampaign(data, view.crowdId) ? marketingConfiguration(own(data, 'crowdName'), own(data, 'list')) : null;
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = sourceView();
  if (!before) return null;
  const response = await databankGet(${JSON.stringify(databankPaasPath)}, { path: '/api/v1/marketing', crowdId: before.crowdId });
  const reply = await databankReadReply(response);
  const failure = databankReadFailure(response, reply);
  if (failure) return { failure };
  const after = sourceView();
  if (!after || ['box', 'routeOwner', 'radio', 'panel', 'input', 'form', 'brand', 'crowdId', 'type'].some(key => after[key] !== before[key]) ||
      JSON.stringify(before.config) !== JSON.stringify(after.config) || JSON.stringify(before.labels) !== JSON.stringify(after.labels)) return null;
  if (!after.config) return null;
  if (!response.ok || (reply?.errCode !== 0 && reply?.errCode !== '0')) return { failure: 'PAGE_READ_FAILED' };
  const config = responseConfiguration(own(reply, 'data'), after);
  if (!config || JSON.stringify(config) !== JSON.stringify(after.config)) return null;
  if (after.type === marketingType) {
    const offset = ${JSON.stringify(ruleOffset)};
    const page = config.rules.slice(offset, offset + ${JSON.stringify(ruleLimit)});
    const marketingRules = page.map(({ startDate, endDate, levels }, index) => ({ startDate, endDate,
      touchpointLevels: levels.map((ids, level) => ids.map((id, entry) => ({ id, name: after.labels[offset + index][level][entry] }))),
    }));
    return { name: config.name, type: marketingType.type, crowdId: after.crowdId, marketingRules,
      ruleOffset: offset, ruleTotal: config.rules.length };
  }
  return { ...config, type: after.type.type, crowdId: after.crowdId };
})()`;

export async function readDatabankCampaignSource(
  page: PageProbe, ruleOffset = 0, ruleLimit = databankCampaignMarketingPageSize,
) {
  // A page can return 20 × 51 entries. Each 240-character label can require
  // up to six JSON characters per code unit, in addition to the ID and keys.
  const result = await evaluateUntilVerification(page, campaignSourceExpression(ruleOffset, ruleLimit), 'main', 1_700_000) as CampaignSourceSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.type === 'marketing_platform' ? result.marketingRules : result.sourceIds)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return result;
}

type LiveVideoReportContext = (CampaignSourceConfig & { crowdId: string; reportId: string; reportCreatedDate: string | null;
  type: 'live' | 'short_video' }) |
  { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

const liveVideoReportExpression = String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankCrowdIdFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankLiveVideoReportFunctions}
  ${databankLiveVideoSourceFunctions}
  const pageSize = ${databankCampaignPageSize};

  function reportRoute() {
    const hash = location.hash;
    const separator = hash.indexOf('?');
    if (separator < 0 || !/^#\/liveAndVideoReport\/?$/.test(hash.slice(0, separator))) return null;
    const rawQuery = hash.slice(separator + 1);
    const params = new URLSearchParams(rawQuery);
    const fields = ['type', 'crowdId', 'reportId', 'createDate'];
    if (fields.some(field => params.getAll(field).length !== 1)) return null;
    const code = params.get('type');
    const crowdId = crowdIdentifier(params.get('crowdId'));
    const reportId = crowdIdentifier(params.get('reportId'));
    // The native link appends the timestamp without escaping a timezone "+".
    const createdKey = new URLSearchParams(rawQuery.replace(/\+/g, '%2B')).get('createDate');
    const routerDate = params.get('createDate');
    return own(liveVideoTypes, code) && crowdId && reportId && createdKey.length <= 64
      ? { code, crowdId, reportId, createdKey, routerDate } : null;
  }
  function reportView() {
    const route = reportRoute();
    const brand = brandId(window.baseConfig?.currentBrandId);
    if (!route || !brand) return null;
    const headers = [...document.querySelectorAll('.live-and-video-report-topBar')].filter(overviewNode);
    if (headers.length !== 1) return null;
    const header = headers[0];
    const heading = componentInstance(header);
    const owner = componentInstance(header.parentElement);
    const shells = header.parentElement.querySelectorAll(':scope > .container___1dXKp > .scrollBox___2ZHcJ');
    if (shells.length !== 1 || typeof owner?.getSelectionList !== 'function' || typeof heading?.getCrowdDetial !== 'function') return null;
    const props = own(heading, 'props');
    const query = own(own(own(owner, 'props'), 'location'), 'query');
    const { code, crowdId, reportId, createdKey, routerDate } = route;
    const queryDate = own(query, 'createDate');
    if (own(query, 'type') !== code || crowdIdentifier(own(query, 'crowdId')) !== crowdId ||
        crowdIdentifier(own(query, 'reportId')) !== reportId || (queryDate !== routerDate && queryDate !== createdKey) ||
        crowdIdentifier(own(props, 'crowdId')) !== crowdId || own(props, 'type') !== code) return null;
    const labels = header.querySelectorAll(':scope > .topItem___DVaEA');
    if (labels.length !== 3 || !/^活动时间[：:]$/.test(visibleText(labels[1].firstElementChild))) return null;
    const state = own(heading, 'state');
    const name = own(state, 'crowdName');
    const startDate = calendarDay(own(state, 'startTime'));
    const endDate = calendarDay(own(state, 'endTime'));
    const selection = own(state, 'filter1');
    const display = own(owner, 'state');
    const hideType = own(display, 'hideType');
    const context = { ...route, brand, header, heading, owner, shell: shells[0], config: null };
    if (name === '' && own(display, 'crowdName') === '' && hideType === null &&
        own(state, 'startTime') === null && own(state, 'endTime') === null && Array.isArray(selection) && !selection.length) return context;
    if (typeof name !== 'string' || !name.trim() || name.length > 240 || name !== own(display, 'crowdName') ||
        !startDate || !endDate || startDate > endDate || !Array.isArray(selection) ||
        visibleText(labels[0], 244) !== clean('| ' + name, 244) ||
        visibleText(labels[1]).replace(/\s+/g, '') !== '活动时间：' + startDate + '至' + endDate) return null;
    const all = hideType === 'multi' && selection.length === 1 && own(selection[0], 'name') === '全部';
    if (!all && hideType !== 'single') return null;
    const type = liveVideoTypes[code];
    const ids = all ? ['ALL'] : selection.map(item => own(item, 'id'));
    const config = configuration(name, startDate, endDate, ids, type);
    if (!config || (!all && config.sourceScope === 'all')) return null;
    config.sourceIds.sort();
    return { ...context, config };
  }
  function sameReportView(before, after) {
    return after && ['code', 'crowdId', 'reportId', 'createdKey', 'routerDate', 'brand', 'header', 'heading', 'owner', 'shell']
      .every(key => before[key] === after[key]) && JSON.stringify(before.config) === JSON.stringify(after.config);
  }
  async function readData(exchange, params) {
    const response = await databankGet(exchange, params);
    const reply = await databankReadReply(response);
    const failure = databankReadFailure(response, reply);
    if (failure) return { failure };
    return response.ok && (reply?.errCode === 0 || reply?.errCode === '0')
      ? { data: reply.data } : { failure: 'PAGE_READ_FAILED' };
  }
  async function findLinkedReport(view) {
    let total;
    // Search the authorized activity list using the saved name, then match the ID.
    for (let page = 1; page <= 10; page++) {
      const reply = await readData('/api/ecapi', { path: '/crowd/marketing/list', page: String(page),
        pageSize: String(pageSize), keyword: view.config.name });
      if (reply.failure === 'PLATFORM_VERIFICATION') return reply;
      if (!sameReportView(view, reportView())) return null;
      if (reply.failure) return reply;
      const count = own(reply.data, 'total');
      const items = own(reply.data, 'list');
      if (own(reply.data, 'page') !== page || !Number.isSafeInteger(count) || count < 0 ||
          (total !== undefined && count !== total) || !Array.isArray(items) ||
          items.length !== Math.min(pageSize, Math.max(0, count - (page - 1) * pageSize))) return null;
      total = count;
      const matches = items.filter(item => crowdIdentifier(own(item, 'crowdId')) === view.crowdId);
      if (matches.length) {
        const row = matches[0];
        const report = liveVideoReport(row);
        return matches.length === 1 && own(row, 'crowdName') === view.config.name && own(row, 'category2') === view.code &&
          report?.id === view.reportId && report.createdKey === view.createdKey ? report : null;
      }
      if (total <= page * pageSize) return null;
    }
    return null;
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = reportView();
  if (!before) return null;
  const detail = await readData(${JSON.stringify(databankPaasPath)}, { path: '/api/v1/marketing', crowdId: before.crowdId });
  if (detail.failure === 'PLATFORM_VERIFICATION') return detail;
  if (!sameReportView(before, reportView())) return null;
  if (detail.failure && (before.config || detail.failure !== 'PAGE_READ_FAILED')) return detail;
  if (!before.config) return null;
  const type = liveVideoTypes[before.code];
  const config = savedFeedConfiguration(detail.data, type, before.crowdId);
  if (!config || JSON.stringify({ ...config, sourceIds: config.sourceIds.slice().sort() }) !== JSON.stringify(before.config)) return null;
  const linked = await findLinkedReport(before);
  if (!linked || linked.failure) return linked;
  return { ...config, crowdId: before.crowdId, reportId: linked.id, reportCreatedDate: linked.createdDate, type: type.type };
})()`;

export async function readDatabankLiveVideoReport(page: PageProbe) {
  const result = await evaluateUntilVerification(page, liveVideoReportExpression, 'main', 12_000) as LiveVideoReportContext | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  if (!Array.isArray(result.sourceIds)) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

export const databankCalendarStatuses = ['upcoming', 'preheating', 'deposit', 'active', 'final_payment', 'ended'] as const;
export const databankCalendarTypes = ['all', 'platform', 'custom'] as const;
export const databankCalendarLimit = 4096;
type CalendarStatus = (typeof databankCalendarStatuses)[number];
type CalendarType = (typeof databankCalendarTypes)[number];
type CalendarRow = {
  activityId: string | null; reportId: string | null; name: string; type: 'platform' | 'custom'; status: CalendarStatus;
  channel: 'taobao' | 'tmall' | 'juhuasuan' | 'taoqianggou' | 'custom' | null;
  preheatStart: string | null; preheatEnd: string | null; activityStart: string | null; activityEnd: string | null; months: number[];
};
type CalendarSnapshot = { status: 'unavailable' } |
  { status: 'results'; year: number; availableDate: string; keyword: string; type: CalendarType;
    filters: CalendarStatus[]; total: number; rows: CalendarRow[] } |
  { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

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
const campaignCalendarExpression = (offset: number, limit: number) => String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankCrowdIdFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${browserCommittedReactContextFunction}
  ${databankPaasDataFunction}
  const statuses = ${JSON.stringify(databankCalendarStatuses)};
  const statusLabels = ['未开始', '预热中', '定金期', '活动中', '尾款期', '已结束'];
  const types = ${JSON.stringify(databankCalendarTypes)};
  const typeLabels = ['全部已配活动', '系统配置活动', '自定义活动'];
  const channels = new Map([[-1, 'taobao'], [0, 'taobao'], [1, 'tmall'], [2, 'juhuasuan'], [3, 'taoqianggou'], [1000, 'custom']]);
  const groups = ['others', '2-3', '2-5', '2-2'];
  const maximum = ${databankCalendarLimit};

  function dateField(value, loaded) {
    if (value == null || value === '') return null;
    const day = loaded && typeof value === 'number' ? localDay(new Date(value)) : calendarDay(value);
    return day ?? undefined;
  }
  function eventId(value) {
    if (value == null || value === '' || /^(?:0+|-\d+)$/.test(String(value))) return null;
    return crowdIdentifier(value) ?? undefined;
  }
  function activity(record, loaded) {
    const kind = own(record, 'actType');
    const phase = own(record, 'actStatus');
    const status = typeof phase === 'string' && /^[0-5]$/.test(phase) ? Number(phase) : phase;
    const channelCode = own(record, 'activityType');
    const channel = typeof channelCode === 'number' || (typeof channelCode === 'string' && /^-?\d{1,4}$/.test(channelCode))
      ? channels.get(Number(channelCode)) ?? null : null;
    const key = String(channelCode) + '-' + String(own(record, 'activitySubFlag'));
    const group = groups.includes(key) ? key : 'others';
    const rawName = own(record, 'activityName');
    const id = eventId(own(record, 'platformActivityId'));
    const report = eventId(own(record, 'reportId'));
    if ((kind !== 0 && kind !== 1) || !Number.isInteger(status) || !statuses[status] ||
        typeof rawName !== 'string' || rawName.length > 240 || id === undefined || report === undefined) return null;
    const name = loaded || group === 'others' ? rawName : rawName.replace(/^\d\d年聚划算/, '');
    if (!name.trim()) return null;
    const [preheatStart, preheatEnd, activityStart, activityEnd] = ['preheatStart', 'preheatEnd', 'activityStart', 'activityEnd']
      .map(field => dateField(own(record, field), loaded));
    if ([preheatStart, preheatEnd, activityStart, activityEnd].includes(undefined) ||
        Boolean(preheatStart) !== Boolean(preheatEnd) || Boolean(activityStart) !== Boolean(activityEnd) ||
        preheatStart > preheatEnd || activityStart > activityEnd) return null;
    const start = preheatStart ?? activityStart;
    const end = activityEnd ?? preheatEnd;
    if (!start || !end || start > end) return null;
    const cross = (preheatStart && preheatEnd ? preheatStart : activityStart)?.slice(5, 7) !== activityEnd?.slice(5, 7);
    if (loaded && (own(record, 'startDate') !== start || own(record, 'endDate') !== end || own(record, 'isMonthCross') !== cross)) return null;
    return { name, id, report, kind, status, channel, group, preheatStart, preheatEnd, activityStart, activityEnd, start, end, cross };
  }
  function attachMonths(record, year) {
    const startMonth = Number(record.start.slice(5, 7)) - 1;
    const endMonth = Number(record.end.slice(5, 7)) - 1;
    // The native calendar shows cross-month events in the starting and ending months only.
    if (!record.cross || (record.activityEnd && Number(record.activityEnd.slice(0, 4)) > year)) return [startMonth];
    if (Number(record.start.slice(0, 4)) < year) return [endMonth];
    return [startMonth, endMonth];
  }
  function matchesFilter(record, scope) {
    return (scope.kind === -1 || scope.kind === record.kind) && scope.enabled.includes(record.status) && record.name.includes(scope.keyword);
  }
  function nativeGroups(state, scope) {
    const active = own(state, 'activeItems');
    if (active.length !== 12) return null;
    const structured = [];
    let size = 0;
    for (const month of active) {
      const entries = [];
      for (const group of groups) {
        const records = own(month, group);
        if (!Array.isArray(records) || (size += records.length) > maximum * 2) return null;
        const items = records.map(item => activity(item, true));
        if (items.some(item => !item || item.group !== group || !matchesFilter(item, scope))) return null;
        entries.push(items);
      }
      structured.push(entries);
    }
    return structured;
  }
  function mountedText(element) {
    return element && hasVisibleStyle(element) && !hasUnmodelledClip(element) ? clean(element.textContent, 300) : '';
  }
  function shortDay(day) {
    return Number(day.slice(5, 7)) + '/' + Number(day.slice(8, 10));
  }
  function renderedEvent(node, record, subgroup) {
    const label = subgroup ? shortDay(record.start) + '-' + shortDay(record.end) + ' ' + record.name : record.name;
    const marker = [...node.querySelectorAll(':scope > .act-month-item-cross')].filter(hasVisibleStyle);
    if (!node.classList.contains('act-month-item-' + record.status) || marker.length !== Number(record.cross) ||
        mountedText(node.querySelector(':scope > .act-month-item-name')) !== clean(label, 300)) return false;
    const link = node.getAttribute('href');
    return record.report && record.status !== 0 ? link === '/#/marketingCalendarReport/' + record.report : link === null;
  }
  function renderedMonths(root, model) {
    const months = [...root.querySelectorAll('.act-months-wrapper > .act-month-wrapper')].filter(hasVisibleStyle);
    if (months.length !== 12) return false;
    return months.every((month, index) => {
      if (!month.classList.contains('act-month-wrapper-' + (index + 1)) ||
          mountedText(month.querySelector(':scope > .act-month-header')) !== (index + 1) + '月') return false;
      return groups.every((group, groupIndex) => {
        const containers = [...month.querySelectorAll(':scope > .act-month-content > .act-month-type-' + group)].filter(hasVisibleStyle);
        const rows = model[index][groupIndex];
        if (!rows.length) return containers.length === 0;
        if (containers.length !== 1) return false;
        const container = containers[0];
        const subgroup = group !== 'others';
        if (subgroup && mountedText(container.querySelector(':scope > .act-month-type-head > .act-month-type-count')) !== String(rows.length)) return false;
        const body = subgroup ? container.querySelector(':scope > .act-month-type-body') : container;
        if (subgroup && !body) return true;
        const items = [...body.querySelectorAll(':scope > .act-month-item')].filter(hasVisibleStyle);
        return items.length === rows.length && items.every((item, row) => renderedEvent(item, rows[row], subgroup));
      });
    });
  }
  function calendarView() {
    if (location.hash.split('?', 1)[0].replace(/\/$/, '') !== '#/marketActivityAnalysis') return null;
    const brand = brandId(window.baseConfig?.currentBrandId);
    const roots = [...document.querySelectorAll('.rootMarketingCalendar, .rootNoShopPage')].filter(overviewNode);
    if (!brand || roots.length !== 1) return null;
    const root = roots[0];
    const state = committedContext(root, value => Array.isArray(own(value, 'activeItems')) && Array.isArray(own(value, 'backUpActiveItems')))?.state;
    if (own(state, 'isLoading') !== false) return null;
    if (root.matches('.rootNoShopPage')) {
      return /品牌尚未绑定任何店铺/.test(visibleText(root.querySelector('.activeNoData')))
        ? { root, brand, unavailable: true } : null;
    }
    if (own(state, 'activeDataLoading') !== false || visibleText(root.querySelector('.titleMarketingCalendar > .title')) !== '全年活动日历') return null;
    const year = own(state, 'dataYear');
    const ds = own(state, 'dataReadyDate');
    const availableDate = calendarDay(ds);
    const keyword = own(state, 'searchActiveName');
    const kind = own(state, 'actType');
    const enabled = own(state, 'actStatus');
    const legend = [...root.querySelectorAll('.act-legend > .act-legend-item')].filter(overviewNode);
    const search = [...root.querySelectorAll('.titleMarketingCalendar > .filter input[placeholder="输入要搜索的活动"]')].filter(overviewNode);
    const picker = root.querySelector('.titleMarketingCalendar > .filter .dt-oui-select-selection-item');
    if (!Number.isInteger(year) || year < 1000 || year > 9999 || !availableDate || typeof keyword !== 'string' || keyword.length > 240 ||
        ![-1, 0, 1].includes(kind) || !Array.isArray(enabled) || enabled.length > statuses.length ||
        !enabled.every(value => Number.isInteger(value) && value >= 0 && value < statuses.length) || new Set(enabled).size !== enabled.length ||
        visibleText(root.querySelector('.aac-act-year-value')) !== String(year) || search.length !== 1 || search[0].value !== keyword ||
        visibleText(picker) !== typeLabels[kind + 1] || legend.length !== statuses.length ||
        !legend.every((node, index) => visibleText(node) === statusLabels[index] && node.classList.contains('no-select') !== enabled.includes(index))) return null;
    const scope = { root, brand, year, ds: String(ds), availableDate, keyword, kind, enabled: enabled.slice().sort() };
    const model = nativeGroups(state, scope);
    return model && renderedMonths(root, model) ? { ...scope, model } : null;
  }

  function matchesView(before, after) {
    return after && before.root === after.root && before.brand === after.brand && before.year === after.year &&
      before.ds === after.ds && before.keyword === after.keyword && before.kind === after.kind &&
      JSON.stringify(before.enabled) === JSON.stringify(after.enabled) && JSON.stringify(before.model) === JSON.stringify(after.model);
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = calendarView();
  if (!before) return null;
  if (before.unavailable) return { status: 'unavailable' };
  const ready = await loadPaasData({ path: '/api/v1/dataready/range', type: '69' });
  if (ready.failure === 'PLATFORM_VERIFICATION') return ready;
  if (!matchesView(before, calendarView())) return null;
  if (ready.failure) return ready;
  if (String(own(ready.data, 'endDate')) !== before.ds) return null;
  const reply = await loadPaasData({ path: '/marketActivity/v1/report/activity/list', year: String(before.year), ds: before.ds });
  if (reply.failure === 'PLATFORM_VERIFICATION') return reply;
  if (!matchesView(before, calendarView())) return null;
  if (reply.failure) return reply;
  // The calendar also renders an empty year for successful empty payloads.
  const data = reply.data;
  const records = data == null || data === '' || (typeof data === 'object' && !Object.keys(data).length) ? [] : data;
  if (!Array.isArray(records)) return null;
  if (records.length > maximum) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  const events = records.map(record => activity(record, false));
  if (!events.every(Boolean)) return null;
  const selected = events.filter(record => matchesFilter(record, before));
  selected.sort((a, b) => (a.activityEnd ?? '').localeCompare(b.activityEnd ?? ''));
  const model = Array.from({ length: 12 }, () => groups.map(() => []));
  const rows = selected.map(record => {
    const months = attachMonths(record, before.year);
    for (const month of months) model[month][groups.indexOf(record.group)].push(record);
    const { id, report, name, kind, status, channel, preheatStart, preheatEnd, activityStart, activityEnd } = record;
    return { activityId: id, reportId: status === 0 ? null : report, name, type: types[kind + 1], status: statuses[status], channel,
      preheatStart, preheatEnd, activityStart, activityEnd, months: [...new Set(months)].map(month => month + 1) };
  });
  if (JSON.stringify(model) !== JSON.stringify(before.model)) return null;
  const offset = ${JSON.stringify(offset)};
  return { status: 'results', year: before.year, availableDate: before.availableDate, keyword: before.keyword,
    type: types[before.kind + 1], filters: before.enabled.map(index => statuses[index]), total: rows.length,
    rows: rows.slice(offset, offset + ${JSON.stringify(limit)}) };
})()`;

export async function readDatabankCampaignCalendar(page: PageProbe, offset: number, limit: number) {
  const result = await evaluateUntilVerification(page, campaignCalendarExpression(offset, limit), 'main', 250_000) as CalendarSnapshot | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export const databankCampaignReportStages = ['preheat', 'activity', 'review'] as const;

type CampaignReportContext = {
  reportId: string;
  activity: {
    id: string | null; name: string; status: CalendarStatus; createdDate: string | null;
    preheatStart: string | null; preheatEnd: string | null; activityStart: string | null; activityEnd: string | null;
    targetId: string | null; targetName: string | null;
  };
  availableDate: string;
  analyzeStart: string;
  analyzeEnd: string;
  stage: (typeof databankCampaignReportStages)[number];
  compare: boolean;
} | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

const campaignReportExpression = String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankCrowdIdFunction}
  ${databankTimestampDayFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${browserCommittedReactContextFunction}
  ${databankPaasDataFunction}
  const stages = ${JSON.stringify(databankCampaignReportStages)};
  const statuses = ${JSON.stringify(databankCalendarStatuses)};
  const statusLabels = ['未开始', '预热中', '定金期', '活动中', '尾款期', '已结束'];

  function optionalId(value) {
    if (value == null || value === '' || /^(?:0+|-\d+)$/.test(String(value))) return null;
    return crowdIdentifier(value) ?? undefined;
  }
  function reportDay(value, loaded) {
    if (value == null || value === '' || value === 0) return null;
    const date = loaded && typeof value === 'number' ? localDay(new Date(value)) : calendarDay(value);
    return date ?? undefined;
  }
  function activityConfiguration(record, loaded, created) {
    const name = own(record, 'activityName');
    const status = own(record, 'actStatus');
    const id = optionalId(own(record, 'platformActivityId'));
    const targetId = optionalId(own(record, 'crowdId'));
    const rawTargetName = own(record, 'crowdName');
    const targetName = typeof rawTargetName === 'string' && rawTargetName.trim() ? rawTargetName : null;
    if (typeof name !== 'string' || !name.trim() || name.length > 240 || !Number.isInteger(status) || !statuses[status] ||
        id === undefined || targetId === undefined || (targetName !== null && targetName.length > 240)) return null;
    const dates = ['preheatStart', 'preheatEnd', 'activityStart', 'activityEnd'].map(key => reportDay(own(record, key), loaded));
    if (dates.includes(undefined)) return null;
    const [preheatStart, preheatEnd, activityStart, activityEnd] = dates;
    if (Boolean(preheatStart) !== Boolean(preheatEnd) || Boolean(activityStart) !== Boolean(activityEnd) ||
        preheatStart > preheatEnd || activityStart > activityEnd) return null;
    const installment = own(record, 'activityMode') === 2;
    return { id, name, status, createdDate: timestampDay(created), preheatStart, preheatEnd, activityStart, activityEnd,
      targetId, targetName, installment };
  }
  function metadataMatches(data, current, reportId, brand) {
    const record = own(data, 'params');
    const scopes = [data, record];
    if (scopes.some(scope => (own(scope, 'reportId') !== undefined && crowdIdentifier(own(scope, 'reportId')) !== reportId) ||
        (own(scope, 'brandId') !== undefined && brandId(own(scope, 'brandId')) !== brand))) return false;
    const metadata = activityConfiguration(record, false, own(data, 'gmtCreate'));
    return !!metadata && JSON.stringify(metadata) === JSON.stringify(current);
  }
  function calendarReportState(element, root, reportId) {
    // React may retain the original host Fiber on a DOM node after routing to
    // a second report. Read the provider and wrapper props in one committed tree.
    const context = committedContext(element, value => Array.isArray(own(value, 'activeItems')) &&
      typeof own(value, 'reportPage') === 'object' && own(value, 'reportPage') !== null, root);
    return crowdIdentifier(own(context?.scopeProps, 'reportId')) === reportId ? own(context.state, 'reportPage') : null;
  }
  function compactLabel(element, max = 800) {
    return visibleText(element, max).replace(/\s/g, '').replaceAll('：', ':');
  }
  function showsActivity(panel, activity) {
    const header = panel.querySelector(':scope > .topFilter > .topFilter1');
    if (!header || !overviewNode(header)) return false;
    const banner = compactLabel(header);
    const status = header.querySelector('.activeStatus');
    const titles = [...header.querySelectorAll('span')].filter(node => !node.childElementCount && overviewNode(node) &&
      visibleText(node, 240) === clean(activity.name, 240));
    if (!titles.length || !status || !status.classList.contains('activeStatus-' + activity.status) ||
        visibleText(status) !== statusLabels[activity.status]) return false;
    const ranges = [
      [activity.installment ? '定金期' : '预热期', activity.preheatStart, activity.preheatEnd],
      [activity.installment ? '尾款期' : '活动期', activity.activityStart, activity.activityEnd],
    ];
    return ranges.every(([label, start, end]) => start ? banner.includes(label + ':' + start + '至' + end) : !banner.includes(label + ':'));
  }
  function matchesFilters(panel, data, activity, compare, start, end) {
    const range = [...panel.querySelectorAll('.topFilter2 .topFilterTime input')].filter(overviewNode);
    const switches = [...panel.querySelectorAll('.topFilter2 button[role="switch"]')].filter(overviewNode);
    if (range.length !== 2 || calendarDay(range[0].value) !== start || calendarDay(range[1].value) !== end || switches.length !== 1 ||
        switches[0].getAttribute('aria-checked') !== String(compare)) return false;
    const rawId = own(data, 'crowdId');
    const disabled = !rawId || Number.parseInt(String(rawId), 10) < 0;
    if (switches[0].disabled !== disabled || (compare && (disabled || !activity.targetId))) return false;
    const name = panel.querySelector('.topFilter2 .crowdName-' + compare);
    return activity.targetName === null ? !name || !visibleText(name) :
      overviewNode(name) && visibleText(name) === clean(activity.targetName, 240);
  }
  function reportView() {
    const id = /^#\/marketingCalendarReport\/([^/]+)\/?$/.exec(location.hash.split('?', 1)[0])?.[1];
    const reportId = crowdIdentifier(id);
    const brand = brandId(window.baseConfig?.currentBrandId);
    const wrappers = [...document.querySelectorAll('.marketing-calendar-report-wapper')].filter(overviewNode);
    if (!reportId || !brand || wrappers.length !== 1) return null;
    const root = wrappers[0];
    const panels = [...root.querySelectorAll('.MC_ReportPageContainer')].filter(overviewNode);
    if (panels.length === 0) {
      const loading = [...root.querySelectorAll('img[alt="loading"]')].filter(overviewNode);
      const page = loading.length === 1 ? calendarReportState(loading[0], root, reportId) : null;
      return own(page, 'reportId') === null && own(page, 'activity') === null
        ? { root, panel: null, brand, reportId, model: null } : null;
    }
    if (panels.length !== 1) return null;
    const panel = panels[0];
    const report = calendarReportState(panel, root, reportId);
    if (crowdIdentifier(own(report, 'reportId')) !== reportId) return null;
    const raw = own(report, 'activity');
    const activity = activityConfiguration(raw, true, own(raw, 'gmtCreate'));
    const availableDate = reportDay(own(report, 'dataReadyDate'), true);
    const analyzeStart = reportDay(own(report, 'analyzeTimeStart'), true);
    const analyzeEnd = reportDay(own(report, 'analyzeTimeEnd'), true);
    const stage = own(report, 'activeTimeType');
    const compare = own(report, 'isTaCrowdCompare');
    if (!activity || !availableDate || !analyzeStart || !analyzeEnd || analyzeStart > analyzeEnd || !Number.isInteger(stage) ||
        !stages[stage] || typeof compare !== 'boolean' || !showsActivity(panel, activity) ||
        !matchesFilters(panel, raw, activity, compare, analyzeStart, analyzeEnd)) return null;
    return { root, panel, brand, reportId, model: { activity, availableDate, analyzeStart, analyzeEnd, stage: stages[stage], compare } };
  }
  function stable(before, after) {
    return after && before.root === after.root && before.panel === after.panel && before.brand === after.brand &&
      before.reportId === after.reportId && JSON.stringify(before.model) === JSON.stringify(after.model);
  }

  if (location.origin !== ${JSON.stringify(databankOrigin)}) return null;
  const before = reportView();
  if (!before) return null;
  const ready = await loadPaasData({ path: '/api/v1/dataready/range', type: '68' });
  if (ready.failure === 'PLATFORM_VERIFICATION') return ready;
  if (!stable(before, reportView())) return null;
  if (ready.failure) return ready.failure !== 'PAGE_READ_FAILED' || before.model ? ready : null;
  const ds = calendarDay(own(ready.data, 'endDate'));
  if (before.model && ds !== before.model.availableDate) return null;
  const reply = await loadPaasData({ path: '/marketActivity/v1/report/get', reportId: before.reportId });
  if (reply.failure === 'PLATFORM_VERIFICATION') return reply;
  if (!stable(before, reportView())) return null;
  if (reply.failure) return reply.failure !== 'PAGE_READ_FAILED' || before.model ? reply : null;
  if (!before.model || !metadataMatches(reply.data, before.model.activity, before.reportId, before.brand)) return null;
  const { installment, status, ...activity } = before.model.activity;
  return { reportId: before.reportId, ...before.model, activity: { ...activity, status: statuses[status] } };
})()`;

export async function readDatabankCampaignReport(page: PageProbe) {
  const result = await evaluateUntilVerification(page, campaignReportExpression, 'main', 12_000) as CampaignReportContext | null;
  if (!result) return null;
  if ('failure' in result) throw new CdpPageError(result.failure);
  return result;
}

type PurchasedMemberReportRow = { reportId: string; reportName: string };
type PurchasedMemberReportDetails = PurchasedMemberReportRow & {
  selectedDate: string | null;
  availableDates: string[];
  renderer: 'quick_bi_excel' | 'quick_bi_dashboard' | 'insight_engine';
  workbookCount: number | null;
};
type PurchasedMemberReportSnapshot =
  | { kind: 'list'; total: number; currentId: string | null; rows: PurchasedMemberReportRow[] }
  | { kind: 'detail'; report: PurchasedMemberReportDetails }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

type PurchasedMemberReportRead = { offset: number; limit: number } | null;

const purchasedMemberReportExpression = (expectedBrand: string, request: PurchasedMemberReportRead) => String.raw`(async () => {
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${brandIdFunction}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${browserCommittedReactContextFunction}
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
    const currentId = route[1] ? nativeId(route[1]) : null;
    if (route[1] && !currentId) return null;
    const roots = [...document.querySelectorAll('.purchased-reports')].filter(overviewNode);
    if (roots.length !== 1 || ![...roots[0].querySelectorAll('.dt-oui-tabs-nav')].some(overviewNode)) return null;
    return { root: roots[0], currentId, href: location.href };
  }
  function sameView(before, after) {
    return after && before.root === after.root && before.href === after.href;
  }
  function catalogRow(value) {
    const reportId = nativeId(own(value, 'id'));
    const reportName = own(value, 'name');
    return reportId && typeof reportName === 'string' && reportName.trim() && reportName.length <= 240
      ? { reportId, reportName } : null;
  }
  function selectableDay(value) {
    // The native calendar checks membership using a compact string, with no coercion.
    return typeof value === 'string' && /^\d{8}$/.test(value) ? calendarDay(value) : null;
  }
  function configuration(value, reportId) {
    if (nativeId(own(value, 'id')) !== reportId) return null;
    const dates = own(value, 'dateList');
    if (!Array.isArray(dates) || dates.length > resultLimit) return null;
    const availableDates = [...new Set(dates.map(selectableDay).filter(Boolean))];
    const type = own(value, 'appType');
    if (type === 'EXCEL' || type === 'DASHBOARD') {
      const workbooks = own(value, 'worksList');
      if (workbooks != null && !Array.isArray(workbooks)) return null;
      return { availableDates, renderer: type === 'EXCEL' ? 'quick_bi_excel' : 'quick_bi_dashboard',
        workbookCount: workbooks?.length ?? 0 };
    }
    return { availableDates, renderer: 'insight_engine', workbookCount: null };
  }
  function detail(view) {
    if (!view.currentId) return null;
    const panels = [...view.root.querySelectorAll('.report-detail-report')].filter(overviewNode);
    const inputs = [...view.root.querySelectorAll('.datePicker input, input.datePicker')].filter(overviewNode);
    if (panels.length !== 1 || inputs.length !== 1) return null;
    const context = committedContext(panels[0], () => false, panels[0]);
    const props = context?.scopeProps;
    const config = configuration(own(props, 'reportDetail'), view.currentId);
    if (!config) return null;
    const selection = own(props, 'dateSelected');
    const selectedDate = selectableDay(selection);
    const matchesDate = config.availableDates.length
      ? selectedDate && config.availableDates.includes(selectedDate) && calendarDay(inputs[0].value) === selectedDate
      : selection === '' && inputs[0].value.trim() === '';
    return matchesDate ? { panel: panels[0], input: inputs[0], selectedDate, config } : null;
  }

  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const before = view();
  if (!before) return null;
  const priorDetail = request ? null : detail(before);
  const catalog = await loadPaasData({ path: '/customizeReport/getInnerPurchaseReport', source: 'CUSTOM', menu: 'memberFans' });
  if (catalog.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  if (!sameView(before, view())) return null;
  if (catalog.failure) return catalog;
  if (!Array.isArray(catalog.data)) return { failure: 'PAGE_READ_FAILED' };
  if (catalog.data.length > resultLimit) return { failure: 'PAGE_RESULT_TOO_LARGE' };
  const rows = catalog.data.map(catalogRow);
  if (rows.includes(null) || new Set(rows.map(row => row.reportId)).size !== rows.length) return { failure: 'PAGE_READ_FAILED' };
  const current = rows.find(row => row.reportId === before.currentId);
  if (rows.length && !current) return null;
  if (!rows.length && ![...before.root.querySelectorAll('.databank-empty')].some(overviewNode)) return null;
  if (request) return { kind: 'list', total: rows.length, currentId: current?.reportId ?? null,
    rows: rows.slice(request.offset, request.offset + request.limit) };
  if (!current) return null;

  const reply = await loadPaasData({ path: '/customizeReport/getReport', source: 'CUSTOM', reportId: current.reportId });
  if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const after = view();
  if (!sameView(before, after)) return null;
  if (reply.failure) return reply;
  const latest = detail(after);
  const config = configuration(reply.data, current.reportId);
  if (!config || !priorDetail || !latest || latest.panel !== priorDetail.panel || latest.input !== priorDetail.input ||
      latest.selectedDate !== priorDetail.selectedDate || JSON.stringify(config) !== JSON.stringify(priorDetail.config) ||
      JSON.stringify(config) !== JSON.stringify(latest.config)) return null;
  return { kind: 'detail', report: { ...current, selectedDate: latest.selectedDate, ...config } };
})()`;

export async function readDatabankPurchasedMemberReports(page: PageProbe, brandId: string, request: PurchasedMemberReportRead) {
  // A full catalog page can contain 100 names of 240 characters, with up to six JSON characters per code unit.
  const result = await evaluateUntilVerification(page, purchasedMemberReportExpression(brandId, request), 'main', 160_000) as PurchasedMemberReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export const databankContentReportPageSize = 10;
export const databankContentReportStates = {
  CREATING: '计算中', UPDATING: '更新中', SUCCESS: '计算完成', FAILED: '计算失败',
  UNPROCESS: '未处理', TRACKING_STOPPED: '停止追踪', DELETED: '已删除',
} as const;
export const databankVideoContentCategories = ['all', 'seller', 'busi_coop', 'ugc', 'else'] as const;
export const databankVideoContentForms = ['all', 'video', 'article'] as const;
export const databankLiveContentReportTypes = { zhibo: '直播', '1': '短视频' } as const;

type ContentReportMetadata = { name: string | null; startDate: string | null; endDate: string | null; createdDate: string | null };
type LiveContentAnalysisType = keyof typeof databankLiveContentReportTypes;
type ContentReportRow = ContentReportMetadata & {
  id: string | null; state: keyof typeof databankContentReportStates; canView: boolean; analysisType: LiveContentAnalysisType | null;
};
type VideoContentReportDetail = ContentReportMetadata & {
  id: string | null; contentAccountId: string | null;
  category: (typeof databankVideoContentCategories)[number]; form: (typeof databankVideoContentForms)[number];
};
type LiveContentReportDetail = ContentReportMetadata & {
  id: string; analysisType: LiveContentAnalysisType; shopId: string | null; publisherId: string | null; vTask: boolean;
};
type ContentReportSnapshot =
  | { kind: 'list'; page: number; total: number | null; keyword: string; hasMore: boolean; rows: ContentReportRow[] }
  | { kind: 'detail'; report: VideoContentReportDetail }
  | { kind: 'live_detail'; report: LiveContentReportDetail }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' | 'PAGE_READ_FAILED' };

const databankReportReadFunctions = (expectedBrand: string) => String.raw`
  ${assetOverviewFunctions}
  ${databankCalendarFunctions}
  ${databankTimestampDayFunction}
  ${databankCrowdIdFunction}
  ${brandIdFunction}
  ${databankPaasFunctions}
  ${databankReplyFailureFunction}
  ${browserCommittedReactContextFunction}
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

const contentReportFunctions = (expectedBrand: string, live: boolean) => String.raw`
  ${databankReportReadFunctions(expectedBrand)}
  const pageSize = ${databankContentReportPageSize};
  const states = ${JSON.stringify(databankContentReportStates)};
  const liveTypes = ${JSON.stringify(databankLiveContentReportTypes)};
  const live = ${live};

  function reportRoute() {
    if (location.origin !== ${JSON.stringify(databankOrigin)} ||
        brandId(window.baseConfig?.currentBrandId) !== expectedBrand) return null;
    const question = location.hash.indexOf('?');
    if (question < 0) return null;
    const path = location.hash.slice(0, question).replace(/\/$/, '');
    const query = new URLSearchParams(location.hash.slice(question + 1));
    const raw = query.get('reportId');
    const reportTab = query.getAll('key').length === 1 && query.get('key') === 'ReportList';
    const validRoute = live
      ? (path === '#/brandContentAnalysis' && reportTab && raw === null) || (path === '#/contentAnalysisReport' && raw !== null)
      : path === '#/videoContentAnalysis' && reportTab;
    if (!validRoute || query.getAll('reportId').length > 1) return null;
    const id = brandId(raw);
    if (raw !== null && (!id || !Number.isSafeInteger(Number(id)) || String(Number(id)) !== id)) return null;
    return { href: location.href, id };
  }
  function childProps(context) {
    return own(own(context?.hostProps, 'children'), 'props');
  }
  function label(node, length = 240) {
    return node && hasVisibleStyle(node) && !hasUnmodelledClip(node) ? clean(node.textContent, length + 1) : null;
  }
  function liveAnalysisType(value) {
    const code = value === 1 ? '1' : value;
    return typeof code === 'string' && own(liveTypes, code) ? code : null;
  }
  function reportDates(start, end) {
    if (!start || !end) return { startDate: null, endDate: null };
    const startDate = calendarDay(start);
    const endDate = calendarDay(end);
    return startDate && endDate && startDate <= endDate ? { startDate, endDate } : null;
  }
  function metadata(name, params, created) {
    const dates = reportDates(own(params, 'startDate'), own(params, 'endDate'));
    const createdDate = timestampDay(created);
    if (!dates || !validReportName(name) || (created != null && !createdDate)) return null;
    return { name, ...dates, createdDate };
  }
  function nativeCreatedDay(created, day) {
    // Moment treats an omitted timestamp as today. It remains missing in the returned metadata.
    return created === undefined ? localDay(new Date()) : day;
  }
  function safeMetadata(row, safe) {
    const value = item => item !== null && safe(item) ? item : null;
    return { name: value(row.name), startDate: value(row.startDate), endDate: value(row.endDate), createdDate: value(row.createdDate) };
  }
`;

const contentReportListExpression = (expectedBrand: string, live: boolean) => String.raw`(async () => {
  ${contentReportFunctions(expectedBrand, live)}
  const headings = live ? ['报告名称', '报告类型', '分析时段', '报告创建时间', '状态', '操作'] :
    ['报告名称', '分析时段', '创建时间', '状态', '操作'];
  const periodColumn = live ? 2 : 1;
  const listSelector = live ? '.content-analysis-wapper .content-analysis-report-list' :
    '.custom-content-analysis-wapper .custom-report-manage-wapper';
  function liveSearchScope(fiber, parent) {
    // The report component renders its Card with the list as a direct child.
    // Its first three state hooks retain the current page, page size and submitted search.
    const props = own(fiber, 'memoizedProps');
    const owner = own(parent, 'memoizedProps');
    if (own(props, 'title') !== '自定义报告' || own(own(own(props, 'children'), 'props'), 'className') !== 'content-analysis-report-list' ||
        own(owner, 'pageSize') !== pageSize || !Number.isSafeInteger(own(owner, 'refreshNum'))) return null;
    const page = own(parent, 'memoizedState');
    const size = own(page, 'next');
    const keyword = own(size, 'next');
    if (![page, size, keyword].every(hook => typeof own(own(hook, 'queue'), 'dispatch') === 'function')) return null;
    return { page: own(page, 'memoizedState'), size: own(size, 'memoizedState'), keyword: own(keyword, 'memoizedState') };
  }
  function reportRow(row) {
    const id = brandId(own(row, 'reportId'));
    const state = own(row, 'reportStatus');
    if (!id || typeof state !== 'string' || !own(states, state)) return null;
    const created = own(row, 'gmtCreate');
    const params = own(row, 'params');
    const common = metadata(own(row, 'reportName'), params, created);
    const displayedCreatedDate = nativeCreatedDay(created, common?.createdDate);
    const analysisType = live ? liveAnalysisType(own(params, 'analysisType')) : null;
    return common ? { id, state, canView: state === 'SUCCESS', ...common, displayedCreatedDate, analysisType } : null;
  }
  function checkedRows(source, page, total) {
    if (!Array.isArray(source) || source.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize))) return null;
    const rows = source.map(reportRow);
    return rows.every(Boolean) && new Set(rows.map(row => row.id)).size === rows.length ? rows : null;
  }
  function tableMatches(table, rows) {
    const body = table.tBodies[0];
    const mounted = [...body.rows].filter(hasVisibleStyle);
    if (!rows.length) {
      const empty = [...body.querySelectorAll('.dt-oui-table-placeholder')].filter(overviewNode);
      return empty.length === 1 && visibleText(empty[0]) === '暂无数据';
    }
    return mounted.length === rows.length && rows.every((row, index) => {
      const cells = mounted[index].cells;
      if (cells.length !== headings.length) return false;
      const period = row.startDate ? row.startDate + '至' + row.endDate : '-';
      const created = label(cells[periodColumn + 1]);
      const status = [...cells[periodColumn + 2].querySelectorAll(live ? ':scope > span' : '.report-status-label > span')]
        .filter(node => label(node) === states[row.state]);
      return label(cells[0]) === clean(row.name, 240) && label(cells[periodColumn])?.replace(/\s+/g, '') === period &&
        (!live || label(cells[1]) === (own(liveTypes, row.analysisType) ?? '-')) &&
        (row.displayedCreatedDate ? created === row.displayedCreatedDate : !calendarDay(created)) &&
        status.length === 1;
    });
  }
  function listView() {
    const route = reportRoute();
    if (!route || route.id) return null;
    const hosts = [...document.querySelectorAll(listSelector)].filter(overviewNode);
    if (hosts.length !== 1) return null;
    const root = hosts[0];
    const tables = [...root.querySelectorAll('.report-list-content table')].filter(table => overviewNode(table) &&
      table.tHead?.rows.length === 1 && table.tBodies.length === 1 &&
      JSON.stringify([...table.tHead.rows[0].cells].map(cell => label(cell))) === JSON.stringify(headings));
    if (tables.length !== 1) return null;
    const table = tables[0];
    const context = committedContext(root, () => false, root, live ? liveSearchScope : undefined);
    const search = context?.scope;
    const children = own(context?.hostProps, 'children');
    const props = live && Array.isArray(children) ? own(children[1], 'props') : childProps(context);
    const keyword = live ? search?.keyword : own(context?.scopeProps, 'searchWord');
    const paging = own(props, 'pagination');
    const page = own(paging, 'current');
    const total = own(paging, 'total');
    if (typeof keyword !== 'string' || keyword.length > 240 || own(props, 'loading') !== false ||
        own(paging, 'pageSize') !== pageSize || !Number.isSafeInteger(page) || page < 1 ||
        !Number.isSafeInteger(total) || total < 0 || (live && (search?.page !== page || search?.size !== pageSize ||
          own(props, 'className') !== 'report-list-content'))) return null;
    const rows = checkedRows(own(props, 'dataSource'), page, total);
    if (!rows || !tableMatches(table, rows)) return null;
    const active = [...root.querySelectorAll('.dt-oui-pagination-item-active')].filter(overviewNode);
    if (active.length > 1 || (active.length && visibleText(active[0]) !== String(page)) || (total > pageSize && !active.length)) return null;
    return { ...route, root, table, keyword, page, total, rows };
  }

  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const before = listView();
  if (!before) return null;
  const token = databankCsrf();
  if (!token) return { failure: 'AUTH_UNVERIFIED' };
  const safe = csrfShield(token);
  if (!safeDatabankIdentity(safe) || !safe(before.keyword)) return { failure: 'AUTH_UNVERIFIED' };
  const { page, keyword, total } = before;
  const path = live ? '/duplo/v1/report/list/page/55' : '/duplo/v1/report/list/page/58';
  const reply = await readPaasResponse(await databankPaasPost(path,
    { pageSize, pageNum: page, reportName: keyword }, token));
  if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
  const after = listView();
  if (!after || after.root !== before.root || after.table !== before.table || after.href !== before.href ||
      after.keyword !== keyword || after.page !== page || after.total !== total ||
      JSON.stringify(after.rows) !== JSON.stringify(before.rows)) return null;
  if (reply.failure) return reply;
  const rows = checkedRows(own(reply.data, 'list'), page, total);
  if (own(reply.data, 'total') !== total || !rows || JSON.stringify(rows) !== JSON.stringify(before.rows) ||
      page > Math.max(1, Math.ceil(total / pageSize))) return null;
  return { kind: 'list', page, total: safe(total) ? total : null, keyword, hasMore: page * pageSize < total,
    rows: rows.map(row => ({ ...safeMetadata(row, safe), id: safe(row.id) ? row.id : null,
      state: row.state, canView: row.canView, analysisType: row.analysisType })) };
})()`;

const contentReportDetailFunctions = String.raw`
  function contentSelections(content, sheetId, fields) {
    const props = childProps(committedContext(content, () => false, content));
    const conditions = own(props, 'selections');
    if (own(props, 'sheetId') !== sheetId || !Array.isArray(conditions) || conditions.length > 32) return null;
    const values = Object.create(null);
    for (const key of fields) {
      const matching = conditions.filter(condition => own(condition, 'dimensionName') === key);
      const rule = own(matching[0], 'restrictList');
      if (matching.length !== 1 || !Array.isArray(rule) || rule.length !== 1 || own(rule[0], 'oper') !== 'eq') return null;
      values[key] = own(rule[0], 'value');
    }
    return values;
  }
  async function readContentDetail(view, path, project) {
    if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    const before = view();
    if (!before) return null;
    const token = databankCsrf();
    if (token === undefined) return { failure: 'AUTH_UNVERIFIED' };
    const safe = token ? csrfShield(token) : () => true;
    if (!safeDatabankIdentity(safe) || !safe(before.id)) return { failure: 'AUTH_UNVERIFIED' };
    const reply = await loadPaasData({ path, reportId: before.id });
    if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
    const after = view();
    if (!after || after.href !== before.href || after.root !== before.root || after.content !== before.content ||
        JSON.stringify(after.model) !== JSON.stringify(before.model)) return null;
    if (reply.failure) return reply.failure !== 'PAGE_READ_FAILED' || before.model ? reply : null;
    const apiId = own(reply.data, 'reportId');
    const apiBrand = own(reply.data, 'brandId');
    if (!before.model || (apiId !== undefined && brandId(apiId) !== before.id) ||
        (apiBrand !== undefined && brandId(apiBrand) !== expectedBrand)) return null;
    return project(before, reply.data, safe);
  }
`;

const videoContentReportDetailExpression = (expectedBrand: string) => String.raw`(async () => {
  ${contentReportFunctions(expectedBrand, false)}
  ${contentReportDetailFunctions}
  const categories = ${JSON.stringify(databankVideoContentCategories)};
  const forms = ${JSON.stringify(databankVideoContentForms)};
  const fields = ['reportId', 'brandId', 'startDate', 'endDate', 'accountId', 'publisher', 'contentType', 'ds'];
  function selections(content, route) {
    const values = contentSelections(content, 24810, fields);
    if (!values) return null;
    const dates = reportDates(values.startDate, values.endDate);
    const ds = calendarDay(values.ds);
    const allAccounts = values.accountId === '-999';
    const contentAccountId = allAccounts ? null : crowdIdentifier(values.accountId);
    const category = values.publisher === '-999' ? 'all' : values.publisher;
    const form = values.contentType === '-999' ? 'all' : values.contentType;
    if (!dates?.startDate || !ds || brandId(values.reportId) !== route.id || brandId(values.brandId) !== expectedBrand ||
        (!contentAccountId && !allAccounts) || !categories.includes(category) || !forms.includes(form)) return null;
    return { ...dates, ds, contentAccountId, category, form };
  }
  function detailView() {
    const route = reportRoute();
    if (!route?.id) return null;
    const roots = [...document.querySelectorAll('.custom-report-detail-wapper')].filter(overviewNode);
    if (roots.length !== 1) return null;
    const root = roots[0];
    const header = root.querySelector(':scope > .custom-report-detail-header');
    const content = root.querySelector(':scope > .report-detail-content');
    if (!overviewNode(header) || !overviewNode(content) ||
        !['报告ID：', '报告ID:'].some(prefix => label(header.querySelector('.detail-report-id')) === prefix + route.id)) return null;
    const model = selections(content, route);
    const name = label(header.querySelector('.detail-name'), 245);
    const dates = label(header.querySelector('.filter-date'))?.replace(/\s+/g, '').replace('：', ':');
    const ready = model && name?.match(/^报告名称[：:].+$/) &&
      dates === '分析时段:' + model.startDate + '至' + model.endDate;
    return { ...route, root, content, model: ready ? { ...model, renderedName: name.slice(5).trim() } : null };
  }
  function priorDay(day) {
    const date = new Date(day + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() - 1);
    return calendarDay(date.toISOString().slice(0, 10));
  }

  return readContentDetail(detailView, '/duplo/v1/report/get/58', (view, data, safe) => {
    const params = own(data, 'params');
    const created = own(data, 'gmtCreate');
    const meta = metadata(own(params, 'reportName'), params, created);
    const createdDay = nativeCreatedDay(created, meta?.createdDate);
    const model = view.model;
    if (!meta || !createdDay || clean(meta.name, 240) !== model.renderedName || meta.startDate !== model.startDate ||
        meta.endDate !== model.endDate || priorDay(createdDay) !== model.ds) return null;
    const { contentAccountId, category, form } = model;
    return { kind: 'detail', report: { ...safeMetadata(meta, safe), id: view.id,
      contentAccountId: contentAccountId !== null && safe(contentAccountId) ? contentAccountId : null, category, form } };
  });
})()`;

const liveContentReportDetailExpression = (expectedBrand: string) => String.raw`(async () => {
  ${contentReportFunctions(expectedBrand, true)}
  ${contentReportDetailFunctions}
  const fields = ['reportId', 'brandId', 'startDate', 'endDate', 'analysisType', 'shopId', 'publisher', 'isVTask'];
  function detailView() {
    const route = reportRoute();
    if (!route?.id) return null;
    const roots = [...document.querySelectorAll('.content-analysis-report-detail')].filter(overviewNode);
    if (roots.length !== 1) return null;
    const root = roots[0];
    const content = root.querySelector(':scope > .report-detail-content');
    const labels = [...root.querySelectorAll(':scope > .report-detail-header > .header-info > .report-info > .item')];
    if (!overviewNode(content) || labels.length !== 3 || !labels.every(overviewNode)) return null;
    const idText = visibleText(labels[2], 80, false, false, node => node.closest('.copy')).replace(/\s+/g, '').replace('：', ':');
    if (idText !== '报告ID:' + route.id) return null;
    const view = { ...route, root, content, model: null };
    const values = contentSelections(content, 23505, fields);
    if (!values) return view;
    const dates = reportDates(values.startDate, values.endDate);
    const analysisType = liveAnalysisType(values.analysisType);
    const shopId = values.shopId === '-999' ? null : crowdIdentifier(values.shopId);
    const publisherId = values.publisher === '-999' ? null : crowdIdentifier(values.publisher);
    const vTask = values.isVTask;
    const typeText = label(labels[0])?.replace(/\s+/g, '').replace('：', ':');
    const dateText = label(labels[1])?.replace(/\s+/g, '').replace('：', ':');
    if (!dates?.startDate || !analysisType || typeText !== '类型:' + liveTypes[analysisType] ||
        dateText !== '分析时段:' + dates.startDate + '至' + dates.endDate ||
        brandId(values.brandId) !== expectedBrand || brandId(values.reportId) !== route.id ||
        (!shopId && values.shopId !== '-999') || (!publisherId && values.publisher !== '-999') ||
        (vTask !== '0' && vTask !== '1')) return view;
    return { ...view, model: { ...dates, analysisType, shopId, publisherId, vTask: vTask === '1' } };
  }
  return readContentDetail(detailView, '/duplo/v1/report/get/55', (view, data, safe) => {
    const params = own(data, 'params');
    const dates = reportDates(own(params, 'startDate'), own(params, 'endDate'));
    const { analysisType, shopId, publisherId, vTask, startDate, endDate } = view.model;
    if (dates?.startDate !== startDate || dates?.endDate !== endDate ||
        liveAnalysisType(own(params, 'analysisType')) !== analysisType) return null;
    const name = own(params, 'reportName') ?? own(data, 'reportName');
    const createdDate = timestampDay(own(data, 'gmtCreate'));
    const metadata = { name: validReportName(name) ? name : null, createdDate, startDate, endDate };
    return { kind: 'live_detail', report: { ...safeMetadata(metadata, safe), id: view.id, analysisType,
      shopId: shopId !== null && safe(shopId) ? shopId : null,
      publisherId: publisherId !== null && safe(publisherId) ? publisherId : null, vTask } };
  });
})()`;

export async function readDatabankContentReports(page: PageProbe, brandId: string, content: 'video' | 'live', kind: 'list' | 'detail') {
  const expression = kind === 'list' ? contentReportListExpression(brandId, content === 'live') : content === 'live'
    ? liveContentReportDetailExpression(brandId) : videoContentReportDetailExpression(brandId);
  const result = await evaluateUntilVerification(page, expression, 'main', 25_000) as ContentReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export const databankCommodityReportPageSize = 10;
export const databankCommodityReportItemTypes = ['Item', 'ItemSet'] as const;
export const databankCommodityReportCycles = ['ONCE', 'CYCLE'] as const;
export const databankCommodityReportFilters = ['SUCCESS', 'UPDATING', 'FAILED', 'TRACKING_STOPPED'] as const;
export const databankCommodityReportSearchFields = ['Report', 'Item', 'ItemId'] as const;
export const databankCommodityReportSortFields = ['CREATE_TIME', 'MODIFIED_TIME'] as const;
export const databankCommodityReportSortDirections = ['ASC', 'DESC'] as const;
export const databankCommodityMembersPageLimit = 100;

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
type CommodityReportDetail = CommodityReportRow & {
  analysisMode: 'single_day' | 'cumulative';
  selectedStartDate: string | null; selectedEndDate: string | null; includesPresale: boolean;
  crowdType: 'all' | 'custom' | 'strategy'; crowdId: string | null; industryScope: '1' | '2' | '1,2' | null;
};
type CommodityMemberPage = { offset: number; limit: number };
type CommodityMemberSnapshot = {
  kind: 'members'; reportId: string | null; itemSetId: string | null; itemSetName: string | null;
  cycle: CommodityReportRow['cycle']; snapshotDate: string | null; itemSetCount: number | null;
  total: number | null; hasMore: boolean;
  rows: Array<{ id: string | null; name: string | null; imageUrl: string | null; detailsAvailable: boolean }>;
};
type CommodityReportSnapshot =
  | { kind: 'list'; total: number | null; hasMore: boolean; rows: CommodityReportRow[] }
  | { kind: 'detail'; report: CommodityReportDetail }
  | CommodityMemberSnapshot
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

const commodityReportExpression = (expectedBrand: string, query: DatabankCommodityReportQuery | null,
  memberPage: CommodityMemberPage | null) => String.raw`(async () => {
  ${databankReportReadFunctions(expectedBrand)}
  const query = ${JSON.stringify(query)};
  const memberPage = ${JSON.stringify(memberPage)};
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
    if (!href) return null;
    const candidates = [...document.querySelectorAll('.report-container')].filter(overviewNode);
    if (candidates.length !== 1) return null;
    const root = candidates[0];
    const owner = committedContext(root, () => false, root);
    if (!own(owner?.scopeProps, 'tableInfo') || own(owner?.scopeState, 'showDetail') !== false ||
        visibleText(root.querySelector(':scope > .content-title')) !== '分析报告' ||
        ![...root.querySelectorAll('.main-content table')].some(overviewNode)) return null;
    return { href, root };
  }
  function effectiveDates(rendered, row, raw) {
    const mode = own(rendered, 'dateType');
    const start = date(own(rendered, 'startDate'));
    const end = mode === '1d' ? start : date(own(rendered, 'endDate'));
    if ((mode !== '1d' && mode !== 'nd') || !start || !end || start > end) return null;
    let lower = row.startDate;
    let upper = row.endDate;
    if (row.cycle === 'CYCLE') {
      const dates = own(raw, 'cycleCallbackDates');
      if (!Array.isArray(dates) || !dates.length || dates.length > 4096) return null;
      const range = dates.map(date).sort();
      if (range.includes(null)) return null;
      lower = range[0];
      upper = range.at(-1);
    }
    if (!lower || !upper || (mode === '1d' ? start < lower || start > upper : start !== lower || end !== upper)) return null;
    return { analysisMode: mode === '1d' ? 'single_day' : 'cumulative', selectedStartDate: start, selectedEndDate: end };
  }
  function membershipDate(row, raw) {
    if (row.cycle === 'ONCE') return { snapshotDate: null, wireDate: null };
    const dates = own(raw, 'cycleCallbackDates');
    if (!Array.isArray(dates) || !dates.length || dates.length > 4096 || !dates.every(value => date(value))) return null;
    // The native membership request uses the latest produced date, regardless of the visible daily filter.
    const latest = dates.slice().sort().at(-1);
    return { snapshotDate: date(latest), wireDate: String(latest) };
  }
  function memberContext(root, row, raw, rendered) {
    if (row.itemType !== 'ItemSet') return null;
    const item = own(rendered, 'itemInfo');
    const setName = own(item, 'ItemName');
    const rawCount = own(item, 'count');
    const itemSetCount = typeof rawCount === 'string' && /^\d{1,16}$/.test(rawCount) ? Number(rawCount) : rawCount;
    const dateInfo = membershipDate(row, raw);
    const headers = [...root.querySelectorAll('.main-report .report-deail-top')].filter(overviewNode);
    if (headers.length !== 1 || crowdIdentifier(own(item, 'id')) !== row.itemId || !validReportName(setName) || !dateInfo ||
        (itemSetCount != null && (!Number.isSafeInteger(itemSetCount) || itemSetCount < 0))) return null;
    const header = headers[0];
    const link = header.querySelector('.first-info a[href]');
    const count = header.querySelector('.second-info .item-count > span:first-child');
    // The report body can scroll the header out of view without changing its report or item set.
    if (!overviewNode(link) || !overviewNode(count) || link.childElementCount || count.childElementCount ||
        clean(link.textContent, 241) !== clean(setName, 240) || count.textContent.replace(/\s/g, '') !== (rawCount ?? '') + '个') return null;
    const url = new URL(link.href);
    const [path, query] = url.hash.split('?', 2);
    const params = new URLSearchParams(query);
    if (url.origin !== location.origin || url.username || url.password || path !== '#/customItem' ||
        params.getAll('id').length !== 1 || params.get('id') !== row.itemId ||
        params.getAll('status').length !== 1 || params.get('status') !== 'detail') return null;
    return { ...dateInfo, setName, itemSetCount: itemSetCount ?? null };
  }
  function detailView() {
    const href = route();
    if (!href) return null;
    const candidates = [...document.querySelectorAll('.commodity-report-detail')].filter(overviewNode);
    if (candidates.length !== 1) return null;
    const root = candidates[0];
    const owner = committedContext(root, () => false, root);
    const raw = own(own(owner?.scopeProps, 'reportInfo'), 'reportInfo');
    const row = record(raw);
    const rendered = owner?.scopeState;
    const dates = row && effectiveDates(rendered, row, raw);
    const presale = own(raw, 'isPrePay');
    if (!row?.canView || !dates || crowdIdentifier(own(rendered, 'reportId')) !== row.id ||
        own(rendered, 'reportName') !== row.name || own(rendered, 'reportType') !== cycles.indexOf(row.cycle) ||
        own(rendered, 'singleOrSet') !== (row.itemType === 'Item' ? 1 : 2) ||
        (presale != null && ![0, 1, false, true].includes(presale))) return null;
    const includesPresale = !!presale;
    const title = root.querySelectorAll('.report-header .header-title > span');
    if (title.length !== 3 || visibleText(title[1]) !== '报告详情' ||
        visibleText(title[2], 260) !== '【' + clean(row.name, 240) + '】' + (includesPresale ? '含' : '不含') + '预购行为') return null;
    const secondary = root.querySelector('.second-header');
    if (!overviewNode(secondary)) return null;
    if (dates.analysisMode === 'single_day') {
      const inputs = [...secondary.querySelectorAll('[data-glog-id="commodityAnalysisReportDetail_datePicker"] input, input[data-glog-id="commodityAnalysisReportDetail_datePicker"]')]
        .filter(overviewNode);
      if (inputs.length !== 1 || date(inputs[0].value) !== dates.selectedStartDate) return null;
    } else {
      const bounds = [...secondary.querySelectorAll('span')].filter(overviewNode).some(node => {
        const range = visibleText(node).replace(/\s/g, '').split('至');
        return range.length === 2 && date(range[0]) === dates.selectedStartDate && date(range[1]) === dates.selectedEndDate;
      });
      if (!bounds) return null;
    }
    const rawCrowd = own(rendered, 'crowdId');
    const crowdType = own(rendered, 'crowdType');
    const industry = own(rendered, 'industrySelect');
    const parts = typeof rawCrowd === 'string' ? rawCrowd.split('|') : [];
    const crowdId = parts.length === 2 ? crowdIdentifier(parts[1]) : null;
    if (!['all', 'custom', 'strategy'].includes(crowdType) ||
        (crowdType === 'all' ? rawCrowd !== 'all' : !crowdId || (parts[0] === 'custom') !== (crowdType === 'custom')) ||
        !['-999', '1', '2', '1,2'].includes(industry)) return null;
    const members = memberPage ? memberContext(root, row, raw, rendered) : null;
    if (memberPage && !members) return null;
    return { href, root, row, members, report: { ...row, ...dates, includesPresale, crowdType,
      crowdId, industryScope: industry === '-999' ? null : industry } };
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
  function image(value, safe) {
    if (typeof value !== 'string' || value.length > 2048 || !/^(?:https:)?\/\//.test(value)) return null;
    try {
      const url = new URL(value, location.origin);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !/(^|\.)alicdn\.com$/.test(url.hostname)) return null;
      url.search = '';
      url.hash = '';
      return url.href.length <= 2048 && safe(url.href) ? url.href : null;
    } catch { return null; }
  }
  function sameDetail(before, after) {
    return after && after.root === before.root && after.href === before.href &&
      JSON.stringify(after.report) === JSON.stringify(before.report) &&
      JSON.stringify(after.members) === JSON.stringify(before.members);
  }
  async function loadForDetail(params, before, token) {
    const reply = await readReportPaas(params, deadline, hasVerificationNotice);
    if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
    return sameDetail(before, detailView()) ? reply : null;
  }
  async function readMembers(before, token, safe) {
    const { row, members } = before;
    if (![row.id, row.itemId, members.wireDate, members.setName].every(value => value === null || safe(value))) {
      return { failure: 'AUTH_UNVERIFIED' };
    }
    const params = { path: '/api/item/report/itemList', cycle: String(cycles.indexOf(row.cycle)), reportId: row.id, itemId: row.itemId };
    if (members.wireDate !== null) params.ds = members.wireDate;
    const listed = await loadForDetail(params, before, token);
    if (!listed || listed.failure) return listed;
    if (!Array.isArray(listed.data)) return { failure: 'PAGE_READ_FAILED' };
    if (listed.data.length > ${MAX_BOUNDED_RESULT_CHARS} / 32) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const ids = listed.data.map(brandId);
    if (ids.includes(null) || new Set(ids).size !== ids.length) return { failure: 'PAGE_READ_FAILED' };
    const { offset, limit } = memberPage;
    const selected = ids.slice(offset, offset + limit);
    const requested = new Set(selected.filter(safe));
    const products = new Map();
    if (requested.size) {
      const dimensions = await loadForDetail({ path: '/api/dimension/listChildDimension', type: 'ITEM', id: '',
        childIds: [...requested].join(','), pageSize: '1000', pageNum: '1' }, before, token);
      if (!dimensions || dimensions.failure) return dimensions;
      if (!Array.isArray(dimensions.data) || dimensions.data.length > requested.size) return { failure: 'PAGE_READ_FAILED' };
      for (const product of dimensions.data) {
        const id = brandId(own(product, 'id'));
        const brand = own(product, 'brandId');
        if (!requested.has(id) || products.has(id) || (brand !== undefined && brandId(brand) !== expectedBrand)) {
          return { failure: 'PAGE_READ_FAILED' };
        }
        products.set(id, product);
      }
    }
    const rows = selected.map(id => {
      const product = products.get(id);
      const name = own(product, 'name');
      return { id: requested.has(id) ? id : null, name: validReportName(name) && safe(name) ? name : null,
        imageUrl: image(own(own(product, 'extraProp'), 'pictUrl'), safe), detailsAvailable: !!product };
    });
    return { kind: 'members', reportId: row.id, itemSetId: row.itemId, itemSetName: members.setName,
      cycle: row.cycle, snapshotDate: members.snapshotDate, itemSetCount: safe(members.itemSetCount) ? members.itemSetCount : null,
      total: safe(ids.length) ? ids.length : null, hasMore: offset + selected.length < ids.length, rows };
  }
  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  const before = query ? catalogView() : detailView();
  if (!before) return null;
  const token = databankCsrf();
  if (token === undefined) return { failure: 'AUTH_UNVERIFIED' };
  const safe = token ? csrfShield(token) : () => true;
  if (!safeDatabankIdentity(safe) || !safe(query?.keyword ?? before.row?.name ?? '')) return { failure: 'AUTH_UNVERIFIED' };
  if (query) {
    const reply = await readReportPaas(listParams(query.page, query), deadline, hasVerificationNotice);
    if (reply.failure === 'PLATFORM_VERIFICATION' || hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
    const after = catalogView();
    if (!after || after.root !== before.root || after.href !== before.href) return null;
    if (reply.failure) return reply;
    const result = pageRows(reply.data, query.page);
    if (!result) return { failure: 'PAGE_READ_FAILED' };
    const { rows, total } = result;
    return { kind: 'list', total: safe(total) ? total : null, hasMore: pageSize * query.page < total, rows: rows.map(row => safeFields(row, safe)) };
  }

  // The native detail deep link resolves a report-name search. Also require the
  // active report ID so a same-name record cannot supply the metadata.
  const args = { keyword: before.row.name, searchBy: 'Report', sortBy: 'CREATE_TIME', sortDirection: 'DESC' };
  let expectedTotal;
  for (let page = 1; page <= 10; page++) {
    const reply = await loadForDetail(listParams(page, args), before, token);
    if (!reply || reply.failure) return reply;
    const result = pageRows(reply.data, page);
    if (!result || (expectedTotal !== undefined && result.total !== expectedTotal)) return null;
    const index = result.rows.findIndex(row => row.id === before.row.id);
    if (index !== -1) {
      const match = result.rows[index];
      const raw = result.raw[index];
      const selected = effectiveDates({ dateType: before.report.analysisMode === 'single_day' ? '1d' : 'nd',
        startDate: before.report.selectedStartDate, endDate: before.report.selectedEndDate }, match, raw);
      const presale = own(raw, 'isPrePay');
      if (JSON.stringify(match) !== JSON.stringify(before.row) || !selected ||
          (presale != null && ![0, 1, false, true].includes(presale)) || !!presale !== before.report.includesPresale) return null;
      if (memberPage) {
        if (JSON.stringify(membershipDate(match, raw)) !== JSON.stringify({
          snapshotDate: before.members.snapshotDate, wireDate: before.members.wireDate,
        })) return null;
        return readMembers(before, token, safe);
      }
      const { includesPresale, crowdType, crowdId, industryScope } = before.report;
      const { analysisMode, selectedStartDate, selectedEndDate } = selected;
      return { kind: 'detail', report: { ...safeFields(match, safe), analysisMode, includesPresale, crowdType,
        selectedStartDate: safe(selectedStartDate) ? selectedStartDate : null,
        selectedEndDate: safe(selectedEndDate) ? selectedEndDate : null,
        crowdId: crowdId !== null && safe(crowdId) ? crowdId : null, industryScope } };
    }
    expectedTotal = result.total;
    if (page * pageSize >= expectedTotal) return null;
  }
  return null;
})()`;

export async function readDatabankCommodityReports(page: PageProbe, brandId: string, query: DatabankCommodityReportQuery | null) {
  const result = await evaluateUntilVerification(page, commodityReportExpression(brandId, query, null), 'main', 50_000) as CommodityReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export async function readDatabankCommodityReportMembers(page: PageProbe, brandId: string, memberPage: CommodityMemberPage) {
  const result = await evaluateUntilVerification(page, commodityReportExpression(brandId, null, memberPage), 'main', 400_000) as CommodityReportSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result?.kind === 'members' ? result : null;
}

export const databankItemSetPageSize = 10;
export const databankItemSetRuleLimit = 30;

type ItemSetRow = {
  id: string | null; name: string | null; source: string | null; state: string | null;
  itemCount: number | '10,000+' | null; createdDate: string | null;
};
type ItemSetRule = {
  relation: string | null; selectionLv1: string | number; selectionLv2: string | number | null; values: Record<string, unknown>;
};
type ItemSetSnapshot =
  | { kind: 'list'; total: number | null; hasMore: boolean; rows: ItemSetRow[] }
  | { kind: 'detail'; id: string; name: string; rules: ItemSetRule[] }
  | { failure: 'AUTH_EXPIRED' | 'AUTH_UNVERIFIED' | 'PERMISSION_DENIED' | 'PLATFORM_VERIFICATION' |
      'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' };

const itemSetExpression = (expectedBrand: string, query: { page: number; keyword: string } | null) => String.raw`(async () => {
  ${databankReportReadFunctions(expectedBrand)}
  const query = ${JSON.stringify(query)};
  const pageSize = ${databankItemSetPageSize};
  const deadline = performance.now() + ${REQUEST_TIMEOUT - 1_000};

  function hasItemSetVerification() {
    if (hasVerificationNotice()) return true;
    return [...document.querySelectorAll('.custom-item-create #iframe-wrapper iframe')].filter(overviewNode).some(frame => {
      const document = frame.contentDocument;
      if (!document?.defaultView) return false;
      const getComputedStyle = document.defaultView.getComputedStyle.bind(document.defaultView);
      return ${browserHasVerificationNotice};
    });
  }
  function route() {
    if (location.origin !== ${JSON.stringify(databankOrigin)} ||
        brandId(window.baseConfig?.currentBrandId) !== expectedBrand) return null;
    const [path, raw] = location.hash.split('?', 2);
    if (query) {
      return /^#\/commodityAssetsList\/?$/.test(path) ? { href: location.href } : null;
    }
    const params = new URLSearchParams(raw);
    if (!/^#\/customItem\/?$/.test(path) || params.getAll('id').length !== 1 ||
        params.getAll('status').length !== 1 || params.get('status') !== 'detail') return null;
    const id = crowdIdentifier(params.get('id'));
    return id ? { href: location.href, id } : null;
  }
  function listView() {
    const routeState = route();
    if (!routeState) return null;
    const tables = [...document.querySelectorAll('.box-container .customAnalysisListTable___2cWij .customAnalysis-table___W1vlW table')]
      .filter(overviewNode);
    const roots = new Set(tables.filter(node => [...node.querySelectorAll('th')].some(cell => visibleText(cell) === '商品集名称'))
      .map(table => table.closest('.box-container')));
    if (roots.size !== 1) return null;
    const [root] = roots;
    const owner = committedContext(root, () => false, root);
    return own(owner?.scopeProps, 'tableInfo') && typeof own(owner?.scopeProps, 'searchWord') === 'string'
      ? { ...routeState, root } : null;
  }
  function detailView() {
    const routeState = route();
    if (!routeState?.id) return null;
    const candidates = [...document.querySelectorAll('.custom-item-wrapper')].filter(overviewNode);
    if (candidates.length !== 1) return null;
    const root = candidates[0];
    const owner = committedContext(root, () => false, root);
    const propsQuery = own(own(owner?.scopeProps, 'location'), 'query');
    const name = own(owner?.scopeState, 'itemName');
    const inputs = [...root.querySelectorAll('.custom-item-create-header input.input-item-name, .custom-item-create-header .input-item-name input')]
      .filter(overviewNode);
    if (crowdIdentifier(own(propsQuery, 'id')) !== routeState.id || own(propsQuery, 'status') !== 'detail' ||
        own(owner?.scopeState, 'disabled') !== true || inputs.length !== 1 || !inputs[0].disabled || inputs[0].value !== name ||
        (name !== '' && !validReportName(name))) return null;
    return { ...routeState, root, name };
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
  function key(value) {
    return (typeof value === 'string' && value.trim() && value.length <= 240) || Number.isSafeInteger(value) ? value : null;
  }
  function readRules(data, before, safe) {
    const rawId = own(data, 'id');
    const rawBrand = own(data, 'brandId');
    const payload = own(data, 'condition');
    if ((rawId !== undefined && crowdIdentifier(rawId) !== before.id) ||
        (rawBrand !== undefined && brandId(rawBrand) !== expectedBrand) || typeof payload !== 'string') return null;
    if (payload.length > ${MAX_BOUNDED_RESULT_CHARS}) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    let condition;
    try {
      condition = JSON.parse(payload, (field, value, context) => {
        if (field && (!safe(field) || ['__proto__', 'constructor', 'prototype'].includes(field))) return undefined;
        // Retain an unsafe integer's wire spelling when Chrome supplies it.
        if (typeof value === 'number' && !Number.isFinite(value)) throw new Error();
        if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
          if (typeof context?.source !== 'string') throw new Error();
          value = context.source;
        }
        return (typeof value === 'number' || typeof value === 'string') && !safe(value) ? null : value;
      });
    } catch { return null; }
    if (!before.name || own(condition, 'objectName') !== before.name) return null;
    const entries = own(condition, 'list');
    if (!Array.isArray(entries)) return null;
    if (entries.length > ${databankItemSetRuleLimit}) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    const rules = [];
    for (const [index, entry] of entries.entries()) {
      const lv1 = own(entry, 'selectionLv1');
      const lv2 = own(entry, 'selectionLv2');
      const selectionLv1 = Array.isArray(lv1) ? key(lv1[0]) : null;
      const selectionLv2 = Array.isArray(lv2) ? key(lv2[0]) : null;
      const values = own(entry, 'selectionLv3') ?? {};
      if (selectionLv1 === null || !Array.isArray(lv2) || (lv2.length && selectionLv2 === null) ||
          typeof values !== 'object' || Array.isArray(values)) return null;
      rules.push({ relation: index === 0 ? null : crowdIdentifier(own(entry, 'op')), selectionLv1, selectionLv2, values });
    }
    return { kind: 'detail', id: before.id, name: before.name, rules };
  }

  if (hasItemSetVerification()) return { failure: 'PLATFORM_VERIFICATION' };
  const view = query ? listView : detailView;
  const before = view();
  if (!before) return null;
  const token = databankCsrf();
  if (token === undefined) return { failure: 'AUTH_UNVERIFIED' };
  const safe = token ? csrfShield(token) : () => true;
  if (!safeDatabankIdentity(safe) || !safe(query?.keyword ?? before.name) || (!query && !safe(before.id))) {
    return { failure: 'AUTH_UNVERIFIED' };
  }
  const params = query ? { path: '/api/item/list', fuzzyName: query.keyword, pageIndex: String(query.page), pageSize: String(pageSize) }
    : { path: '/api/item/condition', id: before.id };
  const reply = await readReportPaas(params, deadline, hasItemSetVerification);
  if (reply.failure === 'PLATFORM_VERIFICATION' || hasItemSetVerification()) return { failure: 'PLATFORM_VERIFICATION' };
  if (databankCsrf() !== token) return { failure: 'AUTH_UNVERIFIED' };
  const after = view();
  if (!after || after.root !== before.root || after.href !== before.href || after.name !== before.name) return null;
  if (reply.failure) return reply;
  const result = query ? listRows(reply.data, safe) : readRules(reply.data, before, safe);
  return result ?? (query ? { failure: 'PAGE_READ_FAILED' } : null);
})()`;

export async function readDatabankItemSets(page: PageProbe, brandId: string, query: { page: number; keyword: string } | null) {
  const result = await evaluateUntilVerification(page, itemSetExpression(brandId, query), 'main', MAX_BOUNDED_RESULT_CHARS) as ItemSetSnapshot | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export const databankScoreIncomePageSize = 10;
export const databankScoreAmountPattern = /^-?\d{1,32}(?:\.\d{1,24})?(?:[eE][+-]?\d{1,3})?$/;

type ScoreIncomeRow = {
  incomeDate: string | null;
  expireDate: string | null;
  amount: string | null;
  remainingAmount: string | null;
  sourceName: string | null;
  status: 'active' | 'expired' | null;
  accountName: string | null;
  serviceOrderId: string | null;
  grantPlanDescription: string | null;
};
type ScoreSnapshot = { baseId: string; departmentId: string } & ({ kind: 'balance'; remainingScore: string } |
  { kind: 'income'; total: number; rows: ScoreIncomeRow[] });
type DatabankGroupScope = {
  baseId: string;
  departmentId: string;
  markerValues: Record<'baseId' | 'brandId' | 'departmentId' | 'smartId' | 'databankProjectId', string | number>;
};
type DatabankGroupMarker = Record<keyof DatabankGroupScope['markerValues'], string>;
type DatabankGroupFailure = { failure: CdpPageError['code'] };
const databankGroupPages = { equity: '.equity-page', expireTagManage: '.expireTagManageRoot' } as const;
type DatabankGroupPage = keyof typeof databankGroupPages;

const databankGroupScopeFunctions = (expectedAccount: string, expectedBrand: string, view: DatabankGroupPage) => String.raw`
  ${databankCrowdIdFunction}
  ${brandIdFunction}
  const hasVerificationNotice = () => ${browserHasVerificationNotice};
  const expectedAccount = ${JSON.stringify(expectedAccount)};
  const expectedBrand = ${JSON.stringify(expectedBrand)};

  function scopeId(value) {
    return value === 0 ? '0' : crowdIdentifier(value);
  }
  function currentScope() {
    const config = window.baseConfig;
    if (config?.isGroupExpired || config?.versionInfo?.brandStatus === 'INVALID') return { failure: 'PERMISSION_DENIED' };
    if (!config || config.isDemo) return { failure: 'AUTH_UNVERIFIED' };
    if ((config.nick || config.accountName) !== expectedAccount || brandId(config.currentBrandId) !== expectedBrand) {
      return { failure: 'IDENTITY_MISMATCH' };
    }
    const baseId = scopeId(config.baseId);
    const departmentId = scopeId(config.departmentId);
    const smartId = Number(config.smartId);
    if (!baseId || !departmentId || !scopeId(config.projectId) || !Number.isSafeInteger(smartId) || smartId < 0) {
      return { failure: 'AUTH_UNVERIFIED' };
    }
    return { baseId, departmentId, markerValues: { baseId: config.baseId, brandId: config.currentBrandId,
      departmentId: config.departmentId, smartId, databankProjectId: config.projectId } };
  }
  function routeMatches() {
    return location.origin === ${JSON.stringify(databankOrigin)} && location.pathname === '/' &&
      location.hash.split('?', 1)[0].replace(/\/$/, '') === ${JSON.stringify(`#/${view}`)};
  }
`;

const databankGroupReadFunctions = (expectedAccount: string, expectedBrand: string, scope: DatabankGroupScope, marker: DatabankGroupMarker,
  view: DatabankGroupPage, preciseKeys: string[]) => String.raw`
  ${visibleFunctions}
  ${databankGroupScopeFunctions(expectedAccount, expectedBrand, view)}
  ${assetGetFunction}
  ${databankReplyFailureFunction}
  ${databankPaasDataFunction}
  const scope = ${JSON.stringify(scope)};
  const marker = ${JSON.stringify(marker)};
  const preciseKeys = new Set(${JSON.stringify([...preciseKeys, 'brandId', 'currentBrandId', 'baseId',
    'departmentId', 'projectId', 'databankProjectId', 'smartId'])});

  function scopeMatches(observed) {
    return Object.entries(scope.markerValues).every(([key, id]) => Object.is(observed.markerValues[key], id));
  }
  function markerFailure() {
    const cookies = document.cookie.split(/;\s*/).filter(entry => entry.startsWith('__YSF_SESSION__='));
    if (cookies.length !== 1) return { failure: 'AUTH_UNVERIFIED' };
    try {
      const current = JSON.parse(decodeURIComponent(cookies[0].slice('__YSF_SESSION__='.length)));
      if (!current || typeof current !== 'object' || Array.isArray(current)) return { failure: 'AUTH_UNVERIFIED' };
      return Object.entries(marker).every(([key, fingerprint]) => current[key] === fingerprint)
        ? null : { failure: 'IDENTITY_MISMATCH' };
    } catch {
      return { failure: 'AUTH_UNVERIFIED' };
    }
  }
  function currentRoot() {
    const roots = [...document.querySelectorAll(${JSON.stringify(databankGroupPages[view])})].filter(node =>
      visible(node) && !hasUnmodelledClip(node) && !node.closest(auxiliarySelector + ',[aria-busy="true"]'));
    return roots.length === 1 ? roots[0] : null;
  }
  function replyMatchesScope(record, scope) {
    const { baseId, departmentId, databankProjectId, smartId } = scope.markerValues;
    const expected = { baseId, departmentId, projectId: databankProjectId, databankProjectId, smartId };
    return ['brandId', 'currentBrandId'].every(key => !Object.hasOwn(record, key) || brandId(record[key]) === expectedBrand) &&
      Object.entries(expected).every(([key, id]) => !Object.hasOwn(record, key) || scopeId(record[key]) === scopeId(id));
  }
  function count(value) {
    if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  function label(value, max) {
    return typeof value === 'string' && value.trim() && value.length <= max ? value : null;
  }
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
  if (!routeMatches()) return { failure: 'PAGE_UNSUPPORTED' };
  const root = currentRoot();
  if (!root) return { failure: 'PAGE_READ_FAILED' };
  const href = location.href;
  const role = [window.baseConfig?.isOwner, window.baseConfig?.isWLogin];
  const binding = { baseId: scope.baseId, departmentId: scope.departmentId };
  const signal = AbortSignal.timeout(${REQUEST_TIMEOUT - 1_000});

  function contextFailure() {
    if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    if (location.href !== href || currentRoot() !== root) return { failure: 'PAGE_CHANGED' };
    const observed = currentScope();
    if (observed.failure) return observed;
    if (!scopeMatches(observed) || !Object.is(role[0], window.baseConfig.isOwner) || !Object.is(role[1], window.baseConfig.isWLogin)) {
      return { failure: 'IDENTITY_MISMATCH' };
    }
    return markerFailure();
  }
  async function readGroupPaas(params) {
    const before = contextFailure();
    if (before) return before;
    let responseTooLarge = false;
    const reply = await (async () => {
      const response = await databankGet(${JSON.stringify(databankPaasPath)}, params, signal);
      return readPaasResponse(response, async raw => {
        if (!raw.body) return null;
        const reader = raw.body.getReader();
        const decoder = new TextDecoder();
        const chunks = [];
        let byteCount = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          byteCount += value.byteLength;
          if (byteCount > ${MAX_BOUNDED_RESULT_CHARS}) {
            responseTooLarge = true;
            void reader.cancel().catch(() => {});
            return null;
          }
          chunks.push(decoder.decode(value, { stream: true }));
        }
        chunks.push(decoder.decode());
        const body = chunks.join('');
        try {
          const parsed = JSON.parse(body, (key, value, context) => {
            if (typeof value !== 'number' || !preciseKeys.has(key)) return value;
            return context?.source ?? null;
          });
          if (isRecord(parsed)) return parsed;
        } catch {
          // Verification and login notices can arrive as plain text or HTML.
        }
        return databankPlainReply(body);
      }, true);
    })().catch(() => ({ failure: 'PAGE_READ_FAILED' }));
    if (reply.failure === 'PLATFORM_VERIFICATION') return reply;
    const changed = contextFailure();
    if (changed) return changed;
    if (responseTooLarge) return { failure: 'PAGE_RESULT_TOO_LARGE' };
    return reply.failure === 'PERMISSION_DENIED' ? { ...reply, endpointDenied: true } : reply;
  }
`;

const databankScoreExpression = (expectedAccount: string, expectedBrand: string, scope: DatabankGroupScope,
  marker: DatabankGroupMarker, incomePage: number | null) => String.raw`(async () => {
  ${databankGroupReadFunctions(expectedAccount, expectedBrand, scope, marker, 'equity', ['remainingScore', 'amount', 'remainingAmount', 'fuWuOrderId'])}
  ${databankCalendarFunctions}
  ${databankTimestampDayFunction}
  const requestedPage = ${JSON.stringify(incomePage)};
  const pageSize = ${databankScoreIncomePageSize};
  const amountPattern = ${databankScoreAmountPattern};

  function dateValue(value) {
    return typeof value === 'string' ? value : null;
  }
  function amount(value) {
    return typeof value === 'string' && amountPattern.test(value) ? value : null;
  }
  function incomeRow(row) {
    const { incomeDate, expireDate, sourceName: rawSource, remainingAmount, status: platformStatus } = row;
    const sourceName = label(rawSource, 120);
    const status = platformStatus === true || platformStatus === 1 ? 'active' :
      platformStatus === false || platformStatus === 0 ? 'expired' : null;
    const displayDay = value => {
      const date = typeof value === 'number' ? String(value) : value;
      return typeof date === 'string' && !/^\d{13}$/.test(date) ? timestampDay(date) : null;
    };
    return { incomeDate: displayDay(incomeDate), expireDate: displayDay(expireDate),
      amount: amount(row.amount), remainingAmount: amount(remainingAmount), sourceName, status,
      accountName: sourceName === '天合币兑换' || sourceName === '现金购买' ? label(row.accountName, 240) : null,
      serviceOrderId: sourceName === '现金购买' ? crowdIdentifier(row.fuWuOrderId) : null,
      grantPlanDescription: sourceName === '平台扶持' ? label(row.grantPlanDesc, 500) : null };
  }
  const params = requestedPage === null ? { path: '/api/v1/score/detail' } :
    { path: '/api/v1/score/scoreIncomeList', page: requestedPage, pageSize };
  const reply = await readGroupPaas(params);
  if (reply.failure) return reply;
  const data = reply.data;
  if (!isRecord(data)) return { failure: 'PAGE_READ_FAILED' };
  if (!replyMatchesScope(data, scope)) return { failure: 'IDENTITY_MISMATCH' };
  if (requestedPage === null) {
    const remainingScore = amount(data.remainingScore);
    return remainingScore === null ? { failure: 'PAGE_READ_FAILED' } : { kind: 'balance', ...binding, remainingScore };
  }
  const total = count(data.total);
  const expectedRows = total === null ? null : Math.min(pageSize, Math.max(0, total - (requestedPage - 1) * pageSize));
  if (count(data.page) !== requestedPage || count(data.pageSize) !== pageSize || total === null ||
      !Array.isArray(data.list) || data.list.length !== expectedRows || data.list.some(row => !isRecord(row))) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  if (data.list.some(row => !replyMatchesScope(row, scope))) return { failure: 'IDENTITY_MISMATCH' };
  return { kind: 'income', ...binding, total, rows: data.list.map(incomeRow) };
})()`;

function confirmDatabankGroupSession(cookies: readonly CookieEntry[], scope: DatabankGroupScope) {
  const markers = cookies.filter(cookie => cookie.name === '__YSF_SESSION__');
  if (markers.length !== 1 || markers[0].path !== '/' || markers[0].domain.replace(/^\./, '') !== 'tmall.com') {
    throw new CdpPageError('AUTH_UNVERIFIED');
  }
  let marker: Record<string, unknown>;
  try { marker = JSON.parse(decodeURIComponent(markers[0].value)); }
  catch { throw new CdpPageError('AUTH_UNVERIFIED'); }
  if (!marker || typeof marker !== 'object' || Array.isArray(marker)) throw new CdpPageError('AUTH_UNVERIFIED');
  const fingerprints = Object.entries(scope.markerValues).map(([key, value]) => {
    // The platform's MD5 implementation treats numbers as bytes of their coerced decimal digits.
    const bytes = typeof value === 'number' ? Buffer.from(String(value).split('').map(Number)) : Buffer.from(value);
    const fingerprint = createHash('md5').update(bytes).digest('hex').slice(8, 24);
    if (typeof marker[key] !== 'string') throw new CdpPageError('AUTH_UNVERIFIED');
    if (marker[key] !== fingerprint) throw new CdpPageError('IDENTITY_MISMATCH');
    return [key, fingerprint];
  });
  return Object.fromEntries(fingerprints) as DatabankGroupMarker;
}

async function readDatabankGroupView<T extends object>(page: PageProbe, accountId: string, brandId: string, view: DatabankGroupPage,
  cookies: readonly CookieEntry[], maxChars: number, expression: (scope: DatabankGroupScope, marker: DatabankGroupMarker) => string) {
  const probe = String.raw`(() => {
    ${databankGroupScopeFunctions(accountId, brandId, view)}
    if (hasVerificationNotice()) return { failure: 'PLATFORM_VERIFICATION' };
    return routeMatches() ? currentScope() : { failure: 'PAGE_UNSUPPORTED' };
  })()`;
  const scope = await evaluateUntilVerification(page, probe, 'main', 2000) as DatabankGroupScope | DatabankGroupFailure | null;
  if (!scope) throw new CdpPageError('AUTH_UNVERIFIED');
  if ('failure' in scope) throw new CdpPageError(scope.failure);
  const marker = confirmDatabankGroupSession(cookies, scope);
  const result = await evaluateUntilVerification(page, expression(scope, marker), 'main', maxChars) as T | DatabankGroupFailure | null;
  if (!result) throw new CdpPageError('PAGE_READ_FAILED');
  if ('failure' in result) throw new CdpPageError((result as DatabankGroupFailure).failure);
  return result as T;
}

export async function readDatabankScore(page: PageProbe, accountId: string, brandId: string, incomePage: number | null,
  cookies: readonly CookieEntry[]) {
  return readDatabankGroupView<ScoreSnapshot>(page, accountId, brandId, 'equity', cookies, 40_000,
    (scope, marker) => databankScoreExpression(accountId, brandId, scope, marker, incomePage));
}

export const databankTagExpirationPageLimit = 100;

type TagExpirationPage = { status: 'results' | 'empty' | 'permission_denied'; total: number | null;
  rows: Array<{ id: string; name: string | null }> };
type TagExpirationSnapshot = {
  baseId: string;
  departmentId: string;
  quotaStatus: 'listed' | 'not_listed' | 'permission_denied';
  willExpireCount: number | null;
  subscribed: TagExpirationPage;
  expirationPool: TagExpirationPage;
};

const databankTagExpirationExpression = (expectedAccount: string, expectedBrand: string, scope: DatabankGroupScope,
  marker: DatabankGroupMarker, offset: number, limit: number) => String.raw`(async () => {
  ${databankGroupReadFunctions(expectedAccount, expectedBrand, scope, marker, 'expireTagManage', ['id', 'willExpireCount'])}
  const offset = ${JSON.stringify(offset)};
  const limit = ${JSON.stringify(limit)};
  const bizType = 0;
  const quotaType = 'QUOTA_TAG_NUM';

  function tagPage(rows, isPool) {
    const seen = new Set();
    const selected = [];
    for (const [index, row] of rows.entries()) {
      const id = scopeId(isPool ? row.id : row.tagEname);
      if (!id || seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
      seen.add(id);
      if (index >= offset && index < offset + limit) {
        selected.push({ id, name: label(isPool ? row.identityCname : row.tagCname, 240) });
      }
    }
    return { status: selected.length ? 'results' : 'empty', total: rows.length, rows: selected };
  }

  const replies = [];
  for (const params of [{ path: '/api/v1/package/expire/detail', bizType, quotaType },
    { path: '/quota/resource/expire/tag/list', bizType }, { path: '/quota/resource/expire/list', bizType }]) {
    const reply = await readGroupPaas(params);
    if (reply.failure) {
      if (!reply.endpointDenied) return reply;
      replies.push(null);
      continue;
    }
    if (!Array.isArray(reply.data) || reply.data.some(row => !isRecord(row))) return { failure: 'PAGE_READ_FAILED' };
    if (reply.data.some(row => !replyMatchesScope(row, scope))) return { failure: 'IDENTITY_MISMATCH' };
    replies.push(reply.data);
  }

  const [quotaRows, subscribedRows, poolRows] = replies;
  if (replies.every(reply => reply === null)) return { failure: 'PERMISSION_DENIED' };
  const quotas = quotaRows?.filter(row => row.quotaCode === quotaType) ?? [];
  const willExpireCount = count(quotas[0]?.willExpireCount);
  if (quotas.length > 1 || (quotas.length === 1 && willExpireCount === null)) return { failure: 'PAGE_READ_FAILED' };
  const unavailable = { status: 'permission_denied', total: null, rows: [] };
  const subscribed = subscribedRows === null ? unavailable : tagPage(subscribedRows, false);
  if (subscribed.failure) return subscribed;
  const expirationPool = poolRows === null ? unavailable : tagPage(poolRows, true);
  if (expirationPool.failure) return expirationPool;
  return { ...binding, quotaStatus: quotaRows === null ? 'permission_denied' : quotas.length ? 'listed' : 'not_listed',
    willExpireCount, subscribed, expirationPool };
})()`;

export async function readDatabankTagExpiration(page: PageProbe, accountId: string, brandId: string,
  offset: number, limit: number, cookies: readonly CookieEntry[]) {
  return readDatabankGroupView<TagExpirationSnapshot>(page, accountId, brandId, 'expireTagManage', cookies, 360_000,
    (scope, marker) => databankTagExpirationExpression(accountId, brandId, scope, marker, offset, limit));
}

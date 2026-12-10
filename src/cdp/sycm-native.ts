import { REQUEST_TIMEOUT } from '../config.js';
import { sycmSessionIdentityExpression } from './sycm-session.js';
import {
  browserHasPunishFrame, browserHasRiskControlNotice, browserHasVerificationNotice, CdpPageError,
  riskControlPattern, verificationNoticePattern,
} from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import { decodeReportValue } from './report-sanitizer.js';
import { taobaoVerificationRet } from './taobao-page.js';

const sycmOrigin = 'https://sycm.taobao.com';
const reportDatePath = '/oneauth/api/commDateByLocation.json';
const dailyTrendPath = '/portal/coreIndex/new/trend/v3.json';
const realtimePath = '/portal/live/new/index/overview/v3.json';
const periodTrafficPath = '/flow/new/guide/trend/overview.json';
const periodTradePath = '/bda/tradinganaly/overview/get_summary.json';
const shopSourcesPath = '/flow/v3/overview/shopFlowSourceTop/v4.json';
const productRankingPath = '/cc/item/view/top.json';
export const sycmMarketCategoriesPath = '/mc/common/free/getCateInfo.json';
export const sycmMarketOverviewPath = '/mc/cate/mining/analysis/detail.json';
export const sycmMarketListPaths = {
  shops: '/mc/mq/mkt/shop/offline/rank.json', items: '/mc/mq/mkt/item/offline/rank.json',
  itemTraffic: '/mc/mq/mkt/item/offline/rank/search.json', itemCart: '/mc/mq/mkt/item/offline/rank/purpose.json',
  keywords: '/mc/mq/mkt/keyword/rank/pro.json', priceSegments: '/mc/mq/mkt/priceSeg/list.json',
} as const;
export const sycmMarketInsightPaths = {
  bands: '/mc/mq/mkt/cate/insights/priceseg/analysis.json', bandItems: '/mc/mq/mkt/cate/insights/priceseg/item/hotsale.json',
  attributes: '/mc/mq/cate/insights/prop/list.json', values: '/mc/mq/cate/insights/prop/detail.json',
  attributeItems: '/mc/mq/cate/insights/prop/hotitem/security.json',
} as const;
export const sycmRivalPaths = {
  monitored: '/mc/ci/free/config/rival/shop/getMonitoredListExcludeGreatShop.json',
  performance: '/mc/ci/free/v2/shop/monitor/listShop/page.json',
  metrics: '/mc/mq/rivalShop/analysis/getCoreIndexes.json', trend: '/mc/mq/rivalShop/analysis/getCoreTrend.json',
  top: '/mc/mq/rivalShop/analysis/getTopItems/page.json', activity: '/mc/mq/mkt/offline/rival/operation/summary.json',
  lossItems: '/mc/free/ci/item/view/drain/recognition.json', lossTargets: '/mc/free/ci/shop/getRivalDrain.json',
} as const;
export const sycmShopDetailPaths = {
  daily: '/portal/coreIndex/new/overview/v3.json', promotion: '/portal/board/grow/factor/overview.json',
  search: '/flow/v4/shop/wordAide/drainageSearch.json',
} as const;
export const sycmBenchmarkPaths = { profile: '/portal/shop/getMainCateInfo.json', day: sycmShopDetailPaths.daily,
  trend: dailyTrendPath } as const;
export const sycmProductPaths = {
  overview: '/cc/item/sale/overview.json', trend: '/cc/item/sale/trend.json', sku: '/cc/item/sale/sku/list.json',
  sources: '/flow/item/source/tree/support.json',
} as const;
export const sycmNativeCookieUrls = [reportDatePath, dailyTrendPath, realtimePath, periodTrafficPath, periodTradePath,
  shopSourcesPath, productRankingPath, sycmMarketCategoriesPath, sycmMarketOverviewPath,
  ...Object.values(sycmMarketListPaths), ...Object.values(sycmMarketInsightPaths), ...Object.values(sycmRivalPaths),
  ...Object.values(sycmShopDetailPaths), ...Object.values(sycmProductPaths), sycmBenchmarkPaths.profile]
  .map(path => `${sycmOrigin}${path}`);
export const sycmTrendLimit = 30;
export const sycmPeriodDays = { day: 1, recent7: 7, recent30: 30 } as const;
export type SycmPeriod = keyof typeof sycmPeriodDays;
export const sycmRankingPageSizeLimit = 100;
export const sycmSourceRowLimit = 200;

export const sycmDailyMetrics = {
  payAmt: { field: 'paid_amount', unit: 'currency' },
  payByrCnt: { field: 'paid_buyers', unit: 'count' },
  payRate: { field: 'payment_conversion_rate', unit: 'ratio' },
  payPct: { field: 'paid_per_buyer', unit: 'currency' },
  uv: { field: 'visitor_count', unit: 'count' },
  pv: { field: 'page_views', unit: 'count' },
  payItmCnt: { field: 'paid_items', unit: 'count' },
  cartByrCnt: { field: 'cart_people', unit: 'count' },
  netPaymentAmount: { field: 'net_paid_amount', unit: 'currency' },
  rfdSucAmt: { field: 'successful_refund_amount', unit: 'currency' },
  olderPayAmt: { field: 'returning_buyer_paid_amount', unit: 'currency' },
} as const;

export const sycmRealtimeMetrics = {
  payAmt: sycmDailyMetrics.payAmt,
  payByrCnt: sycmDailyMetrics.payByrCnt,
  payRate: sycmDailyMetrics.payRate,
  payItmCnt: sycmDailyMetrics.payItmCnt,
  payOrdCnt: { field: 'paid_suborders', unit: 'count' },
  uv: sycmDailyMetrics.uv,
  pv: sycmDailyMetrics.pv,
  cartByrCnt: sycmDailyMetrics.cartByrCnt,
  netPaymentAmount: sycmDailyMetrics.netPaymentAmount,
  payAmtRfdRate: { field: 'paid_amount_refund_rate', unit: 'ratio' },
  shopCustomer: { field: 'shop_customers', unit: 'count' },
} as const;

export const sycmPeriodTrafficMetrics = {
  payAmt: sycmDailyMetrics.payAmt,
  payByrCnt: sycmDailyMetrics.payByrCnt,
  payRate: sycmDailyMetrics.payRate,
  payPct: sycmDailyMetrics.payPct,
  uv: sycmDailyMetrics.uv,
  pv: sycmDailyMetrics.pv,
  itmUv: { field: 'product_visitors', unit: 'count' },
  uvValue: { field: 'paid_per_visitor', unit: 'currency' },
  newUv: { field: 'new_visitors', unit: 'count' },
  oldUv: { field: 'returning_visitors', unit: 'count' },
  bounceRate: { field: 'bounce_rate', unit: 'ratio' },
  stayTime: { field: 'average_stay_seconds', unit: 'number' },
  avgPv: { field: 'average_page_views', unit: 'number' },
  cartByrCnt: sycmDailyMetrics.cartByrCnt,
  itmCltByrCnt: { field: 'product_collectors', unit: 'count' },
  shopCltByrCnt: { field: 'shop_followers', unit: 'count' },
  newPayByrCnt: { field: 'new_paid_buyers', unit: 'count' },
  payOldByrCnt: { field: 'returning_paid_buyers', unit: 'count' },
} as const;

export const sycmPeriodTradeMetrics = {
  orderAmt: { field: 'order_amount', unit: 'currency' },
  orderBuyerCnt: { field: 'order_buyers', unit: 'count' },
  orderRate: { field: 'order_conversion_rate', unit: 'ratio' },
  orderToPayRate: { field: 'order_to_payment_rate', unit: 'ratio' },
} as const;

export const sycmSourceMetrics = {
  uv: sycmDailyMetrics.uv,
  pv: sycmDailyMetrics.pv,
  cartByrCnt: sycmDailyMetrics.cartByrCnt,
  itmPayByrCnt: sycmDailyMetrics.payByrCnt,
  payRate: sycmDailyMetrics.payRate,
  payAmt: sycmDailyMetrics.payAmt,
  cltItmCnt: { field: 'collected_items', unit: 'count' },
  payItmCnt: sycmDailyMetrics.payItmCnt,
} as const;

export const sycmRankingMetrics = {
  payAmt: sycmDailyMetrics.payAmt,
  payItmCnt: sycmDailyMetrics.payItmCnt,
  payByrCnt: sycmDailyMetrics.payByrCnt,
  payRate: sycmDailyMetrics.payRate,
  itmUv: { field: 'product_visitors', unit: 'count' },
  itmPv: { field: 'product_views', unit: 'count' },
  seGuideUv: { field: 'search_visitors', unit: 'count' },
  seGuidePayByrCnt: { field: 'search_paid_buyers', unit: 'count' },
  seGuidePayRate: { field: 'search_payment_conversion_rate', unit: 'ratio' },
  itemCartCnt: { field: 'cart_items', unit: 'count' },
  itemCltByrCnt: sycmPeriodTrafficMetrics.itmCltByrCnt,
  crtAmt: sycmPeriodTradeMetrics.orderAmt,
  crtByrCnt: sycmPeriodTradeMetrics.orderBuyerCnt,
  sucRefundAmt: sycmDailyMetrics.rfdSucAmt,
  payPct: sycmDailyMetrics.payPct,
  uvAvgValue: sycmPeriodTrafficMetrics.uvValue,
  itmBounceRate: sycmPeriodTrafficMetrics.bounceRate,
  itmStayTime: sycmPeriodTrafficMetrics.stayTime,
} as const;

export const sycmRankSortFields = {
  paid_amount: 'payAmt', product_visitors: 'itmUv', paid_items: 'payItmCnt',
  payment_conversion_rate: 'payRate', cart_items: 'itemCartCnt', product_collectors: 'itemCltByrCnt',
} as const;
export type SycmRankSort = keyof typeof sycmRankSortFields;

type SycmDailyPoint = {
  date: string;
  metrics: Record<keyof typeof sycmDailyMetrics, string | null>;
};
type TrendResult = { latest: string; end: string; points: SycmDailyPoint[] };
type DateReadiness = { latest: string; tokenFingerprint: string };
export type SycmWindow = DateReadiness & { period: SycmPeriod; start: string; end: string };
type RealtimeResult = { date: string; hasMetrics: boolean; metrics: Record<keyof typeof sycmRealtimeMetrics, string | null> };
type SycmFailure = { failure: CdpPageError['code'] };
type MetricDefinitions = Record<string, { field: string; unit: string }>;
type MetricValues<T extends MetricDefinitions> = Record<keyof T, string | null>;
type PeriodComponent<T extends MetricDefinitions> = {
  denied: boolean;
  hasMetrics: boolean;
  metrics: MetricValues<T>;
};
type SourceRow = {
  parent: number | null; id: string | null; name: string; metrics: MetricValues<typeof sycmSourceMetrics>;
};
type RankRow = {
  id: string; name: string | null; position: number; metrics: MetricValues<typeof sycmRankingMetrics>;
};

const sycmDateFunctions = String.raw`
  function dateLabel(input) {
    if (typeof input !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(input)) return null;
    const date = new Date(input + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === input ? input : null;
  }
  function shanghaiDay(raw) {
    const label = dateLabel(raw);
    if (label) return label;
    if (typeof raw !== 'string' || !/^\d{13}$/.test(raw)) return null;
    return new Date(Number(raw) + 8 * 3_600_000).toISOString().slice(0, 10);
  }
`;

export const sycmNativeFunctions = (accountId: string, storeId: string) => String.raw`
  ${sycmDateFunctions}
  const hasRiskControl = () => ${browserHasRiskControlNotice};
  const hasVerification = () => ${browserHasVerificationNotice} || ${browserHasPunishFrame};
  const riskControlValue = value => typeof value === 'string' && ${riskControlPattern}.test(value);
  const reasonRequiresVerification = value => typeof value === 'string' &&
    (${taobaoVerificationRet}.test(value.toUpperCase()) || ${verificationNoticePattern}.test(value.trim()) ||
      /_____tmd_____|x5secdata|nc-verify|captcha|punish|安全验证|人机验证|验证码|滑块/i.test(value));
  const explicitVerification = /RGV587|FAIL_SYS_USER_VALIDATE|_____tmd_____|x5sec|nc-verify|punish|安全验证|人机验证/i;
  function verificationUrl(value, explicitOnly = false) {
    if (typeof value !== 'string' || !value) return false;
    try {
      const url = new URL(value, location.origin);
      const phases = explicitOnly ? /(?:^|[\/#])(?:verify|punish)(?:[\/.#]|$)/i : /(?:^|[\/#])(?:verify|captcha|punish)(?:[\/.#]|$)/i;
      return ['sec.taobao.com', 'sec.tmall.com'].includes(url.hostname) ||
        phases.test(url.pathname + url.hash) || (explicitOnly ? explicitVerification.test(value) : reasonRequiresVerification(value));
    } catch {
      return explicitOnly ? explicitVerification.test(value) : reasonRequiresVerification(value);
    }
  }
  const requestedStore = ${JSON.stringify(storeId)};
  const requestedAccount = ${JSON.stringify(accountId)};
  const hasObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const decodeValue = ${decodeReportValue.toString()};
  function includesSecret(value, secret) {
    if (!value || !secret) return false;
    const decoded = decodeValue(value);
    return value.includes(secret) || decoded.includes(secret) || decoded.includes(decodeValue(secret));
  }

  if (location.origin !== ${JSON.stringify(sycmOrigin)}) return { failure: 'PAGE_UNSUPPORTED' };
  if (hasRiskControl()) return { failure: 'PLATFORM_RISK_CONTROL' };
  if (hasVerification()) return { failure: 'PLATFORM_VERIFICATION' };
  if (!JSON.parse('0', (_key, _value, context) => context?.source === '0')) return { failure: 'PAGE_READ_FAILED' };
  const token = window.metaCacheData?.legalityToken;
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) return { failure: 'AUTH_UNVERIFIED' };
  if (includesSecret(requestedStore, token) || includesSecret(requestedAccount, token)) return { failure: 'AUTH_UNVERIFIED' };
  const numericToken = decimalParts(token);
  const href = location.href;
  const deadline = AbortSignal.timeout(${REQUEST_TIMEOUT - 1_000});
  function combinedSignal(signals) {
    const combined = new AbortController();
    for (const source of [...signals, deadline]) {
      if (source.aborted) { combined.abort(source.reason); break; }
      source.addEventListener('abort', () => combined.abort(source.reason), { once: true, signal: combined.signal });
    }
    return combined.signal;
  }

  async function currentPageFailure() {
    if (hasRiskControl()) return { failure: 'PLATFORM_RISK_CONTROL' };
    if (hasVerification()) return { failure: 'PLATFORM_VERIFICATION' };
    if (location.href !== href) return { failure: 'PAGE_CHANGED' };
    const observed = await ${sycmSessionIdentityExpression};
    if (hasRiskControl()) return { failure: 'PLATFORM_RISK_CONTROL' };
    if (hasVerification()) return { failure: 'PLATFORM_VERIFICATION' };
    if (location.href !== href) return { failure: 'PAGE_CHANGED' };
    if (observed.state === 'verification') return { failure: hasRiskControl() ? 'PLATFORM_RISK_CONTROL' : 'PLATFORM_VERIFICATION' };
    if (observed.state === 'permission') return { failure: 'PERMISSION_DENIED' };
    if (observed.state === 'login') return { failure: 'AUTH_EXPIRED' };
    if (observed.state !== 'ok' || window.metaCacheData?.legalityToken !== token) return { failure: 'AUTH_UNVERIFIED' };
    return observed.accountId !== requestedAccount || observed.storeId !== requestedStore ? { failure: 'IDENTITY_MISMATCH' } : null;
  }
  async function boundedPageFailure(timeoutMs = 1_500) {
    const check = currentPageFailure().catch(() => null);
    return await Promise.race([check, new Promise(resolve => setTimeout(() => resolve(null), timeoutMs))]);
  }
  function matchesStore(data) {
    return ['shopId', 'storeId'].every(key => !Object.hasOwn(data, key) || data[key] === requestedStore);
  }
  const scalar = raw => hasObject(raw) ? raw.value : raw;
  function itemMatches(data, itemId) {
    return !itemId || ['itemId', 'productId'].every(key => !Object.hasOwn(data, key) || scalar(data[key]) === itemId);
  }
  async function fingerprint() {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  }
  function classifyBody(body) {
    const candidates = [body, body?.content, body?.data, body?.content?.data];
    const checks = candidates.flatMap(item => [item?.code, item?.msg, item?.message, item?.errorCode, item?.errorMsg,
      item?.errorMessage, item?.msg?.globalMessage?.text]);
    if (candidates.some(item => item?.rgv587_flag != null) ||
        checks.some(riskControlValue) || candidates.some(item => riskControlValue(item?.url)) ||
        candidates.some(item => Array.isArray(item?.ret) ? item.ret.some(riskControlValue) : riskControlValue(item?.ret))) {
      return 'PLATFORM_RISK_CONTROL';
    }
    if (checks.some(reasonRequiresVerification) || candidates.some(item => verificationUrl(item?.url)) || candidates.some(item => Array.isArray(item?.ret)
      ? item.ret.some(reasonRequiresVerification) : reasonRequiresVerification(item?.ret))) return 'PLATFORM_VERIFICATION';
    if (checks.some(field => typeof field === 'string' && /必须先登录|请(?:重新|先)登录|登录(?:已)?(?:过期|失效)|must login/i.test(field)) ||
        candidates.some(item => item?.code === 5810 || item?.code === '5810')) return 'AUTH_EXPIRED';
    if (checks.some(field => typeof field === 'string' &&
        /权限不足|没有权限|无权限|没有订购权限|未订购|请(?:先|完成)订购|未开通|请(?:先|完成)开通|无权(?:读取|查看|访问|使用|操作)/.test(field))) {
      return 'PERMISSION_DENIED';
    }
    return null;
  }
  async function read(path, params, { allowArray = false, allowNull = false, expectedItem = null, checkPaging = false } = {}) {
    const changed = await boundedPageFailure();
    if (changed) return changed;
    const url = new URL(path, location.origin);
    url.search = new URLSearchParams({ ...params, token });
    const riskAbort = new AbortController();
    const verificationAbort = new AbortController();
    let noticed = null;
    let resolveNotice;
    const notice = new Promise(resolve => { resolveNotice = resolve; });
    function checkNotices() {
      if (noticed) return noticed;
      if (hasRiskControl()) {
        noticed = { failure: 'PLATFORM_RISK_CONTROL' };
        riskAbort.abort('PLATFORM_RISK_CONTROL');
      } else if (hasVerification()) {
        noticed = { failure: 'PLATFORM_VERIFICATION' };
        verificationAbort.abort('PLATFORM_VERIFICATION');
      }
      if (noticed) resolveNotice(noticed);
      return noticed;
    }
    checkNotices();
    const observer = typeof MutationObserver === 'function' && document.documentElement
      ? new MutationObserver(checkNotices) : undefined;
    observer?.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    // A punish frame can be inserted without the hanging fetch ever rejecting.
    // Poll as a safety net and let the notice win the race below.
    const poll = typeof setInterval === 'function' ? setInterval(checkNotices, 100) : undefined;
    const signal = combinedSignal([riskAbort.signal, verificationAbort.signal]);
    async function pageFailureNow(timeoutMs = 1_500) {
      return await Promise.race([boundedPageFailure(timeoutMs), notice]);
    }
    try {
      const request = (async () => {
        const response = await fetch(url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal,
          headers: { 'x-requested-with': 'XMLHttpRequest' } });
        if (response.type === 'opaqueredirect') return { opaque: true };
        const reader = response.body?.getReader();
        const decoder = new TextDecoder();
        const chunks = [];
        let size = 0;
        if (reader) {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 1_000_000) {
              void reader.cancel().catch(() => {});
              return { tooLarge: true };
            }
            chunks.push(decoder.decode(value, { stream: true }));
          }
        }
        chunks.push(decoder.decode());
        return { response, text: chunks.join('') };
      })();
      // The request may remain pending after a platform deny. Its later
      // rejection is irrelevant once a notice or timeout has won the race.
      request.catch(() => {});
      const outcome = await Promise.race([request, notice]);
      if (outcome.failure) return outcome;
      if (outcome.opaque) return (await pageFailureNow()) ?? { failure: 'AUTH_UNVERIFIED' };
      if (outcome.tooLarge) return (await pageFailureNow()) ?? { failure: 'PAGE_RESULT_TOO_LARGE' };
      const { response, text } = outcome;
      let body;
      try {
        body = JSON.parse(text, (key, value, context) =>
          typeof value === 'number' ? context?.source ?? (key === 'code' ? value : null) : value);
      } catch {
        const plain = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<[^<>]*>/g, '');
        const urls = [...text.matchAll(/\b(?:action|src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
          .map(attribute => attribute[1] ?? attribute[2] ?? attribute[3]);
        if (riskControlValue(plain) || riskControlValue(text) || urls.some(value => riskControlValue(value))) {
          return { failure: 'PLATFORM_RISK_CONTROL' };
        }
        if (explicitVerification.test(plain) || urls.some(value => verificationUrl(value, true))) return { failure: 'PLATFORM_VERIFICATION' };
        if (/login\.(?:taobao|tmall)\.com|loginmyseller|<title[^>]*>[^<]*登录/i.test(text)) return { failure: 'AUTH_EXPIRED' };
        if (reasonRequiresVerification(plain) || /baxia|nocaptcha|captcha|滑块/i.test(text) || urls.some(value => verificationUrl(value))) {
          return { failure: 'PLATFORM_VERIFICATION' };
        }
        body = { msg: plain };
      }
      const failure = classifyBody(body);
      if (failure === 'PLATFORM_VERIFICATION' || failure === 'PLATFORM_RISK_CONTROL') return { failure };
      const drift = await pageFailureNow();
      if (drift) return drift;
      if (failure === 'AUTH_EXPIRED' || response.status === 401) return { failure: 'AUTH_EXPIRED' };
      const envelope = hasObject(body?.content) ? body.content : body;
      const data = envelope?.data;
      const projections = [body, body?.data, envelope, data].filter(hasObject);
      if (projections.some(projection => !matchesStore(projection) || !itemMatches(projection, expectedItem))) {
        return { failure: 'IDENTITY_MISMATCH' };
      }
      if (params.dateRange) {
        const [start, end] = params.dateRange.split('|');
        if (projections.some(projection => !periodMatches(projection, params.dateType, start, end))) return { failure: 'PAGE_READ_FAILED' };
      }
      if (projections.some(projection => !filtersMatch(projection, params,
          ['marketVersion', 'cateId', 'rankType', 'priceSeg', 'kwType', 'keyWord', 'priceRangeId', 'propIds', 'valueIds',
            'rivalUser1Id', 'rivalUser2Id', 'rivalUserId', 'rivalSellerId']))) return { failure: 'PAGE_READ_FAILED' };
      if (checkPaging && projections.some(projection => ['page', 'pageSize'].some(key =>
          Object.hasOwn(projection, key) && valueOf(projection[key], 'count') !== String(params[key])))) return { failure: 'PAGE_READ_FAILED' };
      if (failure === 'PERMISSION_DENIED') return { failure, endpointDenied: true };
      if (failure) return { failure };
      if (!response.ok || (envelope?.code !== '0' && envelope?.code !== 0) || body.hasError || envelope.hasError ||
          (!hasObject(data) && !(allowArray && Array.isArray(data)) && !(allowNull && data === null))) return { failure: 'PAGE_READ_FAILED' };
      return { data };
    } catch {
      if (noticed) return noticed;
      if (riskAbort.signal.aborted) return { failure: 'PLATFORM_RISK_CONTROL' };
      if (verificationAbort.signal.aborted) return { failure: 'PLATFORM_VERIFICATION' };
      return (await pageFailureNow()) ?? { failure: 'PAGE_READ_FAILED' };
    } finally {
      if (poll) clearInterval(poll);
      observer?.disconnect();
    }
  }

  function decimalParts(value) {
    if (typeof value !== 'string') return null;
    const match = /^(-?)(\d{1,32})(?:\.(\d{1,24}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
    if (!match) return null;
    const fraction = match[3] ?? '';
    const digits = (match[2] + fraction).replace(/^0+/, '');
    const significant = digits.replace(/0+$/, '');
    const power = significant ? Number(match[4] ?? 0) - fraction.length + digits.length - significant.length : 0;
    const negative = Boolean(significant && match[1]);
    return { significant, power, negative, canonical: (negative ? '-' : '') + significant + 'e' + power };
  }
  function valueOf(raw, unit) {
    const value = hasObject(raw) ? raw.value : raw;
    const decimal = decimalParts(value);
    if (!decimal || value.includes(token) || decimal.canonical === numericToken?.canonical) return null;
    const { significant, power, negative } = decimal;
    const magnitude = significant.length + power;
    if (unit === 'count') return negative || power < 0 || magnitude > 48 ? null : significant ? significant + '0'.repeat(power) : '0';
    if (unit === 'ratio' && (negative || (magnitude > 0 && (significant !== '1' || power !== 0)))) return null;
    if (unit === 'number' && negative) return null;
    return value;
  }
  function periodMatches(data, dateType, start, end) {
    return (!Object.hasOwn(data, 'dateType') || data.dateType === dateType) &&
      (!Object.hasOwn(data, 'dateRange') || data.dateRange === start + '|' + end) &&
      (!Object.hasOwn(data, 'startDate') || shanghaiDay(data.startDate) === start) &&
      (!Object.hasOwn(data, 'endDate') || shanghaiDay(data.endDate) === end);
  }
  function filtersMatch(data, params, keys) {
    return keys.every(key => !Object.hasOwn(params, key) || !Object.hasOwn(data, key) ||
      String(scalar(data[key]) ?? '') === String(params[key] ?? ''));
  }
`;

export const sycmListFunctions = String.raw`
  const idPattern = /^[1-9]\d{0,31}$/;
  function allowedText(raw, length) {
    const value = scalar(raw);
    if (typeof value !== 'string' || !value.trim() || value.length > length || /[\u0000-\u001f\u007f]/.test(value)) return null;
    if (includesSecret(value, token) || (numericToken && decimalParts(value)?.canonical === numericToken.canonical)) return null;
    return value.trim();
  }
  function metricsFor(fields, row) {
    return Object.fromEntries(fields.map(([key, unit]) => [key, valueOf(row[key], unit)]));
  }
`;

const sycmReadinessExpression = (accountId: string, storeId: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  const availability = await read(${JSON.stringify(reportDatePath)}, { locationCodes: 'flow_monitor_overview' });
  if (availability.failure) return availability;
  const dateView = availability.data.flow_monitor_overview;
  if (!hasObject(dateView)) return { failure: 'PAGE_READ_FAILED' };
  if (!matchesStore(dateView)) return { failure: 'IDENTITY_MISMATCH' };
  const latest = dateLabel(dateView.updateDay);
  if (!latest || latest.includes(token)) return { failure: 'PAGE_READ_FAILED' };
  const tokenFingerprint = await fingerprint();
  return (await boundedPageFailure()) ?? { latest, tokenFingerprint };
})()`;

const sycmDailyExpression = (end: string, tokenFingerprint: string, accountId: string, storeId: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  if (await fingerprint() !== ${JSON.stringify(tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const end = ${JSON.stringify(end)};
  const trend = await read(${JSON.stringify(dailyTrendPath)}, { dateType: 'day', dateRange: end + '|' + end, device: 0 });
  if (trend.failure) return trend;
  const self = trend.data.self;
  if (!hasObject(self) || !Array.isArray(self.statDate)) return { failure: 'PAGE_READ_FAILED' };
  if (!matchesStore(self)) return { failure: 'IDENTITY_MISMATCH' };
  if (!periodMatches(self, 'day', end, end)) return { failure: 'PAGE_READ_FAILED' };
  const days = self.statDate.map(shanghaiDay);
  const earliest = Date.parse(end) - (${sycmTrendLimit} - 1) * 86_400_000;
  if (days.length > ${sycmTrendLimit} || (days.length && days.at(-1) !== end) ||
      days.some((date, index) => !date || date.includes(token) || Date.parse(date) < earliest ||
        (index > 0 && date <= days[index - 1]))) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  const fields = ${JSON.stringify(Object.entries(sycmDailyMetrics).map(([key, config]) => [key, config.unit]))};
  if (fields.some(([key]) => self[key] != null && (!Array.isArray(self[key]) || self[key].length !== days.length))) {
    return { failure: 'PAGE_READ_FAILED' };
  }
  return { points: days.map((date, index) => ({ date,
    metrics: Object.fromEntries(fields.map(([key, unit]) => [key, valueOf(self[key]?.[index], unit)])) })) };
})()`;

const sycmRealtimeExpression = (accountId: string, storeId: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  const date = shanghaiDay(String(Date.now()));
  const reply = await read(${JSON.stringify(realtimePath)}, { dateType: 'today' });
  if (reply.failure) return reply;
  if (!date || date.includes(token) || shanghaiDay(String(Date.now())) !== date) return { failure: 'PAGE_CHANGED' };
  const direct = reply.data.today;
  const nested = reply.data.data?.today;
  if (direct != null && nested != null) return { failure: 'PAGE_READ_FAILED' };
  const today = direct ?? nested;
  if (!hasObject(today)) return { failure: 'PAGE_READ_FAILED' };
  if (!matchesStore(today) || (hasObject(reply.data.data) && !matchesStore(reply.data.data))) return { failure: 'IDENTITY_MISMATCH' };
  if (today.statDate != null && shanghaiDay(today.statDate) !== date) return { failure: 'PAGE_READ_FAILED' };
  const fields = ${JSON.stringify(Object.entries(sycmRealtimeMetrics).map(([key, config]) => [key, config.unit]))};
  return { date, hasMetrics: fields.some(([key]) => today[key] != null),
    metrics: Object.fromEntries(fields.map(([key, unit]) => [key, valueOf(today[key], unit)])) };
})()`;

const periodComponentExpression = (accountId: string, storeId: string, tokenFingerprint: string, period: SycmPeriod,
  start: string, end: string, component: 'traffic' | 'trade') => {
  const definitions = component === 'traffic' ? sycmPeriodTrafficMetrics : sycmPeriodTradeMetrics;
  const path = component === 'traffic' ? periodTrafficPath : periodTradePath;
  return String.raw`(async () => {
    ${sycmNativeFunctions(accountId, storeId)}
    if (await fingerprint() !== ${JSON.stringify(tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
    const dateType = ${JSON.stringify(period)};
    const start = ${JSON.stringify(start)};
    const end = ${JSON.stringify(end)};
    const dateRange = start + '|' + end;
    const reply = await read(${JSON.stringify(path)}, { dateType, dateRange, device: 0 });
    const fields = ${JSON.stringify(Object.entries(definitions).map(([key, config]) => [key, config.unit]))};
    if (reply.endpointDenied) return { denied: true, hasMetrics: false, metrics: Object.fromEntries(fields.map(([key]) => [key, null])) };
    if (reply.failure) return reply;
    const report = reply.data;
    if (!periodMatches(report, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
    return { denied: false, hasMetrics: fields.some(([key]) => report[key] != null),
      metrics: Object.fromEntries(fields.map(([key, unit]) => [key, valueOf(report[key], unit)])) };
  })()`;
};

const shopSourcesExpression = (accountId: string, storeId: string, window: SycmWindow, limit: number, itemId?: string) => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { period: dateType, start, end } = ${JSON.stringify({ period: window.period, start: window.start, end: window.end })};
  const limit = ${limit};
  const itemId = ${JSON.stringify(itemId ?? null)};
  const base = { dateType, dateRange: start + '|' + end, page: 1, pageSize: limit, order: 'desc', orderBy: 'uv' };
  const reply = itemId
    ? await read(${JSON.stringify(sycmProductPaths.sources)}, { ...base, itemId, flowBizType: 'classic', crowdType: 'all',
      indexCode: 'uv,cltItmCnt,payByrCnt,payRate,payAmt' }, { allowArray: true, expectedItem: itemId, checkPaging: true })
    : await read(${JSON.stringify(shopSourcesPath)}, { ...base, device: 2, flowBizType: 'all', pageType: 'all',
      indexCode: 'uv,itmPayByrCnt,payRate' }, { allowArray: true, checkPaging: true });
  if (reply.failure) return reply;
  const report = reply.data;
  if (!periodMatches(report, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
  if (!itemMatches(report, itemId)) return { failure: 'IDENTITY_MISMATCH' };
  const fields = ${JSON.stringify(Object.entries(sycmSourceMetrics).map(([key, config]) => [key, config.unit]))};
  const metadata = ['shopId', 'storeId', 'itemId', 'productId', 'dateType', 'dateRange', 'startDate', 'endDate', 'recordCount', 'page', 'pageSize'];
  const roots = Array.isArray(report) ? report : Object.hasOwn(report, 'data') ? report.data :
    Object.entries(report).filter(([key]) => !metadata.includes(key)).map(([, value]) => value);
  if (!Array.isArray(roots) || (Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== '1') ||
      (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(limit))) return { failure: 'PAGE_READ_FAILED' };
  const rows = [];
  let scanned = 0;
  let truncated = roots.length > limit;
  let scopeDrift = false;
  let periodDrift = false;
  function add(row, parent, depth) {
    if (++scanned > ${sycmSourceRowLimit} || depth > 4) { truncated = true; return; }
    if (!hasObject(row)) { truncated = true; return; }
    if (!matchesStore(row) || !itemMatches(row, itemId)) { scopeDrift = true; return; }
    if (!periodMatches(row, dateType, start, end)) { periodDrift = true; return; }
    const name = allowedText(row.pageName, 200);
    if (!name) { truncated = true; return; }
    const id = allowedText(row.pageId, 64);
    const index = rows.length;
    rows.push({ parent, id: id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null, name,
      metrics: metricsFor(fields, { ...row, itmPayByrCnt: row.itmPayByrCnt ?? row.payByrCnt }) });
    if (Array.isArray(row.children)) {
      for (const child of row.children) {
        if (scanned >= ${sycmSourceRowLimit} || scopeDrift || periodDrift) { truncated = true; break; }
        add(child, index, depth + 1);
      }
    } else if (row.children != null) { truncated = true; }
  }
  for (const row of roots.slice(0, limit)) {
    if (scanned >= ${sycmSourceRowLimit} || scopeDrift || periodDrift) { truncated = true; break; }
    add(row, null, 1);
  }
  if (scopeDrift) return { failure: 'IDENTITY_MISMATCH' };
  if (periodDrift) return { failure: 'PAGE_READ_FAILED' };
  return { rows, rowCount: roots.length, truncated };
})()`;

const productRankingExpression = (accountId: string, storeId: string, window: SycmWindow,
  orderBy: typeof sycmRankSortFields[SycmRankSort], page: number, pageSize: number, itemFilter = '') => String.raw`(async () => {
  ${sycmNativeFunctions(accountId, storeId)}
  ${sycmListFunctions}
  if (await fingerprint() !== ${JSON.stringify(window.tokenFingerprint)}) return { failure: 'AUTH_UNVERIFIED' };
  const { period: dateType, start, end } = ${JSON.stringify({ period: window.period, start: window.start, end: window.end })};
  const page = ${page};
  const pageSize = ${pageSize};
  const orderBy = ${JSON.stringify(orderBy)};
  const keyword = ${JSON.stringify(itemFilter)};
  if (keyword && (!idPattern.test(keyword) || !allowedText(keyword, 32))) return { failure: 'REPORT_FILTER_INVALID' };
  const reply = await read(${JSON.stringify(productRankingPath)}, { dateType, dateRange: start + '|' + end, device: 0,
    page, pageSize, order: 'desc', orderBy, compareType: 'cycle', keyword, follow: 'false', cateId: '', cateLevel: '',
    indexCode: 'payAmt,sucRefundAmt,payItmCnt' }, { checkPaging: true });
  if (reply.failure) return reply;
  const report = reply.data;
  if (!periodMatches(report, dateType, start, end) || !Array.isArray(report.data) || report.data.length > pageSize ||
      (Object.hasOwn(report, 'page') && valueOf(report.page, 'count') !== String(page)) ||
      (Object.hasOwn(report, 'pageSize') && valueOf(report.pageSize, 'count') !== String(pageSize)) ||
      (Object.hasOwn(report, 'orderBy') && report.orderBy !== orderBy) ||
      (Object.hasOwn(report, 'order') && report.order !== 'desc')) return { failure: 'PAGE_READ_FAILED' };
  const total = report.recordCount == null ? null : valueOf(report.recordCount, 'count');
  const offset = (page - 1) * pageSize;
  if (total !== null && report.data.length && BigInt(total) < BigInt(offset + report.data.length)) return { failure: 'PAGE_READ_FAILED' };
  const fields = ${JSON.stringify(Object.entries(sycmRankingMetrics).map(([key, config]) => [key, config.unit]))};
  const rows = [];
  const seen = new Set();
  for (const [index, row] of report.data.entries()) {
    if (!hasObject(row)) continue;
    const item = hasObject(row.item) ? row.item : {};
    if (!matchesStore(row) || !matchesStore(item)) return { failure: 'IDENTITY_MISMATCH' };
    if (!periodMatches(row, dateType, start, end)) return { failure: 'PAGE_READ_FAILED' };
    const nestedId = scalar(item.itemId);
    const rowId = scalar(row.itemId);
    if (nestedId != null && rowId != null && nestedId !== rowId) return { failure: 'PAGE_READ_FAILED' };
    const id = allowedText(nestedId ?? rowId, 32);
    if (!id || !idPattern.test(id)) continue;
    if (seen.has(id)) return { failure: 'PAGE_READ_FAILED' };
    seen.add(id);
    rows.push({ id, name: allowedText(item.title, 300), position: offset + index + 1,
      metrics: metricsFor(fields, { ...row, itmStayTime: row.itmStayTime ?? row.stayTimeAvg }) });
  }
  return { rows, total, rowCount: report.data.length };
})()`;

function requiresManualVerification(value: unknown): boolean {
  return value !== null && typeof value === 'object' && 'failure' in value && value.failure === 'PLATFORM_VERIFICATION';
}

export async function readSycmProductWindow(page: PageProbe, identity: PageIdentity & { storeId: string }, period: SycmPeriod,
  endDate: string | undefined, itemId: string, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmWindow(page, identity, period, endDate, confirmCookieScope);
  const { rows } = await evaluateSycmReport<{ rows: RankRow[] }>(page,
    productRankingExpression(identity.accountId, identity.storeId, window, sycmRankSortFields.paid_amount, 1, 20, itemId));
  if (!rows.some(row => row.id === itemId)) throw new CdpPageError('PERMISSION_DENIED');
  await confirmCookieScope();
  return window;
}

export async function readSycmProductSources(page: PageProbe, identity: PageIdentity & { storeId: string }, period: SycmPeriod,
  endDate: string | undefined, itemId: string, limit: number, confirmCookieScope: () => Promise<void>) {
  const window = await readSycmProductWindow(page, identity, period, endDate, itemId, confirmCookieScope);
  const list = await evaluateSycmReport<{ rows: SourceRow[]; rowCount: number; truncated: boolean }>(page,
    shopSourcesExpression(identity.accountId, identity.storeId, window, limit, itemId));
  return { latest: window.latest, start: window.start, end: window.end, ...list };
}

export async function evaluateSycmReport<T extends object>(page: PageProbe, expression: string): Promise<T> {
  const result = await page.evaluate(expression, 'main', 1_000_000, requiresManualVerification) as T | SycmFailure | null;
  if (!result) throw new CdpPageError('PAGE_READ_FAILED');
  if ('failure' in result) throw new CdpPageError((result as SycmFailure).failure);
  return result as T;
}

export async function readSycmDailyTrend(page: PageProbe, identity: PageIdentity, endDate: string | undefined,
  confirmCookieScope: () => Promise<void>): Promise<TrendResult> {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const { accountId, storeId } = identity;
  const { latest, tokenFingerprint } = await evaluateSycmReport<DateReadiness>(page, sycmReadinessExpression(accountId, storeId));
  const end = endDate ?? latest;
  if (end > latest) throw new CdpPageError('REPORT_FILTER_INVALID');
  await confirmCookieScope();
  const { points } = await evaluateSycmReport<Pick<TrendResult, 'points'>>(page, sycmDailyExpression(end, tokenFingerprint, accountId, storeId));
  return { latest, end, points };
}

export async function readSycmRealtime(page: PageProbe, identity: PageIdentity): Promise<RealtimeResult> {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return evaluateSycmReport<RealtimeResult>(page, sycmRealtimeExpression(identity.accountId, identity.storeId));
}

export async function readSycmWindow(page: PageProbe, identity: PageIdentity & { storeId: string }, period: SycmPeriod,
  endDate: string | undefined, confirmCookieScope: () => Promise<void>): Promise<SycmWindow> {
  const { latest, tokenFingerprint } = await evaluateSycmReport<DateReadiness>(page, sycmReadinessExpression(identity.accountId, identity.storeId));
  const end = endDate ?? latest;
  const start = new Date(Date.parse(end) - (sycmPeriodDays[period] - 1) * 86_400_000).toISOString().slice(0, 10);
  if (end > latest || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(start)) throw new CdpPageError('REPORT_FILTER_INVALID');
  await confirmCookieScope();
  return { latest, start, end, period, tokenFingerprint };
}

export async function readSycmPeriodOverview(page: PageProbe, identity: PageIdentity, period: SycmPeriod,
  endDate: string | undefined, confirmCookieScope: () => Promise<void>) {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const { accountId, storeId } = identity;
  const { latest, start, end, tokenFingerprint } = await readSycmWindow(page, { ...identity, storeId }, period, endDate, confirmCookieScope);
  const traffic = await evaluateSycmReport<PeriodComponent<typeof sycmPeriodTrafficMetrics>>(page,
    periodComponentExpression(accountId, storeId, tokenFingerprint, period, start, end, 'traffic'));
  await confirmCookieScope();
  const trade = await evaluateSycmReport<PeriodComponent<typeof sycmPeriodTradeMetrics>>(page,
    periodComponentExpression(accountId, storeId, tokenFingerprint, period, start, end, 'trade'));
  if (traffic.denied && trade.denied) throw new CdpPageError('PERMISSION_DENIED');
  return { latest, start, end, traffic, trade };
}

export async function readSycmShopSources(page: PageProbe, identity: PageIdentity, period: SycmPeriod,
  endDate: string | undefined, limit: number, confirmCookieScope: () => Promise<void>) {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const { accountId, storeId } = identity;
  const window = await readSycmWindow(page, { ...identity, storeId }, period, endDate, confirmCookieScope);
  const list = await evaluateSycmReport<{ rows: SourceRow[]; rowCount: number; truncated: boolean }>(page,
    shopSourcesExpression(accountId, storeId, window, limit));
  return { latest: window.latest, start: window.start, end: window.end, ...list };
}

export async function readSycmProductRanking(page: PageProbe, identity: PageIdentity, period: SycmPeriod, endDate: string | undefined,
  sort: SycmRankSort, pageNumber: number, pageSize: number, confirmCookieScope: () => Promise<void>) {
  if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  const { accountId, storeId } = identity;
  const window = await readSycmWindow(page, { ...identity, storeId }, period, endDate, confirmCookieScope);
  const list = await evaluateSycmReport<{ rows: RankRow[]; rowCount: number; total: string | null }>(page,
    productRankingExpression(accountId, storeId, window, sycmRankSortFields[sort], pageNumber, pageSize));
  return { latest: window.latest, start: window.start, end: window.end, ...list };
}

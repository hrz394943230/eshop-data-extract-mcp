import { storedAccountIdPattern } from '../cookie/types.js';
import { evaluateJztRead, jztLoginUrl as loginUrl, jztApiOrigin, jztAtomsOrigin as atomsOrigin, isJztFinance, jztConsumptionPaths,
  jztAtomsBrowserRequest, jztBrowserHasVerificationPayload, jztFinanceHash, jztFinancePagePath, jztFinanceRootId, jztOrigin,
  jztPassportVerificationPath, jztReportDimension, jztReportPagePath,
  jztReportRoutes, jztStorePromotionPage, jztStorePromotionPages, jztStorePromotionPaths } from './jd-jzt-report-page.js';
import { jztSwaBrowserRequest, jztSwaPagePath, jztSwaPages, jztSwaPaths, jztSwaReportPage } from './jd-jzt-swa-page.js';
import { jztOffsiteBrowserRequest, jztOffsitePage, jztOffsitePagePath, jztOffsitePaths } from './jd-jzt-offsite-page.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';

export { jztOrigin };
const atomsPaths = { card: '/financecore/user/card', spend: '/reweb/common/index/overview' } as const;
const urls = { login: loginUrl, card: atomsOrigin + atomsPaths.card, spend: atomsOrigin + atomsPaths.spend } as const;
export const jztCookieUrls = [...Object.values(urls), ...Object.values(jztReportRoutes).map(route => jztApiOrigin + route.api),
  ...Object.values(jztConsumptionPaths).map(path => atomsOrigin + path),
  ...[...new Set([...Object.values(jztSwaPaths), ...Object.values(jztOffsitePaths), ...Object.values(jztStorePromotionPaths)])]
    .map(path => jztApiOrigin + path)];
const homePath = /^\/home\/?$/;
const homeHash = /^(?:#\/(?:index\/?(?:\?.*)?)?)?$/;
const noAuthHash = /^#\/no\/auth(?:\/jst)?\/?$/;
export const jztSpendAmountPattern = /^-?\d{1,30}(?:\.\d{1,20})?$/;

type RecordValue = Record<string, unknown>;
type JztRoute = 'login' | 'card' | 'spend';
type JztReportSurface = { kind: 'kuaiche'; pathname: RegExp; hash: string; legacyOnly: boolean }
  | { kind: 'swa' | 'finance'; pathname: RegExp; hash: string }
  | (NonNullable<ReturnType<typeof jztOffsitePage>> & { kind: 'offsite'; pathname: RegExp });
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as RecordValue : undefined;
const account = (value: unknown) => typeof value === 'string' && storedAccountIdPattern.test(value) ? value : undefined;
const identityEvidence = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined;
const fields = {
  login: ['pin', 'userId'],
  card: ['loginPin', 'userId', 'originMasterPin'],
  spend: ['total', 'msa', 'swa', 'zhanwai'],
} as const;

export function isJztHome(url: URL) {
  return url.origin === jztOrigin && homePath.test(url.pathname) && homeHash.test(url.hash);
}

function reportSurface(url: URL): JztReportSurface | undefined {
  if (isJztFinance(url)) return { kind: 'finance', pathname: jztFinancePagePath, hash: jztFinanceHash };
  const kuaiche = jztReportDimension(url);
  if (kuaiche) {
    const route = jztReportRoutes[kuaiche];
    return { kind: 'kuaiche', pathname: jztReportPagePath, hash: '#' + route.path, legacyOnly: 'legacyOnly' in route };
  }
  const storePromotion = jztStorePromotionPage(url);
  if (storePromotion) return { kind: 'kuaiche', pathname: jztReportPagePath, hash: '#' + jztStorePromotionPages[storePromotion], legacyOnly: true };
  const swa = jztSwaReportPage(url);
  if (swa) return { kind: 'swa', pathname: jztSwaPagePath, hash: '#' + jztSwaPages[swa] };
  const offsite = jztOffsitePage(url);
  if (offsite) return { ...offsite, kind: 'offsite', pathname: jztOffsitePagePath };
}

async function requestPin(page: PageProbe, url: string) {
  const entries = await page.readCookies([url], false);
  try {
    const pins = new Set(entries.filter(cookie => cookie.name === 'pin').map(cookie => decodeURIComponent(cookie.value)));
    if (pins.size === 0) return null;
    const [pin] = pins;
    if (pins.size === 1 && storedAccountIdPattern.test(pin)) return pin;
  } catch { /* Invalid account cookies cannot define a report scope. */ }
  throw new CdpPageError('IDENTITY_MISMATCH');
}

export async function assertJztRequestPin(page: PageProbe, reportUrl: string) {
  const [profilePin, reportPin] = await Promise.all([requestPin(page, loginUrl), requestPin(page, reportUrl)]);
  if (profilePin !== reportPin) throw new CdpPageError('IDENTITY_MISMATCH');
}

async function assertHomeRequestPins(page: PageProbe, accountId: string) {
  const pins = await Promise.all([urls.login, urls.card, urls.spend].map(url => requestPin(page, url)));
  if (pins.some(pin => pin !== null && pin !== accountId)) throw new CdpPageError('IDENTITY_MISMATCH');
}

const userId = (value: unknown) => {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^[1-9]\d{0,29}$/.test(id) ? id : undefined;
};

export function jztPageDefinition(base: PageDefinition): PageDefinition {
  const classify: PageDefinition['classify'] = url => {
    if (url.origin === 'https://passport.jd.com' && jztPassportVerificationPath.test(url.pathname) && !url.username && !url.password) {
      return 'verification';
    }
    if (url.origin === 'https://passport.jd.com' && url.pathname === '/new/login.aspx') {
      const redirects = url.searchParams.getAll('ReturnUrl');
      try {
        if (redirects.length === 1) {
          const target = new URL(redirects[0]);
          if (isJztHome(target) || reportSurface(target)) return 'login';
        }
      }
      catch { /* A malformed redirect does not identify a reporting page. */ }
    }
    const state = base.classify(url);
    if (state !== 'supported') return state;
    if (['/gw', '/gw/', '/gw/index'].includes(url.pathname)) return 'login';
    if (['/static/notpop.html', '/school/no-permission'].includes(url.pathname) ||
        ((homePath.test(url.pathname) || jztReportPagePath.test(url.pathname) || jztSwaPagePath.test(url.pathname) ||
          jztOffsitePagePath.test(url.pathname) || jztFinancePagePath.test(url.pathname)) &&
          noAuthHash.test(url.hash.split('?')[0]))) return 'permission';
    return state;
  };
  return {
    classify,
    async identify(page) {
      const href = await page.evaluate('location.href');
      if (typeof href !== 'string') return base.identify(page);
      const url = new URL(href);
      const report = reportSurface(url);
      if (!report && !isJztHome(url)) return base.identify(page);
      const login = await requestJzt(page, 'login', report && report.kind !== 'finance' ? { requestFrom: 0 } : {}, report);
      const accountId = account(login.data?.pin);
      if (!accountId) throw new CdpPageError('AUTH_UNVERIFIED');
      const pageAccountId = identityEvidence(login.pageAccountId);
      if (pageAccountId && pageAccountId !== accountId) throw new CdpPageError('IDENTITY_MISMATCH');
      if (report && !pageAccountId) throw new CdpPageError('AUTH_UNVERIFIED');
      const finance = report?.kind === 'finance';
      const reportCard = report?.kind === 'swa' ? jztApiOrigin + jztSwaPaths.card : report?.kind === 'offsite'
        ? jztApiOrigin + jztOffsitePaths.card : finance ? urls.card : null;
      if (!report) await assertHomeRequestPins(page, accountId);
      if (reportCard) await assertJztRequestPin(page, reportCard);
      const card = await requestJzt(page, 'card', finance ? { returnPartbFlag: true } : {}, report);
      if (!report) await assertHomeRequestPins(page, accountId);
      if (reportCard) await assertJztRequestPin(page, reportCard);
      const masterAccountId = account(card.data?.originMasterPin);
      const loginUserId = userId(login.data?.userId);
      const cardUserId = userId(card.data?.userId);
      const financePin = finance ? identityEvidence(card.data?.pin) : undefined;
      const cardPin = identityEvidence(card.data?.loginPin) ?? financePin;
      if (!masterAccountId || (!(loginUserId && cardUserId) && !cardPin)) throw new CdpPageError('AUTH_UNVERIFIED');
      const pageMasterId = identityEvidence(login.pageMasterId);
      if ((cardPin && cardPin !== accountId) || (financePin && financePin !== accountId) ||
          (loginUserId && cardUserId && loginUserId !== cardUserId) ||
          (pageMasterId && pageMasterId !== masterAccountId)) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      return { accountId, masterAccountId };
    },
  };
}

async function requestJzt(page: PageProbe, route: JztRoute, body: Record<string, string | number | boolean> = {}, report?: JztReportSurface) {
  const swaPath = report?.kind === 'swa' ? (route === 'login' ? new URL(loginUrl).pathname : jztSwaPaths.card) : null;
  const offsite = report?.kind === 'offsite' ? { mediaId: report.mediaId, system: report.system,
    path: route === 'login' ? new URL(loginUrl).pathname : jztOffsitePaths.card } : null;
  const response = object(await evaluateJztRead(page, `(async () => {
    const reportHash = ${JSON.stringify(report?.hash ?? null)};
    const swaPath = ${JSON.stringify(swaPath)};
    const offsite = ${JSON.stringify(offsite)};
    const finance = ${report?.kind === 'finance'};
    if (location.origin !== ${JSON.stringify(jztOrigin)} || (reportHash ?
        (!${report?.pathname ?? jztReportPagePath}.test(location.pathname) || location.hash.split('?')[0] !== reportHash ||
          new URLSearchParams(location.search).has('trafficSource') || new URLSearchParams(location.hash.split('?')[1]).has('trafficSource')) :
        (!${homePath}.test(location.pathname) || !${homeHash}.test(location.hash)))) return { state: 'unsupported' };
    const needsVerification = () => ${browserHasVerificationNotice};
    const verification = { state: 'verification', verification: true };
    const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
    if (needsVerification()) return verification;
    if (${report?.kind === 'kuaiche' && report.legacyOnly} && window.__FE_REPORT_VUE3_ENABLED__ === true) {
      return { state: 'unsupported' };
    }
    if (finance && (window.top !== window || window.TrafficSourceHandler?.IS_AKSO)) return { state: 'unsupported' };
    const route = ${JSON.stringify(route)};
    const target = ${JSON.stringify(route === 'login' && report?.kind === 'finance' ? urls.login + '?requestFrom=0' : urls[route])};
    const atomsPath = ${JSON.stringify(route === 'login' ? null : atomsPaths[route])};
    const body = ${JSON.stringify(body)};
    const fields = ${JSON.stringify(route === 'card' && report?.kind === 'finance' ? [...fields.card, 'pin'] : fields[route])};
    const scalar = value => typeof value === 'string' || typeof value === 'number' || value === null ? value : false;
    // Preserve exact money values and large account identifiers in numeric JSON fields.
    function parse(raw) {
      const exactFields = route === 'spend' ? fields : ['userId'];
      return JSON.parse(raw, (key, value, context) => typeof value === 'number' && exactFields.includes(key)
        ? (context?.source ?? false) : value);
    }
    function select(status, reply) {
      if (needsVerification() || hasVerificationPayload(reply)) return verification;
      const data = reply?.data;
      const validObject = data && typeof data === 'object' && !Array.isArray(data);
      const pageStore = offsite ? document.getElementById('app')?.__vue__?.$root?.$store : finance
        ? document.getElementById(${JSON.stringify(jztFinanceRootId)})?.__vue__?.$root?.$store : window.Store;
      const state = route === 'login' && (!finance || pageStore === window.Store) ? pageStore?.state : null;
      return {
        state: 'reply', status, code: scalar(reply?.code), subCode: scalar(reply?.subCode), hasSubCode: Object.hasOwn(reply ?? {}, 'subCode'),
        notLogin: reply?.error === 'NotLogin',
        pageAccountId: scalar(reportHash && !swaPath && !offsite && !finance ? state?.user?.pin : state?.pin),
        pageMasterId: scalar(finance ? state?.userInfo?.originMasterPin : offsite ? state?.userCardInfos?.originMasterPin :
          swaPath ? state?.userCardInfo?.originMasterPin : state?.masterPin),
        data: validObject ? Object.fromEntries(fields.filter(field => Object.hasOwn(data, field)).map(field => [field, scalar(data[field])])) : null,
        emptyData: data == null,
        hasOtherData: validObject && Object.keys(data).some(field => !fields.includes(field)),
      };
    }
    ${swaPath ? jztSwaBrowserRequest : ''}
    ${offsite ? jztOffsiteBrowserRequest : ''}
    ${jztAtomsBrowserRequest}
    const signal = AbortSignal.timeout(9500);
    try {
      if (swaPath || offsite) {
        const reply = offsite ? await postOffsiteReport(offsite.path, body, offsite, needsVerification)
          : await postSwaReport(swaPath, body, needsVerification);
        if (needsVerification()) return verification;
        if (reply.state !== 'reply') return reply;
        if (typeof reply.text !== 'string') return { state: 'failure', status: reply.status };
        const oversized = reply.text.length > 64_000;
        let data;
        try { data = oversized ? JSON.parse(reply.text) : parse(reply.text); }
        catch { return { state: 'failure', status: reply.status }; }
        if (oversized) return hasVerificationPayload(data) ? verification : { state: 'failure', status: reply.status };
        return select(reply.status, data);
      }
      if (atomsPath) {
        const reply = await postAtomsRead(atomsPath, body, target, signal, needsVerification);
        if (reply.state !== 'reply') return reply;
        let data;
        try { data = parse(reply.text); } catch { return { state: 'failure', status: reply.status }; }
        return select(reply.status, data);
      }
      const nav = window.JztNavCommon;
      const signed = finance && typeof nav?.encryptSignApi === 'function' ? nav.encryptSignApi(new URL(target).pathname, body) : {};
      const headers = { ...signed, 'Content-Type': finance ? 'application/json' : 'application/json;charset=utf-8',
        'X-Requested-With': 'XMLHttpRequest', siteId: '0', language: 'zh_CN' };
      const reply = await fetchJztRead(target, JSON.stringify(body), headers, signal, needsVerification);
      if (reply.state !== 'reply') return reply;
      let data;
      try { data = parse(reply.text); } catch { return { state: 'failure', status: reply.status }; }
      return select(reply.status, data);
    } catch (error) {
      if (needsVerification()) return verification;
      return select(error?.response?.status, error?.response?.data);
    }
  })()`, 12_000));
  if (response?.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (response?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (response?.state === 'unavailable' && route !== 'spend') throw new CdpPageError('AUTH_UNVERIFIED');
  const code = String(response?.code ?? '');
  const subCode = String(response?.subCode ?? '');
  if (response?.status === 401 || response?.notLogin === true || code === '-100' || subCode === '-100') {
    throw new CdpPageError('AUTH_EXPIRED');
  }
  if (response?.status === 403 || ['-200', '-204', '-300'].some(value => code === value || subCode === value)) throw new CdpPageError('PERMISSION_DENIED');
  if (code === '1012' || subCode === '1012') throw new CdpPageError('PLATFORM_VERIFICATION');
  const success = code === '1' || (route === 'login' && code === '200');
  if (response?.state !== 'reply' || response.status !== 200 || !success ||
      (route !== 'login' && response.hasSubCode === true && subCode !== '1')) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const data = route === 'spend' && response.emptyData === true ? {} : object(response.data);
  return { data, pageAccountId: response.pageAccountId, pageMasterId: response.pageMasterId,
    hasOtherData: response.hasOtherData === true };
}

const dayMillis = 86_400_000;
const chinaOffsetMillis = 8 * 3_600_000;
const dateStamp = (date: string) => Date.parse(date + 'T00:00:00Z');
export const jztSpendPresets = ['today', 'yesterday', 'last_7_complete_days', 'last_15_complete_days'] as const;
type SpendPeriod = { period?: typeof jztSpendPresets[number]; start_date?: string; end_date?: string };

async function spendPeriod(page: PageProbe, input: SpendPeriod) {
  const clock = await page.evaluate('Date.now()');
  if (typeof clock !== 'number' || !Number.isFinite(clock)) throw new CdpPageError('PAGE_READ_FAILED');
  const localTime = new Date(clock + chinaOffsetMillis).toISOString();
  const today = localTime.slice(0, 10);
  const ago = (days: number) => new Date(dateStamp(today) - days * dayMillis).toISOString().slice(0, 10);
  const preset = input.period ?? 'today';
  const defaultStart = { today, yesterday: ago(1), last_7_complete_days: ago(7), last_15_complete_days: ago(15) }[preset];
  const start_date = input.start_date ?? defaultStart;
  const end_date = input.end_date ?? (preset === 'today' ? today : ago(1));
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (start_date > end_date || start_date < ago(730) || dateStamp(end_date) - dateStamp(start_date) >= 92 * dayMillis) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const startDay = start_date + ' 00:00:00';
  const endDay = end_date + (end_date === today ? ' ' + localTime.slice(11, 19) : ' 23:59:59');
  return { start_date, end_date, startDay, endDay };
}

function expandExponentialAmount(value: string) {
  const match = /^(-?)(\d{1,30})(?:\.(\d{1,20}))?[eE]([+-]?\d{1,3})$/.exec(value);
  if (!match) return;
  const [, sign, whole, fraction = '', exponent] = match;
  const digits = whole + fraction;
  const decimal = whole.length + Number(exponent);
  if (decimal > 30 || digits.length - decimal > 20) return;
  const integer = (decimal > 0 ? digits.slice(0, decimal).padEnd(decimal, '0') : '0').replace(/^0+(?=\d)/, '');
  const remainder = decimal < 0 ? '0'.repeat(-decimal) + digits : digits.slice(decimal);
  return sign + integer + (remainder ? '.' + remainder : '');
}

export function jztExactAmount(value: unknown, clean: (value: string) => string) {
  if (value == null || value === '' || value === '-' || value === '--') return null;
  if (typeof value !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const decimal = jztSpendAmountPattern.test(value) ? value : expandExponentialAmount(value);
  if (decimal === undefined) throw new CdpPageError('PAGE_READ_FAILED');
  return clean(value) === value && clean(decimal) === decimal ? decimal : null;
}

export function jztReportText(value: unknown, clean: (value: string) => string) {
  return typeof value === 'string' && value.trim() && !['--', '-'].includes(value) && clean(value) === value ? value : null;
}

export function jztReportFilterValue(value: unknown, clean: (value: string) => string) {
  const single = (entry: unknown) => {
    if (typeof entry === 'boolean') return entry;
    const text = typeof entry === 'number' ? String(entry) : entry;
    return typeof text === 'string' && clean(text) === text ? text : null;
  };
  return Array.isArray(value) ? value.map(single) : single(value);
}

export function jztReportCount(value: unknown) {
  if (value == null) return null;
  if (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value);
  throw new CdpPageError('PAGE_READ_FAILED');
}

export function jztIdentityOutput(identity: PageIdentity) {
  if (!identity.masterAccountId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { account_id: identity.accountId, master_account_id: identity.masterAccountId };
}

export async function readJztSpend(page: PageProbe, identity: PageIdentity, input: SpendPeriod, clean: (value: string) => string) {
  const { start_date, end_date, startDay, endDay } = await spendPeriod(page, input);
  await assertHomeRequestPins(page, identity.accountId);
  const { data, hasOtherData } = await requestJzt(page, 'spend', { startDay, endDay });
  await assertHomeRequestPins(page, identity.accountId);
  if (!data || (!Object.keys(data).length && hasOtherData)) throw new CdpPageError('PAGE_READ_FAILED');
  const total_spend = jztExactAmount(data.total, clean);
  const product_spend = {
    kuaiche: jztExactAmount(data.msa, clean),
    whole_site_marketing: jztExactAmount(data.swa, clean),
    offsite_ads: jztExactAmount(data.zhanwai, clean),
  };
  const hasValues = total_spend !== null || Object.values(product_spend).some(value => value !== null);
  return { start_date, end_date, requested_through: endDay.replace(' ', 'T') + '+08:00', timezone: 'Asia/Shanghai' as const,
    currency: 'CNY' as const, status: hasValues ? 'results' as const : 'empty' as const, total_spend, product_spend };
}

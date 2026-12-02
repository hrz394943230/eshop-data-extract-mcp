import { AsyncLocalStorage } from 'node:async_hooks';
import { browserHasVerificationNotice, CdpPageError, isCdpSessionFailure, isPlatformVerification } from '../../cdp/page-errors.js';
import { readAuthorizedPage, resolvePlatformTab, type PageDefinition, type PageIdentity, type PageProbe } from '../../cdp/page-session.js';
import { createReportSanitizer, decodeReportValue } from '../../cdp/report-sanitizer.js';
import { taobaoPageDefinition } from '../../cdp/taobao-page.js';
import { resolveAlimamaReportSnapshot } from '../../cookie/manager.js';
import { MAX_CONCURRENCY } from '../../config.js';
import { RateLimiter } from '../../wxt/api/rate-limiter.js';
import { DMP_API_BASE, DMP_GW_BASE, dmpAccountId } from '../config.js';

interface DmpRequest {
  base: string;
  path: string;
  method: 'GET' | 'POST';
  params?: Record<string, string | number | undefined>;
  body?: Record<string, unknown>;
  expectedItemId?: string;
  projectData?: (data: unknown) => unknown;
  includeEmptyParams?: boolean;
}

type BrowserReply = { status: 'ok'; data: unknown; csrfId?: string } |
  { status: 'auth' | 'permission' | 'verification' | 'redirect' | 'unverified' | 'identity' | 'failed' };

const requestLimiter = new RateLimiter(MAX_CONCURRENCY);
const loginPath = '/api_2/login/loginuserinfo';

function requestExpression(request?: DmpRequest, expectedIdentity?: PageIdentity): string {
  return String.raw`(async () => {
    const origin = ${JSON.stringify(DMP_API_BASE)};
    if (location.origin !== origin) return { status: 'failed' };
    const hasVerification = () => ${browserHasVerificationNotice};
    if (hasVerification()) return { status: 'verification' };
    const request = ${JSON.stringify(request ?? null)};
    const expected = ${JSON.stringify(expectedIdentity ?? null)};
    const cookies = document.cookie.split(';').map(part => part.trimStart());
    function cookie(name) {
      const value = cookies.find(part => part.startsWith(name + '='))?.slice(name.length + 1) ?? '';
      try { return decodeURIComponent(value); } catch { return value; }
    }
    const tbToken = cookie('_tb_token_');
    const xsrf = cookie('XSRF-TOKEN');
    const headers = { 'X-Requested-With': 'XMLHttpRequest' };
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
    const verificationPattern = /CAPTCHA|VERIFY|USER_VALIDATE|RGV|_____tmd_____\/verify|x5sec|请(?:先)?(?:完成|进行|输入).{0,16}(?:验证|验证码)|安全验证|人机验证|风控/i;
    function verificationUrl(value) {
      if (typeof value !== 'string') return false;
      try {
        const address = new URL(value, origin);
        if (address.protocol !== 'https:' || address.port || address.username || address.password) return false;
        if (address.hostname === 'sec.taobao.com' || address.hostname === 'sec.tmall.com') return true;
        return [origin, ${JSON.stringify(DMP_GW_BASE)}].includes(address.origin) &&
          address.pathname.startsWith('/_____tmd_____/') && !/\/_____tmd_____\/.*login/.test(address.pathname);
      } catch { return false; }
    }
    function statusFromError(raw, httpOk) {
      const info = raw?.info;
      const payload = raw?.data;
      const details = payload?.errorInfo;
      const flags = [info?.ok, raw?.success];
      const failed = !httpOk || flags.some(value => value === false || value === 'false' || value === 0);
      const ret = [raw?.ret, info?.ret, payload?.ret, details?.ret].flat().filter(value => typeof value === 'string');
      const reported = [details?.code, details?.errorCode, details?.errCode, details?.message, details?.msg, details?.errorMsg];
      const manualSignals = [...reported, info?.code, info?.errorCode, info?.message, info?.msg,
        raw?.code, raw?.errorCode, raw?.errCode, raw?.message, raw?.errorMsg, raw?.errMsg,
        payload?.errorCode, payload?.errCode, payload?.errorMsg, payload?.errMsg, ...ret];
      const verificationTarget = [raw?.verifyUrl, raw?.redirectUrl, payload?.verifyUrl, details?.verifyUrl, details?.url];
      if (failed || details != null) verificationTarget.push(raw?.url, payload?.url, payload?.redirectUrl);
      if (manualSignals.some(value => typeof value === 'string' && verificationPattern.test(value)) ||
          verificationTarget.some(verificationUrl)) return 'verification';
      if (failed || !flags.some(value => value === true || value === 'true' || value === 1)) {
        reported.push(info?.code, info?.errorCode, info?.message, info?.msg,
          raw?.code, raw?.errorCode, raw?.errCode, raw?.message, raw?.errorMsg, raw?.errMsg, ...ret);
      }
      const reason = reported.filter(value => typeof value === 'string').join(' ');
      if (/LOGIN|SESSION|CSRF|DMP_AVAILABLE_USER|登录/i.test(reason)) return 'auth';
      if (/PERMISSION|权限|未授权|数据集未向商家开放/i.test(reason)) return 'permission';
      if (failed) return 'failed';
    }
    async function read(url, options) {
      if (hasVerification()) return { status: 'verification' };
      const response = await fetch(url, { ...options, credentials: 'include', redirect: 'manual' });
      if (hasVerification()) return { status: 'verification' };
      if (response.type === 'opaqueredirect') return { status: 'redirect' };
      const responseText = await response.text();
      if (hasVerification()) return { status: 'verification' };
      let raw;
      try { raw = JSON.parse(responseText); } catch {
        if (/RGV|USER_VALIDATE|_____tmd_____\/verify|x5sec|安全验证|人机验证|["'=\s]\/verify(?:[\/?"']|$)/i.test(responseText)) return { status: 'verification' };
        if (/login\.(?:taobao|alimama)\.com|<title[^>]*>[^<]*登录/i.test(responseText)) return { status: 'auth' };
        if (/captcha|baxia|验证码|滑块/i.test(responseText)) return { status: 'verification' };
        return { status: response.status === 401 ? 'auth' : response.status === 403 ? 'unverified' : 'failed' };
      }
      const status = statusFromError(raw, response.ok);
      if (status === 'verification') return { status };
      if (response.status === 401) return { status: 'auth' };
      if (status && status !== 'failed') return { status };
      if (response.status === 403) return { status: 'unverified' };
      if (!response.ok || status === 'failed') return { status: 'failed' };
      return raw && typeof raw === 'object' && Object.hasOwn(raw, 'data')
        ? { status: 'ok', data: raw.data } : { status: 'failed' };
    }
    function buildUrl(base, path, csrfId) {
      const url = new URL(path, base);
      url.searchParams.set('bizCode', 'dmp');
      if (tbToken) url.searchParams.set('_tb_token_', tbToken);
      if (csrfId) {
        url.searchParams.set('_csrf', csrfId);
        url.searchParams.set('csrfId', csrfId);
      }
      return url;
    }
    const login = await read(buildUrl(origin, ${JSON.stringify(loginPath)}), { headers, cache: 'no-store' });
    if (hasVerification()) return { status: 'verification' };
    if (login.status === 'permission') return { status: 'unverified' };
    if (login.status !== 'ok') return login;
    const { csrfId } = login.data ?? {};
    const nestedShopId = login.data?.loginUser?.shopId;
    if (login.data?.shopId != null && nestedShopId != null && String(login.data.shopId) !== String(nestedShopId)) {
      return { status: 'identity' };
    }
    const shopId = login.data?.shopId ?? nestedShopId;
    const accountId = (${dmpAccountId.toString()})(login.data ?? {});
    const storeCandidate = typeof shopId === 'string' ? shopId.trim()
      : Number.isSafeInteger(shopId) && shopId > 0 ? String(shopId) : '';
    const storeId = /^\d{1,128}$/.test(storeCandidate) && !/^0+$/.test(storeCandidate) ? storeCandidate : undefined;
    if (!accountId || accountId.length > 256 || typeof csrfId !== 'string' || !csrfId || csrfId.length > 512) {
      return { status: 'unverified' };
    }
    if (expected && (accountId !== expected.accountId || storeId !== expected.storeId)) return { status: 'identity' };
    if (!request) return { status: 'ok', csrfId, data: { accountId, storeId } };
    const url = buildUrl(request.base, request.path, csrfId);
    const reserved = new Set(['bizCode', '_tb_token_', '_csrf', 'csrfId']);
    for (const [key, value] of Object.entries(request.params ?? {})) {
      if (!reserved.has(key) && (value !== '' || request.includeEmptyParams) && value !== null) url.searchParams.set(key, String(value));
    }
    const reportHeaders = request.base === origin ? headers : { 'X-Requested-With': 'XMLHttpRequest' };
    const options = { method: request.method, headers: reportHeaders, cache: 'no-store' };
    if (request.method === 'POST') {
      reportHeaders['Content-Type'] = 'application/json';
      options.body = JSON.stringify(request.body ?? {});
    }
    const result = await read(url, options);
    if (hasVerification()) return { status: 'verification' };
    return result.status === 'ok' ? { ...result, csrfId } : result;
  })()`;
}

function matchesItemResponse(data: unknown, expectedId: string): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const fields = data as Record<string, unknown>;
  const keys = ['id', 'itemId'].filter(key => Object.hasOwn(fields, key));
  return keys.length > 0 && keys.every(key => {
    const value = fields[key];
    const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value)
      : typeof value === 'string' ? value.trim() : '';
    return /^\d{1,32}$/.test(id) && !/^0+$/.test(id) && id.replace(/^0+/, '') === expectedId;
  });
}

function reportsReadStatus(reply: unknown, status: 'verification' | 'redirect'): boolean {
  return reply !== null && typeof reply === 'object' && 'status' in reply && reply.status === status;
}

async function evaluateRequest(page: PageProbe, request?: DmpRequest, identity?: PageIdentity): Promise<unknown> {
  const urls = [new URL(loginPath, DMP_API_BASE).href];
  if (request) urls.push(new URL(request.path, request.base).href);
  const reply = await requestLimiter.run(async () => {
    const before = await page.readCookies(urls);
    const outcome = await page.evaluate(requestExpression(request, identity), 'main', 2_000_000,
      reply => reportsReadStatus(reply, 'verification'), reply => reportsReadStatus(reply, 'redirect')) as BrowserReply;
    if (outcome?.status !== 'ok') return outcome;
    const after = await page.readCookies(urls);
    const cookies = [...before, ...after];
    const secrets = outcome.csrfId ? [outcome.csrfId] : [];
    const sanitizer = createReportSanitizer(cookies, secrets);
    const currentIdentity = request ? identity : outcome.data as PageIdentity;
    if (currentIdentity && !sanitizer.acceptsIdentity(currentIdentity)) {
      // The seller endpoint can return the same nickname that Taobao stores in tracknick.
      // Allow that verified identity while keeping the cookie filtered in business payloads.
      const identityCookies = cookies.filter(cookie => cookie.name.toLowerCase() !== 'tracknick' ||
        decodeReportValue(cookie.value) !== currentIdentity.accountId);
      if (identityCookies.length === cookies.length || !createReportSanitizer(identityCookies, secrets).acceptsIdentity(currentIdentity)) {
        return { status: 'unverified' as const };
      }
    }
    if (!request) return outcome;
    const expectedId = request.expectedItemId;
    if (expectedId !== undefined && !matchesItemResponse(outcome.data, expectedId)) return { status: 'failed' as const };
    const data = sanitizer.json(request.projectData ? request.projectData(outcome.data) : outcome.data);
    if (expectedId !== undefined && !matchesItemResponse(data, expectedId)) return { status: 'failed' as const };
    return { status: 'ok' as const, data };
  });
  switch (reply?.status) {
    case 'ok': return reply.data;
    case 'auth': throw new CdpPageError('AUTH_EXPIRED');
    case 'permission': throw new CdpPageError('PERMISSION_DENIED');
    case 'verification': throw new CdpPageError('PLATFORM_VERIFICATION');
    case 'unverified': throw new CdpPageError('AUTH_UNVERIFIED');
    case 'identity': throw new CdpPageError('IDENTITY_MISMATCH');
    default: throw new CdpPageError('PAGE_READ_FAILED');
  }
}

export const dmpPageDefinition: PageDefinition = {
  acceptsImplicitTab: url => url.origin === DMP_API_BASE,
  classify(url) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
    if (taobaoPageDefinition.classify(url) === 'verification') return 'verification';
    if (url.hostname === 'login.taobao.com' || url.hostname === 'login.alimama.com') return 'login';
    if (url.origin !== DMP_API_BASE && url.origin !== DMP_GW_BASE) return;
    if ((url.origin === DMP_API_BASE && url.pathname === '/login.html') || /\/_____tmd_____\/.*login/.test(url.pathname)) return 'login';
    if (url.pathname.startsWith('/_____tmd_____/')) return 'verification';
    if (url.origin === DMP_API_BASE && ['/', '/index.html', '/index_new.html'].includes(url.pathname)) return 'supported';
  },
  async identify(page) {
    return await evaluateRequest(page) as { accountId: string; storeId?: string };
  },
};

interface DmpReportSession {
  page: PageProbe;
  identity: PageIdentity;
  tabId: string;
  reads: RateLimiter;
  active: boolean;
  failure?: CdpPageError;
}

const pageContext = new AsyncLocalStorage<DmpReportSession>();

function recordSessionFailure(session: DmpReportSession, error: unknown) {
  if (error instanceof CdpPageError && isCdpSessionFailure(error) && (!session.failure || isPlatformVerification(error))) {
    session.failure = error;
  }
}

function assertReportSession(session: DmpReportSession) {
  if (session.failure) throw session.failure;
}

export function getDmpReportIdentity(): PageIdentity & { tabId: string } {
  const session = pageContext.getStore();
  if (!session) throw new CdpPageError('PAGE_READ_FAILED');
  return { ...session.identity, tabId: session.tabId };
}

export async function getDmpReportCalendarDay(): Promise<unknown> {
  const session = pageContext.getStore();
  if (!session) throw new CdpPageError('PAGE_READ_FAILED');
  return session.page.evaluate(`(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  })()`, 'isolated', 32);
}

export async function withDmpReportPage<T>(read: () => Promise<T>, tabId?: string): Promise<T> {
  if (pageContext.getStore()) return read();
  const selected = await resolvePlatformTab(dmpPageDefinition, tabId);
  const outcome = await readAuthorizedPage(dmpPageDefinition, { tabId: selected }, async (page, selectedTab, identity) => {
    await resolveAlimamaReportSnapshot('dmp', selectedTab, identity);
    const session: DmpReportSession = { page, identity, tabId: selectedTab, reads: new RateLimiter(1), active: true };
    let outcome: { value: T } | { error: unknown };
    try {
      outcome = { value: await pageContext.run(session, read) };
    } catch (error) {
      recordSessionFailure(session, error);
      outcome = { error };
    }
    session.active = false;
    // A rejected aggregate can leave a request in flight. Let it finish before the final identity check.
    await session.reads.run(async () => assertReportSession(session));
    return outcome;
  });
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}

export async function fetchDmpPage<T>(request: DmpRequest): Promise<T> {
  const { base, path } = request;
  if ((base !== DMP_API_BASE && base !== DMP_GW_BASE) || !/^\/(?:api(?:_2)?|dataplatform)\/[\w/.-]+$/.test(path) ||
      path.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new CdpPageError('PAGE_UNSUPPORTED');
  }
  return withDmpReportPage(async () => {
    const session = pageContext.getStore();
    if (!session) throw new CdpPageError('PAGE_READ_FAILED');
    if (request.expectedItemId !== undefined && !session.identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    // Finish each read before the next request in this operation can pass the verification check.
    return session.reads.run(async () => {
      assertReportSession(session);
      if (!session.active) throw new CdpPageError('PAGE_READ_FAILED');
      try {
        return await evaluateRequest(session.page, request, session.identity) as T;
      } catch (error) {
        recordSessionFailure(session, error);
        throw error;
      }
    });
  });
}

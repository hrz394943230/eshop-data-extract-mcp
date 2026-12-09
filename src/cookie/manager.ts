import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { REQUEST_TIMEOUT } from '../config.js';
import { cookieDir, cookiePath, ensureDir } from '../storage/paths.js';
import { readAuthorizedPage, readManagedSessionPage, resolvePlatformTab, type PageDefinition, type PageIdentity, type PageProbe } from '../cdp/page-session.js';
import { CdpPageError, isPlatformVerification } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { PLATFORMS, getPlatform } from './platform-registry.js';
import { clearPlatformAccessStatus, loadPlatformAccessStatus } from './platform-status.js';
import { isSycmReportCredential, readMerchantCookieScope, requireMerchantCookieScope } from './platforms/merchant-report.js';
import {
  cookieStringsMatch,
  isCdpAvailable,
  ensureCdpAvailable,
  extractCookies,
  extractCookiesForPlatform,
  openPage,
  waitForLogin,
} from './cdp.js';
import type { CookieEntry, StoredCookie } from './types.js';
import { loginTaobaoBuyer, type BuyerLoginOptions } from './taobao-buyer-login.js';
import { finishMerchantChromeLogin } from './cdp-browser.js';
import { finishManagedChromeLogin, withChromeLogin } from './managed-chrome.js';
import { hydrateLegacyCookie, storedAccountIdPattern } from './types.js';

// --- 基础 CRUD ---

export async function saveCookie(data: StoredCookie): Promise<void> {
  await writeCookie(data);
}

/** A response from an older session may renew its token only in its original snapshot. */
export function saveCookieIfUnchanged(data: StoredCookie, expected: StoredCookie): Promise<boolean> {
  return writeCookie(data, expected);
}

async function writeCookie(data: StoredCookie, expected?: StoredCookie): Promise<boolean> {
  if (!/^[a-z][a-z0-9_-]*$/.test(data.platformId) || !data.accountId.trim() ||
      /[\\/\x00-\x1f]/.test(data.accountId) || (process.platform === 'win32' && data.accountId.includes(':'))) {
    throw new CdpPageError('AUTH_UNVERIFIED');
  }
  const file = cookiePath(data.platformId, data.accountId);
  await ensureDir(cookieDir(data.platformId));
  const release = await lockfile.lock(file, {
    realpath: false,
    retries: { retries: 25, minTimeout: 50, maxTimeout: 500 },
  });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    if (expected) {
      const current = hydrateLegacyCookie(JSON.parse(await fs.readFile(file, 'utf-8')));
      if (current.platformId !== expected.platformId || current.accountId !== expected.accountId ||
          current.masterAccountId !== expected.masterAccountId || current.businessId !== expected.businessId ||
          current.storeId !== expected.storeId || current.brandId !== expected.brandId || current.pageOrigin !== expected.pageOrigin ||
          current.authorizationScope !== expected.authorizationScope ||
          current.authSource !== expected.authSource || current.updatedAt !== expected.updatedAt ||
          current.cookieString !== expected.cookieString) return false;
    }
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, file);
    return true;
  } finally {
    try {
      await fs.unlink(temporary).catch(() => {});
    } finally {
      await release();
    }
  }
}

interface CookieRegistrations {
  snapshots: StoredCookie[];
  unreadableAccounts: Set<string>;
}

export async function loadCookieSnapshots(platformId: string): Promise<CookieRegistrations> {
  const dir = cookieDir(platformId);
  const unreadableAccounts = new Set<string>();
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { snapshots: [], unreadableAccounts };
    throw new CdpPageError('AUTH_UNVERIFIED');
  }
  const jsonFiles = files.filter(file => file.endsWith('.json'));
  const snapshots: Array<{ data: StoredCookie; time: number }> = [];
  const requiresAccountFilename = platformId === 'wxt' || platformId === 'dmp';
  for (const file of jsonFiles) {
    const fileAccount = file.slice(0, -'.json'.length);
    try {
      const content = await fs.readFile(`${dir}/${file}`, 'utf-8');
      const raw: unknown = JSON.parse(content);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const record = raw as Record<string, unknown>;
        const time = typeof record.updatedAt === 'string' ? Date.parse(record.updatedAt) : NaN;
        if ((record.platformId === undefined || record.platformId === platformId) &&
            typeof record.accountId === 'string' && record.accountId.trim() && typeof record.cookieString === 'string' &&
            (!requiresAccountFilename || record.accountId === fileAccount) &&
            Number.isFinite(time) && (record.storeId === undefined || (typeof record.storeId === 'string' && record.storeId.trim())) &&
            (record.masterAccountId === undefined || (typeof record.masterAccountId === 'string' && record.masterAccountId.trim())) &&
            (record.businessId === undefined || (typeof record.businessId === 'string' && record.businessId.trim()))) {
          snapshots.push({ data: hydrateLegacyCookie({ ...record, platformId }), time });
          continue;
        }
      }
    } catch {
      // A damaged file must not hide the platform's remaining registrations.
    }
    unreadableAccounts.add(fileAccount);
  }
  if (jsonFiles.length && !snapshots.length) throw new CdpPageError('AUTH_UNVERIFIED');
  return {
    snapshots: snapshots.sort((first, second) => second.time - first.time).map(({ data }) => data),
    unreadableAccounts,
  };
}

export async function loadLatestCookie(platformId: string): Promise<StoredCookie | null> {
  try {
    return (await loadCookieSnapshots(platformId)).snapshots[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * 只读取本地最新 cookie 快照；不校验、不刷新、不打开浏览器。
 * 适合商品采集链路中的弱依赖数据读取（例如淘宝 unb）。
 */
export async function loadCookieSnapshot(platformId: string, accountId?: string): Promise<StoredCookie | null> {
  if (accountId === undefined) return loadLatestCookie(platformId);
  if (!storedAccountIdPattern.test(accountId)) return null;
  try {
    const stored = hydrateLegacyCookie(JSON.parse(await fs.readFile(cookiePath(platformId, accountId), 'utf-8')));
    return stored.platformId === platformId && stored.accountId === accountId ? stored : null;
  } catch {
    return null;
  }
}

export class AlimamaReportSnapshotError extends CdpPageError {
  readonly snapshot: Pick<StoredCookie, 'accountId' | 'updatedAt'>;

  constructor(code: CdpPageError['code'], { accountId, updatedAt }: Pick<StoredCookie, 'accountId' | 'updatedAt'>) {
    super(code);
    this.snapshot = { accountId, updatedAt };
  }
}

/** Match the account verified in the selected Alimama report tab against local registration. */
export async function resolveAlimamaReportSnapshot(
  platformId: 'wxt' | 'dmp', tabId: string, identity: PageIdentity, registrations?: CookieRegistrations,
): Promise<StoredCookie | null> {
  const { snapshots, unreadableAccounts } = registrations ?? await loadCookieSnapshots(platformId);
  if (!snapshots.length) return null;
  if (unreadableAccounts.has(identity.accountId)) throw new CdpPageError('AUTH_UNVERIFIED');
  const fallback = platformId === 'dmp' && !unreadableAccounts.has('default')
    ? snapshots.find(snapshot => snapshot.accountId === 'default') : undefined;
  const snapshot = snapshots.find(snapshot => snapshot.accountId === identity.accountId) ?? fallback;
  if (!snapshot) throw new CdpPageError('IDENTITY_MISMATCH');
  if (platformId === 'dmp' && snapshot.accountId === 'default') {
    const current = await extractCookiesForPlatform(getPlatform(platformId), tabId);
    if (!cookieStringsMatch(current.cookieString, snapshot.cookieString)) throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (snapshot.storeId && snapshot.storeId !== identity.storeId) {
    throw new AlimamaReportSnapshotError('IDENTITY_MISMATCH', snapshot);
  }
  return snapshot;
}

export async function loadLatestTaobaoBuyerCookie(): Promise<StoredCookie | null> {
  try {
    const dir = cookieDir('taobao');
    const files = await fs.readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    if (jsonFiles.length === 0) return null;

    let latest: StoredCookie | null = null;
    let latestTime = 0;

    for (const file of jsonFiles) {
      const content = await fs.readFile(`${dir}/${file}`, 'utf-8');
      const raw = JSON.parse(content) as Record<string, unknown>;
      const data = hydrateLegacyCookie(raw);
      if (data.authSource !== 'tb_login') continue;
      const time = new Date(data.updatedAt).getTime();
      if (time > latestTime) {
        latestTime = time;
        latest = data;
      }
    }

    return latest;
  } catch {
    return null;
  }
}

// --- 校验与刷新 ---

export interface GetValidCookieOptions {
  refresh?: 'none' | 'silent' | 'interactive';
  reportRegistrations?: CookieRegistrations;
}

export interface RefreshCookieViaCdpOptions {
  mode: 'silent' | 'interactive';
  existingAccountId?: string;
}

export async function getValidCookie(
  platformId: string,
  options: GetValidCookieOptions = {},
): Promise<StoredCookie> {
  const refreshMode = options.refresh ?? 'none';
  const platform = getPlatform(platformId);
  if (platform.merchantPage) {
    // Adapters enter the managed API lifecycle only after defining trusted native
    // execution routes; keep unported and out-of-scope adapters on their existing path.
    if (!platform.apiEntryUrls?.length) {
      return withRegisteredMerchantPage(platformId, undefined, async (_page, _tabId, _identity, stored) => stored);
    }
    // Credentials are an internal return value, never a business report to sanitize.
    return withPlatformApiSession(platformId, platform.merchantPage, undefined, async (page, tabId, identity, stored) => {
      const current = await readMerchantCookieScope(platform, page, tabId, identity);
      if (!current.cookieString) throw new CdpPageError('AUTH_UNVERIFIED');
      return { ...stored, ...current };
    });
  }
  if (refreshMode === 'none' && platform.getReportPage && (platformId === 'wxt' || platformId === 'dmp')) {
    const registrations = options.reportRegistrations ?? await loadCookieSnapshots(platformId);
    if (!registrations.snapshots.length) throw new Error(`COOKIE_EXPIRED: 请使用 login（platform=taobao_tmall） 登录（平台: ${platformId}）`);
    const definition = await platform.getReportPage();
    let checkedSnapshot: StoredCookie | null = null;
    try {
      return await withPlatformApiSession(platformId, definition, undefined, async (_, tabId, identity) => {
        checkedSnapshot = await resolveAlimamaReportSnapshot(platformId, tabId, identity, registrations);
        if (!checkedSnapshot) throw new CdpPageError('AUTH_UNVERIFIED');
        return checkedSnapshot;
      });
    } catch (error) {
      if (checkedSnapshot && error instanceof CdpPageError) throw new AlimamaReportSnapshotError(error.code, checkedSnapshot);
      throw error;
    }
  }

  const stored = platformId === 'taobao' ? await loadLatestTaobaoBuyerCookie() : await loadLatestCookie(platformId);
  if (stored) {
    try {
      const res = await platform.checkAccess(stored.cookieString, stored.csrfId, stored.tokens, { stored });
      if (res.valid && (res.accountId === undefined || (platformId === 'dmp' && stored.accountId === 'default') || res.accountId === stored.accountId) &&
          (stored.storeId === undefined || res.storeId === stored.storeId)) return stored;
    } catch (error) {
      if (error instanceof CdpPageError && (refreshMode === 'none' || error.code === 'PLATFORM_VERIFICATION')) throw error;
    }

    if (refreshMode !== 'none' && await isCdpAvailable()) {
      const refreshed = await refreshCookieViaCdp(platformId, {
        mode: refreshMode,
        existingAccountId: stored.accountId,
      });
      if (refreshed) return refreshed;
    }
  }

  const loginHint = platformId === 'taobao' ? 'login（platform=taobao）' : 'login（选择对应商家登录体系）';
  throw new Error(`COOKIE_EXPIRED: 请使用 ${loginHint} 登录（平台: ${platformId}）`);
}

export async function refreshCookieViaCdp(
  platformId: string,
  options: RefreshCookieViaCdpOptions,
): Promise<StoredCookie | null> {
  if (!(await isCdpAvailable())) return null;

  const platform = getPlatform(platformId);
  if (platformId === 'taobao') return null;

  try {
    const previous = options.existingAccountId ? await loadLatestCookie(platformId) : null;
    if (previous && previous.accountId !== options.existingAccountId) return null;
    if (options.mode === 'silent' && platform.silentRefreshAllowed === false) {
      return null;
    }

    // 只有显式交互式刷新允许打开页面；商品采集链路不得走到这里。
    let tabId: string | undefined;
    if (options.mode === 'interactive') {
      const refreshUrl = platform.interactiveRefreshUrl ?? platform.seedUrl;
      if (refreshUrl) {
        tabId = await openPage(refreshUrl, false);
      }
      await new Promise((r) => setTimeout(r, 3000));
    }

    if (!tabId && platform.getReportPage) {
      const definition = await platform.getReportPage();
      tabId = await readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition) }, async (_, id) => id);
    }
    const candidate = await extractCookies(platform, tabId);
    if (!candidate.csrfId && platformId === 'wxt') return null;

    const res = await platform.checkAccess(candidate.cookieString, candidate.csrfId, candidate.tokens, { tabId, candidate });
    if (!res.valid) return null;
    if (options.existingAccountId && res.accountId !== options.existingAccountId) return null;
    if (previous?.storeId !== undefined && res.storeId !== previous.storeId) return null;

    const accountId = options.existingAccountId || res.accountId || 'default';

    const stored: StoredCookie = {
      platformId,
      accountId,
      ...(res.storeId !== undefined && { storeId: res.storeId }),
      ...(previous?.authSource && { authSource: previous.authSource }),
      ...(res.checkedSnapshot ?? candidate),
      updatedAt: new Date().toISOString(),
    };

    if (previous) {
      if (!(await saveCookieIfUnchanged(stored, previous))) return null;
    } else {
      await saveCookie(stored);
    }
    return stored;
  } catch (error) {
    if (error instanceof CdpPageError && error.code === 'PLATFORM_VERIFICATION') throw error;
    return null;
  }
}

// --- 高阶能力函数（MCP tool 层直接调用） ---

export interface PlatformLoginStatus {
  platformId: string;
  success: boolean;
  accountId: string;
  message: string;
  code?: CdpPageError['code'];
}

export interface LoginResult {
  success: boolean;
  accountId: string;
  message: string;
  code?: CdpPageError['code'];
  platforms: PlatformLoginStatus[];
}

export interface RefreshResult {
  success: boolean;
  accountId: string;
  message: string;
  platforms: PlatformLoginStatus[];
  expiresHint: string;
}

/**
 * 阿里妈妈生态统一登录：拉起 Chrome → 用户完成 SSO → 遍历所有平台提取 cookie。
 */
export async function loginAndExtract(): Promise<LoginResult> {
  return withChromeLogin('merchant', async () => {
    const result = await loginAndExtractInChrome();
    if (result.success) await finishMerchantChromeLogin().catch(() => {
      result.message += ' Chrome 尚未切换到无头模式，请退出此次登录窗口后重试取数。';
    });
    return result;
  }, 'legacy-alimama');
}

async function loginAndExtractInChrome(): Promise<LoginResult> {
  try {
    if (!await ensureCdpAvailable()) throw new CdpPageError('CDP_UNAVAILABLE');
  } catch (error) {
    const failure = error instanceof CdpPageError ? error : new CdpPageError('CDP_UNAVAILABLE');
    return {
      success: false,
      accountId: '',
      message: failure.message,
      code: failure.code,
      platforms: [],
    };
  }

  const loginTabId = await openPage('https://one.alimama.com');

  try {
    await waitForLogin(undefined, loginTabId, false);
  } catch (err) {
    if (err instanceof CdpPageError && err.code === 'PLATFORM_VERIFICATION') {
      return { success: false, accountId: '', message: err.message, code: err.code, platforms: [] };
    }
    return {
      success: false,
      accountId: '',
      message: `登录超时: ${err instanceof Error ? err.message : String(err)}`,
      platforms: [],
    };
  }

  // 阿里妈妈登录只负责商家侧平台。淘宝 C 端必须通过 tb_login
  // 单独保存买家 cookie，避免商家账号 cookie 覆盖淘宝买家态。
  const platforms = PLATFORMS.filter(p => p.id !== 'taobao' && !p.merchantPage);
  const platformStatuses: PlatformLoginStatus[] = [];
  for (const platform of platforms) {
    const status = await extractForPlatform(platform, loginTabId);
    platformStatuses.push(status);
    if (status.code === 'PLATFORM_VERIFICATION') {
      return { success: false, accountId: '', code: status.code, message: status.message, platforms: platformStatuses };
    }
  }
  const primaryAccountId = platformStatuses.find(status => status.success)?.accountId ?? '';

  const anySuccess = platformStatuses.some((s) => s.success);

  return {
    success: anySuccess,
    accountId: primaryAccountId,
    message: anySuccess
      ? `登录成功，账号: ${primaryAccountId}，${platformStatuses.filter((s) => s.success).length}/${platformStatuses.length} 平台就绪`
      : '所有平台 cookie 提取失败',
    platforms: platformStatuses,
  };
}

async function extractForPlatform(platform: import('./platform.js').PlatformDef, loginTabId: string): Promise<PlatformLoginStatus> {
  try {
    let tabId = loginTabId;
    // 如果平台需要额外访问 seedUrl 触发 cookie 种植
    if (platform.seedUrl) {
      tabId = await openPage(platform.seedUrl);
      await new Promise((r) => setTimeout(r, 4000));
    }
    if (platform.id === 'wxt') await waitForLogin(REQUEST_TIMEOUT, tabId);

    const candidate = await extractCookies(platform, tabId);

    if (!candidate.csrfId && platform.id === 'wxt') {
      return {
        platformId: platform.id,
        success: false,
        accountId: '',
        message: '无法从页面 URL 提取 csrfId',
      };
    }

    const res = await platform.checkAccess(candidate.cookieString, candidate.csrfId, candidate.tokens, { tabId, candidate });
    if (!res.valid) {
      return {
        platformId: platform.id,
        success: false,
        accountId: '',
        message: `${platform.id} cookie 验证失败`,
      };
    }

    const accountId = res.accountId || 'default';

    await saveCookie({
      platformId: platform.id,
      accountId,
      authSource: 'alimama_login',
      ...(res.storeId !== undefined && { storeId: res.storeId }),
      ...(res.checkedSnapshot ?? candidate),
      updatedAt: new Date().toISOString(),
    });

    return {
      platformId: platform.id,
      success: true,
      accountId,
      message: `${platform.id} 就绪`,
    };
  } catch (err) {
    if (err instanceof CdpPageError && err.code === 'PLATFORM_VERIFICATION') {
      return { platformId: platform.id, success: false, accountId: '', message: err.message, code: err.code };
    }
    return {
      platformId: platform.id,
      success: false,
      accountId: '',
      message: `${platform.id} 提取异常: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface BuyerLoginResult extends LoginResult {
  status?: 'waiting_for_verification';
}

let buyerLoginActive = false;

export async function taobaoLogin(options: BuyerLoginOptions = {}): Promise<BuyerLoginResult> {
  if (buyerLoginActive) {
    return {
      success: false, accountId: '', message: '淘宝买家登录已在进行，请在原 Chrome 窗口完成操作', platforms: [],
    };
  }

  buyerLoginActive = true;
  try {
    return await withChromeLogin('buyer', () => registerTaobaoBuyer(options));
  } catch (err) {
    const verifying = isPlatformVerification(err);
    const message = verifying
      ? '等待人工验证。请在原 Chrome 标签完成淘宝验证，然后再次调用 login（platform=taobao）'
      : err instanceof Error ? err.message : String(err);
    return {
      success: false,
      ...(verifying && { status: 'waiting_for_verification' as const }),
      accountId: '',
      message,
      platforms: [{ platformId: 'taobao', success: false, accountId: '', message }],
    };
  } finally {
    buyerLoginActive = false;
  }
}

async function registerTaobaoBuyer(options: BuyerLoginOptions): Promise<BuyerLoginResult> {
  const platform = getPlatform('taobao');
  const { accountId, cookies, cookieString, tokens } = await loginTaobaoBuyer(platform, options);
  await saveCookie({
    platformId: 'taobao',
    accountId,
    authSource: 'tb_login',
    cookieString,
    csrfId: '',
    tokens,
    cookies,
    updatedAt: new Date().toISOString(),
  });
  const modeWarning = await finishManagedChromeLogin('buyer').then(() => '', () =>
    ' Chrome 尚未切换到无头模式，请退出此次登录窗口后重试取数。');
  return {
    success: true,
    accountId,
    message: `淘宝买家登录已登记（${accountId}）${modeWarning}`,
    platforms: [{ platformId: 'taobao', success: true, accountId, message: '就绪' }],
  };
}

/**
 * Cookie 刷新：在已登录的 Chrome 上重新提取所有平台 cookie。
 */
export async function refreshCookie(): Promise<RefreshResult> {
  if (!(await isCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: Chrome 未启动，请使用 login（platform=taobao_tmall） 登录',
      platforms: [],
      expiresHint: '',
    };
  }

  const platformStatuses: PlatformLoginStatus[] = [];
  let primaryAccountId = '';

  for (const platform of PLATFORMS.filter(platform => !platform.merchantPage)) {
    const existing = await loadLatestCookie(platform.id);
    const refreshed = await refreshCookieViaCdp(platform.id, {
      mode: 'interactive',
      existingAccountId: existing?.accountId,
    });

    if (refreshed) {
      platformStatuses.push({
        platformId: platform.id,
        success: true,
        accountId: refreshed.accountId,
        message: `${platform.id} 刷新成功`,
      });
      if (!primaryAccountId) primaryAccountId = refreshed.accountId;
    } else {
      platformStatuses.push({
        platformId: platform.id,
        success: false,
        accountId: '',
        message: `${platform.id} 刷新失败`,
      });
    }
  }

  const anySuccess = platformStatuses.some((s) => s.success);

  return {
    success: anySuccess,
    accountId: primaryAccountId,
    message: anySuccess
      ? `Cookie 刷新成功，账号: ${primaryAccountId}`
      : 'Cookie 刷新失败，请使用 login（platform=taobao_tmall） 重新登录',
    platforms: platformStatuses,
    expiresHint: '',
  };
}

/**
 * Authentication and business permission are separate results. Preserve a
 * recorded permission denial instead of downgrading it to "please log in".
 */
async function noSessionFailure(platformId: string): Promise<'SESSION_REQUIRED' | 'PERMISSION_DENIED'> {
  return (await loadPlatformAccessStatus(platformId).catch(() => null)) ? 'PERMISSION_DENIED' : 'SESSION_REQUIRED';
}

/** Select the registered business identity, not whichever tab currently has focus.
 * An explicit tab remains a diagnostic override; normal calls use a controlled API context.
 */
export async function withPlatformApiSession<T>(
  platformId: string, definition: PageDefinition, tabId: string | undefined,
  read: (page: PageProbe, tabId: string, identity: PageIdentity, stored: StoredCookie) => Promise<T>,
  acceptsPage?: (url: URL) => boolean,
  workUrl?: URL,
): Promise<T> {
  const platform = getPlatform(platformId);
  const { snapshots } = await loadCookieSnapshots(platformId);
  const source = platform.merchantPage ? 'merchant_platform_login' : 'alimama_login';
  const registered = snapshots.filter(snapshot => snapshot.authSource === source);
  if (!registered.length) throw new CdpPageError(await noSessionFailure(platformId));
  const filtered = acceptsPage ? { ...definition, classify(url: URL) {
    const state = definition.classify(url);
    return state === 'supported' && !acceptsPage(url) ? undefined : state;
  } } : definition;
  if (tabId) return readAuthorizedPage(filtered, { tabId }, async (page, selectedTab, identity) => {
    const origin = await page.evaluate('location.origin');
    const stored = registered.find(snapshot => snapshot.accountId === identity.accountId &&
      (!platform.merchantPage || snapshot.pageOrigin === origin));
    if (!stored) throw new CdpPageError('IDENTITY_MISMATCH');
    if (stored.storeId !== identity.storeId || stored.brandId !== identity.brandId ||
        stored.masterAccountId !== identity.masterAccountId || stored.businessId !== identity.businessId ||
        (stored.authorizationScope !== undefined && stored.authorizationScope !== identity.authorizationScope)) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    return read(page, selectedTab, identity, stored);
  });
  const entries = (workUrl ? [workUrl] :
    [...(platform.apiEntryUrls ?? []), ...(platform.loginEntry ? [platform.loginEntry.url] : [])].map(value => new URL(value)))
    .filter(url => filtered.classify(url) === 'supported');
  if (!entries.length) throw new CdpPageError('PAGE_UNSUPPORTED');
  // A platform can contain independent identity namespaces (e.g. 抖店 and 飞鸽).
  // Select within the adapter's destination origin before comparing native identities.
  const stored = registered.find(snapshot => !platform.merchantPage || entries.some(entry => entry.origin === snapshot.pageOrigin));
  if (!stored) throw new CdpPageError(await noSessionFailure(platformId));
  const route = entries.find(entry => !platform.merchantPage || entry.origin === stored.pageOrigin)!;
  const entry = await (platform.apiEntryForIdentity?.(new URL(route.href), stored) ?? route);
  if (entry.origin !== route.origin || filtered.classify(entry) !== 'supported') throw new CdpPageError('PAGE_UNSUPPORTED');
  // An adapter-resolved protocol version must not silently switch before binding.
  const resolved = platform.apiEntryForIdentity ? { ...filtered, classify(url: URL) {
    const state = filtered.classify(url);
    return state === 'supported' && url.pathname !== entry.pathname ? undefined : state;
  } } : filtered;
  return readManagedSessionPage(resolved, entry, stored, (page, selectedTab, identity) => read(page, selectedTab, identity, stored));
}

/** Current native credentials plus a separate set of values that must not escape in reports. */
export type MerchantReportSession = StoredCookie & { redactionCookies: readonly CookieEntry[] };

/** Native identity is authoritative; rotating browser cookies are captured around each API read. */
export async function withRegisteredMerchantSession<T>(
  platformId: string, tabId: string | undefined,
  read: (page: PageProbe, tabId: string, identity: PageIdentity, stored: MerchantReportSession) => Promise<T>,
  acceptsPage?: (url: URL) => boolean,
  workUrl?: URL,
): Promise<T> {
  const platform = getPlatform(platformId);
  if (!platform.merchantPage) throw new CdpPageError('PAGE_UNSUPPORTED');
  return withPlatformApiSession(platformId, platform.merchantPage, tabId, async (page, selectedTab, identity, stored) => {
    const before = await readMerchantCookieScope(platform, page, selectedTab, identity);
    if (!before.cookieString) throw new CdpPageError('AUTH_UNVERIFIED');
    // Historical credentials remain sensitive after native rotation. Keep them
    // for report sanitizers only; cookieString and scope validation use the live snapshot.
    const current = { ...stored, ...before, redactionCookies: [...(Array.isArray(stored.cookies) ? stored.cookies : []), ...before.cookies] };
    const result = await read(page, selectedTab, identity, current);
    const after = await readMerchantCookieScope(platform, page, selectedTab, identity);
    const sanitizer = createReportSanitizer(after.cookies.filter(cookie => !before.cookies.some(previous =>
      previous.name === cookie.name && previous.value === cookie.value && previous.domain === cookie.domain && previous.path === cookie.path)));
    if (JSON.stringify(sanitizer.json(result)) !== JSON.stringify(result)) throw new CdpPageError('PAGE_READ_FAILED');
    return result;
  }, acceptsPage, workUrl);
}

/** Read the selected account's verified snapshot and confirm it around the page operation. */
export async function withRegisteredMerchantPage<T>(
  platformId: string, tabId: string | undefined,
  read: (page: PageProbe, tabId: string, identity: PageIdentity, stored: StoredCookie) => Promise<T>,
  acceptsPage?: (url: URL) => boolean,
): Promise<T> {
  const platform = getPlatform(platformId);
  const merchantPage = platform.merchantPage;
  if (!merchantPage) throw new CdpPageError('PAGE_UNSUPPORTED');
  const definition = acceptsPage ? {
    ...merchantPage,
    classify(url: URL) {
      const state = merchantPage.classify(url);
      return state === 'supported' && !acceptsPage(url) ? undefined : state;
    },
  } : merchantPage;
  if ((await loadCookieSnapshot(platformId))?.authSource !== 'merchant_platform_login') {
    throw new CdpPageError(await noSessionFailure(platformId));
  }
  return readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition, tabId) },
    async (page, selectedTab, identity) => {
      const stored = await loadCookieSnapshot(platformId, identity.accountId);
      if (stored?.authSource !== 'merchant_platform_login') throw new CdpPageError('IDENTITY_MISMATCH');
      const rotating = new Map<string, CookieEntry>();
      const observe = platformId === 'sycm' ? (cookies: CookieEntry[]) => {
        for (const cookie of cookies) if (isSycmReportCredential(cookie)) rotating.set(cookie.value, cookie);
      } : undefined;
      await requireMerchantCookieScope(platform, page, selectedTab, identity, stored, observe);
      const result = await read(page, selectedTab, identity, stored);
      await requireMerchantCookieScope(platform, page, selectedTab, identity, stored, observe);
      if (rotating.size) {
        const filtered = createReportSanitizer([...rotating.values()]).json(result);
        if (JSON.stringify(filtered) !== JSON.stringify(result)) throw new CdpPageError('PAGE_READ_FAILED');
      }
      return result;
    });
}

/** Capture a selected, already logged-in merchant page via the shared store. */
export async function captureMerchantPlatformSession(platformId: string, tabId?: string): Promise<LoginResult> {
  const identity = await captureBrowserPlatformSession(platformId, tabId);
  return {
    success: true, accountId: identity.accountId, message: '已登记当前商家浏览器会话',
    platforms: [{ platformId, success: true, accountId: identity.accountId, message: '就绪' }],
  };
}

/** Verify each product independently; never copy credentials between platforms. */
export async function captureBrowserPlatformSession(
  platformId: string, tabId?: string, expectedIdentity?: PageIdentity,
): Promise<PageIdentity> {
  const platform = getPlatform(platformId);
  const definition = platform.merchantPage ?? await platform.getReportPage?.();
  if (!definition || platformId === 'taobao') throw new CdpPageError('PAGE_UNSUPPORTED');
  const session = await readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition, tabId), expectedIdentity },
    async (page, selectedTab, identity) => {
      if (platform.merchantPage) {
        const captured = await readMerchantCookieScope(platform, page, selectedTab, identity);
        if (!captured.cookieString) throw new CdpPageError('AUTH_UNVERIFIED');
        return { identity, captured };
      }
      const candidate = await extractCookies(platform, selectedTab);
      const access = await platform.checkAccess(candidate.cookieString, candidate.csrfId, candidate.tokens, { tabId: selectedTab, candidate });
      if (!access.valid || !access.accountId || !candidate.cookieString || (platformId === 'wxt' && !candidate.csrfId)) {
        throw new CdpPageError('AUTH_UNVERIFIED');
      }
      if (access.accountId !== identity.accountId || access.storeId !== identity.storeId) throw new CdpPageError('IDENTITY_MISMATCH');
      return { identity, captured: access.checkedSnapshot ?? candidate };
    });
  const { accountId, masterAccountId, businessId, storeId, brandId, authorizationScope } = session.identity;
  if (platform.merchantPersistAuthorizationScope && !authorizationScope) throw new CdpPageError('AUTH_UNVERIFIED');
  await saveCookie({ ...session.captured, platformId, accountId, masterAccountId, businessId, storeId, brandId,
    ...(platform.merchantPersistAuthorizationScope && { authorizationScope }),
    authSource: platform.merchantPage ? 'merchant_platform_login' : 'alimama_login', updatedAt: new Date().toISOString() });
  await clearPlatformAccessStatus(platformId).catch(() => {});
  return session.identity;
}

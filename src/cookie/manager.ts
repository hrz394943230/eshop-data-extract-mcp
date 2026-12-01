import { readAuthorizedPage, resolvePlatformTab, type PageIdentity, type PageProbe } from '../cdp/page-session.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { isSycmReportCredential, readMerchantCookieScope, requireMerchantCookieScope } from './platforms/merchant-report.js';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { cookieDir, cookiePath, ensureDir } from '../storage/paths.js';
import { PLATFORMS, getPlatform } from './platform-registry.js';
import {
  isCdpAvailable,
  ensureCdpAvailable,
  extractCookies,
  openPage,
  waitForLogin,
  taobaoIsolatedLogin,
} from './cdp.js';
import type { CookieEntry, StoredCookie } from './types.js';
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

export async function loadLatestCookie(platformId: string): Promise<StoredCookie | null> {
  try {
    const dir = cookieDir(platformId);
    const files = await fs.readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    if (jsonFiles.length === 0) return null;

    let latest: StoredCookie | null = null;
    let latestTime = 0;

    for (const file of jsonFiles) {
      const content = await fs.readFile(`${dir}/${file}`, 'utf-8');
      const raw = JSON.parse(content) as Record<string, unknown>;
      const data = hydrateLegacyCookie(raw);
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
  if (platform.merchantPage) return withRegisteredMerchantPage(platformId, undefined, async (_page, _tab, _identity, stored) => stored);
  const stored = await loadLatestCookie(platformId);

  if (stored) {
    try {
      const res = await platform.checkAccess(stored.cookieString, stored.csrfId, stored.tokens);
      if (res.valid) return stored;
    } catch {
      // cookie invalid, try refresh
    }

    if (refreshMode !== 'none' && await isCdpAvailable()) {
      const refreshed = await refreshCookieViaCdp(platformId, {
        mode: refreshMode,
        existingAccountId: stored.accountId,
      });
      if (refreshed) return refreshed;
    }
  }

  const loginHint = platformId === 'taobao' ? 'tb_login' : 'alimama_login';
  throw new Error(`COOKIE_EXPIRED: 请使用 ${loginHint} 登录（平台: ${platformId}）`);
}

export async function refreshCookieViaCdp(
  platformId: string,
  options: RefreshCookieViaCdpOptions,
): Promise<StoredCookie | null> {
  if (!(await isCdpAvailable())) return null;

  const platform = getPlatform(platformId);

  try {
    if (options.mode === 'silent' && platform.silentRefreshAllowed === false) {
      return null;
    }

    // 只有显式交互式刷新允许打开页面；商品采集链路不得走到这里。
    if (options.mode === 'interactive') {
      const refreshUrl = platform.interactiveRefreshUrl ?? platform.seedUrl;
      if (refreshUrl) {
        await openPage(refreshUrl);
      }
      await new Promise((r) => setTimeout(r, 3000));
    }

    const { cookies, cookieString, csrfId, tokens } = await extractCookies(platform);
    if (!csrfId && platformId === 'wxt') return null;

    const res = await platform.checkAccess(cookieString, csrfId, tokens);
    if (!res.valid) return null;

    const accountId = options.existingAccountId || res.accountId || 'default';

    const stored: StoredCookie = {
      platformId,
      accountId,
      cookieString,
      csrfId,
      tokens,
      cookies,
      updatedAt: new Date().toISOString(),
    };

    await saveCookie(stored);
    return stored;
  } catch {
    return null;
  }
}

// --- 高阶能力函数（MCP tool 层直接调用） ---

export interface PlatformLoginStatus {
  platformId: string;
  success: boolean;
  accountId: string;
  message: string;
}

export interface LoginResult {
  success: boolean;
  accountId: string;
  message: string;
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
  if (!(await ensureCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: 无法启动 Chrome，请手动启动带调试端口的 Chrome',
      platforms: [],
    };
  }

  await openPage('https://one.alimama.com');

  try {
    await waitForLogin();
  } catch (err) {
    return {
      success: false,
      accountId: '',
      message: `登录超时: ${err instanceof Error ? err.message : String(err)}`,
      platforms: [],
    };
  }

  // 阿里妈妈登录只负责商家侧平台。淘宝 C 端必须通过 tb_login
  // 单独保存买家 cookie，避免商家账号 cookie 覆盖淘宝买家态。
  const platformStatuses: PlatformLoginStatus[] = [];
  let primaryAccountId = '';

  for (const platform of PLATFORMS.filter(p => p.id !== 'taobao' && !p.merchantPage)) {
    const status = await extractForPlatform(platform);
    platformStatuses.push(status);
    if (status.success && !primaryAccountId) {
      primaryAccountId = status.accountId;
    }
  }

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

async function extractForPlatform(platform: import('./platform.js').PlatformDef): Promise<PlatformLoginStatus> {
  try {
    // 如果平台需要额外访问 seedUrl 触发 cookie 种植
    if (platform.seedUrl) {
      await openPage(platform.seedUrl);
      await new Promise((r) => setTimeout(r, 4000));
    }

    const { cookies, cookieString, csrfId, tokens } = await extractCookies(platform);

    if (!csrfId && platform.id === 'wxt') {
      return {
        platformId: platform.id,
        success: false,
        accountId: '',
        message: '无法从页面 URL 提取 csrfId',
      };
    }

    const res = await platform.checkAccess(cookieString, csrfId, tokens);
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
      cookieString,
      csrfId,
      tokens,
      cookies,
      updatedAt: new Date().toISOString(),
    });

    return {
      platformId: platform.id,
      success: true,
      accountId,
      message: `${platform.id} 就绪`,
    };
  } catch (err) {
    return {
      platformId: platform.id,
      success: false,
      accountId: '',
      message: `${platform.id} 提取异常: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * 淘宝 C 端独立登录（隔离上下文）：
 * 在独立的浏览器上下文中打开淘宝 → 用户登录 → 提取 cookie。
 * 不影响主上下文中的 DMP/WXT 卖家登录态。
 */
export async function taobaoLogin(): Promise<LoginResult> {
  if (!(await ensureCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: 无法启动 Chrome，请手动启动带调试端口的 Chrome',
      platforms: [],
    };
  }

  const platform = getPlatform('taobao');

  try {
    // 在隔离上下文中完成登录 + 提取 cookie
    const { cookies, cookieString, tokens } = await taobaoIsolatedLogin(platform);

    if (!cookieString) {
      return {
        success: false,
        accountId: '',
        message: '淘宝 cookie 提取为空',
        platforms: [{ platformId: 'taobao', success: false, accountId: '', message: 'cookie 为空' }],
      };
    }

    // 验证登录态
    const res = await platform.checkAccess(cookieString, '', tokens);
    if (!res.valid) {
      return {
        success: false,
        accountId: '',
        message: '淘宝 cookie 验证失败，登录态可能无效',
        platforms: [{ platformId: 'taobao', success: false, accountId: '', message: '验证失败' }],
      };
    }

    const accountId = res.accountId || 'default';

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

    return {
      success: true,
      accountId,
      message: `淘宝登录成功，账号: ${accountId}（隔离上下文，不影响卖家登录态）`,
      platforms: [{ platformId: 'taobao', success: true, accountId, message: '就绪' }],
    };
  } catch (err) {
    return {
      success: false,
      accountId: '',
      message: err instanceof Error ? err.message : String(err),
      platforms: [{ platformId: 'taobao', success: false, accountId: '', message: String(err) }],
    };
  }
}

/**
 * Cookie 刷新：在已登录的 Chrome 上重新提取所有平台 cookie。
 */
export async function refreshCookie(): Promise<RefreshResult> {
  if (!(await isCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: Chrome 未启动，请使用 alimama_login 登录',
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
      : 'Cookie 刷新失败，请使用 alimama_login 重新登录',
    platforms: platformStatuses,
    expiresHint: '',
  };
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
  if ((await loadCookieSnapshot(platformId))?.authSource !== 'merchant_platform_login') throw new CdpPageError('SESSION_REQUIRED');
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
  const platform = getPlatform(platformId);
  const definition = platform.merchantPage;
  if (!definition) throw new CdpPageError('PAGE_UNSUPPORTED');
  const session = await readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition, tabId) },
    async (page, selectedTab, identity) => {
      const captured = await readMerchantCookieScope(platform, page, selectedTab, identity);
      if (!captured.cookieString) throw new CdpPageError('AUTH_UNVERIFIED');
      return { identity, captured };
    });
  const { accountId, masterAccountId, businessId, storeId, brandId, authorizationScope } = session.identity;
  if (platform.merchantPersistAuthorizationScope && !authorizationScope) throw new CdpPageError('AUTH_UNVERIFIED');
  await saveCookie({ ...session.captured, platformId, accountId, masterAccountId, businessId, storeId, brandId,
    ...(platform.merchantPersistAuthorizationScope && { authorizationScope }),
    authSource: 'merchant_platform_login', updatedAt: new Date().toISOString() });
  return {
    success: true, accountId, message: '已登记当前商家浏览器会话',
    platforms: [{ platformId, success: true, accountId, message: '就绪' }],
  };
}

import fs from 'node:fs/promises';
import { cookieDir, cookiePath, ensureDir } from '../storage/paths.js';
import { PLATFORMS, getPlatform } from './platform-registry.js';
import {
  isCdpAvailable,
  extractCookies,
  openPage,
  waitForLogin,
} from './cdp.js';
import { launchChrome } from './chrome-launcher.js';
import type { StoredCookie } from './types.js';
import { hydrateLegacyCookie } from './types.js';

// --- 基础 CRUD ---

export async function saveCookie(data: StoredCookie): Promise<void> {
  await ensureDir(cookieDir(data.platformId));
  await fs.writeFile(
    cookiePath(data.platformId, data.accountId),
    JSON.stringify(data, null, 2),
  );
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

// --- 校验与刷新 ---

export async function getValidCookie(platformId: string): Promise<StoredCookie> {
  const platform = getPlatform(platformId);
  const stored = await loadLatestCookie(platformId);

  if (stored) {
    try {
      const res = await platform.checkAccess(stored.cookieString, stored.csrfId, stored.tokens);
      if (res.valid) return stored;
    } catch {
      // cookie invalid, try refresh
    }

    if (await isCdpAvailable()) {
      const refreshed = await refreshCookieViaCdp(platformId, stored.accountId);
      if (refreshed) return refreshed;
    }
  }

  throw new Error(`COOKIE_EXPIRED: 请使用 alimama_login 登录（平台: ${platformId}）`);
}

export async function refreshCookieViaCdp(
  platformId: string,
  existingAccountId?: string,
): Promise<StoredCookie | null> {
  if (!(await isCdpAvailable())) return null;

  const platform = getPlatform(platformId);

  try {
    // 如果平台需要 seedUrl，先访问触发 cookie 种植
    if (platform.seedUrl) {
      await openPage(platform.seedUrl);
      await new Promise((r) => setTimeout(r, 3000));
    }

    const { cookies, cookieString, csrfId, tokens } = await extractCookies(platform);
    if (!csrfId && platformId === 'wxt') return null;

    const res = await platform.checkAccess(cookieString, csrfId, tokens);
    if (!res.valid) return null;

    const accountId = existingAccountId || res.accountId || 'default';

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
  if (!(await isCdpAvailable())) {
    launchChrome();
    await new Promise((r) => setTimeout(r, 3000));
    if (!(await isCdpAvailable())) {
      return {
        success: false,
        accountId: '',
        message: 'CDP_UNAVAILABLE: 无法启动 Chrome，请手动启动带调试端口的 Chrome',
        platforms: [],
      };
    }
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

  // 遍历所有已注册平台，逐个提取 cookie
  const platformStatuses: PlatformLoginStatus[] = [];
  let primaryAccountId = '';

  for (const platform of PLATFORMS) {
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

  for (const platform of PLATFORMS) {
    const existing = await loadLatestCookie(platform.id);
    const refreshed = await refreshCookieViaCdp(platform.id, existing?.accountId);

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

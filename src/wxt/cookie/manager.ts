import fs from 'node:fs/promises';
import { cookieDir, cookiePath, ensureDir } from '../../storage/paths.js';
import { SOURCE } from '../config.js';
import {
  isCdpAvailable,
  extractCookiesViaCdp,
  openLoginPage,
  waitForLogin,
} from './cdp.js';
import { launchChrome } from './chrome-launcher.js';
import { checkAccess } from '../api/client.js';
import type { StoredCookie } from '../api/types.js';

export async function saveCookie(data: StoredCookie): Promise<void> {
  await ensureDir(cookieDir(SOURCE));
  await fs.writeFile(cookiePath(SOURCE, data.accountId), JSON.stringify(data, null, 2));
}

export async function loadLatestCookie(): Promise<StoredCookie | null> {
  try {
    const dir = cookieDir(SOURCE);
    const files = await fs.readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    if (jsonFiles.length === 0) return null;

    let latest: StoredCookie | null = null;
    let latestTime = 0;

    for (const file of jsonFiles) {
      const content = await fs.readFile(`${dir}/${file}`, 'utf-8');
      const data = JSON.parse(content) as StoredCookie;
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

export async function getValidCookie(): Promise<StoredCookie> {
  const stored = await loadLatestCookie();

  if (stored) {
    try {
      const res = await checkAccess(stored.cookieString, stored.csrfId);
      if (res.info?.ok) return stored;
    } catch {
      // cookie invalid, try refresh
    }

    // Try CDP refresh
    if (await isCdpAvailable()) {
      const refreshed = await refreshCookieViaCdp(stored.accountId);
      if (refreshed) return refreshed;
    }
  }

  throw new Error('COOKIE_EXPIRED: 请使用 login tool 登录阿里妈妈');
}

export async function refreshCookieViaCdp(
  existingAccountId?: string,
): Promise<StoredCookie | null> {
  if (!(await isCdpAvailable())) return null;

  try {
    const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();
    if (!csrfId) return null;

    const res = await checkAccess(cookieString, csrfId);
    if (!res.info?.ok) return null;

    const accountId =
      existingAccountId || res.data?.meta?.nickName || String(res.data?.meta?.memberId || '') || 'default';
    const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

    const stored: StoredCookie = {
      accountId,
      cookieString,
      csrfId: finalCsrfId,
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

export interface LoginResult {
  success: boolean;
  accountId: string;
  message: string;
}

export interface RefreshResult {
  success: boolean;
  accountId: string;
  message: string;
  expiresHint: string;
}

/**
 * 万相台登录：如 Chrome 未启动则拉起，引导用户登录后从 CDP 提取 cookie。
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
      };
    }
  }

  await openLoginPage();

  try {
    await waitForLogin();
  } catch (err) {
    return {
      success: false,
      accountId: '',
      message: `登录超时: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();
  if (!csrfId) {
    return {
      success: false,
      accountId: '',
      message: '无法从页面 URL 提取 csrfId，请确认已成功登录阿里妈妈',
    };
  }

  const res = await checkAccess(cookieString, csrfId);
  if (!res.info?.ok) {
    return {
      success: false,
      accountId: '',
      message: '登录验证失败，请重新尝试',
    };
  }

  const accountId =
    res.data?.meta?.nickName || String(res.data?.meta?.memberId || '') || 'default';
  const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

  await saveCookie({
    accountId,
    cookieString,
    csrfId: finalCsrfId,
    cookies,
    updatedAt: new Date().toISOString(),
  });

  return {
    success: true,
    accountId,
    message: `登录成功，账号: ${accountId}`,
  };
}

/**
 * 万相台 cookie 刷新：在已登录的 Chrome 上重新提取 cookie，不弹登录窗口。
 */
export async function refreshCookie(): Promise<RefreshResult> {
  if (!(await isCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: Chrome 未启动，请使用 wxt_login 登录',
      expiresHint: '',
    };
  }

  const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();
  if (!csrfId) {
    return {
      success: false,
      accountId: '',
      message: '无法从页面 URL 提取 csrfId，请先在 Chrome 中打开阿里妈妈',
      expiresHint: '',
    };
  }

  const res = await checkAccess(cookieString, csrfId);
  if (!res.info?.ok) {
    return {
      success: false,
      accountId: '',
      message: 'Cookie 验证失败，请使用 wxt_login 重新登录',
      expiresHint: '',
    };
  }

  const existing = await loadLatestCookie();
  const accountId =
    existing?.accountId ||
    res.data?.meta?.nickName ||
    String(res.data?.meta?.memberId || '') ||
    'default';
  const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

  await saveCookie({
    accountId,
    cookieString,
    csrfId: finalCsrfId,
    cookies,
    updatedAt: new Date().toISOString(),
  });

  const maxExpiry = cookies.reduce(
    (max, c) => (c.expires > max ? c.expires : max),
    0,
  );
  const expiresHint =
    maxExpiry > 0
      ? `最长 cookie 过期时间: ${new Date(maxExpiry * 1000).toLocaleString()}`
      : '无法确定过期时间';

  return {
    success: true,
    accountId,
    message: `Cookie 刷新成功，账号: ${accountId}`,
    expiresHint,
  };
}

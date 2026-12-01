import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import type { PlatformDef } from './platform.js';
import type { CookieEntry } from './types.js';
import { extractWxtCsrfFromPage } from './cdp-wxt-csrf.js';
import { launchChrome } from './chrome-launcher.js';
import {
  connectBrowserTarget,
  connectPageTarget,
  isCdpAvailable,
} from './cdp-browser.js';

export {
  connectBrowserTarget,
  isCdpAvailable,
} from './cdp-browser.js';

const CDP_BOOT_TIMEOUT_MS = 15_000;
const CDP_POLL_INTERVAL_MS = 500;

export async function ensureCdpAvailable(
  timeoutMs = CDP_BOOT_TIMEOUT_MS,
): Promise<boolean> {
  if (await isCdpAvailable()) return true;

  launchChrome();

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isCdpAvailable()) return true;
    await sleep(CDP_POLL_INTERVAL_MS);
  }
  return false;
}

/**
 * 通用 CDP cookie 提取：一个函数服务所有平台。
 * 根据 PlatformDef 的 cookieUrls 提取 cookie，然后由平台自行解析 csrf/tokens。
 */
export async function extractCookiesForPlatform(platform: PlatformDef, targetId?: string, pageUrl?: string): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}> {
  const client = targetId ? await connectPageTarget(targetId) : await CDP({ port: CDP_PORT });
  try {
    const { Network } = client;
    await Network.enable();

    const urls = pageUrl === undefined ? platform.cookieUrls : [pageUrl, ...(
      typeof platform.merchantRequestUrls === 'function' ? platform.merchantRequestUrls(new URL(pageUrl)) : platform.merchantRequestUrls ?? []
    )];
    if (pageUrl !== undefined && platform.merchantScopedCookiePaths?.length) {
      const scopes = platform.merchantScopedCookiePaths.map(scope => ({ url: new URL(scope.origin), path: scope.path }));
      // Resolve only the Cookie paths that can apply to a dynamic report endpoint.
      const { cookies } = await Network.getAllCookies();
      for (const { domain, path } of cookies) {
        const host = domain.replace(/^\./, '');
        for (const scope of scopes) {
          const hostname = scope.url.hostname;
          if ((hostname !== host && !(domain.startsWith('.') && hostname.endsWith(`.${host}`))) || !scope.path.test(path)) continue;
          const scoped = new URL(scope.url);
          scoped.pathname = path;
          if (scoped.pathname === path) urls.push(scoped.href);
        }
      }
    }
    const { cookies: rawCookies } = await Network.getCookies({ urls: [...new Set(urls)] });

    const entries = rawCookies.map(({ name, value, domain, path, expires }) => ({ name, value, domain, path, expires }));
    const byName = new Map(entries.map(entry => [entry.name, entry]));
    const cookies = pageUrl === undefined ? Array.from(byName.values()) : entries;
    const cookieString = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const csrfId = platform.extractCsrf(byName);
    const tokens = platform.extractTokens(byName);

    return { cookies, cookieString, csrfId, tokens };
  } finally {
    await client.close();
  }
}

/**
 * WXT 平台 cookie 提取的包装：在通用提取后，额外从页面提取 csrfId。
 */
export async function extractCookiesForWxt(platform: PlatformDef): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}> {
  const result = await extractCookiesForPlatform(platform);
  if (!result.csrfId) {
    result.csrfId = await extractWxtCsrfFromPage();
  }
  return result;
}

/**
 * 根据平台提取 cookie（自动判断是否需要 WXT 特殊处理）。
 */
export async function extractCookies(platform: PlatformDef): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}> {
  if (platform.id === 'wxt') {
    return extractCookiesForWxt(platform);
  }
  return extractCookiesForPlatform(platform);
}

/**
 * 通过 CDP Page.bringToFront 把指定 tab 激活并将 Chrome 窗口推到操作系统前台。
 * 纯 CDP 协议实现，跨平台无需 osascript/powershell。
 */
export async function activateAndFocus(targetId: string): Promise<void> {
  const pageClient = await connectPageTarget(targetId);
  try {
    await pageClient.Page.bringToFront();
  } finally {
    await pageClient.close();
  }
}

/** 打开指定 URL 的新标签页，并激活该 tab + Chrome 窗口前台 */
export async function openPage(url: string): Promise<void> {
  const client = await connectBrowserTarget();
  try {
    const { Target } = client;
    const { targetId } = await Target.createTarget({ url });
    await activateAndFocus(targetId);
  } finally {
    await client.close();
  }
}

/**
 * 等待用户完成阿里妈妈 SSO 登录。
 * 检测 one.alimama.com 标签页是否已离开登录页。
 */
export async function waitForLogin(timeoutMs = 300_000): Promise<string> {
  const start = Date.now();
  let consecutiveErrors = 0;

  while (Date.now() - start < timeoutMs) {
    try {
      const client = await connectBrowserTarget();
      try {
        const { Target } = client;
        const targets = await Target.getTargets();

        consecutiveErrors = 0;

        for (const t of targets.targetInfos) {
          if (!t.url || !t.url.includes('one.alimama.com')) continue;
          if (t.url.includes('/login/') || t.url.includes('login.')) continue;

          const url = new URL(t.url);
          const csrf = url.searchParams.get('csrfId');
          if (csrf) return csrf;

          if (t.url.includes('csrfId=')) {
            const match = t.url.match(/csrfId=([^&]+)/);
            if (match) return match[1];
          }

          if (
            t.url.includes('one.alimama.com/index.html')
            && !t.url.includes('login')
          ) {
            return '';
          }
        }
      } finally {
        await client.close();
      }
    } catch {
      consecutiveErrors++;
      // 连续 3 次 CDP 连接失败，浏览器可能已关闭
      if (consecutiveErrors >= 3) {
        throw new Error('USER_CANCELLED: 浏览器已关闭，登录已取消');
      }
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  throw new Error('Login timeout: 5 minutes elapsed without detecting login');
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

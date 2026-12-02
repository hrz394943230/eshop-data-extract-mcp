import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import type { PlatformAccessContext, PlatformDef } from './platform.js';
import { cookieScopeSignature, type BrowserCookieSnapshot, type CookieEntry } from './types.js';
import { taobaoPageDefinition } from '../cdp/taobao-page.js';
import { CdpPageError, isPlatformVerification, browserHasVerificationNotice } from '../cdp/page-errors.js';
import { readAuthorizedPage, resolvePlatformTab, type PageDefinition } from '../cdp/page-session.js';
import { extractWxtCsrfFromPage, wxtCsrfExpression } from './cdp-wxt-csrf.js';
import { API_BASE as WXT_ORIGIN } from '../wxt/config.js';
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

export function cookieStringsMatch(actual: string, expected: string): boolean {
  const ordered = (value: string) => value.split('; ').sort().join('; ');
  return Boolean(actual) && ordered(actual) === ordered(expected);
}

/** Require the same Cookie scope and stable login credential during the WXT identity probe. */
function matchesWxtRegistration(current: CookieEntry[], candidate: CookieEntry[]): boolean {
  if (current.length === 0 || candidate.length === 0) return false;
  if (cookieScopeSignature(current) === cookieScopeSignature(candidate)) return true;
  if (!candidate.some(cookie => cookie.path === '/' && cookie.domain === '.alimama.com' &&
      (cookie.name === 'cookie2' || cookie.name === 'sgcookie') && Boolean(cookie.value))) return false;
  const stable = (cookies: CookieEntry[]) => cookieScopeSignature(cookies.map(cookie => {
    const rotation = cookie.path === '/' && (
      cookie.domain === '.alimama.com' && (cookie.name === '_tb_token_' || cookie.name === 'tfstk') ||
      cookie.domain === 'one.alimama.com' && cookie.name === '_tb_token_'
    );
    return rotation && cookie.value ? { ...cookie, value: '' } : cookie;
  }));
  return stable(current) === stable(candidate);
}

/** Confirm the active account or bind a new snapshot to the page used for the access probe. */
export async function verifyAlimamaPageCookie(
  platform: PlatformDef, definition: PageDefinition, cookieString: string, context?: PlatformAccessContext,
) {
  return readAuthorizedPage(definition, { tabId: await resolvePlatformTab(definition, context?.tabId) }, async (_, tabId, identity) => {
    const legacyDmp = platform.id === 'dmp' && context?.stored?.accountId === 'default';
    if (context?.stored && !legacyDmp) return { valid: true, ...identity };
    if (platform.id === 'wxt' && context?.candidate) {
      const checkedSnapshot = await extractCookiesForWxt(platform, tabId);
      const valid = Boolean(checkedSnapshot.csrfId) && matchesWxtRegistration(checkedSnapshot.cookies, context.candidate.cookies);
      return { valid, ...identity, ...(valid && { checkedSnapshot }) };
    }
    const current = await extractCookiesForPlatform(platform, tabId);
    const valid = cookieStringsMatch(current.cookieString, cookieString);
    if (legacyDmp && !valid) throw new CdpPageError('IDENTITY_MISMATCH');
    return {
      valid,
      ...identity,
    };
  });
}

/**
 * WXT 平台 cookie 提取的包装：在通用提取后，额外从页面提取 csrfId。
 */
export async function extractCookiesForWxt(platform: PlatformDef, targetId?: string): Promise<BrowserCookieSnapshot> {
  const result = await extractCookiesForPlatform(platform, targetId, WXT_ORIGIN);
  if (!result.csrfId) {
    result.csrfId = await extractWxtCsrfFromPage(targetId);
  }
  return result;
}

/**
 * 根据平台提取 cookie（自动判断是否需要 WXT 特殊处理）。
 */
export async function extractCookies(platform: PlatformDef, targetId?: string): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}> {
  if (platform.id === 'wxt') {
    return extractCookiesForWxt(platform, targetId);
  }
  return extractCookiesForPlatform(platform, targetId);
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
export async function openPage(url: string): Promise<string> {
  const client = await connectBrowserTarget();
  try {
    const { Target } = client;
    const { targetId } = await Target.createTarget({ url });
    await activateAndFocus(targetId);
    return targetId;
  } finally {
    await client.close();
  }
}

/**
 * 等待用户完成阿里妈妈 SSO 登录。
 * 检测 one.alimama.com 标签页是否已离开登录页。
 */
export async function waitForLogin(timeoutMs = 300_000, targetId?: string, requireCsrf = targetId !== undefined): Promise<string> {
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
          if (!t.url || t.type !== 'page' || (targetId && t.targetId !== targetId)) continue;
          const url = new URL(t.url);
          const taobaoState = taobaoPageDefinition.classify(url);
          if (targetId && (taobaoState === 'verification' ||
              (url.origin === WXT_ORIGIN && url.pathname.startsWith('/_____tmd_____/') && !/\/_____tmd_____\/.*login/.test(url.pathname)))) {
            throw new CdpPageError('PLATFORM_VERIFICATION');
          }
          const isWxtHome = url.origin === WXT_ORIGIN && ['/', '/index.html'].includes(url.pathname);
          if (targetId) {
            const isRecognizedLogin = taobaoState === 'login' || url.origin === 'https://login.alimama.com' ||
              (url.origin === WXT_ORIGIN && /\/_____tmd_____\/.*login/.test(url.pathname));
            if (!isWxtHome && !isRecognizedLogin) continue;
            const page = await connectPageTarget(targetId);
            try {
              const { result, exceptionDetails } = await page.Runtime.evaluate({
                expression: `(() => {
                  if (location.href !== ${JSON.stringify(url.href)} || document.readyState === 'loading') return null;
                  if (${browserHasVerificationNotice}) return { verification: true };
                  return { csrf: ${isWxtHome ? wxtCsrfExpression : "''"} };
                })()`, returnByValue: true,
              });
              if (exceptionDetails || !result.value) continue;
              if (result.value.verification === true) throw new CdpPageError('PLATFORM_VERIFICATION');
              if (!isWxtHome) continue;
              if (typeof result.value.csrf === 'string' && result.value.csrf) return result.value.csrf;
              if (!requireCsrf && url.pathname === '/index.html' && !t.url.includes('login')) return '';
            } finally {
              await page.close();
            }
            continue;
          }
          if (!isWxtHome) continue;
          const csrf = url.searchParams.get('csrfId');
          if (csrf) return csrf;

          if (t.url.includes('csrfId=')) {
            const match = t.url.match(/csrfId=([^&]+)/);
            if (match) return match[1];
          }

          if (
            url.pathname === '/index.html' && !t.url.includes('login')
          ) {
            return '';
          }
        }
      } finally {
        await client.close();
      }
    } catch (error) {
      if (isPlatformVerification(error)) throw error;
      consecutiveErrors++;
      // 连续 3 次 CDP 连接失败，浏览器可能已关闭
      if (consecutiveErrors >= 3) {
        throw new Error('USER_CANCELLED: 浏览器已关闭，登录已取消');
      }
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  throw new Error(`Login timeout after ${Math.ceil(timeoutMs / 1000)} seconds`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import type { PlatformDef } from './platform.js';
import type { CookieEntry } from './types.js';
import { extractWxtCsrfFromPage } from './cdp-wxt-csrf.js';

export async function isCdpAvailable(): Promise<boolean> {
  try {
    const client = await CDP({ port: CDP_PORT });
    await client.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * 通用 CDP cookie 提取：一个函数服务所有平台。
 * 根据 PlatformDef 的 cookieUrls 提取 cookie，然后由平台自行解析 csrf/tokens。
 */
export async function extractCookiesForPlatform(platform: PlatformDef): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}> {
  const client = await CDP({ port: CDP_PORT });
  try {
    const { Network } = client;
    await Network.enable();

    const { cookies: rawCookies } = await Network.getCookies({
      urls: platform.cookieUrls,
    });

    // by-name dedup（keep last 策略）
    const byName = new Map<string, CookieEntry>();
    for (const c of rawCookies) {
      byName.set(c.name, {
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        expires: c.expires,
      });
    }
    const cookies = Array.from(byName.values());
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

/** 打开指定 URL 的新标签页 */
export async function openPage(url: string): Promise<void> {
  const client = await CDP({ port: CDP_PORT });
  try {
    const { Target } = client;
    await Target.createTarget({ url });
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

  while (Date.now() - start < timeoutMs) {
    try {
      const client = await CDP({ port: CDP_PORT });
      try {
        const { Target } = client;
        const targets = await Target.getTargets();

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
      // CDP not ready yet
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  throw new Error('Login timeout: 5 minutes elapsed without detecting login');
}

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

/**
 * 通过 CDP Page.bringToFront 把指定 tab 激活并将 Chrome 窗口推到操作系统前台。
 * 纯 CDP 协议实现，跨平台无需 osascript/powershell。
 */
export async function activateAndFocus(targetId: string): Promise<void> {
  const pageClient = await CDP({ port: CDP_PORT, target: targetId });
  try {
    await pageClient.Page.bringToFront();
  } finally {
    await pageClient.close();
  }
}

/** 打开指定 URL 的新标签页，并激活该 tab + Chrome 窗口前台 */
export async function openPage(url: string): Promise<void> {
  const client = await CDP({ port: CDP_PORT });
  try {
    const { Target } = client;
    const { targetId } = await Target.createTarget({ url });
    await activateAndFocus(targetId);
  } finally {
    await client.close();
  }
}

// ─── 淘宝 C 端隔离登录（Cookie 临时替换法） ───

export interface IsolatedLoginResult {
  cookies: CookieEntry[];
  cookieString: string;
  tokens: Record<string, string>;
}

/**
 * 淘宝 C 端登录（全量 Cookie 临时替换法）：
 * 1. 保存浏览器中 **所有** cookie（确保完整恢复）
 * 2. 清除所有 cookie，让浏览器处于干净状态
 * 3. 打开淘宝首页，等待用户用买家号登录
 * 4. 提取买家的 cookie
 * 5. 再次清除所有 cookie（包括 SSO 在各子域种的 cookie）
 * 6. 恢复步骤 1 保存的所有 cookie，DMP/WXT 不受影响
 */
export async function taobaoIsolatedLogin(
  platform: PlatformDef,
  timeoutMs = 300_000,
): Promise<IsolatedLoginResult> {
  const client = await CDP({ port: CDP_PORT });

  try {
    const { Network, Target } = client;
    await Network.enable();

    // 1. 保存浏览器中所有 cookie（全量快照）
    const { cookies: allSavedCookies } = await (Network as any).getAllCookies();

    // 2. 清除所有 cookie
    await (Network as any).clearBrowserCookies();

    // 3. 打开淘宝首页并激活到前台
    const { targetId } = await Target.createTarget({ url: platform.seedUrl || 'https://www.taobao.com' });
    await activateAndFocus(targetId);

    // 4. 等待用户登录（可能因浏览器关闭而中断）
    let loginError: Error | null = null;
    try {
      await waitForTaobaoLogin(client, timeoutMs);
    } catch (err) {
      loginError = err instanceof Error ? err : new Error(String(err));
    }

    // 5. 无论登录成功与否，都尝试恢复原有 cookie（保护卖家登录态）
    const restoreCookies = async () => {
      try {
        await (Network as any).clearBrowserCookies();
        for (const c of allSavedCookies) {
          await Network.setCookie({
            name: c.name,
            value: c.value,
            domain: c.domain,
            path: c.path,
            expires: c.expires,
            httpOnly: c.httpOnly,
            secure: c.secure,
            sameSite: c.sameSite as 'Strict' | 'Lax' | 'None' | undefined,
          });
        }
      } catch {
        // 浏览器已关闭，无法恢复 — 但原有 cookie 已持久化到磁盘，下次启动 Chrome 后不影响
      }
    };

    // 登录失败（用户取消或超时），恢复 cookie 后抛出
    if (loginError) {
      await restoreCookies();
      throw loginError;
    }

    // 6. 提取买家全量 cookie（SSO 登录会在 .taobao.com/.tmall.com/.alibaba.com 等域种 cookie）
    const { cookies: buyerAllCookies } = await (Network as any).getAllCookies();

    // 全量保存（供 QA 等需要页面级认证的场景使用）
    const cookies: CookieEntry[] = buyerAllCookies.map((c: any) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.expires,
    }));

    // cookieString 只拼 .taobao.com 域的（供 mtop API 使用）
    const taobaoCookies = cookies.filter((c) =>
      c.domain.includes('.taobao.com') || c.domain.includes('taobao.com'),
    );
    const cookieString = taobaoCookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const byName = new Map<string, CookieEntry>();
    for (const c of taobaoCookies) {
      byName.set(c.name, c);
    }
    const tokens = platform.extractTokens(byName);

    // 7. 清除所有 cookie 并恢复原有 cookie
    await restoreCookies();

    return { cookies, cookieString, tokens };
  } finally {
    await client.close();
  }
}

/**
 * 等待用户完成淘宝登录。
 * 使用已有的 CDP client 轮询检测 unb cookie。
 * 如果浏览器被关闭，立即抛出错误而非等待超时。
 */
async function waitForTaobaoLogin(
  client: CDP.Client,
  timeoutMs: number,
): Promise<void> {
  const start = Date.now();
  const { Network } = client;
  let consecutiveErrors = 0;

  while (Date.now() - start < timeoutMs) {
    try {
      const { cookies } = await Network.getCookies({
        urls: ['https://www.taobao.com'],
      });

      consecutiveErrors = 0;

      const hasUnb = cookies.some((c) => c.name === 'unb' && c.value);
      if (hasUnb) {
        // 等页面 JS 完成 mtop 调用以获取 _m_h5_tk
        const hasH5tk = cookies.some((c) => c.name === '_m_h5_tk' && c.value);
        if (!hasH5tk) {
          await new Promise((r) => setTimeout(r, 3000));
        }
        return;
      }
    } catch {
      consecutiveErrors++;
      // 连续 3 次 CDP 调用失败，检测浏览器是否已关闭
      if (consecutiveErrors >= 3) {
        const cdpAlive = await isCdpAvailable();
        if (!cdpAlive) {
          throw new Error('USER_CANCELLED: 浏览器已关闭，登录已取消');
        }
      }
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  throw new Error('登录超时: 5 分钟内未检测到淘宝登录完成');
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
      const client = await CDP({ port: CDP_PORT });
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

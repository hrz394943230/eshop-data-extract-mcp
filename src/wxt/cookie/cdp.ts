import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../../config.js';
import type { CookieEntry } from '../api/types.js';

export async function isCdpAvailable(): Promise<boolean> {
  try {
    const client = await CDP({ port: CDP_PORT });
    await client.close();
    return true;
  } catch {
    return false;
  }
}

export async function extractCookiesViaCdp(): Promise<{
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
}> {
  const client = await CDP({ port: CDP_PORT });
  try {
    const { Network } = client;
    await Network.enable();

    // 用 Network.getCookies({ urls }) 让 Chrome 按目标域名规则过滤，
    // 而不是 Network.getAllCookies()——后者会把所有域（包括 .taobao.com
    // 兄弟站）的 cookie 一股脑拼进来，导致 `_tb_token_` / `cookie2` 等
    // 关键名出现重名重复，alimama nginx 代理层对重复 cookie 返回 502。
    const { cookies: rawCookies } = await Network.getCookies({
      urls: ['https://one.alimama.com'],
    });

    // 额外做一层 by-name dedup（保守防御），keep last 策略。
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
    const cookies: CookieEntry[] = Array.from(byName.values());

    const cookieString = cookies
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');

    // Extract csrfId: 先从标签页 URL 获取，再从 cookie 获取
    const { Target } = client;
    const targets = await Target.getTargets();
    let csrfId = '';

    // 方法1：从 URL query 或 hash 中提取
    for (const t of targets.targetInfos) {
      if (t.url && t.url.includes('one.alimama.com') && t.url.includes('csrfId')) {
        const match = t.url.match(/csrfId=([^&]+)/);
        if (match) {
          csrfId = match[1];
          break;
        }
      }
    }

    // 方法2：从页面 performance entries 中提取（已有 API 请求的 URL 含 csrfId）
    if (!csrfId) {
      try {
        const aliTarget = targets.targetInfos.find(
          (t: any) => t.type === 'page' && t.url?.includes('one.alimama.com') && !t.url.includes('login'),
        );
        if (aliTarget) {
          const pageClient = await CDP({ port: CDP_PORT, target: (aliTarget as any).targetId ?? (aliTarget as any).id });
          try {
            const { Runtime } = pageClient;
            const evalResult = await Runtime.evaluate({
              expression: `
                (function() {
                  var entries = performance.getEntriesByType('resource');
                  for (var i = 0; i < entries.length; i++) {
                    var m = entries[i].name.match(/csrfId=([^&]+)/);
                    if (m) return m[1];
                  }
                  return '';
                })()
              `,
              returnByValue: true,
            });
            if (evalResult.result?.value) {
              csrfId = String(evalResult.result.value);
            }
          } finally {
            await pageClient.close();
          }
        }
      } catch {
        // ignore
      }
    }

    return { cookies, cookieString, csrfId };
  } finally {
    await client.close();
  }
}

export async function openLoginPage(): Promise<void> {
  // 连接到浏览器级别，用 Target.createTarget 打开新标签页
  const client = await CDP({ port: CDP_PORT });
  try {
    const { Target } = client;
    await Target.createTarget({ url: 'https://one.alimama.com' });
  } finally {
    await client.close();
  }
}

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

          // 跳过登录页面（hash 路由中包含 login）
          if (t.url.includes('/login/') || t.url.includes('login.')) continue;

          // 检查 URL query 参数中的 csrfId
          const url = new URL(t.url);
          const csrf = url.searchParams.get('csrfId');
          if (csrf) return csrf;

          // 检查 hash 部分中的 csrfId（阿里妈妈可能用 hash 路由传参）
          if (t.url.includes('csrfId=')) {
            const match = t.url.match(/csrfId=([^&]+)/);
            if (match) return match[1];
          }

          // 如果在首页但没有 csrfId，也算登录成功（csrfId 后续从 cookie 获取）
          if (
            t.url.includes('one.alimama.com/index.html') &&
            !t.url.includes('login')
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

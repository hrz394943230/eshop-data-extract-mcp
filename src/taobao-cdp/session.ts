/**
 * CDP worker tab 生命周期管理。
 *
 * 进程级单例：懒创建一个专用 tab，URL 为 https://www.taobao.com/#eshop-mcp-taobao-worker
 * （hash 不触发刷新，用于下次启动识别旧 tab 复用）。
 *
 * 4 个 CDP backend 工具共用该 tab：
 * - window.lib.mtop 必须在 taobao 域下才存在，因此 tab 必须先落到 www.taobao.com
 * - Runtime.evaluate 本身串行，调用方可直接并发提交（CDP 内部排队）
 * - tab 被用户关 / Chrome 重启时，下次 ensure 自动重建
 */

import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import { isCdpAvailable } from '../cookie/cdp.js';
import { launchChrome } from '../cookie/chrome-launcher.js';
import { getPlatform } from '../cookie/platform-registry.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';
import { TaobaoError } from '../taobao/api/errors.js';

export const WORKER_TAB_URL = 'https://www.taobao.com/#eshop-mcp-taobao-worker';

/** 页面加载 + lib.mtop 就绪超时 */
const READY_TIMEOUT_MS = 20_000;
/** Chrome 启动后首次 CDP 可用轮询 */
const CDP_BOOT_TIMEOUT_MS = 15_000;
const CDP_POLL_INTERVAL_MS = 500;

export interface WorkerSession {
  client: CDP.Client;
  targetId: string;
  browserContextId?: string;
}

let sessionPromise: Promise<WorkerSession> | null = null;

/**
 * 获取 worker session（懒创建 + 缓存）。
 * 健康检查不过或 target 丢失 → 清 cache 重建。
 */
export async function ensureWorkerTab(): Promise<WorkerSession> {
  if (sessionPromise) {
    try {
      const existing = await sessionPromise;
      if (await isHealthy(existing)) return existing;
    } catch {
      // fall through to rebuild
    }
    await closeSessionQuiet(sessionPromise);
    sessionPromise = null;
  }

  sessionPromise = createSession();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null;
    throw err;
  }
}

/** 进程退出时清理（在 src/index.ts 里注册一次即可，目前不强制调用） */
export async function disposeWorkerTab(): Promise<void> {
  const p = sessionPromise;
  sessionPromise = null;
  if (p) await closeSessionQuiet(p);
}

// ── internals ─────────────────────────────────────────────

async function createSession(): Promise<WorkerSession> {
  await ensureChromeUp();

  const { browserContextId, targetId } = await createIsolatedWorkerTarget();

  const client = await CDP({ port: CDP_PORT, target: targetId });

  try {
    await client.Runtime.enable();
    await client.Network.enable();
    await client.Page.enable();
    await injectTaobaoCookies(client);

    // 导航到 taobao 域并等 lib.mtop 就绪
    await waitForLibMtop(client);
    await markWorkerTab(client);

    return { client, targetId, browserContextId };
  } catch (err) {
    await client.close().catch(() => {});
    await disposeBrowserContext(browserContextId).catch(() => {});
    throw err;
  }
}

async function ensureChromeUp(): Promise<void> {
  if (await isCdpAvailable()) return;

  launchChrome();

  const deadline = Date.now() + CDP_BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isCdpAvailable()) return;
    await sleep(CDP_POLL_INTERVAL_MS);
  }
  throw new TaobaoError('NETWORK', `CDP 端口 ${CDP_PORT} 启动超时，请手动启动 Chrome`);
}

async function createIsolatedWorkerTarget(): Promise<{
  browserContextId?: string;
  targetId: string;
}> {
  const client = await connectBrowserClient();
  try {
    const target = client.Target as any;
    const context = await target.createBrowserContext?.();
    const browserContextId = context?.browserContextId as string | undefined;
    const { targetId } = await client.Target.createTarget({
      url: 'about:blank',
      ...(browserContextId ? { browserContextId } : {}),
    });
    return { browserContextId, targetId };
  } finally {
    await client.close().catch(() => {});
  }
}

async function injectTaobaoCookies(client: CDP.Client): Promise<void> {
  const cookie = await loadLatestTaobaoBuyerCookie();
  if (!cookie) {
    throw new TaobaoError(
      'AUTH_EXPIRED',
      '淘宝买家 cookie 不可用或来源不明确，请先调用 tb_login 登录个人淘宝账号。alimama_login 保存的商家账号不会用于淘宝 C 端详情采集。',
    );
  }

  const platform = getPlatform('taobao');
  const access = await platform.checkAccess(cookie.cookieString, '', cookie.tokens);
  if (!access.valid) {
    throw new TaobaoError('AUTH_EXPIRED', '淘宝买家 cookie 已失效，请重新调用 tb_login 登录个人淘宝账号');
  }

  const cookies = cookie.cookies
    .filter((c) => c.name && c.value && c.domain)
    .map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || '/',
      ...(c.expires > 0 ? { expires: c.expires } : {}),
    }));

  if (cookies.length === 0) {
    throw new TaobaoError('AUTH_EXPIRED', '淘宝买家 cookie 为空，请先调用 tb_login 登录个人淘宝账号');
  }

  await (client.Network as any).setCookies({ cookies });
}

async function disposeBrowserContext(browserContextId?: string): Promise<void> {
  if (!browserContextId) return;
  const client = await connectBrowserClient();
  try {
    await (client.Target as any).disposeBrowserContext?.({ browserContextId });
  } finally {
    await client.close().catch(() => {});
  }
}

async function connectBrowserClient(): Promise<CDP.Client> {
  try {
    const version = await (CDP as any).Version({ port: CDP_PORT });
    if (version?.webSocketDebuggerUrl) {
      return await CDP({ target: version.webSocketDebuggerUrl });
    }
  } catch {
    // Fall back for test doubles and older chrome-remote-interface versions.
  }
  return await CDP({ port: CDP_PORT });
}

/**
 * 等到 window.lib.mtop 就绪。若当前不在 taobao 域（例如被用户改过），主动导航一次。
 */
async function waitForLibMtop(client: CDP.Client): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  const probe = async (): Promise<boolean> => {
    try {
      const { result } = await client.Runtime.evaluate({
        expression: `typeof window.lib?.mtop === 'function'`,
        returnByValue: true,
      });
      return result.value === true;
    } catch {
      return false;
    }
  };

  if (await probe()) return;

  // 主动导航 + 等 load
  await client.Page.navigate({ url: WORKER_TAB_URL });
  await Promise.race([
    client.Page.loadEventFired(),
    sleep(READY_TIMEOUT_MS).then(() => {
      throw new TaobaoError('API_ERROR', 'worker tab 加载超时');
    }),
  ]);

  // load 后阿里的 mtopjs 可能还要几百 ms 才挂到 window.lib
  while (Date.now() < deadline) {
    if (await probe()) return;
    await sleep(200);
  }
  throw new TaobaoError(
    'API_ERROR',
    'window.lib.mtop 未就绪，阿里可能已调整 mtopjs 入口',
  );
}

async function markWorkerTab(client: CDP.Client): Promise<void> {
  await client.Runtime.evaluate({
    expression: `document.title = 'eshop MCP 淘宝数据工作页 - 请勿关闭'`,
  }).catch(() => {});
}

async function isHealthy(s: WorkerSession): Promise<boolean> {
  try {
    const { result } = await s.client.Runtime.evaluate({
      expression: `typeof window.lib?.mtop === 'function'`,
      returnByValue: true,
    });
    return result.value === true;
  } catch {
    return false;
  }
}

async function closeSessionQuiet(p: Promise<WorkerSession>): Promise<void> {
  try {
    const s = await p;
    await s.client.close().catch(() => {});
    await disposeBrowserContext(s.browserContextId).catch(() => {});
  } catch {
    /* noop */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

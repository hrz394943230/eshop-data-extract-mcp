/**
 * CDP worker tab 生命周期管理。
 *
 * 进程级单例：为当前保存的淘宝买家懒创建隔离工作页。
 *
 * 4 个 CDP backend 工具共用该 tab：
 * - window.lib.mtop 必须在 taobao 域下才存在，因此 tab 必须先落到 www.taobao.com
 * - Runtime.evaluate 本身串行，调用方可直接并发提交（CDP 内部排队）
 * - tab 被用户关 / Chrome 重启时，下次 ensure 自动重建
 */

import type CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import { connectBrowserTarget, ensureCdpAvailable } from '../cookie/cdp.js';
import { connectPageTarget, createOwnedBrowserContext, disposeOwnedBrowserContext } from '../cookie/cdp-browser.js';
import { getPlatform } from '../cookie/platform-registry.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';
import type { StoredCookie } from '../cookie/types.js';
import { TaobaoError } from '../taobao/api/errors.js';
import { TAOBAO_WORKER_TAB_URL } from '../taobao/config.js';

export const WORKER_TAB_URL = TAOBAO_WORKER_TAB_URL;

/** 页面加载 + lib.mtop 就绪超时 */
const READY_TIMEOUT_MS = 20_000;
export interface WorkerSession {
  client: CDP.Client;
  targetId: string;
  browserContextId: string;
}

let cached: { buyer: StoredCookie; promise: Promise<WorkerSession> } | undefined;
let selectionRequest = 0;
let lastSelectedRequest = 0;

/**
 * 获取 worker session（懒创建 + 缓存）。
 * 买家快照变化、健康检查失败或 target 丢失时重建。
 */
export async function ensureWorkerTab(): Promise<WorkerSession> {
  const selection = ++selectionRequest;
  const buyer = await loadLatestTaobaoBuyerCookie();
  if (selection < lastSelectedRequest) return ensureWorkerTab();
  lastSelectedRequest = selection;
  if (!buyer) {
    await disposeWorkerTab();
    throw new TaobaoError(
      'AUTH_EXPIRED',
      '淘宝买家 cookie 不可用或来源不明确，请先调用 tb_login 登录个人淘宝账号。alimama_login 保存的商家账号不会用于淘宝 C 端详情采集。',
    );
  }

  const previous = cached;
  if (previous?.buyer.accountId === buyer.accountId && previous.buyer.updatedAt === buyer.updatedAt &&
      previous.buyer.cookieString === buyer.cookieString) {
    try {
      const existing = await previous.promise;
      if (await isHealthy(existing) && cached === previous) return existing;
    } catch {
      // fall through to rebuild
    }
    // An overlapping call already replaced or disposed the previous context.
    if (cached !== previous) throw buyerSessionChanged();
  }

  const promise = previous
    ? closeSessionQuiet(previous.promise).then(() => createSession(buyer))
    : createSession(buyer);
  const next = { buyer, promise };
  cached = next;
  try {
    const session = await promise;
    if (cached !== next) throw buyerSessionChanged();
    return session;
  } catch (err) {
    if (cached === next) cached = undefined;
    throw err;
  }
}

function buyerSessionChanged(): TaobaoError {
  return new TaobaoError('AUTH_EXPIRED', '淘宝买家会话已变更，请重试');
}

/** 进程退出时清理（在 src/index.ts 里注册一次即可，目前不强制调用） */
export async function disposeWorkerTab(): Promise<void> {
  const previous = cached;
  cached = undefined;
  if (previous) await closeSessionQuiet(previous.promise);
}

// ── internals ─────────────────────────────────────────────

async function createSession(buyer: StoredCookie): Promise<WorkerSession> {
  await ensureChromeUp();

  const { browserContextId, targetId } = await createIsolatedWorkerTargetWithCookies(buyer);

  let client: CDP.Client | undefined;

  try {
    client = await connectPageTarget(targetId);
    await client.Runtime.enable();
    await client.Network.enable();
    await client.Page.enable();

    // target 创建时已直接落到 taobao 域；这里只等待 lib.mtop 就绪。
    await waitForLibMtop(client);
    await markWorkerTab(client);

    return { client, targetId, browserContextId };
  } catch (err) {
    await client?.close().catch(() => {});
    await disposeBrowserContext(browserContextId).catch(() => {});
    throw err;
  }
}

async function ensureChromeUp(): Promise<void> {
  if (await ensureCdpAvailable()) return;
  throw new TaobaoError('NETWORK', `CDP 端口 ${CDP_PORT} 启动超时，请手动启动 Chrome`);
}

async function createIsolatedWorkerTargetWithCookies(buyer: StoredCookie): Promise<{
  browserContextId: string;
  targetId: string;
}> {
  const client = await connectBrowserTarget();
  try {
    const { browserContextId } = await createOwnedBrowserContext(client);
    if (!browserContextId) throw new TaobaoError('NETWORK', 'Chrome 未创建隔离的淘宝工作环境');
    try {
      await injectTaobaoCookies(client, browserContextId, buyer);

      const { targetId } = await client.Target.createTarget({
        url: WORKER_TAB_URL,
        browserContextId,
      });
      return { browserContextId, targetId };
    } catch (err) {
      await disposeOwnedBrowserContext(client, browserContextId).catch(() => {});
      throw err;
    }
  } finally {
    await client.close().catch(() => {});
  }
}

async function injectTaobaoCookies(
  client: CDP.Client,
  browserContextId: string,
  cookie: StoredCookie,
): Promise<void> {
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

  await client.Storage.setCookies({
    cookies,
    browserContextId,
  });
}

async function disposeBrowserContext(browserContextId: string): Promise<void> {
  const client = await connectBrowserTarget();
  try {
    await disposeOwnedBrowserContext(client, browserContextId);
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * 等到 window.lib.mtop 就绪。
 * worker target 创建时已经直接落到 WORKER_TAB_URL；这里不再二次 navigate，
 * 避免用户看到多余的空白页/刷新过程。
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

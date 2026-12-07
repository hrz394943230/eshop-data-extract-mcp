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
import { CdpPageError, isPlatformVerification } from '../cdp/page-errors.js';
import { readTaobaoIdentityFromClient, taobaoVerificationLocation, waitForTaobaoMtop } from '../cdp/taobao-page.js';
import { createOwnedBrowserContext, disposeOwnedBrowserContext } from '../cookie/cdp-browser.js';
import { openBuyerChrome, connectBuyerPageTarget } from '../cookie/taobao-buyer-login.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';
import { withBuyerBrowserRead } from '../cookie/managed-chrome.js';
import type { StoredCookie } from '../cookie/types.js';
import { TaobaoError } from '../taobao/api/errors.js';
import { TAOBAO_WORKER_TAB_URL } from '../taobao/config.js';

export const WORKER_TAB_URL = TAOBAO_WORKER_TAB_URL;

export interface WorkerSession {
  client: CDP.Client;
  targetId: string;
  browserContextId: string;
  verifyIdentity(): Promise<void>;
}

const pendingVerification = new WeakSet<WorkerSession>();

let cached: { buyer: StoredCookie; promise: Promise<WorkerSession> } | undefined;
let selectionRequest = 0;
let lastSelectedRequest = 0;

/**
 * 获取 worker session（懒创建 + 缓存）。
 * 买家快照变化、健康检查失败或 target 丢失时重建。
 */
export async function ensureWorkerTab(background = false): Promise<WorkerSession> {
  const selection = ++selectionRequest;
  const buyer = await loadLatestTaobaoBuyerCookie();
  if (selection < lastSelectedRequest) return ensureWorkerTab(background);
  lastSelectedRequest = selection;
  if (!buyer) {
    await disposeWorkerTab();
    throw new TaobaoError(
      'AUTH_EXPIRED',
      '淘宝买家 cookie 不可用或来源不明确，请先调用 login（platform=taobao） 登录个人淘宝账号。login（platform=taobao_tmall） 保存的商家账号不会用于淘宝 C 端详情采集。',
    );
  }

  const previous = cached;
  if (previous?.buyer.accountId === buyer.accountId && previous.buyer.updatedAt === buyer.updatedAt &&
      previous.buyer.cookieString === buyer.cookieString) {
    try {
      const existing = await previous.promise;
      if (pendingVerification.has(existing)) {
        await initializeWorker(existing, buyer);
        if (cached === previous) return existing;
      }
      if (await isHealthy(existing, buyer) && cached === previous) return existing;
    } catch (error) {
      if (isPlatformVerification(error)) throw error;
      // fall through to rebuild
    }
    // An overlapping call already replaced or disposed the previous context.
    if (cached !== previous) throw buyerSessionChanged();
  }

  const promise = previous
    ? closeSessionQuiet(previous.promise).then(() => createSession(buyer, background))
    : createSession(buyer, background);
  const next = { buyer, promise };
  cached = next;
  try {
    const session = await promise;
    if (cached !== next) throw buyerSessionChanged();
    if (pendingVerification.has(session)) throw new CdpPageError('PLATFORM_VERIFICATION');
    return session;
  } catch (err) {
    if (!isPlatformVerification(err) && cached === next) cached = undefined;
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

async function createSession(buyer: StoredCookie, background = false): Promise<WorkerSession> {
  const { browserContextId, targetId } = await createIsolatedWorkerTargetWithCookies(buyer, background);

  let client: CDP.Client | undefined;

  try {
    client = await connectBuyerPageTarget(targetId);
    await client.Runtime.enable();
    await client.Network.enable();
    await client.Page.enable();

    const session = { client, targetId, browserContextId, verifyIdentity: () => verifyWorkerBuyer(client!, buyer) };
    try {
      await initializeWorker(session, buyer);
    } catch (err) {
      if (!isPlatformVerification(err)) throw err;
      pendingVerification.add(session);
    }
    return session;
  } catch (err) {
    await client?.close().catch(() => {});
    await disposeBrowserContext(browserContextId).catch(() => {});
    throw err;
  }
}

async function initializeWorker(session: WorkerSession, buyer: StoredCookie): Promise<void> {
  await waitForTaobaoMtop(session.client);
  await verifyWorkerBuyer(session.client, buyer);
  await markWorkerTab(session.client);
  pendingVerification.delete(session);
}

/** Check the same managed buyer session; a verification challenge must remain resumable. */
export async function verifyStoredTaobaoBuyer(buyer: StoredCookie): Promise<void> {
  return withBuyerBrowserRead(async () => {
    const session = await ensureWorkerTab(true);
    await verifyWorkerBuyer(session.client, buyer);
  });
}

async function createIsolatedWorkerTargetWithCookies(buyer: StoredCookie, background: boolean): Promise<{
  browserContextId: string;
  targetId: string;
}> {
  // The caller already loaded a registered buyer session. Reopen its browser
  // when necessary without starting an interactive login.
  const client = await openBuyerChrome();
  try {
    const { browserContextId } = await createOwnedBrowserContext(client);
    if (!browserContextId) throw new TaobaoError('NETWORK', 'Chrome 未创建隔离的淘宝工作环境');
    try {
      await injectTaobaoCookies(client, browserContextId, buyer);

      const { targetId } = await client.Target.createTarget({
        url: WORKER_TAB_URL,
        browserContextId,
        ...(background && { background: true }),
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
    throw new TaobaoError('AUTH_EXPIRED', '淘宝买家 cookie 为空，请先调用 login（platform=taobao） 登录个人淘宝账号');
  }

  await client.Storage.setCookies({
    cookies,
    browserContextId,
  });
}

async function verifyWorkerBuyer(client: CDP.Client, buyer: StoredCookie): Promise<void> {
  const { accountId } = await readTaobaoIdentityFromClient(client);
  if (accountId === buyer.accountId) return;
  const unb = buyer.cookies.find(cookie => cookie.name === 'unb')?.value;
  if (unb && buyer.accountId === `user_${unb.substring(0, 8)}`) {
    const { cookies } = await client.Network.getCookies({ urls: [WORKER_TAB_URL] });
    if (cookies.some(cookie => cookie.name === 'unb' && cookie.value === unb)) return;
  }
  throw new CdpPageError('IDENTITY_MISMATCH');
}

async function disposeBrowserContext(browserContextId: string): Promise<void> {
  const client = await openBuyerChrome(false);
  try {
    await disposeOwnedBrowserContext(client, browserContextId);
  } finally {
    await client.close().catch(() => {});
  }
}

async function markWorkerTab(client: CDP.Client): Promise<void> {
  await client.Runtime.evaluate({
    expression: `document.title = 'eshop MCP 淘宝数据工作页 - 请勿关闭'`,
  }).catch(() => {});
}

async function isHealthy(s: WorkerSession, buyer: StoredCookie): Promise<boolean> {
  try {
    const { result } = await s.client.Runtime.evaluate({
      expression: `${taobaoVerificationLocation} ? 'verification' :
        location.origin === 'https://www.taobao.com' && ['/', '/index.php'].includes(location.pathname) &&
        typeof window.lib?.mtop?.request === 'function'`,
      returnByValue: true,
    });
    if (result.value === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
    if (result.value !== true) return false;
    await verifyWorkerBuyer(s.client, buyer);
    return true;
  } catch (error) {
    if (isPlatformVerification(error)) throw error;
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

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
import { TaobaoError } from '../taobao/api/errors.js';

export const WORKER_TAB_URL = 'https://www.taobao.com/#eshop-mcp-taobao-worker';
const WORKER_TAB_MARKER = '#eshop-mcp-taobao-worker';

/** 页面加载 + lib.mtop 就绪超时 */
const READY_TIMEOUT_MS = 20_000;
/** Chrome 启动后首次 CDP 可用轮询 */
const CDP_BOOT_TIMEOUT_MS = 15_000;
const CDP_POLL_INTERVAL_MS = 500;

export interface WorkerSession {
  client: CDP.Client;
  targetId: string;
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

  // 先查有没有旧的 worker tab 可以复用（例如 MCP server 重启但 Chrome 没关）
  const existingId = await findExistingWorkerTargetId();
  const targetId = existingId ?? (await createWorkerTarget());

  const client = await CDP({ port: CDP_PORT, target: targetId });

  try {
    await client.Runtime.enable();
    await client.Network.enable();
    await client.Page.enable();

    // 导航到 taobao 域并等 lib.mtop 就绪
    await waitForLibMtop(client);
    await markWorkerTab(client);

    return { client, targetId };
  } catch (err) {
    await client.close().catch(() => {});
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

async function findExistingWorkerTargetId(): Promise<string | null> {
  const targets = (await CDP.List({ port: CDP_PORT })) as Array<{
    id: string;
    type: string;
    url: string;
  }>;
  const hit = targets.find(
    (t) => t.type === 'page' && t.url.includes(WORKER_TAB_MARKER),
  );
  return hit?.id ?? null;
}

async function createWorkerTarget(): Promise<string> {
  const client = await CDP({ port: CDP_PORT });
  try {
    const { targetId } = await client.Target.createTarget({ url: WORKER_TAB_URL });
    return targetId;
  } finally {
    await client.close().catch(() => {});
  }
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
  } catch {
    /* noop */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

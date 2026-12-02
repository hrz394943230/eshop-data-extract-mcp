import CDP from 'chrome-remote-interface';
import type { Protocol } from 'devtools-protocol';
import { CDP_PORT, REQUEST_TIMEOUT } from '../config.js';

const ownedPages = new Set<string>();
const ownedContexts = new Set<string>();

async function getBrowserWebSocketUrl(): Promise<string> {
  const version = await CDP.Version({ port: CDP_PORT });
  if (!version.webSocketDebuggerUrl) {
    throw new Error(`CDP 端口 ${CDP_PORT} 未提供 Browser WebSocket URL`);
  }
  return version.webSocketDebuggerUrl;
}

/** Browser-level CDP 健康检查，不依赖任何已打开的页面 Target。 */
export async function isCdpAvailable(): Promise<boolean> {
  try {
    await getBrowserWebSocketUrl();
    return true;
  } catch {
    return false;
  }
}

/** 连接 Browser Target，用于 Target/Browser/Storage 等浏览器级协议。 */
export async function connectBrowserTarget(): Promise<CDP.Client> {
  const webSocketDebuggerUrl = await getBrowserWebSocketUrl();
  return CDP({ target: webSocketDebuggerUrl });
}

/** 连接指定页面，避免 CDP 自动选择首个可用 target。 */
export async function connectPageTarget(targetId: string): Promise<CDP.Client> {
  return CDP({ port: CDP_PORT, target: targetId });
}

export function isOwnedBrowserTarget(target: Protocol.Target.TargetInfo): boolean {
  return ownedPages.has(target.targetId) || ownedContexts.has(target.browserContextId ?? '');
}

export async function createOwnedBrowserContext(browser: CDP.Client, options?: Protocol.Target.CreateBrowserContextRequest) {
  const context = await browser.Target.createBrowserContext(options ?? {});
  if (context.browserContextId) ownedContexts.add(context.browserContextId);
  return context;
}

export async function disposeOwnedBrowserContext(browser: CDP.Client, browserContextId: string): Promise<void> {
  await browser.Target.disposeBrowserContext({ browserContextId });
  ownedContexts.delete(browserContextId);
}

export async function createOwnedPageTarget(browser: CDP.Client, options: Protocol.Target.CreateTargetRequest): Promise<string> {
  const { targetId } = await browser.Target.createTarget(options);
  ownedPages.add(targetId);
  return targetId;
}

export async function closeOwnedPageTarget(browser: CDP.Client, targetId: string): Promise<void> {
  if (!ownedPages.has(targetId)) throw new Error('页面标签不属于本任务');
  let unsubscribe: (() => unknown) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const destroyed = new Promise<void>(resolve => {
      unsubscribe = browser.Target.targetDestroyed(event => {
        if (event.targetId === targetId) resolve();
      });
    });
    await browser.Target.setDiscoverTargets({ discover: true });
    const closed = await browser.Target.closeTarget({ targetId }).catch(() => undefined);
    const { targetInfos } = await browser.Target.getTargets();
    if (targetInfos.some(target => target.targetId === targetId)) {
      if (!closed?.success) throw new Error('页面标签未关闭');
      // Chrome may acknowledge closeTarget before the tab is destroyed.
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('等待 Chrome 关闭页面超时')), REQUEST_TIMEOUT);
      });
      await Promise.race([destroyed, timeout]);
    }
    ownedPages.delete(targetId);
  } finally {
    unsubscribe?.();
    clearTimeout(timer);
  }
}

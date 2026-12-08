import { AsyncLocalStorage } from 'node:async_hooks';
import CDP from 'chrome-remote-interface';
import path from 'node:path';
import type { Protocol } from 'devtools-protocol';
import { CDP_PORT, REQUEST_TIMEOUT } from '../config.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { isolatedChromeProfile } from './chrome-profile.js';
import { finishManagedChromeLogin, managedChromeEndpoint } from './managed-chrome.js';

const ownedPages = new Set<string>();
const ownedContexts = new Set<string>();
const loginPage = new AsyncLocalStorage<string>();
let verifiedExternalEndpoint: string | undefined;

async function externalEndpoint(): Promise<string> {
  if (process.env.CHROME_USER_DATA_DIR) throw new CdpPageError('CDP_CONFIGURATION_CONFLICT');
  if (!Number.isInteger(CDP_PORT) || CDP_PORT < 1 || CDP_PORT > 65535) {
    throw new CdpPageError('CDP_EXTERNAL_UNAVAILABLE');
  }
  const version = await CDP.Version({ host: '127.0.0.1', port: CDP_PORT }).catch(() => {
    throw new CdpPageError('CDP_EXTERNAL_UNAVAILABLE');
  });
  if (!version.webSocketDebuggerUrl) {
    throw new CdpPageError('CDP_EXTERNAL_UNAVAILABLE');
  }
  const endpoint = parseWebSocketUrl(version.webSocketDebuggerUrl);
  if (!endpoint || endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' ||
      Number(endpoint.port) !== CDP_PORT || endpoint.username || endpoint.password ||
      !/^\/devtools\/browser\/[a-z0-9-]+$/i.test(endpoint.pathname)) {
    throw new CdpPageError('CDP_EXTERNAL_UNAVAILABLE');
  }
  return endpoint.href;
}

async function verifyExternalProfile(target: string): Promise<void> {
  if (target === verifiedExternalEndpoint) return;
  const browser = await CDP({ target, local: true }).catch(() => {
    throw new CdpPageError('CDP_EXTERNAL_UNAVAILABLE');
  });
  try {
    const { arguments: args } = await browser.Browser.getBrowserCommandLine().catch(() => {
      throw new CdpPageError('CDP_EXTERNAL_PROFILE_UNVERIFIED');
    });
    const prefix = '--user-data-dir=';
    const directories = args.filter(arg => arg.startsWith(prefix));
    const directory = directories[0]?.slice(prefix.length);
    if (directories.length !== 1 || !directory || !path.isAbsolute(directory)) {
      throw new CdpPageError('CDP_EXTERNAL_PROFILE_UNVERIFIED');
    }
    await isolatedChromeProfile('merchant', directory).catch(() => {
      throw new CdpPageError('CHROME_PROFILE_INVALID');
    });
    verifiedExternalEndpoint = target;
  } finally {
    await browser.close().catch(() => {});
  }
}

function parseWebSocketUrl(value: string): URL | undefined {
  try { return new URL(value); } catch { return undefined; }
}

/** Interactive login can create the dedicated merchant profile on first use. */
export async function ensureCdpAvailable(): Promise<boolean> {
  if (CDP_PORT !== 0) {
    await verifyExternalProfile(await externalEndpoint());
  } else {
    await managedChromeEndpoint('merchant', true);
  }
  return true;
}

export async function finishMerchantChromeLogin(): Promise<void> {
  if (CDP_PORT === 0) await finishManagedChromeLogin('merchant');
}

/** Browser-level CDP 健康检查，不依赖任何已打开的页面 Target。 */
export async function isCdpAvailable(): Promise<boolean> {
  try {
    if (CDP_PORT !== 0) await externalEndpoint();
    else await managedChromeEndpoint('merchant', false);
    return true;
  } catch {
    return false;
  }
}

/** 连接 Browser Target，用于 Target/Browser/Storage 等浏览器级协议。 */
export async function connectBrowserTarget(allowLaunch = false): Promise<CDP.Client> {
  if (CDP_PORT !== 0) {
    const target = await externalEndpoint();
    await verifyExternalProfile(target);
    return CDP({ target });
  }
  return CDP({ target: (await managedChromeEndpoint('merchant', allowLaunch)).href, local: true });
}

/** 连接指定页面，避免 CDP 自动选择首个可用 target。 */
export async function connectPageTarget(targetId?: string): Promise<CDP.Client> {
  if (CDP_PORT !== 0) {
    await verifyExternalProfile(await externalEndpoint());
    return CDP({ host: '127.0.0.1', port: CDP_PORT, target: targetId });
  }
  const endpoint = await managedChromeEndpoint('merchant', false);
  if (targetId === undefined) return CDP({ port: Number(endpoint.port), local: true });
  endpoint.pathname = `/devtools/page/${encodeURIComponent(targetId)}`;
  return CDP({ target: endpoint.href, local: true });
}

export function isOwnedBrowserTarget(target: Protocol.Target.TargetInfo): boolean {
  return ownedPages.has(target.targetId) || ownedContexts.has(target.browserContextId ?? '');
}

/** A login task can prepare its selected page and can access its own internal targets. */
export function withLoginPage<T>(tabId: string, read: () => Promise<T>): Promise<T> {
  return loginPage.run(tabId, read);
}

export function isLoginPage(tabId: string): boolean {
  return loginPage.getStore() === tabId;
}

export function canReadOwnedLoginPage(tabId: string): boolean {
  return isLoginPage(tabId) && ownedPages.has(tabId);
}

export function forgetClosedPageTarget(tabId: string): void {
  ownedPages.delete(tabId);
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

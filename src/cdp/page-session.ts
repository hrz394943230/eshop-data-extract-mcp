import { READ_ONLY_WORLD_NAME } from './page-world.js';
import { randomUUID } from 'node:crypto';
import type CDP from 'chrome-remote-interface';
import type { Protocol } from 'devtools-protocol';
import {
  canReadOwnedLoginPage, closeOwnedPageTarget, connectBrowserTarget, connectPageTarget, createOwnedPageTarget,
  isLoginPage, isOwnedBrowserTarget,
} from '../cookie/cdp-browser.js';
import { REQUEST_TIMEOUT } from '../config.js';
import { browserHasVerificationNotice, CdpPageError, isBrowserOpaqueRedirect, isPlatformVerification } from './page-errors.js';
import { guardPageRequests, type PageRequestGuard } from './page-request-guard.js';
import { createReportSanitizer } from './report-sanitizer.js';

export interface PageIdentity {
  accountId: string;
  masterAccountId?: string;
  businessId?: string;
  storeId?: string;
  brandId?: string;
  /** A live permission scope to recheck within a page operation. */
  authorizationScope?: string;
}

export interface PageProbe {
  evaluate(expression: string, world?: 'isolated' | 'main', maxResultChars?: number,
    isVerificationResult?: (value: unknown) => boolean, isRedirectResult?: (value: unknown) => boolean | 'http',
    timeoutMs?: number, requestGuard?: Omit<PageRequestGuard, 'classifyRedirect'> & {
      expectedResponses(value: unknown): number | undefined;
      classifyRedirect?: PageRequestGuard['classifyRedirect'];
    }): Promise<unknown>;
  readCookies(urls: string[], includeDocument?: boolean): Promise<Array<{ name: string; value: string }>>;
}

export async function readWithPageCookieSanitizer<T>(page: PageProbe, read: () => Promise<T>,
  secrets: readonly string[] = [], credentialFields: readonly string[] = [],
) {
  const before = await page.readCookies([]);
  const value = await read();
  const after = await page.readCookies([]);
  return { value, sanitizer: createReportSanitizer([...before, ...after], secrets, credentialFields) };
}

/** Observe manual verification through response-body reads and cancel only this tool's requests. */
export async function evaluateUntilVerification(page: PageProbe, expression: string, world?: 'isolated' | 'main', maxResultChars?: number,
  requestGuard?: Parameters<PageProbe['evaluate']>[6],
) {
  const guarded = `(async () => {
    const controller = new AbortController();
    const readSignal = controller.signal;
    function readSignalWithDeadline(deadline) {
      if (!deadline || readSignal.aborted) return readSignal;
      if (deadline.aborted) return deadline;
      const combined = new AbortController();
      for (const source of [readSignal, deadline]) {
        source.addEventListener('abort', () => combined.abort(source.reason), { once: true, signal: combined.signal });
      }
      return combined.signal;
    }
    function stopForVerification() {
      controller.abort('PLATFORM_VERIFICATION');
      return 'PLATFORM_VERIFICATION';
    }
    function stopForReadRedirect() {
      controller.abort('READ_REDIRECT');
      return 'AUTH_UNVERIFIED';
    }
    function checkNotice() {
      if (${browserHasVerificationNotice}) stopForVerification();
    }
    const stopped = new Promise(resolve => readSignal.addEventListener('abort', () => {
      if (readSignal.reason === 'PLATFORM_VERIFICATION') resolve({ failure: readSignal.reason });
      else if (readSignal.reason === 'READ_REDIRECT') resolve({ opaqueRedirect: true });
      else resolve({ readDeadlineExceeded: true });
    }, { once: true }));
    checkNotice();
    if (readSignal.aborted) return stopped;
    const observer = new MutationObserver(checkNotice);
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    const timer = setTimeout(() => controller.abort(), ${REQUEST_TIMEOUT - 1_000});
    try {
      return await Promise.race([stopped, (${expression})]);
    } finally {
      clearTimeout(timer);
      observer.disconnect();
      controller.abort();
    }
  })()`;
  const result = await page.evaluate(guarded, world, maxResultChars, value =>
    value !== null && typeof value === 'object' && 'failure' in value && value.failure === 'PLATFORM_VERIFICATION',
    isBrowserOpaqueRedirect, undefined, requestGuard);
  if (result !== null && typeof result === 'object' && 'readDeadlineExceeded' in result) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return result;
}

export interface PageClassifier {
  classify(url: URL): 'supported' | 'login' | 'verification' | 'permission' | 'role_selection' | undefined;
  acceptsImplicitTab?(url: URL): boolean;
  /** Opt in only when the native router adds/removes a bare # without changing state. */
  ignoreEmptyFragment?: boolean;
}

export interface PageDefinition extends PageClassifier {
  /** Wait for a platform's native request bootstrap in a newly managed context. */
  prepare?(page: PageProbe): Promise<void>;
  identify(page: PageProbe): Promise<PageIdentity>;
}

interface PageSelection {
  tabId?: string;
  expectedIdentity?: PageIdentity;
  expectedAccountId?: string;
  workUrl?: URL;
  matchesWorkUrl?: (url: URL) => boolean;
  onSourceAuthorized?: () => void;
}

type Target = Protocol.Target.TargetInfo;
type Frame = Protocol.Page.Frame;
const WORLD_NAME = READ_ONLY_WORLD_NAME;
const MAX_PAGE_RESULT_CHARS = 100_000;
export const MAX_BOUNDED_RESULT_CHARS = 8_000_000;

function observeReadRedirect(client: CDP.Client, frameId: string, source: string, definition: PageClassifier) {
  // Match this evaluation's requests so other activity in the same tab cannot supply its redirect result.
  const requests = new Map<string, string>();
  const preflightParents = new Map<string, string>();
  let sawRedirect = false;
  let accessError: 'AUTH_EXPIRED' | 'PERMISSION_DENIED' | undefined;
  let resolveRedirect: (code: CdpPageError['code']) => void;
  const result = new Promise<CdpPageError['code']>(resolve => { resolveRedirect = resolve; });
  function recordResponse(requestId: string, status: number, headers: Protocol.Network.Headers) {
    const requestUrl = requests.get(preflightParents.get(requestId) ?? requestId);
    if (!requestUrl) return;
    if (status === 401) accessError = 'AUTH_EXPIRED';
    if (status === 403) accessError = 'PERMISSION_DENIED';
    if (![301, 302, 303, 307, 308].includes(status)) return;
    sawRedirect = true;
    const location = Object.entries(headers).find(([name]) => name.toLowerCase() === 'location')?.[1];
    if (typeof location !== 'string') return;
    let state;
    if (!/[\r\n]/.test(location)) {
      const destination = parseUrl(location, requestUrl);
      if (destination) state = definition.classify(destination);
    }
    resolveRedirect(state === 'verification' ? 'PLATFORM_VERIFICATION' : state === 'login' ? 'AUTH_EXPIRED'
      : state === 'permission' ? 'PERMISSION_DENIED' : state === 'role_selection' ? 'ROLE_SELECTION_REQUIRED' : 'AUTH_UNVERIFIED');
  }
  const unsubscribe = [
    client.Network.requestWillBeSent(({ requestId, frameId: requestFrame, initiator, type, request, redirectResponse }) => {
      if (requestFrame === frameId && type === 'Fetch' && (request.method === 'GET' || request.method === 'POST') &&
          initiator.stack?.callFrames.some(frame => frame.url === source) && !requests.has(requestId)) {
        const observed = parseUrl(request.url);
        if (observed) requests.set(requestId, observed.origin + observed.pathname);
      }
      if (request.method === 'OPTIONS' && initiator.type === 'preflight' && initiator.requestId) {
        preflightParents.set(requestId, initiator.requestId);
      }
      if (redirectResponse) recordResponse(requestId, redirectResponse.status, redirectResponse.headers);
    }),
    client.Network.responseReceived(({ requestId, response }) => recordResponse(requestId, response.status, response.headers)),
    client.Network.responseReceivedExtraInfo(({ requestId, statusCode, headers }) => recordResponse(requestId, statusCode, headers)),
  ];
  return {
    async endReason(fallback: 'AUTH_UNVERIFIED' | 'PAGE_READ_FAILED' = 'AUTH_UNVERIFIED', includeAccessError = false): Promise<CdpPageError['code']> {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([result, new Promise<CdpPageError['code']>(resolve => {
          timeout = setTimeout(() => resolve(sawRedirect ? 'AUTH_UNVERIFIED' : (includeAccessError && accessError) || fallback), 150);
        })]);
      } finally { clearTimeout(timeout); }
    },
    close() { for (const stop of unsubscribe) stop(); },
  };
}

async function connect(allowLaunch = false): Promise<CDP.Client> {
  try {
    return await connectBrowserTarget(allowLaunch);
  } catch (error) {
    if (error instanceof CdpPageError) throw error;
    throw new CdpPageError('CDP_UNAVAILABLE');
  }
}

function isUserPage(target: Target): boolean {
  return target.type === 'page' && !target.subtype && !isOwnedBrowserTarget(target);
}

async function userPages(browser: CDP.Client): Promise<Target[]> {
  const { targetInfos } = await browser.Target.getTargets();
  // Chrome reports DevTools-created contexts across clients, including sessions
  // created by a previous MCP process. They are not browser profile tabs.
  const { browserContextIds } = await browser.Target.getBrowserContexts();
  const isolated = new Set(browserContextIds);
  return targetInfos.filter(target => isUserPage(target) && !isolated.has(target.browserContextId ?? ''));
}

function classify(definition: PageClassifier, url: string) {
  const parsed = parseUrl(url);
  return parsed && definition.classify(parsed);
}

function classifyImplicitTab(definition: PageClassifier, url: string) {
  const parsed = parseUrl(url);
  if (!parsed || definition.acceptsImplicitTab?.(parsed) === false) return;
  return definition.classify(parsed);
}

function parseUrl(url: string, base?: string): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

function assertSupported(definition: PageClassifier, url: string): void {
  switch (classify(definition, url)) {
    case 'supported': return;
    case 'login': throw new CdpPageError('AUTH_EXPIRED');
    case 'verification': throw new CdpPageError('PLATFORM_VERIFICATION');
    case 'permission': throw new CdpPageError('PERMISSION_DENIED');
    case 'role_selection': throw new CdpPageError('ROLE_SELECTION_REQUIRED');
    default: throw new CdpPageError('PAGE_UNSUPPORTED');
  }
}

export function pageUrlsEqual(url: string, expected: string, ignoreEmptyFragment = false): boolean {
  if (url === expected) return true;
  if (!ignoreEmptyFragment) return false;
  return (!expected.includes('#') && url === expected + '#') || (!url.includes('#') && expected === url + '#');
}

function assertSameUrl(definition: PageClassifier, url: string, expected: string): void {
  if (pageUrlsEqual(url, expected, definition.ignoreEmptyFragment)) return;
  const state = classify(definition, url);
  if (state === 'login') throw new CdpPageError('AUTH_EXPIRED');
  if (state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (state === 'permission') throw new CdpPageError('PERMISSION_DENIED');
  if (state === 'role_selection') throw new CdpPageError('ROLE_SELECTION_REQUIRED');
  throw new CdpPageError('PAGE_CHANGED');
}

export async function listSupportedPages(definition: PageClassifier): Promise<Target[]> {
  const browser = await connect();
  try {
    return (await userPages(browser)).filter(target => classify(definition, target.url) === 'supported');
  } finally {
    await browser.close();
  }
}

export async function resolvePlatformTab(definition: PageClassifier, tabId?: string): Promise<string | undefined> {
  if (tabId !== undefined) return tabId;
  const browser = await connect();
  try {
    const pages = (await userPages(browser)).map(page => ({ page, state: classifyImplicitTab(definition, page.url) }));
    const candidates = pages.filter(({ state }) => state === 'supported');
    if (candidates.length !== 1) return undefined;
    const supportedOrigin = parseUrl(candidates[0].page.url)?.origin;
    for (const { page, state } of pages) {
      // Shared login domains alone cannot associate an error tab with this platform.
      const sameOriginError = (state === 'verification' || state === 'login') && parseUrl(page.url)?.origin === supportedOrigin;
      if ((state === 'permission' || sameOriginError) && await getFocusedPage(page)) return page.targetId;
    }
    return candidates[0].page.targetId;
  } finally {
    await browser.close();
  }
}

export async function readTabTitle(definition: PageDefinition, target: Target, maxChars: number): Promise<string> {
  try {
    const result = await withTab(definition, target, async page => {
      const identity = await identify(definition, page.probe);
      const { value: title, sanitizer } = await readWithPageCookieSanitizer(page.probe,
        () => page.probe.evaluate(`document.title.slice(0, ${JSON.stringify(maxChars)})`));
      confirmIdentity(await identify(definition, page.probe), identity);
      return typeof title === 'string' ? sanitizer.textWithJson(title) : '';
    });
    return result;
  } catch {
    // Chrome's target title may contain the raw URL. Keep no fallback title.
    return '';
  }
}

async function getFocusedPage(target: Target): Promise<Target | undefined> {
  let client: CDP.Client | undefined;
  try {
    client = await connectPageTarget(target.targetId);
    const { frameTree } = await client.Page.getFrameTree();
    const { executionContextId } = await client.Page.createIsolatedWorld({
      frameId: frameTree.frame.id,
      worldName: WORLD_NAME,
    });
    const { result } = await client.Runtime.evaluate({
      expression: 'document.visibilityState === "visible" && document.hasFocus()',
      contextId: executionContextId,
      returnByValue: true,
      timeout: REQUEST_TIMEOUT,
    });
    return result.value === true ? target : undefined;
  } catch {
    // The tab may have closed while Chrome was listing targets.
    return undefined;
  } finally {
    await client?.close().catch(() => {});
  }
}

async function selectPage(browser: CDP.Client, definition: PageClassifier, tabId?: string): Promise<Target> {
  if (tabId && canReadOwnedLoginPage(tabId)) {
    const { targetInfo } = await browser.Target.getTargetInfo({ targetId: tabId }).catch(() => {
      throw new CdpPageError('TAB_NOT_FOUND');
    });
    if (targetInfo.type !== 'page' || targetInfo.subtype) throw new CdpPageError('TAB_NOT_FOUND');
    return targetInfo;
  }
  const pages = await userPages(browser);
  if (tabId) {
    const target = pages.find(page => page.targetId === tabId);
    if (!target) throw new CdpPageError('TAB_NOT_FOUND');
    return target;
  }
  const candidates = pages.filter(page => classifyImplicitTab(definition, page.url));
  const focused: Target[] = [];
  for (const candidate of candidates) {
    const page = await getFocusedPage(candidate);
    if (page) focused.push(page);
    if (focused.length > 1) break;
  }
  if (focused.length !== 1) throw new CdpPageError('TAB_REQUIRED');
  return focused[0];
}

function frameUrl(frame: Frame): string {
  return frame.url + (frame.urlFragment ?? '');
}

interface BoundPage {
  probe: PageProbe;
}

interface ConnectedTab {
  client: CDP.Client;
  disconnection: AbortSignal;
}

async function attachTab(targetId: string): Promise<ConnectedTab> {
  const client = await connectPageTarget(targetId).catch(() => {
    throw new CdpPageError('PAGE_CHANGED');
  });
  const disconnect = new AbortController();
  client.on('disconnect', () => disconnect.abort());
  return { client, disconnection: disconnect.signal };
}

async function bindPage(tab: ConnectedTab, definition: PageClassifier, selectedUrl?: string): Promise<BoundPage> {
  const { client, disconnection } = tab;
  async function topFrame(): Promise<Frame> {
    try {
      const { frameTree } = await withTimeout(client.Page.getFrameTree(), disconnection);
      return frameTree.frame;
    } catch {
      throw new CdpPageError(disconnection.aborted ? 'PAGE_CHANGED' : 'PAGE_READ_FAILED');
    }
  }
  const frame = await topFrame();
  const url = frameUrl(frame);
  if (selectedUrl !== undefined) assertSameUrl(definition, url, selectedUrl);
  assertSupported(definition, url);

  async function assertCurrent(): Promise<void> {
    const current = await topFrame();
    assertSameUrl(definition, frameUrl(current), url);
    if (current.id !== frame.id || current.loaderId !== frame.loaderId) {
      throw new CdpPageError('PAGE_CHANGED');
    }
  }
  let executionContextId: number;
  try {
    ({ executionContextId } = await withTimeout(client.Page.createIsolatedWorld({
      frameId: frame.id, worldName: WORLD_NAME,
    }), disconnection));
  } catch {
    if (disconnection.aborted) throw new CdpPageError('PAGE_CHANGED');
    await assertCurrent();
    throw new CdpPageError('PAGE_READ_FAILED');
  }

  let networkObservation: Promise<void> | undefined;
  return {
    probe: {
      async readCookies(urls, includeDocument = true) {
        await assertCurrent();
        const documentUrl = new URL(url);
        documentUrl.search = '';
        documentUrl.hash = '';
        const { cookies } = await withTimeout(client.Network.getCookies({ urls: includeDocument ? [documentUrl.href, ...urls] : urls }), disconnection);
        await assertCurrent();
        return cookies.map(({ name, value }) => ({ name, value }));
      },
      async evaluate(expression, world = 'isolated', maxResultChars = MAX_PAGE_RESULT_CHARS, isVerificationResult?, isRedirectResult?,
        timeoutMs = REQUEST_TIMEOUT, requestGuard?) {
        await assertCurrent();
        const resultLimit = Math.min(
          MAX_BOUNDED_RESULT_CHARS,
          Number.isSafeInteger(maxResultChars) && maxResultChars > 0 ? maxResultChars : MAX_PAGE_RESULT_CHARS,
        );
        let redirects: ReturnType<typeof observeReadRedirect> | undefined;
        let guarded: Awaited<ReturnType<typeof guardPageRequests>> | undefined;
        try {
          const source = isRedirectResult || requestGuard?.checkInitiator ? `eshop-cdp-${randomUUID()}.js` : undefined;
          if (source) await (networkObservation ??= withTimeout(client.Network.enable(), disconnection));
          if (requestGuard) guarded = await guardPageRequests(client,frame.id,{...requestGuard,classifyRedirect: destination =>
            requestGuard.classifyRedirect?.(destination) ?? definition.classify(destination)}, requestGuard.checkInitiator ? source : undefined);
          if (source && isRedirectResult) redirects = observeReadRedirect(client, frame.id, source, definition);
          const { result, exceptionDetails } = await withTimeout(client.Runtime.evaluate({
            expression: `(async () => {
              if (!(${pageUrlsEqual.toString()})(location.href, ${JSON.stringify(url)}, ${definition.ignoreEmptyFragment === true})) return { state: 'changed' };
              const value = await (${expression});
              if ((JSON.stringify(value)?.length ?? 0) > ${resultLimit}) {
                return { state: 'too_large' };
              }
              return { state: 'ok', value };
            })()${source ? `\n//# sourceURL=${source}` : ''}`,
            ...(world === 'isolated' ? { contextId: executionContextId } : {}),
            awaitPromise: true,
            returnByValue: true,
            timeout: timeoutMs,
          }), disconnection, timeoutMs);
          if (guarded?.stopCode) throw new CdpPageError(guarded.stopCode);
          // A cross-origin response can reject fetch before Chrome exposes an opaque redirect to the page.
          if (exceptionDetails) throw new CdpPageError(await redirects?.endReason('PAGE_READ_FAILED') ?? 'PAGE_READ_FAILED');
          const envelope = result.value as { state?: string; value?: unknown } | undefined;
          // A trusted adapter can surface a stop-only verification error. Data still requires the original page.
          if (envelope?.state === 'ok' && isVerificationResult?.(envelope.value)) throw new CdpPageError('PLATFORM_VERIFICATION');
          const expectedResponses = envelope?.state === 'ok' ? requestGuard?.expectedResponses(envelope.value) : undefined;
          if (expectedResponses !== undefined && (expectedResponses < 1 || expectedResponses !== guarded?.completedResponses)) {
            throw new CdpPageError('PAGE_READ_FAILED');
          }
          const redirectResult = envelope?.state === 'ok' && isRedirectResult?.(envelope.value);
          if (redirects && redirectResult) {
            const includeAccessError = redirectResult === 'http';
            throw new CdpPageError(await redirects.endReason(includeAccessError ? 'PAGE_READ_FAILED' : undefined, includeAccessError));
          }
          await assertCurrent();
          if (envelope?.state === 'changed') throw new CdpPageError('PAGE_CHANGED');
          if (envelope?.state === 'too_large') throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
          if (envelope?.state !== 'ok') throw new CdpPageError('PAGE_READ_FAILED');
          return envelope.value;
        } catch (error) {
          if (guarded?.stopCode === 'PLATFORM_VERIFICATION' || guarded?.stopCode === 'PLATFORM_RISK_CONTROL') {
            throw new CdpPageError(guarded.stopCode);
          }
          if (isPlatformVerification(error)) throw error;
          await assertCurrent();
          throw error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
        } finally {
          await guarded?.close();
          redirects?.close();
        }
      },
    },
  };
}

async function withTab<T>(
  definition: PageClassifier,
  target: Target,
  use: (page: BoundPage) => Promise<T>,
): Promise<T> {
  const tab = await attachTab(target.targetId);
  try {
    return await use(await bindPage(tab, definition, target.url));
  } finally {
    await tab.client.close().catch(() => {});
  }
}

async function withTimeout<T>(operation: Promise<T>, disconnection: AbortSignal, timeoutMs = REQUEST_TIMEOUT): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onDisconnect: (() => void) | undefined;
  try {
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CdpPageError('PAGE_READ_FAILED')), timeoutMs);
      onDisconnect = () => reject(new CdpPageError('PAGE_CHANGED'));
      if (disconnection.aborted) onDisconnect();
      else disconnection.addEventListener('abort', onDisconnect, { once: true });
    });
    return await Promise.race([operation, interrupted]);
  } finally {
    clearTimeout(timer);
    if (onDisconnect) disconnection.removeEventListener('abort', onDisconnect);
  }
}

export function confirmIdentity(identity: PageIdentity, expected: PageIdentity): void {
  if (identity.accountId !== expected.accountId || identity.masterAccountId !== expected.masterAccountId || identity.businessId !== expected.businessId ||
      identity.storeId !== expected.storeId || identity.brandId !== expected.brandId) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
  if (identity.authorizationScope !== expected.authorizationScope) throw new CdpPageError('PERMISSION_DENIED');
}

async function identify(definition: PageDefinition, page: PageProbe): Promise<PageIdentity> {
  const identity = await definition.identify(page);
  if (!identity.accountId.trim() || (identity.storeId !== undefined && !identity.storeId.trim()) ||
      (identity.masterAccountId !== undefined && !identity.masterAccountId.trim()) ||
      (identity.businessId !== undefined && !identity.businessId.trim()) ||
      (identity.brandId !== undefined && !identity.brandId.trim())) {
    throw new CdpPageError('AUTH_UNVERIFIED');
  }
  return identity;
}

async function navigate(tab: ConnectedTab, url: URL, confirmDestination: (url: string) => void): Promise<void> {
  const { client, disconnection } = tab;
  const loaded = new Set<string>();
  let loaderId: string | undefined;
  let onLoad: (() => void) | undefined;
  function handleLoad(event: Protocol.Page.LifecycleEventEvent) {
    if (event.name !== 'DOMContentLoaded') return;
    if (event.loaderId === loaderId) onLoad?.();
    else if (!loaderId) loaded.add(event.loaderId);
  }
  await withTimeout(client.Page.enable(), disconnection);
  await withTimeout(client.Page.setLifecycleEventsEnabled({ enabled: true }), disconnection);
  const unsubscribeLoad = client.Page.lifecycleEvent(handleLoad);
  let unsubscribeNavigate: (() => unknown) | undefined;
  try {
    const redirected = new Promise<never>((_, reject) => {
      unsubscribeNavigate = client.Page.frameNavigated(({ frame }) => {
        if (frame.parentId) return;
        try {
          confirmDestination(frameUrl(frame));
        } catch (error) {
          reject(error);
        }
      });
    });
    const load = (async () => {
      const result = await client.Page.navigate({ url: url.href });
      loaderId = result.loaderId;
      if (result.errorText || !loaderId) throw new CdpPageError('PAGE_READ_FAILED');
      if (!loaded.has(loaderId)) await new Promise<void>(resolve => { onLoad = resolve; });
    })();
    await withTimeout(Promise.race([load, redirected]), disconnection);
  } catch (error) {
    throw disconnection.aborted ? new CdpPageError('PAGE_CHANGED') : error;
  } finally {
    unsubscribeNavigate?.();
    unsubscribeLoad();
  }
}

async function navigateUnlessTargetClosed(
  browser: CDP.Client, tab: ConnectedTab, targetId: string, targetClosed: AbortSignal, url: URL,
  confirmDestination: (url: string) => void,
): Promise<void> {
  const closed = new Promise<never>((_, reject) => {
    const fail = () => reject(new CdpPageError('PAGE_CHANGED'));
    if (targetClosed.aborted) fail();
    else targetClosed.addEventListener('abort', fail, { once: true });
  });
  try {
    await Promise.race([navigate(tab, url, confirmDestination), closed]);
  } catch (error) {
    const stillExists = !targetClosed.aborted && await browser.Target.getTargets()
      .then(({ targetInfos }) => targetInfos.some(target => target.targetId === targetId), () => false);
    if (!stillExists) throw new CdpPageError('PAGE_CHANGED');
    throw error;
  }
}

// Keep a platform challenge in its original document so the user can complete it.
// Target IDs stay private and are revalidated against the connected browser on reuse.
const pendingWorkPages = new Map<string, string>();
const workPageOperations = new Map<string, Promise<void>>();

async function withWorkPage<T>(
  browser: CDP.Client, definition: PageDefinition, browserContextId: string | undefined,
  url: URL, matchesWorkUrl: PageSelection['matchesWorkUrl'], read: (page: BoundPage, targetId: string) => Promise<T>,
): Promise<T> {
  const key = JSON.stringify([browserContextId ?? null, url.href]);
  const previous = workPageOperations.get(key);
  let release!: () => void;
  const done = new Promise<void>(resolve => { release = resolve; });
  workPageOperations.set(key, done);
  await previous;
  try {
    return await withExclusiveWorkPage(browser, definition, browserContextId, url, matchesWorkUrl, read);
  } finally {
    release();
    if (workPageOperations.get(key) === done) workPageOperations.delete(key);
  }
}

async function withExclusiveWorkPage<T>(
  browser: CDP.Client,
  definition: PageDefinition,
  browserContextId: string | undefined,
  url: URL,
  matchesWorkUrl: PageSelection['matchesWorkUrl'],
  read: (page: BoundPage, targetId: string) => Promise<T>,
): Promise<T> {
  assertSupported(definition, url.href);
  function confirmDestination(observed: string): void {
    const parsed = parseUrl(observed);
    if (parsed && classify(definition, observed) === 'supported' && matchesWorkUrl?.(parsed)) return;
    assertSameUrl(definition, observed, url.href);
  }
  const pendingKey = JSON.stringify([browserContextId ?? null, url.href]);
  const pendingId = pendingWorkPages.get(pendingKey);
  pendingWorkPages.delete(pendingKey);
  const pendingTarget = pendingId ? (await browser.Target.getTargets()).targetInfos.find(target =>
    target.targetId === pendingId && isOwnedBrowserTarget(target)) : undefined;
  const targetId = pendingTarget?.targetId ?? await createOwnedPageTarget(browser, { url: 'about:blank', browserContextId, background: true });
  let tab: ConnectedTab | undefined;
  const targetClosed = new AbortController();
  let unsubscribeTargetDestroyed: (() => void) | undefined;
  let preserve = false;
  let failed = false;
  try {
    await browser.Target.setDiscoverTargets({ discover: true });
    unsubscribeTargetDestroyed = browser.Target.targetDestroyed(({ targetId: destroyedId }) => {
      if (destroyedId === targetId) targetClosed.abort();
    });
    tab = await attachTab(targetId);
    const { targetInfo } = await withTimeout(browser.Target.getTargetInfo({ targetId }), tab.disconnection);
    if (browserContextId !== undefined && targetInfo.browserContextId !== browserContextId) throw new CdpPageError('IDENTITY_MISMATCH');
    if (pendingTarget) {
      // Do not reload a pending challenge or discard the result of a manual step.
      assertSupported(definition, pendingTarget.url);
      const pendingUrl = parseUrl(pendingTarget.url);
      if (!pendingUrl || !matchesWorkUrl?.(pendingUrl)) {
        await navigateUnlessTargetClosed(browser, tab, targetId, targetClosed.signal, url, confirmDestination);
      }
    } else await navigateUnlessTargetClosed(browser, tab, targetId, targetClosed.signal, url, confirmDestination);
    const { frameTree } = await withTimeout(tab.client.Page.getFrameTree(), tab.disconnection);
    const observed = frameUrl(frameTree.frame);
    confirmDestination(observed);
    return await read(await bindPage(tab, definition, observed), targetId);
  } catch (error) {
    failed = true;
    if (isPlatformVerification(error)) {
      preserve = true;
      pendingWorkPages.set(pendingKey, targetId);
    }
    throw tab?.disconnection.aborted ? new CdpPageError('PAGE_CHANGED') : error;
  } finally {
    unsubscribeTargetDestroyed?.();
    await tab?.client.close().catch(() => {});
    try {
      if (!preserve) await closeOwnedPageTarget(browser, targetId);
    } catch {
      if (!failed) throw new CdpPageError('WORK_PAGE_CLEANUP_FAILED');
    }
  }
}

/** Run an API adapter in the merchant profile, independent of user tabs and focus.
 * The URL is supplied by the adapter, never accepted as an arbitrary tool argument.
 * Browser-native SSO establishes credentials; no snapshot is injected into this page.
 */
export async function readManagedSessionPage<T>(
  definition: PageDefinition, url: URL, expectedIdentity: PageIdentity,
  read: (page: PageProbe, tabId: string, identity: PageIdentity) => Promise<T>,
): Promise<T> {
  const browser = await connect(true);
  try {
    return await withWorkPage(browser, definition, undefined, url,
      destination => destination.origin === url.origin && definition.classify(destination) === 'supported', async (page, tabId) => {
      await definition.prepare?.(page.probe);
      const identity = await identify(definition, page.probe);
      confirmIdentity(identity, { ...expectedIdentity,
        authorizationScope: expectedIdentity.authorizationScope ?? identity.authorizationScope });
      const result = await read(page.probe, tabId, identity);
      confirmIdentity(await identify(definition, page.probe), identity);
      return result;
    });
  } catch (error) {
    throw error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Binds a fixed reader of already displayed content to the selected browser document. */
export async function readCurrentPage<T>(
  definition: PageClassifier, tabId: string | undefined,
  read: (page: PageProbe, tabId: string, url: URL) => Promise<T>,
): Promise<T> {
  const browser = await connect();
  try {
    const target = await selectPage(browser, definition, tabId);
    assertSupported(definition, target.url);
    return await withTab(definition, target, ({ probe }) => read(probe, target.targetId, new URL(target.url)));
  } catch (error) {
    throw error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Runs a fixed adapter read. Work URLs and expressions never come from MCP arguments. */
export async function readAuthorizedPage<T>(
  definition: PageDefinition,
  selection: PageSelection,
  read: (page: PageProbe, tabId: string, identity: PageIdentity) => Promise<T>,
): Promise<T> {
  const browser = await connect();
  try {
    const target = await selectPage(browser, definition, selection.tabId);
    assertSupported(definition, target.url);
    const { expectedIdentity, expectedAccountId, workUrl, matchesWorkUrl, onSourceAuthorized } = selection;
    return await withTab(definition, target, async source => {
      if (isLoginPage(target.targetId)) await definition.prepare?.(source.probe);
      const identity = await identify(definition, source.probe);
      if (expectedIdentity) confirmIdentity(identity, expectedIdentity);
      if (expectedAccountId !== undefined && identity.accountId !== expectedAccountId) throw new CdpPageError('IDENTITY_MISMATCH');
      onSourceAuthorized?.();
      async function readBound(page: BoundPage): Promise<T> {
        const result = await read(page.probe, target.targetId, identity);
        confirmIdentity(await identify(definition, page.probe), identity);
        return result;
      }
      if (!workUrl) return await readBound(source);
      return await withWorkPage(browser, definition, target.browserContextId, workUrl, matchesWorkUrl, async work => {
        confirmIdentity(await identify(definition, work.probe), identity);
        const result = await readBound(work);
        confirmIdentity(await identify(definition, source.probe), identity);
        return result;
      });
    });
  } catch (error) {
    throw error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
  } finally {
    await browser.close().catch(() => {});
  }
}

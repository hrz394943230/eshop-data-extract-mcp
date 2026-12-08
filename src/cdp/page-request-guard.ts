import { isDeepStrictEqual } from 'node:util';
import type CDP from 'chrome-remote-interface';
import type { Protocol } from 'devtools-protocol';
import type { CdpPageError } from './page-errors.js';

export const pageReadMarkerHeader = 'X-Eshop-CDP-Read';

export interface PageRequestGuard {
  urls: readonly string[];
  marker: string;
  markerHeader?: string;
  checkInitiator?: boolean;
  allowsUnmarkedRequest?(request: Protocol.Network.Request): boolean;
  method?: 'GET' | 'POST';
  query?: Readonly<Record<string, string>>;
  /** Native clients may append only these authentication keys; every key remains unique. */
  optionalQueryKeys?: readonly string[];
  acceptPathWithQuery?: boolean;
  body?: Readonly<Record<string, unknown>>;
  classifyResponse(body: unknown): StopCode | undefined;
  classifyText?(body: string): 'PLATFORM_VERIFICATION' | undefined;
  classifyStatus?(status: number, headers: readonly Protocol.Fetch.HeaderEntry[]): StopCode | undefined;
  classifyRedirect(url: URL): 'supported' | 'login' | 'verification' | 'permission' | 'role_selection' | undefined;
}

const maxInspectableResponseBytes = 16 * 1024 * 1024;
type StopCode = Extract<CdpPageError['code'], 'PLATFORM_VERIFICATION' | 'AUTH_EXPIRED' |
  'PERMISSION_DENIED' | 'ROLE_SELECTION_REQUIRED' | 'AUTH_UNVERIFIED' | 'PAGE_READ_FAILED' | 'PAGE_RESULT_TOO_LARGE' | 'PLATFORM_RISK_CONTROL'>;

function redirectStatus(status: number) {
  return [301, 302, 303, 307, 308].includes(status);
}

/** Stop tool-owned responses before the native client can replay a request or start a login. */
export async function guardPageRequests(client: CDP.Client, frameId: string, guard: PageRequestGuard, source?: string) {
  const { Fetch, Network, Runtime } = client;
  const urls = new Set(guard.urls);
  const markedRequests = new Set<string>();
  const initiators = new Map<string, boolean>();
  const marker = (guard.markerHeader ?? pageReadMarkerHeader).toLowerCase();
  let stopCode: StopCode | undefined;
  let completedResponses = 0;
  function header(headers: Protocol.Fetch.HeaderEntry[] | undefined, name: string) {
    return headers?.find(entry => entry.name.toLowerCase() === name)?.value;
  }
  const marked = (request: Protocol.Network.Request) => Object.entries(request.headers)
    .some(([name,value]) => name.toLowerCase() === marker && value === guard.marker);
  const observeInitiator = source ? Network.requestWillBeSent(event => {
    if (event.frameId !== frameId || (event.type !== 'Fetch' && event.type !== 'XHR')) return;
    for (let stack = event.initiator.stack; stack; stack = stack.parent) {
      if (stack.callFrames.some(frame => frame.url === source)) {
        initiators.set(event.requestId, true);
        return;
      }
    }
    initiators.set(event.requestId, false);
  }) : undefined;
  async function belongsToRead(event: Protocol.Fetch.RequestPausedEvent) {
    const id = event.networkId;
    if (!source || !id || event.frameId !== frameId) return false;
    // Fetch and Network report the same request on independent event streams.
    if (!initiators.has(id)) await new Promise(resolve => setTimeout(resolve, 35));
    return initiators.get(id) === true;
  }
  function acceptsRequest(request: Protocol.Network.Request) {
    if (request.method !== (guard.method ?? 'POST')) return false;
    if (!guard.query) {
      if (guard.acceptPathWithQuery) {
        const url = new URL(request.url);
        if (url.username || url.password || url.hash || !urls.has(url.origin + url.pathname)) return false;
      } else if (!urls.has(request.url)) return false;
      if (!guard.body) return true;
      if (request.postData === undefined) return false;
      try { return isDeepStrictEqual(JSON.parse(request.postData), guard.body); } catch { return false; }
    }
    const url = new URL(request.url);
    if (url.username || url.password || url.hash || !urls.has(url.origin + url.pathname)) return false;
    const allowed = Object.entries(guard.query);
    const mandatoryKeys = new Set(allowed.map(([key]) => key));
    const optionalKeys = new Set(guard.optionalQueryKeys ?? []);
    return allowed.every(([key,value]) => {
      const actual = url.searchParams.getAll(key);
      return actual.length === 1 && actual[0] === value;
    }) && [...url.searchParams.keys()].every(key =>
      (mandatoryKeys.has(key) || optionalKeys.has(key)) && url.searchParams.getAll(key).length === 1);

  }
  async function stop(requestId: string, code: StopCode) {
    stopCode ??= code;
    await Fetch.failRequest({ requestId, errorReason: 'Aborted' });
  }
  async function handle(event: Protocol.Fetch.RequestPausedEvent) {
    const { requestId, request, responseStatusCode: status, responseHeaders, responseErrorReason } = event;
    if (status === undefined && responseErrorReason === undefined) {
      const headers = Object.entries(request.headers);
      if (!marked(request)) {
        if (!guard.allowsUnmarkedRequest?.(request) && await belongsToRead(event)) {
          await stop(requestId, 'PAGE_READ_FAILED');
        } else await Fetch.continueRequest({ requestId });
        return;
      }
      if (stopCode || event.frameId !== frameId || !acceptsRequest(request)) {
        await stop(requestId, stopCode ?? 'PAGE_READ_FAILED');
        return;
      }
      markedRequests.add(requestId);
      await Fetch.continueRequest({ requestId, interceptResponse: true, headers: headers
        .filter(([name]) => name.toLowerCase() !== marker).map(([name,value]) => ({name,value})) });
      return;
    }
    if (!markedRequests.delete(requestId)) {
      await Fetch.continueResponse({ requestId });
      return;
    }
    if (stopCode) return stop(requestId, stopCode);
    if (status !== undefined && redirectStatus(status)) {
      const target = header(responseHeaders, 'location');
      let state;
      try {
        if (target && !/[\r\n]/.test(target)) state = guard.classifyRedirect(new URL(target, request.url));
      } catch { /* An unrecognized destination cannot authorize this read. */ }
      return stop(requestId, state === 'verification' ? 'PLATFORM_VERIFICATION' :
        state === 'login' ? 'AUTH_EXPIRED' : state === 'permission' ? 'PERMISSION_DENIED' :
        state === 'role_selection' ? 'ROLE_SELECTION_REQUIRED' : 'AUTH_UNVERIFIED');
    }
    if (responseErrorReason) return stop(requestId, 'PAGE_READ_FAILED');
    const statusAction = status === undefined ? undefined : guard.classifyStatus?.(status, responseHeaders ?? []);
    if (statusAction) return stop(requestId, statusAction);
    if (status !== 204 && status !== 205 && status !== 304) {
      const declaredLength = Number(header(responseHeaders, 'content-length') ?? 0);
      if (declaredLength > maxInspectableResponseBytes) return stop(requestId, 'PAGE_RESULT_TOO_LARGE');
      const packet = await Fetch.getResponseBody({requestId});
      if (packet.body.length > maxInspectableResponseBytes * (packet.base64Encoded ? 4 / 3 : 1)) {
        return stop(requestId, 'PAGE_RESULT_TOO_LARGE');
      }
      const body = packet.base64Encoded ? Buffer.from(packet.body, 'base64').toString('utf8') : packet.body;
      let decoded: unknown;
      try { decoded = JSON.parse(body.replace(/^\uFEFF/, '')); } catch { /* Non-JSON responses still carry their HTTP status. */ }
      const action = decoded === undefined ? guard.classifyText?.(body) : guard.classifyResponse(decoded);
      if (action) return stop(requestId, action);
    }
    if (status === 401 || status === 403) return stop(requestId, status === 401 ? 'AUTH_EXPIRED' : 'PERMISSION_DENIED');
    completedResponses++;
    await Fetch.continueResponse({ requestId });
  }
  const unsubscribe = Fetch.requestPaused(event => {
    const toolOwned = markedRequests.has(event.requestId) || marked(event.request);
    void handle(event).catch(async () => {
      // Failure to inspect a tool-owned response must still prevent delivery to the native client.
      if (toolOwned) {
        markedRequests.delete(event.requestId);
        await stop(event.requestId, 'PAGE_READ_FAILED').catch(() => {});
      }
    });
  });
  try {
    if (source) {
      await Runtime.enable();
      await Runtime.setAsyncCallStackDepth({ maxDepth: 12 });
    }
    await Fetch.enable({patterns:[
      {urlPattern:'*',resourceType:'XHR',requestStage:'Request'},
      {urlPattern:'*',resourceType:'Fetch',requestStage:'Request'},
    ]});
  } catch (error) {
    unsubscribe();
    observeInitiator?.();
    if (source) await Runtime.setAsyncCallStackDepth({ maxDepth: 0 }).catch(() => {});
    throw error;
  }
  return {
    get stopCode() { return stopCode; },
    get completedResponses() { return completedResponses; },
    async close() {
      await Fetch.disable().catch(() => {});
      unsubscribe();
      observeInitiator?.();
      if (source) await Runtime.setAsyncCallStackDepth({ maxDepth: 0 }).catch(() => {});
    },
  };
}

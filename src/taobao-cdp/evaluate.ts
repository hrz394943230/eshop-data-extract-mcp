/**
 * CDP backend 的两条调用通路：
 *
 * 1) callMtop(api, v, data)
 *    页面内 `window.lib.mtop.request(...)` 负责签名 / token / 反爬，
 *    返回结构与 Node mtop 直连完全一致（ret[]/data/traceId/...）。
 *    失败路径：页面 Promise reject 时同样带 ret，统一走 classifyMtopResult。
 *
 * 2) fetchRaw(url)
 *    非 mtop 的 JSONP 端点（rate.taobao.com / rate.tmall.com）不走 lib.mtop。
 *    用 in-page fetch(mode:'no-cors') 发起请求（页面 JS 只看到 opaque），
 *    CDP 侧通过 Network.responseReceived 捕获 requestId 后用 getResponseBody
 *    读出完整 body。绕开 CORS + 用户 AdBlock 对顶层导航的拦截。
 */

import CDP from 'chrome-remote-interface';
import { ensureWorkerTab } from './session.js';
import { classifyMtopResult } from '../taobao/api/mtop.js';
import { TaobaoError } from '../taobao/api/errors.js';
import type { MtopResponse } from '../taobao/api/types.js';

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * 通过页面内 window.lib.mtop 发 mtop 请求。
 *
 * 响应的 ret 会走 classifyMtopResult；SUCCESS 才返回，否则抛 TaobaoError。
 * 响应里的 Set-Cookie 下发的新 _m_h5_tk 浏览器自己会 accept，Node 侧无感知。
 */
export async function callMtop<T = unknown>(
  api: string,
  version: string,
  data: Record<string, unknown>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<MtopResponse<T>> {
  const { client } = await ensureWorkerTab();

  // 把 data 原封注入页面；lib.mtop 内部会 JSON.stringify。
  // 注意：不要传 type: 'json'——type 是 HTTP 方法字段，默认 'get' 正确
  const expression = `
    (function() {
      var timeoutId;
      var timeout = new Promise(function(resolve) {
        timeoutId = setTimeout(function() {
          resolve({ ok: false, timeout: true });
        }, ${timeoutMs});
      });
      try {
        var request = window.lib.mtop.request({
          api: ${JSON.stringify(api)},
          v: ${JSON.stringify(version)},
          data: ${JSON.stringify(data)},
          timeout: ${timeoutMs}
        }).then(
          function(raw) { return { ok: true, raw: raw }; },
          function(err) { return { ok: false, raw: err }; }
        );
        return Promise.race([request, timeout]).then(function(result) {
          clearTimeout(timeoutId);
          return result;
        });
      } catch (e) {
        clearTimeout(timeoutId);
        return Promise.resolve({ ok: false, raw: { ret: ['API_ERROR::' + (e && e.message || String(e))] } });
      }
    })()
  `;

  let evalResult;
  try {
    evalResult = await client.Runtime.evaluate({
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout: timeoutMs + 2000,
    });
  } catch (err) {
    throw new TaobaoError(
      'API_ERROR',
      `Runtime.evaluate 调用失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (evalResult.exceptionDetails) {
    const desc = evalResult.exceptionDetails.exception?.description
      ?? evalResult.exceptionDetails.text
      ?? 'unknown page exception';
    throw new TaobaoError('API_ERROR', `页面异常: ${desc.slice(0, 300)}`);
  }

  const payload = evalResult.result?.value as
    | { ok: boolean; raw?: MtopResponse<T>; timeout?: boolean }
    | undefined;
  if (!payload) {
    throw new TaobaoError('API_ERROR', 'lib.mtop 返回为空');
  }
  if (payload.timeout) {
    throw new TaobaoError('NETWORK', `lib.mtop 请求超时: ${api}`);
  }
  if (!payload.raw) {
    throw new TaobaoError('API_ERROR', 'lib.mtop 返回为空');
  }

  const response = payload.raw;
  classifyMtopResult(response, api);
  return response;
}

// ─── fetchRaw：单一 dispatcher，避免跨调用 listener 累积 ─────────

interface PendingFetch {
  urlPrefix: string;
  onMatch: (requestId: string) => void;
  onFinish: (err: string | null) => void;
}

interface Dispatcher {
  waitingByPrefix: Set<PendingFetch>;
  pendingById: Map<string, PendingFetch>;
}

const dispatchers = new WeakMap<CDP.Client, Dispatcher>();

function getDispatcher(client: CDP.Client): Dispatcher {
  const cached = dispatchers.get(client);
  if (cached) return cached;

  const d: Dispatcher = { waitingByPrefix: new Set(), pendingById: new Map() };
  dispatchers.set(client, d);

  client.Network.requestWillBeSent((e: { requestId: string; request: { url: string } }) => {
    for (const pending of d.waitingByPrefix) {
      if (e.request.url === pending.urlPrefix || e.request.url.startsWith(pending.urlPrefix)) {
        d.waitingByPrefix.delete(pending);
        d.pendingById.set(e.requestId, pending);
        pending.onMatch(e.requestId);
        break;
      }
    }
  });
  client.Network.loadingFinished((e: { requestId: string }) => {
    const p = d.pendingById.get(e.requestId);
    if (p) { d.pendingById.delete(e.requestId); p.onFinish(null); }
  });
  client.Network.loadingFailed((e: { requestId: string; errorText?: string; blockedReason?: string }) => {
    const p = d.pendingById.get(e.requestId);
    if (p) { d.pendingById.delete(e.requestId); p.onFinish(e.blockedReason || e.errorText || 'unknown'); }
  });

  return d;
}

/**
 * 通过 in-page fetch + CDP getResponseBody 读取非 mtop 端点的原始响应 body。
 *
 * 调用方负责后续解析（JSONP 脱壳 / 反爬关键词检测）。
 */
export async function fetchRaw(
  url: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  const { client } = await ensureWorkerTab();
  const dispatcher = getDispatcher(client);
  const urlPrefix = url.split('?')[0];

  let capturedId: string | null = null;
  let capturedErr: string | null = null;
  let finished = false;

  const pending: PendingFetch = {
    urlPrefix,
    onMatch: (id) => { capturedId = id; },
    onFinish: (err) => { capturedErr = err; finished = true; },
  };
  dispatcher.waitingByPrefix.add(pending);

  try {
    await client.Runtime.evaluate({
      expression: `fetch(${JSON.stringify(url)}, { credentials: 'include', mode: 'no-cors' }).catch(() => {})`,
      awaitPromise: true,
      timeout: timeoutMs,
    });

    const deadline = Date.now() + timeoutMs;
    while (!finished) {
      if (Date.now() > deadline) {
        throw new TaobaoError('NETWORK', `fetchRaw 超时: ${url.slice(0, 100)}`);
      }
      await sleep(100);
    }

    if (capturedErr) {
      throw new TaobaoError('NETWORK', `请求被浏览器拦截: ${capturedErr}`);
    }
    if (!capturedId) {
      throw new TaobaoError('API_ERROR', '未捕获到 requestId（URL 未匹配）');
    }

    const { body, base64Encoded } = await client.Network.getResponseBody({ requestId: capturedId });
    return base64Encoded ? Buffer.from(body, 'base64').toString('utf-8') : body;
  } finally {
    dispatcher.waitingByPrefix.delete(pending);
    if (capturedId) dispatcher.pendingById.delete(capturedId);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

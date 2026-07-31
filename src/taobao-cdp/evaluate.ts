/**
 * CDP backend 的 MTop 调用通路：
 *
 * callMtop(api, v, data)
 *    页面内 `window.lib.mtop.request(...)` 负责签名 / token / 反爬，
 *    返回结构与 Node mtop 直连完全一致（ret[]/data/traceId/...）。
 *    失败路径：页面 Promise reject 时同样带 ret，统一走 classifyMtopResult。
 */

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

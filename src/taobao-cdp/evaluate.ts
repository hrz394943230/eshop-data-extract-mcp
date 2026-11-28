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
import { MTOP_BASE } from '../taobao/config.js';
import type { MtopResponse } from '../taobao/api/types.js';
import type { PageProbe } from '../cdp/page-session.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { taobaoPageAuthFailure } from '../cdp/taobao-page.js';
import { projectItemMtopResult } from './api/detail-page.js';

const DEFAULT_TIMEOUT_MS = 15_000;
const DETAIL_RESPONSE_LIMIT = 2_000_000;
const ITEM_API = /^mtop\.taobao\.(?:detail\.(?:getdetail|getdesc)|pcdetail\.data\.get)$/;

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
  const { request } = await openWorkerMtopSession();
  return request<T>(api, version, data, timeoutMs);
}

export async function openWorkerMtopSession() {
  const { client } = await ensureWorkerTab();
  const request: typeof callMtop = <T>(api: string, version: string, data: Record<string, unknown>, timeoutMs = DEFAULT_TIMEOUT_MS) => {
    const isItem = ITEM_API.test(api);
    return requestMtop<T>(api, version, data, timeoutMs, expression => evaluate(expression, timeoutMs, isItem),
      isItem ? projectItemMtopResult : undefined);
  };

  async function evaluate(expression: string, timeoutMs: number, isItem: boolean): Promise<unknown> {
    let evalResult;
    try {
      evalResult = await client.Runtime.evaluate({
        expression: isItem ? `(async () => {
          const value = await (${expression});
          return (JSON.stringify(value)?.length ?? 0) > ${DETAIL_RESPONSE_LIMIT} ? { tooLarge: true } : value;
        })()` : expression,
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
    return evalResult.result?.value;
  }

  return {
    request,
    async getUserId() {
      const urls = [`${MTOP_BASE}/mtop.taobao.social.ugc.post.detail/2.0/`];
      const { cookies } = await client.Network.getCookies({ urls });
      const buyerIds = new Set(cookies.filter(cookie => cookie.name === 'unb').map(cookie => cookie.value));
      const [buyerId] = buyerIds;
      return buyerIds.size === 1 && /^\d+$/.test(buyerId) ? buyerId : '';
    },
  };
}

export function pageMtopCaller(page: PageProbe): typeof callMtop {
  return async <T>(api: string, version: string, data: Record<string, unknown>, timeoutMs = 12_000) => {
    try {
      return await requestMtop<T>(
        api, version, data, timeoutMs, expression => page.evaluate(expression, 'main', DETAIL_RESPONSE_LIMIT),
        projectItemMtopResult,
      );
    } catch (error) {
      if (error instanceof TaobaoError) {
        const authFailure = taobaoPageAuthFailure(error.retCode ?? '');
        if (authFailure) throw new CdpPageError(authFailure);
        if (error.code === 'AUTH_EXPIRED') throw new CdpPageError('AUTH_EXPIRED');
      }
      throw error;
    }
  };
}

async function requestMtop<T>(
  api: string,
  version: string,
  data: Record<string, unknown>,
  timeoutMs: number,
  evaluate: (expression: string) => Promise<unknown>,
  projectResponse = '(raw => raw)',
): Promise<MtopResponse<T>> {
  // 把 data 原封注入页面；lib.mtop 内部会 JSON.stringify。
  // 注意：不要传 type: 'json'——type 是 HTTP 方法字段，默认 'get' 正确
  const expression = `
    (function() {
      var timeoutId;
      var project = ${projectResponse};
      var api = ${JSON.stringify(api)};
      var timeout = new Promise(function(resolve) {
        timeoutId = setTimeout(function() {
          resolve({ ok: false, timeout: true });
        }, ${timeoutMs});
      });
      try {
        var request = window.lib.mtop.request({
          api: api,
          v: ${JSON.stringify(version)},
          data: ${JSON.stringify(data)},
          timeout: ${timeoutMs}
        }).then(
          function(raw) { return { ok: true, raw: project(raw, api) }; },
          function(err) { return { ok: false, raw: project(err, api) }; }
        );
        return Promise.race([request, timeout]).then(function(result) {
          clearTimeout(timeoutId);
          return result;
        });
      } catch (e) {
        clearTimeout(timeoutId);
        return Promise.resolve({ ok: false, raw: project({ ret: ['API_ERROR::' + (e && e.message || String(e))] }, api) });
      }
    })()
  `;

  const payload = await evaluate(expression) as
    | { ok: boolean; raw?: MtopResponse<T>; timeout?: boolean; tooLarge?: boolean }
    | undefined;
  if (!payload) {
    throw new TaobaoError('API_ERROR', 'lib.mtop 返回为空');
  }
  if (payload.timeout) {
    throw new TaobaoError('NETWORK', `lib.mtop 请求超时: ${api}`);
  }
  if (payload.tooLarge) throw new CdpPageError('PAGE_RESULT_TOO_LARGE');
  if (!payload.raw) {
    throw new TaobaoError('API_ERROR', 'lib.mtop 返回为空');
  }

  const response = payload.raw;
  classifyMtopResult(response, api);
  return response;
}

/**
 * CDP backend 的 MTop 调用通路：
 *
 * callMtop(api, v, data)
 *    页面内 `window.lib.mtop.request(...)` 负责签名 / token / 反爬，
 *    浏览器回包由统一的 MTop 分类和业务解析处理。
 *    失败路径：页面 Promise reject 时同样带 ret，统一走 classifyMtopResult。
 */

import type CDP from 'chrome-remote-interface';
import { ensureWorkerTab } from './session.js';
import { classifyMtopResult } from '../taobao/api/mtop.js';
import { TaobaoError } from '../taobao/api/errors.js';
import { MTOP_BASE } from '../taobao/config.js';
import type { MtopResponse } from '../taobao/api/types.js';
import { CdpPageError, isPlatformVerification } from '../cdp/page-errors.js';
import { withBuyerBrowserRead } from '../cookie/managed-chrome.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { taobaoVerificationLocation } from '../cdp/taobao-page.js';
import { projectItemMtopResult } from './api/detail-projection.js';

const DEFAULT_TIMEOUT_MS = 15_000;
const DETAIL_RESPONSE_LIMIT = 2_000_000;
const ERROR_MESSAGE_LIMIT = 320;
const ITEM_API = /^mtop\.taobao\.(?:detail\.(?:getdetail|getdesc)|pcdetail\.data\.get)$/;
const mtopCookieUrl = (api: string, version: string) => `${MTOP_BASE}/${encodeURIComponent(api)}/${encodeURIComponent(version)}/`;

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

/**
 * 在已连接的指定页面里执行 mtop 请求。
 *
 * 搜索等接口只能从对应业务页（例如 s.taobao.com/search）发起：
 * 从 www.taobao.com 工作页跨页面调用会被平台判定为异常请求并触发滑块。
 */
export async function callMtopInClient<T = unknown>(
  client: CDP.Client,
  api: string,
  version: string,
  data: Record<string, unknown>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<MtopResponse<T>> {
  const evaluate = async (expression: string): Promise<unknown> => {
    let evalResult;
    try {
      evalResult = await client.Runtime.evaluate({
        expression, awaitPromise: true, returnByValue: true, timeout: timeoutMs + 2_000,
      });
    } catch (err) {
      throw new TaobaoError('API_ERROR', `Runtime.evaluate 调用失败: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (evalResult.exceptionDetails) {
      const desc = evalResult.exceptionDetails.exception?.description
        ?? evalResult.exceptionDetails.text
        ?? 'unknown page exception';
      throw new TaobaoError('API_ERROR', `页面异常: ${desc}`);
    }
    return evalResult.result?.value;
  };
  const readCookies = async () => (await client.Network.getCookies({
    urls: ['https://s.taobao.com/', mtopCookieUrl(api, version)],
  })).cookies;
  return requestMtop<T>(api, version, data, timeoutMs, evaluate, readCookies);
}

export async function openWorkerMtopSession() {
  const { client, verifyIdentity } = await withBuyerBrowserRead(() => ensureWorkerTab());
  const request: typeof callMtop = <T>(api: string, version: string, data: Record<string, unknown>, timeoutMs = DEFAULT_TIMEOUT_MS) => withBuyerBrowserRead(async () => {
    const isItem = ITEM_API.test(api);
    await verifyIdentity();
    let result: MtopResponse<T>;
    try {
      result = await requestMtop<T>(api, version, data, timeoutMs, expression => evaluate(expression, timeoutMs, isItem),
      async () => (await client.Network.getCookies({ urls: ['https://www.taobao.com/', mtopCookieUrl(api, version)] })).cookies,
        isItem ? projectItemMtopResult : undefined);
    } catch (error) {
      if (!isPlatformVerification(error)) await verifyIdentity();
      throw error;
    }
    await verifyIdentity();
    return result;
  });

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
      throw new TaobaoError('API_ERROR', `页面异常: ${desc}`);
    }
    return evalResult.result?.value;
  }

  return {
    request,
    getUserId: () => withBuyerBrowserRead(async () => {
      await verifyIdentity();
      const urls = [mtopCookieUrl('mtop.taobao.social.ugc.post.detail', '2.0')];
      const { cookies } = await client.Network.getCookies({ urls });
      const buyerIds = new Set(cookies.filter(cookie => cookie.name === 'unb').map(cookie => cookie.value));
      const [buyerId] = buyerIds;
      await verifyIdentity();
      return buyerIds.size === 1 && /^\d+$/.test(buyerId) ? buyerId : '';
    }),
  };
}

async function requestMtop<T>(
  api: string,
  version: string,
  data: Record<string, unknown>,
  timeoutMs: number,
  evaluate: (expression: string) => Promise<unknown>,
  readCookies: () => Promise<Array<{ name: string; value: string }>>,
  projectResponse = '(raw => raw)',
): Promise<MtopResponse<T>> {
  // 把 data 原封注入页面；lib.mtop 内部会 JSON.stringify。
  // 注意：不要传 type: 'json'——type 是 HTTP 方法字段，默认 'get' 正确
  const expression = `
    (function() {
      var verification = { ok: false, raw: { ret: ['USER_VALIDATE'] } };
      if (${taobaoVerificationLocation}) return Promise.resolve(verification);
      var timeoutId;
      var project = ${projectResponse};
      var api = ${JSON.stringify(api)};
      var timeout = new Promise(function(resolve) {
        timeoutId = setTimeout(function() {
          resolve(${taobaoVerificationLocation} ? verification : { ok: false, timeout: true });
        }, ${timeoutMs});
      });
      var observer;
      var notice = new Promise(function(resolve) {
        observer = new MutationObserver(function() {
          if (${taobaoVerificationLocation}) resolve(verification);
        });
        observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      function stopWatching() {
        clearTimeout(timeoutId);
        observer?.disconnect();
      }
      try {
        var request = window.lib.mtop.request({
          api: api,
          v: ${JSON.stringify(version)},
          data: ${JSON.stringify(data)},
          timeout: ${timeoutMs},
          ...${JSON.stringify(api === 'mtop.taobao.pcdetail.data.get' ? {
            ttid: '2022@taobao_litepc_9.17.0', isSec: '0', ecode: '0',
            jsonpIncPrefix: 'pcdetail', AntiFlood: true, AntiCreep: true,
          } : {})}
        }).then(
          function(raw) { return ${taobaoVerificationLocation} ? verification : { ok: true, raw: project(raw, api) }; },
          function(err) { return ${taobaoVerificationLocation} ? verification : { ok: false, raw: project(err, api) }; }
        );
        return Promise.race([request, timeout, notice]).finally(stopWatching);
      } catch (e) {
        stopWatching();
        return Promise.resolve(${taobaoVerificationLocation} ? verification :
          { ok: false, raw: project({ ret: ['API_ERROR::' + (e && e.message || String(e))] }, api) });
      }
    })()
  `;

  type EvaluatedMtop =
    | { ok: boolean; raw?: MtopResponse<T>; timeout?: boolean; tooLarge?: boolean }
    | undefined;
  const before = await readCookies();
  let payload: EvaluatedMtop;
  try {
    payload = await evaluate(expression) as EvaluatedMtop;
  } catch (error) {
    if (!(error instanceof TaobaoError)) throw error;
    const current = await readCookies().catch(() => undefined);
    if (!current) throw new TaobaoError(error.code, '浏览器页面读取失败');
    const clean = createReportSanitizer([...before, ...current]).textWithJson;
    throw new TaobaoError(error.code, clean(error.message).slice(0, ERROR_MESSAGE_LIMIT), error.retCode && clean(error.retCode));
  }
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

  const sanitizer = createReportSanitizer([...before, ...await readCookies()]);
  classifyMtopResult(payload.raw, api, sanitizer.textWithJson);
  return sanitizer.json(payload.raw) as MtopResponse<T>;
}

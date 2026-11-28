/**
 * mtop 签名算法 + 通用请求函数
 *
 * 签名: MD5(token + '&' + t + '&' + appKey + '&' + data)
 * token: _m_h5_tk cookie 的前 32 位
 *
 * Token 刷新策略：业务请求即使因 _m_h5_tk 过期失败，响应 Set-Cookie 也会同时下发
 * 新的 _m_h5_tk + _m_h5_tk_enc。直接捕获并用新 token 重试同一个请求即可，无需
 * 额外的 refresh API（实测用空 token 调任意 API 容易触发 RGV587 反爬）。
 */

import { createHash } from 'node:crypto';
import { REQUEST_TIMEOUT, MAX_CONCURRENCY } from '../../config.js';
import { MTOP_BASE, APP_KEY, MTOP_HEADERS } from '../config.js';
import { RateLimiter } from '../../wxt/api/rate-limiter.js';
import { loadLatestTaobaoBuyerCookie, saveCookieIfUnchanged } from '../../cookie/manager.js';
import type { StoredCookie } from '../../cookie/types.js';
import { TaobaoError } from './errors.js';
import type { MtopResponse } from './types.js';

const TOKEN_EXPIRED_RE = /TOKEN_EXPIRED|TOKEN_EXOIRED|FAIL_SYS_TOKEN|FAIL_SYS_USER_VALIDATE/;

/**
 * 根据 mtop 返回的 ret 分类，抛出对应 TaobaoError。
 * SUCCESS 不抛。日志便于实测收敛正则（首批上线后观察 `[mtop] ret=...` 再调整）。
 */
export function classifyMtopResult(result: MtopResponse<unknown>, api: string): void {
  const ret = result?.ret?.[0] ?? '';
  if (ret.startsWith('SUCCESS')) return;

  console.error(`[mtop] api=${api} ret=${ret}`);

  if (/ITEM_NOT_FOUND|ITEM_DELETED|FAIL_BIZ_ITEM|ITEM_IS_OFFLINE/i.test(ret)) {
    throw new TaobaoError('ITEM_NOT_FOUND', '商品不存在或已下架', ret);
  }
  if (TOKEN_EXPIRED_RE.test(ret)) {
    throw new TaobaoError('AUTH_EXPIRED', '登录态失效，请重新登录', ret);
  }
  if (/FAIL_SYS_TRAFFIC|FAIL_SYS_FLOWLIMIT|FAIL_SYS_HSF_THROTTLE/.test(ret)) {
    throw new TaobaoError('RATE_LIMITED', '触发限流或反爬', ret);
  }
  throw new TaobaoError('API_ERROR', `mtop 调用失败: ${ret}`, ret);
}

const limiter = new RateLimiter(MAX_CONCURRENCY);

// ─── token 缓存（进程内） ───

interface MtopAuth {
  snapshot: StoredCookie;
  token: string;
  cookieString: string;
}

let cachedAuth: MtopAuth | undefined;

function extractToken(m_h5_tk: string): string {
  // _m_h5_tk 格式: "32位hex_时间戳"，取前 32 位
  return m_h5_tk.split('_')[0];
}

function md5(input: string): string {
  return createHash('md5').update(input).digest('hex');
}

function buildSign(token: string, t: string, appKey: string, data: string): string {
  return md5(`${token}&${t}&${appKey}&${data}`);
}

/** 重置 token 缓存（cookie 刷新后调用） */
export function resetTokenCache(): void {
  cachedAuth = undefined;
}

function sameSnapshot(a: StoredCookie, b: StoredCookie): boolean {
  return a.accountId === b.accountId && a.updatedAt === b.updatedAt && a.cookieString === b.cookieString;
}

async function getAuth(): Promise<MtopAuth> {
  const cookie = await loadLatestTaobaoBuyerCookie();
  if (!cookie) {
    throw new Error('TAOBAO_NO_BUYER_COOKIE: 请使用 tb_login 登录个人淘宝账号');
  }
  const m_h5_tk = cookie.tokens?._m_h5_tk ?? '';
  if (!m_h5_tk) {
    throw new Error('TAOBAO_NO_TOKEN: _m_h5_tk 不存在，请使用 tb_login 登录');
  }
  if (cachedAuth && sameSnapshot(cachedAuth.snapshot, cookie)) return cachedAuth;

  cachedAuth = { snapshot: cookie, token: extractToken(m_h5_tk), cookieString: cookie.cookieString };
  return cachedAuth;
}

/** 用响应里下发的新 token 替换 cookie 串中的 _m_h5_tk / _m_h5_tk_enc。 */
function replaceTokensInCookieString(cookieString: string, h5tk: string, h5tkEnc: string): string {
  let s = cookieString.includes('_m_h5_tk=')
    ? cookieString.replace(/_m_h5_tk=[^;]+/, `_m_h5_tk=${h5tk}`)
    : `${cookieString}; _m_h5_tk=${h5tk}`;
  if (h5tkEnc) {
    s = s.includes('_m_h5_tk_enc=')
      ? s.replace(/_m_h5_tk_enc=[^;]+/, `_m_h5_tk_enc=${h5tkEnc}`)
      : `${s}; _m_h5_tk_enc=${h5tkEnc}`;
  }
  return s;
}

/** 把响应下发的新 token 持久化到本地 cookie 文件，下次进程启动可直接复用。 */
async function persistRefreshedTokens(auth: MtopAuth, h5tk: string, h5tkEnc: string): Promise<void> {
  try {
    const cookie = await loadLatestTaobaoBuyerCookie();
    if (!cookie || !sameSnapshot(auth.snapshot, cookie)) return;

    const updatedCookies = cookie.cookies.map((c) => {
      if (c.name === '_m_h5_tk') return { ...c, value: h5tk };
      if (c.name === '_m_h5_tk_enc' && h5tkEnc) return { ...c, value: h5tkEnc };
      return c;
    });

    const updated = {
      ...cookie,
      cookies: updatedCookies,
      cookieString: replaceTokensInCookieString(cookie.cookieString, h5tk, h5tkEnc),
      tokens: {
        ...cookie.tokens,
        _m_h5_tk: h5tk,
        ...(h5tkEnc ? { _m_h5_tk_enc: h5tkEnc } : {}),
      },
      // updatedAt determines which login is selected. A token renewal must
      // leave the login ordering unchanged when a different buyer signs in.
    };
    if (await saveCookieIfUnchanged(updated, cookie)) auth.snapshot = updated;
  } catch {
    // 持久化失败不阻塞请求；下次失败会再刷
  }
}

export interface MtopRequestOptions {
  /** 请求方式，默认 GET */
  method?: 'GET' | 'POST';
  /** 额外查询参数 */
  extraParams?: Record<string, string>;
}

interface DoRequestResult<T> {
  response: MtopResponse<T>;
  /** Set-Cookie 中下发的新 _m_h5_tk（若有） */
  h5tk: string;
  /** Set-Cookie 中下发的新 _m_h5_tk_enc（若有） */
  h5tkEnc: string;
}

/**
 * 通用 mtop 请求函数。
 * 自动签名 + token 过期重试（最多 1 次，使用响应内 Set-Cookie 下发的新 token）。
 */
export async function mtopRequest<T = unknown>(
  api: string,
  version: string,
  data: Record<string, unknown>,
  opts: MtopRequestOptions = {},
): Promise<MtopResponse<T>> {
  return requestWithAuth(await getAuth(), api, version, data, opts);
}

/** Keep pagination, fallback requests and userId on the selected buyer snapshot. */
export async function openMtopBuyerSession() {
  const auth = await getAuth();
  const request: typeof mtopRequest = (api, version, data, opts) => requestWithAuth(auth, api, version, data, opts);
  return {
    request,
    userId: /(?:^|;\s*)unb=(\d+)(?=;|$)/.exec(auth.cookieString)?.[1] ?? '',
  };
}

async function requestWithAuth<T>(
  session: MtopAuth,
  api: string,
  version: string,
  data: Record<string, unknown>,
  opts: MtopRequestOptions = {},
): Promise<MtopResponse<T>> {
  const { method = 'GET', extraParams = {} } = opts;

  async function doRequest(auth: { token: string; cookieString: string }): Promise<DoRequestResult<T>> {
    const t = String(Date.now());
    const dataStr = JSON.stringify(data);
    const sign = buildSign(auth.token, t, APP_KEY, dataStr);

    const params = new URLSearchParams({
      jsv: '2.7.2',
      appKey: APP_KEY,
      t,
      sign,
      api,
      v: version,
      dataType: 'json',
      data: dataStr,
      ...extraParams,
    });

    const url = `${MTOP_BASE}/${api}/${version}/?${params}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

    try {
      const fetchOpts: RequestInit = {
        method,
        headers: { ...MTOP_HEADERS, Cookie: auth.cookieString },
        signal: controller.signal,
      };
      if (method === 'POST') {
        (fetchOpts.headers as Record<string, string>)['Content-Type'] = 'application/x-www-form-urlencoded';
        fetchOpts.body = params.toString();
      }

      const res = await limiter.run(() => fetch(url, fetchOpts));
      if (!res.ok) {
        throw new TaobaoError('NETWORK', `HTTP ${res.status} ${res.statusText}`);
      }

      let h5tk = '';
      let h5tkEnc = '';
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        let m = sc.match(/^_m_h5_tk=([^;]+)/);
        if (m) h5tk = m[1];
        m = sc.match(/^_m_h5_tk_enc=([^;]+)/);
        if (m) h5tkEnc = m[1];
      }

      const response = (await res.json()) as MtopResponse<T>;
      return { response, h5tk, h5tkEnc };
    } finally {
      clearTimeout(timer);
    }
  }

  // 首次尝试
  const auth = { token: session.token, cookieString: session.cookieString };
  let { response, h5tk, h5tkEnc } = await doRequest(auth);

  // token 过期 + 响应里下发了新 token → 用新 token 重试一次
  const ret = response?.ret?.[0] ?? '';
  if (TOKEN_EXPIRED_RE.test(ret) && h5tk) {
    const newCookieString = replaceTokensInCookieString(auth.cookieString, h5tk, h5tkEnc);
    const newToken = extractToken(h5tk);

    if (session.token === auth.token) {
      session.token = newToken;
      session.cookieString = newCookieString;
      void persistRefreshedTokens(session, h5tk, h5tkEnc);
    }

    ({ response } = await doRequest({ token: newToken, cookieString: newCookieString }));
  }

  classifyMtopResult(response, api);
  return response;
}

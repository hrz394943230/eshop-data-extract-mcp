/**
 * mtop 签名算法 + 通用请求函数
 *
 * 签名: MD5(token + '&' + t + '&' + appKey + '&' + data)
 * token: _m_h5_tk cookie 的前 32 位
 */

import { createHash } from 'node:crypto';
import { REQUEST_TIMEOUT, MAX_CONCURRENCY } from '../../config.js';
import { MTOP_BASE, APP_KEY, MTOP_HEADERS } from '../config.js';
import { RateLimiter } from '../../wxt/api/rate-limiter.js';
import { getValidCookie, saveCookie, loadLatestCookie } from '../../cookie/manager.js';
import type { MtopResponse } from './types.js';

const limiter = new RateLimiter(MAX_CONCURRENCY);

// ─── token 缓存（进程内） ───

let cachedToken: string | null = null;
let cachedCookieString: string | null = null;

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
  cachedToken = null;
  cachedCookieString = null;
}

async function getAuth(): Promise<{ token: string; cookieString: string }> {
  if (cachedToken && cachedCookieString) {
    return { token: cachedToken, cookieString: cachedCookieString };
  }

  const cookie = await getValidCookie('taobao');
  const m_h5_tk = cookie.tokens?._m_h5_tk ?? '';
  if (!m_h5_tk) {
    throw new Error('TAOBAO_NO_TOKEN: _m_h5_tk 不存在，请使用 tb_login 登录');
  }

  cachedToken = extractToken(m_h5_tk);
  cachedCookieString = cookie.cookieString;
  return { token: cachedToken!, cookieString: cachedCookieString! };
}

/**
 * 尝试通过一次空请求刷新 _m_h5_tk token。
 * mtop 请求即使失败也会在 Set-Cookie 中返回新 token。
 */
async function refreshToken(): Promise<{ token: string; cookieString: string }> {
  const cookie = await loadLatestCookie('taobao');
  if (!cookie) throw new Error('TAOBAO_NO_COOKIE: 没有存储的 taobao cookie，请使用 tb_login 登录');

  const t = String(Date.now());
  const data = '{}';
  // 用空 token 或旧 token 发一次请求，从 Set-Cookie 获取新 token
  const sign = md5(`&${t}&${APP_KEY}&${data}`);

  const params = new URLSearchParams({
    jsv: '2.7.2',
    appKey: APP_KEY,
    t,
    sign,
    api: 'mtop.common.getTimestamp',
    v: '1.0',
    dataType: 'json',
    data,
  });

  const url = `${MTOP_BASE}/mtop.common.getTimestamp/1.0/?${params}`;
  const res = await fetch(url, {
    headers: { ...MTOP_HEADERS, Cookie: cookie.cookieString },
  });

  // 从 Set-Cookie 提取新 _m_h5_tk
  const setCookies = res.headers.getSetCookie?.() ?? [];
  let newH5tk = '';
  let newH5tkEnc = '';

  for (const sc of setCookies) {
    const m = sc.match(/^(_m_h5_tk(?:_enc)?)=([^;]+)/);
    if (m) {
      if (m[1] === '_m_h5_tk') newH5tk = m[2];
      if (m[1] === '_m_h5_tk_enc') newH5tkEnc = m[2];
    }
  }

  if (!newH5tk) {
    // Set-Cookie 刷新不可用（Node.js 环境常见），回退到已有 token
    const existingToken = extractToken(cookie.tokens?._m_h5_tk ?? '');
    if (existingToken) {
      cachedToken = existingToken;
      cachedCookieString = cookie.cookieString;
      return { token: existingToken, cookieString: cookie.cookieString };
    }
    throw new Error('TOKEN_EXPIRED: 无法刷新 _m_h5_tk，请使用 tb_login 重新登录');
  }

  // 更新存储的 cookie
  const newToken = extractToken(newH5tk);

  // 更新 cookie 中的 token 字段
  const updatedCookieEntries = cookie.cookies.map((c) => {
    if (c.name === '_m_h5_tk') return { ...c, value: newH5tk };
    if (c.name === '_m_h5_tk_enc' && newH5tkEnc) return { ...c, value: newH5tkEnc };
    return c;
  });
  const updatedCookieString = updatedCookieEntries.map((c) => `${c.name}=${c.value}`).join('; ');

  await saveCookie({
    ...cookie,
    cookies: updatedCookieEntries,
    cookieString: updatedCookieString,
    tokens: {
      ...cookie.tokens,
      _m_h5_tk: newH5tk,
      ...(newH5tkEnc ? { _m_h5_tk_enc: newH5tkEnc } : {}),
    },
    updatedAt: new Date().toISOString(),
  });

  // 更新缓存
  cachedToken = newToken;
  cachedCookieString = updatedCookieString;

  return { token: newToken, cookieString: updatedCookieString };
}

export interface MtopRequestOptions {
  /** 请求方式，默认 GET */
  method?: 'GET' | 'POST';
  /** 额外查询参数 */
  extraParams?: Record<string, string>;
}

/**
 * 通用 mtop 请求函数。
 * 自动签名 + token 过期重试（最多 1 次）。
 */
export async function mtopRequest<T = unknown>(
  api: string,
  version: string,
  data: Record<string, unknown>,
  opts: MtopRequestOptions = {},
): Promise<MtopResponse<T>> {
  const { method = 'GET', extraParams = {} } = opts;

  async function doRequest(auth: { token: string; cookieString: string }): Promise<MtopResponse<T>> {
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
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return (await res.json()) as MtopResponse<T>;
    } finally {
      clearTimeout(timer);
    }
  }

  // 首次尝试
  const auth = await getAuth();
  const result = await doRequest(auth);

  // 检查 token 过期
  const retValue = result?.ret?.[0] ?? '';
  if (retValue.includes('TOKEN_EXOIRED') || retValue.includes('TOKEN_EXPIRED') || retValue.includes('FAIL_SYS_TOKEN') || retValue.includes('FAIL_SYS_USER_VALIDATE')) {
    // token 过期，刷新后重试一次
    resetTokenCache();
    const newAuth = await refreshToken();
    return doRequest(newAuth);
  }

  return result;
}

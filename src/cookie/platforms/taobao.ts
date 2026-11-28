import { createHash } from 'node:crypto';
import type { PlatformDef } from '../platform.js';
import { MTOP_BASE, APP_KEY, MTOP_HEADERS, TAOBAO_USER_PROBE_API } from '../../taobao/config.js';

const SESSION_INVALID_RE = /SESSION_EXPIRED|SID_INVALID|FAIL_SYS_USER_VALIDATE|FAIL_SYS_AUTH/;
const TOKEN_FAIL_RE = /TOKEN_EXPIRED|TOKEN_EXOIRED|TOKEN_ILLEGAL|TOKEN_EMPTY|FAIL_SYS_TOKEN/;

function md5(input: string): string {
  return createHash('md5').update(input).digest('hex');
}

function extractH5Token(m_h5_tk: string): string {
  return m_h5_tk.split('_')[0] || '';
}

/**
 * 单次 mtop GET 请求。返回 ret + data + Set-Cookie 中刷新出的新 _m_h5_tk / _m_h5_tk_enc。
 * 内联实现避免与 taobao/api/mtop.ts 形成循环依赖（mtop.ts → getValidCookie → checkAccess）。
 */
async function callMtop(
  api: string,
  version: string,
  data: Record<string, unknown>,
  cookieString: string,
  signToken: string,
): Promise<{ ret: string; h5tk: string; h5tkEnc: string; fullData?: Record<string, unknown> }> {
  const t = String(Date.now());
  const dataStr = JSON.stringify(data);
  const sign = md5(`${signToken}&${t}&${APP_KEY}&${dataStr}`);

  const params = new URLSearchParams({
    jsv: '2.7.2',
    appKey: APP_KEY,
    t,
    sign,
    api,
    v: version,
    dataType: 'json',
    data: dataStr,
  });

  const res = await fetch(`${MTOP_BASE}/${api}/${version}/?${params}`, {
    headers: { ...MTOP_HEADERS, Cookie: cookieString },
    signal: AbortSignal.timeout(5000),
  });

  let ret = '';
  let fullData: Record<string, unknown> | undefined;
  if (res.ok) {
    const json = (await res.json()) as { ret?: string[]; data?: Record<string, unknown> };
    ret = json?.ret?.[0] ?? '';
    fullData = json.data;
  }

  let h5tk = '';
  let h5tkEnc = '';
  for (const sc of res.headers.getSetCookie?.() ?? []) {
    let m = sc.match(/^_m_h5_tk=([^;]+)/);
    if (m) h5tk = m[1];
    m = sc.match(/^_m_h5_tk_enc=([^;]+)/);
    if (m) h5tkEnc = m[1];
  }

  return { ret, h5tk, h5tkEnc, fullData };
}

/** 用新的 _m_h5_tk / _m_h5_tk_enc 替换 cookie 串中对应字段。两个必须同时更新，否则服务端报 FAIL_SYS_TOKEN_ILLEGAL。 */
function replaceTokensInCookie(cookieString: string, h5tk: string, h5tkEnc: string): string {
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

export const taobaoPlatform: PlatformDef = {
  id: 'taobao',
  cookieUrls: ['https://www.taobao.com'],
  seedUrl: 'https://login.taobao.com/member/login.jhtml',
  interactiveRefreshUrl: 'https://login.taobao.com/member/login.jhtml',
  silentRefreshAllowed: true,

  extractCsrf(_cookies) {
    return '';
  },

  extractTokens(cookies) {
    return {
      _m_h5_tk: cookies.get('_m_h5_tk')?.value ?? '',
      _m_h5_tk_enc: cookies.get('_m_h5_tk_enc')?.value ?? '',
    };
  },

  /**
   * 验证登录会话是否真的有效，并获取用户昵称。
   *
   * 探针 API：mtop.user.getUserSimple v1.0（用户基础信息接口），
   * 返回用户昵称同时验证登录态。
   *
   * Token 处理：_m_h5_tk 仅是签名 token，过期不代表 session 失效。遇到 TOKEN_EXOIRED 时
   * 必须**同时**用 Set-Cookie 中的新 _m_h5_tk 和 _m_h5_tk_enc 重试一次（只换其中一个会
   * 被服务端判定 FAIL_SYS_TOKEN_ILLEGAL）。重试后仍 TOKEN_* 才视为 session 真失效。
   */
  async checkAccess(cookieString, _csrf, tokens) {
    const hasUnb = cookieString.split('; ').some((c) => c.startsWith('unb='));
    if (!hasUnb) return { valid: false };

    // 提取 unb token 作为备用 accountId
    const unbMatch = cookieString.match(/unb=([^;]+)/);
    const unbToken = unbMatch ? unbMatch[1] : null;

    const VERSION = '1.0';
    const DATA = {};

    try {
      let signToken = extractH5Token(tokens._m_h5_tk ?? '');
      let cookieStr = cookieString;

      let { ret, h5tk, h5tkEnc, fullData } = await callMtop(TAOBAO_USER_PROBE_API, VERSION, DATA, cookieStr, signToken);

      if (TOKEN_FAIL_RE.test(ret) && h5tk) {
        signToken = extractH5Token(h5tk);
        cookieStr = replaceTokensInCookie(cookieString, h5tk, h5tkEnc);
        ({ ret, h5tk, h5tkEnc, fullData } = await callMtop(TAOBAO_USER_PROBE_API, VERSION, DATA, cookieStr, signToken));
      }

      if (ret.startsWith('SUCCESS')) {
        // 从 fullData 中提取用户昵称
        if (fullData && typeof fullData === 'object') {
          const nick = (fullData as Record<string, unknown>).nick;
          if (nick && typeof nick === 'string') {
            return { valid: true, accountId: nick };
          }
        }

        // API 成功但没返回昵称，使用 unb 作为备用
        if (unbToken) {
          return { valid: true, accountId: `user_${unbToken.substring(0, 8)}` };
        }
        return { valid: true };
      }
      if (SESSION_INVALID_RE.test(ret)) return { valid: false };
      // 重试后仍 TOKEN_*：签名 token 已是最新，仍失败说明 session 已失效
      if (TOKEN_FAIL_RE.test(ret)) return { valid: false };

      // 其他 ret（FAIL_SYS_BIZPARAM_MISSED / FAIL_BIZ_* 等业务层错误）：
      // 能走到业务层说明 sys 鉴权通过 → 视为 valid
      if (unbToken) {
        return { valid: true, accountId: `user_${unbToken.substring(0, 8)}` };
      }
      return { valid: true };
    } catch (err) {
      // 网络异常时保守返回 valid（避免因网络抖动误判为过期）
      // 但仍然尝试使用 unb 作为 accountId
      if (unbToken) {
        return { valid: true, accountId: `user_${unbToken.substring(0, 8)}` };
      }
      return { valid: true };
    }
  },
};

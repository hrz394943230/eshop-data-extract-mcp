import { createHash } from 'node:crypto';
import type { PlatformDef } from '../platform.js';
import { MTOP_BASE, APP_KEY, MTOP_HEADERS } from '../../taobao/config.js';

export const taobaoPlatform: PlatformDef = {
  id: 'taobao',
  cookieUrls: ['https://www.taobao.com'],
  seedUrl: 'https://www.taobao.com',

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
   * 验证登录会话是否有效。
   *
   * 1. 快速检查 unb cookie 是否存在（不存在则直接无效）
   * 2. 发一次轻量 mtop 请求真实验证服务端会话状态
   *
   * _m_h5_tk 短期 token 过期不代表会话失效（由 mtopRequest 自动刷新），
   * 只有 SESSION_EXPIRED / SID_INVALID 才表示真正过期。
   */
  async checkAccess(cookieString, _csrf, tokens) {
    // 1. 快速检查：unb 不存在直接 false
    const hasUnb = cookieString.split('; ').some((c) => c.startsWith('unb='));
    if (!hasUnb) return { valid: false };

    // 2. 用 mtop.common.getTimestamp 验证会话是否真的有效
    try {
      const m_h5_tk = tokens._m_h5_tk ?? '';
      const token = m_h5_tk.split('_')[0] || '';
      const t = String(Date.now());
      const data = '{}';
      const sign = createHash('md5')
        .update(`${token}&${t}&${APP_KEY}&${data}`)
        .digest('hex');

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

      const res = await fetch(
        `${MTOP_BASE}/mtop.common.getTimestamp/1.0/?${params}`,
        {
          headers: { ...MTOP_HEADERS, Cookie: cookieString },
          signal: AbortSignal.timeout(5000),
        },
      );

      if (!res.ok) return { valid: false };
      const json = (await res.json()) as { ret?: string[] };
      const ret = json?.ret?.[0] ?? '';

      // 服务端确认会话失效
      if (
        ret.includes('SESSION_EXPIRED') ||
        ret.includes('SID_INVALID') ||
        ret.includes('FAIL_SYS_USER_VALIDATE')
      ) {
        return { valid: false };
      }

      // 请求成功（TOKEN_EXPIRED 只是签名问题，不代表会话失效）
      return { valid: true, accountId: undefined };
    } catch {
      // 网络异常时保守返回 valid（避免因网络抖动误判为过期）
      return { valid: true, accountId: undefined };
    }
  },
};

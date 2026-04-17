import type { PlatformDef } from '../platform.js';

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
   * 只检查长期会话 cookie（unb）是否存在，不依赖 _m_h5_tk。
   * _m_h5_tk 有效期短（几小时），由 mtopRequest 的 refreshToken 机制管理。
   * unb 是淘宝用户标识 cookie，有效期通常数天到数周。
   */
  async checkAccess(cookieString, _csrf, _tokens) {
    // 从 cookieString 中检查 unb 是否存在
    const cookies = new Map(
      cookieString.split('; ').map((c) => {
        const eq = c.indexOf('=');
        return eq > 0 ? [c.substring(0, eq), c.substring(eq + 1)] : [c, ''];
      }),
    );

    const unb = cookies.get('unb');
    if (!unb) return { valid: false };

    // accountId 从 login 时已保存，这里用 unb 作为 fallback
    return { valid: true, accountId: undefined };
  },
};

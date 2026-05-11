import type { PlatformDef } from '../platform.js';
import { checkAccess } from '../../wxt/api/client.js';

export const wxtPlatform: PlatformDef = {
  id: 'wxt',
  cookieUrls: ['https://one.alimama.com'],
  seedUrl: null,
  interactiveRefreshUrl: null,
  silentRefreshAllowed: true,

  extractCsrf(_cookies) {
    // WXT 的 csrfId 不在 cookie 里，而是从 URL/performance entries 提取。
    // 返回空字符串，由 cdp 层的 extractWxtCsrfFromPage() 单独处理。
    return '';
  },

  extractTokens(_cookies) {
    return {};
  },

  async checkAccess(cookieString, csrfId, _tokens) {
    const res = await checkAccess(cookieString, csrfId);
    return {
      valid: !!res.info?.ok,
      accountId:
        res.data?.meta?.nickName
        || String(res.data?.meta?.memberId || '')
        || undefined,
    };
  },
};

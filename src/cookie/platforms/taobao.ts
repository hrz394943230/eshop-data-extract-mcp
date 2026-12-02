import type { PlatformDef } from '../platform.js';

export const taobaoPlatform: PlatformDef = {
  id: 'taobao',
  cookieUrls: ['https://www.taobao.com'],
  seedUrl: 'https://login.taobao.com/member/login.jhtml',
  interactiveRefreshUrl: null,
  silentRefreshAllowed: false,

  extractCsrf() {
    return '';
  },

  extractTokens: () => ({}),

  async checkAccess(_cookieString, _csrf, _tokens, context) {
    const stored = context?.stored;
    if (stored?.authSource !== 'tb_login') return { valid: false };
    const { verifyStoredTaobaoBuyer } = await import('../../taobao-cdp/session.js');
    await verifyStoredTaobaoBuyer(stored);
    return { valid: true, accountId: stored.accountId };
  },
};

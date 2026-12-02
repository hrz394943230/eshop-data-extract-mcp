import type { PlatformDef } from '../platform.js';
import { verifyAlimamaPageCookie } from '../cdp.js';

async function getWxtReportPage() {
  const { wxtPageDefinition } = await import('../../wxt/api/cdp-session.js');
  return wxtPageDefinition;
}

export const wxtPlatform: PlatformDef = {
  id: 'wxt',
  loginEntry: { group: 'taobao_tmall', url: 'https://one.alimama.com' },
  getReportPage: getWxtReportPage,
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

  async checkAccess(cookieString, _csrf, _tokens, context) {
    return verifyAlimamaPageCookie(wxtPlatform, await getWxtReportPage(), cookieString, context);
  },
};

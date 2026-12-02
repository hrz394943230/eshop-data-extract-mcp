import type { PlatformDef } from '../platform.js';
import { DMP_API_BASE } from '../../dmp/config.js';
import { verifyAlimamaPageCookie } from '../cdp.js';

async function getDmpReportPage() {
  const { dmpPageDefinition } = await import('../../dmp/api/cdp-session.js');
  return dmpPageDefinition;
}

export const dmpPlatform: PlatformDef = {
  id: 'dmp',
  loginEntry: { group: 'taobao_tmall', url: 'https://dmp.taobao.com' },
  getReportPage: getDmpReportPage,
  cookieUrls: ['https://dmp.taobao.com'],
  seedUrl: 'https://dmp.taobao.com',
  interactiveRefreshUrl: 'https://dmp.taobao.com',
  silentRefreshAllowed: true,

  extractCsrf(cookies) {
    return cookies.get('XSRF-TOKEN')?.value ?? '';
  },

  extractTokens(cookies) {
    return {
      tbToken: cookies.get('_tb_token_')?.value ?? '',
    };
  },

  async checkAccess(cookieString, _csrf, _tokens, context) {
    return verifyAlimamaPageCookie(dmpPlatform, await getDmpReportPage(), cookieString, context);
  },
};

import type { PlatformDef } from '../platform.js';
import { DMP_API_BASE, DMP_HEADERS_BASE } from '../../dmp/config.js';

export const dmpPlatform: PlatformDef = {
  id: 'dmp',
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

  async checkAccess(cookieString, csrf, tokens) {
    const url = `${DMP_API_BASE}/api_2/login/loginuserinfo?bizCode=dmp&_tb_token_=${tokens.tbToken}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        ...DMP_HEADERS_BASE,
        'X-XSRF-TOKEN': csrf,
        Cookie: cookieString,
      },
    });
    if (!res.ok) return { valid: false };
    const data = await res.json();
    return {
      valid: !!data?.data,
      accountId: data?.data?.nick || undefined,
    };
  },
};

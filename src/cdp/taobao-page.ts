import { TAOBAO_USER_PROBE_API, TAOBAO_WORKER_TAB_URL } from '../taobao/config.js';
import { CdpPageError } from './page-errors.js';
import type { PageDefinition } from './page-session.js';

const loginHosts = new Set(['login.taobao.com', 'login.tmall.com', 'passport.taobao.com']);
const verificationHosts = new Set(['sec.taobao.com', 'sec.tmall.com']);
const pathsByHost: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'www.taobao.com': ['/', '/index.php'],
  'item.taobao.com': ['/item.htm'],
  's.taobao.com': ['/search'],
  'www.tmall.com': ['/'],
  'detail.tmall.com': ['/item.htm'],
});
const workerHash = new URL(TAOBAO_WORKER_TAB_URL).hash;
export const taobaoVerificationRet = /USER_VALIDATE|RGV|CAPTCHA/;
const expiredRet = /SESSION_EXPIRED|SID_INVALID|FAIL_SYS_AUTH/;

export function taobaoPageAuthFailure(retCode: string): 'AUTH_EXPIRED' | 'PLATFORM_VERIFICATION' | undefined {
  if (taobaoVerificationRet.test(retCode)) return 'PLATFORM_VERIFICATION';
  if (expiredRet.test(retCode)) return 'AUTH_EXPIRED';
}

// Check session through the page's existing MTop client. Only an identity and
// a classified outcome cross the CDP boundary, never the MTop payload.
const identifyTaobaoPage = `(async () => {
  const mtop = window.lib?.mtop;
  if (typeof mtop?.request !== 'function') return { state: 'unverified' };
  let response;
  try {
    response = await mtop.request({ api: ${JSON.stringify(TAOBAO_USER_PROBE_API)}, v: '1.0', data: {}, timeout: 5000 });
  } catch (error) {
    response = error;
  }
  const codes = Array.isArray(response?.ret) ? response.ret.map(value => String(value).split('::', 1)[0]) : [];
  if (codes.some(code => ${taobaoVerificationRet}.test(code))) return { state: 'verification' };
  if (codes.some(code => ${expiredRet}.test(code))) return { state: 'expired' };
  const nick = response?.data?.nick;
  if (codes.includes('SUCCESS') && typeof nick === 'string' && nick.trim() && nick.length <= 256) {
    return { state: 'verified', accountId: nick };
  }
  return { state: 'unverified' };
})()`;

export const taobaoPageDefinition: PageDefinition = {
  classify(url) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
    if (loginHosts.has(url.hostname)) return 'login';
    if ((url.hostname === 'item.taobao.com' || url.hostname === 'detail.tmall.com') &&
        url.pathname.endsWith('/_____tmd_____/page/login_jump')) return 'login';
    if (verificationHosts.has(url.hostname)) return 'verification';
    if (url.hash !== workerHash && Object.hasOwn(pathsByHost, url.hostname) &&
        pathsByHost[url.hostname].includes(url.pathname)) return 'supported';
  },
  async identify(page) {
    const result = await page.evaluate(identifyTaobaoPage, 'main') as { state?: string; accountId?: string } | undefined;
    if (result?.state === 'expired') throw new CdpPageError('AUTH_EXPIRED');
    if (result?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
    if (result?.state === 'verified' && typeof result.accountId === 'string' && result.accountId) {
      return { accountId: result.accountId };
    }
    throw new CdpPageError('AUTH_UNVERIFIED');
  },
};

export const taobaoItemPageDefinition: PageDefinition = {
  ...taobaoPageDefinition,
  classify(url) {
    const state = taobaoPageDefinition.classify(url);
    if (state !== 'supported') return state;
    if (url.hostname === 'item.taobao.com' || url.hostname === 'detail.tmall.com') return state;
  },
};

export const taobaoSearchPageDefinition: PageDefinition = {
  ...taobaoPageDefinition,
  classify(url) {
    const state = taobaoPageDefinition.classify(url);
    if (state !== 'supported' || url.hostname === 's.taobao.com') return state;
  },
};

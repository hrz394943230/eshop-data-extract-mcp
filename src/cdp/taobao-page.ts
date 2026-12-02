import type CDP from 'chrome-remote-interface';
import { TAOBAO_USER_PROBE_API, TAOBAO_WORKER_TAB_URL } from '../taobao/config.js';
import { REQUEST_TIMEOUT } from '../config.js';
import { browserHasVerificationNotice, CdpPageError, isPlatformVerification } from './page-errors.js';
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
export const taobaoVerificationLocation = `(${JSON.stringify([...verificationHosts])}.includes(location.hostname) ||
  ${browserHasVerificationNotice})`;
const expiredRet = /SESSION_EXPIRED|SID_INVALID|FAIL_SYS_AUTH/;

export function taobaoPageAuthFailure(retCode: string): 'AUTH_EXPIRED' | 'PLATFORM_VERIFICATION' | undefined {
  if (taobaoVerificationRet.test(retCode)) return 'PLATFORM_VERIFICATION';
  if (expiredRet.test(retCode)) return 'AUTH_EXPIRED';
}

// Check session through the page's existing MTop client. Only an identity and
// a classified outcome cross the CDP boundary, never the MTop payload.
const identifyTaobaoPage = `(async () => {
  if (${taobaoVerificationLocation}) return { state:'verification' };
  const mtop = window.lib?.mtop;
  if (typeof mtop?.request !== 'function') return { state: 'unverified' };
  let response;
  try {
    response = await mtop.request({ api: ${JSON.stringify(TAOBAO_USER_PROBE_API)}, v: '1.0', data: {}, timeout: 5000 });
  } catch (error) {
    response = error;
  }
  if (${taobaoVerificationLocation}) return { state:'verification' };
  const codes = Array.isArray(response?.ret) ? response.ret.map(value => String(value).split('::', 1)[0]) : [];
  if (codes.some(code => ${taobaoVerificationRet}.test(code))) return { state: 'verification' };
  if (codes.some(code => ${expiredRet}.test(code))) return { state: 'expired' };
  const nick = response?.data?.nick;
  if (codes.includes('SUCCESS') && typeof nick === 'string' && nick.trim() && nick.length <= 256) {
    return { state: 'verified', accountId: nick };
  }
  if (codes.includes('SUCCESS') && (nick === undefined || nick === null || nick === '')) {
    return { state: 'verified_without_nick' };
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
    return taobaoIdentityFromProbe(await page.evaluate(identifyTaobaoPage, 'main'));
  },
};

type TaobaoIdentityProbe = { state?: string; accountId?: string } | undefined;

function taobaoIdentityFromProbe(value: unknown, legacyId?: string) {
  const result = value as TaobaoIdentityProbe;
  if (result?.state === 'expired') throw new CdpPageError('AUTH_EXPIRED');
  if (result?.state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (result?.state === 'verified' && typeof result.accountId === 'string' && result.accountId) {
    return { accountId: result.accountId };
  }
  if (result?.state === 'verified_without_nick' && legacyId) return { accountId: legacyId };
  throw new CdpPageError('AUTH_UNVERIFIED');
}

export async function readTaobaoIdentityFromClient(client: CDP.Client) {
  const { result, exceptionDetails } = await client.Runtime.evaluate({
    expression: identifyTaobaoPage, awaitPromise: true, returnByValue: true, timeout: REQUEST_TIMEOUT,
  });
  if (exceptionDetails) throw new CdpPageError('PAGE_READ_FAILED');
  if ((result.value as TaobaoIdentityProbe)?.state === 'verified_without_nick') {
    const { cookies } = await client.Network.getCookies({ urls: ['https://www.taobao.com/'] });
    const unb = cookies.find(cookie => cookie.name === 'unb')?.value;
    if (unb) return taobaoIdentityFromProbe(result.value, `user_${unb.substring(0, 8)}`);
  }
  return taobaoIdentityFromProbe(result.value);
}

/** Wait for the page's own MTop client on the Taobao homepage. */
export async function waitForTaobaoMtop(client: CDP.Client): Promise<void> {
  const deadline = Date.now() + 20_000;
  do {
    try {
      const { result } = await client.Runtime.evaluate({
        expression: `${taobaoVerificationLocation} ? 'verification' :
          location.origin === 'https://www.taobao.com' && typeof window.lib?.mtop?.request === 'function'`,
        returnByValue: true,
      });
      if (result.value === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (result.value === true) return;
    } catch (error) {
      if (isPlatformVerification(error)) throw error;
      // Redirect or initial document is still loading.
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (Date.now() < deadline);
  throw new CdpPageError('AUTH_UNVERIFIED');
}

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

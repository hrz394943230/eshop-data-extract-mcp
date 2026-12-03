import { nativeClientReadyExpression } from './native-client.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { evaluateUntilVerification, type PageDefinition, type PageIdentity } from './page-session.js';
import { taobaoPageDefinition, taobaoVerificationRet } from './taobao-page.js';

export const taobaoLiveOrigin = 'https://liveplatform.taobao.com';
export const taobaoLiveEntry = `${taobaoLiveOrigin}/restful/index/live/data/`;
const identityApi = 'mtop.user.getUserSimple';
const menuApi = 'mtop.taobao.tblive.portal.menu.user.list';
export const taobaoLiveCookieUrls = [identityApi, menuApi]
  .map(api => `https://h5api.m.taobao.com/h5/${api.toLowerCase()}/1.0/`);

export const taobaoLiveIdentityExpression = String.raw`(async () => {
  const origin = ${JSON.stringify(taobaoLiveOrigin)};
  const route = location.href;
  const mtop = window.lib?.mtop;
  const fail = failure => ({ failure });
  function localFailure() {
    if (readSignal.aborted) return readSignal.reason === 'PLATFORM_VERIFICATION' ? 'PLATFORM_VERIFICATION' : 'AUTH_UNVERIFIED';
    if (${browserHasVerificationNotice}) return stopForVerification();
    if (location.origin !== origin || location.href !== route) return 'PAGE_CHANGED';
    if (window.lib?.mtop !== mtop) return 'AUTH_UNVERIFIED';
  }
  if (location.origin !== origin || typeof mtop?.request !== 'function') return fail('AUTH_UNVERIFIED');
  async function read(api) {
    let failure = localFailure();
    if (failure) return fail(failure);
    let response;
    try { response = await mtop.request({ api, v: '1.0', data: {}, type: 'GET', dataType: 'jsonp', timeout: 4000 }); }
    catch (error) { response = error; }
    failure = localFailure();
    if (failure) return fail(failure);
    const codes = Array.isArray(response?.ret) ? response.ret.map(value => String(value).split('::', 1)[0]) : [];
    if (codes.some(code => ${taobaoVerificationRet}.test(code))) return fail(stopForVerification());
    if (codes.some(code => /SESSION_EXPIRED|SID_INVALID|FAIL_SYS_AUTH/.test(code))) return fail('AUTH_EXPIRED');
    if (codes.some(code => /PERMISSION|FORBIDDEN|ACCESS_DENIED/.test(code))) return fail('PERMISSION_DENIED');
    if (!codes.includes('SUCCESS') || !response.data || typeof response.data !== 'object') return fail('AUTH_UNVERIFIED');
    return { data: response.data };
  }
  function account(data) {
    const raw = data?.userNumId;
    const id = typeof raw === 'string' ? raw : Number.isSafeInteger(raw) ? String(raw) : '';
    return /^[1-9]\d{0,31}$/.test(id) ? id : null;
  }
  const before = await read(${JSON.stringify(identityApi)});
  if (before.failure) return before;
  const accountId = account(before.data);
  if (!accountId) return fail('AUTH_UNVERIFIED');
  // The live destination must accept the session as well. An empty menu is
  // valid authentication evidence; no menu item or business permission is required.
  const menu = await read(${JSON.stringify(menuApi)});
  if (menu.failure) return menu;
  if (!Array.isArray(menu.data.result)) return fail('AUTH_UNVERIFIED');
  const after = await read(${JSON.stringify(identityApi)});
  if (after.failure) return after;
  const finalId = account(after.data);
  if (!finalId) return fail('AUTH_UNVERIFIED');
  if (finalId !== accountId) return fail('IDENTITY_MISMATCH');
  return { accountId };
})()`;

export function taobaoLivePageDefinition(base: PageDefinition): PageDefinition {
  return {
    ...base,
    classify(url) {
      if (taobaoPageDefinition.classify(url) === 'verification') return 'verification';
      if (url.origin !== taobaoLiveOrigin || url.username || url.password) return;
      if (['/restful/index/live/data', '/restful/index/live/data/'].includes(url.pathname)) return 'supported';
      return base.classify(url) === 'verification' ? 'verification' : undefined;
    },
    async prepare(page) {
      const ready = nativeClientReadyExpression(taobaoLiveOrigin, "typeof window.lib?.mtop?.request === 'function'");
      if (await evaluateUntilVerification(page, ready, 'main', 128) !== true) throw new CdpPageError('AUTH_UNVERIFIED');
    },
    async identify(page) {
      const result = await evaluateUntilVerification(page, taobaoLiveIdentityExpression, 'main', 1024) as
        PageIdentity | { failure: CdpPageError['code'] } | null;
      if (!result) throw new CdpPageError('AUTH_UNVERIFIED');
      if ('failure' in result) throw new CdpPageError(result.failure);
      return result;
    },
  };
}

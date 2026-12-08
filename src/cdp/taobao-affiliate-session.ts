import { browserHasVerificationNotice, CdpPageError, verificationNoticePattern } from './page-errors.js';
import { evaluateUntilVerification, type PageDefinition, type PageIdentity } from './page-session.js';

export const affiliateUserPath = '/openapi/param2/1/gateway.unionpub/union.userLoginInfo.get';
export const affiliateDestinations = {
  taobao_affiliate_merchant: { origin: 'https://ad.alimama.com', site: 'adv', contextIdentity: 'shopKeeperId',
    entry: 'https://ad.alimama.com/index.htm', context: '/cps/shopkeeper/loginMessage.json' },
  taobao_affiliate_partner: { origin: 'https://pub.alimama.com', site: 'pub', contextIdentity: 'memberid',
    entry: 'https://pub.alimama.com/', context: '/common/getUnionPubContextInfo.json' },
} as const;
export type AffiliatePlatform = keyof typeof affiliateDestinations;

export function affiliateCookieUrls(platform: AffiliatePlatform): string[] {
  const { origin, context } = affiliateDestinations[platform];
  return [affiliateUserPath, context].map(path => origin + path);
}

export function affiliateIdentityExpression(platform: AffiliatePlatform): string {
  const { origin, site, context, contextIdentity } = affiliateDestinations[platform];
  return String.raw`(async () => {
    const origin = ${JSON.stringify(origin)}, route = location.href;
    const fail = failure => ({ failure });
    const signal = readSignalWithDeadline(AbortSignal.timeout(11000));
    function localFailure() {
      if (signal.aborted) return signal.reason === 'PLATFORM_VERIFICATION' ? 'PLATFORM_VERIFICATION' : 'AUTH_UNVERIFIED';
      if (${browserHasVerificationNotice}) return stopForVerification();
      if (location.origin !== origin || location.href !== route) return 'PAGE_CHANGED';
    }
    async function read(path) {
      let failure = localFailure();
      if (failure) return fail(failure);
      let response, body, text, plainVerification = false;
      try {
        response = await fetch(new URL(path, origin), { method: 'GET', credentials: 'same-origin', cache: 'no-store',
          redirect: 'manual', signal, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
        text = await response.text();
        if (text.length > 300000) return fail('PAGE_RESULT_TOO_LARGE');
        body = JSON.parse(text, (key, value, context) => ['memberId', ${JSON.stringify(contextIdentity)}].includes(key) && typeof value === 'number'
          ? context?.source ?? (Number.isSafeInteger(value) ? String(value) : null) : value);
      } catch {
        plainVerification = typeof text === 'string' && /<html|<!doctype|<form/i.test(text) &&
          /USER_VALIDATE|RGV|CAPTCHA|_____tmd_____|安全验证|人机验证|滑块验证/.test(text);
      }
      failure = localFailure();
      if (failure) return fail(failure);
      const codes = [body?.msgCode, body?.info?.code, body?.info?.errorCode].filter(value => typeof value === 'string').join(' ');
      if (plainVerification || /USER_VALIDATE|RGV|CAPTCHA|VERIFY/.test(codes) ||
          [body?.msgInfo, body?.info?.message, body?.message].some(value => typeof value === 'string' &&
            ${verificationNoticePattern}.test(value))) return fail(stopForVerification());
      if (response?.status === 401 || /SESSION_EXPIRED|SID_INVALID|NO_LOGIN|NOT_LOGIN/.test(codes)) return fail('AUTH_EXPIRED');
      if (response?.status === 403 || /USER_FORBIDDEN_SUB_LOGIN|PERMISSION|FORBIDDEN|ACCESS_DENIED/.test(codes)) return fail('PERMISSION_DENIED');
      if (response?.type === 'opaqueredirect') return fail(stopForReadRedirect());
      if (!response?.ok || !body || typeof body !== 'object') return fail('AUTH_UNVERIFIED');
      return { body };
    }
    function identity(body) {
      if (body.success !== true || !body.model || typeof body.model !== 'object') return fail('AUTH_UNVERIFIED');
      const user = body.model;
      if (user.tbLogin === false) return fail('AUTH_EXPIRED');
      if (user.tbLogin !== true || user.pseudoLogin === true) return fail('AUTH_UNVERIFIED');
      if (user.site !== ${JSON.stringify(site)}) return fail('IDENTITY_MISMATCH');
      const id = user.memberId;
      if (typeof id !== 'string' || !/^[1-9]\d{0,31}$/.test(id)) return fail('AUTH_UNVERIFIED');
      // Official login UI treats authorized:false as an admission restriction.
      // A recognized Taobao account is not evidence that this destination is ready.
      if (user.authorizationInfo?.authorized === false) return fail('PERMISSION_DENIED');
      if (user.authorizationInfo?.authorized !== undefined && user.authorizationInfo.authorized !== true) return fail('AUTH_UNVERIFIED');
      return { accountId: id };
    }
    const first = await read(${JSON.stringify(affiliateUserPath)});
    if (first.failure) return first;
    const before = identity(first.body);
    if (before.failure) return before;
    const destination = await read(${JSON.stringify(context)});
    if (destination.failure) return destination;
    const current = destination.body;
    const data = current.data;
    const contextId = data?.[${JSON.stringify(contextIdentity)}];
    const hasContextIdentity = typeof contextId === 'string' && /^[1-9]\d{0,31}$/.test(contextId);
    const contextVerified = data?.noLogin === false ||
      (data?.noLogin === undefined && hasContextIdentity);
    if (current.info?.ok !== true || !contextVerified) return fail('AUTH_UNVERIFIED');
    const last = await read(${JSON.stringify(affiliateUserPath)});
    if (last.failure) return last;
    const after = identity(last.body);
    if (after.failure) return after;
    if (before.accountId !== after.accountId) return fail('IDENTITY_MISMATCH');
    return before;
  })()`;
}

export function taobaoAffiliatePageDefinition(base: PageDefinition, platform: AffiliatePlatform): PageDefinition {
  return { ...base, async identify(page) {
    const result = await evaluateUntilVerification(page, affiliateIdentityExpression(platform), 'main', 1024) as
      PageIdentity | { failure: CdpPageError['code'] } | null;
    if (!result) throw new CdpPageError('AUTH_UNVERIFIED');
    if ('failure' in result) throw new CdpPageError(result.failure);
    return result;
  } };
}

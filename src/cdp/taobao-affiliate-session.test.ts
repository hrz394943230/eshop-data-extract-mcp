import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { affiliateDestinations, affiliateIdentityExpression, affiliateUserPath, type AffiliatePlatform } from './taobao-affiliate-session.js';

function fixture(platform: AffiliatePlatform = 'taobao_affiliate_merchant') {
  const destination = affiliateDestinations[platform];
  const user = { success: true, model: { tbLogin: true, pseudoLogin: false, subTbLogin: false,
    memberId: '9007199254740993', site: destination.site, authorizationInfo: { authorized: true } } };
  const current = { info: { ok: true }, data: { noLogin: false } };
  const fetch = vi.fn(async (url: URL) => ({ ok: true, status: 200, type: 'basic',
    text: async () => JSON.stringify(url.pathname === affiliateUserPath ? user : current) }));
  const context = { fetch, URL, AbortSignal, window: {}, location: new URL(destination.entry),
    document: { querySelectorAll: () => [] }, readSignalWithDeadline: (signal: AbortSignal) => signal,
    stopForVerification: () => 'PLATFORM_VERIFICATION', stopForReadRedirect: () => 'AUTH_UNVERIFIED' };
  return { user, current, fetch, context, read: () => runInNewContext(affiliateIdentityExpression(platform), context) };
}

it.each(['taobao_affiliate_merchant', 'taobao_affiliate_partner'] as const)(
  '%s requires its own site identity and destination session', async platform => {
    const { user, current, fetch, read } = fixture(platform);
    expect(await read()).toEqual({ accountId: user.model.memberId });
    expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual([
      affiliateUserPath, affiliateDestinations[platform].context, affiliateUserPath,
    ]);
    current.data.noLogin = true;
    expect(await read()).toEqual({ failure: 'AUTH_UNVERIFIED' });
  },
);

it.each(['taobao_affiliate_merchant', 'taobao_affiliate_partner'] as const)(
  '%s accepts its official context identity when noLogin is absent', async platform => {
    const { user, fetch, read } = fixture(platform);
    const destination = affiliateDestinations[platform];
    let data: Record<string, unknown> = { [destination.contextIdentity]: '123' };
    fetch.mockImplementation(async url => ({
      ok: true, status: 200, type: 'basic',
      text: async () => JSON.stringify(url.pathname === affiliateUserPath ? user : { info: { ok: true }, data }),
    }));
    expect(await read()).toEqual({ accountId: user.model.memberId });
    data.noLogin = true;
    expect(await read()).toEqual({ failure: 'AUTH_UNVERIFIED' });
    data = {};
    expect(await read()).toEqual({ failure: 'AUTH_UNVERIFIED' });
  },
);

it('separates recognized but unauthorized accounts from expired authentication', async () => {
  const { user, read, fetch } = fixture();
  user.model.subTbLogin = true;
  user.model.authorizationInfo.authorized = false;
  expect(await read()).toEqual({ failure: 'PERMISSION_DENIED' });
  expect(fetch).toHaveBeenCalledTimes(1);
  user.model.tbLogin = false;
  expect(await read()).toEqual({ failure: 'AUTH_EXPIRED' });
});

it('rejects the wrong destination site, pseudologin and a switch during context verification', async () => {
  const { user, current, fetch, read } = fixture();
  user.model.site = 'pub' as 'adv';
  expect(await read()).toEqual({ failure: 'IDENTITY_MISMATCH' });
  user.model.site = 'adv'; user.model.pseudoLogin = true;
  expect(await read()).toEqual({ failure: 'AUTH_UNVERIFIED' });
  user.model.pseudoLogin = false;
  fetch.mockImplementation(async url => {
    if (url.pathname !== affiliateUserPath) user.model.memberId = '9007199254740995';
    return { ok: true, status: 200, type: 'basic', text: async () => JSON.stringify(url.pathname === affiliateUserPath ? user : current) };
  });
  expect(await read()).toEqual({ failure: 'IDENTITY_MISMATCH' });
});

it.each([[401, 'AUTH_EXPIRED'], [403, 'PERMISSION_DENIED']] as const)(
  'classifies HTTP %s without requiring a valid JSON body', async (status, failure) => {
    const { fetch, read } = fixture();
    fetch.mockResolvedValue({ status, ok: false, type: 'basic', text: async () => '' });
    expect(await read()).toEqual({ failure });
  },
);

it('rejects route drift before returning identity and does not expose raw payloads', async () => {
  const { fetch, context, read } = fixture();
  fetch.mockImplementation(async () => {
    context.location.pathname = '/other';
    return { ok: true, status: 200, type: 'basic', text: async () => '{"secret":"fixture-private"}' };
  });
  expect(await read()).toEqual({ failure: 'PAGE_CHANGED' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('preserves verification challenges returned as HTML instead of reporting an expired login', async () => {
  const { fetch, read } = fixture();
  fetch.mockResolvedValue({ status: 403, ok: false, type: 'basic',
    text: async () => '<!doctype html><form>请完成安全验证</form>' });
  expect(await read()).toEqual({ failure: 'PLATFORM_VERIFICATION' });
});

import { expect, it } from 'vitest';
import { affiliateCookieUrls } from './taobao-affiliate-session.js';
import { taobaoLiveCookieUrls } from './taobao-live-session.js';
import { assertSessionCookieScope } from './session-cookie-scope.js';

it.each([
  ['live', taobaoLiveCookieUrls],
  ['affiliate merchant', affiliateCookieUrls('taobao_affiliate_merchant')],
  ['affiliate partner', affiliateCookieUrls('taobao_affiliate_partner')],
] as const)('%s rejects path or domain overrides but accepts rotation and unrelated scopes', (_name, urls) => {
  const [identity, destination] = urls.map(value => new URL(value));
  const cookie = { name: 'session', value: 'account-a', domain: identity.hostname, path: '/', expires: -1 };
  const check = (cookies: typeof cookie[]) => assertSessionCookieScope(cookies, identity, [destination]);
  for (const path of [identity.pathname, destination.pathname]) {
    expect(() => check([cookie, { ...cookie, path, value: 'account-b' }]))
      .toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
  }
  expect(() => check([{ ...cookie, path: identity.pathname },
    { ...cookie, path: destination.pathname, value: 'account-b' }]))
    .toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
  expect(() => check([cookie, { ...cookie, domain: '.' + identity.hostname, value: 'account-b' }]))
    .toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
  for (const value of ['account-a', 'rotated-value']) {
    expect(() => check([{ ...cookie, value }, { ...cookie, value, path: destination.pathname },
      { ...cookie, value: 'irrelevant', path: destination.pathname + 'suffix' },
      { ...cookie, value: 'irrelevant', domain: 'unrelated.example' }])).not.toThrow();
  }
});

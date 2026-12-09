import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { sycmSessionDefinition, sycmSessionIdentityExpression, sycmSessionReadyExpression } from './sycm-session.js';
import { sycmNativeFunctions } from './sycm-native.js';

const { verify } = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock('./taobao-page.js', () => ({ taobaoPageDefinition: { identify: verify }, taobaoVerificationRet: /USER_VALIDATE|RGV|CAPTCHA/ }));

function state() {
  const context = { setTimeout, clearTimeout, location: { origin: 'https://sycm.taobao.com' }, window: {
    globalSycm: { Appoint: { loginUserName: 'seller', runAsShopId: '9007199254740993', loginUserId: '12', runAsUserId: '34' } },
    metaCacheData: { loginUserId: '12', runAsUserId: '34' },
  } };
  const model = context.window.globalSycm.Appoint;
  return { ...context, window: { ...context.window, globalSycm: { Appoint: { ...model,
    get(names: string[]): Record<string, unknown> | Promise<Record<string, unknown>> {
      return Object.fromEntries(names.map(name => [name, this[name as keyof typeof model]]));
    },
  } } } };
}

it('waits for both native clients without interpreting readiness as authentication', async () => {
  const window: Record<string, unknown> = {};
  const context = { window, location: new URL('https://sycm.taobao.com/portal/home.htm'), setTimeout, clearTimeout };
  let settled = false;
  const pending = runInNewContext(sycmSessionReadyExpression, context).then((ready: boolean) => { settled = true; return ready; });
  window.globalSycm = { Appoint: { get: () => ({}) } };
  await new Promise(resolve => setTimeout(resolve, 120));
  expect(settled).toBe(false);
  window.lib = { mtop: { request: () => ({}) } };
  expect(await pending).toBe(true);
  // Client presence does not bypass the existing identity and business checks.
  expect(await runInNewContext(sycmSessionIdentityExpression, context)).toEqual({ state: 'unverified' });
});

it.each(['abort', 'origin'] as const)('stops native readiness waiting on %s', async reason => {
  const controller = new AbortController();
  const location = new URL('https://sycm.taobao.com/portal/home.htm');
  const pending = runInNewContext(sycmSessionReadyExpression,
    { window: {}, location, readSignal: controller.signal, setTimeout, clearTimeout });
  if (reason === 'abort') controller.abort();
  else location.hostname = 'login.taobao.com';
  expect(await pending).toBe(false);
});

it('reads the native session bootstrap without any DOM or rounded numeric identifiers', async () => {
  const context = state();
  expect(await runInNewContext(sycmSessionIdentityExpression, context)).toEqual({ state: 'ok', accountId: 'seller', storeId: '9007199254740993' });
  context.window.metaCacheData.runAsUserId = 'different';
  expect(await runInNewContext(sycmSessionIdentityExpression, context)).toEqual({ state: 'unverified' });
});

it('awaits the official accessor readiness and never substitutes direct object properties', async () => {
  const context = state();
  const model = context.window.globalSycm.Appoint;
  let ready!: (value: Record<string, unknown>) => void;
  const bootstrap = new Promise<Record<string, unknown>>(resolve => { ready = resolve; });
  const get = vi.spyOn(model, 'get').mockReturnValue(bootstrap);
  const pending = runInNewContext(sycmSessionIdentityExpression, context);
  expect(get).toHaveBeenCalledWith(['loginUserName', 'runAsShopId', 'loginUserId', 'runAsUserId']);
  ready({ loginUserName: 'seller', runAsShopId: '9007199254740993', loginUserId: '12', runAsUserId: '34' });
  expect(await pending).toEqual({ state: 'ok', accountId: 'seller', storeId: '9007199254740993' });
  get.mockReturnValue({ loginUserName: 'seller', runAsShopId: Number.MAX_SAFE_INTEGER + 1, loginUserId: '12', runAsUserId: '34' });
  expect(await runInNewContext(sycmSessionIdentityExpression, context)).toEqual({ state: 'unverified' });
  Object.assign(model, { get: undefined });
  expect(await runInNewContext(sycmSessionIdentityExpression, context)).toEqual({ state: 'unverified' });
});

it('verifies the official login and detects a business identity change around it', async () => {
  const context = state();
  const page = { evaluate: async () => runInNewContext(sycmSessionIdentityExpression, context), readCookies: async () => [] };
  const definition = sycmSessionDefinition({ classify: () => 'supported', identify: async () => ({ accountId: 'unused' }) });
  verify.mockResolvedValue({ accountId: 'seller' });
  expect(await definition.identify(page)).toEqual({ accountId: 'seller', storeId: '9007199254740993' });
  verify.mockImplementationOnce(async () => {
    context.window.globalSycm.Appoint.runAsShopId = '43';
    return { accountId: 'seller' };
  });
  await expect(definition.identify(page)).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
});

it.each(['verification', 'route'] as const)('stops before fetching when %s changes during native identity readiness', async change => {
  const stateValue = state();
  let complete!: (value: Record<string, unknown>) => void;
  vi.spyOn(stateValue.window.globalSycm.Appoint, 'get').mockReturnValue(new Promise(resolve => { complete = resolve; }));
  let verifying = false;
  const notice = { getClientRects: () => [{ width: 100, height: 100 }], closest: () => null,
    matches: () => true, parentElement: null };
  const fetch = vi.fn();
  const location = new URL('https://sycm.taobao.com/portal/home.htm');
  Object.assign(stateValue.window.metaCacheData, { legalityToken: 'fixture-native-token' });
  const context = { ...stateValue, location, URL, URLSearchParams, AbortSignal, fetch,
    document: { querySelectorAll: () => verifying ? [notice] : [] },
    getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }) };
  const pending = runInNewContext(`(async () => { ${sycmNativeFunctions('seller', '9007199254740993')}
    return read('/portal/live/new/index/overview/v3.json', {}); })()`, context);
  if (change === 'verification') verifying = true;
  else location.pathname = '/cc/item/view';
  complete({ loginUserName: 'seller', runAsShopId: '9007199254740993', loginUserId: '12', runAsUserId: '34' });
  expect(await pending).toEqual({ failure: change === 'verification' ? 'PLATFORM_VERIFICATION' : 'PAGE_CHANGED' });
  expect(fetch).not.toHaveBeenCalled();
});

it('stops before fetching when a punish frame explicitly denies the environment', async () => {
  const stateValue = state();
  Object.assign(stateValue.window.metaCacheData, { legalityToken: 'fixture-native-token' });
  const frame = { tagName: 'IFRAME', getAttribute: () => 'https://bixi.alicdn.com/punish?action=deny',
    getClientRects: () => [{ width: 100, height: 100 }], closest: () => null, parentElement: null };
  const fetch = vi.fn();
  const context = { ...stateValue, location: new URL('https://sycm.taobao.com/portal/home.htm'), URL, URLSearchParams,
    AbortSignal, fetch,
    document: { querySelectorAll: (selector: string) => selector.includes('action=deny') ? [frame] : [] },
    getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }) };
  expect(await runInNewContext(`(async () => { ${sycmNativeFunctions('seller', '9007199254740993')}
    return read('/portal/live/new/index/overview/v3.json', {}); })()`, context))
    .toEqual({ failure: 'PLATFORM_RISK_CONTROL' });
  expect(fetch).not.toHaveBeenCalled();
});

it('classifies an explicit deny payload as risk control rather than a solvable challenge', async () => {
  const stateValue = state();
  Object.assign(stateValue.window.metaCacheData, { legalityToken: 'fixture-native-token' });
  const encoder = new TextEncoder();
  let sent = false;
  const body = { getReader: () => ({ read: async () => sent ? { done: true } : (sent = true, { done: false,
    value: encoder.encode('{"code":0,"msg":"blocked action=deny by risk control"}') }) }) };
  const context = { ...stateValue, location: new URL('https://sycm.taobao.com/portal/home.htm'), URL, URLSearchParams,
    AbortSignal, AbortController, TextDecoder, TextEncoder, fetch: vi.fn(async () => ({ type: 'basic', status: 200, ok: true, body })),
    document: { querySelectorAll: () => [] }, getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }) };
  expect(await runInNewContext(`(async () => { ${sycmNativeFunctions('seller', '9007199254740993')}
    return read('/portal/live/new/index/overview/v3.json', {}); })()`, context))
    .toEqual({ failure: 'PLATFORM_RISK_CONTROL' });
});

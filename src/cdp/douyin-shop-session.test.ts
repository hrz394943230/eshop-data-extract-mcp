import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { assertFxgCookieScope, fxgHomeUrl, fxgAftersaleSurface, fxgInventorySurface, fxgShopPageDefinition, readFxgReport } from './douyin-shop-session.js';

const identity = { accountId: '900719925474099302', storeId: '900719925474099301' };
function fixture() {
  const location = new URL(fxgHomeUrl);
  const state = { profileCode: 0, reportCode: 0, menuStatus: 2, accountId: identity.accountId,
    menuEntries: undefined as Array<Record<string, unknown>> | undefined,
    profilePending: undefined as Promise<void> | undefined, onMenu: () => {} };
  const paths: string[] = [];
  const fetch = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), location.origin);
    paths.push(url.pathname);
    let payload: unknown;
    if (url.pathname === '/common/index/index') {
      await state.profilePending;
      payload = { code: state.profileCode, data: { id: identity.storeId, sub_toutiao_id: state.accountId,
        token: 'fixture-request-token' } };
    } else if (url.pathname === '/byteshop/menu/list/v2') {
      expect(url.searchParams.get('__token')).toBe('fixture-request-token');
      state.onMenu();
      payload = { code: 0, data: { menu_list: state.menuEntries ?? [{ children: [{ url: fxgInventorySurface.paths[1], status: state.menuStatus }] }] } };
    } else if (url.pathname === '/stock/index/list_new') {
      expect(url.searchParams.get('__token')).toBe('fixture-request-token');
      payload = { code: state.reportCode, data: [] };
    } else throw Error('Unexpected API');
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  });
  const document = { querySelectorAll: vi.fn(() => []) };
  const page = { evaluate: async (expression: string) => runInNewContext(expression, { location, URL, fetch, document }),
    readCookies: vi.fn(async () => []) };
  const definition = fxgShopPageDefinition({ classify: () => 'supported', identify: async () => { throw Error('DOM fallback'); } });
  const read = () => readFxgReport(page, fxgInventorySurface, identity,
    `const result = await readReport('/stock/index/list_new'); return statusOnly(result);`, 1000);
  return { state, paths, page, definition, read, location };
}

it.each([2, 6])('keeps authentication valid when inventory permission is %s', async status => {
  const f = fixture(); f.state.menuStatus = status;
  expect(await f.definition.identify(f.page)).toEqual(identity);
  await expect(f.read()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  expect(await f.definition.identify(f.page)).toEqual(identity);
  expect(f.paths).not.toContain('/stock/index/list_new');
});

it('reads from the home API context with fresh identity and native request token', async () => {
  const f = fixture(); f.state.menuStatus = 1;
  expect(await f.read()).toMatchObject({ status: '0' });
  expect(f.paths).toEqual(['/common/index/index', '/byteshop/menu/list/v2', '/stock/index/list_new']);
  expect(f.page.readCookies).not.toHaveBeenCalled();
});

it.each([[10005, 'AUTH_EXPIRED'], [10008, 'AUTH_EXPIRED'], [600000901, 'AUTH_EXPIRED'],
  [10010, 'AUTH_UNVERIFIED'], [600000902, 'AUTH_UNVERIFIED'], [-5000, 'PAGE_READ_FAILED']] as const)(
  'classifies official response %s independently from permission', async (code, expected) => {
    const f = fixture(); f.state.profileCode = code;
    await expect(f.definition.identify(f.page)).rejects.toMatchObject({ code: expected });
    expect(f.paths).toEqual(['/common/index/index']);
  });

it('does not interpret a report token failure as an expired identity', async () => {
  const f = fixture(); f.state.menuStatus = 1; f.state.reportCode = 10010;
  await expect(f.read()).rejects.toMatchObject({ code: 'AUTH_UNVERIFIED' });
  expect(await f.definition.identify(f.page)).toEqual(identity);
});

it('rejects a switched account before requesting permissions or inventory', async () => {
  const f = fixture(); f.state.accountId = '42';
  await expect(f.read()).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
  expect(f.paths).toEqual(['/common/index/index']);
});

it('stops when navigation happens during a permission response', async () => {
  const f = fixture(); f.state.menuStatus = 1;
  f.state.onMenu = () => { f.location.pathname = '/ffa/other'; };
  await expect(f.read()).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
  expect(f.paths).not.toContain('/stock/index/list_new');
});

it('uses endpoint authorization when inventory has no menu match, without borrowing another feature permission', async () => {
  const f = fixture(); f.state.menuEntries = [{ url: fxgAftersaleSurface.paths[0], status: 2 }];
  f.state.reportCode = -5000;
  await expect(f.read()).rejects.toMatchObject({ code: 'PAGE_READ_FAILED' });
  expect(f.paths).toContain('/stock/index/list_new');
});

it('does not guess permission when old and new inventory paths disagree', async () => {
  const f = fixture();
  f.state.menuEntries = fxgInventorySurface.paths.map((url, i) => ({ url, status: i ? 2 : 1 }));
  await expect(f.read()).rejects.toMatchObject({ code: 'AUTH_UNVERIFIED' });
  expect(f.paths).not.toContain('/stock/index/list_new');
});

it('checks aftersale permission independently from inventory permission', async () => {
  const f = fixture();
  f.state.menuEntries = [{ url: fxgInventorySurface.paths[0], status: 1 },
    { url: fxgAftersaleSurface.paths[1], status: 6 }];
  await expect(readFxgReport(f.page, fxgAftersaleSurface, identity,
    `throw Error('No aftersale request should run');`, 1000)).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  expect(await f.definition.identify(f.page)).toEqual(identity);
});

it('allows native cookie rotation, new names and same-value paths within independent snapshots', () => {
  for (const value of ['before-rotation', 'after-rotation']) {
    const cookie = { name: 'sessionid', value, domain: '.jinritemai.com', path: '/', expires: -1 };
    expect(() => assertFxgCookieScope([cookie, { ...cookie, path: '/stock/' },
      { ...cookie, name: 'stock-specific', value: 'new-cookie', path: '/stock/' }], new URL(fxgHomeUrl))).not.toThrow();
  }
});

it('rejects conflicting identity cookies in a single snapshot, including a path override', () => {
  const cookie = { name: 'sessionid', value: 'account-a', domain: '.jinritemai.com', path: '/', expires: -1 };
  for (const path of ['/stock/', '/common/index/']) {
    expect(() => assertFxgCookieScope([cookie, { ...cookie, value: 'account-b', path }], new URL(fxgHomeUrl)))
      .toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
  }
  expect(() => assertFxgCookieScope([cookie, { ...cookie, value: 'other-origin', domain: 'pigeon.jinritemai.com' }],
    new URL(fxgHomeUrl))).not.toThrow();
});

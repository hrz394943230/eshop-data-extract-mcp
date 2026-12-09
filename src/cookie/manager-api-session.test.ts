import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StoredCookie } from './types.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';

const mocks = vi.hoisted(() => ({ managed: vi.fn(), authorized: vi.fn(), scope: vi.fn(), platform: vi.fn() }));
vi.mock('../cdp/page-session.js', () => ({ readManagedSessionPage: mocks.managed,
  readAuthorizedPage: mocks.authorized, resolvePlatformTab: vi.fn() }));
vi.mock('./platform-registry.js', () => ({ getPlatform: mocks.platform, PLATFORMS: [] }));
vi.mock('./platforms/merchant-report.js', () => ({ readMerchantCookieScope: mocks.scope,
  requireMerchantCookieScope: vi.fn(), isSycmReportCredential: vi.fn() }));

const fxg = 'https://fxg.jinritemai.com';
const feige = 'https://im.jinritemai.com';
const definition = { classify: (url: URL) => [fxg, feige].includes(url.origin) ? 'supported' : undefined,
  identify: vi.fn() };
let directory: string;
let manager: typeof import('./manager.js');
const snapshot = (accountId: string, pageOrigin: string, updatedAt: string): StoredCookie => ({
  platformId: 'douyin_shop', accountId, storeId: 'shop-1', pageOrigin, updatedAt,
  authSource: 'merchant_platform_login', cookies: [{ name: 'session', value: 'private-value', domain: new URL(pageOrigin).hostname, path: '/', expires: -1 }],
  cookieString: 'session=private-value', csrfId: '', tokens: {},
});

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-api-session-test-'));
  vi.doMock('../config.js', () => ({ DATA_DIR: directory, CDP_PORT: 9222, REQUEST_TIMEOUT: 1000 }));
  mocks.platform.mockReturnValue({ id: 'douyin_shop', merchantPage: definition,
    apiEntryUrls: [`${fxg}/report`, `${feige}/report`] });
  mocks.managed.mockImplementation(async (_definition, _url, identity, read) => read({}, 'internal-target', identity));
  manager = await import('./manager.js');
});
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

it('selects independently registered identity namespaces by the requested API surface', async () => {
  await manager.saveCookie(snapshot('fxg-user', fxg, '2026-12-01T00:00:00Z'));
  await manager.saveCookie(snapshot('feige-agent', feige, '2026-12-02T00:00:00Z'));
  for (const [origin, expected] of [[fxg, 'fxg-user'], [feige, 'feige-agent']]) {
    expect(await manager.withPlatformApiSession('douyin_shop', definition, undefined,
      async (_page, _tab, identity) => identity.accountId, url => url.origin === origin)).toBe(expected);
    expect(mocks.managed.mock.lastCall?.[1].origin).toBe(origin);
  }
});

it('keeps internal credential validation separate from business result sanitization', async () => {
  const stored = snapshot('fxg-user', fxg, '2026-12-01T00:00:00Z');
  await manager.saveCookie(stored);
  mocks.scope.mockResolvedValue({ ...stored, cookieString: 'session=rotated',
    cookies: [{ ...stored.cookies[0], value: 'rotated' }] });
  expect(await manager.getValidCookie('douyin_shop')).toMatchObject({ accountId: 'fxg-user', cookieString: 'session=rotated' });
  expect(await manager.withRegisteredMerchantSession('douyin_shop', undefined, async () => ({ total: 3 }))).toEqual({ total: 3 });
  await expect(manager.withRegisteredMerchantSession('douyin_shop', undefined, async () => ({ cookieString: 'private-value' })))
    .rejects.toMatchObject({ code: 'PAGE_READ_FAILED' });
});

it('preserves a recorded business permission denial when no snapshot exists', async () => {
  const { recordPlatformPermissionDenied } = await import('./platform-status.js');
  await recordPlatformPermissionDenied('douyin_shop', { accountId: 'fxg-user' });
  await expect(manager.withPlatformApiSession('douyin_shop', definition, undefined, async () => 'report'))
    .rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  await expect(manager.withRegisteredMerchantSession('douyin_shop', undefined, async () => ({ total: 3 })))
    .rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  expect(mocks.managed).not.toHaveBeenCalled();
});

it('does not borrow a registration from another surface', async () => {
  await manager.saveCookie(snapshot('feige-agent', feige, '2026-12-02T00:00:00Z'));
  await expect(manager.withPlatformApiSession('douyin_shop', definition, undefined,
    async () => 'report', url => url.origin === fxg)).rejects.toMatchObject({ code: 'SESSION_REQUIRED' });
  expect(mocks.managed).not.toHaveBeenCalled();
});

it('continues redacting registered credentials after native cookie rotation without restoring them', async () => {
  const stored = snapshot('fxg-user', fxg, '2026-12-01T00:00:00Z');
  await manager.saveCookie(stored);
  mocks.scope.mockResolvedValue({ ...stored, cookieString: 'session=rotated-secret',
    cookies: [{ ...stored.cookies[0], value: 'rotated-secret' }] });
  const result = await manager.withRegisteredMerchantSession('douyin_shop', undefined, async (_page, _tab, _identity, current) => {
    expect(current.cookieString).toBe('session=rotated-secret');
    expect(current.cookies.map(cookie => cookie.value)).toEqual(['rotated-secret']);
    const clean = createReportSanitizer(current.redactionCookies);
    return { previousLabel: clean.text('private-value'), currentLabel: clean.text('rotated-secret') };
  });
  expect(JSON.stringify(result)).not.toContain('private-value');
  expect(JSON.stringify(result)).not.toContain('rotated-secret');
});

it('binds the execution route to the registered identity and rejects an adapter origin change', async () => {
  await manager.saveCookie(snapshot('fxg-user', fxg, '2026-12-01T00:00:00Z'));
  const platform = mocks.platform();
  platform.apiEntryForIdentity = (entry: URL, identity: { accountId: string }) => {
    entry.searchParams.set('aavid', identity.accountId);
    return entry;
  };
  await manager.withPlatformApiSession('douyin_shop', definition, undefined, async () => true);
  expect(mocks.managed.mock.lastCall?.[1].searchParams.get('aavid')).toBe('fxg-user');
  platform.apiEntryForIdentity = () => new URL(`${feige}/report`);
  await expect(manager.withPlatformApiSession('douyin_shop', definition, undefined, async () => true))
    .rejects.toMatchObject({ code: 'PAGE_UNSUPPORTED' });
  expect(mocks.managed).toHaveBeenCalledTimes(1);
});

it('uses the verified selected identity for an internal explicit target override', async () => {
  await manager.saveCookie(snapshot('fxg-user', fxg, '2026-12-01T00:00:00Z'));
  await manager.saveCookie(snapshot('feige-agent', feige, '2026-12-02T00:00:00Z'));
  mocks.authorized.mockImplementation(async (_definition, _selection, read) => read(
    { evaluate: async () => fxg }, 'selected-target', { accountId: 'fxg-user', storeId: 'shop-1' }));
  expect(await manager.withPlatformApiSession('douyin_shop', definition, 'selected-target',
    async (_page, _target, identity) => identity.accountId)).toBe('fxg-user');
});

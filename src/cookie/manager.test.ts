import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// 在 import 被测模块前，先 mock 依赖
vi.mock('./cdp.js', () => ({
  isCdpAvailable: vi.fn().mockResolvedValue(false),
  extractCookiesViaCdp: vi.fn(),
}));

vi.mock('../api/client.js', () => ({
  checkAccess: vi.fn(),
}));

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-cookie-test-'));
  // 动态 mock config 的 DATA_DIR
  vi.doMock('../config.js', () => ({
    DATA_DIR: tmpDir,
    CDP_PORT: 9222,
    CHROME_USER_DATA_DIR: path.join(os.tmpdir(), 'chrome-test'),
    MAX_PLANS: 200,
    PAGE_SIZE: 40,
    REQUEST_TIMEOUT: 15000,
    MAX_CONCURRENCY: 3,
    SCENE_CONFIG: {
      onesite: { bizCode: 'onebpSite', name: '货品全站推广' },
      search: { bizCode: 'onebpSearch', name: '关键词推广' },
      display: { bizCode: 'onebpDisplay', name: '人群推广' },
    },
    ALL_SCENES: ['onesite', 'search', 'display'],
    API_BASE: 'https://one.alimama.com',
    HEADERS_BASE: {},
  }));
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.resetModules();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('无 cookie 场景', () => {
  it('cookie 目录不存在时 loadLatestCookie 返回 null', async () => {
    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie();
    expect(result).toBeNull();
  });

  it('cookie 目录为空时 loadLatestCookie 返回 null', async () => {
    await fs.mkdir(path.join(tmpDir, 'cookies'), { recursive: true });
    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie();
    expect(result).toBeNull();
  });

  it('无 cookie 且 CDP 不可用时 getValidCookie 抛出 COOKIE_EXPIRED', async () => {
    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie()).rejects.toThrow('COOKIE_EXPIRED');
  });
});

describe('cookie 过期场景', () => {
  async function writeExpiredCookie() {
    const cookiesDir = path.join(tmpDir, 'cookies');
    await fs.mkdir(cookiesDir, { recursive: true });
    await fs.writeFile(
      path.join(cookiesDir, 'test-user.json'),
      JSON.stringify({
        accountId: 'test-user',
        cookieString: 'expired_cookie=abc',
        csrfId: 'expired_csrf_123',
        cookies: [{ name: 'expired_cookie', value: 'abc', domain: '.alimama.com', path: '/', expires: 0 }],
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  it('checkAccess 返回失败且 CDP 不可用时抛出 COOKIE_EXPIRED', async () => {
    await writeExpiredCookie();

    const { checkAccess } = await import('../api/client.js');
    const { isCdpAvailable } = await import('./cdp.js');
    (checkAccess as any).mockRejectedValue(new Error('Unauthorized'));
    (isCdpAvailable as any).mockResolvedValue(false);

    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie()).rejects.toThrow('COOKIE_EXPIRED');
  });

  it('checkAccess 返回 ok:false 且 CDP 不可用时抛出 COOKIE_EXPIRED', async () => {
    await writeExpiredCookie();

    const { checkAccess } = await import('../api/client.js');
    const { isCdpAvailable } = await import('./cdp.js');
    (checkAccess as any).mockResolvedValue({ info: { ok: false, message: 'session expired' } });
    (isCdpAvailable as any).mockResolvedValue(false);

    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie()).rejects.toThrow('COOKIE_EXPIRED');
  });

  it('checkAccess 失败但 CDP 刷新也失败时抛出 COOKIE_EXPIRED', async () => {
    await writeExpiredCookie();

    const { checkAccess } = await import('../api/client.js');
    const { isCdpAvailable, extractCookiesViaCdp } = await import('./cdp.js');
    (checkAccess as any).mockResolvedValue({ info: { ok: false } });
    (isCdpAvailable as any).mockResolvedValue(true);
    (extractCookiesViaCdp as any).mockResolvedValue({
      cookies: [],
      cookieString: '',
      csrfId: '',
    });

    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie()).rejects.toThrow('COOKIE_EXPIRED');
  });

  it('过期 cookie 存在时 loadLatestCookie 仍能读取', async () => {
    await writeExpiredCookie();

    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie();
    expect(result).not.toBeNull();
    expect(result!.accountId).toBe('test-user');
    expect(result!.csrfId).toBe('expired_csrf_123');
  });
});

describe('saveCookie', () => {
  it('保存后能读取', async () => {
    const { saveCookie, loadLatestCookie } = await import('./manager.js');

    await saveCookie({
      accountId: 'new-user',
      cookieString: 'valid=yes',
      csrfId: 'csrf_valid',
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    const loaded = await loadLatestCookie();
    expect(loaded).not.toBeNull();
    expect(loaded!.accountId).toBe('new-user');
  });
});

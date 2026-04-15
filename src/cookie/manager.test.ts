import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// 在 import 被测模块前，先 mock 依赖
vi.mock('./cdp.js', () => ({
  isCdpAvailable: vi.fn().mockResolvedValue(false),
  extractCookies: vi.fn(),
  openPage: vi.fn(),
  waitForLogin: vi.fn(),
}));

vi.mock('./platform-registry.js', async () => {
  const actual = await vi.importActual<typeof import('./platform-registry.js')>('./platform-registry.js');
  return {
    ...actual,
    getPlatform: vi.fn((id: string) => {
      // 返回一个 mock WXT platform 用于 checkAccess 测试
      if (id === 'wxt') {
        return {
          id: 'wxt',
          cookieUrls: ['https://one.alimama.com'],
          seedUrl: null,
          extractCsrf: () => '',
          extractTokens: () => ({}),
          checkAccess: vi.fn().mockResolvedValue({ valid: false }),
        };
      }
      throw new Error(`Unknown platform: ${id}`);
    }),
  };
});

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-cookie-test-'));
  // 动态 mock 顶层 config 的 DATA_DIR（src/config.ts）
  vi.doMock('../config.js', () => ({
    DATA_DIR: tmpDir,
    CDP_PORT: 9222,
    CHROME_USER_DATA_DIR: path.join(os.tmpdir(), 'chrome-test'),
    REQUEST_TIMEOUT: 15000,
    MAX_CONCURRENCY: 3,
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
    const result = await loadLatestCookie('wxt');
    expect(result).toBeNull();
  });

  it('cookie 目录为空时 loadLatestCookie 返回 null', async () => {
    await fs.mkdir(path.join(tmpDir, 'cookies', 'wxt'), { recursive: true });
    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie('wxt');
    expect(result).toBeNull();
  });

  it('无 cookie 且 CDP 不可用时 getValidCookie 抛出 COOKIE_EXPIRED', async () => {
    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie('wxt')).rejects.toThrow('COOKIE_EXPIRED');
  });
});

describe('cookie 过期场景', () => {
  async function writeExpiredCookie() {
    const cookiesDir = path.join(tmpDir, 'cookies', 'wxt');
    await fs.mkdir(cookiesDir, { recursive: true });
    await fs.writeFile(
      path.join(cookiesDir, 'test-user.json'),
      JSON.stringify({
        platformId: 'wxt',
        accountId: 'test-user',
        cookieString: 'expired_cookie=abc',
        csrfId: 'expired_csrf_123',
        tokens: {},
        cookies: [{ name: 'expired_cookie', value: 'abc', domain: '.alimama.com', path: '/', expires: 0 }],
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  it('checkAccess 返回失败且 CDP 不可用时抛出 COOKIE_EXPIRED', async () => {
    await writeExpiredCookie();

    const { isCdpAvailable } = await import('./cdp.js');
    (isCdpAvailable as any).mockResolvedValue(false);

    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie('wxt')).rejects.toThrow('COOKIE_EXPIRED');
  });

  it('过期 cookie 存在时 loadLatestCookie 仍能读取', async () => {
    await writeExpiredCookie();

    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie('wxt');
    expect(result).not.toBeNull();
    expect(result!.accountId).toBe('test-user');
    expect(result!.csrfId).toBe('expired_csrf_123');
    expect(result!.platformId).toBe('wxt');
    expect(result!.tokens).toEqual({});
  });
});

describe('saveCookie', () => {
  it('保存后能读取，包含 platformId 和 tokens', async () => {
    const { saveCookie, loadLatestCookie } = await import('./manager.js');

    await saveCookie({
      platformId: 'wxt',
      accountId: 'new-user',
      cookieString: 'valid=yes',
      csrfId: 'csrf_valid',
      tokens: {},
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    const loaded = await loadLatestCookie('wxt');
    expect(loaded).not.toBeNull();
    expect(loaded!.accountId).toBe('new-user');
    expect(loaded!.platformId).toBe('wxt');
  });

  it('DMP cookie 保存到独立目录', async () => {
    const { saveCookie, loadLatestCookie } = await import('./manager.js');

    await saveCookie({
      platformId: 'dmp',
      accountId: 'dmp-user',
      cookieString: 'dmp_cookie=xyz',
      csrfId: 'xsrf-uuid',
      tokens: { tbToken: 'tb123' },
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    const loaded = await loadLatestCookie('dmp');
    expect(loaded).not.toBeNull();
    expect(loaded!.platformId).toBe('dmp');
    expect(loaded!.tokens).toEqual({ tbToken: 'tb123' });

    // WXT 目录应该没有 DMP 的数据
    const wxtLoaded = await loadLatestCookie('wxt');
    expect(wxtLoaded).toBeNull();
  });
});

describe('legacy cookie 兼容', () => {
  it('缺少 platformId 和 tokens 的旧文件能正常读取', async () => {
    const cookiesDir = path.join(tmpDir, 'cookies', 'wxt');
    await fs.mkdir(cookiesDir, { recursive: true });
    await fs.writeFile(
      path.join(cookiesDir, 'legacy-user.json'),
      JSON.stringify({
        accountId: 'legacy-user',
        cookieString: 'old=cookie',
        csrfId: 'old_csrf',
        cookies: [],
        updatedAt: new Date().toISOString(),
      }),
    );

    const { loadLatestCookie } = await import('./manager.js');
    const result = await loadLatestCookie('wxt');
    expect(result).not.toBeNull();
    expect(result!.platformId).toBe('wxt');
    expect(result!.tokens).toEqual({});
    expect(result!.accountId).toBe('legacy-user');
  });
});

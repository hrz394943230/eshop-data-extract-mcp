import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

let mockAccessValid = false;
let mockAccountId = 'test-user';

// 在 import 被测模块前，先 mock 依赖
vi.mock('./cdp.js', () => ({
  isCdpAvailable: vi.fn().mockResolvedValue(false),
  ensureCdpAvailable: vi.fn().mockResolvedValue(false),
  extractCookies: vi.fn(),
  openPage: vi.fn(),
  waitForLogin: vi.fn(),
  taobaoIsolatedLogin: vi.fn(),
}));

vi.mock('./platform-registry.js', async () => {
  function makePlatform(id: string) {
    if (id === 'wxt') {
      return {
        id: 'wxt',
        cookieUrls: ['https://one.alimama.com'],
        seedUrl: null,
        interactiveRefreshUrl: null,
        silentRefreshAllowed: true,
        extractCsrf: () => '',
        extractTokens: () => ({}),
        checkAccess: async () => ({
          valid: mockAccessValid,
          accountId: mockAccessValid ? mockAccountId : undefined,
        }),
      };
    }
    if (id === 'dmp') {
      return {
        id: 'dmp',
        cookieUrls: ['https://dmp.taobao.com'],
        seedUrl: 'https://dmp.taobao.com',
        interactiveRefreshUrl: 'https://dmp.taobao.com',
        silentRefreshAllowed: true,
        extractCsrf: () => '',
        extractTokens: () => ({}),
        checkAccess: async () => ({
          valid: mockAccessValid,
          accountId: mockAccessValid ? mockAccountId : undefined,
        }),
      };
    }
    if (id === 'taobao') {
      return {
        id: 'taobao',
        cookieUrls: ['https://www.taobao.com'],
        seedUrl: 'https://login.taobao.com/member/login.jhtml',
        interactiveRefreshUrl: 'https://login.taobao.com/member/login.jhtml',
        silentRefreshAllowed: true,
        extractCsrf: () => '',
        extractTokens: () => ({ _m_h5_tk: 'tk' }),
        checkAccess: async () => ({
          valid: mockAccessValid,
          accountId: mockAccessValid ? mockAccountId : undefined,
        }),
      };
    }
    throw new Error(`Unknown platform: ${id}`);
  }

  return {
    PLATFORMS: [makePlatform('wxt'), makePlatform('dmp'), makePlatform('taobao')],
    getPlatform: vi.fn((id: string) => makePlatform(id)),
  };
});

let tmpDir: string;

beforeEach(async () => {
  mockAccessValid = false;
  mockAccountId = 'test-user';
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

  it('loadCookieSnapshot 只读取本地快照，不校验也不刷新', async () => {
    await writeExpiredCookie();

    const { isCdpAvailable } = await import('./cdp.js');
    const { loadCookieSnapshot } = await import('./manager.js');

    const result = await loadCookieSnapshot('wxt');
    expect(result).not.toBeNull();
    expect(result!.accountId).toBe('test-user');
    expect(isCdpAvailable).not.toHaveBeenCalled();
  });

  it('getValidCookie 默认不触发 CDP 刷新', async () => {
    await writeExpiredCookie();

    const { isCdpAvailable } = await import('./cdp.js');
    (isCdpAvailable as any).mockResolvedValue(true);

    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie('wxt')).rejects.toThrow('COOKIE_EXPIRED');
    expect(isCdpAvailable).not.toHaveBeenCalled();
  });

  it('WXT 本地 cookie 即使 checkAccess 放行，空 csrfId 也视为过期', async () => {
    const cookiesDir = path.join(tmpDir, 'cookies', 'wxt');
    await fs.mkdir(cookiesDir, { recursive: true });
    await fs.writeFile(
      path.join(cookiesDir, 'empty-csrf.json'),
      JSON.stringify({
        platformId: 'wxt',
        accountId: 'empty-csrf',
        cookieString: 'cookie=looks-valid',
        csrfId: '',
        tokens: {},
        cookies: [],
        updatedAt: new Date().toISOString(),
      }),
    );
    mockAccessValid = true;

    const { getValidCookie } = await import('./manager.js');

    await expect(getValidCookie('wxt')).rejects.toThrow('COOKIE_EXPIRED');
  });

  it('WXT 空 csrfId 允许 silent refresh 从 CDP 重新提取并保存', async () => {
    const cookiesDir = path.join(tmpDir, 'cookies', 'wxt');
    await fs.mkdir(cookiesDir, { recursive: true });
    await fs.writeFile(
      path.join(cookiesDir, 'empty-csrf.json'),
      JSON.stringify({
        platformId: 'wxt',
        accountId: 'empty-csrf',
        cookieString: 'cookie=looks-valid',
        csrfId: '',
        tokens: {},
        cookies: [],
        updatedAt: new Date().toISOString(),
      }),
    );
    mockAccessValid = true;

    const { isCdpAvailable, extractCookies } = await import('./cdp.js');
    (isCdpAvailable as any).mockResolvedValue(true);
    (extractCookies as any).mockResolvedValue({
      cookies: [],
      cookieString: 'cookie=refreshed',
      csrfId: 'csrf_from_runtime',
      tokens: {},
    });

    const { getValidCookie } = await import('./manager.js');
    const result = await getValidCookie('wxt', { refresh: 'silent' });

    expect(result.csrfId).toBe('csrf_from_runtime');
    expect(result.cookieString).toBe('cookie=refreshed');
  });

  it('silent 刷新只提取 cookie，不打开页面', async () => {
    await writeExpiredCookie();
    mockAccessValid = true;
    mockAccountId = 'refreshed-user';

    const { isCdpAvailable, extractCookies, openPage } = await import('./cdp.js');
    (isCdpAvailable as any).mockResolvedValue(true);
    (extractCookies as any).mockResolvedValue({
      cookies: [],
      cookieString: 'valid=yes',
      csrfId: 'csrf_valid',
      tokens: {},
    });

    const { refreshCookieViaCdp } = await import('./manager.js');
    const result = await refreshCookieViaCdp('wxt', {
      mode: 'silent',
      existingAccountId: 'test-user',
    });

    expect(result).not.toBeNull();
    expect(result!.accountId).toBe('test-user');
    expect(result!.cookieString).toBe('valid=yes');
    expect(extractCookies).toHaveBeenCalled();
    expect(openPage).not.toHaveBeenCalled();
  });

  it('interactive 刷新允许打开交互式刷新页面', async () => {
    mockAccessValid = true;

    const { isCdpAvailable, extractCookies, openPage } = await import('./cdp.js');
    (isCdpAvailable as any).mockResolvedValue(true);
    (extractCookies as any).mockResolvedValue({
      cookies: [],
      cookieString: 'valid=yes',
      csrfId: 'csrf_valid',
      tokens: {},
    });

    const { refreshCookieViaCdp } = await import('./manager.js');
    const result = await refreshCookieViaCdp('dmp', {
      mode: 'interactive',
      existingAccountId: 'test-user',
    });

    expect(result).not.toBeNull();
    expect(openPage).toHaveBeenCalledWith('https://dmp.taobao.com');
    expect(extractCookies).toHaveBeenCalled();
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

describe('淘宝买家 cookie 来源', () => {
  it('loadLatestTaobaoBuyerCookie 只返回 tb_login 来源的 cookie', async () => {
    const { saveCookie, loadLatestTaobaoBuyerCookie } = await import('./manager.js');

    await saveCookie({
      platformId: 'taobao',
      accountId: 'seller',
      authSource: 'alimama_login',
      cookieString: 'unb=seller',
      csrfId: '',
      tokens: {},
      cookies: [],
      updatedAt: '2026-05-12T01:00:00.000Z',
    });
    await saveCookie({
      platformId: 'taobao',
      accountId: 'buyer',
      authSource: 'tb_login',
      cookieString: 'unb=buyer',
      csrfId: '',
      tokens: {},
      cookies: [],
      updatedAt: '2026-05-11T01:00:00.000Z',
    });

    const loaded = await loadLatestTaobaoBuyerCookie();
    expect(loaded?.accountId).toBe('buyer');
    expect(loaded?.authSource).toBe('tb_login');
  });

  it('taobaoLogin 保存的 cookie 标记为 tb_login 来源', async () => {
    mockAccessValid = true;
    mockAccountId = 'buyer';
    const { ensureCdpAvailable, taobaoIsolatedLogin } = await import('./cdp.js');
    (ensureCdpAvailable as any).mockResolvedValue(true);
    (taobaoIsolatedLogin as any).mockResolvedValue({
      cookies: [{ name: 'unb', value: 'buyer', domain: '.taobao.com', path: '/', expires: 0 }],
      cookieString: 'unb=buyer',
      tokens: { _m_h5_tk: 'tk' },
    });

    const { taobaoLogin, loadLatestCookie } = await import('./manager.js');
    const result = await taobaoLogin();

    expect(result.success).toBe(true);
    const loaded = await loadLatestCookie('taobao');
    expect(loaded?.authSource).toBe('tb_login');
  });
});

describe('alimama_login 平台状态', () => {
  it('DMP 成功但 WXT 缺少 csrfId 时整体不成功，并分别返回平台状态', async () => {
    const { ensureCdpAvailable, extractCookies, waitForLogin } = await import('./cdp.js');
    (ensureCdpAvailable as any).mockResolvedValue(true);
    (waitForLogin as any).mockResolvedValue('login-page-csrf');
    (extractCookies as any)
      .mockResolvedValueOnce({
        cookies: [],
        cookieString: 'wxt-cookie=1',
        csrfId: '',
        tokens: {},
      })
      .mockResolvedValueOnce({
        cookies: [],
        cookieString: 'dmp-cookie=1',
        csrfId: 'dmp-xsrf',
        tokens: { tbToken: 'tb' },
      });

    const { loginAndExtract } = await import('./manager.js');
    mockAccessValid = true;
    const result = await loginAndExtract();

    expect(result.success).toBe(false);
    expect(result.message).toContain('登录未完全就绪');
    expect(result.platforms).toEqual([
      {
        platformId: 'wxt',
        success: false,
        accountId: '',
        message: '无法从页面 URL 提取 csrfId',
      },
      {
        platformId: 'dmp',
        success: true,
        accountId: 'test-user',
        message: 'dmp 就绪',
      },
    ]);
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

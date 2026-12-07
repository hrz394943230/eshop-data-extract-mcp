import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

let mockAccessValid = false;
let mockAccessRequiresVerification = false;
let mockAccountId = 'test-user';

// 在 import 被测模块前，先 mock 依赖
vi.mock('./cdp.js', () => ({
  isCdpAvailable: vi.fn().mockResolvedValue(false),
  ensureCdpAvailable: vi.fn().mockResolvedValue(false),
  extractCookies: vi.fn(),
  openPage: vi.fn(),
  waitForLogin: vi.fn(),
}));

vi.mock('./taobao-buyer-login.js', () => ({
  loginTaobaoBuyer: vi.fn(),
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
          interactiveRefreshUrl: null,
          silentRefreshAllowed: true,
          extractCsrf: () => '',
          extractTokens: () => ({}),
          checkAccess: vi.fn().mockImplementation(async () => {
            if (mockAccessRequiresVerification) {
              const { CdpPageError } = await import('../cdp/page-errors.js');
              throw new CdpPageError('PLATFORM_VERIFICATION');
            }
            return {
              valid: mockAccessValid,
              accountId: mockAccessValid ? mockAccountId : undefined,
            };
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
          checkAccess: vi.fn().mockImplementation(() =>
            Promise.resolve({
              valid: mockAccessValid,
              accountId: mockAccessValid ? mockAccountId : undefined,
            }),
          ),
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
          checkAccess: vi.fn().mockImplementation(() =>
            Promise.resolve({
              valid: mockAccessValid,
              accountId: mockAccessValid ? mockAccountId : undefined,
            }),
          ),
        };
      }
      throw new Error(`Unknown platform: ${id}`);
    }),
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
  mockAccessRequiresVerification = false;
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

  it('会话需要人工验证时，即使允许交互式刷新也不重开页面', async () => {
    await writeExpiredCookie();
    mockAccessRequiresVerification = true;
    const { isCdpAvailable, openPage } = await import('./cdp.js');
    vi.mocked(isCdpAvailable).mockResolvedValue(true);
    const { getValidCookie } = await import('./manager.js');
    await expect(getValidCookie('wxt',{refresh:'interactive'})).rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(openPage).not.toHaveBeenCalled();
  });

  it('silent 刷新只提取 cookie，不打开页面', async () => {
    await writeExpiredCookie();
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

  it('既有账号刷新不会为另一个浏览器账号覆写快照', async () => {
    await writeExpiredCookie();
    mockAccessValid = true;
    mockAccountId = 'refreshed-user';
    const { isCdpAvailable, extractCookies } = await import('./cdp.js');
    vi.mocked(isCdpAvailable).mockResolvedValue(true);
    vi.mocked(extractCookies).mockResolvedValue({ cookies: [], cookieString: 'valid=yes', csrfId: 'csrf_valid', tokens: {} });
    const { refreshCookieViaCdp, loadLatestCookie } = await import('./manager.js');
    const before = await loadLatestCookie('wxt');
    await expect(refreshCookieViaCdp('wxt', { mode: 'silent', existingAccountId: 'test-user' })).resolves.toBeNull();
    await expect(loadLatestCookie('wxt')).resolves.toEqual(before);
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
    expect(openPage).toHaveBeenCalledWith('https://dmp.taobao.com', false);
    expect(extractCookies).toHaveBeenCalled();
  });
});

describe('saveCookie', () => {
  it('拒绝跨目录的账号或平台名称并保留合法的历史昵称', async () => {
    const { saveCookie, loadLatestCookie } = await import('./manager.js');
    const snapshot = { platformId: 'dmp', accountId: '示例 店铺', cookieString: 'fixture=yes', csrfId: '', tokens: {}, cookies: [],
      updatedAt: '2026-11-28T12:00:00.000Z' };
    for (const fields of [{ accountId: '店铺/分组' }, { accountId: '店铺\\分组' }, { platformId: 'dmp/other' }]) {
      await expect(saveCookie({ ...snapshot, ...fields })).rejects.toMatchObject({ code: 'AUTH_UNVERIFIED' });
    }
    await expect(fs.access(path.join(tmpDir, 'cookies'))).rejects.toMatchObject({ code: 'ENOENT' });
    await saveCookie(snapshot);
    expect(await loadLatestCookie('dmp')).toMatchObject({ accountId: snapshot.accountId });
  });

  it('跨 MCP 进程的同账号登录保留完整快照，并拒绝旧续签', async () => {
    const { saveCookie, saveCookieIfUnchanged, loadLatestTaobaoBuyerCookie } = await import('./manager.js');
    const original = {
      platformId: 'taobao', accountId: 'test-buyer', authSource: 'tb_login' as const,
      cookieString: 'unb=100; _m_h5_tk=old', csrfId: '', tokens: { _m_h5_tk: 'old' }, cookies: [],
      updatedAt: '2026-11-28T12:00:00.000Z',
    };
    const renewed = { ...original, cookieString: 'unb=100; _m_h5_tk=renewed', tokens: { _m_h5_tk: 'renewed' } };
    await saveCookie(original);
    expect(await saveCookieIfUnchanged(renewed, original)).toBe(true);

    const relogged = {
      ...original, cookieString: 'unb=100; _m_h5_tk=new', tokens: { _m_h5_tk: 'new' },
      updatedAt: '2026-11-28T13:00:00.000Z',
    };
    const script = `
      import fs from 'node:fs/promises';
      import { once } from 'node:events';
      const rename = fs.rename;
      fs.rename = async (...args) => {
        process.stdout.write('staged\\n');
        for await (const input of process.stdin) break;
        await rename(...args);
      };
      const { saveCookie } = await import(process.argv[1]);
      await saveCookie(JSON.parse(process.argv[2]));
    `;
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script,
      new URL('./manager.ts', import.meta.url).href, JSON.stringify(relogged)], {
      env: { ...process.env, ESHOP_MCP_DATA_DIR: tmpDir }, stdio: ['pipe', 'pipe', 'inherit'],
    });
    const exited = once(child, 'exit');
    try {
      await Promise.race([
        once(child.stdout, 'data').then(([chunk]) => expect(String(chunk)).toBe('staged\n')),
        exited.then(([code]) => { throw new Error(`Cookie writer exited early (${code})`); }),
      ]);
      const renewal = saveCookieIfUnchanged({ ...renewed, cookieString: 'unb=100; _m_h5_tk=stale' }, renewed);
      expect(await loadLatestTaobaoBuyerCookie()).toEqual(renewed);
      child.stdin.end('continue');
      expect((await exited)[0]).toBe(0);
      expect(await renewal).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill();
      await exited.catch(() => {});
    }
    expect(await loadLatestTaobaoBuyerCookie()).toEqual(relogged);
  });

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

  it('taobaoLogin 保存浏览器核验的买家身份和 tb_login 来源', async () => {
    const { loginTaobaoBuyer } = await import('./taobao-buyer-login.js');
    vi.mocked(loginTaobaoBuyer).mockResolvedValueOnce({
      accountId: 'buyer', cookieString: 'unb=123', tokens: {},
      cookies: [{ name: 'unb', value: '123', domain: '.taobao.com', path: '/', expires: 0 }],
    });

    const { taobaoLogin, loadLatestCookie } = await import('./manager.js');
    const options = { expectedAccountId: 'buyer', reuseLocalChrome: true };
    const result = await taobaoLogin(options);

    expect(result).toMatchObject({ success: true, accountId: 'buyer' });
    expect(loginTaobaoBuyer).toHaveBeenCalledWith(expect.objectContaining({ id: 'taobao' }), options);
    const stored = await loadLatestCookie('taobao');
    expect(stored).toMatchObject({ authSource: 'tb_login', accountId: 'buyer' });
  });

  it('需要验证时返回等待状态且不登记新快照', async () => {
    const { loginTaobaoBuyer } = await import('./taobao-buyer-login.js');
    const { CdpPageError } = await import('../cdp/page-errors.js');
    vi.mocked(loginTaobaoBuyer).mockRejectedValueOnce(new CdpPageError('PLATFORM_VERIFICATION'));
    const { taobaoLogin, loadLatestCookie } = await import('./manager.js');
    expect(await taobaoLogin()).toMatchObject({
      success: false, status: 'waiting_for_verification', message: expect.stringContaining('等待人工验证'),
    });
    expect(await loadLatestCookie('taobao')).toBeNull();
  });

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

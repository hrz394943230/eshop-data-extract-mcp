import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── mock chrome-remote-interface ──

const mockPageBringToFront = vi.fn().mockResolvedValue(undefined);
const mockLaunchChrome = vi.fn();
const mockBrowserWebSocketUrl =
  'ws://127.0.0.1:9222/devtools/browser/mock-browser';

/** 浏览器级连接（无 target 参数） */
function createMockBrowserClient() {
  return {
    close: vi.fn().mockResolvedValue(undefined),
    Network: {
      enable: vi.fn().mockResolvedValue(undefined),
      getCookies: vi.fn().mockResolvedValue({ cookies: [] }),
      getAllCookies: vi.fn().mockResolvedValue({ cookies: [] }),
      clearBrowserCookies: vi.fn().mockResolvedValue(undefined),
      setCookie: vi.fn().mockResolvedValue(undefined),
    },
    Target: {
      createBrowserContext: vi.fn().mockResolvedValue({ browserContextId: 'mock-context-id' }),
      disposeBrowserContext: vi.fn().mockResolvedValue(undefined),
      createTarget: vi.fn().mockResolvedValue({ targetId: 'mock-target-id' }),
      getTargets: vi.fn().mockResolvedValue({ targetInfos: [] }),
    },
  };
}

/** 页面级连接（有 target 参数），用于 activateAndFocus */
function createMockPageClient() {
  return {
    close: vi.fn().mockResolvedValue(undefined),
    Page: {
      bringToFront: mockPageBringToFront,
    },
  };
}

let mockBrowserClient = createMockBrowserClient();
let mockPageClient = createMockPageClient();

/** 根据是否传 target 参数返回不同的 mock client */
let cdpConnectFn = vi.fn().mockImplementation((opts: any) => {
  if (opts?.target === mockBrowserWebSocketUrl) {
    return Promise.resolve(mockBrowserClient);
  }
  if (opts?.target) return Promise.resolve(mockPageClient);
  return Promise.resolve(mockBrowserClient);
});
let cdpVersionFn = vi.fn().mockResolvedValue({
  webSocketDebuggerUrl: mockBrowserWebSocketUrl,
});

vi.mock('chrome-remote-interface', () => {
  const cdp = (...args: any[]) => cdpConnectFn(...args);
  cdp.Version = (...args: any[]) => cdpVersionFn(...args);
  return { default: cdp };
});

vi.mock('../config.js', () => ({
  CDP_PORT: 9222,
  DATA_DIR: '/tmp/test',
  CHROME_USER_DATA_DIR: '/tmp/chrome-test',
  REQUEST_TIMEOUT: 15000,
  MAX_CONCURRENCY: 3,
}));

vi.mock('./cdp-wxt-csrf.js', () => ({
  extractWxtCsrfFromPage: vi.fn().mockResolvedValue(''),
}));

vi.mock('./chrome-launcher.js', () => ({
  launchChrome: mockLaunchChrome,
}));

// ── helpers ──

function makePlatformDef(overrides: Partial<import('./platform.js').PlatformDef> = {}) {
  return {
    id: 'taobao',
    cookieUrls: ['https://www.taobao.com'],
    seedUrl: 'https://www.taobao.com',
    extractCsrf: () => '',
    extractTokens: () => ({}),
    checkAccess: vi.fn().mockResolvedValue({ valid: true, accountId: 'buyer-001' }),
    ...overrides,
  } as unknown as import('./platform.js').PlatformDef;
}

beforeEach(() => {
  vi.useFakeTimers();
  mockBrowserClient = createMockBrowserClient();
  mockPageClient = createMockPageClient();
  mockPageBringToFront.mockReset().mockResolvedValue(undefined);
  mockLaunchChrome.mockReset();
  cdpVersionFn = vi.fn().mockResolvedValue({
    webSocketDebuggerUrl: mockBrowserWebSocketUrl,
  });
  cdpConnectFn = vi.fn().mockImplementation((opts: any) => {
    if (opts?.target === mockBrowserWebSocketUrl) {
      return Promise.resolve(mockBrowserClient);
    }
    if (opts?.target) return Promise.resolve(mockPageClient);
    return Promise.resolve(mockBrowserClient);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ────────────────────────────────────────
// isCdpAvailable
// ────────────────────────────────────────

describe('isCdpAvailable', () => {
  it('Browser endpoint 在线但没有 inspectable target 时仍返回 true', async () => {
    cdpConnectFn = vi.fn().mockRejectedValue(new Error('No inspectable targets'));

    const { isCdpAvailable } = await import('./cdp.js');

    expect(await isCdpAvailable()).toBe(true);
    expect(cdpVersionFn).toHaveBeenCalledWith({ port: 9222 });
  });

  it('CDP 连接成功时返回 true', async () => {
    const { isCdpAvailable } = await import('./cdp.js');
    expect(await isCdpAvailable()).toBe(true);
    expect(cdpVersionFn).toHaveBeenCalledWith({ port: 9222 });
  });

  it('CDP 连接失败时返回 false', async () => {
    cdpVersionFn = vi.fn().mockRejectedValue(new Error('Connection refused'));
    cdpConnectFn = vi.fn().mockRejectedValue(new Error('Connection refused'));
    const { isCdpAvailable } = await import('./cdp.js');
    expect(await isCdpAvailable()).toBe(false);
  });
});

describe('ensureCdpAvailable', () => {
  it('CDP 已可用时不启动 Chrome', async () => {
    const { ensureCdpAvailable } = await import('./cdp.js');

    await expect(ensureCdpAvailable()).resolves.toBe(true);
    expect(mockLaunchChrome).not.toHaveBeenCalled();
  });

  it('CDP 不可用时启动 Chrome 并等待端口恢复', async () => {
    cdpVersionFn = vi.fn()
      .mockRejectedValueOnce(new Error('Connection refused'))
      .mockResolvedValueOnce({ webSocketDebuggerUrl: mockBrowserWebSocketUrl });
    cdpConnectFn = vi.fn()
      .mockRejectedValueOnce(new Error('Connection refused'))
      .mockResolvedValueOnce(mockBrowserClient);
    const { ensureCdpAvailable } = await import('./cdp.js');

    await expect(ensureCdpAvailable()).resolves.toBe(true);
    expect(mockLaunchChrome).toHaveBeenCalledOnce();
  });
});

// ────────────────────────────────────────
// activateAndFocus — CDP Page.bringToFront
// ────────────────────────────────────────

describe('activateAndFocus', () => {
  it('连接到指定 target 并调用 Page.bringToFront', async () => {
    const { activateAndFocus } = await import('./cdp.js');
    await activateAndFocus('target-123');

    // 验证以 target 参数连接
    expect(cdpConnectFn).toHaveBeenCalledWith({ port: 9222, target: 'target-123' });
    // 验证调用 Page.bringToFront
    expect(mockPageBringToFront).toHaveBeenCalledOnce();
    // 验证页面连接关闭
    expect(mockPageClient.close).toHaveBeenCalled();
  });

  it('Page.bringToFront 失败仍关闭连接', async () => {
    mockPageBringToFront.mockRejectedValue(new Error('Not supported'));

    const { activateAndFocus } = await import('./cdp.js');
    await expect(activateAndFocus('target-x')).rejects.toThrow('Not supported');
    expect(mockPageClient.close).toHaveBeenCalled();
  });
});

// ────────────────────────────────────────
// openPage — 创建 tab + 激活前台
// ────────────────────────────────────────

describe('openPage', () => {
  it('没有默认页面 target 时通过 Browser WebSocket 创建首个 tab', async () => {
    cdpConnectFn = vi.fn().mockImplementation((opts: any) => {
      if (opts?.target === mockBrowserWebSocketUrl) {
        return Promise.resolve(mockBrowserClient);
      }
      if (opts?.target) return Promise.resolve(mockPageClient);
      return Promise.reject(new Error('No inspectable targets'));
    });

    const { openPage } = await import('./cdp.js');
    await openPage('https://example.com');

    expect(cdpConnectFn).toHaveBeenCalledWith({
      target: mockBrowserWebSocketUrl,
    });
    expect(mockBrowserClient.Target.createTarget).toHaveBeenCalledWith({
      url: 'https://example.com',
    });
  });

  it('创建新 tab 后通过 Page.bringToFront 推到前台', async () => {
    const { openPage } = await import('./cdp.js');
    await openPage('https://example.com');

    // 验证 createTarget
    expect(mockBrowserClient.Target.createTarget).toHaveBeenCalledWith({ url: 'https://example.com' });
    // 验证 activateAndFocus 连接到 mock-target-id
    expect(cdpConnectFn).toHaveBeenCalledWith({ port: 9222, target: 'mock-target-id' });
    // 验证 Page.bringToFront
    expect(mockPageBringToFront).toHaveBeenCalledOnce();
    // 验证两个连接都关闭
    expect(mockBrowserClient.close).toHaveBeenCalled();
    expect(mockPageClient.close).toHaveBeenCalled();
  });

  it('Page.bringToFront 失败仍关闭浏览器连接', async () => {
    mockPageBringToFront.mockRejectedValue(new Error('bringToFront failed'));

    const { openPage } = await import('./cdp.js');
    await expect(openPage('https://example.com')).rejects.toThrow('bringToFront failed');
    expect(mockBrowserClient.close).toHaveBeenCalled();
  });
});

// ────────────────────────────────────────
// waitForLogin — 阿里妈妈 SSO 登录等待
// ────────────────────────────────────────

describe('waitForLogin', () => {
  it('没有默认页面 target 时通过 Browser WebSocket 查询全部 targets', async () => {
    mockBrowserClient.Target.getTargets.mockResolvedValue({
      targetInfos: [
        { url: 'https://one.alimama.com/index.html?csrfId=browser-level' },
      ],
    });
    cdpConnectFn = vi.fn().mockImplementation((opts: any) => {
      if (opts?.target === mockBrowserWebSocketUrl) {
        return Promise.resolve(mockBrowserClient);
      }
      return Promise.reject(new Error('No inspectable targets'));
    });

    const { waitForLogin } = await import('./cdp.js');
    const settled = waitForLogin(60_000).then(
      (value) => ({ status: 'fulfilled', value }),
      (error: Error) => ({ status: 'rejected', error: error.message }),
    );
    await vi.advanceTimersByTimeAsync(6_000);

    expect(await settled).toEqual({
      status: 'fulfilled',
      value: 'browser-level',
    });
    expect(cdpConnectFn).toHaveBeenCalledWith({
      target: mockBrowserWebSocketUrl,
    });
  });

  it('检测到已登录页面时返回 csrfId', async () => {
    mockBrowserClient.Target.getTargets.mockResolvedValue({
      targetInfos: [
        { url: 'https://one.alimama.com/index.html?csrfId=abc123' },
      ],
    });

    const { waitForLogin } = await import('./cdp.js');
    const result = await waitForLogin(60_000);
    expect(result).toBe('abc123');
  });

  it('已登录但无 csrfId 时返回空字符串', async () => {
    mockBrowserClient.Target.getTargets.mockResolvedValue({
      targetInfos: [
        { url: 'https://one.alimama.com/index.html' },
      ],
    });

    const { waitForLogin } = await import('./cdp.js');
    const result = await waitForLogin(60_000);
    expect(result).toBe('');
  });

  it('连续 3 次 CDP 连接失败时抛出 USER_CANCELLED', async () => {
    cdpConnectFn = vi.fn().mockRejectedValue(new Error('Connection refused'));

    const { waitForLogin } = await import('./cdp.js');
    const promise = waitForLogin(60_000);
    const rejection = promise.catch((e: Error) => e);

    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('USER_CANCELLED');
    expect(error.message).toContain('浏览器已关闭');
  });

  it('偶发 CDP 错误不会误判为浏览器关闭', async () => {
    let callCount = 0;
    cdpConnectFn = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount <= 2) throw new Error('Temporary error');
      mockBrowserClient.Target.getTargets.mockResolvedValue({
        targetInfos: [
          { url: 'https://one.alimama.com/index.html?csrfId=recovered' },
        ],
      });
      return Promise.resolve(mockBrowserClient);
    });

    const { waitForLogin } = await import('./cdp.js');
    const promise = waitForLogin(60_000);

    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);

    const result = await promise;
    expect(result).toBe('recovered');
  });
});

// ────────────────────────────────────────
// taobaoIsolatedLogin — 淘宝隔离登录
// ────────────────────────────────────────

describe('taobaoIsolatedLogin', () => {
  it('登录成功时返回隔离 context 中的买家 cookie，不清理主 profile cookie', async () => {
    mockPageClient.Network = {
      enable: vi.fn().mockResolvedValue(undefined),
      getCookies: vi.fn().mockResolvedValue({
        cookies: [
          { name: 'unb', value: '123', domain: '.taobao.com', path: '/', expires: 0 },
          { name: '_m_h5_tk', value: 'token_abc', domain: '.taobao.com', path: '/', expires: 0 },
        ],
      }),
    } as any;

    mockPageClient.Network.getCookies.mockResolvedValue({
      cookies: [
        { name: 'unb', value: '123', domain: '.taobao.com', path: '/', expires: 0 },
        { name: '_m_h5_tk', value: 'token_abc', domain: '.taobao.com', path: '/', expires: 0 },
      ],
    });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    const result = await taobaoIsolatedLogin(platform, 60_000);

    expect(result.cookieString).toContain('unb=123');
    expect(mockBrowserClient.Target.createBrowserContext).toHaveBeenCalled();
    expect(mockBrowserClient.Target.disposeBrowserContext).toHaveBeenCalledWith(
      { browserContextId: 'mock-context-id' },
    );
    expect(mockBrowserClient.Network.clearBrowserCookies).not.toHaveBeenCalled();
    expect(mockBrowserClient.Network.setCookie).not.toHaveBeenCalled();
  });

  it('创建隔离登录 tab 后通过 Page.bringToFront 激活到前台', async () => {
    mockPageClient.Network = {
      enable: vi.fn().mockResolvedValue(undefined),
      getCookies: vi.fn().mockResolvedValue({
        cookies: [
          { name: 'unb', value: '1', domain: '.taobao.com', path: '/', expires: 0 },
          { name: '_m_h5_tk', value: 'tk', domain: '.taobao.com', path: '/', expires: 0 },
        ],
      }),
    } as any;
    mockPageClient.Network.getCookies.mockResolvedValue({
      cookies: [
        { name: 'unb', value: '1', domain: '.taobao.com', path: '/', expires: 0 },
        { name: '_m_h5_tk', value: 'tk', domain: '.taobao.com', path: '/', expires: 0 },
      ],
    });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    await taobaoIsolatedLogin(platform, 60_000);

    // 验证 createTarget
    expect(mockBrowserClient.Target.createTarget).toHaveBeenCalledWith({
      url: 'https://www.taobao.com',
      browserContextId: 'mock-context-id',
    });
    // 验证 activateAndFocus 连接到该 target
    expect(cdpConnectFn).toHaveBeenCalledWith({ port: 9222, target: 'mock-target-id' });
    // 验证 Page.bringToFront 被调用
    expect(mockPageBringToFront).toHaveBeenCalled();
  });

  it('浏览器关闭时抛出 USER_CANCELLED 并尝试恢复 cookie', async () => {
    mockPageClient.Network = {
      enable: vi.fn().mockResolvedValue(undefined),
      getCookies: vi.fn().mockRejectedValue(new Error('Session closed')),
    } as any;

    cdpVersionFn = vi.fn()
      .mockResolvedValueOnce({ webSocketDebuggerUrl: mockBrowserWebSocketUrl })
      .mockRejectedValue(new Error('Connection refused'));
    cdpConnectFn = vi.fn().mockImplementation((opts: any) => {
      if (opts?.target === mockBrowserWebSocketUrl) {
        return Promise.resolve(mockBrowserClient);
      }
      if (opts?.target) return Promise.resolve(mockPageClient);
      return Promise.reject(new Error('Connection refused'));
    });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    const promise = taobaoIsolatedLogin(platform, 60_000);
    const rejection = promise.catch((e: Error) => e);

    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(2000);
    }

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('USER_CANCELLED');
    expect(mockBrowserClient.Target.disposeBrowserContext).toHaveBeenCalledWith(
      { browserContextId: 'mock-context-id' },
    );
  });

  it('登录超时时关闭隔离 context 后抛出超时错误', async () => {
    mockPageClient.Network = {
      enable: vi.fn().mockResolvedValue(undefined),
      getCookies: vi.fn().mockResolvedValue({ cookies: [] }),
    } as any;

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    const promise = taobaoIsolatedLogin(platform, 5_000);
    const rejection = promise.catch((e: Error) => e);

    await vi.advanceTimersByTimeAsync(6_000);

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('登录超时');

    expect(mockBrowserClient.Target.disposeBrowserContext).toHaveBeenCalledWith(
      { browserContextId: 'mock-context-id' },
    );
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── mock chrome-remote-interface ──

function createMockClient() {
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
      createTarget: vi.fn().mockResolvedValue({ targetId: 'mock-target' }),
      getTargets: vi.fn().mockResolvedValue({ targetInfos: [] }),
    },
  };
}

let mockClient = createMockClient();
let cdpConnectFn = vi.fn().mockResolvedValue(mockClient);

vi.mock('chrome-remote-interface', () => ({
  default: (...args: any[]) => cdpConnectFn(...args),
}));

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

// Advance fake timers without blocking the test — we need to flush the
// "await new Promise(r => setTimeout(r, N))" calls inside the polling loops.
// vitest's fake timer approach: use vi.useFakeTimers + vi.advanceTimersByTimeAsync.

beforeEach(() => {
  vi.useFakeTimers();
  mockClient = createMockClient();
  cdpConnectFn = vi.fn().mockResolvedValue(mockClient);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ────────────────────────────────────────
// waitForLogin — 阿里妈妈 SSO 登录等待
// ────────────────────────────────────────

describe('waitForLogin', () => {
  it('检测到已登录页面时返回 csrfId', async () => {
    mockClient.Target.getTargets.mockResolvedValue({
      targetInfos: [
        { url: 'https://one.alimama.com/index.html?csrfId=abc123' },
      ],
    });

    const { waitForLogin } = await import('./cdp.js');
    const result = await waitForLogin(60_000);
    expect(result).toBe('abc123');
  });

  it('已登录但无 csrfId 时返回空字符串', async () => {
    mockClient.Target.getTargets.mockResolvedValue({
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
    // 提前 attach catch 防止 unhandled rejection warning
    const rejection = promise.catch((e: Error) => e);

    // 推进 3 轮轮询（每轮 2s 间隔）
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
      // 前 2 次失败，第 3 次成功并检测到已登录
      if (callCount <= 2) throw new Error('Temporary error');
      mockClient.Target.getTargets.mockResolvedValue({
        targetInfos: [
          { url: 'https://one.alimama.com/index.html?csrfId=recovered' },
        ],
      });
      return Promise.resolve(mockClient);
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
  it('登录成功时返回 cookie 并恢复原有 cookie', async () => {
    const sellerCookie = {
      name: 'seller_session',
      value: 'xyz',
      domain: '.alimama.com',
      path: '/',
      expires: 0,
      httpOnly: false,
      secure: false,
    };

    // 模拟已有卖家 cookie
    mockClient.Network.getAllCookies
      .mockResolvedValueOnce({ cookies: [sellerCookie] })  // step 1: 保存
      .mockResolvedValueOnce({                              // step 6: 提取买家 cookie
        cookies: [
          { name: 'unb', value: '123', domain: '.taobao.com', path: '/', expires: 0 },
          { name: '_m_h5_tk', value: 'token_abc', domain: '.taobao.com', path: '/', expires: 0 },
        ],
      });

    // 模拟登录成功：getCookies 返回 unb + _m_h5_tk
    mockClient.Network.getCookies.mockResolvedValue({
      cookies: [
        { name: 'unb', value: '123' },
        { name: '_m_h5_tk', value: 'token_abc' },
      ],
    });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    const result = await taobaoIsolatedLogin(platform, 60_000);

    expect(result.cookieString).toContain('unb=123');
    // 验证恢复了卖家 cookie
    expect(mockClient.Network.setCookie).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'seller_session', value: 'xyz' }),
    );
  });

  it('浏览器关闭时抛出 USER_CANCELLED 并尝试恢复 cookie', async () => {
    const sellerCookie = {
      name: 'seller_session',
      value: 'xyz',
      domain: '.alimama.com',
      path: '/',
      expires: 0,
      httpOnly: false,
      secure: false,
    };

    mockClient.Network.getAllCookies.mockResolvedValueOnce({ cookies: [sellerCookie] });

    // getCookies 持续失败（模拟浏览器关闭）
    mockClient.Network.getCookies.mockRejectedValue(new Error('Session closed'));

    // isCdpAvailable 检查也失败（浏览器确实关闭了）
    // isCdpAvailable 会创建新连接：第一次是 taobaoIsolatedLogin 自身的连接，之后的是 isCdpAvailable 的
    let connectCount = 0;
    cdpConnectFn = vi.fn().mockImplementation(() => {
      connectCount++;
      if (connectCount === 1) {
        // 第一次：taobaoIsolatedLogin 建立连接
        return Promise.resolve(mockClient);
      }
      // 之后：isCdpAvailable 连接失败
      return Promise.reject(new Error('Connection refused'));
    });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    const promise = taobaoIsolatedLogin(platform, 60_000);
    const rejection = promise.catch((e: Error) => e);

    // 推进轮询：3 次 getCookies 失败 × 2s 间隔 = 6s
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(2000);
    }

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('USER_CANCELLED');

    // 即使浏览器关了，也尝试了恢复（clearBrowserCookies 会在 restoreCookies 里调用）
    // clearBrowserCookies 被调了至少 2 次：step 2 清除 + restoreCookies 尝试
    expect(mockClient.Network.clearBrowserCookies).toHaveBeenCalled();
  });

  it('登录超时时恢复 cookie 后抛出超时错误', async () => {
    const sellerCookie = {
      name: 'seller_session',
      value: 'abc',
      domain: '.alimama.com',
      path: '/',
      expires: 0,
      httpOnly: false,
      secure: false,
    };

    mockClient.Network.getAllCookies.mockResolvedValueOnce({ cookies: [sellerCookie] });
    // getCookies 一直返回空（未登录）
    mockClient.Network.getCookies.mockResolvedValue({ cookies: [] });

    const { taobaoIsolatedLogin } = await import('./cdp.js');
    const platform = makePlatformDef();
    // 设置很短的超时以便测试
    const promise = taobaoIsolatedLogin(platform, 5_000);
    const rejection = promise.catch((e: Error) => e);

    // 推进到超时
    await vi.advanceTimersByTimeAsync(6_000);

    const error = await rejection;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('登录超时');

    // 验证恢复了卖家 cookie
    expect(mockClient.Network.setCookie).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'seller_session', value: 'abc' }),
    );
  });
});

// ────────────────────────────────────────
// isCdpAvailable
// ────────────────────────────────────────

describe('isCdpAvailable', () => {
  it('CDP 连接成功时返回 true', async () => {
    const { isCdpAvailable } = await import('./cdp.js');
    expect(await isCdpAvailable()).toBe(true);
    expect(mockClient.close).toHaveBeenCalled();
  });

  it('CDP 连接失败时返回 false', async () => {
    cdpConnectFn = vi.fn().mockRejectedValue(new Error('Connection refused'));
    const { isCdpAvailable } = await import('./cdp.js');
    expect(await isCdpAvailable()).toBe(false);
  });
});

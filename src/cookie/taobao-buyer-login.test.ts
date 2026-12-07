import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Protocol } from 'devtools-protocol';
import { getPlatform } from './platform-registry.js';
import { loginTaobaoBuyer } from './taobao-buyer-login.js';

const fs = vi.hoisted(() => ({ lstat: vi.fn(), readFile: vi.fn() }));
const cdp = vi.hoisted(() => vi.fn());
const managedEndpoint = vi.hoisted(() => vi.fn());
const withInteractive = vi.hoisted(() => vi.fn());
vi.mock('node:fs/promises', () => ({ default: fs }));
vi.mock('chrome-remote-interface', () => ({ default: cdp }));
vi.mock('./managed-chrome.js', () => ({
  managedChromeEndpoint: managedEndpoint, withInteractiveChrome: withInteractive,
}));

const homeUrl = 'https://www.taobao.com/';
const verifyUrl = 'https://sec.taobao.com/verification';
const loginUrl = 'https://login.taobao.com/member/login.jhtml';
const buyerCookie = {
  name: 'unb', value: 'fixture-buyer-id', domain: '.taobao.com', path: '/',
  expires: 0, session: true, secure: true, httpOnly: true, sameSite: 'Lax', priority: 'Medium',
} satisfies Partial<Protocol.Network.Cookie>;

function fixtureBrowser(pageUrl: string, signedIn = true) {
  const state = {
    url: pageUrl, cookies: signedIn ? [buyerCookie] as Partial<Protocol.Network.Cookie>[] : [],
    verify: false, buyer: 'fixture-buyer',
  };
  const browser = {
    state,
    close: vi.fn().mockResolvedValue(undefined),
    Target: {
      getBrowserContexts: vi.fn().mockResolvedValue({ browserContextIds: ['isolated'] }),
      getTargets: vi.fn(async () => ({ targetInfos: [
        { type: 'page', targetId: 'isolated-tab', url: homeUrl, browserContextId: 'isolated' },
        ...(state.url ? [{ type: 'page', targetId: 'regular-tab', url: state.url }] : []),
      ] })),
      createTarget: vi.fn(async ({ url }) => { state.url = url; return { targetId: 'regular-tab' }; }),
      attachToTarget: vi.fn().mockResolvedValue({ sessionId: 'regular-tab-session' }),
    },
    send: vi.fn(async (method: string, args?: { expression?: string; url?: string; cookies?: Partial<Protocol.Network.Cookie>[] }) => {
      switch (method) {
        case 'Network.getCookies':
          return { cookies: state.cookies };
        case 'Network.setCookies':
          state.cookies = args?.cookies ?? [];
          return {};
        case 'Page.getFrameTree':
          return { frameTree: { frame: { url: state.url, loaderId: 'fixture-loader' } } };
        case 'Page.navigate':
          state.url = args?.url ?? '';
          return {};
        case 'Runtime.evaluate': {
          if (args?.expression?.includes('mtop.user.getUserSimple')) {
            return { result: { value: { state: 'verified', accountId: state.buyer } } };
          }
          if (args?.expression?.includes('url: location.href')) {
            return { result: { value: { url: state.url, verifying: state.verify, ready: true, loaded: true } } };
          }
          return { result: { value: state.verify } };
        }
        default:
          return {};
      }
    }),
  };
  return browser;
}

let buyer: ReturnType<typeof fixtureBrowser>;
let local: ReturnType<typeof fixtureBrowser>;

beforeEach(() => {
  vi.resetAllMocks();
  fs.lstat.mockResolvedValue({ isFile: () => true });
  fs.readFile.mockResolvedValue('54322\n/devtools/browser/abcdef\n');
  managedEndpoint.mockResolvedValue(new URL('ws://127.0.0.1:54321/devtools/browser/a0b1c2'));
  withInteractive.mockImplementation((_profile, run) => run());
  buyer = fixtureBrowser(homeUrl);
  local = fixtureBrowser(homeUrl);
  cdp.mockImplementation(async ({ target }) => target.includes('54321') ? buyer : local);
});

describe('淘宝持久化买家登录', () => {
  it('复用已登记的普通标签并优先核对该账号', async () => {
    const result = await loginTaobaoBuyer(getPlatform('taobao'), {
      reuseLocalChrome: true, expectedAccountId: 'fixture-buyer',
    });
    expect(result).toMatchObject({ accountId: 'fixture-buyer', cookieString: 'unb=fixture-buyer-id' });
    expect(buyer.Target.attachToTarget).toHaveBeenCalledWith({ targetId: 'regular-tab', flatten: true });
    expect(buyer.Target.createTarget).not.toHaveBeenCalled();
    expect(cdp).toHaveBeenCalledTimes(2);
    expect(managedEndpoint).toHaveBeenCalledOnce();
  });

  it('启动独立的持久配置并保留验证页，完成验证后复用同一标签', async () => {
    buyer.state.url = verifyUrl;
    await expect(loginTaobaoBuyer(getPlatform('taobao'))).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(withInteractive).toHaveBeenCalledWith('buyer', expect.any(Function));
    expect(buyer.close).toHaveBeenCalledOnce();
    expect(buyer.send).not.toHaveBeenCalledWith('Page.navigate', expect.anything(), expect.anything());
    buyer.state.url = homeUrl;
    await expect(loginTaobaoBuyer(getPlatform('taobao'))).resolves.toMatchObject({ accountId: 'fixture-buyer' });
    expect(buyer.Target.attachToTarget).toHaveBeenCalledTimes(2);
    expect(buyer.Target.createTarget).not.toHaveBeenCalled();
  });

  it('普通登录先打开淘宝登录页，并在同一标签检查可见验证提示', async () => {
    vi.useFakeTimers();
    try {
      buyer = fixtureBrowser('', false);
      const pending = loginTaobaoBuyer(getPlatform('taobao')).catch((err: unknown) => err);
      await vi.advanceTimersByTimeAsync(1);
      expect(buyer.Target.createTarget).toHaveBeenCalledWith({ url: homeUrl });
      expect(buyer.state.url).toContain(loginUrl);
      buyer.state.verify = true;
      await vi.advanceTimersByTimeAsync(500);
      expect(await pending).toMatchObject({ code: 'PLATFORM_VERIFICATION' });
      expect(cdp).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('不填昵称时自动核验本机 Chrome 账号，仅导入适用会话并重新核验', async () => {
    vi.useFakeTimers();
    try {
      buyer = fixtureBrowser(loginUrl, false);
      local.state.cookies.push(
        { ...buyerCookie, name: 'out-of-scope', domain: '.example.org' },
        { ...buyerCookie, name: 'partitioned', partitionKey: 'https://example.org' },
      );
      const pending = loginTaobaoBuyer(getPlatform('taobao'), {
        reuseLocalChrome: true,
      });
      await vi.advanceTimersByTimeAsync(500);
      expect(await pending).toMatchObject({ accountId: 'fixture-buyer', cookies: [
        expect.objectContaining({ name: 'unb', domain: '.taobao.com' }),
      ] });
      expect(local.send.mock.calls.map(([method]) => method)).not.toContain('Network.setCookies');
      expect(buyer.send).toHaveBeenCalledWith('Network.setCookies', {
        cookies: [expect.objectContaining({ name: 'unb', secure: true, httpOnly: true, sameSite: 'Lax' })],
      }, 'regular-tab-session');
      expect(buyer.send.mock.calls.filter(([method, args]) =>
        method === 'Runtime.evaluate' && args?.expression?.includes('mtop.user.getUserSimple'),
      )).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('账号不符时不导入本机 Chrome 的会话', async () => {
    buyer = fixtureBrowser(homeUrl, false);
    await expect(loginTaobaoBuyer(getPlatform('taobao'), {
      reuseLocalChrome: true, expectedAccountId: 'another-buyer',
    })).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
    expect(buyer.send.mock.calls.map(([method]) => method)).not.toContain('Network.setCookies');
  });
  it('自动识别来源身份后，拒绝目标买家配置出现不同账号', async () => {
    vi.useFakeTimers();
    try {
      buyer = fixtureBrowser(loginUrl, false);
      local.state.buyer = 'source-buyer';
      const pending = loginTaobaoBuyer(getPlatform('taobao'), { reuseLocalChrome: true })
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(500);
      expect(await pending).toMatchObject({ code: 'IDENTITY_MISMATCH' });
    } finally { vi.useRealTimers(); }
  });

  it('来源有多个淘宝首页时不自动挑选或导入账号', async () => {
    buyer = fixtureBrowser(homeUrl, false);
    local.Target.getTargets.mockResolvedValue({ targetInfos: [
      { type: 'page', targetId: 'first', url: homeUrl },
      { type: 'page', targetId: 'second', url: homeUrl },
    ] });
    await expect(loginTaobaoBuyer(getPlatform('taobao'), { reuseLocalChrome: true }))
      .rejects.toThrow('保留一个已登录');
    expect(buyer.send.mock.calls.map(([method]) => method)).not.toContain('Network.setCookies');
  });

  it('导入后人工验证中断，同参重试重新核验来源并拒绝另一账号', async () => {
    vi.useFakeTimers();
    try {
      buyer = fixtureBrowser(loginUrl, false);
      const originalSend = buyer.send.getMockImplementation()!;
      buyer.send.mockImplementation(async (method, args) => {
        const result = await originalSend(method, args);
        if (method === 'Network.setCookies') buyer.state.verify = true;
        return result;
      });
      const first = loginTaobaoBuyer(getPlatform('taobao'), { reuseLocalChrome: true }).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(500);
      expect(await first).toMatchObject({ code: 'PLATFORM_VERIFICATION' });
      buyer.state.verify = false;
      buyer.state.buyer = 'other-buyer';
      await expect(loginTaobaoBuyer(getPlatform('taobao'), { reuseLocalChrome: true }))
        .rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
      buyer.state.buyer = local.state.buyer;
      await expect(loginTaobaoBuyer(getPlatform('taobao'), { reuseLocalChrome: true }))
        .resolves.toMatchObject({ accountId: local.state.buyer });
      expect(local.Target.getTargets).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });

});

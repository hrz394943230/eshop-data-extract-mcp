import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Protocol } from 'devtools-protocol';
import { getPlatform } from './platform-registry.js';
import { loginTaobaoBuyer } from './taobao-buyer-login.js';

const fs = vi.hoisted(() => ({ mkdir: vi.fn(), readFile: vi.fn(), realpath: vi.fn() }));
const cdp = vi.hoisted(() => vi.fn());
const launch = vi.hoisted(() => vi.fn());
vi.mock('node:fs/promises', () => ({ default: fs }));
vi.mock('chrome-remote-interface', () => ({ default: cdp }));
vi.mock('./chrome-launcher.js', () => ({ launchChrome: launch }));

const homeUrl = 'https://www.taobao.com/';
const verifyUrl = 'https://sec.taobao.com/verification';
const loginUrl = 'https://login.taobao.com/member/login.jhtml';
const buyerProfile = 'chrome-taobao-buyer';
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
  fs.realpath.mockImplementation(async p => p);
  fs.readFile.mockImplementation(async (p: string) => p.includes(buyerProfile)
    ? '54321\n/devtools/browser/a0b1c2\n' : '54322\n/devtools/browser/abcdef\n');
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
    expect(cdp).toHaveBeenCalledTimes(1);
    expect(launch).not.toHaveBeenCalled();
  });

  it('启动独立的持久配置并保留验证页，完成验证后复用同一标签', async () => {
    fs.readFile.mockRejectedValueOnce(new Error('not started'));
    buyer.state.url = verifyUrl;
    await expect(loginTaobaoBuyer(getPlatform('taobao'))).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(launch).toHaveBeenCalledWith(0, expect.stringContaining(buyerProfile));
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

  it('首次从授权本机 Chrome 读取指定账号，仅导入适用的淘宝会话并重新核验', async () => {
    vi.useFakeTimers();
    try {
      buyer = fixtureBrowser(loginUrl, false);
      local.state.cookies.push(
        { ...buyerCookie, name: 'out-of-scope', domain: '.example.org' },
        { ...buyerCookie, name: 'partitioned', partitionKey: 'https://example.org' },
      );
      const pending = loginTaobaoBuyer(getPlatform('taobao'), {
        reuseLocalChrome: true, expectedAccountId: 'fixture-buyer',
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
});

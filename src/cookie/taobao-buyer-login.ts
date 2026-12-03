import CDP from 'chrome-remote-interface';
import type { Protocol } from 'devtools-protocol';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { browserHasVerificationNotice, CdpPageError } from '../cdp/page-errors.js';
import { taobaoPageDefinition } from '../cdp/taobao-page.js';
import { CHROME_USER_DATA_DIR, DATA_DIR } from '../config.js';
import { launchChrome } from './chrome-launcher.js';
import type { PlatformDef } from './platform.js';
import { storedAccountIdPattern, type CookieEntry } from './types.js';

const homeUrl = 'https://www.taobao.com/';
const homeOrigin = new URL(homeUrl).origin;
const cookieUrls = [homeUrl, 'https://login.taobao.com/', 'https://item.taobao.com/',
  'https://detail.tmall.com/', 'https://www.tmall.com/'];
const buyerProfileDir = path.resolve(DATA_DIR, 'chrome-taobao-buyer');
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export interface BuyerLoginOptions {
  reuseLocalChrome?: boolean;
  expectedAccountId?: string;
}

function localChromeDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
    case 'win32':
      return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
        'Google', 'Chrome', 'User Data');
    default:
      return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'google-chrome');
  }
}

async function chromeProfileEndpoint(dir: string): Promise<string> {
  const [portText, endpoint] = (await fs.readFile(path.join(dir, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535 ||
      !/^\/devtools\/browser\/[a-f0-9-]+$/i.test(endpoint)) {
    throw new CdpPageError('CDP_UNAVAILABLE');
  }
  return `ws://127.0.0.1:${portText}${endpoint}`;
}

async function connectChromeProfile(dir: string): Promise<CDP.Client> {
  return CDP({ target: await chromeProfileEndpoint(dir), local: true });
}

/** Login and API workers share the dedicated buyer profile, never the merchant CDP port. */
export async function openBuyerChrome(allowLaunch = true): Promise<CDP.Client> {
  await fs.mkdir(buyerProfileDir, { recursive: true, mode: 0o700 });
  const buyerDir = await fs.realpath(buyerProfileDir);
  const otherDirs = await Promise.all([CHROME_USER_DATA_DIR, localChromeDir()].map(
    dir => fs.realpath(dir).catch(() => path.resolve(dir)),
  ));
  if (otherDirs.includes(buyerDir)) throw new Error('淘宝买家 Chrome 数据目录必须独立');
  const running = await connectChromeProfile(buyerDir).catch(() => undefined);
  if (running) return running;
  if (!allowLaunch) throw new CdpPageError('CDP_UNAVAILABLE');
  launchChrome(0, buyerDir);
  const deadline = Date.now() + 15_000;
  do {
    const browser = await connectChromeProfile(buyerDir).catch(() => undefined);
    if (browser) return browser;
    await wait(250);
  } while (Date.now() < deadline);
  throw new CdpPageError('CDP_UNAVAILABLE');
}

export async function connectBuyerPageTarget(targetId: string): Promise<CDP.Client> {
  const endpoint = new URL(await chromeProfileEndpoint(buyerProfileDir));
  endpoint.pathname = `/devtools/page/${encodeURIComponent(targetId)}`;
  return CDP({ target: endpoint.href, local: true });
}

function classify(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  const classification = taobaoPageDefinition.classify(parsed);
  if (classification === 'supported' && parsed.origin !== homeOrigin) return;
  return classification;
}

async function getProfileTabs(browser: CDP.Client) {
  const { browserContextIds } = await browser.Target.getBrowserContexts();
  const { targetInfos } = await browser.Target.getTargets();
  return targetInfos.filter(tab => tab.type === 'page' && !tab.subtype &&
    !browserContextIds.includes(tab.browserContextId ?? ''));
}

async function attach(browser: CDP.Client, targetId: string) {
  const { sessionId } = await browser.Target.attachToTarget({ targetId, flatten: true });
  return {
    async evaluate(expression: string) {
      const { result, exceptionDetails } = await browser.send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, timeout: 8_000,
      }, sessionId);
      if (exceptionDetails) throw new CdpPageError('PAGE_CHANGED');
      return result.value;
    },
    async frame() {
      return (await browser.send('Page.getFrameTree', undefined, sessionId)).frameTree.frame;
    },
    async cookies() {
      const { cookies } = await browser.send('Network.getCookies', { urls: cookieUrls }, sessionId);
      return cookies.filter(cookie => /^\.?([a-z0-9-]+\.)*(taobao|tmall)\.com$/i.test(cookie.domain) &&
        !cookie.partitionKey && !cookie.partitionKeyOpaque);
    },
    async focus() {
      await browser.send('Page.bringToFront', undefined, sessionId);
    },
    async navigate(url: string) {
      const result = await browser.send('Page.navigate', { url }, sessionId);
      if (result.errorText) throw new CdpPageError('PAGE_READ_FAILED');
    },
    async importCookies(cookies: Protocol.Network.Cookie[]) {
      await browser.send('Network.setCookies', { cookies: cookies.map(cookie => ({
        name: cookie.name, value: cookie.value, url: `https://${cookie.domain.replace(/^\./, '')}/`,
        ...(cookie.domain.startsWith('.') && { domain: cookie.domain }),
        path: cookie.path, secure: cookie.secure, httpOnly: cookie.httpOnly,
        sameSite: cookie.sameSite, priority: cookie.priority,
        ...(!cookie.session && cookie.expires > 0 && { expires: cookie.expires }),
      })) }, sessionId).catch(() => { throw new Error('无法在独立买家 Chrome 中登记本机会话'); });
    },
  };
}

type BuyerTab = Awaited<ReturnType<typeof attach>>;
type BuyerSession = { accountId: string; cookies: Protocol.Network.Cookie[] };
type PageState = BuyerSession | 'loading' | 'login' | 'expired';

async function inspectBuyer(tab: BuyerTab): Promise<PageState> {
  const frame = await tab.frame();
  const state = classify(frame.url);
  if (state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (!state) return 'loading';
  const info = await tab.evaluate(`({
    url: location.href,
    verifying: ${browserHasVerificationNotice},
    ready: typeof window.lib?.mtop?.request === 'function',
    loaded: document.readyState === 'complete'
  })`) as { url: string; verifying: boolean; ready: boolean; loaded: boolean };
  if (info.verifying || classify(info.url) === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (classify(info.url) !== state) throw new CdpPageError('PAGE_CHANGED');
  if (state === 'login') return 'login';
  const cookiesBefore = await tab.cookies();
  const unb = buyerIdCookie(cookiesBefore);
  if (!unb) return info.loaded ? 'expired' : 'loading';
  if (!info.ready) return 'loading';
  const { accountId } = await taobaoPageDefinition.identify({ evaluate: tab.evaluate, readCookies: async () => tab.cookies() }).catch(err => {
    if (err instanceof CdpPageError && err.code === 'AUTH_EXPIRED') return { accountId: '' };
    throw err;
  });
  const cookies = await tab.cookies();
  const after = await tab.frame();
  if (classify(after.url) === 'verification' || await tab.evaluate(browserHasVerificationNotice) === true) {
    throw new CdpPageError('PLATFORM_VERIFICATION');
  }
  if (frame.loaderId !== after.loaderId || frame.url !== after.url || unb !== buyerIdCookie(cookies)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
  return accountId ? { accountId, cookies } : 'expired';
}

function buyerIdCookie(cookies: Protocol.Network.Cookie[]) {
  return cookies.find(cookie => cookie.name === 'unb' && /^\.?taobao\.com$/.test(cookie.domain) && cookie.path === '/')?.value;
}

function assertAccount(session: BuyerSession, expected?: string) {
  if (expected && session.accountId !== expected) throw new CdpPageError('IDENTITY_MISMATCH');
  if (!storedAccountIdPattern.test(session.accountId)) throw new CdpPageError('AUTH_UNVERIFIED');
}

async function readLocalBuyer(expectedAccountId?: string): Promise<BuyerSession> {
  const browser = await connectChromeProfile(localChromeDir()).catch(() => {
    throw new Error('请在本机 Chrome 打开 chrome://inspect/#remote-debugging，启用远程调试后重试');
  });
  try {
    const tabs = await getProfileTabs(browser).catch(() => {
      throw new Error('请在本机 Chrome 允许远程调试连接后重试');
    });
    const home = tabs.filter(tab => classify(tab.url) === 'supported');
    if (home.length === 0 && tabs.some(tab => classify(tab.url) === 'verification')) {
      throw new CdpPageError('PLATFORM_VERIFICATION');
    }
    if (home.length !== 1) throw new Error('请在本机 Chrome 保留一个已登录指定买家账号的淘宝首页标签');
    const tab = await attach(browser, home[0].targetId);
    const state = await inspectBuyer(tab);
    if (typeof state === 'string') throw new Error('请先在本机 Chrome 的淘宝首页完成买家登录后重试');
    assertAccount(state, expectedAccountId);
    return state;
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function loginTaobaoBuyer(
  platform: PlatformDef, options: BuyerLoginOptions = {}, timeoutMs = 300_000,
): Promise<{ accountId: string; cookies: CookieEntry[]; cookieString: string; tokens: Record<string, string> }> {
  const { reuseLocalChrome } = options;
  // Re-check the explicitly selected source on every call, including verification retries.
  const local = reuseLocalChrome ? await readLocalBuyer(options.expectedAccountId) : undefined;
  const expectedAccountId = options.expectedAccountId ?? local?.accountId;
  const browser = await openBuyerChrome();
  try {
    const tabs = await getProfileTabs(browser);
    const existing = tabs.find(tab => classify(tab.url) === 'verification') ??
      tabs.find(tab => classify(tab.url) === 'login') ??
      tabs.find(tab => classify(tab.url) === 'supported');
    const { targetId } = existing ?? await browser.Target.createTarget({ url: homeUrl });
    const tab = await attach(browser, targetId);
    await tab.focus();
    const deadline = Date.now() + timeoutMs;
    const loginUrl = new URL(platform.seedUrl || 'https://login.taobao.com/member/login.jhtml');
    loginUrl.searchParams.set('redirectURL', homeUrl);
    let manualLogin = existing !== undefined && classify(existing.url) === 'login';
    let mayImport = Boolean(reuseLocalChrome);
    do {
      const state = await inspectBuyer(tab).catch(err => {
        if (err instanceof CdpPageError && err.code === 'PAGE_CHANGED') return 'loading' as const;
        throw err;
      });
      if (typeof state !== 'string') {
        assertAccount(state, expectedAccountId);
        const cookies = state.cookies.map(({ name, value, domain, path, expires }) => ({ name, value, domain, path, expires }));
        const taobaoCookies = cookies.filter(cookie => /(?:^|\.)taobao\.com$/i.test(cookie.domain));
        const cookieString = taobaoCookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
        const tokens = platform.extractTokens(new Map(taobaoCookies.map(cookie => [cookie.name, cookie])));
        return { accountId: state.accountId, cookies, cookieString, tokens };
      }
      if (state === 'expired' || state === 'login') {
        if (mayImport && local && !buyerIdCookie(await tab.cookies())) {
          mayImport = false;
          await tab.importCookies(local.cookies);
          await tab.navigate(homeUrl);
        } else if (!manualLogin) {
          manualLogin = true;
          if (state !== 'login') await tab.navigate(loginUrl.href);
        }
      }
      await wait(500);
    } while (Date.now() < deadline);
    throw new Error('等待淘宝买家登录超时。请在原 Chrome 标签完成登录后再次调用 login（platform=taobao）');
  } catch (err) {
    if (err instanceof CdpPageError || (err instanceof Error && !('request' in err))) throw err;
    throw new CdpPageError('PAGE_READ_FAILED');
  } finally {
    await browser.close().catch(() => {});
  }
}

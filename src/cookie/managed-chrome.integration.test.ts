import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';

const chromeInstalled = process.platform === 'darwin'
  ? existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  : process.platform === 'win32' ? existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
    : process.platform === 'linux' && existsSync('/usr/bin/google-chrome');

it.runIf(chromeInstalled)('switches to interactive login and back to headless on the same persistent profile', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-managed-chrome-'));
  const profile = path.join(root, 'chrome-merchant');
  vi.stubEnv('ESHOP_MCP_DATA_DIR', root);
  vi.stubEnv('CHROME_USER_DATA_DIR', undefined);
  vi.stubEnv('CDP_PORT', undefined);
  vi.resetModules();

  const browser = await import('./cdp-browser.js');
  const { chromeProfileEndpoint } = await import('./chrome-profile.js');
  const { finishManagedChromeLogin, retainMerchantChromeLogin, withBuyerBrowserRead, withChromeLogin } = await import('./managed-chrome.js');
  const { openBuyerChrome } = await import('./taobao-buyer-login.js');
  const buyerProfile = path.join(root, 'chrome-taobao-buyer');
  async function closeChrome(directory: string) {
    const endpoint = await chromeProfileEndpoint(directory).catch(() => undefined);
    const { default: CDP } = await import('chrome-remote-interface');
    const client = endpoint && await CDP({ target: endpoint.href, local: true }).catch(() => undefined);
    if (client) {
      await client.Browser.close().catch(() => {});
      await client.close().catch(() => {});
    }
    await vi.waitFor(async () => {
      await expect(fs.lstat(path.join(directory, 'SingletonLock'))).rejects.toMatchObject({ code: 'ENOENT' });
    }, { timeout: 5_000 });
  }

  try {
    expect(await browser.isCdpAvailable()).toBe(false);
    await expect(fs.stat(profile)).rejects.toMatchObject({ code: 'ENOENT' });
    await Promise.all([browser.ensureCdpAvailable(), browser.ensureCdpAvailable()]);
    const original = await chromeProfileEndpoint(profile);
    await fs.mkdir(buyerProfile);
    await fs.copyFile(path.join(profile, 'DevToolsActivePort'), path.join(buyerProfile, 'DevToolsActivePort'));
    try {
      await expect(browser.connectBrowserTarget()).rejects.toMatchObject({ code: 'CHROME_PROFILE_INVALID' });
    } finally {
      await fs.rm(buyerProfile, { recursive: true, force: true });
    }
    const client = await browser.connectBrowserTarget();
    try {
      expect((await client.Browser.getVersion()).userAgent).toContain('HeadlessChrome/');
      await client.Storage.setCookies({ cookies: [{
        name: 'fixture_session', value: 'fixture', url: 'http://localhost/',
        expires: Math.floor(Date.now() / 1000) + 3600,
      }] });
      const { targetId } = await client.Target.createTarget({ url: 'about:blank', background: true });
      const { sessionId } = await client.Target.attachToTarget({ targetId, flatten: true });
      try {
        await expect(withChromeLogin('merchant', () => browser.ensureCdpAvailable(), 'fixture-login'))
          .rejects.toMatchObject({ code: 'CHROME_MODE_BUSY' });
      } finally {
        await client.Target.detachFromTarget({ sessionId });
        await client.Target.closeTarget({ targetId });
      }
    } finally {
      await client.close();
    }

    const interactiveEndpoint = await withChromeLogin('merchant', async () => {
      await browser.ensureCdpAvailable();
      const login = await browser.connectBrowserTarget();
      try {
        expect((await login.Browser.getVersion()).userAgent).not.toContain('HeadlessChrome/');
        const first = await login.Target.createTarget({ url: 'about:blank' });
        const second = await login.Target.createTarget({ url: 'about:blank', background: true });
        await retainMerchantChromeLogin('fixture-login', { douyin_shop: first.targetId, douyin_compass: second.targetId });
        await login.Target.setDiscoverTargets({ discover: true });
        const destroyed = once(login, 'Target.targetDestroyed', { signal: AbortSignal.timeout(5_000) });
        const [, [closed]] = await Promise.all([login.Target.closeTarget(first), destroyed]);
        expect(closed.targetId).toBe(first.targetId);
        await login.Storage.setCookies({ cookies: [{
          name: 'fixture_interactive', value: 'fixture', url: 'http://localhost/',
        }] });
        return (await chromeProfileEndpoint(profile)).href;
      } finally {
        await login.close();
      }
    }, 'fixture-login');
    expect(interactiveEndpoint).not.toBe(original.href);
    await expect(browser.connectBrowserTarget(true)).rejects.toMatchObject({ code: 'LOGIN_IN_PROGRESS' });
    await expect(withChromeLogin('merchant', () => browser.ensureCdpAvailable(), 'different-login'))
      .rejects.toMatchObject({ code: 'LOGIN_IN_PROGRESS' });
    expect((await chromeProfileEndpoint(profile)).href).toBe(interactiveEndpoint);

    await withChromeLogin('merchant', async tabs => {
      expect(tabs).toEqual({ douyin_compass: expect.any(String) });
      await browser.finishMerchantChromeLogin();
    }, 'fixture-login');
    const restarted = await browser.connectBrowserTarget();
    try {
      expect((await chromeProfileEndpoint(profile)).href).not.toBe(interactiveEndpoint);
      expect((await restarted.Browser.getVersion()).userAgent).toContain('HeadlessChrome/');
      expect((await restarted.Storage.getCookies()).cookies).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'fixture_session', value: 'fixture', domain: 'localhost' }),
        expect.objectContaining({ name: 'fixture_interactive', value: 'fixture', domain: 'localhost' }),
      ]));
      await expect(fs.stat(path.join(root, 'chrome-taobao-buyer'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await restarted.close();
    }

    const merchantEndpoint = (await chromeProfileEndpoint(profile)).href;
    const initialBuyer = await openBuyerChrome();
    await initialBuyer.close();
    await withBuyerBrowserRead(async () => {
      await expect(withChromeLogin('buyer', async () => {
        const login = await openBuyerChrome();
        await login.close();
      })).rejects.toMatchObject({ code: 'CHROME_MODE_BUSY' });
    });
    await withChromeLogin('buyer', async () => {
      const login = await openBuyerChrome();
      try {
        expect((await login.Browser.getVersion()).userAgent).not.toContain('HeadlessChrome/');
        await login.Storage.setCookies({ cookies: [{
          name: 'buyer_fixture', value: 'fixture', url: 'http://localhost/',
        }] });
      } finally {
        await login.close();
      }
      await finishManagedChromeLogin('buyer');
    });
    const buyer = await openBuyerChrome(false);
    try {
      expect((await buyer.Browser.getVersion()).userAgent).toContain('HeadlessChrome/');
      expect((await buyer.Storage.getCookies()).cookies.map(cookie => cookie.name)).toEqual(['buyer_fixture']);
      expect((await chromeProfileEndpoint(profile)).href).toBe(merchantEndpoint);
    } finally {
      await buyer.close();
    }
  } finally {
    try {
      await Promise.all([closeChrome(profile), closeChrome(buyerProfile)]);
      await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      vi.unstubAllEnvs();
    }
  }
}, 40_000);

it.runIf(chromeInstalled && process.platform === 'darwin')('completes native login after the last window was closed', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-native-no-window-'));
  vi.stubEnv('ESHOP_MCP_DATA_DIR', root);
  vi.stubEnv('CHROME_USER_DATA_DIR', undefined);
  vi.stubEnv('CDP_PORT', undefined);
  vi.resetModules();
  const { completeNativeMerchantLogin, startNativeMerchantLogin } = await import('./managed-chrome.js');
  const loaded = new AbortController();
  const fixture = createServer((request, response) => {
    if (request.url === '/loaded') {
      response.end();
      loaded.abort();
      return;
    }
    response.setHeader('Content-Type', 'text/html');
    response.end('<script>fetch("/loaded").then(() => window.close())</script>');
  });
  fixture.listen(0, '127.0.0.1');
  let manual: Awaited<ReturnType<typeof startNativeMerchantLogin>> | undefined;
  try {
    await once(fixture, 'listening');
    const address = fixture.address();
    if (!address || typeof address === 'string') throw new Error('Fixture did not listen on TCP');
    const handoff = new AbortController();
    let handoffError: unknown;
    manual = await startNativeMerchantLogin(`http://127.0.0.1:${address.port}/`, async error => {
      handoffError = error;
      handoff.abort();
    });
    if (!loaded.signal.aborted) await once(loaded.signal, 'abort', { signal: AbortSignal.timeout(10_000) });
    const { stdout } = await promisify(execFile)('/usr/bin/swift', ['-e', `
      import CoreGraphics
      import Foundation
      let pid = Int(CommandLine.arguments[1])!
      let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
      print(windows.filter {
        ($0[kCGWindowOwnerPID as String] as? Int) == pid && ($0[kCGWindowLayer as String] as? Int) == 0
      }.count)
    `, String(manual.pid)], { timeout: 10_000 });
    expect(stdout.trim()).toBe('0');
    expect(manual.exitCode).toBeNull();
    expect(manual.signalCode).toBeNull();
    await completeNativeMerchantLogin(manual);
    if (!handoff.signal.aborted) await once(handoff.signal, 'abort', { signal: AbortSignal.timeout(10_000) });
    expect(handoffError).toBeUndefined();
  } finally {
    if (manual && manual.exitCode === null && manual.signalCode === null) manual.kill('SIGTERM');
    fixture.closeAllConnections();
    await new Promise<void>(resolve => fixture.close(() => resolve()));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
    vi.unstubAllEnvs();
  }
}, 35_000);

it.runIf(chromeInstalled)('hands off an ordinary Chrome login to headless Chrome with the original session', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-native-login-'));
  vi.stubEnv('ESHOP_MCP_DATA_DIR', root);
  vi.stubEnv('CHROME_USER_DATA_DIR', undefined);
  vi.stubEnv('CDP_PORT', undefined);
  vi.resetModules();
  const loaded = new AbortController();
  const restoredPrompt = new AbortController();
  const restoredLoginPage = new AbortController();
  let webdriver: string | undefined;
  const fixture = createServer((request, response) => {
    if (request.url === '/prompt') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<script>if (!navigator.webdriver) fetch("/prompt-restored")</script>');
    } else if (request.url === '/prompt-restored') {
      response.end();
      restoredPrompt.abort();
    } else if (request.url?.startsWith('/loaded?')) {
      const value = new URL(request.url, 'http://localhost').searchParams.get('webdriver');
      if (value === 'true') restoredLoginPage.abort();
      else {
        webdriver = value ?? undefined;
        loaded.abort();
      }
      response.end();
    } else {
      if (!request.headers['user-agent']?.includes('HeadlessChrome/')) {
        response.setHeader('Set-Cookie', 'native_fixture=present; Path=/; HttpOnly');
      }
      response.setHeader('Content-Type', 'text/html');
      response.end('<script>fetch("/loaded?webdriver=" + navigator.webdriver)</script>');
    }
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const address = fixture.address();
  if (!address || typeof address === 'string') throw new Error('Fixture did not listen on TCP');
  const entry = `http://127.0.0.1:${address.port}/`;
  const { completeNativeMerchantLogin, startNativeMerchantLogin, withChromeProfileLogin } = await import('./managed-chrome.js');
  const browser = await import('./cdp-browser.js');
  const { readAuthorizedPage } = await import('../cdp/page-session.js');
  let manual: Awaited<ReturnType<typeof startNativeMerchantLogin>> | undefined;
  let resume!: () => void;
  let fail!: (error: unknown) => void;
  const resumed = new Promise<void>((resolve, reject) => { resume = resolve; fail = reject; });
  let disposed = false;
  try {
    await browser.ensureCdpAvailable();
    await withChromeProfileLogin('merchant', async () => {
      await expect(withChromeProfileLogin('merchant', async () => {}))
        .rejects.toMatchObject({ code: 'LOGIN_IN_PROGRESS' });
    });
    const initial = await browser.connectBrowserTarget();
    try {
      const { targetId } = await initial.Target.createTarget({ url: 'about:blank' });
      const promptPage = await browser.connectPageTarget(targetId);
      try {
        await promptPage.Page.enable();
        const navigated = once(promptPage, 'Page.frameNavigated', { signal: AbortSignal.timeout(5_000) });
        await Promise.all([navigated, promptPage.Page.navigate({ url: entry + 'prompt' })]);
      } finally { await promptPage.close(); }
    } finally { await initial.close(); }
    manual = await startNativeMerchantLogin(entry, async () => {
      if (disposed) return;
      try {
        const client = await browser.connectBrowserTarget(true);
        try {
          expect((await client.Browser.getVersion()).userAgent).toContain('HeadlessChrome/');
          const { cookies } = await client.Storage.getCookies();
          expect(cookies).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: 'native_fixture', value: 'present', domain: '127.0.0.1' }),
          ]));
          if (!restoredLoginPage.signal.aborted) {
            await once(restoredLoginPage.signal, 'abort', { signal: AbortSignal.timeout(5_000) });
          }
          const owned = await browser.createOwnedPageTarget(client, { url: 'about:blank', background: true });
          const page = await browser.connectPageTarget(owned);
          try {
            await page.Page.enable();
            const navigated = once(page, 'Page.frameNavigated', { signal: AbortSignal.timeout(5_000) });
            await Promise.all([navigated, page.Page.navigate({ url: entry })]);
            const definition = {
              classify: (url: URL) => url.href === entry ? 'supported' as const : undefined,
              identify: async () => ({ accountId: 'native-account' }),
              prepare: vi.fn(async () => {}),
            };
            const read = () => readAuthorizedPage(definition, { tabId: owned }, async (_page, _id, identity) => identity);
            await expect(read()).rejects.toMatchObject({ code: 'TAB_NOT_FOUND' });
            await expect(browser.withLoginPage(owned, read)).resolves.toEqual({ accountId: 'native-account' });
            expect(definition.prepare).toHaveBeenCalledOnce();
          } finally {
            await page.close();
            await browser.closeOwnedPageTarget(client, owned);
          }
        } finally {
          await client.Browser.close().catch(() => {});
          await client.close().catch(() => {});
        }
        resume();
      } catch (error) { fail(error); }
    });
    if (!loaded.signal.aborted) await once(loaded.signal, 'abort', { signal: AbortSignal.timeout(15_000) });
    if (!restoredPrompt.signal.aborted) await once(restoredPrompt.signal, 'abort', { signal: AbortSignal.timeout(5_000) });
    expect(webdriver).toBe('false');
    await expect(browser.connectBrowserTarget(true)).rejects.toMatchObject({ code: 'CHROME_NATIVE_LOGIN_PENDING' });
    await expect(withChromeProfileLogin('merchant', async () => {}))
      .rejects.toMatchObject({ code: 'CHROME_NATIVE_LOGIN_PENDING' });
    await expect(startNativeMerchantLogin(entry, async () => {})).rejects.toMatchObject({ code: 'CHROME_NATIVE_LOGIN_PENDING' });
    await completeNativeMerchantLogin(manual);
    expect(manual.exitCode !== null || manual.signalCode !== null).toBe(true);
    await resumed;
    await expect(fs.stat(path.join(root, 'chrome-taobao-buyer'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    disposed = true;
    if (manual && manual.exitCode === null && manual.signalCode === null) manual.kill('SIGTERM');
    fixture.closeAllConnections();
    await new Promise<void>(resolve => fixture.close(() => resolve()));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
    vi.unstubAllEnvs();
  }
}, 40_000);

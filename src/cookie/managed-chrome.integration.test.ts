import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const chromeInstalled = process.platform === 'darwin'
  ? existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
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
        await login.Target.closeTarget(first);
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

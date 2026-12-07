import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import CDP from 'chrome-remote-interface';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PageDefinition } from './page-session.js';

const executable = process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome';

describe.skipIf(!existsSync(executable))('managed API execution in a real browser', () => {
  let chrome: ChildProcess;
  let profile: string;
  let origin: string;
  let port: number;
  let server: http.Server;
  let browser: CDP.Client;
  let readSession: typeof import('./page-session.js').readManagedSessionPage;
  let account = 'seller-a';
  let requests = 0;
  const previousPort = process.env.CDP_PORT;
  const definition: PageDefinition = {
    classify(url) { return url.origin === origin ? (url.pathname === '/verify' ? 'verification' : url.pathname === '/login' ? 'login' : 'supported') : undefined; },
    async identify(page) {
      return await page.evaluate('(async () => (await fetch("/identity")).json())()') as { accountId: string };
    },
  };

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      if (request.url === '/identity') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ accountId: account })); }
      else if (request.url === '/report') { requests++; response.setHeader('Content-Type', 'application/json'); response.end('{"total":3,"rows":[1,2,3]}'); }
      else if (request.url === '/bootstrap-verification') {
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end('<!doctype html><body><script>setTimeout(() => document.body.insertAdjacentHTML("beforeend", \'<div role="alert">请完成安全验证</div>\'), 100)</script>');
      }
      else { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>API context</title>'); }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
    profile = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-managed-api-'));
    chrome = spawn(executable, ['--headless=new', '--remote-debugging-port=0', '--enable-automation', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-default-apps', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const endpoint = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chrome did not announce its debugger endpoint')), 15_000);
      let stderr = '';
      chrome.stderr!.on('data', chunk => {
        stderr += String(chunk);
        const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      chrome.once('error', error => { clearTimeout(timer); reject(error); });
      chrome.once('exit', () => { clearTimeout(timer); reject(new Error('Chrome exited before startup')); });
    });
    port = Number(new URL(endpoint).port);
    process.env.CDP_PORT = String(port);
    vi.resetModules();
    ({ readManagedSessionPage: readSession } = await import('./page-session.js'));
    browser = await CDP({ target: endpoint });
  }, 25_000);

  afterAll(async () => {
    await browser?.Browser.close().catch(() => {});
    await browser?.close().catch(() => {});
    if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => { chrome.kill('SIGKILL'); resolve(); }, 5_000);
        chrome.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    }
    await new Promise<void>(resolve => server?.close(() => resolve()) ?? resolve());
    if (profile) await fs.rm(profile, { recursive: true, force: true });
    if (previousPort === undefined) delete process.env.CDP_PORT; else process.env.CDP_PORT = previousPort;
  });

  it('requests API data with duplicate background tabs, then with no platform tabs', async () => {
    const targets = await Promise.all([1, 2].map(() => browser.Target.createTarget({ url: origin, background: true })));
    const query = () => readSession(definition, new URL(origin), { accountId: 'seller-a' },
      page => page.evaluate('(async () => (await fetch("/report")).json())()'));
    expect(await query()).toEqual({ total: 3, rows: [1, 2, 3] });
    for (const { targetId } of targets) await browser.Target.closeTarget({ targetId });
    expect(await query()).toEqual({ total: 3, rows: [1, 2, 3] });
    expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url.startsWith(origin))).toHaveLength(0);
  });

  it('does not request a report under another business identity', async () => {
    const before = requests;
    account = 'seller-b';
    try {
      await expect(readSession(definition, new URL(origin), { accountId: 'seller-a' },
        page => page.evaluate('fetch("/report")'))).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
      expect(requests).toBe(before);
    } finally { account = 'seller-a'; }
  });

  it('allows only an opted-in bare fragment through both browser and frame guards', async () => {
    const routerDefinition = { ...definition, ignoreEmptyFragment: true };
    expect(await readSession(routerDefinition, new URL(origin), { accountId: 'seller-a' }, async page => {
      await page.evaluate('(() => { history.replaceState(null, "", location.href + "#"); return true; })()');
      const data = await page.evaluate('(async () => (await fetch("/report")).json())()');
      await page.evaluate('(() => { history.replaceState(null, "", location.href.slice(0, -1)); return true; })()');
      return data;
    })).toMatchObject({ total: 3 });
    for (const suffix of ['#report', '?aavid=other', '##']) {
      const before = requests;
      await expect(readSession(routerDefinition, new URL(origin), { accountId: 'seller-a' }, async page => {
        await page.evaluate(`(() => { history.replaceState(null, "", location.href + ${JSON.stringify(suffix)}); return true; })()`);
        return page.evaluate('fetch("/report")');
      })).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
      expect(requests).toBe(before);
    }
    await expect(readSession(definition, new URL(origin), { accountId: 'seller-a' }, page =>
      page.evaluate('(() => { history.replaceState(null, "", location.href + "#"); return true; })()')))
      .rejects.toMatchObject({ code: 'PAGE_CHANGED' });
    const before = requests;
    await expect(readSession(routerDefinition, new URL(origin), { accountId: 'seller-a' }, async (page, targetId) => {
      const control = await CDP({ port, target: targetId });
      try {
        await control.Page.enable();
        const loaded = control.Page.loadEventFired();
        await control.Page.reload();
        await loaded;
      } finally { await control.close(); }
      return page.evaluate('fetch("/report")');
    })).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
    expect(requests).toBe(before);
  });

  it('waits for platform bootstrap before making identity or report requests', async () => {
    const prepared: PageDefinition = {
      ...definition,
      async prepare(page) {
        await page.evaluate('new Promise(resolve => setTimeout(() => { globalThis.apiBootstrapReady = true; resolve(true); }, 75))');
      },
      async identify(page) {
        expect(await page.evaluate('globalThis.apiBootstrapReady === true')).toBe(true);
        return definition.identify(page);
      },
    };
    expect(await readSession(prepared, new URL(origin), { accountId: 'seller-a' },
      page => page.evaluate('(async () => (await fetch("/report")).json())()'))).toMatchObject({ total: 3 });
  });

  it('rejects an identity change during the request and cleans its page', async () => {
    try {
      await expect(readSession(definition, new URL(origin), { accountId: 'seller-a' }, async page => {
        const data = await page.evaluate('(async () => (await fetch("/report")).json())()');
        account = 'seller-b';
        return data;
      })).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
      expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url.startsWith(origin))).toHaveLength(0);
    } finally { account = 'seller-a'; }
  });

  it('preserves and resumes the original verification document without creating another tab', async () => {
    const { CdpPageError } = await import('./page-errors.js');
    let originalTarget = '';
    await expect(readSession(definition, new URL(origin), { accountId: 'seller-a' }, async (page, target) => {
      originalTarget = target;
      await page.evaluate('(() => { history.replaceState(null, "", "/verify"); return true; })()');
      throw new CdpPageError('PLATFORM_VERIFICATION');
    })).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url.startsWith(origin)))
      .toMatchObject([{ targetId: originalTarget, url: `${origin}/verify` }]);
    const read = vi.fn();
    await expect(readSession(definition, new URL(origin), { accountId: 'seller-a' }, read))
      .rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(read).not.toHaveBeenCalled();
    // Simulate the platform finishing the user's manual verification in that document.
    const page = await CDP({ port, target: originalTarget });
    try { await page.Runtime.evaluate({ expression: 'history.replaceState(null, "", "/"); window.manualStepComplete = true' }); }
    finally { await page.close(); }
    expect(await readSession(definition, new URL(origin), { accountId: 'seller-a' }, async (page, target) => {
      expect(target).toBe(originalTarget);
      return page.evaluate('window.manualStepComplete === true', 'main');
    })).toBe(true);
    expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url.startsWith(origin))).toHaveLength(0);
  });

  it('preserves a same-document verification raised during actual WXT bootstrap', async () => {
    const { wxtPageDefinition } = await import('../wxt/api/cdp-session.js');
    const url = new URL('/bootstrap-verification', origin);
    const read = vi.fn();
    await expect(readSession({ ...definition, prepare: wxtPageDefinition.prepare }, url, { accountId: 'seller-a' }, read))
      .rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(read).not.toHaveBeenCalled();
    const targets = (await browser.Target.getTargets()).targetInfos.filter(target => target.url === url.href);
    expect(targets).toHaveLength(1);
    // Resume the retained target through the normal fixture after the manual step.
    expect(await readSession(definition, url, { accountId: 'seller-a' }, async (_page, targetId) => targetId))
      .toBe(targets[0].targetId);
    expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url === url.href)).toHaveLength(0);
  });

  it('serializes concurrent verification attempts and resumes one retained document', async () => {
    const { CdpPageError } = await import('./page-errors.js');
    const targets: string[] = [];
    const query = () => readSession(definition, new URL(origin), { accountId: 'seller-a' }, async (_page, target) => {
      targets.push(target);
      throw new CdpPageError('PLATFORM_VERIFICATION');
    });
    const results = await Promise.allSettled([query(), query()]);
    expect(results.every(result => result.status === 'rejected' && result.reason.code === 'PLATFORM_VERIFICATION')).toBe(true);
    expect(new Set(targets).size).toBe(1);
    expect((await browser.Target.getTargets()).targetInfos.filter(target => target.url.startsWith(origin))).toHaveLength(1);
    await readSession(definition, new URL(origin), { accountId: 'seller-a' }, async () => true);
  });
});

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import CDP from 'chrome-remote-interface';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PageDefinition } from '../cdp/page-session.js';

function chromePath(): string {
  switch (process.platform) {
    case 'darwin':
      return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    case 'win32':
      return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    default:
      return '/usr/bin/google-chrome';
  }
}

async function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('无法分配 CDP 测试端口'));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitForBrowser(
  port: number,
  child: ChildProcess,
  stderr: () => string,
): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      await CDP.Version({ port });
      return;
    } catch {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `实验 Chrome 启动后退出（exit=${child.exitCode}, signal=${child.signalCode}）\n${stderr()}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(
    `实验 Chrome 未能在端口 ${port} 启动\n${stderr()}`,
  );
}

async function waitForExit(
  child: ChildProcess,
  timeoutMs = 5_000,
): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

const executable = chromePath();
const canRun = existsSync(executable);

function pageHtml(state: 'active' | 'expired' | 'verification' | 'unknown', title: string): string {
  const ret = {
    active: 'SUCCESS::调用成功',
    expired: 'FAIL_SYS_SESSION_EXPIRED::登录已失效',
    verification: 'FAIL_SYS_USER_VALIDATE::请验证',
    unknown: 'FAIL_SYS_TOKEN_EXOIRED::签名过期',
  }[state];
  return `<!doctype html><html><head><meta charset="utf-8">${title ? `<title>${title}</title>` : ''}</head><body>
    <p id="short">可见的商品正文</p><span hidden>不显示的文本</span>
    <p style="opacity:0"><span>fixture-transparent-data</span></p>
    <p style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">
      fixture-clipped-data
    </p>
    <div style="position:relative;width:100px;height:20px;overflow:hidden">
      <span style="position:absolute;top:100px">fixture-overflow-data</span>
    </div>
    <script type="application/json">"fixture-hidden-data"</script>
    <p>${'甲'.repeat(11990)}🙂后续没有返回</p>
    <script>
      window.lib = { mtop: { request: async ({ api, v, data }) => {
        if (api !== 'mtop.user.getUserSimple' || v !== '1.0' || Object.keys(data).length) throw new Error('unexpected probe');
        return { ret: [${JSON.stringify(ret)}], data: { nick: 'fixture-private-account', csrf: 'fixture-secret' } };
      } } };
    </script></body></html>`;
}

function resultCode(result: Awaited<ReturnType<Client['callTool']>>): unknown {
  expect(result.isError).toBe(true);
  const content = result.content;
  if (!Array.isArray(content) || content[0]?.type !== 'text') throw new Error('MCP error content is missing');
  return JSON.parse(content[0].text).code;
}

describe.skipIf(!canRun)('Chrome CDP browser integration', () => {
  let child: ChildProcess;
  let profileDir: string;
  let port: number;
  let previousPort: string | undefined;
  let isCdpAvailable: () => Promise<boolean>;
  let openPage: (url: string) => Promise<void>;
  let readAuthorizedPage: typeof import('../cdp/page-session.js').readAuthorizedPage;
  let listSupportedPages: typeof import('../cdp/page-session.js').listSupportedPages;
  let browserTargets: typeof import('./cdp-browser.js');

  beforeAll(async () => {
    port = await reservePort();
    profileDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'eshop-cdp-zero-target-integration-'),
    );
    previousPort = process.env.CDP_PORT;
    process.env.CDP_PORT = String(port);

    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--no-startup-window',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-default-apps',
      '--disable-extensions',
      '--disable-component-extensions-with-background-pages',
    ];
    if (process.platform === 'linux') {
      args.push('--no-sandbox', '--disable-dev-shm-usage');
    }

    let chromeStderr = '';
    child = spawn(executable, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      chromeStderr = `${chromeStderr}${chunk}`.slice(-8_000);
    });

    await waitForBrowser(port, child, () => chromeStderr);
    ({ isCdpAvailable, openPage } = await import('./cdp.js'));
    ({ readAuthorizedPage, listSupportedPages } = await import('../cdp/page-session.js'));
    browserTargets = await import('./cdp-browser.js');
  }, 20_000);

  afterAll(async () => {
    try {
      const version = await CDP.Version({ port });
      const browser = await CDP({ target: version.webSocketDebuggerUrl });
      try {
        await browser.Browser.close();
      } finally {
        await browser.close().catch(() => {});
      }
    } catch {
      // Browser may already be closed after a failed test.
    }

    if (!(await waitForExit(child))) {
      child.kill('SIGTERM');
      await waitForExit(child);
    }
    await fs.rm(profileDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });

    if (previousPort === undefined) delete process.env.CDP_PORT;
    else process.env.CDP_PORT = previousPort;
  });

  it('识别零 Target Browser 并创建首个页面', async () => {
    expect((await CDP.List({ port })).filter(target => target.type === 'page')).toHaveLength(0);
    await expect(isCdpAvailable()).resolves.toBe(true);

    await openPage('about:blank');

    const targets = (await CDP.List({ port })).filter(target => target.type === 'page');
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      type: 'page',
      url: 'about:blank',
    });
  });

  it('通过 MCP stdio 选择真实 Chrome 标签并按契约读取页面资源', async () => {
    const target = await CDP.New({ port, url: 'about:blank' });
    const page = await CDP({ port, target: target.id });
    const mcp = new Client({ name: 'browser-resource-integration', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
      env: { CDP_PORT: String(port) },
      stderr: 'ignore',
    });
    const call = (name: string, args: Record<string, unknown> = {}) => mcp.callTool({ name, arguments: args });
    let state: Parameters<typeof pageHtml>[0] = 'active';
    let title = '测试商品';
    try {
      await page.Page.enable();
      await page.Fetch.enable({ patterns: [{ urlPattern: '*', resourceType: 'Document' }] });
      page.Fetch.requestPaused(({ requestId }) => {
        void page.Fetch.fulfillRequest({
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
          body: Buffer.from(pageHtml(state, title)).toString('base64'),
        });
      });
      async function visit(url: string) {
        const loaded = page.Page.loadEventFired();
        await page.Page.navigate({ url });
        await loaded;
      }

      const productUrl = 'https://item.taobao.com/item.htm?id=123&csrf=fixture-secret#sensitive';
      await visit(productUrl);
      await mcp.connect(transport);
      const { tools } = await mcp.listTools();
      const tool = tools.find(({ name }) => name === 'browser_read_page');
      expect(tool?.inputSchema.required).toEqual(['resource']);
      expect(tool?.outputSchema?.properties).toHaveProperty('result');
      expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
        'tb_search', 'tb_item_detail', 'tb_item_reviews', 'tb_item_qa', 'tb_login',
      ]));

      const listed = await call('browser_list_tabs');
      const tab = { tab_id: target.id, title: '测试商品', url: 'https://item.taobao.com/item.htm' };
      expect(listed.structuredContent).toEqual({ tabs: [tab], truncated: false });
      expect((await mcp.callTool({ name: 'browser_list_tabs' })).structuredContent)
        .toEqual(listed.structuredContent);
      expect(JSON.stringify(listed)).not.toContain('fixture-secret');
      await page.Page.bringToFront();
      const meta = await call('browser_read_page', { resource: 'metadata' });
      expect(meta.structuredContent).toEqual({ result: { resource: 'metadata', ...tab } });

      const args = { tab_id: target.id };
      const body = await call('browser_read_page', { ...args, resource: 'body' });
      expect(body.structuredContent).toEqual({
        result: {
          ...args, resource: 'body', text: `可见的商品正文\n\n${'甲'.repeat(11990)}`, truncated: true,
        },
      });
      await page.Runtime.evaluate({ expression: 'document.body.style.display = "contents"' });
      const flattened = await call('browser_read_page', { ...args, resource: 'body' });
      expect(flattened.structuredContent).toEqual(body.structuredContent);
      await page.Runtime.evaluate({ expression: 'document.body.style.display = ""' });
      const empty = await call('browser_read_page', { ...args, resource: 'selection' });
      expect(empty.structuredContent).toEqual({
        result: { ...args, resource: 'selection', text: '', truncated: false },
      });
      await page.Runtime.evaluate({
        expression: 'getSelection().selectAllChildren(document.getElementById("short"))',
      });
      const selected = await call('browser_read_page', { ...args, resource: 'selection' });
      expect(selected.structuredContent).toEqual({
        result: { ...args, resource: 'selection', text: '可见的商品正文', truncated: false },
      });
      await page.Runtime.evaluate({ expression: 'document.body.style.display = "none"' });
      for (const resource of ['body', 'selection']) {
        const hidden = await call('browser_read_page', { ...args, resource });
        expect(JSON.stringify(hidden)).not.toContain('fixture-hidden-data');
        expect(hidden.structuredContent).toEqual({
          result: { ...args, resource, text: '', truncated: false },
        });
        expect(JSON.stringify(hidden)).not.toContain('fixture-secret');
      }
      const badInput = await call('browser_read_page', { ...args, resource: 'html', expression: 'document.cookie' });
      expect(badInput.isError).toBe(true);
      expect(resultCode(await call('browser_read_page', { tab_id: 'missing', resource: 'body' }))).toBe('TAB_NOT_FOUND');

      title = '';
      await visit(productUrl.replace('123', 'untitled'));
      const untitled = await call('browser_list_tabs');
      expect(JSON.stringify(untitled)).not.toContain('fixture-secret');
      expect(JSON.stringify(untitled)).not.toContain('sensitive');
      expect(untitled.structuredContent).toEqual({ tabs: [{ ...tab, title: '' }], truncated: false });

      title = '测试商品';
      for (const [next, code] of [
        ['expired', 'AUTH_EXPIRED'], ['verification', 'PLATFORM_VERIFICATION'], ['unknown', 'AUTH_UNVERIFIED'],
      ] as const) {
        state = next;
        await visit(productUrl.replace('123', next));
        const failure = await call('browser_read_page', { ...args, resource: 'body' });
        expect(resultCode(failure)).toBe(code);
        expect(JSON.stringify(failure)).not.toContain('fixture-private-account');
        expect((await call('browser_list_tabs')).structuredContent).toEqual({
          tabs: [{ ...tab, title: '' }], truncated: false,
        });
      }
      const isolatedBrowser = await browserTargets.connectBrowserTarget();
      try {
        const { browserContextId: isolatedContext } = await isolatedBrowser.Target.createBrowserContext();
        try {
          const { targetId: isolatedId } = await isolatedBrowser.Target.createTarget({
            url: 'about:blank', browserContextId: isolatedContext,
          });
          const isolated = await CDP({ port, target: isolatedId });
          try {
            await isolated.Page.enable();
            await isolated.Fetch.enable({ patterns: [{ urlPattern: '*', resourceType: 'Document' }] });
            isolated.Fetch.requestPaused(({ requestId }) => {
              void isolated.Fetch.fulfillRequest({
                requestId,
                responseCode: 200,
                responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
                body: Buffer.from(pageHtml('active', '旧隔离工作页')).toString('base64'),
              });
            });
            const loaded = isolated.Page.loadEventFired();
            await isolated.Page.navigate({ url: 'https://item.taobao.com/item.htm?id=legacy-worker' });
            await loaded;
            expect((await call('browser_list_tabs')).structuredContent).toEqual({
              tabs: [{ ...tab, title: '' }], truncated: false,
            });
            expect(resultCode(await call('browser_read_page', { tab_id: isolatedId, resource: 'body' }))).toBe('TAB_NOT_FOUND');
          } finally {
            await isolated.close();
          }
        } finally {
          await isolatedBrowser.Target.disposeBrowserContext({ browserContextId: isolatedContext });
        }
      } finally {
        await isolatedBrowser.close();
      }
      await visit('https://item.taobao.com.example.org/item.htm');
      expect(resultCode(await call('browser_read_page', { ...args, resource: 'body' }))).toBe('PAGE_UNSUPPORTED');
      expect((await call('browser_list_tabs')).structuredContent).toEqual({ tabs: [], truncated: false });
    } finally {
      await mcp.close();
      await page.close();
      await CDP.Close({ port, id: target.id });
    }
  }, 20_000);

  it('工作页沿用来源浏览器会话并校验店铺，成功或失败都只关闭任务页面', async () => {
    let origin = '';
    let workStarted: (() => void) | undefined;
    const fixture = http.createServer((req, res) => {
      if (req.url === '/close-before-load') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.write('<!doctype html><body>');
        workStarted?.();
        return;
      }
      if (req.url === '/still-loading.js') {
        setTimeout(() => res.end(''), 350);
        return;
      }
      if (req.url === '/redirect-login' || req.url === '/redirect-verification') {
        const path = req.url.replace('/redirect-', '/');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><script>location.replace(${JSON.stringify(path)})</script><script src="/still-loading.js"></script>`);
        return;
      }
      const account = req.headers.cookie?.match(/account=(owner|other)/)?.[1] ?? '';
      const store = req.url === '/wrong-store' ? 'other-store' : 'owner-store';
      if (req.url === '/source') res.setHeader('Set-Cookie', 'account=owner; HttpOnly; Path=/');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><meta name="account" content="${req.url === '/source' ? 'owner' : account}">
        <meta name="store" content="${store}"><p>work page</p>`);
    });
    await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve));
    const address = fixture.address() as net.AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
    const browser = await CDP({ target: (await CDP.Version({ port })).webSocketDebuggerUrl });
    let sourceId: string | undefined;
    try {
      ({ targetId: sourceId } = await browser.Target.createTarget({ url: 'about:blank' }));
      const { targetId: otherId } = await browser.Target.createTarget({ url: 'about:blank' });
      const source = await CDP({ port, target: sourceId });
      try {
        await source.Page.enable();
        const loaded = source.Page.loadEventFired();
        await source.Page.navigate({ url: `${origin}/source` });
        await loaded;
        const definition: PageDefinition = {
          classify(url) {
            if (url.origin !== origin) return;
            if (url.pathname === '/login') return 'login';
            if (url.pathname === '/verification') return 'verification';
            return 'supported';
          },
          async identify(page) {
            return await page.evaluate(`({
              accountId: document.querySelector('meta[name=account]').content,
              storeId: document.querySelector('meta[name=store]').content,
            })`) as { accountId: string; storeId: string };
          },
        };
        const getIds = async () => (await browser.Target.getTargets()).targetInfos
          .filter(target => target.type === 'page')
          .map(target => target.targetId)
          .sort();
        const initialIds = await getIds();
        const selection = { tabId: sourceId, expectedIdentity: { accountId: 'owner', storeId: 'owner-store' } };
        const read = async (page: Parameters<Parameters<typeof readAuthorizedPage>[2]>[0]) => {
          expect(await getIds()).toHaveLength(initialIds.length + 1);
          const visible = await listSupportedPages(definition);
          expect(visible.map(target => target.targetId)).toEqual([sourceId]);
          return page.evaluate('location.pathname');
        };
        await expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/work', origin),
        }, read)).resolves.toBe('/work');
        expect(await getIds()).toEqual(initialIds);
        await expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/wrong-store', origin),
        }, () => Promise.reject(new Error('read should never run')))).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
        expect(await getIds()).toEqual(initialIds);
        for (const [path, code] of [
          ['/redirect-login', 'AUTH_EXPIRED'],
          ['/redirect-verification', 'PLATFORM_VERIFICATION'],
        ]) {
          await expect(readAuthorizedPage(definition, {
            ...selection, workUrl: new URL(path, origin),
          }, read)).rejects.toMatchObject({ code });
          expect(await getIds()).toEqual(initialIds);
        }
        const started = new Promise<void>(resolve => { workStarted = resolve; });
        const interrupted = expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/close-before-load', origin),
        }, read)).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
        await started;
        const workId = (await getIds()).find(id => !initialIds.includes(id));
        if (!workId) throw new Error('Work tab did not open');
        await browser.Target.closeTarget({ targetId: workId });
        await interrupted;
        expect(await getIds()).toEqual(initialIds);
        await expect(readAuthorizedPage(definition, selection, async page => {
          await source.Runtime.evaluate({ expression: 'history.pushState(null, "", "/changed")' });
          return page.evaluate('document.body.innerText');
        })).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
        expect(await getIds()).toEqual(initialIds);

        const ownedContext = await browserTargets.createOwnedBrowserContext(browser);
        try {
          const { targetId: isolatedId } = await browser.Target.createTarget({
            url: 'about:blank', browserContextId: ownedContext.browserContextId,
          });
          const isolated = await CDP({ port, target: isolatedId });
          try {
            await isolated.Page.enable();
            const loaded = isolated.Page.loadEventFired();
            await isolated.Page.navigate({ url: `${origin}/source` });
            await loaded;
            const target = await browser.Target.getTargetInfo({ targetId: isolatedId });
            expect(target.targetInfo.url).toBe(`${origin}/source`);
            const visible = await listSupportedPages(definition);
            expect(visible.map(page => page.targetId)).toEqual([sourceId]);
            await expect(readAuthorizedPage(definition, { tabId: isolatedId }, read))
              .rejects.toMatchObject({ code: 'TAB_NOT_FOUND' });
          } finally {
            await isolated.close();
          }
        } finally {
          await browserTargets.disposeOwnedBrowserContext(browser, ownedContext.browserContextId);
        }
        expect(await getIds()).toEqual(initialIds);
      } finally {
        await source.close();
        await browser.Target.closeTarget({ targetId: otherId });
      }
    } finally {
      if (sourceId) await browser.Target.closeTarget({ targetId: sourceId });
      await browser.close();
      await new Promise<void>(resolve => fixture.close(() => resolve()));
    }
  }, 20_000);
});

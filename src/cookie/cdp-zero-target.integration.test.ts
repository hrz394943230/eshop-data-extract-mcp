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
      if (location.search.includes('ssr=true')) {
        const partial = location.search.includes('ssr_partial=true');
        window.__ICE_APP_CONTEXT__ = { loaderData: { home: { data: { res: {
          item: {
            itemId: '123', title: '测试商品', images: ['//img.alicdn.com/main.jpg'],
            ...(location.search.includes('ssr_no_video=true') ? {} : {
              videos: [{ videoUrl: '//cloud.video.taobao.com/desktop-demo.mp4?token=fixture-secret' }],
            }),
          },
          seller: { pcShopUrl: '//shop77.taobao.com', shopName: '桌面店铺' },
          skuBase: {
            props: [{ pid: '1', name: '颜色', values: [
              { vid: '2', name: '桌面蓝', image: '//img.alicdn.com/blue.jpg' },
              { vid: '3', name: '桌面红', image: '//img.alicdn.com/red.jpg' },
            ] }],
            skus: [{ skuId: '101', propPath: '1:2' }, ...(partial ? [{ skuId: '102', propPath: '1:3' }] : [])],
          },
          skuCore: { sku2info: {
            '101': { price: { priceText: '18.90' }, quantity: '5' },
            ...(partial ? { '102': { price: { priceText: '' }, quantity: '2' } } : {}),
          } },
          componentsVO: { priceVO: { price: { priceText: '18.90' } } },
        } } } } };
      }
      window.pcDetailReads = 0;
      window.lib = { mtop: { request: async ({ api, v, data }) => {
        if (api === 'mtop.taobao.detail.getdetail' && v === '6.0' &&
            data.itemNumId === new URL(location.href).searchParams.get('id')) {
          if (location.search.includes('expire_mid_read=true')) return { ret: ['FAIL_SYS_SESSION_EXPIRED'] };
          if (location.search.includes('rate_limited=true')) return { ret: ['FAIL_SYS_TRAFFIC::fixture-secret'] };
          return { ret: ['SUCCESS'], data: {
            item: { itemId: '123', title: '测试商品', categoryId: '42', categoryName: '帆布包', sellCount: '已售 100+',
              images: ['https://img.alicdn.com/main.jpg?token=fixture-secret', 'https://outside.example/alicdn.com/path'],
            },
            trade: { privateBuyerData: 'fixture-secret', padding: 'x'.repeat(2000001) },
            seller: { shopId: '77', shopName: '测试店铺' },
            apiStack: [{ value: JSON.stringify({ price: { price: { priceText: '19.90' } },
              ...(location.search.includes('wrong_stack=true') ? { item: { item_id: '456' } } : {}),
            }) }],
          } };
        }
        if (api === 'mtop.taobao.detail.getdesc' && v === '6.0') {
          if (location.search.includes('verify_secondary=true')) return { ret: ['FAIL_SYS_USER_VALIDATE'] };
          if (location.search.includes('detail_desc_limit=true')) return { ret: ['FAIL_SYS_TRAFFIC'] };
          const media = location.search.includes('oversized=true')
            ? ('<img src="https://img.alicdn.com/' + 'x'.repeat(1980) + '">').repeat(1100)
            : '<img src="data:image/gif;base64,AAAA" data-src="https://img.alicdn.com/detail.jpg?token=fixture-secret">';
          const unrelated = '<iframe src="https://img.alicdn.com/not-an-image"></iframe>' +
            '<img src="https://outside.example/alicdn.com/not-an-image">' + 'x'.repeat(2000001);
          return { ret: ['SUCCESS'], data: { sellerId: '99', pcDescContent: unrelated + media } };
        }
        if (api === 'mtop.taobao.pcdetail.data.get' && v === '1.0') {
          window.pcDetailReads++;
          const extra = location.search.includes('pc_extra=true');
          return { ret: ['SUCCESS'], data: {
            ...(location.search.includes('wrong_pc_root=true') ? { itemId: '456' } : {}),
            item: {
              ...(location.search.includes('wrong_pc=true') ? { itemId: '456' } : {}),
              videos: [{ videoUrl: '//cloud.video.taobao.com/demo.mp4?token=fixture-secret' }],
            },
            skuBase: {
              props: [{ pid: '1', name: '颜色', values: [
                { vid: '2', name: '蓝色', image: '//img.alicdn.com/blue.jpg?token=fixture-secret' },
                ...(extra ? [{ vid: '4', name: 'PC 绿' }] : []),
              ] }],
              skus: [{ skuId: '101', propPath: '1:2' }, ...(extra ? [{ skuId: '103', propPath: '1:4' }] : [])],
            },
            skuCore: { sku2info: {
              '101': { price: { priceText: '19.90' }, quantity: '5' },
              '102': { price: { priceText: '29.90' }, quantity: '8' },
              ...(extra ? { '103': { price: { priceText: '32.90' }, quantity: '9' } } : {}),
            } },
          } };
        }
        if (api !== 'mtop.user.getUserSimple' || v !== '1.0' || Object.keys(data).length) throw new Error('unexpected probe');
        return { ret: [${JSON.stringify(ret)}], data: { nick: 'fixture-private-account', csrf: 'fixture-secret' } };
      } } };
    </script></body></html>`;
}

function resultCode(result: Awaited<ReturnType<Client['callTool']>>): unknown {
  expect(result.isError).toBe(true);
  return jsonContent(result).code;
}

function jsonContent(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  const content = result.content;
  if (!Array.isArray(content) || content[0]?.type !== 'text') throw new Error('MCP error content is missing');
  return JSON.parse(content[0].text);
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
      '--headless=new',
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

  it('tb_login 保留独立 Chrome 验证标签并核验本机 Chrome 首次接入', async () => {
    const dataDir = path.join(profileDir, 'buyer-mcp-data');
    const localHome = path.join(profileDir, 'buyer-fixture-home');
    const localChromeDir = process.platform === 'darwin'
      ? path.join(localHome, 'Library', 'Application Support', 'Google', 'Chrome')
      : process.platform === 'win32'
        ? path.join(localHome, 'Google', 'Chrome', 'User Data')
        : path.join(localHome, 'google-chrome');
    await fs.mkdir(localChromeDir, { recursive: true });
    const { webSocketDebuggerUrl } = await CDP.Version({ port });
    await fs.writeFile(path.join(localChromeDir, 'DevToolsActivePort'),
      `${port}\n${new URL(webSocketDebuggerUrl).pathname}\n`);
    const buyerProfileDir = path.join(dataDir, 'chrome-taobao-buyer');
    const buyerChrome = spawn(executable, [
      '--remote-debugging-port=0', `--user-data-dir=${buyerProfileDir}`,
      '--headless=new', '--no-startup-window', '--no-first-run', '--no-default-browser-check',
      ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    ], { stdio: 'ignore' });
    const mcp = new Client({ name: 'buyer-login-integration', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
      env: {
        CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: dataDir,
        HOME: localHome, LOCALAPPDATA: localHome, XDG_CONFIG_HOME: localHome,
      },
      stderr: 'ignore',
    });
    let browser: CDP.Client | undefined;
    let page: CDP.Client | undefined;
    let sourcePage: CDP.Client | undefined;
    let sourceTab: string | undefined;
    try {
      const activePortFile = path.join(buyerProfileDir, 'DevToolsActivePort');
      const activePort = () => fs.readFile(activePortFile, 'utf8').catch(() => '');
      await expect.poll(activePort, { timeout: 10_000 }).toMatch(/^\d+\r?\n\/devtools\/browser\/[a-f0-9-]+/i);
      const [portText, endpoint] = (await activePort()).trim().split(/\r?\n/);
      browser = await CDP({ target: `ws://127.0.0.1:${portText}${endpoint}`, local: true });
      const { targetId } = await browser.Target.createTarget({ url: 'about:blank' });
      page = await CDP({ port: Number(portText), target: targetId });
      async function mockHome(client: CDP.Client) {
        await client.Page.enable();
        await client.Fetch.enable({ patterns: [{ urlPattern: '*', resourceType: 'Document' }] });
        client.Fetch.requestPaused(({ requestId }) => {
          void client.Fetch.fulfillRequest({
            requestId, responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
            body: Buffer.from(pageHtml('active', '买家会话')).toString('base64'),
          });
        });
      }
      async function visit(client: CDP.Client, url: string) {
        const loaded = client.Page.loadEventFired();
        await client.Page.navigate({ url });
        await loaded;
      }

      await mockHome(page);
      await visit(page, 'https://sec.taobao.com/verification');
      await mcp.connect(transport);
      const request = { name: 'tb_login', arguments: { expected_account_id: 'fixture-private-account' } };
      const pending = await mcp.callTool(request);
      expect(pending.isError).not.toBe(true);
      expect(jsonContent(pending)).toMatchObject({ success: false, status: 'waiting_for_verification' });
      expect(existsSync(path.join(dataDir, 'cookies', 'taobao'))).toBe(false);
      expect((await browser.Target.getTargets()).targetInfos).toContainEqual(expect.objectContaining({
        targetId, url: 'https://sec.taobao.com/verification',
      }));

      await page.Network.setCookie({
        name: 'unb', value: 'fixture-buyer-only', domain: '.taobao.com', path: '/', secure: true,
      });
      await visit(page, 'https://www.taobao.com/');
      const ready = await mcp.callTool(request);
      expect(ready.isError).not.toBe(true);
      expect(jsonContent(ready)).toMatchObject({ success: true, accountId: 'fixture-private-account' });
      const snapshot = await fs.readFile(path.join(dataDir, 'cookies', 'taobao', 'fixture-private-account.json'), 'utf8');
      expect(JSON.parse(snapshot)).toMatchObject({ authSource: 'tb_login', cookieString: 'unb=fixture-buyer-only' });
      expect((await browser.Target.getTargets()).targetInfos.filter(tab => tab.type === 'page')).toHaveLength(1);

      // A signed-out dedicated profile can be seeded from the same account in local Chrome.
      await page.Network.deleteCookies({ name: 'unb', domain: '.taobao.com', path: '/' });
      sourceTab = (await CDP.New({ port, url: 'about:blank' })).id;
      sourcePage = await CDP({ port, target: sourceTab });
      await mockHome(sourcePage);
      await sourcePage.Network.setCookie({
        name: 'unb', value: 'fixture-local-session', domain: '.taobao.com', path: '/', secure: true, httpOnly: true,
      });
      await sourcePage.Network.setCookie({
        name: 'outside', value: 'fixture-unrelated-cookie', url: 'https://example.org/', secure: true,
      });
      await visit(sourcePage, 'https://www.taobao.com/');
      const reused = await mcp.callTool({
        ...request, arguments: { ...request.arguments, reuse_local_chrome: true },
      });
      expect(reused.isError).not.toBe(true);
      expect(jsonContent(reused)).toMatchObject({ success: true, accountId: 'fixture-private-account' });
      const { cookies: buyerCookies } = await page.Network.getCookies({ urls: ['https://www.taobao.com/', 'https://example.org/'] });
      expect(buyerCookies).toEqual([expect.objectContaining({
        name: 'unb', value: 'fixture-local-session', domain: '.taobao.com', secure: true, httpOnly: true,
      })]);
    } finally {
      await mcp.close();
      await sourcePage?.close().catch(() => {});
      if (sourceTab) await CDP.Close({ port, id: sourceTab }).catch(() => {});
      await page?.close().catch(() => {});
      await browser?.Browser.close().catch(() => {});
      await browser?.close().catch(() => {});
      if (!(await waitForExit(buyerChrome))) {
        buyerChrome.kill('SIGTERM');
        await waitForExit(buyerChrome);
      }
    }
  }, 20_000);

  it('通过 MCP stdio 选择真实 Chrome 标签并按契约读取页面资源', async () => {
    const dataDir = path.join(profileDir, 'mcp-data');
    const buyerDir = path.join(dataDir, 'cookies', 'taobao');
    await fs.mkdir(buyerDir, { recursive: true });
    await fs.writeFile(path.join(buyerDir, 'buyer.json'), JSON.stringify({
      platformId: 'taobao', accountId: 'fixture-private-account', authSource: 'tb_login',
      updatedAt: new Date().toISOString(), cookies: [], cookieString: '', csrfId: '', tokens: {},
    }));
    const target = await CDP.New({ port, url: 'about:blank' });
    const page = await CDP({ port, target: target.id });
    const mcp = new Client({ name: 'browser-resource-integration', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
      env: { CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: dataDir, TAOBAO_BACKEND: 'cdp' },
      stderr: 'ignore',
    });
    const call = (name: string, args: Record<string, unknown> = {}) => mcp.callTool({ name, arguments: args });
    let state: Parameters<typeof pageHtml>[0] = 'active';
    let title = '测试商品';
    try {
      await page.Page.enable();
      await page.Fetch.enable({ patterns: [{ urlPattern: '*' }] });
      let pageBody: string | undefined;
      page.Fetch.requestPaused(({ requestId, resourceType }) => {
        if (resourceType !== 'Document') {
          void page.Fetch.failRequest({ requestId, errorReason: 'BlockedByClient' });
          return;
        }
        void page.Fetch.fulfillRequest({
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
          body: Buffer.from(pageBody ?? pageHtml(state, title)).toString('base64'),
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
        'tb_search', 'tb_search_current_page', 'tb_item_detail', 'tb_item_reviews', 'tb_item_qa', 'tb_login',
      ]));
      expect(tools.find(tool => tool.name === 'tb_item_detail')?.inputSchema.properties).toHaveProperty('item_id');
      expect(tools.find(tool => tool.name === 'tb_search_current_page')?.inputSchema.properties).toHaveProperty('tab_id');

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
      const detail = await call('tb_item_detail', args);
      expect(detail.isError).not.toBe(true);
      expect(JSON.stringify(detail)).not.toContain('fixture-secret');
      expect(jsonContent(detail)).toMatchObject({
        item_id: '123',
        detail_url: 'https://item.taobao.com/item.htm?id=123',
        category_name: '帆布包',
        shop: { id: '77', name: '测试店铺' },
        sales_text: '已售 100+',
        images: ['https://img.alicdn.com/main.jpg'],
        desc_images: ['https://img.alicdn.com/detail.jpg'],
        videos: [{ url: 'https://cloud.video.taobao.com/demo.mp4', cover_url: null }],
        skus: [{ sku_id: '101', price: '19.90', image: 'https://img.alicdn.com/blue.jpg',
          options: [{ name: '颜色', value: '蓝色', image: 'https://img.alicdn.com/blue.jpg' }] }],
      });
      expect(jsonContent(await call('tb_item_detail'))).toMatchObject({ item_id: '123' });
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
      await visit(productUrl.replace('123', '123&oversized=true'));
      expect(resultCode(await call('tb_item_detail', args))).toBe('PAGE_RESULT_TOO_LARGE');
      await visit(productUrl.replace('123', '123&expire_mid_read=true'));
      expect(resultCode(await call('tb_item_detail', args))).toBe('AUTH_EXPIRED');
      await visit(productUrl.replace('123', '123&rate_limited=true'));
      const limited = await call('tb_item_detail', { item_id: '123' });
      expect(resultCode(limited)).toBe('RATE_LIMITED');
      expect(JSON.stringify(limited)).not.toContain('fixture-secret');
      await visit(productUrl.replace('123', '123&detail_desc_limit=true'));
      expect(jsonContent(await call('tb_item_detail', args))).toMatchObject({
        item_id: '123', desc_images: [], source_status: { description: 'rate_limited' },
      });
      await visit(productUrl.replace('123', '123&verify_secondary=true'));
      expect(resultCode(await call('tb_item_detail', args))).toBe('PLATFORM_VERIFICATION');
      await visit(productUrl.replace('123', '123&ssr=true'));
      const desktop = jsonContent(await call('tb_item_detail', args));
      expect(desktop).toMatchObject({
        shop: { id: '77', name: '桌面店铺' }, price: '18.90',
        skus: [{ sku_id: '101', price: '18.90', options: [{ value: '桌面蓝' }] }],
        videos: [{ url: 'https://cloud.video.taobao.com/desktop-demo.mp4' }],
        source_status: { sku: 'available' },
      });
      expect(jsonContent(await call('tb_item_detail', { item_id: '123' }))).toEqual(desktop);
      const pcReads = await page.Runtime.evaluate({ expression: 'window.pcDetailReads', returnByValue: true });
      expect(pcReads.result.value).toBe(2);
      await visit(productUrl.replace('123', '123&ssr=true&ssr_no_video=true'));
      expect(jsonContent(await call('tb_item_detail', args))).toMatchObject({
        skus: [{ sku_id: '101', price: '18.90' }],
        videos: [{ url: 'https://cloud.video.taobao.com/demo.mp4' }],
      });
      for (const wrongSource of ['wrong_pc', 'wrong_pc_root', 'wrong_stack']) {
        await visit(productUrl.replace('123', '123&' + wrongSource + '=true'));
        expect(resultCode(await call('tb_item_detail', args))).toBe('IDENTITY_MISMATCH');
      }
      await visit(productUrl.replace('123', '123&ssr=true&pc_extra=true'));
      expect(jsonContent(await call('tb_item_detail', args))).toMatchObject({ skus: [
        { sku_id: '101', price: '18.90', options: [{ value: '桌面蓝' }] },
        { sku_id: '103', price: '32.90', options: [{ value: 'PC 绿' }] },
      ] });
      await visit(productUrl.replace('123', '123&ssr=true&ssr_partial=true'));
      expect(jsonContent(await call('tb_item_detail', args))).toMatchObject({
        skus: [
          { sku_id: '101', price: '18.90', options: [{ value: '桌面蓝' }] },
          { sku_id: '102', price: '29.90', quantity: 2, options: [{ value: '桌面红' }] },
        ],
      });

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
      await visit('https://detail.tmall.com/wow/z/app/tbpc/pc-detail-ssr-2025/home/_____tmd_____/page/login_jump');
      expect(resultCode(await call('tb_item_detail', args))).toBe('AUTH_EXPIRED');

      state = 'active';
      const searchUrl = 'https://s.taobao.com/search?q=canvas&sort=_price&start_price=10&end_price=40&csrf=fixture-secret';
      pageBody = pageHtml(state, '搜索结果').replace('</body>', `
        <main id="content_items_wrapper">
          <article data-item-id="123">
            <a href="https://detail.tmall.com/item.htm?id=123&amp;token=fixture-secret"><h2>蓝色帆布包</h2></a>
            <span class="priceInt--fixture">19</span><span class="priceFloat--fixture">.90</span>
            <span class="realSales--fixture">已售 100+</span><span class="shopName--fixture">测试店铺</span>
            <img width="20" height="20" src="https://img.alicdn.com/shop.jpg">
            <div style="visibility:hidden">
              <img class="mainP4pPic--fixture" width="28" height="18" src="https://img.alicdn.com/p4p.png">
              <img class="mainImg--fixture" width="40" height="40" src="https://img.alicdn.com/demo.jpg?token=fixture-secret">
            </div>
          </article>
          <article data-item-id="456">
            <a href="https://item.taobao.com/item.htm?id=456"><h2><span>广告</span>宣传纸</h2></a>
            <span hidden>广告</span>
            <svg class="adIcon" width="10" height="10"><rect width="10" height="10"></rect></svg>
          </article>
          <a class="doubleCardWrapperAdapt--fixture" href="https://click.simba.taobao.com/cc_im?id=fixture-secret">
            <h2>第三件商品</h2>
            <img class="mainP4pPic--fixture" width="28" height="18" src="https://img.alicdn.com/p4p.png">
            <img class="mainImg--fixture" width="40" height="40" src="https://img.alicdn.com/tracked-ad.jpg">
          </a>
          <div class="doubleCardWrapper--fixture">
            <a href="https://click.simba.taobao.com/cc_im?id=fixture-secret"><h2>第四件商品</h2></a>
            <a hidden href="https://item.taobao.com/item.htm?id=789&amp;token=fixture-secret">备用链接</a>
            <img class="mainP4pPic--fixture" width="28" height="18" src="https://img.alicdn.com/p4p.png">
            <img class="mainImg--fixture" width="40" height="40" src="https://img.alicdn.com/confirmed-ad.jpg">
          </div>
        </main></body>`);
      await visit(searchUrl);
      const search = await call('tb_search_current_page', args);
      expect(search.structuredContent).toMatchObject({
        query: 'canvas', sort: 'price_asc', filters: { price_min: '10', price_max: '40' },
        status: 'results', truncated: false,
        items: [
          { item_id: '123', item_url: 'https://detail.tmall.com/item.htm?id=123',
            title: '蓝色帆布包', price: '19.90', sales_text: '已售 100+', shop_name: '测试店铺',
            placement: 'ad', ad_creative_url: 'https://img.alicdn.com/demo.jpg' },
          { item_id: '456', title: '广告宣传纸', placement: 'unknown', ad_creative_url: null },
          { item_id: null, item_url: null, title: '第三件商品', placement: 'ad',
            ad_creative_url: 'https://img.alicdn.com/tracked-ad.jpg' },
          { item_id: '789', item_url: 'https://item.taobao.com/item.htm?id=789', title: '第四件商品', placement: 'ad',
            ad_creative_url: 'https://img.alicdn.com/confirmed-ad.jpg' },
        ],
      });
      expect(JSON.stringify(search)).not.toContain('fixture-secret');
      pageBody = pageBody.replace('</main>', `</main><script>window.__last_search_params = {
        q: '%E5%B8%86%E5%B8%83%E5%8C%85', sort: '_sale', start_price: 15, end_price: null,
      };</script>`);
      await visit(searchUrl.replace('canvas', 'draft'));
      expect((await call('tb_search_current_page', args)).structuredContent).toMatchObject({
        query: '帆布包', sort: 'sales', filters: { price_min: '15', price_max: null },
      });
      pageBody = pageHtml(state, '搜索结果').replace('</body>',
        '<main id="content_wrapper"><svg class="EmptyIcon" width="10" height="10"><rect width="10" height="10"></rect></svg>' +
        '<p role="status">暂无搜索结果</p></main>' +
        '<aside><article data-item-id="123"><a href="https://item.taobao.com/item.htm?id=123">推荐商品</a></article></aside></body>');
      await visit(searchUrl.replace('canvas', 'missing'));
      expect((await call('tb_search_current_page', args)).structuredContent).toMatchObject({ status: 'empty', items: [] });
      pageBody = pageHtml(state, '搜索结果');
      await visit(searchUrl.replace('canvas', 'unrecognized'));
      expect((await call('tb_search_current_page', args)).structuredContent).toMatchObject({ status: 'unrecognized', items: [] });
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
      if (req.url === '/alias') {
        res.writeHead(302, { Location: '/work' });
        res.end();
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
        await expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/alias', origin), matchesWorkUrl: url => url.pathname === '/work',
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
  it('生意参谋主动报表复用店铺登记并核对范围、周期、精度和人工验证', async () => {
    const origin = 'https://sycm.taobao.com';
    const account = 'fixture-sycm-trend-account';
    const store = '63001';
    const token = 'fixture-native-trend-private&scope=yes';
    const cookie = '17289123549001';
    const readiness = '/oneauth/api/commDateByLocation.json';
    const trend = '/portal/coreIndex/new/trend/v3.json';
    const realtime = '/portal/live/new/index/overview/v3.json';
    const traffic = '/flow/new/guide/trend/overview.json';
    const trade = '/bda/tradinganaly/overview/get_summary.json';
    const sourcesPath = '/flow/v3/overview/shopFlowSourceTop/v4.json';
    const rankingPath = '/cc/item/view/top.json';
    const categoriesPath = '/mc/common/free/getCateInfo.json';
    const marketOverviewPath = '/mc/cate/mining/analysis/detail.json';
    const coreDailyPath = '/portal/coreIndex/new/overview/v3.json';
    const promoPath = '/portal/board/grow/factor/overview.json';
    const searchWordsPath = '/flow/v4/shop/wordAide/drainageSearch.json';
    const productOverviewPath = '/cc/item/sale/overview.json';
    const productTrendPath = '/cc/item/sale/trend.json';
    const productSkuPath = '/cc/item/sale/sku/list.json';
    const productSourcesPath = '/flow/item/source/tree/support.json';
    const marketItemsPath = '/mc/mq/mkt/item/offline/rank.json';
    const marketTrafficPath = '/mc/mq/mkt/item/offline/rank/search.json';
    const marketCartPath = '/mc/mq/mkt/item/offline/rank/purpose.json';
    const marketShopsPath = '/mc/mq/mkt/shop/offline/rank.json';
    const marketSearchPath = '/mc/mq/mkt/keyword/rank/pro.json';
    const marketSegmentsPath = '/mc/mq/mkt/priceSeg/list.json';
    const insightBandsPath = '/mc/mq/mkt/cate/insights/priceseg/analysis.json';
    const insightBandItemsPath = '/mc/mq/mkt/cate/insights/priceseg/item/hotsale.json';
    const insightAttrPath = '/mc/mq/cate/insights/prop/list.json';
    const insightValuesPath = '/mc/mq/cate/insights/prop/detail.json';
    const insightHotAttrsPath = '/mc/mq/cate/insights/prop/hotitem/security.json';
    const monitoredPath = '/mc/ci/free/config/rival/shop/getMonitoredListExcludeGreatShop.json';
    const rivalPerformancePath = '/mc/ci/free/v2/shop/monitor/listShop/page.json';
    const rivalMetricsPath = '/mc/mq/rivalShop/analysis/getCoreIndexes.json';
    const rivalTrendPath = '/mc/mq/rivalShop/analysis/getCoreTrend.json';
    const rivalTopPath = '/mc/mq/rivalShop/analysis/getTopItems/page.json';
    const rivalActivityPath = '/mc/mq/mkt/offline/rival/operation/summary.json';
    const lossItemsPath = '/mc/free/ci/item/view/drain/recognition.json';
    const lossTargetsPath = '/mc/free/ci/shop/getRivalDrain.json';
    const shopProfilePath = '/portal/shop/getMainCateInfo.json';
    const paths: string[] = [];
    const requests: Array<Record<string, string>> = [];
    const target = await CDP.New({ port, url: 'about:blank' });
    const page = await CDP({ port, target: target.id });
    const client = new Client({ name: 'sycm-daily-trend', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
      env: { CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: path.join(profileDir, 'sycm-daily-trend') }, stderr: 'ignore',
    });
    const call = (end_date?: string) => client.callTool({ name: 'sycm_get_shop_daily_trend', arguments: { tab_id: target.id, end_date } });
    const today = () => client.callTool({ name: 'sycm_get_shop_realtime_overview', arguments: { tab_id: target.id } });
    const overview = (args: { period?: string; end_date?: string } = {}) => client.callTool({
      name: 'sycm_get_shop_period_overview', arguments: { tab_id: target.id, ...args },
    });
    const sources = (args: { limit?: number; period?: string } = {}) => client.callTool({
      name: 'sycm_get_shop_traffic_sources', arguments: { tab_id: target.id, ...args },
    });
    const rankings = (args: { page?: number; page_size?: number; sort_by?: string } = {}) => client.callTool({
      name: 'sycm_get_shop_product_ranking', arguments: { tab_id: target.id, ...args },
    });
    const categories = (args: { limit?: number; query?: string; leaf_only?: boolean } = {}) => client.callTool({
      name: 'sycm_list_market_categories', arguments: { tab_id: target.id, ...args },
    });
    const market = (category_id: string) => client.callTool({
      name: 'sycm_get_market_category_overview', arguments: { tab_id: target.id, category_id },
    });
    const shopMetric = (name: string, args: Record<string, string | number | string[]> = {}) => client.callTool({
      name, arguments: { tab_id: target.id, ...args },
    });
    const register = () => client.callTool({ name: 'merchant_platform_login', arguments: { platform: 'sycm', tab_id: target.id } });
    const evaluate = (expression: string) => page.Runtime.evaluate({ expression, returnByValue: true });
    const lastDates = [Date.parse('2026-11-28T16:00:00Z'), Date.parse('2026-11-29T16:00:00Z')];
    let readinessResponse: unknown = { content: { code: 0, data: { flow_monitor_overview: { updateDay: '2026-11-30' } } } };
    let trendResponse: unknown = { code: 0, data: { shopId: Number(store), self: { statDate: lastDates,
      payAmt: ['precise-amount', 0], uv: [90, '0'], payRate: ['0.03122', 0], payByrCnt: [0, '2.00'], rfdSucAmt: [cookie, 12.2],
      netPaymentAmount: [-5.5, 0], olderPayAmt: [token, '4.500'], unregistered: [{ token }, { cookie }] } } };
    let afterReadiness = '';
    let afterRealtime = '';
    let changeTrendCookie = false;
    const rawResponses: Partial<Record<string, string>> = {};
    let realtimeResponse: unknown = { code: 0, data: { data: { today: { payAmt: { value: '12.30' }, uv: 0, payOrdCnt: 2,
      payAmtRfdRate: '0.125', netPaymentAmount: -0.75, shopCustomer: token } } } };
    let trafficResponse: unknown = { code: 0, data: { shopId: store, dateRange: '2026-11-24|2026-11-30',
      uv: { value: 200 }, cartByrCnt: 0, avgPv: '1.25', payAmt: '100.05', newUv: cookie } };
    let tradeResponse: unknown = { code: 0, data: { startDate: '2026-11-24', endDate: '2026-11-30', orderAmt: '116.55',
      orderBuyerCnt: '2.0', orderRate: '0.3', orderToPayRate: '0.95' } };
    let sourceResponse: unknown = { code: 0, data: [
      { pageId: 'search', pageName: { value: '手淘搜索' }, uv: { value: '200' }, payRate: '0.005', children: [
        { pageId: 'sub-search', pageName: '搜索子来源', uv: 0, payByrCnt: 1 },
        { pageId: 'filtered-sub-search', pageName: cookie, uv: 1, children: [{ pageName: '不可重挂的来源', uv: 99 }] },
      ] },
      { pageId: 'recs', pageName: '推荐', uv: 3 },
    ] };
    let rankResponse: unknown = { code: 0, data: { recordCount: 5, page: 2, pageSize: 2, orderBy: 'itmUv', data: [
      { item: { itemId: 'precise-item-id', title: '测试商品' }, itmUv: 12, payAmt: { value: 'precise-amount' }, itemCartCnt: 0 },
      { itemId: '9007199254740997', itmUv: 8, itmPv: 11, stayTimeAvg: '0.25' },
    ] } };
    const marketCategoryId = '9007199254740995';
    const initialCategoryResponse = { content: { code: 0, data: [
      [0, 500, '家用', 1, 'free', 'N'], [500, 'precise-item-id', '家纺', 2, 'free', 'Y'], [500, 502, cookie, 2, 'free', 'Y'],
    ] } };
    let categoryResponse: unknown = initialCategoryResponse;
    let marketResponse: unknown = { code: 0, data: { cateId: marketCategoryId, data: [
      { cateId: '501', cateName: '其他类目', payByrCnt: '0' },
      { cateId: marketCategoryId, cateName: { value: '家纺' }, payByrCnt: { value: '7500 ~ 1万' }, payOrdAmtRate: '10% ~ 15%',
        payAmtGrowRate: '-5% ~ 0%', supplyDemandRate: 0 },
    ] } };
    let coreDailyResponse: unknown = { code: 0, data: { self: { shopId: store, statDate: '2026-11-28', rfdSucAmt: '18.40',
      payShopRfdAmt: '9.90', netPaymentAmount: '-1.50', rfdFinshDur: '0.5', cartCnt: 0, uv: 23 },
    rivalAvg: { payAmt: 900 } } };
    let promoResponse: unknown = { code: 0, data: { self: { totalPromoSpend: '4.99', clicks: 0, tROI: '3.15', newPortalAdPayAmt: '15.72' } } };
    let searchWordResponse: unknown = { code: 0, data: { recordCount: 3, page: 1, data: [
      { seKeyword: { value: '家用抱枕' }, uv: 8, goodsCartByrCnt: 0, payAmt: '15.05' }, { seKeyword: cookie, uv: 99 },
    ] } };
    const ownedProduct = '9007199254740997';
    let productOverviewResponse: unknown = { code: 0, data: { itemId: ownedProduct, shopId: store, payAmt: '7.40',
      visitCartRate: '0.125', visitCltRate: '0.007', itemCartCnt: 0, crtItmQty: 3 } };
    let productTrendResponse: unknown = { code: 0, data: { itemId: ownedProduct, itmUv: [10, 0], payAmt: ['14.50', null] } };
    let productSkuResponse: unknown = { code: 0, data: { itemId: ownedProduct, page: 2, pageSize: 1, recordCount: 3, data: [
      { itemId: ownedProduct, skuId: { value: 'precise-item-id' }, skuName: { value: '大小：小' }, payAmt: '5.00', cartCnt: 0 },
    ] } };
    let productSourcesResponse: unknown = { code: 0, data: { itemId: ownedProduct, data: [
      { pageId: 'rec', pageName: '宝贝推荐', uv: 0, payByrCnt: 3, itemId: ownedProduct },
    ] } };
    let marketRankResponse: unknown = { code: 0, data: { cateId: marketCategoryId, rankType: 'flow', priceSeg: '0', recordCount: 3,
      data: [{ cateRankId: { value: 3, cycleCqc: -2 }, itemId: { value: 'precise-item-id' }, item: { title: '榜单商品' },
        shop: { title: '市场店铺', b2CShop: true }, searchUv: '100 ~ 200', uv: '7500 ~ 1万', isSelfItem: { value: false } }] } };
    let marketShopResponse: unknown = { code: 0, data: [{ cateRankId: { value: 1 }, shop: { title: '案例商店', b2CShop: false,
      shopUrl: `https://example.invalid/?access_token=${cookie}` }, saleItemCnt: '5 ~ 10', isSelfShop: { value: true } }] };
    let marketSearchResponse: unknown = { code: 0, data: { recordCount: 2, rankType: 'soar', kwType: 'core', data: [
      { rn: 1, searchWord: { value: '抱枕简约' }, seIpvUvHits: '1500 ~ 2000', clickThroughRate: '20% ~ 25%',
        payRate: '0', seUvEx: '90% ~ 95%' }, { rn: 2, searchWord: cookie },
    ] } };
    let segmentsResponse: unknown = { code: 0, data: [{ priceSegId: 0, priceSegName: '0 ~ 30 元' },
      { priceSegId: '75', priceSegName: '30 ~ 60 元' }] };
    let insightBandsResponse: unknown = { code: 0, data: { cateId: marketCategoryId,
      HgHp: [{ priceRangeId: '120', priceRangeName: '120 元起', payByrCnt: '7500 ~ 1万' }],
      LgLp: [{ priceRangeId: '18', priceRangeName: '0 ~ 18 元', payByrCnt: 0 }],
    } };
    let insightBandItemsResponse: unknown = { code: 0, data: [{ priceRangeId: '120', itemId: { value: 'precise-item-id' },
      item: { title: '区间热销商品', isMallItem: true }, payMentVolume: '100 ~ 200', perItemAmt: '120.05' }] };
    const insightAttrResponse = { code: 0, data: [{ id: 8, name: '颜色' }, { id: 9, name: '尺寸' }] };
    let insightValuesResponse: unknown = { code: 0, data: { propIds: '8,9', recordCount: '3', page: 2, data: [
      { valueName: '蓝色 / 小号', valueIds: '71,81', payByrCnt: '100 ~ 200', payOrdAmtRate: '20% ~ 25%',
        payAmtGrowRate: '-5% ~ 0%', dynamicPctSaleRate: '0' },
    ] } };
    let insightHotAttrsResponse: unknown = { code: 0, data: { cateId: marketCategoryId, data: [
      { valueIds: '71,81', item: { itemId: ownedProduct, title: '深蓝样品' }, payAmt: '75 ~ 80 元', perItemAmt: '0' },
    ] } };
    const rivalKey = 'monitored-test-key+a=';
    const secondRivalKey = 'monitored-test-key+b=';
    const rivalName = '竞店示例甲';
    const secondRivalName = '竞店示例乙';
    const normalMonitoredResponse = { code: 0, data: [{ name: rivalName, userId: rivalKey, b2CShop: true },
      { name: secondRivalName, userId: secondRivalKey, b2CShop: false }] };
    let monitoredResponse: unknown = normalMonitoredResponse;
    let rivalPerformanceResponse: unknown = { code: 0, data: { recordCount: 3, data: [{ shop: { title: rivalName, b2CShop: true },
      payByrCntIndexFree: { value: '100 ~ 220', cycleCrc: '-5% ~ 0%' }, uvIndexFree: { value: 0, cycleCrc: 0 },
      tagList: [{ tagName: '重点观察' }, { tagName: cookie }, { tagName: encodeURIComponent(secondRivalKey) }] }] } };
    let rivalMetricsResponse: unknown = { code: 0, data: { selfShop: { shopId: store, uv: 30, payRate: '0.0500' },
      rivalShop1: { userId: rivalKey, uv: '1000 ~ 2000', payRate: '1% ~ 5%', cartByrCnt: 0 },
      rivalShop2: { userId: secondRivalKey, uv: '30万 ~ 40万' } } };
    let rivalTrendResponse: unknown = { code: 0, data: { selfShop: { statDate: { value: lastDates }, uv: [3, 0] },
      rivalShop1: { userId: rivalKey, statDate: lastDates, uv: { value: ['0 ~ 5', '5 ~ 10'] } } } };
    let rivalTopResponse: unknown = { code: 0, data: [{ rivalUserId: rivalKey, itemId: 'precise-item-id',
      item: { title: '竞店热销样品' }, uv: { value: '100 ~ 200', cycleCrc: '0' } }] };
    let rivalActivityResponse: unknown = { code: 0, data: { rivalSellerId: rivalKey, info: '近期新增热销商品' } };
    let lostItemsResponse: unknown = { code: 0, data: { cateId: marketCategoryId, recordCount: 3, data: [
      { shopId: store, itemId: ownedProduct, item: { title: '本店商品' }, payLostAmt: '12.05', losByrCnt: '0', losRate: '1% ~ 5%',
        cltLosByrCnt: 2, cartLosByrCnt: '0', losItmCnt: 1, losShopCnt: 2 },
    ] } };
    let lostTargetsResponse: unknown = { code: 0, data: { mainCateName: '家纺', top5ItemResult: [{ itemId: ownedProduct,
      item: { title: '流失去向商品' }, lostIndex: '0' }], top5ShopResult: [{ shop: { title: rivalName, b2CShop: true }, lostIndex: '99.01' }] } };
    let shopProfileResponse: unknown = { code: 0, data: { shopId: store, bcSeller: 1, cateLevel1Id: 'precise-item-id', cateLevel1Name: '家纺' } };
    const html = `<!doctype html><meta charset="utf-8"><header><span data-account-id="${account}">操作人</span><span id="shop"
      data-shop-id="${store}" data-current="true">店铺</span></header><main>生意参谋主页</main><script>
      window.metaCacheData = { legalityToken: ${JSON.stringify(token)} };
      window.fixtureSycmTime = ${Date.parse('2026-11-29T16:05:00Z')};
      Date.now = () => window.fixtureSycmTime;
      window.lib = { mtop: { request: async () => ({ ret: ['SUCCESS::ok'], data: { nick: ${JSON.stringify(account)} } }) } };
    </script>`;
    try {
      await page.Page.enable();
      await page.Emulation.setTimezoneOverride({ timezoneId: 'America/Los_Angeles' });
      await page.Network.enable();
      await page.Network.setCookie({ url: origin, name: 'sycm-session', value: 'fixture-sycm-session', secure: true });
      const trendCookie = { url: origin, path: '/portal/coreIndex/new/trend', name: 'sycm-trend-session', secure: true, httpOnly: true };
      await page.Network.setCookie({ ...trendCookie, value: cookie });
      await page.Fetch.enable({ patterns: [{ urlPattern: '*' }] });
      page.Fetch.requestPaused(async ({ requestId, request, resourceType }) => {
        const url = new URL(request.url);
        if (url.origin === origin && resourceType === 'Document') {
          await page.Fetch.fulfillRequest({ requestId, responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }], body: Buffer.from(html).toString('base64') });
          return;
        }
        if (url.origin !== origin || request.method !== 'GET' ||
            ![readiness, trend, realtime, traffic, trade, sourcesPath, rankingPath, categoriesPath, marketOverviewPath,
              coreDailyPath, promoPath, searchWordsPath, productOverviewPath, productTrendPath, productSkuPath,
              productSourcesPath, marketItemsPath, marketTrafficPath, marketCartPath, marketShopsPath, marketSearchPath,
              marketSegmentsPath, insightBandsPath, insightBandItemsPath, insightAttrPath, insightValuesPath, insightHotAttrsPath,
              monitoredPath, rivalPerformancePath, rivalMetricsPath, rivalTrendPath, rivalTopPath, rivalActivityPath,
              lossItemsPath, lossTargetsPath, shopProfilePath].includes(url.pathname)) {
          await page.Fetch.failRequest({ requestId, errorReason: 'BlockedByClient' });
          return;
        }
        paths.push(url.pathname);
        requests.push(Object.fromEntries(url.searchParams));
        if (url.pathname === readiness && afterReadiness) await evaluate(afterReadiness);
        if (url.pathname === readiness && changeTrendCookie) await page.Network.setCookie({ ...trendCookie, value: 'mid-date-change' });
        if (url.pathname === realtime && afterRealtime) await evaluate(afterRealtime);
        const filteredRanking = url.searchParams.get('keyword') ? { code: 0, data: { shopId: store,
          data: [{ item: { itemId: ownedProduct, title: '登记店铺商品' } }] } } : rankResponse;
        const responses = { [readiness]: readinessResponse, [trend]: trendResponse, [realtime]: realtimeResponse,
          [traffic]: trafficResponse, [trade]: tradeResponse, [sourcesPath]: sourceResponse, [rankingPath]: filteredRanking,
          [categoriesPath]: categoryResponse, [marketOverviewPath]: marketResponse,
          [coreDailyPath]: coreDailyResponse, [promoPath]: promoResponse, [searchWordsPath]: searchWordResponse,
          [productOverviewPath]: productOverviewResponse, [productTrendPath]: productTrendResponse, [productSkuPath]: productSkuResponse,
          [productSourcesPath]: productSourcesResponse, [marketItemsPath]: marketRankResponse, [marketTrafficPath]: marketRankResponse,
          [marketCartPath]: marketRankResponse, [marketShopsPath]: marketShopResponse, [marketSearchPath]: marketSearchResponse,
          [marketSegmentsPath]: segmentsResponse, [insightBandsPath]: insightBandsResponse, [insightBandItemsPath]: insightBandItemsResponse,
          [insightAttrPath]: insightAttrResponse, [insightValuesPath]: insightValuesResponse, [insightHotAttrsPath]: insightHotAttrsResponse,
          [monitoredPath]: monitoredResponse, [rivalPerformancePath]: rivalPerformanceResponse, [rivalMetricsPath]: rivalMetricsResponse,
          [rivalTrendPath]: rivalTrendResponse, [rivalTopPath]: rivalTopResponse, [rivalActivityPath]: rivalActivityResponse,
          [lossItemsPath]: lostItemsResponse, [lossTargetsPath]: lostTargetsResponse, [shopProfilePath]: shopProfileResponse };
        const htmlError = rawResponses[url.pathname];
        const result = htmlError ?? JSON.stringify(responses[url.pathname]).replace('"precise-amount"', '987654321.123456789012')
          .replace('"precise-item-id"', '9007199254740995');
        await page.Fetch.fulfillRequest({ requestId, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: htmlError === undefined ? 'application/json' : 'text/html; charset=utf-8' }],
          body: Buffer.from(result).toString('base64') });
      });
      const loaded = page.Page.loadEventFired();
      await page.Page.navigate({ url: `${origin}/portal/home.htm` });
      await loaded;
      await client.connect(transport);
      expect(resultCode(await call())).toBe('SESSION_REQUIRED');
      expect(paths).toEqual([]);
      await evaluate(`document.getElementById('shop').hidden = true;
        document.querySelector('main').insertAdjacentHTML('beforeend', '<nav id="rival-nav"><span data-shop-id="63002" data-current="true">对标店铺</span></nav>')`);
      expect(resultCode(await register())).toBe('AUTH_UNVERIFIED');
      expect(paths).toEqual([]);
      await evaluate(`document.querySelector('header').insertAdjacentHTML('beforeend',
        '<div role="grid" id="comparison-grid"><span data-shop-id="63003" data-current="true">对标店铺</span></div>')`);
      expect(resultCode(await register())).toBe('AUTH_UNVERIFIED');
      expect(paths).toEqual([]);
      await evaluate(`document.getElementById('comparison-grid').remove()`);
      await evaluate(`document.getElementById('shop').hidden = false`);
      expect(jsonContent(await register())).toMatchObject({ success: true, accountId: account });
      const result = await call();
      expect(result.structuredContent).toMatchObject({ platform: 'sycm', tab_id: target.id, account_id: account, store_id: store,
        timezone: 'Asia/Shanghai', status: 'results', latest_available_date: '2026-11-30', requested_end_date: '2026-11-30',
        start_date: '2026-11-29', end_date: '2026-11-30', rows: [
          { date: '2026-11-29', paid_amount: '987654321.123456789012', visitor_count: '90', payment_conversion_rate: '0.03122',
            paid_buyers: '0', successful_refund_amount: null, net_paid_amount: '-5.5', returning_buyer_paid_amount: null },
          { date: '2026-11-30', paid_amount: '0', visitor_count: '0', payment_conversion_rate: '0', paid_buyers: '2',
            successful_refund_amount: '12.2', net_paid_amount: '0', returning_buyer_paid_amount: '4.500' },
        ] });
      expect(JSON.stringify(result)).not.toContain(token);
      expect(JSON.stringify(result)).not.toContain(cookie);
      await evaluate(`document.getElementById('rival-nav').remove()`);
      expect(paths).toEqual([readiness, trend]);
      expect(requests).toEqual([{ locationCodes: 'flow_monitor_overview', token },
        { dateType: 'day', dateRange: '2026-11-30|2026-11-30', device: '0', token }]);
      expect(resultCode(await call('2026-12-02'))).toBe('REPORT_FILTER_INVALID');
      expect(paths).toEqual([readiness, trend, readiness]);
      trendResponse = { code: 0, data: { self: { statDate: ['2026-11-28'], uv: [0] } } };
      expect((await call('2026-11-28')).structuredContent).toMatchObject({ start_date: '2026-11-28', end_date: '2026-11-28',
        rows: [{ date: '2026-11-28', visitor_count: '0' }] });
      trendResponse = { code: 0, data: { self: { statDate: [], uv: [] } } };
      expect((await call()).structuredContent).toMatchObject({ status: 'empty', start_date: null, end_date: null, rows: [] });
      trendResponse = { code: 0, data: { self: { statDate: lastDates, uv: [42] } } };
      expect(resultCode(await call())).toBe('PAGE_READ_FAILED');
      trendResponse = { code: 0, data: { self: { dateType: 'recent7', statDate: lastDates, uv: [42, 0] } } };
      expect(resultCode(await call())).toBe('PAGE_READ_FAILED');
      trendResponse = { code: 0, data: { shopId: '63002', self: { statDate: [] } } };
      expect(resultCode(await call())).toBe('IDENTITY_MISMATCH');
      afterReadiness = 'document.getElementById("shop").setAttribute("data-shop-id", "63002")';
      const beforeSwitch = paths.length;
      expect(resultCode(await call())).toBe('IDENTITY_MISMATCH');
      expect(paths.slice(beforeSwitch)).toEqual([readiness]);
      afterReadiness = '';
      await evaluate(`document.getElementById('shop').setAttribute('data-shop-id', '${store}')`);
      readinessResponse = { code: 5810, msg: 'You must login system first.' };
      const beforeLogin = paths.length;
      expect(resultCode(await call())).toBe('AUTH_EXPIRED');
      expect(paths.slice(beforeLogin)).toEqual([readiness]);
      readinessResponse = { content: { ret: ['FAIL_SYS_USER_VALIDATE'] } };
      const beforeVerification = paths.length;
      expect(resultCode(await call())).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeVerification)).toEqual([readiness]);
      for (const signal of [{ ret: 'FAIL_SYS_USER_VALIDATE' }, { url: '/punish?x5secdata=fixture' }, { url: '/_____tmd_____/page/verify' },
        { ret: [...Array.from({ length: 16 }, () => 'SUCCESS'), 'FAIL_SYS_USER_VALIDATE'] }]) {
        readinessResponse = { code: 0, data: { flow_monitor_overview: { updateDay: '2026-11-30' }, ...signal } };
        const beforeSignal = paths.length;
        expect(resultCode(await call())).toBe('PLATFORM_VERIFICATION');
        expect(paths.slice(beforeSignal)).toEqual([readiness]);
      }
      rawResponses[readiness] = '<!doctype html><form action="/verify"><input type="text"></form>';
      const beforeHtmlChallenge = paths.length;
      expect(resultCode(await call())).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeHtmlChallenge)).toEqual([readiness]);
      rawResponses[readiness] = '<!doctype html><title>登录</title><script>window.captchaEnabled = true</script><script src="/captcha.js"></script>';
      const beforeCaptchaLogin = paths.length;
      expect(resultCode(await call())).toBe('AUTH_EXPIRED');
      expect(paths.slice(beforeCaptchaLogin)).toEqual([readiness]);
      delete rawResponses[readiness];
      const snapshot = await today();
      expect(snapshot.structuredContent).toMatchObject({ platform: 'sycm', timezone: 'Asia/Shanghai', status: 'results',
        date: '2026-11-30', store_id: store, metrics: { paid_amount: '12.30', visitor_count: '0', paid_suborders: '2',
          paid_amount_refund_rate: '0.125', net_paid_amount: '-0.75', shop_customers: null } });
      expect(JSON.stringify(snapshot)).not.toContain(token);
      expect(requests.at(-1)).toEqual({ dateType: 'today', token });
      realtimeResponse = { code: 0, data: { today: { } } };
      expect((await today()).structuredContent).toMatchObject({ status: 'empty', metrics: { visitor_count: null } });
      realtimeResponse = { code: 0, data: { today: { payRate: '1.000000000000000000001' } } };
      expect((await today()).structuredContent).toMatchObject({ status: 'unrecognized', metrics: { payment_conversion_rate: null } });
      realtimeResponse = { code: 0, data: { data: { storeId: '63002', today: { uv: 0 } } } };
      expect(resultCode(await today())).toBe('IDENTITY_MISMATCH');
      realtimeResponse = { code: 0, data: { today: { uv: 0 } } };
      afterRealtime = 'window.fixtureSycmTime += 86_400_000';
      expect(resultCode(await today())).toBe('PAGE_CHANGED');
      afterRealtime = '';
      readinessResponse = { content: { code: 0, data: { flow_monitor_overview: { updateDay: '2026-11-30' } } } };
      const periodReport = await overview();
      expect(periodReport.structuredContent).toMatchObject({ status: 'results', period: 'recent7',
        latest_available_date: '2026-11-30', start_date: '2026-11-24', end_date: '2026-11-30',
        traffic: { status: 'results', metrics: { visitor_count: '200', paid_amount: '100.05', cart_people: '0',
          average_page_views: '1.25', new_visitors: null } },
        trade: { status: 'results', metrics: { order_amount: '116.55', order_buyers: '2', order_conversion_rate: '0.3',
          order_to_payment_rate: '0.95' } } });
      expect(requests.slice(-2)).toEqual([{ dateType: 'recent7', dateRange: '2026-11-24|2026-11-30', device: '0', token },
        { dateType: 'recent7', dateRange: '2026-11-24|2026-11-30', device: '0', token }]);
      const beforeBaxia = paths.length;
      rawResponses[traffic] = '<!doctype html><script src="https://g.alicdn.com/sd/baxia/2.0.0/baxia.js"></script><p>当前账号没有权限</p>';
      expect(resultCode(await overview())).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeBaxia)).toEqual([readiness, traffic]);
      delete rawResponses[traffic];
      const beforeSlider = paths.length;
      const previousTraffic = trafficResponse;
      trafficResponse = { code: 1, msg: '当前账号没有权限，请拖动下方滑块完成验证' };
      expect(resultCode(await overview())).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeSlider)).toEqual([readiness, traffic]);
      for (const signal of [{ msg: '当前账号没有权限', errorCode: 'RGV587_ERROR' },
        { msg: { globalMessage: { text: '请完成安全验证' } }, errorMsg: '没有权限' },
        { msg: '当前账号没有权限', errorMessage: 'https://sycm.taobao.com/punish' },
        { msg: '当前账号没有权限', errorMessage: 'punish_required' }]) {
        const beforeNamedSignal = paths.length;
        trafficResponse = { content: { code: 1, ...signal } };
        expect(resultCode(await overview())).toBe('PLATFORM_VERIFICATION');
        expect(paths.slice(beforeNamedSignal)).toEqual([readiness, traffic]);
      }
      trafficResponse = previousTraffic;
      const beforeForeignDenial = paths.length;
      const normalTraffic = trafficResponse;
      trafficResponse = { code: 1, msg: '当前账号没有权限', data: { shopId: '63002' } };
      expect(resultCode(await overview())).toBe('IDENTITY_MISMATCH');
      expect(paths.slice(beforeForeignDenial)).toEqual([readiness, traffic]);
      trafficResponse = normalTraffic;
      tradeResponse = { code: 1, msg: '当前账号没有权限' };
      expect((await overview()).structuredContent).toMatchObject({ status: 'partial',
        traffic: { status: 'results' }, trade: { status: 'permission_denied', metrics: { order_amount: null } } });
      trafficResponse = { code: 1, msg: '当前账号没有权限' };
      expect(resultCode(await overview())).toBe('PERMISSION_DENIED');
      trafficResponse = { code: 0, data: { dateType: 'day', dateRange: '2026-11-30|2026-11-30' } };
      const beforePeriodMismatch = paths.length;
      expect(resultCode(await overview())).toBe('PAGE_READ_FAILED');
      expect(paths.slice(beforePeriodMismatch)).toEqual([readiness, traffic]);
      tradeResponse = { code: 0, data: { } };
      expect((await overview({ period: 'day' })).structuredContent).toMatchObject({ status: 'empty', period: 'day',
        start_date: '2026-11-30', end_date: '2026-11-30', traffic: { status: 'empty' }, trade: { status: 'empty' } });

      const sourceList = await sources({ limit: 1, period: 'recent30' });
      expect(sourceList.structuredContent).toMatchObject({ status: 'results', limit: 1, truncated: true,
        start_date: '2026-11-01', end_date: '2026-11-30', rows: [
          { source_id: 'search', source: '手淘搜索', parent_index: null, metrics: { visitor_count: '200', payment_conversion_rate: '0.005' } },
          { source_id: 'sub-search', source: '搜索子来源', parent_index: 0, metrics: { visitor_count: '0', paid_buyers: '1' } },
        ] });
      expect(JSON.stringify(sourceList)).not.toContain(cookie);
      expect(requests.at(-1)).toEqual({ dateType: 'recent30', dateRange: '2026-11-01|2026-11-30', device: '2', page: '1', pageSize: '1',
        order: 'desc', orderBy: 'uv', flowBizType: 'all', pageType: 'all', indexCode: 'uv,itmPayByrCnt,payRate', token });
      sourceResponse = { code: 0, data: { sourceA: { pageName: '来源 A', children: [{ pageName: '范围变化', storeId: '63002' }] } } };
      expect(resultCode(await sources())).toBe('IDENTITY_MISMATCH');
      sourceResponse = { code: 0, data: { data: [] } };
      expect((await sources()).structuredContent).toMatchObject({ status: 'empty', truncated: false, rows: [] });

      const ranked = await rankings({ page: 2, page_size: 2, sort_by: 'product_visitors' });
      expect(ranked.structuredContent).toMatchObject({ status: 'results', sort_by: 'product_visitors', truncated: false,
        page: 2, page_size: 2, total: '5', has_next: true, rows: [
          { item_id: '9007199254740995', item_name: '测试商品', position: 3,
            metrics: { product_visitors: '12', paid_amount: '987654321.123456789012', cart_items: '0' } },
          { item_id: '9007199254740997', item_name: null, position: 4,
            metrics: { product_visitors: '8', product_views: '11', average_stay_seconds: '0.25' } },
        ] });
      expect(requests.at(-1)).toMatchObject({ dateType: 'recent7', dateRange: '2026-11-24|2026-11-30', device: '0', page: '2',
        pageSize: '2', order: 'desc', orderBy: 'itmUv', indexCode: 'payAmt,sucRefundAmt,payItmCnt', token });
      rankResponse = { code: 0, data: { orderBy: 'payRate', data: [] } };
      expect(resultCode(await rankings())).toBe('PAGE_READ_FAILED');
      rankResponse = { code: 0, data: { recordCount: 0, data: [] } };
      expect((await rankings()).structuredContent).toMatchObject({ status: 'empty', has_next: false, total: '0', rows: [] });
      rankResponse = { code: 0, data: { data: [{ item: { itemId: '63002', shopId: '63002' } }] } };
      expect(resultCode(await rankings())).toBe('IDENTITY_MISMATCH');

      const availableCategories = await categories({ query: '家用', leaf_only: true });
      expect(availableCategories.structuredContent).toMatchObject({ status: 'results', total: 1, truncated: true,
        categories: [{ category_id: marketCategoryId, parent_category_id: '500', name: '家纺', level: 'second', leaf: true,
          path: ['家用', '家纺'] }] });
      expect(JSON.stringify(availableCategories)).not.toContain(cookie);
      expect(requests.at(-1)).toEqual({ marketVersion: 'free', token });
      const beforeNoCategory = paths.length;
      expect(resultCode(await market('999'))).toBe('PERMISSION_DENIED');
      expect(paths.slice(beforeNoCategory)).toEqual([readiness, categoriesPath]);
      const beforeTopCategory = paths.length;
      expect(resultCode(await market('500'))).toBe('REPORT_FILTER_INVALID');
      expect(paths.slice(beforeTopCategory)).toEqual([readiness, categoriesPath]);
      const categoryOverview = await market(marketCategoryId);
      expect(categoryOverview.structuredContent).toMatchObject({ status: 'results', market_version: 'free', category_id: marketCategoryId,
        category_name: '家纺', start_date: '2026-11-24', end_date: '2026-11-30', metrics: { paid_buyers: '7500 ~ 1万',
          payment_amount_share: '10% ~ 15%', payment_amount_growth_rate: '-5% ~ 0%', supply_demand_ratio: '0' } });
      expect(requests.at(-1)).toMatchObject({ cateId: marketCategoryId, marketVersion: 'free', dateRange: '2026-11-24|2026-11-30',
        dateType: 'recent7', page: '1', pageSize: '10', token });
      marketResponse = { code: 0, data: { cateId: '999', data: [] } };
      expect(resultCode(await market(marketCategoryId))).toBe('PAGE_READ_FAILED');
      marketResponse = { code: 0, data: { data: [] } };
      expect((await market(marketCategoryId)).structuredContent).toMatchObject({ status: 'empty', metrics: { paid_buyers: null } });
      categoryResponse = { code: 0, data: [] };
      expect((await categories()).structuredContent).toMatchObject({ status: 'empty', total: 0, categories: [] });

      const dailyCore = 'sycm_get_shop_daily_core_metrics';
      const promotion = 'sycm_get_shop_promotion_overview';
      const searchWords = 'sycm_list_shop_traffic_search_words';
      const coreReport = await shopMetric(dailyCore, { end_date: '2026-11-28' });
      expect(coreReport.structuredContent).toMatchObject({ status: 'results', period: 'day', start_date: '2026-11-28',
        end_date: '2026-11-28', metrics: { successful_refund_amount: '18.40', refund_amount_by_payment_date: '9.90',
          net_paid_amount: '-1.50', refund_processing_days: '0.5', cart_items: '0', paid_amount: null, visitor_count: '23' } });
      expect(requests.at(-1)).toMatchObject({ dateType: 'day', dateRange: '2026-11-28|2026-11-28', device: '0', token });
      coreDailyResponse = { code: 0, data: { self: { storeId: '63002' } } };
      expect(resultCode(await shopMetric(dailyCore))).toBe('IDENTITY_MISMATCH');
      expect((await shopMetric(promotion, { period: 'recent30' })).structuredContent).toMatchObject({ status: 'results',
        period: 'recent30', start_date: '2026-11-01', metrics: { promotion_spend: '4.99', promotion_clicks: '0',
          promotion_roi: '3.15', advertising_attributed_paid_amount: '15.72' } });
      expect(requests.at(-1)).toMatchObject({ dateType: 'recent30', dateRange: '2026-11-01|2026-11-30', device: '2', token });
      promoResponse = { code: 1, msg: '当前账号没有权限' };
      expect(resultCode(await shopMetric(promotion))).toBe('PERMISSION_DENIED');
      const words = await shopMetric(searchWords, { sort_by: 'cart_people', page_size: 2 });
      expect(words.structuredContent).toMatchObject({ period: 'recent7', sort_by: 'cart_people', status: 'results',
        total: '3', page_size: 2, has_next: true, truncated: true, rows: [{ keyword: '家用抱枕',
          metrics: { visitor_count: '8', cart_people: '0', paid_amount: '15.05' } }] });
      expect(JSON.stringify(words)).not.toContain(cookie);
      expect(requests.at(-1)).toMatchObject({ dateType: 'recent7', kwType: 'se_keyword', orderBy: 'goodsCartByrCnt', device: '2', token });
      searchWordResponse = { code: 0, data: { recordCount: 3, page: 1, data: [] } };
      expect(resultCode(await shopMetric(searchWords, { page: 2 }))).toBe('PAGE_READ_FAILED');

      const itemOverview = 'sycm_get_product_overview';
      const itemTrend = 'sycm_get_product_daily_trend';
      const itemSkus = 'sycm_list_product_skus';
      const itemSources = 'sycm_get_product_traffic_sources';
      const beforeForeignItem = paths.length;
      expect(resultCode(await shopMetric(itemOverview, { item_id: '63002' }))).toBe('PERMISSION_DENIED');
      expect(paths.slice(beforeForeignItem)).toEqual([readiness, rankingPath]);
      const beforeItem = paths.length;
      const itemReport = await shopMetric(itemOverview, { item_id: ownedProduct });
      expect(itemReport.structuredContent).toMatchObject({ item_id: ownedProduct, status: 'results', period: 'recent7',
        metrics: { paid_amount: '7.40', visit_to_cart_rate: '0.125', visit_to_collection_rate: '0.007', cart_items: '0', order_items: '3' } });
      expect(paths.slice(beforeItem)).toEqual([readiness, rankingPath, productOverviewPath]);
      expect(requests.at(-2)).toMatchObject({ keyword: ownedProduct, page: '1', pageSize: '20', token });
      expect(requests.at(-1)).toMatchObject({ itemId: ownedProduct, dateRange: '2026-11-24|2026-11-30', device: '0', token });
      productOverviewResponse = { code: 0, data: { itemId: '63002', payAmt: 9 } };
      expect(resultCode(await shopMetric(itemOverview, { item_id: ownedProduct }))).toBe('IDENTITY_MISMATCH');
      productOverviewResponse = { code: 0, itemId: '63002', data: { payAmt: 9 } };
      expect(resultCode(await shopMetric(itemOverview, { item_id: ownedProduct }))).toBe('IDENTITY_MISMATCH');
      productOverviewResponse = { content: { code: 0, productId: '63002', data: { payAmt: 9 } } };
      expect(resultCode(await shopMetric(itemOverview, { item_id: ownedProduct }))).toBe('IDENTITY_MISMATCH');
      productOverviewResponse = { content: { code: 0, dateRange: '2026-11-29|2026-11-30', data: { payAmt: 9 } } };
      expect(resultCode(await shopMetric(itemOverview, { item_id: ownedProduct }))).toBe('PAGE_READ_FAILED');
      const itemTimeSeries = await shopMetric(itemTrend, { item_id: ownedProduct });
      expect(itemTimeSeries.structuredContent).toMatchObject({ status: 'results', date_alignment: 'sequence', period: 'recent30',
        rows: [{ date: null, position: 1, metrics: { product_visitors: '10', paid_amount: '14.50' } },
          { date: null, position: 2, metrics: { product_visitors: '0', paid_amount: null } }] });
      productTrendResponse = { code: 0, data: { statDate: lastDates, itmUv: [4, 0] } };
      expect((await shopMetric(itemTrend, { item_id: ownedProduct })).structuredContent).toMatchObject({ date_alignment: 'explicit',
        rows: [{ date: '2026-11-29', position: 1 }, { date: '2026-11-30', position: 2 }] });
      productTrendResponse = { code: 0, data: { statDate: lastDates, itmUv: [4] } };
      expect(resultCode(await shopMetric(itemTrend, { item_id: ownedProduct }))).toBe('PAGE_READ_FAILED');
      const itemSkuPage = await shopMetric(itemSkus, { item_id: ownedProduct, page: 2, page_size: 1 });
      expect(itemSkuPage.structuredContent).toMatchObject({ status: 'results', item_id: ownedProduct, page: 2, total: '3', has_next: true,
        rows: [{ sku_id: '9007199254740995', sku_name: '大小：小', metrics: { paid_amount: '5.00', cart_items: '0' } }] });
      productSkuResponse = { code: 0, data: { data: [{ skuId: '63003', itemId: '63002' }] } };
      expect(resultCode(await shopMetric(itemSkus, { item_id: ownedProduct }))).toBe('IDENTITY_MISMATCH');
      expect((await shopMetric(itemSources, { item_id: ownedProduct, limit: 2 })).structuredContent).toMatchObject({
        status: 'results', item_id: ownedProduct, limit: 2, rows: [{ source: '宝贝推荐', parent_index: null,
          metrics: { visitor_count: '0', paid_buyers: '3' } }],
      });
      expect(requests.at(-1)).toMatchObject({ itemId: ownedProduct, crowdType: 'all', flowBizType: 'classic', pageSize: '2', token });
      productSourcesResponse = { code: 0, data: { itemId: '63002', data: [] } };
      expect(resultCode(await shopMetric(itemSources, { item_id: ownedProduct }))).toBe('IDENTITY_MISMATCH');

      categoryResponse = initialCategoryResponse;
      const priceSegments = 'sycm_list_market_price_segments';
      const marketItems = 'sycm_list_market_item_rankings';
      const marketShops = 'sycm_list_market_shop_rankings';
      const marketWords = 'sycm_list_market_search_words';
      const marketArgs = { category_id: marketCategoryId };
      expect((await shopMetric(priceSegments, marketArgs)).structuredContent).toMatchObject({ status: 'results', rows: [
        { price_segment_id: '0', label: '0 ~ 30 元' }, { price_segment_id: '75', label: '30 ~ 60 元' },
      ] });
      const beforeBadPrice = paths.length;
      expect(resultCode(await shopMetric(marketItems, { ...marketArgs, price_segment_id: '7500' }))).toBe('REPORT_FILTER_INVALID');
      expect(paths.slice(beforeBadPrice)).toEqual([readiness, categoriesPath, marketSegmentsPath]);
      const beforeRankRange = paths.length;
      const marketItemRank = await shopMetric(marketItems, { ...marketArgs, rank_by: 'visitors', price_segment_id: '0', page: 2, page_size: 1 });
      expect(marketItemRank.structuredContent).toMatchObject({ status: 'results', rank_by: 'visitors', category_id: marketCategoryId,
        market_version: 'free', price_segment_id: '0', total: '3', has_next: true, rows: [{ rank: '3', rank_change: '-2',
          item_id: '9007199254740995', item_name: '榜单商品', shop_name: '市场店铺', visitors: '7500 ~ 1万',
          search_visitors: '100 ~ 200', is_tmall: true, is_current_shop_item: false }] });
      expect(paths.slice(beforeRankRange)).toEqual([readiness, categoriesPath, marketSegmentsPath, marketTrafficPath]);
      expect(requests.at(-1)).toMatchObject({ cateId: marketCategoryId, cateFlag: '2', rankType: 'flow', priceSeg: '0',
        indexCode: 'uv,searchUv', marketVersion: 'free', page: '2', pageSize: '1', token });
      marketRankResponse = { code: 0, data: [] };
      expect((await shopMetric(marketItems, { ...marketArgs, rank_by: 'cart_and_collection' })).structuredContent)
        .toMatchObject({ status: 'empty', total: '0', has_next: false, rows: [] });
      expect(paths.at(-1)).toBe(marketCartPath);
      marketRankResponse = { code: 0, data: [{ cateId: '999', itemId: ownedProduct }] };
      expect(resultCode(await shopMetric(marketItems, marketArgs))).toBe('PAGE_READ_FAILED');
      marketRankResponse = { content: { code: 0, rankType: 'growth', data: [] } };
      expect(resultCode(await shopMetric(marketItems, marketArgs))).toBe('PAGE_READ_FAILED');
      const otherShops = await shopMetric(marketShops, { ...marketArgs, rank_by: 'growth' });
      expect(otherShops.structuredContent).toMatchObject({ status: 'results', rank_by: 'growth', total: null, rows: [
        { shop_name: '案例商店', is_tmall: false, sale_items: '5 ~ 10', is_current_shop: true },
      ] });
      expect(JSON.stringify(otherShops)).not.toContain(cookie);
      marketShopResponse = { code: 0, data: { cateId: '999', data: [] } };
      expect(resultCode(await shopMetric(marketShops, marketArgs))).toBe('PAGE_READ_FAILED');
      const marketWordRank = await shopMetric(marketWords, { ...marketArgs, rank_type: 'soar', word_type: 'core', query: '抱枕' });
      expect(marketWordRank.structuredContent).toMatchObject({ status: 'results', total: '2', rank_type: 'soar', word_type: 'core',
        truncated: true, rows: [{ keyword: '抱枕简约', rank: '1', popularity: '1500 ~ 2000', click_rate: '20% ~ 25%',
          payment_rate: '0', rise: '90% ~ 95%' }] });
      expect(requests.at(-1)).toMatchObject({ keyWord: '抱枕', rankType: 'soar', kwType: 'core', cateId: marketCategoryId, token });
      marketSearchResponse = { code: 0, data: { data: [{ searchWord: '上衣' }] } };
      expect(resultCode(await shopMetric(marketWords, { ...marketArgs, query: '抱枕' }))).toBe('PAGE_READ_FAILED');
      marketSearchResponse = { code: 0, data: { kwType: 'core', data: [] } };
      expect(resultCode(await shopMetric(marketWords, marketArgs))).toBe('PAGE_READ_FAILED');
      segmentsResponse = { code: 0, data: { cateId: marketCategoryId, data: [] } };
      expect(resultCode(await shopMetric(priceSegments, marketArgs))).toBe('PAGE_READ_FAILED');

      const bands = 'sycm_list_market_price_bands';
      const bandItems = 'sycm_list_market_price_band_items';
      const attributes = 'sycm_list_market_category_attributes';
      const attrValues = 'sycm_list_market_attribute_values';
      const attrItems = 'sycm_list_market_attribute_value_items';
      expect((await shopMetric(bands, marketArgs)).structuredContent).toMatchObject({ status: 'results', truncated: false, rows: [
        { band_id: '18', label: '0 ~ 18 元', quadrant: 'low_growth_low_sales', paid_buyers: '0' },
        { band_id: '120', label: '120 元起', quadrant: 'high_growth_high_sales', paid_buyers: '7500 ~ 1万' },
      ] });
      const beforeBadBand = paths.length;
      expect(resultCode(await shopMetric(bandItems, { ...marketArgs, band_id: '75' }))).toBe('REPORT_FILTER_INVALID');
      expect(paths.slice(beforeBadBand)).toEqual([readiness, categoriesPath, insightBandsPath]);
      expect((await shopMetric(bandItems, { ...marketArgs, band_id: '120' })).structuredContent).toMatchObject({ status: 'results',
        band_id: '120', rows: [{ item_id: '9007199254740995', item_name: '区间热销商品', is_tmall: true, payment_orders: '100 ~ 200',
          unit_paid_price: '120.05', paid_amount: null }] });
      expect(requests.at(-1)).toMatchObject({ priceRangeId: '120', pageSize: '10', orderBy: 'payMentVolume', cateId: marketCategoryId, token });
      insightBandItemsResponse = { code: 0, priceRangeId: '999', data: [] };
      expect(resultCode(await shopMetric(bandItems, { ...marketArgs, band_id: '120' }))).toBe('PAGE_READ_FAILED');
      insightBandItemsResponse = { content: { code: 0, page: 2, data: [] } };
      expect(resultCode(await shopMetric(bandItems, { ...marketArgs, band_id: '120' }))).toBe('PAGE_READ_FAILED');
      insightBandsResponse = { code: 0, data: null };
      expect((await shopMetric(bands, marketArgs)).structuredContent).toMatchObject({ status: 'empty', rows: [] });
      const beforeAttributeList = paths.length;
      expect((await shopMetric(attributes, marketArgs)).structuredContent).toMatchObject({ status: 'results', rows: [
        { attribute_id: '8', name: '颜色' }, { attribute_id: '9', name: '尺寸' },
      ] });
      expect(paths.slice(beforeAttributeList)).toEqual([categoriesPath, insightAttrPath]);
      const beforeUnknownProp = paths.length;
      expect(resultCode(await shopMetric(attrValues, { ...marketArgs, attribute_ids: ['77'] }))).toBe('REPORT_FILTER_INVALID');
      expect(paths.slice(beforeUnknownProp)).toEqual([readiness, categoriesPath, insightAttrPath]);
      const attributeArgs = { ...marketArgs, attribute_ids: ['8', '9'] };
      expect((await shopMetric(attrValues, { ...attributeArgs, page: 2, page_size: 1 })).structuredContent).toMatchObject({ status: 'results',
        page: 2, page_size: 1, total: '3', has_next: true, rows: [{ label: '蓝色 / 小号', value_ids: '71,81', paid_buyers: '100 ~ 200',
          payment_amount_share: '20% ~ 25%', payment_amount_growth_rate: '-5% ~ 0%', active_item_growth_rate: '0' }] });
      expect(requests.at(-1)).toMatchObject({ propIds: '8,9', page: '2', pageSize: '1', orderBy: 'payByrCnt', cateId: marketCategoryId, token });
      const beforeValueSelection = paths.length;
      expect(resultCode(await shopMetric(attrItems, { ...attributeArgs, value_ids: '71,82', value_page: 2, value_page_size: 1 })))
        .toBe('REPORT_FILTER_INVALID');
      expect(paths.slice(beforeValueSelection)).toEqual([readiness, categoriesPath, insightAttrPath, insightValuesPath]);
      const selectedValue = { ...attributeArgs, value_ids: '71,81', value_page: 2, value_page_size: 1 };
      expect((await shopMetric(attrItems, selectedValue)).structuredContent).toMatchObject({ status: 'results', value_ids: '71,81', rows: [
        { item_id: ownedProduct, item_name: '深蓝样品', paid_amount: '75 ~ 80 元', unit_paid_price: '0' },
      ] });
      expect(requests.at(-1)).toMatchObject({ propIds: '8,9', valueIds: '71,81', pageSize: '10', cateId: marketCategoryId, token });
      insightHotAttrsResponse = { code: 0, data: { data: [{ storeId: '63002', valueIds: '71,81', itemId: ownedProduct }] } };
      expect(resultCode(await shopMetric(attrItems, selectedValue))).toBe('IDENTITY_MISMATCH');
      insightHotAttrsResponse = { code: 0, data: { data: [{ valueIds: '71,99', itemId: ownedProduct }] } };
      expect(resultCode(await shopMetric(attrItems, selectedValue))).toBe('PAGE_READ_FAILED');
      insightValuesResponse = { code: 0, data: { page: 2, data: [{ storeId: '63002', valueName: '蓝色 / 小号', valueIds: '71,81' }] } };
      const beforeInsightForeign = paths.length;
      expect(resultCode(await shopMetric(attrItems, selectedValue))).toBe('IDENTITY_MISMATCH');
      expect(paths.slice(beforeInsightForeign)).toEqual([readiness, categoriesPath, insightAttrPath, insightValuesPath]);
      insightValuesResponse = { content: { code: 0, page: 1, pageSize: 1, data: { data: [{ valueName: '蓝色 / 小号', valueIds: '71,81' }] } } };
      const beforeWrongPage = paths.length;
      expect(resultCode(await shopMetric(attrItems, selectedValue))).toBe('PAGE_READ_FAILED');
      expect(paths.slice(beforeWrongPage)).toEqual([readiness, categoriesPath, insightAttrPath, insightValuesPath]);
      insightValuesResponse = { code: 1, message: '请先订购市场洞察' };
      expect(resultCode(await shopMetric(attrValues, attributeArgs))).toBe('PERMISSION_DENIED');
      insightValuesResponse = { code: 1, msg: '没有权限', errorCode: 'FAIL_SYS_USER_VALIDATE' };
      const beforeInsightsVerification = paths.length;
      expect(resultCode(await shopMetric(attrItems, selectedValue))).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeInsightsVerification)).toEqual([readiness, categoriesPath, insightAttrPath, insightValuesPath]);

      const monitor = 'sycm_list_monitored_market_shops';
      const monitorPerformance = 'sycm_list_monitored_shop_performance';
      const compareMetrics = 'sycm_compare_monitored_shop_metrics';
      const compareTrend = 'sycm_compare_monitored_shop_daily_trend';
      const rivalTopItems = 'sycm_list_monitored_shop_top_items';
      const rivalActivity = 'sycm_get_monitored_shop_activity';
      const lossItems = 'sycm_list_competitor_loss_items';
      const lossTargets = 'sycm_get_competitor_loss_targets';
      const monitored = await shopMetric(monitor);
      expect(monitored.structuredContent).toMatchObject({ status: 'results', rows: [{ shop_name: rivalName, is_tmall: true },
        { shop_name: secondRivalName, is_tmall: false }] });
      expect(JSON.stringify(monitored)).not.toContain(rivalKey);
      const compareArgs = { shop_names: [rivalName, secondRivalName] };
      const leakyName = `竞店目录测试${encodeURIComponent(rivalKey)}`;
      monitoredResponse = { code: 0, data: [{ name: rivalName, userId: rivalKey, b2CShop: true },
        { name: leakyName, userId: secondRivalKey }] };
      const filteredCatalog = await shopMetric(monitor);
      expect(filteredCatalog.structuredContent).toMatchObject({ status: 'results', truncated: true, rows: [{ shop_name: rivalName }] });
      expect(JSON.stringify(filteredCatalog)).not.toContain(encodeURIComponent(rivalKey));
      const beforeEncodedSelection = paths.length;
      expect(resultCode(await shopMetric(compareMetrics, { shop_names: [leakyName] }))).toBe('PERMISSION_DENIED');
      expect(paths.slice(beforeEncodedSelection)).toEqual([readiness, monitoredPath]);
      monitoredResponse = { code: 0, data: [{ name: rivalName, userId: rivalKey, storeId: '63002' }] };
      const beforeForeignMonitor = paths.length;
      expect(resultCode(await shopMetric(compareMetrics, { shop_names: [rivalName] }))).toBe('IDENTITY_MISMATCH');
      expect(paths.slice(beforeForeignMonitor)).toEqual([readiness, monitoredPath]);
      monitoredResponse = normalMonitoredResponse;
      const beforeForeignRival = paths.length;
      expect(resultCode(await shopMetric(compareMetrics, { shop_names: ['未监控店铺'] }))).toBe('PERMISSION_DENIED');
      expect(paths.slice(beforeForeignRival)).toEqual([readiness, monitoredPath]);
      const comparisons = await shopMetric(compareMetrics, compareArgs);
      expect(comparisons.structuredContent).toMatchObject({ status: 'results', self: { visitor_count: '30', payment_conversion_rate: '0.0500' },
        rivals: [{ shop_name: rivalName, metrics: { visitor_count: '1000 ~ 2000', payment_conversion_rate: '1% ~ 5%', cart_people: '0' } },
          { shop_name: secondRivalName, metrics: { visitor_count: '30万 ~ 40万' } }] });
      expect(JSON.stringify(comparisons)).not.toContain(rivalKey);
      expect(requests.at(-1)).toMatchObject({ rivalUser1Id: rivalKey, rivalUser2Id: secondRivalKey, dateType: 'recent7', token });
      rivalMetricsResponse = { code: 0, data: { selfShop: { shopId: store, uv: 30 }, rivalShop1: { userId: 'changed', uv: 9 } } };
      expect(resultCode(await shopMetric(compareMetrics, { shop_names: [rivalName] }))).toBe('IDENTITY_MISMATCH');
      const trends = await shopMetric(compareTrend, { shop_names: [rivalName] });
      expect(trends.structuredContent).toMatchObject({ status: 'results', period: 'recent30', metric: 'visitor_count',
        rows: [{ date: '2026-11-29', self: '3', rivals: [{ shop_name: rivalName, value: '0 ~ 5' }] },
          { date: '2026-11-30', self: '0', rivals: [{ shop_name: rivalName, value: '5 ~ 10' }] }] });
      rivalTrendResponse = { code: 0, data: { selfShop: { statDate: lastDates, uv: [3, 0] },
        rivalShop1: { statDate: ['2026-11-28', '2026-11-29'], uv: [1, 2] } } };
      expect(resultCode(await shopMetric(compareTrend, { shop_names: [rivalName] }))).toBe('PAGE_READ_FAILED');
      const beforeRivalPerformance = paths.length;
      const overviewList = await shopMetric(monitorPerformance, { page: 2, page_size: 1 });
      expect(overviewList.structuredContent).toMatchObject({ status: 'results', page: 2, has_next: true, total: '3', rows: [{ shop_name: rivalName,
        paid_buyer_index: '100 ~ 220', paid_buyer_index_change: '-5% ~ 0%', visitor_index: '0', visitor_index_change: '0', tags: ['重点观察'] }] });
      expect(paths.slice(beforeRivalPerformance)).toEqual([readiness, monitoredPath, rivalPerformancePath]);
      const numericRivalKey = '654321987';
      const groupedRivalName = '竞店目录 654,321,987';
      monitoredResponse = { code: 0, data: [...normalMonitoredResponse.data, { name: groupedRivalName, userId: numericRivalKey }] };
      expect((await shopMetric(monitor)).structuredContent).toMatchObject({ status: 'results', truncated: true,
        rows: [{ shop_name: rivalName }, { shop_name: secondRivalName }] });
      expect(resultCode(await shopMetric(compareMetrics, { shop_names: [groupedRivalName] }))).toBe('PERMISSION_DENIED');
      rivalPerformanceResponse = { code: 0, data: { recordCount: Number(numericRivalKey),
        data: [{ shop: { title: rivalName }, uvIndexFree: '100-654,321,987', payByrCntIndexFree: '6.54321987e8' }] } };
      const safePageCount = await shopMetric(monitorPerformance);
      expect(safePageCount.structuredContent).toMatchObject({ status: 'results', total: null, has_next: null,
        rows: [{ visitor_index: null, paid_buyer_index: null }] });
      expect(JSON.stringify(safePageCount)).not.toContain(numericRivalKey);
      rivalMetricsResponse = { code: 0, data: { selfShop: { uv: 654321987, payRate: '0.025' }, rivalShop1: { userId: rivalKey } } };
      expect((await shopMetric(compareMetrics, { shop_names: [rivalName] })).structuredContent)
        .toMatchObject({ status: 'results', self: { visitor_count: null, payment_conversion_rate: '0.025' } });
      rivalTrendResponse = { code: 0, data: { selfShop: { statDate: lastDates, uv: ['654321987.0', 0] }, rivalShop1: { statDate: lastDates, uv: [1, 2] } } };
      expect((await shopMetric(compareTrend, { shop_names: [rivalName] })).structuredContent).toMatchObject({ status: 'results',
        rows: [{ self: null, rivals: [{ value: '1' }] }, { self: '0', rivals: [{ value: '2' }] }] });
      monitoredResponse = normalMonitoredResponse;
      rivalPerformanceResponse = { code: 0, data: { page: 1, data: [] } };
      expect(resultCode(await shopMetric(monitorPerformance, { page: 2 }))).toBe('PAGE_READ_FAILED');
      expect((await shopMetric(rivalTopItems, { shop_name: rivalName, sort_by: 'visitor_count', limit: 1 })).structuredContent)
        .toMatchObject({ status: 'results', sort_by: 'visitor_count', shop_name: rivalName,
          rows: [{ item_id: '9007199254740995', item_name: '竞店热销样品', value: '100 ~ 200', change: '0' }] });
      expect(requests.at(-1)).toMatchObject({ rivalUserId: rivalKey, topType: 'uv', orderBy: 'uv', indexCode: 'uv', token });
      rivalTopResponse = { code: 0, data: [{ rivalUserId: secondRivalKey, itemId: ownedProduct }] };
      expect(resultCode(await shopMetric(rivalTopItems, { shop_name: rivalName }))).toBe('IDENTITY_MISMATCH');
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent)
        .toMatchObject({ status: 'results', activity: '近期新增热销商品' });
      rivalActivityResponse = { code: 0, data: { info: `竞店动态${rivalKey}` } };
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent).toMatchObject({ status: 'unrecognized', activity: null });
      rivalActivityResponse = { code: 0, data: { info: `竞店动态${encodeURIComponent(rivalKey)}` } };
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent).toMatchObject({ status: 'unrecognized', activity: null });
      rivalActivityResponse = { code: 0, data: { info: `增长20%，竞店动态${encodeURIComponent(secondRivalKey)}` } };
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent).toMatchObject({ status: 'unrecognized', activity: null });
      rivalActivityResponse = { code: 0, data: { info: `报告%FF%6D${encodeURIComponent(secondRivalKey.slice(1))}` } };
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent).toMatchObject({ status: 'unrecognized', activity: null });
      rivalActivityResponse = { code: 0, data: { info: '可见业务文字 %FF%66ixture-sycm-session' } };
      expect((await shopMetric(rivalActivity, { shop_name: rivalName })).structuredContent).toMatchObject({ status: 'unrecognized', activity: null });
      const safeLossItems = await shopMetric(lossItems, { ...marketArgs, page: 2, page_size: 1 });
      expect(safeLossItems.structuredContent).toMatchObject({ status: 'results', has_next: true, page: 2,
        rows: [{ item_id: ownedProduct, lost_paid_amount: '12.05', lost_buyers: '0', loss_rate: '1% ~ 5%', lost_cart_people: '0' }] });
      lostItemsResponse = { code: 0, data: { data: [{ itemId: ownedProduct, payLostAmt: '12.05 ~ 24.10 元' }] } };
      expect((await shopMetric(lossItems, marketArgs)).structuredContent).toMatchObject({ status: 'results',
        rows: [{ lost_paid_amount: '12.05 ~ 24.10 元' }] });
      lostItemsResponse = { code: 0, data: { data: [{ storeId: '63002', itemId: ownedProduct }] } };
      expect(resultCode(await shopMetric(lossItems, marketArgs))).toBe('IDENTITY_MISMATCH');
      expect((await shopMetric(lossTargets)).structuredContent).toMatchObject({ status: 'results', period: 'day', main_category: '家纺',
        items: [{ item_id: ownedProduct, item_name: '流失去向商品', loss_index: '0' }],
        shops: [{ shop_name: rivalName, is_tmall: true, loss_index: '99.01' }] });
      lostTargetsResponse = { code: 0, data: { top5ItemResult: [] } };
      expect((await shopMetric(lossTargets)).structuredContent).toMatchObject({ status: 'empty', main_category: null, items: [], shops: [] });
      await evaluate(`(() => {
        document.querySelectorAll('header,[role=banner]').forEach(node => node.remove());
        document.body.insertAdjacentHTML('afterbegin', '<div class="ebase-frame-header-inner-v2">' +
          '<div class="ebase-frame-header-headerShopSelect"><a><span>验收店铺</span><span>▾</span></a></div></div>');
        window.globalSycm = { Appoint: {
          loginUserName: ${JSON.stringify(account)}, loginUserId: 18001, runAsUserId: 18002,
          runAsShopId: Number(${JSON.stringify(store)}), runAsShopTitle: '验收店铺'
        } };
        Object.assign(window.metaCacheData, { loginUserId: '18001', runAsUserId: '18002' });
      })()`);
      await page.Network.setCookie({ name: 'sn', value: account, url: origin, secure: true });
      await page.Network.setCookie({ name: 'JSESSIONID', value: 'fixture-old-session', url: origin, path: '/', secure: true });
      await page.Network.setCookie({ name: 'tfstk', value: 'fixture-old-fingerprint', domain: '.taobao.com', path: '/', secure: true });
      expect(jsonContent(await register())).toMatchObject({ success: true, accountId: account });
      await page.Network.setCookie({ name: 'JSESSIONID', value: 'fixture-new-session', url: origin, path: '/', secure: true });
      await page.Network.setCookie({ name: 'tfstk', value: 'fixture-new-fingerprint', domain: '.taobao.com', path: '/', secure: true });
      await page.Network.setCookie({ name: 'DI_T_', value: 'fixture-product-cookie', url: origin, path: '/cc/item/view', secure: true });
      expect((await today()).structuredContent).toMatchObject({ status: 'results', store_id: store });
      await evaluate(`window.globalSycm.Appoint.runAsShopTitle = '其他店铺'`);
      expect(resultCode(await today())).toBe('AUTH_UNVERIFIED');
      await evaluate(`window.globalSycm.Appoint.runAsShopTitle = '验收店铺'`);
      await evaluate(`window.globalSycm.Appoint.loginUserName = '其他账号'`);
      expect(resultCode(await today())).toBe('IDENTITY_MISMATCH');
      await evaluate(`window.globalSycm.Appoint.loginUserName = ${JSON.stringify(account)}`);
      await page.Network.setCookie({ name: 'unexpected-session', value: 'foreign-scope', url: origin, secure: true });
      expect(resultCode(await today())).toBe('AUTH_EXPIRED');
      await page.Network.deleteCookies({ name: 'unexpected-session', url: origin });
      expect(jsonContent(await register())).toMatchObject({ success: true, accountId: account });

      monitoredResponse = { code: 1, msg: '没有权限', errorMessage: 'punish_required' };
      const beforeRivalVerification = paths.length;
      expect(resultCode(await shopMetric(compareMetrics, compareArgs))).toBe('PLATFORM_VERIFICATION');
      expect(paths.slice(beforeRivalVerification)).toEqual([readiness, monitoredPath]);

      const shopProfile = 'sycm_get_shop_profile';
      const peerDay = 'sycm_get_shop_daily_peer_benchmarks';
      const peerTrend = 'sycm_get_shop_peer_daily_trend';
      expect((await shopMetric(shopProfile)).structuredContent).toMatchObject({ status: 'results', shop_type: 'tmall',
        main_category_id: '9007199254740995', main_category_name: '家纺' });
      expect(requests.at(-1)).toEqual({ token });
      shopProfileResponse = { code: 0, data: { bcSeller: 'unknown', cateLevel1Id: cookie } };
      expect((await shopMetric(shopProfile)).structuredContent).toMatchObject({ status: 'unrecognized', shop_type: null, main_category_id: null });
      coreDailyResponse = { code: 0, data: { self: { shopId: store, uv: 11, payAmt: '27.05', statDate: '2026-11-29' },
        rivalAvg: { uv: { value: '12.50' }, payAmt: { value: '35.0' }, sucRefundRate: '0.02' },
        rivalGood: { uv: { value: '78.1' }, payAmt: '301.56' } } };
      expect((await shopMetric(peerDay, { end_date: '2026-11-29' })).structuredContent).toMatchObject({ status: 'results', period: 'day',
        self: { visitor_count: '11', paid_amount: '27.05' }, peer_mean: { visitor_count: '12.50', paid_amount: '35.0', successful_refund_rate: '0.02' },
        peer_high: { visitor_count: '78.1', paid_amount: '301.56' } });
      expect(requests.at(-1)).toMatchObject({ dateType: 'day', dateRange: '2026-11-29|2026-11-29', device: '0', token });
      trendResponse = { code: 0, data: { self: { statDate: lastDates, uv: [12, 0], payAmt: ['5.25', '0'] },
        rivalAvg: { statDate: { value: lastDates }, uv: { value: ['9.5', '1.2'] } }, rivalGood: { uv: [25, 10] } } };
      expect((await shopMetric(peerTrend)).structuredContent).toMatchObject({ status: 'results', requested_end_date: '2026-11-30',
        start_date: '2026-11-29', end_date: '2026-11-30', rows: [
          { date: '2026-11-29', self: { visitor_count: '12', paid_amount: '5.25' }, peer_mean: { visitor_count: '9.5' }, peer_high: { visitor_count: '25' } },
          { date: '2026-11-30', self: { visitor_count: '0', paid_amount: '0' }, peer_mean: { visitor_count: '1.2' }, peer_high: { visitor_count: '10' } },
        ] });
      trendResponse = { code: 0, data: { self: { statDate: lastDates }, rivalAvg: { uv: [1] } } };
      expect(resultCode(await shopMetric(peerTrend))).toBe('PAGE_READ_FAILED');
      changeTrendCookie = true;
      const beforeIntermediateCookie = paths.length;
      expect(resultCode(await call())).toBe('AUTH_EXPIRED');
      expect(paths.slice(beforeIntermediateCookie)).toEqual([readiness]);
      changeTrendCookie = false;
      await page.Network.setCookie({ ...trendCookie, value: cookie });
      await evaluate(`window.parseWithSource = JSON.parse; JSON.parse = (text, reviver) =>
        reviver ? window.parseWithSource(text, (key, value) => reviver(key, value)) : window.parseWithSource(text); void 0`);
      const beforeUnsupportedBrowser = paths.length;
      expect(resultCode(await today())).toBe('PAGE_READ_FAILED');
      expect(paths).toHaveLength(beforeUnsupportedBrowser);
      await evaluate('JSON.parse = window.parseWithSource');
      const beforeCookieChange = paths.length;
      await page.Network.setCookie({ ...trendCookie, value: 'changed-path-session' });
      expect(resultCode(await call())).toBe('AUTH_EXPIRED');
      expect(paths).toHaveLength(beforeCookieChange);
    } finally {
      await client.close();
      await page.close();
      await CDP.Close({ port, id: target.id });
    }
  }, 40_000);
});

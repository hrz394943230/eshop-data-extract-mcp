import { fixtureLoginArgs, fixtureGroupArgs, fixtureAlimamaArgs, fixtureBuyerArgs, fixtureCheckArgs, fixtureAuthResult } from '../../tests/support/auth-requests.js';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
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
const dmpDeniedReport = { info: { ok: false, code: 'PERMISSION_DENIED' } };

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
      window.descriptionReads = 0;
      window.identityReads = 0;
      window.lib = { mtop: { request: async ({ api, v, data }) => {
        if (api === 'mtop.taobao.detail.getdetail' && v === '6.0' &&
            data.itemNumId === new URL(location.href).searchParams.get('id')) {
          if (location.search.includes('verify_main=true')) return { ret: ['SUCCESS','FAIL_SYS_USER_VALIDATE::fixture-secret'] };
          if (location.search.includes('verify_after_main=true')) {
            document.body.insertAdjacentHTML('beforeend','<div role="dialog">为保障账号安全，请完成安全验证</div>');
          }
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
          window.descriptionReads++;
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
          if (location.search.includes('verify_pc=true')) return { ret: ['FAIL_SYS_USER_VALIDATE::fixture-secret'] };
          if (location.search.includes('verify_pc_pending=true')) {
            document.body.insertAdjacentHTML('beforeend','<div role="dialog">请拖动滑块完成验证</div>');
            return new Promise(() => {});
          }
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
        window.identityReads++;
        return { ret: [${JSON.stringify(ret)}], data: { nick: 'fixture-private-account', csrf: 'fixture-secret' } };
      } } };
    </script></body></html>`;
}

function resultCode(result: Awaited<ReturnType<Client['callTool']>>): unknown {
  const data = jsonContent(result);
  expect(result.isError || data.success === false).toBe(true);
  return data.code;
}

function jsonContent(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  const content = result.content;
  if (!Array.isArray(content) || content[0]?.type !== 'text') throw new Error('MCP error content is missing');
  try { return fixtureAuthResult(JSON.parse(content[0].text)); } catch { throw new Error(content[0].text); }
}

// With this fixture-only TLS identity, Chrome can map vendor origins to loopback
// before the server under test creates its first page. The key is never used outside tests.
const fixtureTls = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgZLEyVGDtH4IDtLB0
tRY3j2fpjQN6vfuNs/jyaODuTyyhRANCAAQbOHvSteGIVXXKJL2L8UcskyyaNIYm
lfFOQumsIAwmxQfFnSxO63Dwv5Q0TjlPaL7FGJb14mTWk0rR3w1UROXA
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBhDCCASqgAwIBAgIUAl5R51ItHjfvQI9RAjTlfJihA1UwCgYIKoZIzj0EAwIw
KDEmMCQGA1UEAwwdZXNob3AtY2RwLWludGVncmF0aW9uLmludmFsaWQwHhcNMjYx
MTI4MTQwMTAwWhcNMzYxMTI1MTQwMTAwWjAoMSYwJAYDVQQDDB1lc2hvcC1jZHAt
aW50ZWdyYXRpb24uaW52YWxpZDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABBs4
e9K14YhVdcokvYvxRyyTLJo0hiaV8U5C6awgDCbFB8WdLE7rcPC/lDROOU9ovsUY
lvXiZNaTStHfDVRE5cCjMjAwMB0GA1UdDgQWBBTStAmKfYBUcY5+nbl8nsgn5+k0
WTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCIHyejXFwRjtiDA8Z
SVlxgY9EiOeRrladDEV/uxKAhEFRAiEAtYhhnh579EWTTe/xEVuKalRGa9Nbm2ZT
yOTgV1LsORk=
-----END CERTIFICATE-----`,
};

describe.skipIf(!canRun)('Chrome CDP browser integration', () => {
  let child: ChildProcess;
  let profileDir: string;
  let port: number;
  let previousPort: string | undefined;
  let isCdpAvailable: () => Promise<boolean>;
  let openPage: (url: string) => Promise<string>;
  let readAuthorizedPage: typeof import('../cdp/page-session.js').readAuthorizedPage;
  let listSupportedPages: typeof import('../cdp/page-session.js').listSupportedPages;
  let browserTargets: typeof import('./cdp-browser.js');
  let httpsFixture: https.Server;
  let serveFixture: http.RequestListener | undefined;

  beforeAll(async () => {
    port = await reservePort();
    profileDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'eshop-cdp-zero-target-integration-'),
    );
    previousPort = process.env.CDP_PORT;
    process.env.CDP_PORT = String(port);
    httpsFixture = https.createServer(fixtureTls, (req, res) => {
      if (serveFixture) serveFixture(req, res);
      else res.writeHead(404).end();
    });
    await new Promise<void>((resolve, reject) => {
      httpsFixture.once('error', reject);
      httpsFixture.listen(0, '127.0.0.1', resolve);
    });
    const address = httpsFixture.address();
    if (!address || typeof address === 'string') throw new Error('无法启动 HTTPS fixture');
    const origins = ['login.taobao.com', 'www.taobao.com', 'one.alimama.com', 'dmp.taobao.com', 'dmp.advgateway.taobao.com',
      'sec.taobao.com', 'sec.tmall.com'];
    const hostRules = origins.map(host => `MAP ${host} 127.0.0.1:${address.port}`).join(', ');
    const fixtureSpki = createHash('sha256').update(
      new X509Certificate(fixtureTls.cert).publicKey.export({ type: 'spki', format: 'der' }),
    ).digest('base64');

    const args = [
      `--remote-debugging-port=${port}`,
      '--enable-automation',
      `--user-data-dir=${profileDir}`,
      '--headless=new',
      '--no-startup-window',
      '--no-proxy-server',
      `--host-resolver-rules=${hostRules}`,
      `--ignore-certificate-errors-spki-list=${fixtureSpki}`,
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
    if (httpsFixture) {
      httpsFixture.closeAllConnections();
      await new Promise<void>(resolve => httpsFixture.close(() => resolve()));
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

  it('万相台真实浏览器登记容许已知 Cookie 轮换，并独立计时核验账号和读取报表', async () => {
    const dataDir = path.join(profileDir, 'wxt-registration-and-deadlines');
    const origin = 'https://one.alimama.com';
    let account = 'fixture-verified-wxt-account';
    const anchor = 'fixture-stable-alimama-login';
    const csrf = 'fixture-registration-csrf-value';
    const mcp = new Client({ name: 'wxt-registration-and-deadlines', version: '1.0.0' });
    // DMP migration is delivered separately; this fixture exercises real WXT HTTP/CDP only.
    const entry = path.join(profileDir, 'wxt-login-entry.mjs');
    await fs.writeFile(entry, `import { dmpPlatform } from ${JSON.stringify(new URL('./platforms/dmp.ts', import.meta.url).href)};
      dmpPlatform.checkAccess = async () => ({ valid: false });
      await import(${JSON.stringify(new URL('../index.ts', import.meta.url).href)});`);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', entry],
      env: { CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: dataDir }, stderr: 'ignore',
    });
    const { webSocketDebuggerUrl } = await CDP.Version({ port });
    const browser = await CDP({ target: webSocketDebuggerUrl });
    const existingTargets = new Set((await browser.Target.getTargets()).targetInfos.map(target => target.targetId));
    let probe = 0;
    let delayedProbe = -1;
    let slowReport = false;
    const observed: string[] = [];
    let rotateAnchor = false;
    let groupMemberId = 23;
    let reportGroupId = 0;
    try {
      serveFixture = (req, res) => {
        const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
        if (url.origin !== origin) return void res.writeHead(404).end();
        const cookie = (name: string, value: string, domain = 'Domain=.alimama.com; ') =>
          `${name}=${value}; ${domain}Secure; HttpOnly; Path=/`;
        if (url.pathname === '/') {
          return void res.writeHead(302, { Location: `/index.html?csrfId=${csrf}` }).end();
        }
        if (url.pathname === '/index.html') {
          return void res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': [
            cookie('lid', account), cookie('sn', account), cookie('cookie2', anchor),
            cookie('_tb_token_', 'fixture-parent-token-0'), cookie('_tb_token_', 'fixture-host-token-0', ''),
            cookie('tfstk', 'fixture-tfstk-0'),
          ] }).end(`<!doctype html><title>万相台登记回归</title><script>fetch('/member/checkAccess.json?csrfId=${csrf}',{method:'POST'});</script>`);
        }
        if (req.method !== 'POST' || url.searchParams.get('csrfId') !== csrf) return void res.writeHead(401).end();
        req.resume();
        observed.push(url.pathname);
        const send = (data: unknown, cookies: string[] = []) => res.writeHead(200, {
          'Content-Type': 'application/json', 'Set-Cookie': cookies,
        }).end(JSON.stringify({ info: { ok: true }, data }));
        if (url.pathname === '/member/checkAccess.json') {
          const number = ++probe;
          const reply = () => send({ meta: { nickName: account, memberId: 23 } }, [
            cookie('_tb_token_', `fixture-parent-token-${number}`), cookie('_tb_token_', `fixture-host-token-${number}`, ''),
            cookie('tfstk', `fixture-tfstk-${number}`),
            ...(rotateAnchor ? [cookie('cookie2', 'fixture-different-alimama-login')] : []),
          ]);
          if (number === delayedProbe) setTimeout(reply, 8_000);
          else reply();
          return;
        }
        if (url.pathname === '/component/findList.json') {
          const component = (code: string, subComponentList: unknown[] = []) => ({ code, subComponentList });
          return void send({ list: [component('b_onebp_main_step_one_scene', [
            component('bizCode', [component('scene', [component('onebpSite', [component('onebpSite')])])]),
          ])] });
        }
        if (url.pathname === '/campaignGroup/findPage.json') {
          const row = (group: number, reportGroup: number) => ({
            campaignGroupId: group, campaignGroupName: `group ${group}`, bizCode: 'onebpSite',
            reportInfoList: [{ campaignGroupId: reportGroup, memberId: groupMemberId, charge: 12.5,
              condition: { startTime: '2026-10-02', endTime: '2026-10-02' } }],
          });
          return void send({ count: 1, list: [row(101, reportGroupId)] });
        }
        if (url.pathname === '/report/query.json') {
          const reply = () => send({ list: [{ charge: 12.5, memberId: 23 }] });
          if (slowReport) setTimeout(reply, 8_000);
          else reply();
          return;
        }
        res.writeHead(404).end();
      };
      await mcp.connect(transport);
      const register = () => mcp.callTool({ name: "login", arguments: fixtureAlimamaArgs({}) }, undefined, { timeout: 35_000 });
      const login = await register();
      expect(jsonContent(login)).toMatchObject({ success: false, status: 'partial', platforms: [
        expect.objectContaining({ platformId: 'wxt', success: true, accountId: account }),
        expect.objectContaining({ platformId: 'dmp', success: false }),
      ] });
      const snapshotFile = path.join(dataDir, 'cookies', 'wxt', `${account}.json`);
      const snapshot = JSON.parse(await fs.readFile(snapshotFile, 'utf8'));
      expect(snapshot).toMatchObject({ accountId: account, storeId: '23', csrfId: csrf });
      const capturedProbe = Number(snapshot.cookies.find((c: { name: string; domain: string }) => c.name === '_tb_token_' && c.domain === '.alimama.com').value.split('-').at(-1));
      expect(capturedProbe).toBeGreaterThan(0);
      expect(capturedProbe).toBeLessThanOrEqual(probe);
      expect(snapshot.cookies).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: '_tb_token_', domain: '.alimama.com', value: `fixture-parent-token-${capturedProbe}` }),
        expect.objectContaining({ name: '_tb_token_', domain: 'one.alimama.com', value: `fixture-host-token-${capturedProbe}` }),
        expect.objectContaining({ name: 'tfstk', value: `fixture-tfstk-${capturedProbe}` }),
      ]));
      const { targetInfos } = await browser.Target.getTargets();
      const wxt = targetInfos.find(target => target.title === '万相台登记回归');
      expect(wxt).toBeDefined();
      await browser.Target.activateTarget({ targetId: wxt!.targetId });
      const tokenPage = await CDP({ port, target: wxt!.targetId });
      try {
        // These operations affect the user's tab. Managed API calls must remain
        // independent; document-local CSRF lifetime has its own focused tests.
        await tokenPage.Runtime.evaluate({ expression: "history.replaceState(null, '', '/index.html'); performance.clearResourceTimings();" });
        const afterClear = await mcp.callTool({ name: 'wxt_get_account', arguments: {} });
        expect(jsonContent(afterClear)).toMatchObject({ account_id: account });
        await tokenPage.Page.enable();
        const loaded = tokenPage.Page.loadEventFired();
        await tokenPage.Page.reload();
        await loaded;
        const afterReload = await mcp.callTool({ name: 'wxt_get_account', arguments: {} });
        expect(jsonContent(afterReload)).toMatchObject({ account_id: account });
        // A fresh page request supplies the new document's token.
        await tokenPage.Runtime.evaluate({ expression: `new Promise((resolve, reject) => {
          const observer = new PerformanceObserver(list => {
            if (list.getEntries().some(entry => entry.name.includes('/member/checkAccess.json?csrfId='))) {
              observer.disconnect(); resolve(true);
            }
          });
          observer.observe({ type: 'resource' });
          fetch('/member/checkAccess.json?csrfId=${csrf}', { method: 'POST' }).then(response => response.text())
            .catch(error => { observer.disconnect(); reject(error); });
        })`, awaitPromise: true });
      } finally { await tokenPage.close(); }
      // Business requests use the latest registered identity, independently of user tabs.
      expect(jsonContent(await mcp.callTool({ name: 'wxt_get_account', arguments: {} })))
        .toMatchObject({ account_id: account });
      const originalAccount = account;
      account = 'fixture-second-wxt-account';
      await fs.writeFile(path.join(dataDir, 'cookies', 'wxt', `${account}.json`),
        JSON.stringify({ ...snapshot, accountId: account, updatedAt: new Date().toISOString() }));
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(jsonContent(await mcp.callTool({ name: 'wxt_get_account', arguments: {} })))
          .toMatchObject({ account_id: account });
      }
      account = originalAccount;
      await fs.writeFile(snapshotFile, JSON.stringify({ ...snapshot, updatedAt: new Date().toISOString() }));
      delayedProbe = probe + 2;
      slowReport = true;
      const report = await mcp.callTool({
        name: 'wxt_get_scene_summary',
        arguments: { scenes: ['onesite'], startDate: '2026-10-02', mode: 'settled' },
      }, undefined, { timeout: 55_000 });
      expect(jsonContent(report), observed.join(', ')).toMatchObject({
        account_id: account, scenes: [{ scene: 'onesite', reports: [{ status: 'results', metrics: { spend: 12.5 } }] }],
      });
      expect(JSON.stringify(report)).not.toContain('fixture-parent-token');
      expect(JSON.stringify(report)).not.toContain(anchor);
      slowReport = false;
      const group = (campaign_group_id?: string) => mcp.callTool({
        name: 'wxt_list_campaign_group_report_page',
        arguments: { scenes: ['onesite'], startDate: '2026-10-02',
          ...(campaign_group_id && { campaign_group_id }) },
      });
      expect(jsonContent(await group())).toMatchObject({
        status: 'results', rows: [{ campaign_group_id: '101', metrics: null }],
      });
      expect(jsonContent(await group('101'))).toMatchObject({
        status: 'results', rows: [{ campaign_group_id: '101', metrics: null }],
      });
      reportGroupId = 100;
      expect(jsonContent(await group())).toMatchObject({
        status: 'results', rows: [{ campaign_group_id: '101', metrics: null }],
      });
      expect(jsonContent(await group('101'))).toMatchObject({ code: 'IDENTITY_MISMATCH' });
      expect(jsonContent(await group())).toMatchObject({ rows: [{ metrics: null }] });
      groupMemberId = 24;
      expect(jsonContent(await group())).toMatchObject({ code: 'IDENTITY_MISMATCH' });
      rotateAnchor = true;
      // Explicit login re-registers the same verified identity after SSO rotates its cookies.
      const refreshed = await register();
      expect(jsonContent(refreshed)).toMatchObject({ platforms: [
        expect.objectContaining({ platformId: 'wxt', success: true, accountId: account }),
        expect.objectContaining({ platformId: 'dmp', success: false }),
      ] });
      expect(JSON.parse(await fs.readFile(snapshotFile, 'utf8'))).toMatchObject({ accountId: account, storeId: '23',
        cookies: expect.arrayContaining([expect.objectContaining({ name: 'cookie2', value: 'fixture-different-alimama-login' })]) });
    } finally {
      serveFixture = undefined;
      await mcp.close();
      const { targetInfos } = await browser.Target.getTargets();
      for (const target of targetInfos.filter(target => target.type === 'page' && !existingTargets.has(target.targetId))) {
        await browser.Target.closeTarget({ targetId: target.targetId });
      }
      await browser.close();
    }
  }, 180_000);

  it('万相台全部报表通过托管接口查询，保留分页与权限语义并隔离账号', async () => {
    const dataDir = path.join(profileDir, 'wxt-mcp-data');
    const cookieDir = path.join(dataDir, 'cookies', 'wxt');
    const snapshotUpdatedAt = new Date().toISOString();
    await fs.mkdir(cookieDir, { recursive: true });
    await fs.writeFile(path.join(cookieDir, 'fixture-merchant.json'), JSON.stringify({
      platformId: 'wxt', accountId: 'fixture-merchant', storeId: '18', authSource: 'alimama_login',
      updatedAt: snapshotUpdatedAt, cookies: [], cookieString: 'wxt-session=fixture-wxt-cookie', csrfId: '', tokens: {},
    }));
    const target = await CDP.New({ port, url: 'about:blank' });
    const page = await CDP({ port, target: target.id });
    const browser = await CDP({ target: (await CDP.Version({ port })).webSocketDebuggerUrl });
    const fixturePages = new Map<string, CDP.Client>();
    const fixtureErrors: unknown[] = [];
    let fixtureTimezone = 'Pacific/Kiritimati';
    const mcp = new Client({ name: 'wxt-report-integration', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
      env: { CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: dataDir, TZ: 'Pacific/Honolulu' }, stderr: 'ignore',
    });
    const origin = 'https://one.alimama.com';
    const token = 'fixture-current-csrf';
    const privateValue = 'fixture-not-a-business-field';
    const campaignCookie = 'fixture-wxt-campaign-credential';
    const campaignDetailPath = '/campaign/get.json';
    const detailCookie = 'fixture-wxt-campaign-detail-credential';
    const detailCampaignId = '9007199254747333';
    const longCampaignId = '9007199254740993';
    const logCookie = 'fixture-wxt-log-credential';
    const operationPath = '/oplog/findList.json';
    const crowdBindingsPath = '/crowd/findList.json';
    const creativePagePath = '/creative/horizontal/findPage.json';
    const keywordPagePath = '/bidword/findList.json';
    const keywordScoresPath = '/bidword/qscore/list.json';
    const negativeKeywordsPath = '/bidword/blackword/findList.json';
    const negativeKeywordsCookie = 'fixture-wxt-negative-cookie';
    const crowdPagePath = '/crowd/horizontal/findPage.json';
    const adgroupPagePath = '/adgroup/horizontal/findPage.json';
    const adgroupDetailPath = '/adgroup/get.json';
    const detailAdgroupId = '9007199254747555';
    const adgroupDetailCookie = 'fixture-wxt-adgroup-detail-cookie';
    const campaignGroupPagePath = '/campaignGroup/findPage.json';
    const campaignGroupCatalogPath = '/component/findList.json';
    const sceneCatalogCookie = 'fixture-wxt-scene-catalog-cookie';
    const defaultCampaignGroupScenes = ['onebpSearch', 'onebpDisplay', 'onebpSite', 'onebpOther'];
    const creativeCookie = 'fixture-creative-workbench-cookie';
    const targetReportCookie = 'fixture-wxt-target-report-cookie';
    const keywordScoresCookie = 'fixture-wxt-keyword-score-cookie';
    const adgroupReportCookie = 'fixture-wxt-adgroup-report-cookie';
    const campaignGroupCookie = 'fixture-wxt-campaign-group-cookie';
    const numericCredential = 8675309;
    const observed: Array<{ endpoint: string; csrf: string | null; parameters: Record<string, unknown> }> = [];
    const latestRequest = (endpoint: string) => observed.filter(row => row.endpoint === endpoint).at(-1);
    let account = 'fixture-merchant';
    let memberId = 18;
    let memberIdOverride: unknown;
    let accessCalls = 0;
    let transientMemberAfterReport: number | undefined;
    let switchTimezoneAt: number | undefined;
    let emptySummaryMode: boolean | undefined;
    let denySettledSummary = false;
    let realtimeSummaryOverride: Record<string, unknown> | undefined;
    let settledSummaryOverride: Record<string, unknown> | undefined;
    let settledSummaryEnvelope: Record<string, unknown> | undefined;
    let campaignPageOverride: Record<string, unknown> | null | undefined;
    let campaignDetailReply: unknown;
    let campaignDetailHttpStatus = 200;
    let operationLogOverride: unknown;
    let operationLogEnvelope: unknown;
    let crowdBindingsOverride: unknown;
    let creativePageOverride: unknown;
    let creativePageHttpStatus = 200;
    let targetReportOverride: unknown;
    let targetReportHttpStatus = 200;
    let adgroupReportOverride: unknown;
    let adgroupReportHttpStatus = 200;
    let adgroupDetailReply: unknown;
    let adgroupDetailHttpStatus = 200;
    let campaignGroupReportOverride: unknown;
    let campaignGroupReportHttpStatus = 200;
    let campaignGroupSceneCodes = defaultCampaignGroupScenes;
    let campaignGroupCatalogOverride: unknown;
    let campaignGroupCatalogHttpStatus = 200;
    let switchDuringSceneCatalog = false;
    const sceneCatalog = (leaves: Record<string, unknown>[], rootFields: Record<string, unknown> = {}) => ({ list: [{
      componentCode: 'b_onebp_main_step_one_scene', ...rootFields, subComponentList: [{ code: 'bizCode', subComponentList: [
        { code: 'main', subComponentList: [{ code: 'marketing', subComponentList: leaves }] },
      ] }],
    }] });
    let keywordScoresOverride: unknown;
    let negativeKeywordsReply: unknown;
    let keywordHourlyReply: unknown;
    let campaignTrendReply: unknown;
    let potentialKeywordReply: unknown;
    let creativeEligibilityReply: unknown;
    let creativeMaterialReply: unknown;
    let personalizedCreativeReply: unknown;
    let materialContentReply: unknown;
    let materialInterestReply: unknown;
    let keywordScoresHttpStatus = 200;
    let stallKeywordScores = false;
    let releaseStalledScores: (() => Promise<unknown>) | undefined;
    let stalledScoreNetworkId: string | undefined;
    const canceledRequests = new Set<string>();
    let reportState: 'ready' | 'empty' | 'forbidden' | 'switch-store' | 'expired' | 'redirect' | 'verification' |
      'login-redirect' | 'unknown-redirect' | 'mixed-verification' | 'verification-html' |
      'missing-plans' | 'invalid-plan' | 'invalid-summary-row' | 'invalid-summary-count' |
      'missing-adgroups' | 'empty-adgroups' | 'repeat-plans' | 'campaign-credential' | 'short-plans' |
      'invalid-adgroups' | 'invalid-adgroup-row' | 'unrecognized-adgroup-row' | 'short-page-without-total' |
      'changed-total' | 'final-page-without-total' | 'legacy-lagging-total' | 'legacy-empty-tail' |
      'legacy-counted-empty-tail' = 'ready';
    let completedCalls = 0;
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const { scene, offset, itemIds, ...rest } = args;
      const canonicalArgs = name === 'wxt_get_scene_summary' ? { ...rest, ...(scene && { scenes: [scene] }) }
        : name === 'wxt_list_campaign_page' ? { ...rest, ...(scene && { scenes: [scene] }), ...(offset !== undefined && { offsets: { [String(scene ?? 'onesite')]: offset } }), ...(itemIds && { item_ids: itemIds }), max_pages: rest.max_pages ?? (scene ? 1 : 2) } : args;
      const result = await mcp.callTool({ name, arguments: canonicalArgs });
      if (!result.isError && name === 'wxt_get_scene_summary') {
        const payload = jsonContent(result);
        const first = payload.scenes[0];
        const { scenes: _scenes, ...scope } = payload;
        const view = { ...scope, scene: first.scene, ...first.reports[0],
          ...Object.fromEntries(first.reports.map((report: { mode: string }) => [report.mode, report])),
          scenes: Object.fromEntries(payload.scenes.map((group: { scene: string; reports: Array<{ metrics: unknown }> }) => [group.scene, group.reports[0].metrics])) };
        return { ...result, structuredContent: view, content: [{ type: 'text' as const, text: JSON.stringify(view) }] };
      }
      if (!result.isError && name === 'wxt_list_campaign_page') {
        const payload = jsonContent(result);
        const view = { ...payload, ...payload.groups[0], rows: payload.groups.flatMap((group: { rows: unknown[] }) => group.rows) };
        return { ...result, structuredContent: view, content: [{ type: 'text' as const, text: JSON.stringify(view) }] };
      }
      if (++completedCalls % 50 === 0) console.info('Managed WXT regression calls completed:', completedCalls);
      return result;
    };
    try {
      await page.Page.enable();
      await page.Network.enable();
      // Keep the browser one calendar day ahead of the MCP process.
      await page.Emulation.setTimezoneOverride({ timezoneId: 'Pacific/Kiritimati' });
      await page.Network.setCookie({ url: origin, name: 'wxt-session', value: 'fixture-wxt-cookie', secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/campaign/horizontal', name: 'campaign-credential',
        value: campaignCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/campaign/horizontal', name: 'campaign-numeric-credential',
        value: String(numericCredential), secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/campaign/horizontal', name: 'campaign-short-credential',
        value: 's7', secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: campaignDetailPath, name: 'wxt-detail-token',
        value: detailCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: campaignDetailPath, name: 'wxt-detail-numeric-token',
        value: String(numericCredential), secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/oplog', name: 'wxt-log-token', value: logCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/creative/horizontal', name: 'wxt-creative-token',
        value: creativeCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/creative/horizontal', name: 'wxt-creative-numeric-token',
        value: String(numericCredential), secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/creative/material', name: 'wxt-material-numeric-token',
        value: String(numericCredential), secure: true, httpOnly: true });
      for (const path of ['/bidword', '/crowd/horizontal']) {
        await page.Network.setCookie({ url: origin, path, name: 'wxt-target-report-token',
          value: targetReportCookie, secure: true, httpOnly: true });
      }
      await page.Network.setCookie({ url: origin, path: '/bidword/qscore', name: 'wxt-keyword-score-token',
        value: keywordScoresCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/bidword/blackword', name: 'wxt-negative-keyword-token',
        value: negativeKeywordsCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/adgroup/horizontal', name: 'wxt-adgroup-report-token',
        value: adgroupReportCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: adgroupDetailPath, name: 'wxt-adgroup-detail-token',
        value: adgroupDetailCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: adgroupDetailPath, name: 'wxt-adgroup-detail-numeric-token',
        value: String(numericCredential), secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/campaignGroup', name: 'wxt-campaign-group-token',
        value: campaignGroupCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: campaignGroupCatalogPath, name: 'wxt-scene-catalog-token',
        value: sceneCatalogCookie, secure: true, httpOnly: true });
      const installFixture = async (page: CDP.Client) => {
        await page.Network.enable();
        await page.Emulation.setTimezoneOverride({ timezoneId: fixtureTimezone });
      page.Network.loadingFailed(({ requestId, canceled }) => {
        if (canceled) canceledRequests.add(requestId);
      });
      await page.Fetch.enable({ patterns: [{ urlPattern: '*' }] });
      page.Fetch.requestPaused(({ request, requestId, resourceType, networkId }) => {
        const url = new URL(request.url);
        const respond = (status: number, contentType: string, body: string) => page.Fetch.fulfillRequest({
          requestId, responseCode: status,
          responseHeaders: [{ name: 'Content-Type', value: contentType }], body: Buffer.from(body).toString('base64'),
        });
        if (resourceType === 'Document') {
          return void respond(200, 'text/html; charset=utf-8', `<!doctype html><title>万相台测试页</title><script>fetch('/fixture-bootstrap?csrfId=${token}')</script>`);
        }
        const json = (status: number, body: unknown) => respond(status, 'application/json', JSON.stringify(body));
        if (url.origin !== origin || request.method !== 'POST') return void json(404, {});
        const parameters = JSON.parse(request.postData ?? '{}') as Record<string, unknown>;
        observed.push({ endpoint: url.pathname, csrf: url.searchParams.get('csrfId'), parameters });
        if (url.pathname === '/member/checkAccess.json') {
          accessCalls++;
          if (reportState === 'expired') return void json(401, {});
          const switched = transientMemberAfterReport !== undefined &&
            observed.filter(row => row.endpoint !== '/member/checkAccess.json').length >= transientMemberAfterReport;
          if (switched) transientMemberAfterReport = undefined;
          const body = { info: { ok: true }, data: { meta: {
            nickName: account, memberId: memberIdOverride === undefined
              ? (switched ? memberId + 1 : memberId) : memberIdOverride, unrelated: privateValue,
          } } };
          if (accessCalls === switchTimezoneAt) {
            return void page.Emulation.setTimezoneOverride({ timezoneId: 'Pacific/Kiritimati' })
              .then(() => json(200, body), () => json(500, {}));
          }
          return void json(200, body);
        }
        if (reportState === 'forbidden') return void json(403, { raw: privateValue });
        if (url.pathname === campaignDetailPath) {
          if (reportState === 'switch-store') memberId++;
          if (campaignDetailHttpStatus !== 200) return void json(campaignDetailHttpStatus, {});
          if (parameters.campaignId === longCampaignId) {
            const campaign = parameters.bizCode === 'onebpSearch' ? {
              campaignId: Number(longCampaignId), campaignIdStr: longCampaignId, bizCode: 'onebpSearch', memberId: '18',
            } : null;
            return void json(200, { info: { ok: true }, data: { campaign } });
          }
          const campaign = parameters.campaignId === '41' ? { campaignId: 41, campaignName: '计划 41', dayBudget: 0 } :
            parameters.bizCode === 'onebpSearch' ? {
              campaignId: Number(detailCampaignId), campaignIdStr: detailCampaignId, bizCode: 'onebpSearch',
              campaignName: '雨伞推广 ' + detailCookie, campaignGroupId: Number('9007199254747441'), campaignGroupIdStr: '9007199254747441',
              memberId: '18', onlineStatus: 0, displayStatus: 'pause', promotionModel: 'daily',
              dmcType: 'normal', budgetPeriod: 'day', dayBudget: '150.50', totalBudget: '8.675309e6',
              bidType: 'manual', bidTypeV2: 2, bidTargetV2: 'click', optimizeTarget: 'trade',
              constraintType: 'ratio', constraintValue: '2.5', credentials: privateValue, token,
            } : null;
          return void json(200, campaignDetailReply ?? { info: { ok: true }, data: { campaign } });
        }
        if (url.pathname === adgroupDetailPath) {
          if (reportState === 'switch-store') memberId++;
          if (adgroupDetailHttpStatus !== 200) return void json(adgroupDetailHttpStatus, {});
          const adgroup = { campaignId: Number(detailCampaignId), campaignIdStr: detailCampaignId, bizCode: 'onebpDisplay',
            adgroupId: Number(detailAdgroupId), adgroupIdStr: detailAdgroupId, memberId: 18,
            displayStatus: 'start', promotionType: 1, campaignName: '雨伞推广',
            material: { materialId: Number('9007199254748999'), materialIdStr: '9007199254748999',
              title: '折叠伞 ' + adgroupDetailCookie, materialName: '素材备选名', linkUrl: privateValue },
            adgroupOcpc: { enableOcpc: true, ocpcRatio: '25', unexpected: privateValue }, authToken: token,
          };
          return void json(200, adgroupDetailReply ?? { info: { ok: true }, data: { adgroup } });
        }
        if (reportState === 'redirect' || reportState === 'login-redirect' || reportState === 'unknown-redirect') {
          const redirects = { redirect: '/_____tmd_____/verify', 'login-redirect': 'https://login.alimama.com/login',
            'unknown-redirect': '/internal-sso-handoff' };
          return void page.Fetch.fulfillRequest({ requestId, responseCode: 302,
            responseHeaders: [{ name: 'Location', value: redirects[reportState] }], body: '' });
        }
        if (reportState === 'verification') return void json(403, { info: { ok: false, code: 'USER_VERIFY' } });
        if (reportState === 'mixed-verification') return void json(403, {
          info: { ok: false, code: 'NO_PERMISSION', message: '当前请求要求人工操作', errorCode: 'RGV587_ERROR' },
        });
        if (reportState === 'verification-html') return void page.Fetch.fulfillRequest({ requestId, responseCode: 403,
          responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
          body: Buffer.from('<!doctype html><form action="/verify"><input></form>').toString('base64') });
        if (url.pathname === negativeKeywordsPath) {
          return void json(200, negativeKeywordsReply ?? { info: { ok: true }, data: { campaignId: parameters.campaignId,
            adgroupId: parameters.adgroupId ?? 0, memberId, list: [
              { word: '办公雨伞', matchScope: 1, blockQueryType: 'BRAND' },
              { word: '教学雨伞', matchScope: '2', blockQueryType: 'VALUE' },
              { word: '%66ixture-wxt-negative-cookie', matchScope: 1 },
              { word: token, matchScope: 2 },
              { word: '无法解释的规则', matchScope: 8 },
            ] } });
        }
        if (url.pathname === '/potential/bidword/findList.json') {
          return void json(200, potentialKeywordReply ?? { info: { ok: true }, data: { memberId, list: [
            { originalWord: '潜力雨伞', isBlackWord: 0, potentialIndex: '73.5', adPv: 12, ctr: '0.5', charge: 0,
              itemColInshopNum: 2, shopColDirNum: '0', colCartNum: 3 },
            { originalWord: '搜索 %66ixture-current-csrf', isBlackWord: 1 },
            { originalWord: '潜力伞套', isBlackWord: 1, click: 1 },
          ] } });
        }
        if (url.pathname === '/creative/tabCheck.json') {
          return void json(200, creativeEligibilityReply ?? { info: { ok: true }, data: { memberId, hasCustomCreativeTab: true,
            hasPersonalizedAigcTab: '1' } });
        }
        if (url.pathname === '/creative/material/report.json') {
          return void json(200, creativeMaterialReply ?? { info: { ok: true }, data: { memberId, mediaMaterialList: [
            { materialId: 9007199254740992, materialIdStr: '9007199254740993', reportInfo: { impressionCount: '16', ctr: '12.5' } },
            { materialId: 31, adPv: 30, ctr: 0 },
            { materialId: 9007199254740992, reportInfo: { impressionCount: 3, ctr: 0.8 } },
            { materialId: '32', reportInfo: { adPv: numericCredential, ctr: '0.02' }, hidden: privateValue },
          ] } });
        }
        if (url.pathname === '/creative/material/totalReport.json') {
          return void json(200, personalizedCreativeReply ?? { info: { ok: true }, data: { memberId,
            adPv: '16', click: 2, ctr: '0.125', newAdPv: 4, newClick: 0, newCtr: '2.5', any: privateValue,
          } });
        }
        if (url.pathname === '/creative/material/contentInsight.json') {
          return void json(200, materialContentReply ?? { info: { ok: true }, data: { memberId,
            summary: `伞面收纳 ${token}`, insightDetails: [{ insightLabel: '构图', insightDescription: '折叠尺寸' }], other: privateValue,
          } });
        }
        if (url.pathname === '/creative/material/interestWord.json') {
          return void json(200, materialInterestReply ?? { info: { ok: true }, data: { memberId,
            top: [{ clusterWord: '折叠雨伞', ctr: '12.5' }, { clusterWord: `附带 ${token}`, ctr: 0.5 }],
            bottom: [{ clusterWord: '长柄伞', ctr: 0 }],
          } });
        }
        if (url.pathname === operationPath) {
          if (reportState === 'switch-store') memberId++;
          if (operationLogEnvelope !== undefined) return void json(200, operationLogEnvelope);
          const list = [
            { operTime: `${parameters.startTime} 09:35:00`, operName: '店铺员工', operPlatformName: '万相台',
              entityTypeGroupName: '计划', operationGroupName: '修改预算', content: `预算更新 ${logCookie} ${token} 来源 203.0.113.21: 完成`,
              ip: '203.0.113.21', unrelated: privateValue },
            { ip: '[2001:db8::a]:443', operName: '值班员工 2001:DB8::A',
              content: '{"ip":"2001:0db8:0:0:0:0:0:000a","escaped":"\\u0020\\u0032001:db8::a","colon":"2001:db8::a:Error","source":"Source:2001:db8::a","dots":"2001:db8::a...Error","dot":"2001:db8::a.BAD.DEAD","other":"2001:db8::a:e","other_prefix":"ce:2001:db8::a.BAD","adjacent":"2001:db8::b:2001:db8::a","repeated":"2001:db8::a:2001:db8::a"}' },
            { content: token, operName: logCookie, unrelated: privateValue },
          ];
          return void json(200, { info: { ok: true }, data: operationLogOverride === undefined
            ? { list, isPageNext: Number(parameters.offset) ? false : 'true' } : operationLogOverride });
        }
        if (url.pathname === crowdBindingsPath) {
          if (reportState === 'switch-store') memberId++;
          const [scope] = parameters.crowdBindQueryList as [Record<string, unknown>];
          const crowdList = [
            { ...scope, crowdId: '9007199254741201', crowd: { crowdId: '9007199254741201', crowdName: '店铺高潜访客',
              label: { labelGroupName: '店铺人群' } }, price: { discount: 0 }, onlineStatus: 1, unrelated: privateValue },
            { crowd: { crowdId: 58, crowdName: token }, price: { discount: '25%' }, onlineStatus: 'pause' },
            { crowdId: 59, crowd: { crowdId: 60, crowdName: '不一致的绑定' } },
          ];
          return void json(200, { info: { ok: true }, data: crowdBindingsOverride === undefined
            ? { list: [{ ...scope, crowdList }] } : crowdBindingsOverride });
        }
        if (url.pathname === creativePagePath) {
          if (reportState === 'switch-store') memberId++;
          if (creativePageHttpStatus !== 200) return void json(creativePageHttpStatus, {});
          if (creativePageOverride !== undefined) return void json(200, { info: { ok: true }, data: creativePageOverride });
          const [campaignIdStr] = parameters.campaignIdList as string[];
          const adgroupId = (parameters.adgroupIdList as string[] | undefined)?.[0] ?? 901;
          const { conditionList: [period] } = parameters.rptQuery as { conditionList: Array<Record<string, unknown>> };
          const offset = Number(parameters.offset);
          const count = parameters.adgroupIdList ? 1 : 41;
          const firstId = offset === 0 ? '9007199254741153' : '9007199254741161';
          const list = Array.from({ length: Math.max(0, Math.min(40, count - offset)) }, (_, index) => ({
            campaignId: Number(campaignIdStr), campaignIdStr, adgroupId, bizCode: parameters.bizCode,
            creativeId: index === 0 ? Number(firstId) : index + 100,
            creativeIdStr: index === 0 ? firstId : undefined,
            creativeName: index === 0 ? '首图版本 ' + creativeCookie : '创意 ' + index,
            creativeType: 13, onlineStatus: 1, audit: { status: 'approved', note: privateValue },
            materialId: index === 0 ? '9007199254741151' : undefined,
            creativePromotionEntity: index === 1 ? undefined : {
              material: { materialId: '9007199254741159', title: '推广商品', imgUrl: privateValue },
            },
            mediaMaterialList: index < 2 ? [{ materialId: '9007199254741151', materialName: '实拍素材',
              originMaterialType: 122, format: 12, audit: { status: 'approved' }, playbackUrl: privateValue }] : undefined,
            titleMaterialList: index < 2 ? [{ materialId: 52, materialName: '标题 ' + creativeCookie, originMaterialType: 6,
              content: '防水轻便 ' + creativeCookie }, ...(index === 1 ? [{ content: '只有文案' }] : [])] : undefined,
            children: index === 1 ? [{ materialList: [{ materialId: 71, materialName: '备选图', format: 1, audit: { status: 'pending' } }] },
              { materialList: [] }, {}] : undefined,
            reportInfoList: [
              { condition: { ...period, endTime: '2001-01-02' }, charge: 9999, click: 9999 },
              { condition: { ...period, isRt: !period.isRt }, charge: 9999, click: 9999 },
              ...(index === 1 ? [] : [{
                condition: { ...period, startTime: String(period.startTime) + ' 00:00:00',
                  endTime: String(period.endTime) + 'T00:15:00+14:00' },
                charge: index === 0 ? '0.0' : '12.50', adPv: '12', alipayInshopNum: 0,
                click: '3', ctr: '2.5e-1', cvr: '8.675309e6', extra: privateValue,
              }]),
            ],
          }));
          return void json(200, { info: { ok: true }, data: { list, count: String(count), memberId, bizCode: parameters.bizCode } });
        }
        if (url.pathname === keywordPagePath || url.pathname === crowdPagePath) {
          if (reportState === 'switch-store') memberId++;
          if (targetReportHttpStatus !== 200) return void json(targetReportHttpStatus, {});
          if (targetReportOverride !== undefined) return void json(200, { info: { ok: true }, data: targetReportOverride });
          const keyword = url.pathname === keywordPagePath;
          const [campaignId] = parameters.campaignIdList as string[];
          const adgroupId = (parameters.adgroupIdList as string[] | undefined)?.[0] ?? '901';
          const { conditionList: [period] } = parameters.rptQuery as { conditionList: Array<Record<string, unknown>> };
          const offset = Number(parameters.offset);
          const count = keyword ? 41 : 1;
          const list = Array.from({ length: Math.max(0, Math.min(40, count - offset)) }, (_, index) => {
            const scope = { campaignId, adgroupId, bizCode: parameters.bizCode };
            const reportInfoList = [
              { condition: { ...period, endTime: '2001-01-02' }, charge: 9999 },
              { condition: { ...period, effectEqual: index === 1 ? '7' : period.effectEqual },
                charge: '0.00', click: '8', adPv: 16, ctr: '0.50', extra: privateValue },
            ];
            if (keyword) {
              const bidwordIdStr = String(9007199254742001n + BigInt(offset + index));
              return { ...scope, bidwordId: Number(bidwordIdStr), bidwordIdStr,
                word: '折叠雨伞 ' + targetReportCookie, matchScope: 2, status: 'launch',
                bidPrice: 0, qscore: index === 0 ? undefined : '1.0', reportInfoList, unrelated: privateValue };
            }
            return { ...scope, crowdId: 9007199254742012, crowd: {
              crowdId: '9007199254742013', crowdName: '高潜访客', label: { labelGroupName: '店铺人群 ' + targetReportCookie },
            }, onlineStatus: 1, price: { bidPrice: '1.20', discount: 0, fitDiscount: 40 }, reportInfoList, unrelated: privateValue };
          });
          return void json(200, { info: { ok: true }, data: { list, count, memberId, bizCode: parameters.bizCode } });
        }
        if (url.pathname === keywordScoresPath) {
          if (stallKeywordScores) {
            stalledScoreNetworkId = networkId;
            releaseStalledScores = () => json(503, {});
            return;
          }
          if (keywordScoresHttpStatus !== 200) return void json(keywordScoresHttpStatus, {});
          if (keywordScoresOverride !== undefined) return void json(200, { info: { ok: true }, data: keywordScoresOverride });
          const list = (parameters.bidwordIdList as string[]).slice().reverse()
            .map(bidwordIdStr => ({ bidwordId: Number(bidwordIdStr), bidwordIdStr, qscore: '8.5', unrelated: privateValue }));
          return void json(200, { info: { ok: true }, data: { list, memberId, bizCode: parameters.bizCode,
            campaignId: parameters.campaignId, adgroupId: parameters.adgroupId } });
        }
        if (url.pathname === adgroupPagePath) {
          if (reportState === 'switch-store') memberId++;
          if (adgroupReportHttpStatus !== 200) return void json(adgroupReportHttpStatus, {});
          if (adgroupReportOverride !== undefined) return void json(200, { info: { ok: true }, data: adgroupReportOverride });
          const [campaignIdStr] = parameters.campaignIdList as string[];
          const selected = (parameters.adgroupIdList as string[] | undefined)?.[0];
          const { conditionList: [period] } = parameters.rptQuery as { conditionList: Array<Record<string, unknown>> };
          const offset = Number(parameters.offset);
          const count = selected ? 1 : 42;
          const list = Array.from({ length: Math.max(0, Math.min(40, count - offset)) }, (_, index) => {
            const adgroupIdStr = selected ?? String(9007199254745201n + BigInt(offset + index));
            const materialIdStr = String(9007199254746201n + BigInt(offset + index));
            return {
              campaignId: Number(campaignIdStr), campaignIdStr, adgroupId: Number(adgroupIdStr), adgroupIdStr,
              bizCode: parameters.bizCode, adgroupName: index === 1 ? undefined : '单元 ' + adgroupReportCookie,
              campaignName: '雨伞推广计划', displayStatus: index === 0 ? 'start' : 0, promotionType: 'item',
              material: { materialId: Number(materialIdStr), materialIdStr, title: '折叠雨伞 ' + index,
                materialName: '素材旧名称', linkUrl: privateValue },
              reportInfoList: [
                { condition: { ...period, isRt: !period.isRt }, charge: '9999' },
                { condition: { ...period, endTime: index === 1 ? '2001-01-02' : period.endTime },
                  charge: '0.00', click: 3, adPv: '12', ctr: '0.25', cartInshopNum: 0, alipayInshopAmt: '8.50', extra: privateValue },
              ],
            };
          });
          return void json(200, { info: { ok: true }, data: { list, count, memberId, bizCode: parameters.bizCode } });
        }
        if (url.pathname === campaignGroupCatalogPath) {
          if (url.searchParams.get('componentCode') !== 'b_onebp_main_step_one_scene' ||
              parameters.componentCode !== 'b_onebp_main_step_one_scene') return void json(400, {});
          if (switchDuringSceneCatalog) memberId++;
          if (campaignGroupCatalogHttpStatus !== 200) return void json(campaignGroupCatalogHttpStatus, {});
          if (campaignGroupCatalogOverride !== undefined) return void json(200, { info: { ok: true }, data: campaignGroupCatalogOverride });
          const names: Record<string, string> = { onebpSearch: '关键词推广（目录）', onebpOther: '扩展场景 ' + sceneCatalogCookie };
          return void json(200, { info: { ok: true }, data: sceneCatalog([
            ...campaignGroupSceneCodes.map(code => ({ code, name: names[code], unused: privateValue })),
            { code: '_tags', name: '场景标签' }, { code: 'onebpUnion', name: '短直联动' },
          ]) });
        }
        if (url.pathname === campaignGroupPagePath) {
          if (reportState === 'switch-store') memberId++;
          if (campaignGroupReportHttpStatus !== 200) return void json(campaignGroupReportHttpStatus, {});
          if (campaignGroupReportOverride !== undefined) return void json(200, { info: { ok: true }, data: campaignGroupReportOverride });
          const selectedGroup = parameters.campaignGroupId as string | undefined;
          const scenes = parameters.bizCodeList;
          if (!Array.isArray(scenes) || !scenes.length || scenes.some(code => !campaignGroupSceneCodes.includes(code))) {
            return void json(400, {});
          }
          const { conditionList: [period] } = parameters.rptQuery as { conditionList: Array<Record<string, unknown>> };
          const offset = Number(parameters.offset);
          const count = selectedGroup ? 1 : parameters.campaignGroupNameLike ? 2 : 42;
          const list = Array.from({ length: Math.max(0, Math.min(40, count - offset)) }, (_, index) => {
            const campaignGroupIdStr = selectedGroup ?? String(9007199254746001n + BigInt(offset + index));
            return {
              campaignGroupId: Number(campaignGroupIdStr), campaignGroupIdStr,
              campaignGroupName: '雨伞投放 ' + campaignGroupCookie, bizCode: scenes[index % scenes.length],
              topStatus: index === 0 ? true : 'false',
              reportInfoList: [
                { condition: { ...period, isRt: !period.isRt }, charge: '9999' },
                { condition: { ...period, effectEqual: index === 1 ? '7' : period.effectEqual }, charge: '0.00',
                  click: 3, adPv: '12', ctr: '0.25', cartInshopNum: 0, alipayInshopAmt: '8.50', extra: privateValue },
              ],
            };
          });
          return void json(200, { info: { ok: true }, data: { list, count, memberId, bizCode: parameters.bizCode } });
        }
        if (url.pathname === '/report/query.json') {
          if (parameters.splitType === 'hour') {
            const [strategyBidwordId] = parameters.strategyBidwordIdIn as string[];
            return void json(200, keywordHourlyReply ?? { info: { ok: true }, data: { memberId, list: [
              { hourId: '09', strategyBidwordId, dayId: String(parameters.startTime).replace(/-/g, ''), click: 8, charge: '0.00' },
              { hourId: 0, strategyBidwordId, click: 0, charge: numericCredential, extra: privateValue },
            ] } });
          }
          const trendSource = (parameters.sourceList as string[] | undefined)?.[0];
          if (trendSource === 'theme_campare' || trendSource === 'theme_top_keyword') {
            const topic = trendSource === 'theme_campare';
            const offset = Number(parameters.offset);
            const list = Array.from({ length: topic ? (offset === 0 ? 10 : 1) : 3 }, (_, index) => ({
              [topic ? 'trendThemeName' : 'originalWord']: index === 1 ? undefined : `雨伞 ${offset + index + 1}`,
              trendThemeTips: `自然触发 ${token}`, isWordShield: index === 0 ? '1' : undefined,
              charge: 0, alipayInshopAmt: '8.50', click: '8', ignored: privateValue,
            }));
            return void json(200, campaignTrendReply ?? { info: { ok: true }, data: { memberId, list, count: topic ? '11' : 3 } });
          }
          if (denySettledSummary && parameters.fromRealTime === false) return void json(403, { raw: privateValue });
          if (settledSummaryEnvelope && parameters.fromRealTime === false) return void json(200, settledSummaryEnvelope);
          const override = parameters.fromRealTime === false ? settledSummaryOverride : realtimeSummaryOverride;
          if (override) {
            return void json(200, { info: { ok: true }, data: override });
          }
          if (reportState === 'switch-store') memberId++;
          if (reportState === 'invalid-summary-row') return void json(200, { info: { ok: true }, data: { result: [[]] } });
          if (reportState === 'invalid-summary-count') return void json(200, { info: { ok: true }, data: { count: false } });
          const metrics = parameters.fromRealTime === false
            ? { charge: '8.00', ctr: '1e-2', alipayInshopNum: '0', click: '1.5', adPv: '9007199254740993', cvr: privateValue }
            : { charge: '12.50', ctr: '0.04', alipayInshopAmt: 40, token: privateValue };
          return void json(200, { info: { ok: true }, data: {
            result: reportState === 'empty' || parameters.fromRealTime === emptySummaryMode ? [] : [metrics],
          } });
        }
        if (url.pathname === '/campaign/horizontal/findPage.json') {
          if (reportState === 'missing-plans') return void json(200, { info: { ok: true }, data: { count: 41 } });
          if (reportState === 'invalid-plan') return void json(200, { info: { ok: true }, data: { list: [null], count: 1 } });
          if (campaignPageOverride !== undefined) return void json(200, { info: { ok: true }, data: campaignPageOverride });
          if (reportState === 'short-plans') return void json(200, { info: { ok: true }, data: { list: [{ campaignId: 1 }], count: 41 } });
          if (reportState === 'invalid-adgroups' || reportState === 'invalid-adgroup-row' || reportState === 'unrecognized-adgroup-row') {
            const adgroupList = reportState === 'invalid-adgroups' ? { unexpected: true }
              : reportState === 'invalid-adgroup-row' ? [null] : [{}];
            return void json(200, { info: { ok: true }, data: { list: [{ campaignId: 41, adgroupList }], count: 41 } });
          }
          const offset = reportState === 'repeat-plans' ? 0 : Number(parameters.offset);
          if (reportState === 'legacy-empty-tail' && offset > 0) return void json(200, { info: { ok: true }, data: {} });
          if (reportState === 'legacy-counted-empty-tail' && offset > 0) {
            return void json(200, { info: { ok: true }, data: { list: null, count: 41 } });
          }
          const length = offset === 0 || reportState === 'final-page-without-total' ? 40 : 1;
          const { conditionList: [planPeriod] } = parameters.rptQuery as { conditionList: Array<Record<string, unknown>> };
          const rows = Array.from({ length }, (_, index) => ({
            campaignId: offset + index + 1, campaignName: `计划 ${offset + index + 1}`, onlineStatus: 1,
            reportInfoList: [{ charge: '8.25', condition: planPeriod }],
            adgroupList: reportState === 'missing-adgroups' ? undefined : reportState === 'empty-adgroups' ? [] : [
              { adgroupId: 901, adgroupName: '推广单元甲', material: { materialId: offset + index + 100 } },
              { adgroupId: reportState === 'campaign-credential' ? numericCredential : 902, adgroupName: '推广单元乙', material: {
                title: reportState === 'campaign-credential' ? `示例素材 ${campaignCookie} ${token} s7 版本Xs7` : '示例素材',
              }, credentials: privateValue },
            ],
            credentials: privateValue,
          }));
          let count: number | undefined = reportState === 'repeat-plans' ? 80 : 41;
          if (reportState === 'short-page-without-total') count = offset === 0 ? 81 : undefined;
          if (reportState === 'changed-total') count = offset === 0 ? 81 : 41;
          if (reportState === 'final-page-without-total') count = offset === 0 ? 80 : undefined;
          if (offset === 0 && ['legacy-lagging-total', 'legacy-empty-tail', 'legacy-counted-empty-tail'].includes(reportState)) count = 40;
          return void json(200, { info: { ok: true }, data: { list: rows, count } });
        }
        void json(404, {});
      });
      };
      browser.Target.attachedToTarget(({ sessionId, targetInfo }) => {
        void (async () => {
          if (targetInfo.type === 'page') {
            const client = new Proxy({}, {
              get(_target, domain: string) {
                if (domain === 'close') return async () => {};
                return new Proxy({}, { get(_domain, method: string) {
                  return (argument?: unknown) => typeof argument === 'function'
                    ? browser.on(`${domain}.${method}.${sessionId}`, argument as (...args: unknown[]) => void)
                    : browser.send(`${domain}.${method}`, argument ?? {}, sessionId);
                } });
              },
            }) as CDP.Client;
            await installFixture(client);
            fixturePages.set(targetInfo.targetId, client);
          }
          await browser.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
        })().catch(error => fixtureErrors.push(error));
      });
      await browser.Target.setAutoAttach({ autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      await expect.poll(() => fixturePages.has(target.id)).toBe(true);
      const loaded = page.Page.loadEventFired();
      await page.Page.navigate({ url: `${origin}/index.html?csrfId=${token}` });
      await loaded;
      await mcp.connect(transport);
      expect(jsonContent(await call("check_login_status", fixtureCheckArgs({ platform: 'wxt' }))))
        .toMatchObject([{ status: 'VALID', accountId: account }]);
      await page.Network.setCookie({ url: origin, name: 'report-preference', value: 'changed', secure: true });
      expect(jsonContent(await call("check_login_status", fixtureCheckArgs({ platform: 'wxt' }))))
        .toMatchObject([{ status: 'VALID', accountId: account }]);
      const args = { scenes: ['onesite'], startDate: '2026-10-01', endDate: '2026-10-02' };
      const overview = await call('wxt_get_scene_summary', args);
      expect(jsonContent(overview)).toMatchObject({
        account_id: account, start_date: args.startDate, end_date: args.endDate,
        scenes: { onesite: { spend: 12.5, gmv: 40, ctr: 0.04 } },
      });
      expect(JSON.stringify(overview)).not.toContain(privateValue);
      const summaryArgs = { scene: 'onesite', startDate: args.startDate, endDate: args.endDate };
      const sceneContext = { account_id: account, member_id: '18', scene: 'onesite',
        start_date: args.startDate, end_date: args.endDate, attribution_window_days: 15,
        attribution_model: 'last_click_by_effect_time' };
      const beforeSceneSummaries = observed.length;
      const realtimeSummary = await call('wxt_get_scene_summary', summaryArgs);
      expect(realtimeSummary.isError, JSON.stringify(realtimeSummary)).not.toBe(true);
      expect(realtimeSummary.structuredContent).toMatchObject({ ...sceneContext, mode: 'realtime', status: 'results',
        metrics: { spend: 12.5, gmv: 40, ctr: 0.04, roi: null } });
      const settledSummary = await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' });
      expect(settledSummary.structuredContent).toMatchObject({ ...sceneContext, mode: 'settled', status: 'results',
        metrics: { spend: 8, order_count: 0, gmv: null, clicks: null, impressions: null, ctr: 0.01, cvr: null } });
      expect(JSON.stringify({ realtimeSummary, settledSummary })).not.toContain(privateValue);
      const sceneRequests = observed.slice(beforeSceneSummaries).filter(row => row.endpoint !== '/member/checkAccess.json');
      expect(sceneRequests.map(row => row.endpoint)).toEqual(['/report/query.json', '/report/query.json']);
      expect(sceneRequests.map(row => row.parameters.fromRealTime)).toEqual([true, false]);
      expect(sceneRequests[1].parameters).toMatchObject({ bizCode: 'onebpSite', startTime: args.startDate,
        endTime: args.endDate, effectEqual: '15', unifyType: 'last_click_by_effect_time', splitType: 'sum' });
      const beforeInvalidSummary = observed.length;
      for (const invalid of [{ startDate: '0000-01-01' }, { mode: 'invalid' }]) {
        expect((await call('wxt_get_scene_summary', { ...summaryArgs, ...invalid })).isError).toBe(true);
      }
      const invalidWindow = await call('wxt_get_scene_summary', { ...summaryArgs, startDate: '2026-10-03' });
      expect(invalidWindow.isError).toBe(true);
      expect(JSON.stringify(invalidWindow)).toContain('日期范围无效');
      expect(observed).toHaveLength(beforeInvalidSummary);
      for (const invalid of ['invalid-summary-row', 'invalid-summary-count'] as const) {
        reportState = invalid;
        expect(resultCode(await call('wxt_get_scene_summary', summaryArgs))).toBe('PAGE_READ_FAILED');
      }
      reportState = 'ready';

      const compareSummary = 'wxt_get_scene_summary';
      const compareArgs = { ...summaryArgs, mode: 'both' };
      const compareRequestsAfter = (index: number) => observed.slice(index).filter(row => row.endpoint === '/report/query.json');
      const beforeComparison = observed.length;
      const sceneComparison = await call(compareSummary, compareArgs);
      expect(sceneComparison.structuredContent).toMatchObject({ ...sceneContext, realtime: { status: 'results',
        metrics: { spend: 12.5, gmv: 40, ctr: 0.04, roi: null } }, settled: { status: 'results',
        metrics: { spend: 8, order_count: 0, gmv: null, clicks: null, impressions: null, ctr: 0.01, cvr: null } } });
      expect(JSON.stringify(sceneComparison)).not.toContain(token);
      expect(JSON.stringify(sceneComparison)).not.toContain(privateValue);
      const comparisonRequests = compareRequestsAfter(beforeComparison);
      expect(comparisonRequests.map(row => row.parameters.fromRealTime)).toEqual([true, false]);
      for (const { parameters } of comparisonRequests) expect(parameters).toMatchObject({ bizCode: 'onebpSite',
        startTime: args.startDate, endTime: args.endDate, effectEqual: '15', unifyType: 'last_click_by_effect_time', splitType: 'sum' });
      const beforeInvalidIdentity = observed.length;
      for (const invalidMemberId of [{ id: 18 }, true, 18.5, Number.MAX_SAFE_INTEGER + 1]) {
        memberIdOverride = invalidMemberId;
        expect(resultCode(await call(compareSummary, compareArgs))).toBe('AUTH_UNVERIFIED');
      }
      expect(compareRequestsAfter(beforeInvalidIdentity)).toEqual([]);
      memberIdOverride = undefined;
      for (const isRealtime of [true, false]) {
        emptySummaryMode = isRealtime;
        expect((await call(compareSummary, compareArgs)).structuredContent).toMatchObject({
          [isRealtime ? 'realtime' : 'settled']: { status: 'empty', metrics: null },
          [isRealtime ? 'settled' : 'realtime']: { status: 'results' },
        });
      }
      emptySummaryMode = undefined;
      reportState = 'empty';
      expect((await call(compareSummary, compareArgs)).structuredContent).toMatchObject({
        realtime: { status: 'empty', metrics: null }, settled: { status: 'empty', metrics: null },
      });
      reportState = 'ready';
      denySettledSummary = true;
      const comparisonDenied = await call(compareSummary, compareArgs);
      expect(comparisonDenied.structuredContent).toMatchObject({ realtime: { status: 'results' }, settled: { status: 'permission_denied', code: 'PERMISSION_DENIED' } });
      denySettledSummary = false;
      settledSummaryEnvelope = { info: { ok: false, code: 'NO_PERMISSION', message: '登录账号权限不足' } };
      expect((await call(compareSummary, compareArgs)).structuredContent).toMatchObject({ settled: { status: 'permission_denied', code: 'PERMISSION_DENIED' } });
      settledSummaryEnvelope = { info: { ok: false, code: 'LOGIN_REQUIRED', message: '权限状态待确认' } };
      expect(resultCode(await call(compareSummary, compareArgs))).toBe('AUTH_EXPIRED');
      for (const info of [undefined, {}, { ok: null }, { ok: 'error' }]) {
        settledSummaryEnvelope = { info, data: { list: [] } };
        expect(resultCode(await call(compareSummary, compareArgs))).toBe('PAGE_READ_FAILED');
      }
      expect(resultCode(await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' }))).toBe('PAGE_READ_FAILED');
      settledSummaryEnvelope = undefined;
      for (const [wrongRange, expected] of [
        [{ memberId: '19', list: [{ charge: 12 }] }, 'IDENTITY_MISMATCH'],
        [{ list: [{ charge: 12, bizCode: 'onebpDisplay' }] }, 'IDENTITY_MISMATCH'],
        [{ list: [{ charge: 12, startTime: '2000-10-01' }] }, 'REPORT_FILTER_INVALID'],
        [{ list: [{ charge: 12, fromRealTime: true }] }, 'REPORT_FILTER_INVALID'],
        [{ list: [{ charge: 12, condition: { effectEqual: 7 } }] }, 'REPORT_FILTER_INVALID'],
      ] as const) {
        settledSummaryOverride = wrongRange;
        expect(resultCode(await call(compareSummary, compareArgs))).toBe(expected);
        expect(resultCode(await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' }))).toBe(expected);
      }
      for (const contradictory of [{ list: [], result: [{ charge: '8.00' }] }, { list: [], count: 1 },
        { list: [{ charge: '8.00' }], count: 0 }, { list: [{ charge: '8.00' }], count: 2 },
        { list: [{ charge: '8.00' }, { charge: '12.50' }] },
        { list: [{ charge: '8.00' }], result: [{ charge: '12.50' }] }, { list: null, result: [] },
        { list: [{}] }, { list: [{ unexpected: 1 }] }, { list: [{ charge: '--', click: '1.5', ctr: null }] },
        { list: [{ charge: '8.00', ctr: {} }], result: [{ charge: '8.00', ctr: null }] }]) {
        settledSummaryOverride = contradictory;
        const invalidSummary = await call(compareSummary, compareArgs);
        expect(resultCode(invalidSummary)).toBe('PAGE_READ_FAILED');
        expect(invalidSummary.structuredContent).toBeUndefined();
      }
      settledSummaryOverride = { list: [], result: [{ charge: '8.00' }] };
      expect(resultCode(await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' }))).toBe('PAGE_READ_FAILED');
      realtimeSummaryOverride = settledSummaryOverride;
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('PAGE_READ_FAILED');
      settledSummaryOverride = { count: 2, list: [{ charge: 8 }, { charge: 12 }] };
      expect(resultCode(await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' }))).toBe('PAGE_READ_FAILED');
      settledSummaryOverride = { list: [{ charge: 8 }], result: [{ memberId: '19', charge: 8 }] };
      expect(resultCode(await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' }))).toBe('IDENTITY_MISMATCH');
      for (const emptyOverview of [{}, { list: [null] }]) {
        realtimeSummaryOverride = emptyOverview;
        expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('PAGE_READ_FAILED');
      }
      realtimeSummaryOverride = undefined;
      settledSummaryOverride = { list: [{}] };
      expect((await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' })).structuredContent)
        .toBeUndefined();
      settledSummaryOverride = { list: [{ charge: '8.00', ctr: '0.01' }], result: [{ ctr: '0.01', charge: '8.00' }] };
      expect((await call(compareSummary, compareArgs)).structuredContent)
        .toMatchObject({ settled: { status: 'results', metrics: { spend: 8, ctr: 0.01 } } });
      settledSummaryOverride = undefined;
      const listCookie = 'fixture-list-session-cookie';
      const chargeCookie = 'fixture-charge-cookie';
      await page.Network.setCookie({ url: origin, path: '/report', name: 'list', value: listCookie, secure: true, httpOnly: true });
      await page.Network.setCookie({ url: origin, path: '/report', name: 'charge', value: chargeCookie, secure: true, httpOnly: true });
      const comparisonWithNamedCookies = await call(compareSummary, compareArgs);
      expect(comparisonWithNamedCookies.structuredContent).toMatchObject({ realtime: { status: 'results', metrics: { spend: 12.5 } },
        settled: { status: 'results', metrics: { spend: 8 } } });
      expect(JSON.stringify(comparisonWithNamedCookies)).not.toContain(listCookie);
      expect(JSON.stringify(comparisonWithNamedCookies)).not.toContain(chargeCookie);
      expect((await call('wxt_get_scene_summary', summaryArgs)).structuredContent)
        .toMatchObject({ status: 'results', metrics: { spend: 12.5 } });
      expect(jsonContent(await call('wxt_get_scene_summary', args)))
        .toMatchObject({ scenes: { onesite: { spend: 12.5 } } });
      const reportCredential = '9876543';
      await page.Network.setCookie({ url: origin, path: '/report', name: 'report-numeric-credential', value: reportCredential,
        secure: true, httpOnly: true });
      settledSummaryOverride = { list: [{ charge: Number(reportCredential), click: 0 }] };
      const comparisonWithCredentialValue = await call(compareSummary, compareArgs);
      expect(comparisonWithCredentialValue.structuredContent)
        .toMatchObject({ settled: { status: 'results', metrics: { spend: null, clicks: 0 } } });
      expect(JSON.stringify(comparisonWithCredentialValue)).not.toContain(reportCredential);
      settledSummaryOverride = { list: [{ charge: '9.876543e6', click: 0 }] };
      const comparisonWithAlternateSpelling = await call(compareSummary, compareArgs);
      expect(comparisonWithAlternateSpelling.structuredContent)
        .toMatchObject({ settled: { status: 'results', metrics: { spend: null, clicks: 0 } } });
      expect(JSON.stringify(comparisonWithAlternateSpelling)).not.toContain(reportCredential);
      settledSummaryOverride = { list: [{ charge: Number(reportCredential) }] };
      expect(resultCode(await call(compareSummary, compareArgs))).toBe('PAGE_READ_FAILED');
      settledSummaryOverride = undefined;
      await page.Network.deleteCookies({ domain: 'one.alimama.com', path: '/report', name: 'list' });
      await page.Network.deleteCookies({ domain: 'one.alimama.com', path: '/report', name: 'charge' });
      await page.Network.deleteCookies({ domain: 'one.alimama.com', path: '/report', name: 'report-numeric-credential' });
      const beforeCompareSwitch = observed.length;
      transientMemberAfterReport = observed.filter(row => row.endpoint !== '/member/checkAccess.json').length + 1;
      const comparisonSwitched = await call(compareSummary, compareArgs);
      expect(resultCode(comparisonSwitched)).toBe('IDENTITY_MISMATCH');
      expect(comparisonSwitched.structuredContent).toBeUndefined();
      expect(compareRequestsAfter(beforeCompareSwitch).map(row => row.parameters.fromRealTime)).toEqual([true]);
      transientMemberAfterReport = undefined;
      const beforeInvalidComparison = observed.length;
      for (const invalid of [{ endDate: '2026-09-30' }, { startDate: '2026-02-29' }, { mode: 'invalid' }]) {
        expect((await call(compareSummary, { ...compareArgs, ...invalid })).isError).toBe(true);
      }
      expect(observed).toHaveLength(beforeInvalidComparison);

      const plans = await call('wxt_list_campaign_page', { ...args, statusList: ['start'], itemIds: ['140'] });
      expect(jsonContent(plans)).toMatchObject({
        total_count: 41, pages_read: 2,
        rows: [{ campaign_id: '41', item_id: '140', spend: 8.25 }],
      });
      expect(JSON.stringify(plans)).not.toContain(token);
      expect(observed.every(row => row.csrf === token && row.parameters.csrfId === token)).toBe(true);
      expect(observed.filter(row => row.endpoint.includes('/findPage')).map(row => row.parameters.offset)).toEqual([0, 40]);
      expect(observed.filter(row => row.endpoint.includes('/findPage')).map(row => row.parameters.statusList))
        .toEqual([['start'], ['start']]);
      for (const planRequest of observed.filter(row => row.endpoint.includes('/findPage'))) {
        expect(planRequest.parameters).toMatchObject({ rptQuery: { conditionList: [{ isRt: false }] } });
      }
      const beforeLegacyLag = observed.length;
      reportState = 'legacy-lagging-total';
      const laggingPlans = await call('wxt_list_campaign_page', { ...args, itemIds: ['140'] });
      expect(jsonContent(laggingPlans)).toMatchObject({
        total_count: 40, pages_read: 1, next_offset: null, rows: [],
      });
      expect(observed.slice(beforeLegacyLag).filter(row => row.endpoint === '/campaign/horizontal/findPage.json')
        .map(row => row.parameters.offset)).toEqual([0]);
      for (const state of ['legacy-empty-tail', 'legacy-counted-empty-tail'] as const) {
        reportState = state;
        expect(jsonContent(await call('wxt_list_campaign_page', { ...args, itemIds: ['100'] }))).toMatchObject({
          total_count: 40,
          rows: [{ campaign_id: '1', item_id: '100' }],
        });
      }
      reportState = 'ready';
      for (const emptyReply of [null, {}]) {
        campaignPageOverride = emptyReply;
        expect(resultCode(await call('wxt_list_campaign_page', args))).toBe('PAGE_READ_FAILED');
        expect(resultCode(await call('wxt_list_campaign_page', {}))).toBe('PAGE_READ_FAILED');
      }
      campaignPageOverride = { count: 3, list: [
        { campaignId: '00041', adgroupList: [{ campaignId: 41, material: { materialId: '000140' } }],
          reportInfoList: [{ charge: 8, condition: { campaignId: 41 } }] },
        { campaignId: 'campaign-a', adgroupList: [{ campaignId: 'campaign-a', material: { materialId: 'item-a' } }],
          reportInfoList: [{ charge: 9, condition: { campaignId: 'campaign-a' } }] },
        { campaignId: 42, adgroupList: [{ campaignId: '00042', material: { materialId: 'item-b' } }],
          reportInfoList: [{ charge: 10, condition: { campaignId: '42' } }] },
      ] };
      expect(resultCode(await call('wxt_list_campaign_page', { ...args, itemIds: ['000140', 'item-a', 'item-b'] }))).toBe('PAGE_READ_FAILED');
      campaignPageOverride = { count: 1, list: [{ campaignId: '00041', adgroupList: [{ campaignId: 41, material: { materialId: '000140' } }] }] };
      expect(jsonContent(await call('wxt_list_campaign_page', { ...args, itemIds: ['140'] }))).toMatchObject({
        rows: [{ campaign_id: '41', item_id: '140', metrics: null }],
      });
      expect(jsonContent(await call('wxt_list_campaign_page', { ...args, itemIds: ['141'] }))).toMatchObject({ rows: [] });
      campaignPageOverride = undefined;
      const campaignCookiePath = '/campaign/horizontal';
      for (const name of ['list', 'campaignId', 'alipayInshopAmt']) {
        await page.Network.setCookie({ url: origin, path: campaignCookiePath, name, value: 'preference', secure: true });
      }
      try {
        campaignPageOverride = { list: [{ campaignId: 41, campaignName: `示例 ${campaignCookie}`,
          reportInfoList: [{ charge: '8.675309e6', alipayInshopAmt: '14.00', condition: { startTime: args.startDate, endTime: args.endDate, isRt: false, effectEqual: '15', unifyType: 'last_click_by_effect_time' } }],
          adgroupList: [{ material: { materialId: 140 } }],
        }], count: 1 };
        const projectedPlans = await call('wxt_list_campaign_page', args);
        expect(jsonContent(projectedPlans)).toMatchObject({
          rows: [{ campaign_id: '41', item_id: '140', spend: 0, gmv: 14 }],
        });
        expect(JSON.stringify(projectedPlans)).not.toContain(campaignCookie);
        expect(JSON.stringify(projectedPlans)).not.toContain(String(numericCredential));
      } finally {
        campaignPageOverride = undefined;
        for (const name of ['list', 'campaignId', 'alipayInshopAmt']) {
          await page.Network.deleteCookies({ domain: 'one.alimama.com', path: campaignCookiePath, name });
        }
      }
      expect(jsonContent(await call('wxt_get_account', {}))).toEqual({
        account_id: account, account_name: account, member_id: '18',
      });
      const continuedCampaignPage = {
        scene: 'onesite', startDate: args.startDate, endDate: args.endDate, offset: 40,
        expected_mode: 'settled', expected_identity: { account_id: account, member_id: '18' },
      };
      const campaignPage = await call('wxt_list_campaign_page', continuedCampaignPage);
      expect(jsonContent(campaignPage)).toMatchObject({
        member_id: '18', mode: 'settled', attribution_window_days: 15,
        account_id: account, total_count: 41, next_offset: null, pages_read: 1,
        rows: [{ campaign_id: '41', online_status: 1, metrics: { spend: 8.25 }, adgroups: [
          { id: '901', name: '推广单元甲', material_id: '140', material_name: null },
          { id: '902', name: '推广单元乙', material_id: null, material_name: '示例素材' },
        ] }],
      });
      expect(JSON.stringify(campaignPage)).not.toContain(privateValue);
      expect(observed.filter(row => row.endpoint.includes('/findPage')).at(-1)?.parameters)
        .toMatchObject({ rptQuery: { conditionList: [{ startTime: args.startDate, endTime: args.endDate, isRt: false }] } });
      const beforeInvalidCampaignContinuation = observed.length;
      expect((await call('wxt_list_campaign_page', { scene: 'onesite', offset: 40 })).isError).toBe(true);
      expect(observed).toHaveLength(beforeInvalidCampaignContinuation);
      expect(resultCode(await call('wxt_list_campaign_page', { ...continuedCampaignPage, expected_mode: 'realtime' })))
        .toBe('REPORT_FILTER_INVALID');
      expect(resultCode(await call('wxt_list_campaign_page', { ...continuedCampaignPage,
        expected_identity: { account_id: account, member_id: '99' } }))).toBe('IDENTITY_MISMATCH');
      const preciseCampaign = detailCampaignId;
      const preciseMaterial = '9007199254749221';
      const preciseCampaignPage = { ...continuedCampaignPage, offset: 0 };
      const period = { startTime: args.startDate, endTime: args.endDate, isRt: false,
        effectEqual: '15', unifyType: 'last_click_by_effect_time' };
      campaignPageOverride = { count: 1, list: [{ campaignId: Number(preciseCampaign), campaignIdStr: preciseCampaign,
        adgroupList: [{ adgroupIdStr: detailAdgroupId, material: { materialId: Number(preciseMaterial), materialIdStr: preciseMaterial } }],
        reportInfoList: [{ charge: 300, condition: { ...period, isRt: true } }, { charge: 0, condition: period }],
      }] };
      expect(jsonContent(await call('wxt_list_campaign_page', preciseCampaignPage))).toMatchObject({ rows: [{
        campaign_id: preciseCampaign, item_id: preciseMaterial, metrics: { spend: 0 },
        adgroups: [{ id: detailAdgroupId, material_id: preciseMaterial }],
      }] });
      expect((await call('wxt_get_campaign_adgroups', { ...summaryArgs, campaign_id: '0' + preciseCampaign })).structuredContent)
        .toMatchObject({ campaign_id: preciseCampaign, status: 'found', adgroups: [{ id: detailAdgroupId, material_id: preciseMaterial }] });
      for (const [data, status] of [
        [{ count: 1, list: [{ campaignId: Number(preciseCampaign) }] }, 'PAGE_READ_FAILED'],
        [{ memberId: 19, count: 0, list: [] }, 'IDENTITY_MISMATCH'],
        [{ count: 1, list: [{ campaignId: 41, bizCode: 'onebpDisplay' }] }, 'IDENTITY_MISMATCH'],
        [{ count: 1, list: [{ campaignId: 41, adgroupList: [{ adgroupId: 901, campaignId: 42 }] }] }, 'IDENTITY_MISMATCH'],
        [{ count: 1, list: [{ campaignId: 41, reportInfoList: [{ charge: 100, condition: { ...period, memberId: 19 } }] }] }, 'IDENTITY_MISMATCH'],
        [{ count: 1, list: [{ campaignId: 41, reportInfoList: [{ charge: 100, condition: { ...period, campaignId: 42 } }] }] }, 'IDENTITY_MISMATCH'],
      ] as const) {
        campaignPageOverride = data;
        expect(resultCode(await call('wxt_list_campaign_page', preciseCampaignPage))).toBe(status);
      }
      campaignPageOverride = { count: 1, list: [{ campaignIdStr: preciseCampaign, reportInfoList: [{ charge: 300,
        condition: { ...period, effectEqual: '7' } }] }] };
      expect(jsonContent(await call('wxt_list_campaign_page', preciseCampaignPage))).toMatchObject({ rows: [{
        campaign_id: preciseCampaign, metrics: null,
      }] });
      const derivedCredential = 'fixture_token_for_plan';
      await page.Network.setCookie({ url: origin, path: campaignCookiePath, name: 'wxt-derived-plan-token',
        value: derivedCredential, secure: true, httpOnly: true });
      const archivalClient = new Client({ name: 'wxt-plan-output-archive', version: '1.0.0' });
      try {
        campaignPageOverride = { count: 1, list: [{ campaignId: 41, campaignName: '计划：fixture 计划组：token_for_plan' }] };
        const derivedPlans = await call('wxt_list_campaign_page', args);
        expect(jsonContent(derivedPlans)).toMatchObject({ rows: [{ plan: '[redacted]', product: 'fixture', group: 'token_for_plan' }] });
        expect(JSON.stringify(derivedPlans)).not.toContain(derivedCredential);
        expect(jsonContent(await call('wxt_list_campaign_page', preciseCampaignPage))).toMatchObject({ rows: [{ plan: '[redacted]' }] });
        await archivalClient.connect(new StdioClientTransport({
          command: process.execPath,
          args: ['--import', 'tsx', fileURLToPath(new URL('../index.ts', import.meta.url))],
          env: { CDP_PORT: String(port), ESHOP_MCP_DATA_DIR: dataDir, ESHOP_MCP_TRUNCATE: 'true' }, stderr: 'ignore',
        }));
        const dates = ['2026-09-01', '2026-09-02'];
        for (const startDate of dates) {
          const archived = await archivalClient.callTool({ name: 'wxt_list_campaign_page', arguments: { scenes: ['onesite'], startDate } });
          expect(archived.isError, JSON.stringify(archived)).not.toBe(true);
          expect(archived.structuredContent).toMatchObject({ account_id: account, start_date: startDate,
            groups: [{ rows: [{ plan: '[redacted]' }] }] });
          expect(JSON.stringify(archived)).not.toContain(derivedCredential);
        }
      } finally {
        campaignPageOverride = undefined;
        await archivalClient.close();
        await page.Network.deleteCookies({ domain: 'one.alimama.com', path: campaignCookiePath, name: 'wxt-derived-plan-token' });
      }

      const campaignDetail = 'wxt_get_campaign_detail';
      const detailArgs = { scene: 'search', campaign_id: '0' + detailCampaignId };
      const directPlan = await call(campaignDetail, detailArgs);
      expect(directPlan.structuredContent).toEqual({
        account_id: account, member_id: '18', scene: 'search', scene_name: '关键词推广',
        campaign_id: detailCampaignId, status: 'found', campaign: {
          name: '雨伞推广 [redacted]', campaign_group_id: '9007199254747441', online_status: 0,
          display_status: 'pause', promotion_model: 'daily',
          budget: { mode: 'normal', period: 'day', base_daily_yuan: 150.5, total_yuan: null },
          bidding: { type: 'manual', type_v2: 2, target_v2: 'click', optimize_target: 'trade',
            constraint_type: 'ratio', constraint_value: '2.5' },
        },
      });
      for (const secret of [detailCookie, privateValue, token, String(numericCredential), '8.675309e6']) {
        expect(JSON.stringify(directPlan)).not.toContain(secret);
      }
      expect(observed.filter(row => row.endpoint === campaignDetailPath)).toEqual([{
        endpoint: campaignDetailPath, csrf: token, parameters: { campaignId: detailCampaignId, bizCode: 'onebpSearch', csrfId: token },
      }]);
      expect((await call(campaignDetail, { campaign_id: '41' })).structuredContent).toMatchObject({
        scene: 'onesite', campaign_id: '41', status: 'found',
        campaign: { name: '计划 41', campaign_group_id: null, display_status: null,
          budget: { base_daily_yuan: 0, total_yuan: null }, bidding: { type: null, constraint_value: null } },
      });
      const detailRequestsBeforeInvalidInput = observed.filter(row => row.endpoint === campaignDetailPath).length;
      expect((await call(campaignDetail, { campaign_id: '000' })).isError).toBe(true);
      expect((await call(campaignDetail, { ...detailArgs, endDate: args.endDate })).isError).toBe(true);
      expect(resultCode(await call(campaignDetail, { ...detailArgs, expected_identity: { account_id: account, member_id: '19' } })))
        .toBe('IDENTITY_MISMATCH');
      expect(observed.filter(row => row.endpoint === campaignDetailPath)).toHaveLength(detailRequestsBeforeInvalidInput);
      campaignDetailReply = { info: { ok: true }, data: { campaign: {
        campaignIdStr: detailCampaignId, campaignGroupId: 71, campaignGroupIdStr: '72', totalBudget: '800.50', dayBudget: '—',
        constraintValue: '8.675309e6',
      } } };
      const budgetOnly = await call(campaignDetail, detailArgs);
      expect(budgetOnly.structuredContent).toMatchObject({ status: 'found', campaign: { campaign_group_id: null,
        budget: { base_daily_yuan: null, total_yuan: 800.5 }, bidding: { constraint_value: null } } });
      expect(JSON.stringify(budgetOnly)).not.toContain('8.675309e6');
      campaignDetailReply = { info: { ok: 'true' }, data: { campaign: null, bizCode: 'onebpSearch' } };
      expect((await call(campaignDetail, detailArgs)).structuredContent)
        .toMatchObject({ campaign_id: detailCampaignId, status: 'not_found', campaign: null });
      for (const data of [
        { campaign: null, campaignId: '41' }, { campaign: null, memberId: '19' }, { campaign: null, bizCode: 'onebpDisplay' },
        { campaign: { campaignId: '41' } }, { campaign: { campaignIdStr: detailCampaignId, campaignId: 9007199254747990 } },
        { campaign: { campaignIdStr: detailCampaignId, memberId: '19' } },
        { campaign: { campaignIdStr: detailCampaignId, bizCode: 'onebpDisplay' } },
      ]) {
        campaignDetailReply = { info: { ok: true }, data };
        expect(resultCode(await call(campaignDetail, detailArgs))).toBe('IDENTITY_MISMATCH');
      }
      for (const response of [
        { info: { ok: true }, data: {} }, { info: { ok: true }, data: { campaign: [] } },
        { info: { ok: true }, data: { campaign: {} } },
        { info: { ok: true }, data: { campaign: { campaignId: Number(detailCampaignId) } } },
        { data: { campaign: null } },
      ]) {
        campaignDetailReply = response;
        expect(resultCode(await call(campaignDetail, detailArgs))).toBe('PAGE_READ_FAILED');
      }
      campaignDetailReply = undefined;
      campaignDetailHttpStatus = 403;
      expect(resultCode(await call(campaignDetail, detailArgs))).toBe('PERMISSION_DENIED');
      campaignDetailHttpStatus = 401;
      expect(resultCode(await call(campaignDetail, detailArgs))).toBe('AUTH_EXPIRED');
      campaignDetailHttpStatus = 200;
      reportState = 'switch-store';
      expect(resultCode(await call(campaignDetail, detailArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      reportState = 'ready';

      const lookup = 'wxt_get_campaign_adgroups';
      const lookupArgs = { ...summaryArgs, campaign_id: '41' };
      const resumeArgs = { ...lookupArgs, offset: 40, expected_mode: 'settled', expected_identity: { account_id: account, member_id: '18' } };
      const lookupContext = { account_id: account, member_id: '18', scene: 'onesite',
        start_date: args.startDate, end_date: args.endDate };
      const beforeLookup = observed.length;
      const partial = await call(lookup, { ...lookupArgs, max_pages: 1 });
      expect(partial.structuredContent).toMatchObject({ ...lookupContext, campaign_id: '41', campaign_name: null,
        status: 'partial', scan_start_offset: 0, pages_read: 1, next_offset: 40, adgroups: null, statuses: [] });
      reportState = 'campaign-credential';
      const found = await call(lookup, resumeArgs);
      expect(found.structuredContent).toMatchObject({ ...lookupContext, campaign_id: '41', campaign_name: '计划 41',
        status: 'found', scan_start_offset: 40, pages_read: 1, next_offset: null, adgroups: [
          { id: '901', name: '推广单元甲', material_id: '140', material_name: null },
          { id: null, name: '推广单元乙', material_id: null, material_name: '示例素材 [redacted] [redacted] [redacted] 版本X[redacted]' },
        ] });
      expect(JSON.stringify(found)).not.toContain(campaignCookie);
      expect(JSON.stringify(found)).not.toContain(token);
      expect(JSON.stringify(found)).not.toContain(String(numericCredential));
      const lookupRequests = observed.slice(beforeLookup).filter(row => row.endpoint.includes('/findPage'));
      expect(lookupRequests.map(row => row.parameters.offset)).toEqual([0, 40]);
      expect(lookupRequests[0].parameters).toMatchObject({ statusList: [], adgroupRequired: true,
        rptQuery: { conditionList: [{ startTime: args.startDate, endTime: args.endDate }] } });
      reportState = 'ready';
      const snapshotFile = path.join(cookieDir, 'fixture-merchant.json');
      const parkedSnapshot = path.join(dataDir, 'fixture-merchant.json');
      await fs.rename(snapshotFile, parkedSnapshot);
      try {
        const beforeMissingSession = observed.length;
        expect(resultCode(await call(lookup, resumeArgs))).toBe('SESSION_REQUIRED');
        expect(observed).toHaveLength(beforeMissingSession);
      } finally {
        await fs.rename(parkedSnapshot, snapshotFile);
      }
      try {
        const beforeResumeValidation = observed.length;
        expect((await call(lookup, { ...lookupArgs, offset: 40 })).isError).toBe(true);
        expect((await call(lookup, { ...resumeArgs, expected_identity: undefined })).isError).toBe(true);
        expect(observed).toHaveLength(beforeResumeValidation);
        memberId++;
        expect(resultCode(await call(lookup, resumeArgs))).toBe('IDENTITY_MISMATCH');
        memberId--;
        account = 'fixture-other-merchant';
        expect(resultCode(await call(lookup, resumeArgs))).toBe('IDENTITY_MISMATCH');
        account = `fixture-merchant ${token}`;
        const credentialIdentity = await call(lookup, lookupArgs);
        expect(resultCode(credentialIdentity)).toBe('AUTH_UNVERIFIED');
        expect(JSON.stringify(credentialIdentity)).not.toContain(token);
        expect(observed.slice(beforeResumeValidation).some(row => row.endpoint.includes('/findPage'))).toBe(false);
        const beforePathCredential = observed.length;
        account = `fixture-merchant ${campaignCookie}`;
        const pathCredentialIdentity = await call(lookup, lookupArgs);
        expect(resultCode(pathCredentialIdentity)).toBe('IDENTITY_MISMATCH');
        expect(JSON.stringify(pathCredentialIdentity)).not.toContain(campaignCookie);
        expect(observed.slice(beforePathCredential).some(row => row.endpoint.includes('/findPage'))).toBe(false);
      } finally {
        account = resumeArgs.expected_identity.account_id;
      }
      expect((await call(lookup, { ...lookupArgs, statusList: ['pause', 'pause'] })).structuredContent)
        .toMatchObject({ status: 'found', pages_read: 2, statuses: ['pause'] });
      expect((await call(lookup, { ...lookupArgs, campaign_id: '99' })).structuredContent)
        .toMatchObject({ status: 'not_found', pages_read: 2, next_offset: null, adgroups: null });
      for (const state of ['missing-adgroups', 'empty-adgroups'] as const) {
        reportState = state;
        expect((await call(lookup, resumeArgs)).structuredContent)
          .toMatchObject({ status: 'found', adgroups: state === 'missing-adgroups' ? null : [] });
      }
      reportState = 'repeat-plans';
      expect(resultCode(await call(lookup, lookupArgs))).toBe('PAGE_READ_FAILED');
      reportState = 'short-plans';
      const beforeShortPage = observed.length;
      expect(resultCode(await call(lookup, lookupArgs))).toBe('PAGE_READ_FAILED');
      expect(observed.slice(beforeShortPage).filter(row => row.endpoint.includes('/findPage')).map(row => row.parameters.offset))
        .toEqual([0]);
      expect(resultCode(await call('wxt_list_campaign_page', { ...summaryArgs, offset: 0 }))).toBe('PAGE_READ_FAILED');
      for (const state of ['invalid-adgroups', 'invalid-adgroup-row', 'unrecognized-adgroup-row'] as const) {
        reportState = state;
        expect(resultCode(await call(lookup, resumeArgs))).toBe('PAGE_READ_FAILED');
      }
      reportState = 'ready';
      for (const totals of [{ count: '-1' }, { count: '41.5' }, { count: false }, { count: null },
        { totalCount: null }, { count: numericCredential }, { count: 1, totalCount: 41 }]) {
        campaignPageOverride = { list: [{ campaignId: 1 }], ...totals };
        expect(resultCode(await call(lookup, lookupArgs))).toBe('PAGE_READ_FAILED');
      }
      for (const data of [{ list: null, count: 0 }, { result: null, totalCount: 0 },
        { list: [], result: [{ campaignId: 41 }] }]) {
        campaignPageOverride = data;
        expect(resultCode(await call(lookup, lookupArgs))).toBe('PAGE_READ_FAILED');
      }
      campaignPageOverride = { totalCount: 0 };
      expect((await call(lookup, lookupArgs)).structuredContent).toMatchObject({ status: 'not_found', pages_read: 1 });
      campaignPageOverride = undefined;
      for (const state of ['short-page-without-total', 'changed-total'] as const) {
        reportState = state;
        expect(resultCode(await call(lookup, { ...lookupArgs, campaign_id: '99' }))).toBe('PAGE_READ_FAILED');
      }
      reportState = 'final-page-without-total';
      const beforeFinalPage = observed.length;
      expect((await call(lookup, { ...lookupArgs, campaign_id: '99' })).structuredContent)
        .toMatchObject({ status: 'not_found', pages_read: 2, next_offset: null });
      expect(observed.slice(beforeFinalPage).filter(row => row.endpoint.includes('/findPage')).map(row => row.parameters.offset))
        .toEqual([0, 40]);
      reportState = 'ready';
      const beforeInvalidLookup = observed.length;
      expect((await call(lookup, { ...lookupArgs, campaign_id: '0' })).isError).toBe(true);
      expect((await call(lookup, { ...lookupArgs, max_pages: 0 })).isError).toBe(true);
      expect(observed).toHaveLength(beforeInvalidLookup);
      transientMemberAfterReport = observed.filter(row => row.endpoint !== '/member/checkAccess.json').length + 1;
      expect(resultCode(await call(lookup, lookupArgs))).toBe('IDENTITY_MISMATCH');
      transientMemberAfterReport = undefined;
      const activities = 'wxt_list_operation_logs';
      const crowdBindings = 'wxt_get_crowd_bindings';
      const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Pacific/Honolulu', dateStyle: 'short' }).format(new Date());
      const activityArgs = { scene: 'search', endDate: date, campaign_id: longCampaignId };
      const activity = await call(activities, activityArgs);
      expect(observed.filter(row => row.endpoint === operationPath).at(-1)).toMatchObject({
        csrf: token, parameters: { bizCode: 'onebpSearch', csrfId: token, startTime: date, endTime: date,
          entityTypeGroupCode: 'all', operationTypeGroupCode: 'all', offset: 0, pageSize: 40, campaignIdList: [longCampaignId] },
      });
      expect(activity.structuredContent).toMatchObject({ account_id: account, member_id: '18', scene: 'search',
        start_date: date, end_date: date, status: 'results', offset: 0, page_size: 40, reported_rows: 3, skipped_rows: 1,
        has_more: true, next_offset: 40, filters: { campaign_id: longCampaignId, adgroup_id: null, keyword_id: null },
        rows: [{ operation_time: `${date} 09:35:00`, operator_name: '店铺员工', platform_name: '万相台',
          entity_type: '计划', operation_type: '修改预算', content: '预算更新 [redacted] [redacted] 来源 [redacted]: 完成' },
        { operator_name: '值班员工 [redacted]',
          content: '{"ip":"[redacted]","escaped":"\\u0020[redacted]","colon":"[redacted]:Error","source":"Source:[redacted]","dots":"[redacted]...Error","dot":"[redacted].BAD.DEAD","other":"2001:db8::a:e","other_prefix":"ce:2001:db8::a.BAD","adjacent":"2001:db8::b:[redacted]","repeated":"[redacted]:[redacted]"}' }],
      });
      for (const confidential of [privateValue, token, logCookie, '203.0.113.21', '2001:0db8:0:0:0:0:0:000a']) {
        expect(JSON.stringify(activity).toLowerCase()).not.toContain(confidential.toLowerCase());
      }
      operationLogOverride = { list: [{ ip: '203.0.113.21',
        content: '{"escaped":"\\u0020203.0.113.21","plain":"203.0.113.21:Error","dots":"203.0.113.21...Error","dot":"203.0.113.21.Error","hex_word":"203.0.113.21:BAD.DEAD","other":"203.0.113.210","adjacent":"192.0.2.14:203.0.113.21","repeated":"203.0.113.21:BAD:203.0.113.21","prefix":"DEAD.BAD.203.0.113.21"}' }],
        isPageNext: true };
      expect((await call(activities, activityArgs)).structuredContent).toMatchObject({
        rows: [{ content: '{"escaped":"\\u0020[redacted]","plain":"[redacted]:Error","dots":"[redacted]...Error","dot":"[redacted].Error","hex_word":"[redacted]:BAD.DEAD","other":"203.0.113.210","adjacent":"192.0.2.14:[redacted]","repeated":"[redacted]:BAD:[redacted]","prefix":"DEAD.BAD.[redacted]"}' }],
      });
      operationLogOverride = undefined;
      const nextActivity = { ...activityArgs, startDate: date, offset: 40, expected_identity: { account_id: account, member_id: '18' } };
      expect((await call(activities, nextActivity)).structuredContent)
        .toMatchObject({ offset: 40, status: 'results', has_more: false, next_offset: null });
      expect(observed.filter(row => row.endpoint === operationPath).slice(-3).map(row => row.parameters.offset)).toEqual([0, 0, 40]);
      const beforeBadOperation = observed.filter(row => row.endpoint === operationPath).length;
      expect((await call(activities, { ...activityArgs, offset: 40 })).isError).toBe(true);
      expect((await call(activities, { ...nextActivity, startDate: undefined })).isError).toBe(true);
      expect((await call(activities, { ...activityArgs, adgroup_id: '901' })).isError).toBe(true);
      expect(resultCode(await call(activities, { ...activityArgs, startDate: '2000-01-01' }))).toBe('REPORT_FILTER_INVALID');
      expect(resultCode(await call(activities, { ...nextActivity, expected_identity: { account_id: account, member_id: '19' } })))
        .toBe('IDENTITY_MISMATCH');
      expect(observed.filter(row => row.endpoint === operationPath)).toHaveLength(beforeBadOperation);
      for (const [filters, request] of [[{ adgroup_id: '901' }, { adgroupIdList: ['901'] }],
        [{ keyword_id: '101' }, { bidwordIdList: ['101'] }]]) {
        await call(activities, { ...filters });
        expect(observed.filter(row => row.endpoint === operationPath).at(-1)?.parameters).toMatchObject(request);
      }
      for (const [data, expected] of [
        [{ list: [], isPageNext: 'false' }, { status: 'empty', reported_rows: 0, has_more: false, next_offset: null }],
        [{ list: [], isPageNext: true }, { status: 'empty', reported_rows: 0, has_more: true, next_offset: 40 }],
        [{ isPageNext: true }, { status: 'unavailable', reported_rows: null, has_more: true, next_offset: 40 }],
        [{}, { status: 'unavailable', reported_rows: null, has_more: null, next_offset: null }],
        [{ list: [{ content: '旧记录' }] }, { status: 'results', has_more: null, next_offset: null }],
      ] as const) {
        operationLogOverride = data;
        expect((await call(activities, activityArgs)).structuredContent).toMatchObject(expected);
      }
      for (const data of [{ list: [], isPageNext: 'unknown' }, { list: {} }]) {
        operationLogOverride = data;
        expect(resultCode(await call(activities, activityArgs))).toBe('PAGE_READ_FAILED');
      }
      operationLogOverride = { memberId: '19', list: [] };
      expect(resultCode(await call(activities, activityArgs))).toBe('IDENTITY_MISMATCH');
      for (const scope of [{ memberId: '19' }, { bizCode: 'onebpDisplay' }, { campaignId: '9' }]) {
        operationLogOverride = { list: [{ content: '记录', ...scope }] };
        expect(resultCode(await call(activities, activityArgs))).toBe('IDENTITY_MISMATCH');
      }
      operationLogOverride = { list: [{ operTime: '2000-01-01 09:00:00', content: '过期记录' }] };
      expect(resultCode(await call(activities, activityArgs))).toBe('REPORT_FILTER_INVALID');
      operationLogOverride = undefined;
      operationLogEnvelope = { data: { list: [] } };
      expect(resultCode(await call(activities, activityArgs))).toBe('PAGE_READ_FAILED');
      operationLogEnvelope = undefined;

      const campaignBindingArgs = { campaign_id: longCampaignId };
      const campaignBindings = await call(crowdBindings, campaignBindingArgs);
      expect(observed.filter(row => row.endpoint === crowdBindingsPath).at(-1)).toMatchObject({
        csrf: token, parameters: { bizCode: 'onebpSearch', csrfId: token, crowdBindQueryList: [{ campaignId: longCampaignId }] },
      });
      expect(campaignBindings.structuredContent).toMatchObject({ account_id: account, member_id: '18',
        scene: 'search', campaign_id: longCampaignId, adgroup_id: null, binding_level: 'campaign',
        status: 'results', reported_rows: 3, skipped_rows: 1, rows: [
          { crowd_id: '9007199254741201', name: '店铺高潜访客', label_group_name: '店铺人群', online_status: 1, discount: 0 },
          { crowd_id: '58', name: null, label_group_name: null, online_status: 'pause', discount: '25%' },
        ],
      });
      expect(JSON.stringify(campaignBindings)).not.toContain(token);
      expect(JSON.stringify(campaignBindings)).not.toContain(privateValue);
      const unitBindingArgs = { ...campaignBindingArgs, scene: 'search', adgroup_id: '901' };
      expect((await call(crowdBindings, unitBindingArgs)).structuredContent)
        .toMatchObject({ binding_level: 'adgroup', adgroup_id: '901', status: 'results' });
      expect(observed.filter(row => row.endpoint === crowdBindingsPath).at(-1)?.parameters)
        .toMatchObject({ bizCode: 'onebpSearch', crowdBindQueryList: [{ campaignId: longCampaignId, adgroupId: '901' }] });
      for (const data of [{ list: [] }, { list: [{ campaignId: longCampaignId }] }]) {
        crowdBindingsOverride = data;
        expect((await call(crowdBindings, campaignBindingArgs)).structuredContent)
          .toMatchObject({ status: 'unavailable', reported_rows: null, rows: [] });
      }
      crowdBindingsOverride = { list: [{ campaignId: longCampaignId, crowdList: [] }] };
      expect((await call(crowdBindings, campaignBindingArgs)).structuredContent).toMatchObject({ status: 'empty', reported_rows: 0 });
      crowdBindingsOverride = { list: [{ campaignId: longCampaignId, crowdList: [{ crowdId: 9007199254741200, crowdIdStr: '9007199254741201' }] }] };
      expect((await call(crowdBindings, campaignBindingArgs)).structuredContent).toMatchObject({ status: 'results', rows: [{ crowd_id: '9007199254741201' }] });
      for (const data of [{ list: [{ campaignId: 1, crowdList: [] }] },
        { list: [{ campaignId: longCampaignId, adgroupId: 901, crowdList: [] }] },
        { list: [{ campaignId: longCampaignId, crowdList: [{ campaignId: 1, crowdId: 51 }] }] },
        { list: [{ campaignId: longCampaignId, memberId: '19', crowdList: [] }] },
        { list: [{ campaignId: longCampaignId, crowdList: [{ crowdId: 51, bizCode: 'onebpDisplay' }] }] },
        { list: [{ campaignId: longCampaignId, crowdList: [{ crowd: { crowdId: 51, memberId: '19' } }] }] }]) {
        crowdBindingsOverride = data;
        expect(resultCode(await call(crowdBindings, campaignBindingArgs))).toBe('IDENTITY_MISMATCH');
      }
      crowdBindingsOverride = { list: [{ campaignId: longCampaignId, adgroupId: 902, crowdList: [] }] };
      expect(resultCode(await call(crowdBindings, unitBindingArgs))).toBe('IDENTITY_MISMATCH');
      crowdBindingsOverride = { list: [{ campaignId: longCampaignId, crowdList: {} }] };
      expect(resultCode(await call(crowdBindings, campaignBindingArgs))).toBe('PAGE_READ_FAILED');
      crowdBindingsOverride = undefined;

      const creativeList = 'wxt_list_creative_page';
      const creativeArgs = { ...campaignBindingArgs, startDate: '2026-10-01', endDate: '2026-10-02' };
      const creativePage = await call(creativeList, creativeArgs);
      const creativeScope = { account_id: account, member_id: '18', scene: 'search',
        campaign_id: longCampaignId, adgroup_id: null, start_date: '2026-10-01', end_date: '2026-10-02',
        mode: 'settled', attribution_window_days: 15, attribution_model: 'last_click_by_effect_time' };
      expect(creativePage.structuredContent).toMatchObject({ ...creativeScope, offset: 0, page_size: 40, total_count: 41,
        status: 'results', reported_rows: 40, skipped_rows: 0, next_offset: 40 });
      const creativeRows = (creativePage.structuredContent as { rows: unknown[] }).rows;
      expect(creativeRows).toHaveLength(40);
      expect(creativeRows[0]).toMatchObject({ creative_id: '9007199254741153', campaign_id: longCampaignId, adgroup_id: '901',
        name: '首图版本 [redacted]', creative_type: 13, online_status: 1, audit_status: 'approved',
        primary_material_id: '9007199254741151', promotion_material: { material_id: '9007199254741159', name: '推广商品' },
        media_materials: [{ material_id: '9007199254741151', name: '实拍素材', origin_type: 122, format: 12, audit_status: 'approved' }],
        title_materials: [{ material_id: '52', name: '标题 [redacted]', origin_type: 6, content: '防水轻便 [redacted]' }],
        variant_materials: null,
        metrics: { spend: 0, impressions: 12, order_count: 0, clicks: 3, ctr: 0.25, cvr: null } });
      expect(creativeRows[1]).toMatchObject({ creative_id: '101', metrics: null, primary_material_id: null, promotion_material: null,
        media_materials: [{ material_id: '9007199254741151' }],
        title_materials: [{ material_id: '52' }, { material_id: null, content: '只有文案' }],
        variant_materials: [[{ material_id: '71', name: '备选图', format: 1, audit_status: 'pending' }], [], null] });
      expect(creativeRows[2]).toMatchObject({ primary_material_id: '9007199254741159',
        media_materials: null, title_materials: null, variant_materials: null });
      for (const confidential of [token, privateValue, creativeCookie, String(numericCredential)]) {
        expect(JSON.stringify(creativePage)).not.toContain(confidential);
      }
      const creativeRequests = () => observed.filter(row => row.endpoint === creativePagePath);
      expect(creativeRequests().at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'onebpSearch', offset: 0, pageSize: 40, campaignIdList: [longCampaignId],
        rptQuery: { fields: 'roi,charge,click,adPv,ctr,cvr,ecpc,cartInshopNum,alipayInshopAmt,alipayInshopNum', conditionList: [
          { startTime: '2026-10-01', endTime: '2026-10-02', isRt: false,
            sourceList: ['campaign_detail', 'creative_list'], adzonePkgIdList: [],
            effectEqual: '15', unifyType: 'last_click_by_effect_time' },
        ] },
      } });
      expect(creativeRequests().at(-1)?.parameters).not.toHaveProperty('adgroupIdList');
      const beforeInvalidCreatives = creativeRequests().length;
      expect((await call(creativeList, { ...creativeArgs, offset: 40 })).isError).toBe(true);
      expect(resultCode(await call(creativeList, { ...creativeArgs, endDate: '2026-09-30' }))).toBe('REPORT_FILTER_INVALID');
      const resumeCreative = { ...creativeArgs, scene: 'search', offset: 40, expected_mode: 'settled',
        expected_identity: { account_id: account, member_id: '18' } };
      for (const missing of [{ scene: undefined }, { startDate: undefined, endDate: undefined },
        { endDate: undefined }, { startDate: undefined }]) {
        expect((await call(creativeList, { ...resumeCreative, ...missing })).isError).toBe(true);
      }
      expect(resultCode(await call(creativeList, { ...resumeCreative, expected_mode: 'realtime' }))).toBe('REPORT_FILTER_INVALID');
      expect(resultCode(await call(creativeList, { ...resumeCreative, expected_identity: { account_id: account, member_id: '999' } })))
        .toBe('IDENTITY_MISMATCH');
      expect(creativeRequests()).toHaveLength(beforeInvalidCreatives);
      const secondCreativePage = await call(creativeList, resumeCreative);
      expect(secondCreativePage.structuredContent).toMatchObject({ ...creativeScope, offset: 40, next_offset: null,
        reported_rows: 1, total_count: 41, rows: [{ creative_id: '9007199254741161' }] });
      const unitCreativeArgs = { ...campaignBindingArgs, scene: 'display', adgroup_id: '901' };
      const browserDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Pacific/Kiritimati', dateStyle: 'short' }).format(new Date());
      const unitCreatives = await call(creativeList, unitCreativeArgs);
      expect(unitCreatives.structuredContent).toMatchObject({ mode: 'realtime', status: 'results', scene: 'display',
        start_date: browserDay, end_date: browserDay, adgroup_id: '901', next_offset: null,
        rows: [{ adgroup_id: '901', metrics: { spend: 0 } }] });
      expect(creativeRequests().at(-1)?.parameters).toMatchObject({ bizCode: 'onebpDisplay', adgroupIdList: ['901'],
        rptQuery: { conditionList: [{ isRt: true, sourceList: ['adgroup_detail', 'creative_list'] }] } });
      creativePageOverride = { count: 0, list: [] };
      expect((await call(creativeList, creativeArgs)).structuredContent).toMatchObject({ status: 'empty', reported_rows: 0, rows: [] });
      creativePageOverride = { count: 0 };
      expect((await call(creativeList, creativeArgs)).structuredContent)
        .toMatchObject({ status: 'empty', reported_rows: null, total_count: 0, next_offset: null });
      creativePageOverride = null;
      expect((await call(creativeList, creativeArgs)).structuredContent).toMatchObject({ status: 'unavailable', reported_rows: null, total_count: null });
      creativePageOverride = { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId }] };
      expect((await call(creativeList, unitCreativeArgs)).structuredContent)
        .toMatchObject({ status: 'unavailable', reported_rows: 1, skipped_rows: 1, rows: [] });
      for (const rejected of [{ count: 1, memberId: 99, list: [] },
        { count: 0, bizCode: 'onebpSearch', list: [] },
        { count: 1, list: [{ bizCode: 'onebpSearch', creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 901 }] },
        { count: 1, list: [{ memberId: 99, creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 901 }] },
        { count: 1, list: [{ creativeId: 51, campaignId: 23 }] },
        { count: 1, list: [{ creativeId: 51, campaignId: 23, campaignIdStr: longCampaignId, adgroupId: 901 }] },
        { count: 1, list: [{ creativeId: 51, campaignId: 9007199254742000, campaignIdStr: longCampaignId, adgroupId: 901 }] },
        { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 902 }] },
        { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 9007199254742000, adgroupIdStr: '901' }] },
        { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 902, adgroupIdStr: '901' }] },
        { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 901,
          reportInfoList: [{ charge: 10, condition: { creativeId: 52 } }] }] },
        { count: 1, list: [{ creativeId: 51, campaignIdStr: longCampaignId, adgroupId: 901,
          reportInfoList: [{ charge: 11, condition: { campaignId: 12, memberId: '19' } }] }] }]) {
        creativePageOverride = rejected;
        expect(resultCode(await call(creativeList, unitCreativeArgs))).toBe('IDENTITY_MISMATCH');
      }
      creativePageOverride = { count: 3, list: [] };
      expect(resultCode(await call(creativeList, creativeArgs))).toBe('PAGE_READ_FAILED');
      creativePageOverride = undefined;
      creativePageHttpStatus = 401;
      expect(resultCode(await call(creativeList, creativeArgs))).toBe('AUTH_EXPIRED');
      creativePageHttpStatus = 200;

      const keywordList = 'wxt_list_keyword_page';
      const crowdReportList = 'wxt_list_crowd_report_page';
      const targetRequests = (endpoint: string) => observed.filter(row => row.endpoint === endpoint);
      const keywordArgs = { ...creativeArgs, campaign_id: '0' + longCampaignId };
      const keywords = await call(keywordList, keywordArgs);
      expect(keywords.structuredContent).toMatchObject({ ...creativeScope, offset: 0, next_offset: 40,
        total_count: 41, status: 'results', quality_score_status: 'results', reported_rows: 40, skipped_rows: 0 });
      const keywordRows = (keywords.structuredContent as { rows: unknown[] }).rows;
      expect(keywordRows[0]).toMatchObject({ keyword_id: '9007199254742001', campaign_id: longCampaignId,
        adgroup_id: '9007199254745201',
        word: '折叠雨伞 [redacted]', match_scope: 2, status: 'launch', bid_price: 0, quality_score: '8.5',
        metrics: { spend: 0, clicks: 8, impressions: 16, ctr: 0.5 } });
      expect(keywordRows[1]).toMatchObject({ keyword_id: '9007199254742002', quality_score: '8.5', metrics: null });
      expect(targetRequests(keywordPagePath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'onebpSearch', offset: 0, pageSize: 40, campaignIdList: [longCampaignId],
        rptQuery: { conditionList: [{ sourceList: ['campaign_detail', 'bidword_list'], isRt: false,
          startTime: '2026-10-01', endTime: '2026-10-02', effectEqual: '15', unifyType: 'last_click_by_effect_time' }] },
      } });
      const keywordPageRequest = targetRequests(keywordPagePath).at(-1)?.parameters;
      expect(keywordPageRequest?.adgroupIdList).toHaveLength(42);
      expect(keywordPageRequest?.adgroupIdList).toEqual(expect.arrayContaining(['9007199254745201', '9007199254745242']));
      const scoreRequest = targetRequests(keywordScoresPath).at(-1);
      expect(scoreRequest).toMatchObject({ csrf: token, parameters: { bizCode: 'onebpSearch', campaignId: longCampaignId } });
      expect(scoreRequest?.parameters.adgroupId).toBe('9007199254745201');
      expect(scoreRequest?.parameters).not.toHaveProperty('rptQuery');
      expect(scoreRequest?.parameters.bidwordIdList).toEqual(
        (keywordRows as Array<{ keyword_id: string }>).map(row => row.keyword_id));
      expect((await call(keywordList, { ...resumeCreative, endDate: undefined })).isError).toBe(true);
      const nextKeywords = await call(keywordList, resumeCreative);
      expect(nextKeywords.structuredContent).toMatchObject({ ...creativeScope, offset: 40, reported_rows: 1, next_offset: null,
        quality_score_status: 'results', rows: [{ keyword_id: '9007199254742041', quality_score: '8.5' }] });
      expect(targetRequests(keywordScoresPath).at(-1)?.parameters.bidwordIdList).toEqual(['9007199254742041']);
      const unitKeywords = await call(keywordList, { ...keywordArgs, adgroup_id: '901' });
      expect(unitKeywords.structuredContent).toMatchObject({ adgroup_id: '901', quality_score_status: 'results' });
      expect(targetRequests(keywordScoresPath).at(-1)?.parameters)
        .toMatchObject({ campaignId: longCampaignId, adgroupId: '901' });

      keywordScoresOverride = { list: [
        { bidwordIdStr: '9007199254742001', qscore: 0 },
        { bidwordIdStr: '9007199254742002', qscore: keywordScoresCookie },
        { bidwordIdStr: '9007199254742003', qscore: '-' },
        { bidwordIdStr: '9007199254742004', qscore: 'N/A' },
        { bidwordIdStr: '9007199254742005', qscore: '-1' },
        { bidwordIdStr: '9007199254742006', qscore: 11 },
        { bidwordIdStr: '9007199254742007', qscore: '10' },
        { bidwordIdStr: '19', qscore: privateValue },
      ] };
      const partialScores = await call(keywordList, keywordArgs);
      expect(partialScores.structuredContent).toMatchObject({ quality_score_status: 'partial' });
      const partialRows = (partialScores.structuredContent as { rows: unknown[] }).rows;
      expect(partialRows[0]).toMatchObject({ keyword_id: '9007199254742001', quality_score: 0 });
      expect(partialRows.slice(1, 6)).toMatchObject(Array.from({ length: 5 }, () => ({ quality_score: null })));
      expect(partialRows[6]).toMatchObject({ keyword_id: '9007199254742007', quality_score: '10' });
      expect(partialRows[7]).toMatchObject({ keyword_id: '9007199254742008', quality_score: null });
      expect(JSON.stringify(partialScores)).not.toContain(keywordScoresCookie);
      keywordScoresOverride = { list: [{ bidwordIdStr: '9007199254742001', qscore: 'N/A' }] };
      expect((await call(keywordList, keywordArgs)).structuredContent)
        .toMatchObject({ quality_score_status: 'empty', status: 'results' });
      keywordScoresOverride = { list: [] };
      expect((await call(keywordList, keywordArgs)).structuredContent).toMatchObject({ quality_score_status: 'empty', status: 'results' });
      keywordScoresOverride = {};
      expect((await call(keywordList, keywordArgs)).structuredContent)
        .toMatchObject({ quality_score_status: 'unavailable', status: 'results' });
      keywordScoresOverride = { campaignId: '23', list: [] };
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('IDENTITY_MISMATCH');
      keywordScoresOverride = undefined;
      keywordScoresHttpStatus = 403;
      const deniedScores = await call(keywordList, keywordArgs);
      expect(deniedScores.structuredContent).toMatchObject({ quality_score_status: 'permission_denied', status: 'results' });
      expect((deniedScores.structuredContent as { rows: Array<{ quality_score: unknown }> }).rows
        .every(row => row.quality_score === null)).toBe(true);
      keywordScoresHttpStatus = 401;
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('AUTH_EXPIRED');
      keywordScoresHttpStatus = 200;

      stallKeywordScores = true;
      try {
        const timedOutScores = await call(keywordList, resumeCreative);
        expect(releaseStalledScores).toBeDefined();
        expect(timedOutScores.structuredContent).toMatchObject({ status: 'results', quality_score_status: 'unavailable',
          rows: [{ keyword_id: '9007199254742041', quality_score: null, metrics: { spend: 0, clicks: 8 } }] });
        await expect.poll(() => stalledScoreNetworkId !== undefined && canceledRequests.has(stalledScoreNetworkId), { timeout: 1_000 })
          .toBe(true);
      } finally {
        stallKeywordScores = false;
        await releaseStalledScores?.().catch(() => {});
        releaseStalledScores = undefined;
      }
      const scoresBeforeStoreChange = targetRequests(keywordScoresPath).length;
      reportState = 'switch-store';
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('IDENTITY_MISMATCH');
      expect(targetRequests(keywordScoresPath)).toHaveLength(scoresBeforeStoreChange);
      memberId = 18;
      reportState = 'ready';

      const unitCrowdArgs = { ...campaignBindingArgs, scene: 'display', adgroup_id: '901' };
      const crowds = await call(crowdReportList, unitCrowdArgs);
      expect(crowds.structuredContent).toMatchObject({ account_id: account, member_id: '18',
        scene: 'display', campaign_id: longCampaignId, adgroup_id: '901', mode: 'realtime',
        start_date: browserDay, end_date: browserDay, status: 'results', total_count: 1, next_offset: null,
        rows: [{ crowd_id: '9007199254742013', name: '高潜访客', label_group_name: '店铺人群 [redacted]', online_status: 1,
          bid_price: '1.20', discount: 0, metrics: { spend: 0, clicks: 8, impressions: 16 } }],
      });
      expect(targetRequests(crowdPagePath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'onebpDisplay', campaignIdList: [longCampaignId], adgroupIdList: ['901'],
        rptQuery: { conditionList: [{ sourceList: ['adgroup_detail', 'crowd_list'], isRt: true,
          startTime: browserDay, endTime: browserDay }] },
      } });
      for (const secret of [privateValue, targetReportCookie, token]) {
        expect(JSON.stringify({ keywords, crowds })).not.toContain(secret);
      }
      targetReportOverride = { count: 0 };
      const beforeEmptyScores = targetRequests(keywordScoresPath).length;
      expect((await call(keywordList, keywordArgs)).structuredContent)
        .toMatchObject({ status: 'empty', quality_score_status: 'not_requested', total_count: 0, reported_rows: null, rows: [] });
      expect(targetRequests(keywordScoresPath)).toHaveLength(beforeEmptyScores);
      targetReportOverride = {};
      expect((await call(crowdReportList, unitCrowdArgs)).structuredContent)
        .toMatchObject({ status: 'unavailable', total_count: null, reported_rows: null, rows: [] });
      targetReportOverride = { count: 1, list: [{ campaignId: longCampaignId, adgroupId: '901',
        crowdId: '42', crowd: { crowdId: '43', crowdName: privateValue } }] };
      expect((await call(crowdReportList, unitCrowdArgs)).structuredContent)
        .toMatchObject({ status: 'unavailable', reported_rows: 1, skipped_rows: 1, rows: [] });
      targetReportOverride = { count: 1, list: [{ campaignId: longCampaignId, adgroupId: '902', crowdId: '42' }] };
      expect(resultCode(await call(crowdReportList, unitCrowdArgs))).toBe('IDENTITY_MISMATCH');
      targetReportOverride = { count: 0, campaignId: '17', list: [] };
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('IDENTITY_MISMATCH');
      targetReportOverride = { count: 1, list: [{ campaignId: longCampaignId, bizCode: 'onebpDisplay', bidwordId: '42' }] };
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('IDENTITY_MISMATCH');
      targetReportOverride = undefined;
      targetReportHttpStatus = 401;
      expect(resultCode(await call(keywordList, keywordArgs))).toBe('AUTH_EXPIRED');
      targetReportHttpStatus = 403;
      expect(resultCode(await call(crowdReportList, unitCrowdArgs))).toBe('PERMISSION_DENIED');
      targetReportHttpStatus = 200;

      const requestsBeforeDayChange = targetRequests(keywordPagePath).length;
      fixtureTimezone = 'Pacific/Honolulu';
      switchTimezoneAt = accessCalls + 2;
      try {
        expect(resultCode(await call(keywordList, campaignBindingArgs))).toBe('REPORT_FILTER_INVALID');
        expect(targetRequests(keywordPagePath)).toHaveLength(requestsBeforeDayChange);
      } finally {
        switchTimezoneAt = undefined;
        fixtureTimezone = 'Pacific/Kiritimati';
      }

      const adgroupReportList = 'wxt_list_adgroup_report_page';
      const adgroupReportArgs = { ...creativeArgs, campaign_id: '0' + longCampaignId };
      const adgroupReport = await call(adgroupReportList, adgroupReportArgs);
      const adgroupReportScope = { ...creativeScope, mode: 'settled' };
      expect(adgroupReport.structuredContent).toMatchObject({ ...adgroupReportScope,
        offset: 0, next_offset: 40, total_count: 42, status: 'results', reported_rows: 40, skipped_rows: 0 });
      const unitRows = (adgroupReport.structuredContent as { rows: unknown[] }).rows;
      expect(unitRows[0]).toMatchObject({ adgroup_id: '9007199254745201', campaign_id: longCampaignId,
        name: '单元 [redacted]', campaign_name: '雨伞推广计划', display_status: 'start', promotion_type: 'item',
        material_id: '9007199254746201', material_name: '折叠雨伞 0',
        metrics: { spend: 0, clicks: 3, impressions: 12, ctr: 0.25, cart_count: 0, gmv: 8.5 } });
      expect(unitRows[1]).toMatchObject({ adgroup_id: '9007199254745202', name: '折叠雨伞 1', display_status: 0, metrics: null });
      for (const secret of [adgroupReportCookie, privateValue, token]) {
        expect(JSON.stringify(adgroupReport)).not.toContain(secret);
      }
      expect(targetRequests(adgroupPagePath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'onebpSearch', requestSource: 'campaignAdgroupHorizontal', offset: 0, pageSize: 40, campaignIdList: [longCampaignId],
        rptQuery: { conditionList: [{ sourceList: ['campaign_detail', 'adgroup_list'], isRt: false,
          startTime: '2026-10-01', endTime: '2026-10-02', effectEqual: '15', unifyType: 'last_click_by_effect_time' }] },
      } });
      expect(targetRequests(adgroupPagePath).at(-1)?.parameters).not.toHaveProperty('adgroupIdList');
      const resumeAdgroups = { ...resumeCreative, scene: 'onesite' };
      const requestsBeforeBadResume = targetRequests(adgroupPagePath).length;
      expect((await call(adgroupReportList, { ...resumeAdgroups, startDate: undefined })).isError).toBe(true);
      expect(resultCode(await call(adgroupReportList, { ...resumeAdgroups, expected_mode: 'realtime' }))).toBe('REPORT_FILTER_INVALID');
      expect(targetRequests(adgroupPagePath)).toHaveLength(requestsBeforeBadResume);
      expect((await call(adgroupReportList, resumeAdgroups)).structuredContent).toMatchObject({ ...adgroupReportScope, scene: 'onesite',
        offset: 40, next_offset: null, status: 'results', reported_rows: 2,
        rows: [{ adgroup_id: '9007199254745241' }, { adgroup_id: '9007199254745242' }],
      });

      const selectedAdgroup = '9007199254745299';
      const selectedAdgroupArgs = { ...campaignBindingArgs, scene: 'search', adgroup_id: '0' + selectedAdgroup };
      const selectedAdgroupResult = await call(adgroupReportList, selectedAdgroupArgs);
      expect(selectedAdgroupResult.structuredContent).toMatchObject({ ...creativeScope, start_date: browserDay,
        end_date: browserDay, adgroup_id: selectedAdgroup, mode: 'realtime', status: 'results',
        next_offset: null, total_count: 1, rows: [{ adgroup_id: selectedAdgroup, metrics: { spend: 0, clicks: 3 } }],
      });
      expect(targetRequests(adgroupPagePath).at(-1)?.parameters).toMatchObject({ bizCode: 'onebpSearch',
        campaignIdList: [longCampaignId], adgroupIdList: [selectedAdgroup], requestSource: 'campaignAdgroupHorizontal',
        rptQuery: { conditionList: [{ sourceList: ['adgroup_detail', 'adgroup_list'], isRt: true }] },
      });
      adgroupReportOverride = { count: 0 };
      expect((await call(adgroupReportList, adgroupReportArgs)).structuredContent)
        .toMatchObject({ status: 'empty', reported_rows: null, total_count: 0, rows: [] });
      adgroupReportOverride = { count: 1, list: [{ campaignId: longCampaignId, adgroupName: privateValue }] };
      expect((await call(adgroupReportList, adgroupReportArgs)).structuredContent)
        .toMatchObject({ status: 'unavailable', reported_rows: 1, skipped_rows: 1, rows: [] });
      for (const mismatched of [
        { count: 0, campaignId: '23' },
        { count: 0, memberId: '19' },
        { count: 1, list: [{ campaignId: longCampaignId, adgroupId: selectedAdgroup, bizCode: 'onebpDisplay' }] },
        { count: 1, list: [{ campaignId: longCampaignId, adgroupId: 9007199254745500, adgroupIdStr: selectedAdgroup }] },
      ]) {
        adgroupReportOverride = mismatched;
        expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('IDENTITY_MISMATCH');
      }
      adgroupReportOverride = undefined;
      adgroupReportHttpStatus = 403;
      expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('PERMISSION_DENIED');
      adgroupReportHttpStatus = 401;
      expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('AUTH_EXPIRED');
      adgroupReportHttpStatus = 200;

      const adgroupDetail = 'wxt_get_adgroup_detail';
      const unitDetailArgs = { scene: 'display', campaign_id: '0' + detailCampaignId, adgroup_id: '0' + detailAdgroupId };
      const unitConfig = await call(adgroupDetail, unitDetailArgs);
      expect(unitConfig.structuredContent).toEqual({
        account_id: account, member_id: '18', scene: 'display', scene_name: '人群推广',
        campaign_id: detailCampaignId, adgroup_id: detailAdgroupId, status: 'found', adgroup: {
          name: '折叠伞 [redacted]', campaign_name: '雨伞推广', display_status: 'start', promotion_type: 1,
          material_id: '9007199254748999', material_name: '折叠伞 [redacted]', ocpc: { enabled: true, ratio_percent: 25 },
        },
      });
      expect(targetRequests(adgroupDetailPath)).toEqual([{ endpoint: adgroupDetailPath, csrf: token,
        parameters: { campaignId: detailCampaignId, adgroupId: detailAdgroupId, bizCode: 'onebpDisplay', csrfId: token } }]);
      for (const secret of [adgroupDetailCookie, privateValue, token]) expect(JSON.stringify(unitConfig)).not.toContain(secret);
      const beforeUnitDetailInvalid = targetRequests(adgroupDetailPath).length;
      expect((await call(adgroupDetail, { campaign_id: '41' })).isError).toBe(true);
      expect((await call(adgroupDetail, { ...unitDetailArgs, offset: 1 })).isError).toBe(true);
      expect(resultCode(await call(adgroupDetail, { ...unitDetailArgs, expected_identity: { account_id: account, member_id: '19' } })))
        .toBe('IDENTITY_MISMATCH');
      expect(targetRequests(adgroupDetailPath)).toHaveLength(beforeUnitDetailInvalid);
      adgroupDetailReply = { info: { ok: true }, data: { campaignId: 41, adgroup: { adgroupId: 901, adgroupName: '示例单元',
        bizCode: 'onebpSite', displayStatus: 0, adgroupOcpc: { enableOcpc: '0', ocpcRatio: 0 } } } };
      expect((await call(adgroupDetail, { campaign_id: '41', adgroup_id: '901' })).structuredContent).toMatchObject({
        scene: 'onesite', campaign_id: '41', adgroup_id: '901', status: 'found', adgroup: {
          name: '示例单元', display_status: 0, promotion_type: null, material_id: null, material_name: null,
          ocpc: { enabled: false, ratio_percent: 0 },
        },
      });
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: {
        campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId,
        material: { materialId: 101, materialIdStr: '102', materialName: '回退素材名' },
        adgroupOcpc: { enableOcpc: 'unknown', ocpcRatio: '8.675309e6' },
      } } };
      const unitConfigWithNumericCredential = await call(adgroupDetail, unitDetailArgs);
      expect(unitConfigWithNumericCredential.structuredContent).toMatchObject({ status: 'found', adgroup: {
        name: '回退素材名', material_id: null, material_name: '回退素材名', ocpc: { enabled: null, ratio_percent: null },
      } });
      expect(JSON.stringify(unitConfigWithNumericCredential)).not.toContain('8.675309e6');
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: null } };
      expect((await call(adgroupDetail, unitDetailArgs)).structuredContent).toMatchObject({
        status: 'not_found', campaign_id: detailCampaignId, adgroup_id: detailAdgroupId, adgroup: null,
      });
      const validUnitIds = { campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId };
      for (const data of [
        { adgroup: null, campaignId: '41' }, { adgroup: null, adgroupId: '901' }, { adgroup: null, bizCode: 'onebpSearch' },
        { adgroup: { ...validUnitIds, campaignId: 41 } }, { adgroup: { ...validUnitIds, adgroupId: 901 } },
        { adgroup: { ...validUnitIds, memberId: '19' } }, { adgroup: { ...validUnitIds, bizCode: 'onebpSearch' } },
      ]) {
        adgroupDetailReply = { info: { ok: true }, data };
        expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('IDENTITY_MISMATCH');
      }
      for (const data of [
        {}, { adgroup: [] }, { adgroup: { adgroupIdStr: detailAdgroupId } },
        { adgroup: { campaignIdStr: detailCampaignId, adgroupId: Number(detailAdgroupId) } },
        { adgroupIdStr: detailAdgroupId, adgroup: { campaignIdStr: detailCampaignId } },
      ]) {
        adgroupDetailReply = { info: { ok: true }, data };
        expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('PAGE_READ_FAILED');
      }
      adgroupDetailReply = undefined;
      adgroupDetailHttpStatus = 403;
      expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('PERMISSION_DENIED');
      adgroupDetailHttpStatus = 401;
      expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('AUTH_EXPIRED');
      adgroupDetailHttpStatus = 200;
      reportState = 'switch-store';
      expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      reportState = 'ready';
      await fs.rename(snapshotFile, parkedSnapshot);
      // This registered account has no merchant ID; report-level ownership must
      // remain unverified when the response introduces an unconfirmed member.
      await fs.writeFile(snapshotFile, JSON.stringify({
        ...JSON.parse(await fs.readFile(parkedSnapshot, 'utf8')), storeId: undefined,
      }));
      try {
        memberIdOverride = '';
        adgroupDetailReply = { info: { ok: true }, data: { adgroup: { ...validUnitIds, memberId: '19' } } };
        expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('AUTH_UNVERIFIED');
        adgroupDetailReply = { info: { ok: true }, data: { adgroup: null, memberId: '19' } };
        expect(resultCode(await call(adgroupDetail, unitDetailArgs))).toBe('AUTH_UNVERIFIED');
        campaignDetailReply = { info: { ok: true }, data: { campaign: { campaignIdStr: detailCampaignId, memberId: '19' } } };
        expect(resultCode(await call(campaignDetail, detailArgs))).toBe('AUTH_UNVERIFIED');
        adgroupDetailReply = { info: { ok: true }, data: { adgroup: { ...validUnitIds } } };
        expect((await call(adgroupDetail, unitDetailArgs)).structuredContent).toMatchObject({ status: 'found', member_id: null });
        adgroupDetailReply = { info: { ok: true }, data: { adgroup: null } };
        expect((await call(adgroupDetail, unitDetailArgs)).structuredContent).toMatchObject({ status: 'not_found', member_id: null });
        adgroupReportOverride = { count: 0, memberId: '19' };
        expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('AUTH_UNVERIFIED');
        const adgroupReportRow = { campaignId: longCampaignId, adgroupId: selectedAdgroup, bizCode: 'onebpSearch' };
        adgroupReportOverride = { count: 1, list: [{ ...adgroupReportRow, memberId: '19' }] };
        expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('AUTH_UNVERIFIED');
        adgroupReportOverride = { count: 1, list: [adgroupReportRow] };
        expect((await call(adgroupReportList, selectedAdgroupArgs)).structuredContent)
          .toMatchObject({ status: 'results', member_id: null, rows: [{ adgroup_id: selectedAdgroup }] });
        targetReportOverride = { count: 1, list: [{ campaignId: longCampaignId, bidwordId: 51 }] };
        keywordScoresOverride = { list: [{ bidwordId: 51, memberId: '19', qscore: 8 }] };
        expect(resultCode(await call(keywordList, keywordArgs))).toBe('AUTH_UNVERIFIED');
      } finally {
        memberIdOverride = undefined;
        adgroupDetailReply = undefined;
        campaignDetailReply = undefined;
        adgroupReportOverride = undefined;
        targetReportOverride = undefined;
        keywordScoresOverride = undefined;
        await fs.rename(parkedSnapshot, snapshotFile);
      }

      const sceneListTool = 'wxt_list_marketing_scenes';
      const reportsBeforeSceneList = targetRequests(campaignGroupPagePath).length;
      const sceneList = await call(sceneListTool);
      expect(sceneList.structuredContent).toEqual({ account_id: account, member_id: '18', scenes: [
        { biz_code: 'onebpSearch', scene: 'search', name: '关键词推广（目录）', campaign_group_filter: true },
        { biz_code: 'onebpDisplay', scene: 'display', name: '人群推广', campaign_group_filter: true },
        { biz_code: 'onebpSite', scene: 'onesite', name: '货品全站推广', campaign_group_filter: true },
        { biz_code: 'onebpOther', scene: null, name: '扩展场景 [redacted]', campaign_group_filter: true },
        { biz_code: 'onebpUnion', scene: null, name: '短直联动', campaign_group_filter: false },
      ] });
      for (const secret of [sceneCatalogCookie, privateValue, token]) expect(JSON.stringify(sceneList)).not.toContain(secret);
      expect(targetRequests(campaignGroupCatalogPath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'universalBP', componentCode: 'b_onebp_main_step_one_scene',
      } });
      campaignGroupCatalogOverride = sceneCatalog([{ code: 'onebpOther' }, { code: 'onebpNext' },
        { code: 'onebpOther', name: '补齐名称' }, { code: 'onebpOther', name: '后续名称' }]);
      expect((await call(sceneListTool, {})).structuredContent).toMatchObject({ scenes: [
        { biz_code: 'onebpOther', name: '补齐名称' }, { biz_code: 'onebpNext', name: null },
      ] });
      campaignGroupCatalogOverride = sceneCatalog([]);
      expect((await call(sceneListTool)).structuredContent).toMatchObject({ scenes: [] });
      for (const data of [{ list: [] }, sceneCatalog([{ code: 'invalid scene code' }]),
        sceneCatalog([], { componentCode: 'wrong-component' })]) {
        campaignGroupCatalogOverride = data;
        expect(resultCode(await call(sceneListTool))).toBe('PAGE_READ_FAILED');
      }
      const catalogsWithWrongBranch = [0, 1, 2].map(level => {
        const data = sceneCatalog([{ code: 'onebpSearch' }]);
        const bizCode = data.list[0].subComponentList[0];
        const category = bizCode.subComponentList[0];
        const group = category.subComponentList[0];
        Object.assign([bizCode, category, group][level], { memberId: '19' });
        return data;
      });
      for (const data of [{ ...sceneCatalog([]), memberId: '19' }, sceneCatalog([], { memberId: '19' }),
        sceneCatalog([{ code: 'onebpSearch', memberId: '19' }]), ...catalogsWithWrongBranch]) {
        campaignGroupCatalogOverride = data;
        expect(resultCode(await call(sceneListTool))).toBe('IDENTITY_MISMATCH');
      }
      expect(resultCode(await call('wxt_list_campaign_group_report_page'))).toBe('IDENTITY_MISMATCH');
      await fs.rename(snapshotFile, parkedSnapshot);
      // This registered account has no merchant ID; report-level ownership must
      // remain unverified when the response introduces an unconfirmed member.
      await fs.writeFile(snapshotFile, JSON.stringify({
        ...JSON.parse(await fs.readFile(parkedSnapshot, 'utf8')), storeId: undefined,
      }));
      try {
        memberIdOverride = '';
        expect(resultCode(await call(sceneListTool))).toBe('AUTH_UNVERIFIED');
        campaignGroupCatalogOverride = sceneCatalog([]);
        expect((await call(sceneListTool)).structuredContent).toMatchObject({ member_id: null, scenes: [] });
      } finally {
        memberIdOverride = undefined;
        await fs.rename(parkedSnapshot, snapshotFile);
      }
      campaignGroupCatalogOverride = undefined;
      campaignGroupCatalogHttpStatus = 403;
      expect(resultCode(await call(sceneListTool))).toBe('PERMISSION_DENIED');
      campaignGroupCatalogHttpStatus = 401;
      expect(resultCode(await call(sceneListTool))).toBe('AUTH_EXPIRED');
      campaignGroupCatalogHttpStatus = 200;
      switchDuringSceneCatalog = true;
      expect(resultCode(await call(sceneListTool))).toBe('IDENTITY_MISMATCH');
      switchDuringSceneCatalog = false;
      memberId = 18;
      expect(targetRequests(campaignGroupPagePath)).toHaveLength(reportsBeforeSceneList);

      const groupTool = 'wxt_list_campaign_group_report_page';
      const groupToday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Pacific/Kiritimati', dateStyle: 'short' }).format(new Date());
      const campaignGroups = await call(groupTool);
      expect(campaignGroups.structuredContent).toMatchObject({
        account_id: account, member_id: '18', scenes: [], biz_codes: defaultCampaignGroupScenes,
        campaign_group_id: null, name_like: null,
        start_date: groupToday, end_date: groupToday, mode: 'realtime', attribution_window_days: 15,
        attribution_model: 'last_click_by_effect_time', status: 'results', offset: 0, page_size: 40,
        total_count: 42, next_offset: 40, reported_rows: 40, skipped_rows: 0,
      });
      const groupRows = (campaignGroups.structuredContent as { rows: unknown[] }).rows;
      expect(groupRows[0]).toMatchObject({
        campaign_group_id: '9007199254746001', name: '雨伞投放 [redacted]', biz_code: 'onebpSearch',
        scene: 'search', scene_name: '关键词推广', pinned: true,
        metrics: { spend: 0, clicks: 3, impressions: 12, ctr: 0.25, cart_count: 0, gmv: 8.5 },
      });
      expect(groupRows[1]).toMatchObject({ scene: 'display', pinned: false, metrics: null });
      expect(groupRows[3]).toMatchObject({ biz_code: 'onebpOther', scene: null, scene_name: null });
      for (const secret of [campaignGroupCookie, privateValue, token]) {
        expect(JSON.stringify(campaignGroups)).not.toContain(secret);
      }
      expect(targetRequests(campaignGroupPagePath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'universalBP', bizCodeList: defaultCampaignGroupScenes, offset: 0, pageSize: 40,
        rptQuery: { conditionList: [{ sourceList: ['campaign_group_list'], isRt: true, startTime: groupToday, endTime: groupToday }] },
      } });
      expect(targetRequests(campaignGroupCatalogPath).at(-1)).toMatchObject({ csrf: token, parameters: {
        bizCode: 'universalBP', componentCode: 'b_onebp_main_step_one_scene',
      } });
      expect(targetRequests(campaignGroupPagePath).at(-1)?.parameters).not.toHaveProperty('campaignIdList');
      const groupResume = { scenes: [], offset: 40, startDate: groupToday, endDate: groupToday,
        expected_mode: 'realtime', expected_identity: { account_id: account, member_id: '18' },
        expected_biz_codes: defaultCampaignGroupScenes };
      const requestsBeforeInvalidGroup = targetRequests(campaignGroupPagePath).length;
      expect((await call(groupTool, { ...groupResume, scenes: undefined })).isError).toBe(true);
      expect((await call(groupTool, { ...groupResume, expected_biz_codes: undefined })).isError).toBe(true);
      expect((await call(groupTool, { campaign_group_id: '10', name_like: '雨伞' })).isError).toBe(true);
      expect((await call(groupTool, { scenes: ['search'], biz_codes: ['onebpOther'] })).isError).toBe(true);
      expect(resultCode(await call(groupTool, { biz_codes: ['onebpUnion'] }))).toBe('PERMISSION_DENIED');
      expect(targetRequests(campaignGroupPagePath)).toHaveLength(requestsBeforeInvalidGroup);
      expect((await call(groupTool, groupResume)).structuredContent).toMatchObject({
        scenes: [], biz_codes: defaultCampaignGroupScenes, offset: 40, next_offset: null, reported_rows: 2,
        rows: [{ campaign_group_id: '9007199254746041' }, { campaign_group_id: '9007199254746042' }],
      });

      const groupHistory = { startDate: '2026-10-01', endDate: '2026-10-02' };
      const groupByName = await call(groupTool, { ...groupHistory, scenes: ['display', 'search', 'display'], name_like: ' 雨伞 ' });
      expect(groupByName.structuredContent).toMatchObject({ scenes: ['display', 'search'], biz_codes: ['onebpDisplay', 'onebpSearch'],
        campaign_group_id: null, name_like: '雨伞',
        start_date: '2026-10-01', end_date: '2026-10-02', mode: 'settled', total_count: 2,
        rows: [{ scene: 'display', metrics: { clicks: 3 } }, { scene: 'search', metrics: null }],
      });
      expect(targetRequests(campaignGroupPagePath).at(-1)?.parameters).toMatchObject({
        bizCode: 'universalBP', bizCodeList: ['onebpDisplay', 'onebpSearch'], campaignGroupNameLike: '雨伞',
        rptQuery: { conditionList: [{ sourceList: ['campaign_group_list'], isRt: false, effectEqual: '15',
          unifyType: 'last_click_by_effect_time', startTime: '2026-10-01', endTime: '2026-10-02' }] },
      });
      expect((await call(groupTool, { ...groupHistory, biz_codes: ['onebpOther'], name_like: '雨伞' })).structuredContent)
        .toMatchObject({ scenes: [], biz_codes: ['onebpOther'], rows: [{ biz_code: 'onebpOther', scene: null }, { biz_code: 'onebpOther' }] });
      const selectedGroup = '9007199254746999';
      const selectedGroupArgs = { ...groupHistory, scenes: ['onesite'], campaign_group_id: '0' + selectedGroup };
      expect((await call(groupTool, selectedGroupArgs)).structuredContent).toMatchObject({
        scenes: ['onesite'], biz_codes: ['onebpSite'], campaign_group_id: selectedGroup, name_like: null, status: 'results',
        rows: [{ campaign_group_id: selectedGroup, scene: 'onesite' }],
      });
      expect(targetRequests(campaignGroupPagePath).at(-1)?.parameters).toMatchObject({ campaignGroupId: selectedGroup,
        bizCode: 'universalBP', bizCodeList: ['onebpSite'] });
      expect(targetRequests(campaignGroupPagePath).at(-1)?.parameters).not.toHaveProperty('campaignGroupNameLike');
      campaignGroupReportOverride = { count: 0 };
      expect((await call(groupTool, groupHistory)).structuredContent)
        .toMatchObject({ status: 'empty', total_count: 0, reported_rows: null, rows: [] });
      campaignGroupReportOverride = { count: 0, list: [], bizCode: 'universalBP', bizCodeList: [...defaultCampaignGroupScenes].reverse() };
      expect((await call(groupTool, groupHistory)).structuredContent)
        .toMatchObject({ status: 'empty', biz_codes: defaultCampaignGroupScenes, total_count: 0, rows: [] });
      campaignGroupReportOverride = { count: 1, list: [] };
      expect(resultCode(await call(groupTool, groupHistory))).toBe('PAGE_READ_FAILED');
      campaignGroupReportOverride = { count: 1, list: [{ campaignGroupIdStr: selectedGroup }] };
      expect((await call(groupTool, selectedGroupArgs)).structuredContent)
        .toMatchObject({ status: 'unavailable', reported_rows: 1, skipped_rows: 1, rows: [] });
      for (const mismatched of [
        { count: 0, campaignGroupId: '23' },
        { count: 0, bizCode: 'onebpDisplay' },
        { count: 0, list: [], bizCode: 'universalBP', bizCodeList: ['onebpDisplay'] },
        { count: 0, list: [], bizCodeList: ['onebpSite', 'onebpDisplay'] },
        { count: 0, list: [], bizCodeList: [] },
        { count: 0, list: [], bizCodeList: 'onebpSite' },
        { count: 1, list: [{ campaignGroupIdStr: selectedGroup, bizCode: 'onebpDisplay' }] },
        { count: 1, list: [{ campaignGroupId: 9007199254746700, campaignGroupIdStr: selectedGroup, bizCode: 'onebpSite' }] },
      ]) {
        campaignGroupReportOverride = mismatched;
        expect(resultCode(await call(groupTool, selectedGroupArgs))).toBe('IDENTITY_MISMATCH');
      }
      campaignGroupReportOverride = undefined;
      const requestsBeforeCatalogFailure = targetRequests(campaignGroupPagePath).length;
      campaignGroupSceneCodes = ['onebpSearch'];
      expect(resultCode(await call(groupTool, groupResume))).toBe('REPORT_FILTER_INVALID');
      expect(resultCode(await call(groupTool, selectedGroupArgs))).toBe('PERMISSION_DENIED');
      expect(resultCode(await call(groupTool, { ...groupResume, scenes: ['display'], expected_biz_codes: ['onebpDisplay'] })))
        .toBe('PERMISSION_DENIED');
      campaignGroupSceneCodes = [];
      expect((await call(groupTool, groupHistory)).structuredContent)
        .toMatchObject({ status: 'empty', biz_codes: [], rows: [], total_count: 0 });
      campaignGroupSceneCodes = defaultCampaignGroupScenes;
      campaignGroupCatalogOverride = { list: [] };
      expect(resultCode(await call(groupTool, groupHistory))).toBe('PAGE_READ_FAILED');
      campaignGroupCatalogOverride = undefined;
      expect(targetRequests(campaignGroupPagePath)).toHaveLength(requestsBeforeCatalogFailure);
      campaignGroupReportHttpStatus = 403;
      expect(resultCode(await call(groupTool, selectedGroupArgs))).toBe('PERMISSION_DENIED');
      campaignGroupReportHttpStatus = 401;
      expect(resultCode(await call(groupTool, selectedGroupArgs))).toBe('AUTH_EXPIRED');
      campaignGroupReportHttpStatus = 200;
      reportState = 'switch-store';
      expect(resultCode(await call(groupTool, selectedGroupArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      expect(resultCode(await call(adgroupReportList, selectedAdgroupArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;

      expect(resultCode(await call(creativeList, creativeArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      reportState = 'forbidden';
      expect(resultCode(await call(activities, activityArgs))).toBe('PERMISSION_DENIED');
      expect(resultCode(await call(crowdBindings, campaignBindingArgs))).toBe('PERMISSION_DENIED');
      expect(resultCode(await call(creativeList, creativeArgs))).toBe('PERMISSION_DENIED');
      reportState = 'switch-store';
      expect(resultCode(await call(crowdBindings, campaignBindingArgs))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      reportState = 'ready';
      for (const invalid of ['missing-plans', 'invalid-plan'] as const) {
        reportState = invalid;
        expect(resultCode(await call('wxt_list_campaign_page', {}))).toBe('PAGE_READ_FAILED');
      }
      expect(observed.find(row => row.endpoint === '/report/query.json')?.parameters).toMatchObject({
        bizCode: 'onebpSite', effectEqual: '15', startTime: args.startDate, endTime: args.endDate, fromRealTime: true,
      });
      const initialPages = observed.filter(row => row.endpoint.includes('/findPage')).length;
      transientMemberAfterReport = observed.filter(row => row.endpoint !== '/member/checkAccess.json').length + 1;
      expect(resultCode(await call('wxt_list_campaign_page', { ...args }))).toBe('IDENTITY_MISMATCH');
      expect(observed.filter(row => row.endpoint.includes('/findPage'))).toHaveLength(initialPages + 1);
      reportState = 'empty';
      expect(jsonContent(await call('wxt_get_scene_summary', args))).toMatchObject({
        status: 'empty', metrics: null, scenes: { onesite: null },
      });
      expect((await call('wxt_get_scene_summary', { ...summaryArgs, mode: 'settled' })).structuredContent)
        .toMatchObject({ ...sceneContext, mode: 'settled', status: 'empty', metrics: null });
      reportState = 'forbidden';
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('PERMISSION_DENIED');
      expect(resultCode(await call('wxt_get_scene_summary', summaryArgs))).toBe('PERMISSION_DENIED');
      expect((await call('wxt_get_scene_summary', { ...args, scenes: ['onesite', 'unknown'] })).isError).toBe(true);
      const multiSceneArgs = { ...args, scenes: ['onesite', 'search', 'display'] };
      for (const [state, code] of [['redirect', 'PLATFORM_VERIFICATION'], ['login-redirect', 'AUTH_EXPIRED'],
        ['unknown-redirect', 'AUTH_UNVERIFIED']] as const) {
        reportState = state;
        const beforeRedirect = observed.length;
        expect(resultCode(await call('wxt_get_scene_summary', multiSceneArgs))).toBe(code);
        expect(observed.slice(beforeRedirect).map(row => row.endpoint)).toEqual([
          '/member/checkAccess.json', '/member/checkAccess.json', '/report/query.json',
        ]);
      }
      reportState = 'verification';
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('PLATFORM_VERIFICATION');
      reportState = 'mixed-verification';
      const beforeMultiSummary = observed.length;
      expect(resultCode(await call('wxt_get_scene_summary', multiSceneArgs))).toBe('PLATFORM_VERIFICATION');
      expect(observed.slice(beforeMultiSummary).filter(row => row.endpoint === '/report/query.json').map(row => row.parameters.bizCode))
        .toEqual(['onebpSite']);
      expect(observed.at(-1)?.endpoint).toBe('/report/query.json');
      reportState = 'verification-html';
      const beforeMultiPlans = observed.length;
      expect(resultCode(await call('wxt_list_campaign_page', multiSceneArgs))).toBe('PLATFORM_VERIFICATION');
      expect(observed.slice(beforeMultiPlans).filter(row => row.endpoint === '/campaign/horizontal/findPage.json')
        .map(row => row.parameters.bizCode)).toEqual(['onebpSite']);
      expect(observed.at(-1)?.endpoint).toBe('/campaign/horizontal/findPage.json');
      reportState = 'ready';
      for (const client of fixturePages.values()) await client.Runtime.evaluate({ expression: `document.body.insertAdjacentHTML('beforeend',
        '<p id="wxt-fixture-challenge" role="alert">请完成安全验证</p>')` }).catch(() => {});
      const beforeVisibleVerification = observed.length;
      expect(resultCode(await call('wxt_get_scene_summary', multiSceneArgs))).toBe('PLATFORM_VERIFICATION');
      expect(observed).toHaveLength(beforeVisibleVerification);
      for (const client of fixturePages.values()) await client.Runtime.evaluate({ expression: `document.getElementById('wxt-fixture-challenge')?.remove()` }).catch(() => {});
      const negatives = 'wxt_list_negative_keywords';
      const negativeArgs = { campaign_id: detailCampaignId };
      const negativePageStart = observed.length;
      const listedNegatives = await call(negatives, negativeArgs);
      if (listedNegatives.isError) throw new Error(JSON.stringify(listedNegatives.content));
      expect(listedNegatives.structuredContent).toMatchObject({ status: 'results', campaign_id: detailCampaignId,
        adgroup_id: null, scope: 'campaign', reported_rows: 5, truncated: true,
        rows: [{ word: '办公雨伞', match_scope: 'exact', block_type: 'BRAND' },
          { word: '教学雨伞', match_scope: 'contains', block_type: 'VALUE' }] });
      expect(JSON.stringify(listedNegatives)).not.toContain(negativeKeywordsCookie);
      expect(JSON.stringify(listedNegatives)).not.toContain(token);
      expect(observed.slice(negativePageStart).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, campaignDetailPath, negativeKeywordsPath]);
      expect(observed.slice(negativePageStart).filter(row => row.endpoint === campaignDetailPath).map(row => row.parameters.bizCode))
        .toEqual(['onebpSite', 'onebpSearch', 'onebpSearch']);
      expect(observed.find(row => row.endpoint === negativeKeywordsPath)?.parameters)
        .toMatchObject({ campaignId: detailCampaignId, bizCode: 'onebpSearch', csrfId: token });
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: { campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId,
        bizCode: 'onebpSearch', memberId: '18' } } };
      const selectedNegativeUnit = { ...negativeArgs, adgroup_id: detailAdgroupId, limit: 1 };
      expect((await call(negatives, selectedNegativeUnit)).structuredContent).toMatchObject({
        status: 'results', scope: 'adgroup', adgroup_id: detailAdgroupId, limit: 1, truncated: true, rows: [{ word: '办公雨伞' }],
      });
      negativeKeywordsReply = { info: { ok: true }, data: { list: [{ word: '别的单元', matchScope: 1, adgroupId: '99' }] } };
      expect(resultCode(await call(negatives, selectedNegativeUnit))).toBe('IDENTITY_MISMATCH');
      negativeKeywordsReply = { info: { ok: true }, data: { list: [] } };
      expect((await call(negatives, selectedNegativeUnit)).structuredContent).toMatchObject({ status: 'empty', reported_rows: 0, rows: [] });
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: null } };
      const beforeMissingNegativeUnit = observed.filter(row => row.endpoint === negativeKeywordsPath).length;
      expect((await call(negatives, selectedNegativeUnit)).structuredContent).toMatchObject({ status: 'not_found', reported_rows: null, rows: [] });
      expect(observed.filter(row => row.endpoint === negativeKeywordsPath)).toHaveLength(beforeMissingNegativeUnit);
      adgroupDetailReply = undefined;
      negativeKeywordsReply = undefined;
      const hourlyTool = 'wxt_get_keyword_hourly_report';
      const hourlyArgs = { campaign_id: detailCampaignId, adgroup_id: detailAdgroupId,
        keyword_id: '9007199254742001', expected_identity: { account_id: account, member_id: '18' } };
      const beforeHourly = observed.length;
      const hourly = await call(hourlyTool, hourlyArgs);
      expect(hourly.structuredContent).toMatchObject({ status: 'results', date: groupToday, scene: 'search', mode: 'realtime',
        campaign_id: detailCampaignId, adgroup_id: detailAdgroupId, keyword_id: hourlyArgs.keyword_id,
        rows: [{ hour: 0, metrics: { clicks: 0 } }, { hour: 9, metrics: { spend: 0, clicks: 8 } }],
      });
      expect(JSON.stringify(hourly)).not.toContain(privateValue);
      const hourlyRequests = () => observed.slice(beforeHourly).filter(row => row.parameters.splitType === 'hour');
      expect(observed.slice(beforeHourly).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([keywordPagePath, '/report/query.json']);
      expect(hourlyRequests()[0]?.parameters).toMatchObject({ bizCode: 'onebpSearch', startTime: groupToday, endTime: groupToday,
        queryDomains: ['date', 'word'], byPage: false, fromRealTime: true, source: 'campaign_detail', effectEqual: '15',
        strategyCampaignIdIn: [detailCampaignId], strategyAdgroupIdIn: [detailAdgroupId],
        strategyBidwordIdIn: [hourlyArgs.keyword_id], bidWordTypeIn: ['word'],
      });
      const laterKeyword = '9007199254742041';
      expect((await call(hourlyTool, { ...hourlyArgs, keyword_id: laterKeyword })).structuredContent)
        .toMatchObject({ status: 'keyword_not_on_page', rows: [] });
      expect(hourlyRequests()).toHaveLength(1);
      expect((await call(hourlyTool, { ...hourlyArgs, keyword_id: laterKeyword, keyword_page_offset: 40 })).structuredContent)
        .toMatchObject({ status: 'results', keyword_id: laterKeyword });
      expect(hourlyRequests()).toHaveLength(2);
      for (const [data, result] of [
        [{ list: [{}] }, 'PAGE_READ_FAILED'],
        [{ list: [{ hourId: 9 }, { hourId: '09' }] }, 'PAGE_READ_FAILED'],
        [{ list: [{ hourId: 9, adgroupId: '99' }] }, 'IDENTITY_MISMATCH'],
        [{ list: [{ hourId: 9, dayId: '2000-01-01' }] }, 'REPORT_FILTER_INVALID'],
        [{ list: [{ hourId: 9, effectEqual: 7 }] }, 'REPORT_FILTER_INVALID'],
      ] as const) {
        keywordHourlyReply = { info: { ok: true }, data };
        expect(resultCode(await call(hourlyTool, hourlyArgs))).toBe(result);
      }
      keywordHourlyReply = { info: { ok: true }, data: { list: [] } };
      expect((await call(hourlyTool, hourlyArgs)).structuredContent).toMatchObject({ status: 'empty', rows: [] });
      keywordHourlyReply = { info: { ok: true }, data: {} };
      expect((await call(hourlyTool, hourlyArgs)).structuredContent).toMatchObject({ status: 'unavailable', rows: [] });
      const trendTopics = 'wxt_list_campaign_trend_topics';
      const trendKeywords = 'wxt_list_campaign_trend_keywords';
      const trendArgs = { campaign_id: detailCampaignId };
      const beforeTrend = observed.length;
      const topics = await call(trendTopics, trendArgs);
      expect(topics.structuredContent).toMatchObject({ status: 'results', start_date: groupToday, end_date: groupToday,
        mode: 'realtime', campaign_id: detailCampaignId, adgroup_id: null, reported_rows: 10, skipped_rows: 1,
        page_size: 10, next_offset: 10, total_count: 11 });
      expect((topics.structuredContent as { rows: unknown[] }).rows[0]).toMatchObject({ topic_name: '雨伞 1',
        theme_tips: '自然触发 [redacted]', metrics: { spend: 0, gmv: 8.5, clicks: 8 } });
      for (const secret of [token, privateValue]) expect(JSON.stringify(topics)).not.toContain(secret);
      expect(observed.slice(beforeTrend).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, campaignDetailPath, '/report/query.json']);
      expect(latestRequest('/report/query.json')?.parameters).toMatchObject({ sourceList: ['theme_campare'], queryDomains: ['account', 'campaign', 'theme'],
        strategyCampaignIdIn: [detailCampaignId], strategyBidwordIdIn: [6], isAutoMatchedIn: [24], fromRealTime: true,
        pageSize: 10, offset: 0, startTime: groupToday, endTime: groupToday, effectEqual: '15' });
      expect((await call(trendTopics, { ...trendArgs, offset: 10 })).isError).toBe(true);
      const trendContinuation = { ...trendArgs, offset: 10, startDate: groupToday, endDate: groupToday, expected_mode: 'realtime',
        expected_identity: hourlyArgs.expected_identity };
      expect((await call(trendTopics, trendContinuation)).structuredContent).toMatchObject({
        status: 'results', offset: 10, page_size: 10, next_offset: null, rows: [{ topic_name: '雨伞 11' }],
      });
      expect(resultCode(await call(trendTopics, { ...trendContinuation, expected_mode: 'settled' }))).toBe('REPORT_FILTER_INVALID');
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: { campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId,
        bizCode: 'onebpSearch', memberId: '18' } } };
      const keywordTrendArgs = { ...trendArgs, adgroup_id: detailAdgroupId, startDate: '2025-10-01' };
      const trendKeywordResult = await call(trendKeywords, keywordTrendArgs);
      expect(trendKeywordResult.structuredContent).toMatchObject({ status: 'results', start_date: '2025-10-01', end_date: '2025-10-01',
        adgroup_id: detailAdgroupId, mode: 'settled', order_by: 'gmv_desc', limit: 10, reported_rows: 3, skipped_rows: 1,
        rows: [{ rank: 1, keyword: '雨伞 1', shielded: true }, { rank: 3, keyword: '雨伞 3', shielded: null }],
      });
      expect(latestRequest('/report/query.json')?.parameters).toMatchObject({ sourceList: ['theme_top_keyword'], queryDomains: ['account', 'campaign', 'word'],
        strategyAdgroupIdIn: [detailAdgroupId], fromRealTime: false, disPlaySystemWord: true, orderField: 'alipayInshopAmt', orderBy: 'desc' });
      campaignTrendReply = { info: { ok: true }, data: { memberId: '999', list: [] } };
      expect(resultCode(await call(trendKeywords, keywordTrendArgs))).toBe('IDENTITY_MISMATCH');
      campaignTrendReply = { info: { ok: true }, data: { list: [{ trendThemeName: '雨伞', fromRealTime: true }] } };
      expect(resultCode(await call(trendKeywords, keywordTrendArgs))).toBe('REPORT_FILTER_INVALID');
      campaignTrendReply = { info: { ok: true }, data: { list: [{ trendThemeName: '短页' }], count: 11 } };
      expect(resultCode(await call(trendTopics, trendArgs))).toBe('PAGE_READ_FAILED');
      campaignTrendReply = { info: { ok: true }, data: { list: [], count: 0 } };
      expect((await call(trendTopics, trendArgs)).structuredContent).toMatchObject({ status: 'empty', total_count: 0, rows: [] });
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: null } };
      const beforeMissingTrend = observed.length;
      expect((await call(trendKeywords, keywordTrendArgs)).structuredContent).toMatchObject({ status: 'not_found', rows: [] });
      expect(observed.slice(beforeMissingTrend).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, adgroupDetailPath]);
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: { campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId,
        bizCode: 'onebpSearch', memberId: '18', material: { materialId: 321, itemId: 654 } } } };
      const sourceUnitArgs = { ...trendArgs, adgroup_id: detailAdgroupId };
      const potentialTool = 'wxt_list_potential_keywords';
      const beforePotential = observed.length;
      const potential = await call(potentialTool, { ...sourceUnitArgs, include_potential_index: true, limit: 1 });
      const keywordDays = (days: number) => new Date(Date.parse(groupToday + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10);
      expect(potential.structuredContent).toMatchObject({ status: 'results', start_date: keywordDays(7), end_date: keywordDays(1),
        reported_rows: 3, skipped_rows: 1, truncated: true, rows: [{ keyword: '潜力雨伞', shielded: false, potential_index: 73.5,
          metrics: { impressions: 12, ctr: 0.5, spend: 0, item_favorites: 2, shop_favorites: 0, favorites_and_carts: 3 } }],
      });
      expect(JSON.stringify(potential)).not.toContain(token);
      const potentialPath = '/potential/bidword/findList.json';
      expect(observed.slice(beforePotential).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, adgroupDetailPath, potentialPath]);
      expect(latestRequest(potentialPath)?.parameters).toMatchObject({ campaignId: detailCampaignId, adgroupId: detailAdgroupId,
        startTime: keywordDays(7), endTime: keywordDays(1), queryFieldIn: expect.arrayContaining(['potentialIndex', 'itemColInshopNum']),
      });
      expect((await call(potentialTool, sourceUnitArgs)).structuredContent).toMatchObject({ rows: [
        { keyword: '潜力雨伞', potential_index: null }, { keyword: '潜力伞套', shielded: true, potential_index: null },
      ] });
      expect(latestRequest(potentialPath)?.parameters.queryFieldIn).not.toContain('potentialIndex');
      expect(resultCode(await call(potentialTool, { ...sourceUnitArgs, endDate: groupToday }))).toBe('REPORT_FILTER_INVALID');
      expect(resultCode(await call(potentialTool, { ...sourceUnitArgs, startDate: keywordDays(91) }))).toBe('REPORT_FILTER_INVALID');
      potentialKeywordReply = { info: { ok: true }, data: { list: [{ originalWord: '错单元', adgroupId: 1 }] } };
      expect(resultCode(await call(potentialTool, sourceUnitArgs))).toBe('IDENTITY_MISMATCH');
      potentialKeywordReply = { info: { ok: true }, data: { list: [] } };
      expect((await call(potentialTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'empty', reported_rows: 0, rows: [] });

      const materialTool = 'wxt_list_custom_creative_materials';
      const creativeTotalTool = 'wxt_get_personalized_creative_summary';
      const eligibilityPath = '/creative/tabCheck.json';
      const materialPath = '/creative/material/report.json';
      const creativeTotalPath = '/creative/material/totalReport.json';
      const beforeMaterials = observed.length;
      const creativeMaterialReport = await call(materialTool, sourceUnitArgs);
      expect(creativeMaterialReport.structuredContent).toMatchObject({ status: 'results', start_date: keywordDays(15), end_date: keywordDays(1),
        reported_rows: 4, skipped_rows: 1, truncated: false, rows: [
          { material_id: '9007199254740993', impressions: 16, ctr: 0.125 }, { material_id: '32', impressions: null, ctr: 0.02 },
          { material_id: '31', impressions: 30, ctr: 0 },
        ],
      });
      expect(JSON.stringify(creativeMaterialReport)).not.toContain(privateValue);
      expect(JSON.stringify(creativeMaterialReport)).not.toContain(String(numericCredential));
      expect(observed.slice(beforeMaterials).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, adgroupDetailPath, eligibilityPath, materialPath]);
      expect(observed.slice(beforeMaterials).find(row => row.endpoint === eligibilityPath)?.parameters)
        .toMatchObject({ adgroupId: detailAdgroupId, itemId: 321, checkType: 'customCreativeTab' });
      expect(latestRequest(materialPath)?.parameters).toMatchObject({ campaignIdIn: [detailCampaignId], adgroupIdIn: [detailAdgroupId],
        orderField: 'ctr', orderBy: 'desc', rptQueryType: 'customerMaterial', rptQuery: { conditionList: [{ isRt: true }] } });
      expect((await call(materialTool, { ...sourceUnitArgs, sort_by: 'impressions', limit: 1 })).structuredContent)
        .toMatchObject({ status: 'results', truncated: true, rows: [{ material_id: '31' }] });
      expect(latestRequest(materialPath)?.parameters.orderField).toBe('pv');
      const beforeCreativeTotal = observed.length;
      expect((await call(creativeTotalTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'results', metrics: {
        impressions: 16, clicks: 2, ctr: 0.125, new_customer_impressions: 4, new_customer_clicks: 0, new_customer_ctr: 0.025,
      } });
      expect(observed.slice(beforeCreativeTotal).find(row => row.endpoint === eligibilityPath)?.parameters.checkType).toBe('personalizedAigcTab');
      expect(latestRequest(creativeTotalPath)?.parameters)
        .toMatchObject({ rptQueryType: 'personalizedAigcQuery', startTime: keywordDays(15), endTime: keywordDays(1) });
      const materialContentTool = 'wxt_get_creative_material_content';
      const materialInterestTool = 'wxt_get_creative_material_interest_words';
      const contentPath = '/creative/material/contentInsight.json';
      const interestPath = '/creative/material/interestWord.json';
      const selectedMaterial = { ...sourceUnitArgs, material_id: '9007199254740993' };
      const beforeContent = observed.length;
      const materialContent = await call(materialContentTool, selectedMaterial);
      expect(materialContent.structuredContent).toMatchObject({ status: 'results', material_id: selectedMaterial.material_id,
        summary: '伞面收纳 [redacted]', details: [{ label: '构图', description: '折叠尺寸' }],
      });
      for (const secret of [token, privateValue]) expect(JSON.stringify(materialContent)).not.toContain(secret);
      expect(observed.slice(beforeContent).filter(row => row.endpoint !== '/member/checkAccess.json').map(row => row.endpoint))
        .toEqual([campaignDetailPath, campaignDetailPath, adgroupDetailPath, eligibilityPath, materialPath, contentPath]);
      expect(latestRequest(contentPath)?.parameters).toMatchObject({ itemId: 321, materialId: selectedMaterial.material_id });
      const nativeMaterialOwner = adgroupDetailReply;
      adgroupDetailReply = { info: { ok: true }, data: { adgroup: { campaignIdStr: detailCampaignId, adgroupIdStr: detailAdgroupId,
        bizCode: 'onebpSearch', memberId: '18', material: { itemId: 321 } } } };
      const beforeWithoutNativeItemId = observed.length;
      expect((await call(materialContentTool, selectedMaterial)).structuredContent).toMatchObject({ status: 'unavailable', details: null });
      expect((await call(creativeTotalTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'unavailable', metrics: null });
      expect(observed.slice(beforeWithoutNativeItemId).some(row => [contentPath, creativeTotalPath].includes(row.endpoint))).toBe(false);
      adgroupDetailReply = nativeMaterialOwner;
      const interest = await call(materialInterestTool, selectedMaterial);
      expect(interest.structuredContent).toMatchObject({ status: 'results', scene: 'search',
        top: [{ keyword: '折叠雨伞', ctr: 0.125 }], bottom: [{ keyword: '长柄伞', ctr: 0 }],
      });
      expect(latestRequest(interestPath)?.parameters).toMatchObject({ adgroupId: detailAdgroupId, materialId: selectedMaterial.material_id });
      expect((await call(materialInterestTool, { ...selectedMaterial, scene: 'display' })).isError).toBe(true);
      materialContentReply = { info: { ok: true }, data: { materialId: '31', summary: '归属错误' } };
      expect(resultCode(await call(materialContentTool, selectedMaterial))).toBe('IDENTITY_MISMATCH');
      materialInterestReply = { info: { ok: true }, data: { top: [], bottom: [] } };
      expect((await call(materialInterestTool, selectedMaterial)).structuredContent).toMatchObject({ status: 'empty', top: [], bottom: [] });
      materialInterestReply = { info: { ok: true }, data: { top: { count: 0 }, bottom: [] } };
      expect(resultCode(await call(materialInterestTool, selectedMaterial))).toBe('PAGE_READ_FAILED');
      materialContentReply = { info: { ok: true }, data: {} };
      expect((await call(materialContentTool, selectedMaterial)).structuredContent)
        .toMatchObject({ status: 'empty', summary: null, details: null });
      materialContentReply = { info: { ok: true }, data: { summary: `伞面收纳 ${token}`, insightDetails: [
        { insightLabel: '构图', insightDescription: '折叠尺寸' },
      ] } };
      creativeMaterialReply = { info: { ok: true }, data: { materialList: [{ materialId: '31' }] } };
      const beforeMissingMaterial = observed.length;
      expect((await call(materialContentTool, selectedMaterial)).structuredContent)
        .toMatchObject({ status: 'material_not_on_report', summary: null, details: null });
      expect(observed.slice(beforeMissingMaterial).some(row => [contentPath, interestPath].includes(row.endpoint))).toBe(false);
      personalizedCreativeReply = { info: { ok: true }, data: { adgroupId: '123' } };
      expect(resultCode(await call(creativeTotalTool, sourceUnitArgs))).toBe('IDENTITY_MISMATCH');
      personalizedCreativeReply = { info: { ok: true }, data: {} };
      expect((await call(creativeTotalTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'unavailable', metrics: null });
      creativeMaterialReply = { info: { ok: true }, data: { itemId: 654, materialList: [] } };
      expect(resultCode(await call(materialTool, sourceUnitArgs))).toBe('IDENTITY_MISMATCH');
      creativeMaterialReply = { info: { ok: true }, data: { materialList: [] } };
      expect((await call(materialTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'empty', reported_rows: 0, rows: [] });
      creativeEligibilityReply = { info: { ok: true }, data: { hasCustomCreativeTab: false } };
      const beforeUnavailableTab = observed.length;
      expect((await call(materialTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'not_supported', rows: [] });
      expect((await call(creativeTotalTool, sourceUnitArgs)).structuredContent).toMatchObject({ status: 'unavailable', metrics: null });
      expect(observed.slice(beforeUnavailableTab).some(row => [materialPath, creativeTotalPath].includes(row.endpoint))).toBe(false);
      adgroupDetailReply = undefined;
      const olderAccountFile = path.join(cookieDir, 'other-merchant.json');
      await fs.writeFile(olderAccountFile, JSON.stringify({
        ...JSON.parse(await fs.readFile(path.join(cookieDir, 'fixture-merchant.json'), 'utf8')),
        accountId: 'other-merchant', updatedAt: '2020-01-01T00:00:00Z',
      }));
      expect((await call('wxt_get_scene_summary', args)).isError).not.toBe(true);
      reportState = 'switch-store';
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('IDENTITY_MISMATCH');
      reportState = 'ready';
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('IDENTITY_MISMATCH');
      memberId = 18;
      account = 'other-merchant';
      const reportsBefore = observed.filter(row => row.endpoint === '/report/query.json').length;
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('IDENTITY_MISMATCH');
      expect(observed.filter(row => row.endpoint === '/report/query.json')).toHaveLength(reportsBefore);
      reportState = 'expired';
      expect(resultCode(await call('wxt_get_scene_summary', args))).toBe('AUTH_EXPIRED');
      expect(resultCode(await call(activities, activityArgs))).toBe('AUTH_EXPIRED');
      expect(resultCode(await call(crowdBindings, campaignBindingArgs))).toBe('AUTH_EXPIRED');
      expect(jsonContent(await call("check_login_status", fixtureCheckArgs({ platform: 'wxt' }))))
        .toEqual([{ platform: 'wxt', status: 'EXPIRED', code: 'AUTH_EXPIRED', action: expect.any(String) }]);
      expect(fixtureErrors).toEqual([]);
    } finally {
      await mcp.close();
      await browser.Target.setAutoAttach({ autoAttach: false, waitForDebuggerOnStart: false, flatten: true });
      for (const client of fixturePages.values()) await client.close().catch(() => {});
      await browser.close();
      await page.close();
      await CDP.Close({ port, id: target.id });
    }
  // Hundreds of MCP calls each bootstrap and dispose a native request document.
  // Per-request deadlines remain unchanged.
  }, 600_000);

  it('工作页沿用来源浏览器会话并校验店铺，普通失败关闭任务页，验证页保留续接', async () => {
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
        const waitForIds = async (expected: string[]) => {
          const deadline = Date.now() + 5_000;
          let ids = await getIds();
          while (JSON.stringify(ids) !== JSON.stringify(expected) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 50));
            ids = await getIds();
          }
          return ids;
        };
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
        await expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/redirect-login', origin),
        }, read)).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
        expect(await getIds()).toEqual(initialIds);
        await expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/redirect-verification', origin),
        }, read)).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
        const verificationIds = await getIds();
        expect(verificationIds).toHaveLength(initialIds.length + 1);
        const verificationId = verificationIds.find(id => !initialIds.includes(id));
        if (!verificationId) throw new Error('Verification tab was not preserved');
        await browser.Target.closeTarget({ targetId: verificationId });
        expect(await waitForIds(initialIds)).toEqual(initialIds);
        const started = new Promise<void>(resolve => { workStarted = resolve; });
        const interrupted = expect(readAuthorizedPage(definition, {
          ...selection, workUrl: new URL('/close-before-load', origin),
        }, read)).rejects.toMatchObject({ code: 'PAGE_CHANGED' });
        await started;
        const workId = (await getIds()).find(id => !initialIds.includes(id));
        if (!workId) throw new Error('Work tab did not open');
        await browser.Target.closeTarget({ targetId: workId });
        await interrupted;
        expect(await waitForIds(initialIds)).toEqual(initialIds);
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

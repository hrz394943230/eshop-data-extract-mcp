/**
 * DMP 报表查询 CDP 代理
 *
 * 报表端点 /dataplatform/dataset/report/query.json 必须在浏览器上下文中执行
 * （需要完整 session cookie + credentials），服务端直连会返回"系统异常"。
 *
 * 实现方式：通过 CDP Runtime.evaluate 在 DMP 标签页中执行 fetch。
 */

import CDP from 'chrome-remote-interface';
import http from 'node:http';
import { CDP_PORT } from '../../config.js';
import { loadCookieSnapshot } from '../../cookie/manager.js';

interface CdpPage {
  id: string;
  url: string;
  type: string;
  webSocketDebuggerUrl: string;
}

function listPages(): Promise<CdpPage[]> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port: CDP_PORT, path: '/json' }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

function getBrowserVersion(): Promise<{ webSocketDebuggerUrl: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port: CDP_PORT, path: '/json/version' }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

/**
 * 获取或创建 DMP 标签页的 WebSocket 地址
 */
async function ensureDmpTab(): Promise<string> {
  let pages = await listPages();
  let page = pages.find(
    (p) => p.type === 'page' && /dmp\.(taobao|alimama)\.com/.test(p.url || ''),
  );

  if (!page) {
    // 主动创建 DMP tab
    const version = await getBrowserVersion();
    const browserWs = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((r) => browserWs.addEventListener('open', r));

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        try { browserWs.close(); } catch {}
        reject(new Error('createTarget timeout'));
      }, 5000);
      browserWs.addEventListener('message', (evt) => {
        const msg = JSON.parse(evt.data as string);
        if (msg.id === 1) {
          clearTimeout(timer);
          try { browserWs.close(); } catch {}
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve();
        }
      });
      browserWs.send(
        JSON.stringify({
          id: 1,
          method: 'Target.createTarget',
          params: { url: 'https://dmp.taobao.com/index_new.html' },
        }),
      );
    });

    // 等待页面加载（登录态检查 + JS 注入）
    await new Promise((r) => setTimeout(r, 7000));

    pages = await listPages();
    page = pages.find(
      (p) => p.type === 'page' && /dmp\.(taobao|alimama)\.com/.test(p.url || ''),
    );
    if (!page) {
      throw new Error(
        'CDP_REPORT_PROXY: DMP tab 创建后找不到（可能被重定向到登录页，请先运行 alimama_login）',
      );
    }
  }

  return page.webSocketDebuggerUrl;
}

/**
 * 通过 CDP 在浏览器中执行 GET fetch
 */
export async function cdpGet<T>(url: string): Promise<T> {
  const wsUrl = await ensureDmpTab();
  const client = await CDP({ target: wsUrl });

  try {
    const { Runtime } = client;

    const { result } = await Runtime.evaluate({
      expression: `(async()=>{try{const r=await fetch("${url}",{method:'GET',headers:{'X-Requested-With':'XMLHttpRequest'},credentials:'include'});const j=await r.json();return JSON.stringify(j)}catch(e){return JSON.stringify({error:e.message})}})()`,
      returnByValue: true,
      awaitPromise: true,
    });

    const parsed = JSON.parse(result.value);
    if (parsed.error) {
      throw new Error(`CDP fetch error: ${parsed.error}`);
    }
    if (parsed.info?.ok === false) {
      throw new Error(
        `DMP API error: ${parsed.info.message || parsed.info.code || 'unknown'} (CDP proxy)`,
      );
    }
    return parsed.data as T;
  } finally {
    await client.close();
  }
}

/**
 * 通过 CDP 在浏览器中执行 POST fetch
 */
export async function cdpPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const wsUrl = await ensureDmpTab();
  const client = await CDP({ target: wsUrl });

  try {
    const { Runtime } = client;
    const bodyB64 = Buffer.from(JSON.stringify(body)).toString('base64');

    const { result } = await Runtime.evaluate({
      expression: `(async()=>{try{const r=await fetch("${url}",{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:atob("${bodyB64}"),credentials:'include'});const j=await r.json();return JSON.stringify(j)}catch(e){return JSON.stringify({error:e.message})}})()`,
      returnByValue: true,
      awaitPromise: true,
    });

    const parsed = JSON.parse(result.value);
    if (parsed.error) {
      throw new Error(`CDP fetch error: ${parsed.error}`);
    }
    if (parsed.info?.ok === false) {
      throw new Error(
        `DMP API error: ${parsed.info.message || parsed.info.code || 'unknown'} (CDP proxy)`,
      );
    }
    return parsed.data as T;
  } finally {
    await client.close();
  }
}

function encodeForEval(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64');
}

interface DmpBrowserAuth {
  csrfId: string;
  tbToken: string;
  login?: unknown;
  error?: string;
}

async function readDmpBrowserAuth(Runtime: CDP.Client['Runtime']): Promise<DmpBrowserAuth> {
  const { result } = await Runtime.evaluate({
    expression: `(async()=>{try{
      const cookie=decodeURIComponent(document.cookie||'');
      const tokenMatch=cookie.match(/(?:^|;\\s*)_tb_token_=([^;]+)/);
      const tbToken=tokenMatch?tokenMatch[1]:'';
      const loginUrl=new URL('https://dmp.taobao.com/api_2/login/loginuserinfo');
      loginUrl.searchParams.set('bizCode','dmp');
      if(tbToken) loginUrl.searchParams.set('_tb_token_',tbToken);
      const loginRes=await fetch(loginUrl.toString(),{
        method:'GET',
        headers:{'X-Requested-With':'XMLHttpRequest'},
        credentials:'include'
      });
      const loginJson=await loginRes.json();
      return JSON.stringify({
        csrfId:(loginJson&&loginJson.data&&loginJson.data.csrfId)||'',
        tbToken,
        login:loginJson
      });
    }catch(e){return JSON.stringify({csrfId:'',tbToken:'',error:e&&e.message?e.message:String(e)})}})()`,
    returnByValue: true,
    awaitPromise: true,
  });
  return JSON.parse(result.value || '{}') as DmpBrowserAuth;
}

async function injectCookieSnapshot(Network: CDP.Client['Network']): Promise<string> {
  const cookie = await loadCookieSnapshot('dmp');
  for (const c of cookie?.cookies ?? []) {
    const domains = new Set<string>([c.domain || '.taobao.com']);
    if ((c.domain || '').includes('taobao')) {
      domains.add('.taobao.com');
      domains.add('dmp.taobao.com');
      domains.add('dmp.advgateway.taobao.com');
      domains.add('.alimama.com');
      domains.add('.alibaba.com');
    }
    for (const domain of domains) {
      await Network.setCookie({
        name: c.name,
        value: c.value,
        domain,
        path: c.path || '/',
        secure: true,
        httpOnly: false,
        sameSite: 'None',
        expires: c.expires > 0 ? c.expires : Math.floor(Date.now() / 1000) + 86400 * 30,
      });
    }
  }
  return cookie?.tokens?.tbToken ?? '';
}

function dmpAuthError(auth: DmpBrowserAuth): string {
  const login = auth.login as { info?: { message?: string; code?: string | number } } | undefined;
  const message = login?.info?.message || login?.info?.code || auth.error || 'missing csrfId';
  return `DMP loginuserinfo: ${message}`;
}

async function cdpDmpFetch<T>(opts: {
  base: string;
  path: string;
  method: 'GET' | 'POST';
  params?: Record<string, string | number | undefined>;
  body?: Record<string, unknown>;
}): Promise<T> {
  const wsUrl = await ensureDmpTab();
  const client = await CDP({ target: wsUrl });

  try {
    const { Network, Runtime } = client;
    await Network.enable();

    let auth = await readDmpBrowserAuth(Runtime);
    if (!auth.csrfId) {
      const tbTokenHint = await injectCookieSnapshot(Network);
      auth = await readDmpBrowserAuth(Runtime);
      if (!auth.tbToken && tbTokenHint) auth.tbToken = tbTokenHint;
    }
    if (!auth.csrfId) {
      throw new Error(`CDP fetch error: ${dmpAuthError(auth)}，请在 9222 CDP Chrome 中重新登录 DMP`);
    }

    const payload = encodeForEval({ ...opts, auth: { csrfId: auth.csrfId, tbToken: auth.tbToken } });

    const { result } = await Runtime.evaluate({
      expression: `(async()=>{try{
        const opts=JSON.parse(atob("${payload}"));
        const url=new URL(opts.base+opts.path);
        url.searchParams.set('bizCode','dmp');
        if(opts.auth.tbToken) url.searchParams.set('_tb_token_',opts.auth.tbToken);
        url.searchParams.set('_csrf',opts.auth.csrfId);
        url.searchParams.set('csrfId',opts.auth.csrfId);
        for(const [k,v] of Object.entries(opts.params||{})){
          if(v!==undefined&&v!==null&&v!=='') url.searchParams.set(k,String(v));
        }
        const fetchOpts={
          method:opts.method,
          headers:{'X-Requested-With':'XMLHttpRequest','Content-Type':'application/json'},
          credentials:'include'
        };
        if(opts.method==='POST') fetchOpts.body=JSON.stringify(opts.body||{});
        const res=await fetch(url.toString(),fetchOpts);
        const text=await res.text();
        let json;
        try{json=JSON.parse(text)}catch(e){return JSON.stringify({error:'Non-JSON response',status:res.status,body:text.slice(0,500),url:url.toString()})}
        return JSON.stringify({status:res.status,ok:res.ok,json,url:url.toString()});
      }catch(e){return JSON.stringify({error:e&&e.message?e.message:String(e)})}})()`,
      returnByValue: true,
      awaitPromise: true,
    });

    const parsed = JSON.parse(result.value);
    if (parsed.error) {
      throw new Error(`CDP fetch error: ${parsed.error}`);
    }
    if (!parsed.ok) {
      throw new Error(`CDP HTTP ${parsed.status || 'unknown'} (${opts.path})`);
    }
    if (parsed.json?.info?.ok === false) {
      throw new Error(
        `DMP API error: ${parsed.json.info.message || parsed.json.info.code || 'unknown'} (${opts.path})`,
      );
    }
    return parsed.json?.data as T;
  } finally {
    await client.close();
  }
}

export async function cdpDmpGet<T>(
  base: string,
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  return cdpDmpFetch<T>({ base, path, method: 'GET', params });
}

export async function cdpDmpPost<T>(
  base: string,
  path: string,
  body: Record<string, unknown>,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  return cdpDmpFetch<T>({ base, path, method: 'POST', params, body });
}

/**
 * 检查 CDP 是否可用
 */
export async function isCdpReportProxyAvailable(): Promise<boolean> {
  try {
    await listPages();
    return true;
  } catch {
    return false;
  }
}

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

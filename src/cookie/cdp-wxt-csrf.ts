import CDP from 'chrome-remote-interface';
import { READ_ONLY_WORLD_NAME } from '../cdp/page-world.js';
import { CDP_PORT } from '../config.js';
import { connectBrowserTarget } from './cdp-browser.js';
import { API_BASE } from '../wxt/config.js';

function csrfFromUrl(value: string, origin: string): string {
  try {
    const url = new URL(value);
    if (url.origin !== origin || url.username || url.password) return '';
    const query = url.hash.split('?')[1] ?? url.hash.slice(1);
    const csrf = url.searchParams.get('csrfId') ?? new URLSearchParams(query).get('csrfId');
    return csrf && csrf.length <= 512 ? csrf : '';
  } catch {
    return '';
  }
}

/** Document-local observer; resource buffer eviction must not discard the active token.
 * Report callers run this in the shared isolated world and still verify account identity.
 * Chrome destroys this state on document navigation (including reload).
 */
export const wxtCsrfExpression = `(() => {
  const origin = ${JSON.stringify(API_BASE)};
  if (location.origin !== origin) return '';
  const parse = (${csrfFromUrl.toString()});
  const key = '__eshopWxtCsrf';
  let state = globalThis[key];
  if (!state) {
    state = { token: parse(location.href, origin), time: -1 };
    const consume = entries => {
      for (const entry of entries) {
        const token = parse(entry.name, origin);
        if (token && entry.startTime >= state.time) {
          state.token = token;
          state.time = entry.startTime;
        }
      }
    };
    state.consume = consume;
    state.observer = new PerformanceObserver(list => consume(list.getEntries()));
    state.observer.observe({ type: 'resource', buffered: true });
    globalThis[key] = state;
  }
  state.consume(performance.getEntriesByType('resource'));
  state.consume(state.observer.takeRecords());
  // The current document URL remains an authoritative source after cache invalidation.
  return state.token || parse(location.href, origin);
})()`;

/** Event-driven bootstrap wait: a newly opened native app may publish CSRF only
 * after its first resource request. No report request is sent until it is ready.
 */
export function wxtCsrfReadyExpression(timeoutMs: number): string {
  return `new Promise(resolve => {
    const read = () => (${wxtCsrfExpression});
    if (read()) { resolve(true); return; }
    const signal = typeof readSignal === 'undefined' ? undefined : readSignal;
    if (signal?.aborted) { resolve(false); return; }
    let timer;
    const stop = () => finish(false);
    const finish = ready => { clearTimeout(timer); observer.disconnect(); removeEventListener('hashchange', check);
      signal?.removeEventListener('abort', stop); resolve(ready); };
    const check = () => { if (read()) finish(true); };
    const observer = new PerformanceObserver(check);
    observer.observe({ type: 'resource', buffered: true });
    addEventListener('hashchange', check);
    signal?.addEventListener('abort', stop, { once: true });
    timer = setTimeout(() => finish(false), ${Math.max(1, Math.floor(timeoutMs))});
    check();
  })`;
}

/**
 * WXT 专用：从浏览器标签页 URL 或 performance entries 中提取 csrfId。
 * WXT 的 csrfId 不在 cookie 中，而是嵌入在页面 URL query 参数里。
 */
export async function extractWxtCsrfFromPage(targetId?: string): Promise<string> {
  const client = await connectBrowserTarget();
  try {
    const { Target } = client;
    const { targetInfos } = await Target.getTargets();
    const pages = targetInfos.filter(target => target.type === 'page' && (targetId === undefined || target.targetId === targetId));
    let csrfId = '';

    // 方法1：从标签页 URL query 或 hash 中提取
    for (const t of pages) {
      csrfId = csrfFromUrl(t.url, API_BASE);
      if (csrfId) break;
    }

    // 方法2：从页面 performance entries 中提取（已有 API 请求的 URL 含 csrfId）
    if (!csrfId) {
      try {
        const aliTarget = pages.find(t => {
          if (!t.url.startsWith(`${API_BASE}/`)) return false;
          return ['/', '/index.html'].includes(new URL(t.url).pathname);
        });
        if (aliTarget) {
          const pageClient = await CDP({
            port: CDP_PORT,
            target: aliTarget.targetId,
          });
          try {
            const { Runtime, Page } = pageClient;
            const { frameTree } = await Page.getFrameTree();
            const { executionContextId } = await Page.createIsolatedWorld({
              frameId: frameTree.frame.id, worldName: READ_ONLY_WORLD_NAME,
            });
            const evalResult = await Runtime.evaluate({
              expression: wxtCsrfExpression,
              contextId: executionContextId,
              returnByValue: true,
            });
            if (evalResult.result?.value) {
              csrfId = String(evalResult.result.value);
            }
          } finally {
            await pageClient.close();
          }
        }
      } catch {
        // ignore
      }
    }

    return csrfId;
  } finally {
    await client.close();
  }
}

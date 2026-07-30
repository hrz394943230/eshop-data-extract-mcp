import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';
import { connectBrowserTarget } from './cdp-browser.js';

/**
 * WXT 专用：从浏览器标签页 URL 或 performance entries 中提取 csrfId。
 * WXT 的 csrfId 不在 cookie 中，而是嵌入在页面 URL query 参数里。
 */
export async function extractWxtCsrfFromPage(): Promise<string> {
  const client = await connectBrowserTarget();
  try {
    const { Target } = client;
    const targets = await Target.getTargets();
    let csrfId = '';

    // 方法1：从标签页 URL query 或 hash 中提取
    for (const t of targets.targetInfos) {
      if (t.url && t.url.includes('one.alimama.com') && t.url.includes('csrfId')) {
        const match = t.url.match(/csrfId=([^&]+)/);
        if (match) {
          csrfId = match[1];
          break;
        }
      }
    }

    // 方法2：从页面 performance entries 中提取（已有 API 请求的 URL 含 csrfId）
    if (!csrfId) {
      try {
        const aliTarget = targets.targetInfos.find(
          (t: any) => t.type === 'page' && t.url?.includes('one.alimama.com') && !t.url.includes('login'),
        );
        if (aliTarget) {
          const pageClient = await CDP({
            port: CDP_PORT,
            target: (aliTarget as any).targetId ?? (aliTarget as any).id,
          });
          try {
            const { Runtime } = pageClient;
            const evalResult = await Runtime.evaluate({
              expression: `
                (function() {
                  var entries = performance.getEntriesByType('resource');
                  for (var i = 0; i < entries.length; i++) {
                    var m = entries[i].name.match(/csrfId=([^&]+)/);
                    if (m) return m[1];
                  }
                  return '';
                })()
              `,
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

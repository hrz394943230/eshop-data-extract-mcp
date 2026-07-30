import CDP from 'chrome-remote-interface';
import { CDP_PORT } from '../config.js';

async function getBrowserWebSocketUrl(): Promise<string> {
  const version = await CDP.Version({ port: CDP_PORT });
  if (!version.webSocketDebuggerUrl) {
    throw new Error(`CDP 端口 ${CDP_PORT} 未提供 Browser WebSocket URL`);
  }
  return version.webSocketDebuggerUrl;
}

/** Browser-level CDP 健康检查，不依赖任何已打开的页面 Target。 */
export async function isCdpAvailable(): Promise<boolean> {
  try {
    await getBrowserWebSocketUrl();
    return true;
  } catch {
    return false;
  }
}

/** 连接 Browser Target，用于 Target/Browser/Storage 等浏览器级协议。 */
export async function connectBrowserTarget(): Promise<CDP.Client> {
  const webSocketDebuggerUrl = await getBrowserWebSocketUrl();
  return CDP({ target: webSocketDebuggerUrl });
}

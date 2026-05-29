/**
 * 淘宝 C 端 4 工具的 backend 选择。
 *
 * 环境变量 TAOBAO_BACKEND:
 *   - 'mtop'           → Node 侧 mtop 签名直连
 *   - 其他值 / 未设置   → 经 Chrome 9222 页面内 window.lib.mtop（默认）
 *
 * 进程启动时读一次；MCP 是 stdio 每次新连接新进程，想切后端重启即可。
 */

export type TaobaoBackend = 'mtop' | 'cdp';

export function resolveTaobaoBackend(): TaobaoBackend {
  return process.env.TAOBAO_BACKEND === 'mtop' ? 'mtop' : 'cdp';
}

export const TAOBAO_BACKEND: TaobaoBackend = resolveTaobaoBackend();

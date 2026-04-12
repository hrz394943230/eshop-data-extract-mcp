import { refreshCookie, type RefreshResult } from '../wxt/index.js';

export async function wxtRefreshCookieTool(): Promise<RefreshResult> {
  return await refreshCookie();
}

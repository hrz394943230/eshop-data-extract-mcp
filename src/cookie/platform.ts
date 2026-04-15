import type { CookieEntry } from './types.js';

export interface PlatformDef {
  /** 平台标识，用于存储目录名和日志 */
  id: string;

  /** CDP 提取 cookie 时的目标 URL 列表 */
  cookieUrls: string[];

  /**
   * 登录后需要访问的页面（触发该平台特有 cookie 种植）。
   * null 表示不需要额外访问（如 WXT 登录入口本身就在 one.alimama.com）。
   */
  seedUrl: string | null;

  /** 从提取到的 cookie Map 中解析 CSRF token */
  extractCsrf(cookies: Map<string, CookieEntry>): string;

  /** 从提取到的 cookie Map 中解析额外 token（如 _tb_token_） */
  extractTokens(cookies: Map<string, CookieEntry>): Record<string, string>;

  /**
   * 验证 cookie 是否有效。
   * 返回 { valid, accountId? } — 验证通过时提供 accountId。
   */
  checkAccess(
    cookieString: string,
    csrf: string,
    tokens: Record<string, string>,
  ): Promise<{ valid: boolean; accountId?: string }>;
}

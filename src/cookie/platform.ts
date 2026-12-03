import type { BrowserCookieSnapshot, CookieEntry, StoredCookie } from './types.js';
import type { PageDefinition, PageIdentity } from '../cdp/page-session.js';

export interface PlatformAccessContext {
  stored?: StoredCookie;
  tabId?: string;
  candidate?: BrowserCookieSnapshot;
}

export interface PlatformDef {
  /** 平台标识，用于存储目录名和日志 */
  id: string;

  /** Official landing page used to establish a session in the existing browser profile. */
  loginEntry?: { group: 'douyin' | 'taobao_tmall'; url: string };

  /** Fixed official pages used only as API execution contexts, never as report data. */
  apiEntryUrls?: readonly string[];
  /** Bind a native execution route to an already verified business identity. */
  /** Resolve a trusted native entry; the selected pathname remains fixed during execution. */
  apiEntryForIdentity?: (entry: URL, identity: PageIdentity) => URL | Promise<URL>;

  /** 独立商家后台使用已打开的核验页面登记会话。 */
  merchantPage?: PageDefinition;
  merchantRequestUrls?: readonly string[] | ((page: URL) => readonly string[]);
  /** Remember the platform's verified scope when a registered session must retain that role. */
  merchantPersistAuthorizationScope?: boolean;
  /** Platform cookies with public account identifiers, used only when checking identity output. */
  merchantIdentityCookieNames?: readonly string[];
  /** Platform-specific credential names excluded from verified identity output. */
  merchantCredentialFields?: readonly string[];
  /** Additional Cookie paths for report URLs whose concrete paths depend on a selected row. */
  merchantScopedCookiePaths?: readonly { origin: string; path: RegExp }[];

  /** 阿里妈妈后台使用既有页面会话进行无交互选择与刷新。 */
  getReportPage?: () => Promise<PageDefinition>;

  /** CDP 提取 cookie 时的目标 URL 列表 */
  cookieUrls: string[];

  /**
   * 登录后需要访问的页面（触发该平台特有 cookie 种植）。
   * null 表示不需要额外访问（如 WXT 登录入口本身就在 one.alimama.com）。
   */
  seedUrl: string | null;

  /**
   * 交互式刷新时允许打开的页面。
   * 不设置时沿用 seedUrl；null 表示刷新时不打开额外页面。
   */
  interactiveRefreshUrl?: string | null;

  /** 是否允许在不打开页面的情况下，从现有 CDP cookie jar 静默刷新。 */
  silentRefreshAllowed?: boolean;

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
    context?: PlatformAccessContext,
  ): Promise<{ valid: boolean; accountId?: string; storeId?: string; checkedSnapshot?: BrowserCookieSnapshot }>;
}

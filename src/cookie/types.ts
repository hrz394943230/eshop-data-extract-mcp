// --- Cookie storage types (platform-agnostic) ---

export interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
}

export interface StoredCookie {
  platformId: string;
  accountId: string;
  authSource?: 'alimama_login' | 'tb_login';
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
  cookies: CookieEntry[];
  updatedAt: string;
}

/**
 * 兼容旧格式 cookie 文件（缺少 platformId / tokens 字段）。
 * 读取时调用，确保返回完整的 StoredCookie。
 */
export function hydrateLegacyCookie(raw: Record<string, unknown>): StoredCookie {
  return {
    platformId: (raw.platformId as string) ?? 'wxt',
    accountId: raw.accountId as string,
    authSource: raw.authSource as 'alimama_login' | 'tb_login' | undefined,
    cookieString: raw.cookieString as string,
    csrfId: raw.csrfId as string,
    tokens: (raw.tokens as Record<string, string>) ?? {},
    cookies: raw.cookies as CookieEntry[],
    updatedAt: raw.updatedAt as string,
  };
}

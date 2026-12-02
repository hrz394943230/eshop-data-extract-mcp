// --- Cookie storage types (platform-agnostic) ---

export const storedAccountIdPattern = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u;

export interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
}

export interface BrowserCookieSnapshot {
  cookies: CookieEntry[];
  cookieString: string;
  csrfId: string;
  tokens: Record<string, string>;
}

export function cookieScopeSignature(cookies: readonly CookieEntry[]): string {
  return JSON.stringify(cookies.map(({ name, value, domain, path }) => JSON.stringify([name, value, domain, path])).sort());
}

export interface StoredCookie extends BrowserCookieSnapshot {
  platformId: string;
  accountId: string;
  masterAccountId?: string;
  businessId?: string;
  authSource?: 'alimama_login' | 'tb_login' | 'merchant_platform_login';
  storeId?: string;
  brandId?: string;
  authorizationScope?: string;
  pageOrigin?: string;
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
    ...(typeof raw.masterAccountId === 'string' && { masterAccountId: raw.masterAccountId }),
    ...(typeof raw.businessId === 'string' && { businessId: raw.businessId }),
    authSource: raw.authSource as StoredCookie['authSource'],
    ...(typeof raw.storeId === 'string' && { storeId: raw.storeId }),
    ...(typeof raw.brandId === 'string' && { brandId: raw.brandId }),
    ...(typeof raw.authorizationScope === 'string' && { authorizationScope: raw.authorizationScope }),
    ...(typeof raw.pageOrigin === 'string' && { pageOrigin: raw.pageOrigin }),
    cookieString: raw.cookieString as string,
    csrfId: raw.csrfId as string,
    tokens: (raw.tokens as Record<string, string>) ?? {},
    cookies: raw.cookies as CookieEntry[],
    updatedAt: raw.updatedAt as string,
  };
}

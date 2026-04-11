import fs from 'node:fs/promises';
import { cookieDir, cookiePath, ensureDir } from '../storage/paths.js';
import { isCdpAvailable, extractCookiesViaCdp } from './cdp.js';
import { checkAccess } from '../api/client.js';
import type { StoredCookie } from '../api/types.js';

export async function saveCookie(data: StoredCookie): Promise<void> {
  await ensureDir(cookieDir());
  await fs.writeFile(cookiePath(data.accountId), JSON.stringify(data, null, 2));
}

export async function loadLatestCookie(): Promise<StoredCookie | null> {
  try {
    const dir = cookieDir();
    const files = await fs.readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    if (jsonFiles.length === 0) return null;

    let latest: StoredCookie | null = null;
    let latestTime = 0;

    for (const file of jsonFiles) {
      const content = await fs.readFile(`${dir}/${file}`, 'utf-8');
      const data = JSON.parse(content) as StoredCookie;
      const time = new Date(data.updatedAt).getTime();
      if (time > latestTime) {
        latestTime = time;
        latest = data;
      }
    }

    return latest;
  } catch {
    return null;
  }
}

export async function getValidCookie(): Promise<StoredCookie> {
  const stored = await loadLatestCookie();

  if (stored) {
    try {
      const res = await checkAccess(stored.cookieString, stored.csrfId);
      if (res.info?.ok) return stored;
    } catch {
      // cookie invalid, try refresh
    }

    // Try CDP refresh
    if (await isCdpAvailable()) {
      const refreshed = await refreshCookieViaCdp(stored.accountId);
      if (refreshed) return refreshed;
    }
  }

  throw new Error('COOKIE_EXPIRED: 请使用 login tool 登录阿里妈妈');
}

export async function refreshCookieViaCdp(
  existingAccountId?: string,
): Promise<StoredCookie | null> {
  if (!(await isCdpAvailable())) return null;

  try {
    const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();
    if (!csrfId) return null;

    const res = await checkAccess(cookieString, csrfId);
    if (!res.info?.ok) return null;

    const accountId =
      existingAccountId || res.data?.meta?.nickName || String(res.data?.meta?.memberId || '') || 'default';
    const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

    const stored: StoredCookie = {
      accountId,
      cookieString,
      csrfId: finalCsrfId,
      cookies,
      updatedAt: new Date().toISOString(),
    };

    await saveCookie(stored);
    return stored;
  } catch {
    return null;
  }
}

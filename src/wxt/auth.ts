import {
  getValidCookie,
  refreshCookieViaCdp,
} from '../cookie/manager.js';
import type { StoredCookie } from '../cookie/types.js';
import { isAuthHttpError } from './api/client.js';

export async function getValidWxtCookie(): Promise<StoredCookie> {
  return getValidCookie('wxt', { refresh: 'silent' });
}

export async function runWithWxtCookieRefresh<T>(
  cookie: StoredCookie,
  operation: (cookie: StoredCookie) => Promise<T>,
): Promise<T> {
  try {
    return await operation(cookie);
  } catch (err) {
    if (!isAuthHttpError(err)) throw err;

    const refreshed = await refreshCookieViaCdp('wxt', {
      mode: 'silent',
      existingAccountId: cookie.accountId,
    });
    if (!refreshed) throw err;

    return operation(refreshed);
  }
}

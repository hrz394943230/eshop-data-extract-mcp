import { isCdpAvailable } from '../../cookie/cdp.js';
import { fetchDmpPage } from './cdp-session.js';

export function cdpDmpGet<T>(
  base: string,
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  return fetchDmpPage<T>({ base, path, method: 'GET', params });
}

export function cdpDmpPost<T>(
  base: string,
  path: string,
  body: Record<string, unknown>,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  return fetchDmpPage<T>({ base, path, method: 'POST', params, body });
}

export const isCdpReportProxyAvailable = isCdpAvailable;

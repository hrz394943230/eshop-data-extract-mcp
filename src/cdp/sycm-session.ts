import { nativeClientReadyExpression } from './native-client.js';
import { CdpPageError } from './page-errors.js';
import { evaluateUntilVerification, type PageDefinition, type PageIdentity, type PageProbe } from './page-session.js';
import { taobaoPageDefinition } from './taobao-page.js';

/** Both native clients load asynchronously in a fresh managed document. */
export const sycmSessionReadyExpression = nativeClientReadyExpression('https://sycm.taobao.com',
  "typeof window.globalSycm?.Appoint?.get === 'function' && typeof window.lib?.mtop?.request === 'function'");

/** Server-provided session bootstrap, independent of rendered shop labels or report DOM. */
export const sycmSessionIdentityExpression = `(async () => {
  if (location.origin !== 'https://sycm.taobao.com') return { state: 'unverified' };
  const appoint = window.globalSycm?.Appoint;
  if (typeof appoint?.get !== 'function') return { state: 'unverified' };
  let timer;
  let account;
  try {
    // Appoint.get is the official accessor: it waits for its native bootstrap
    // when needed and returns only the requested fields. Its exported object
    // does not expose identity fields directly.
    account = await Promise.race([
      appoint.get(['loginUserName', 'runAsShopId', 'loginUserId', 'runAsUserId']),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 8000); }),
    ]);
  } finally { clearTimeout(timer); }
  if (location.origin !== 'https://sycm.taobao.com' || window.globalSycm?.Appoint !== appoint) return { state: 'unverified' };
  const meta = window.metaCacheData;
  const exactId = value => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
    const id = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    return /^[1-9]\\d{0,31}$/.test(id) ? id : null;
  };
  const accountId = account?.loginUserName;
  const storeId = exactId(account?.runAsShopId);
  const loginId = exactId(account?.loginUserId);
  const sellerId = exactId(account?.runAsUserId);
  if (typeof accountId !== 'string' || !accountId.trim() || !storeId || !loginId || !sellerId ||
      loginId !== exactId(meta?.loginUserId) || sellerId !== exactId(meta?.runAsUserId)) return { state: 'unverified' };
  return { state: 'ok', accountId, storeId };
})()`;

async function identity(page: PageProbe): Promise<PageIdentity> {
  const value = await page.evaluate(sycmSessionIdentityExpression, 'main') as
    { state?: string; accountId?: string; storeId?: string } | null;
  if (value?.state !== 'ok' || !value.accountId || !value.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { accountId: value.accountId, storeId: value.storeId };
}

export function sycmSessionDefinition(base: PageDefinition): PageDefinition {
  return { ...base, async prepare(page) {
    await base.prepare?.(page);
    if (await evaluateUntilVerification(page, sycmSessionReadyExpression, 'main', 128) !== true) {
      throw new CdpPageError('AUTH_UNVERIFIED');
    }
  }, async identify(page) {
    const before = await identity(page);
    const verified = await taobaoPageDefinition.identify(page);
    const after = await identity(page);
    if (before.accountId !== verified.accountId || before.accountId !== after.accountId || before.storeId !== after.storeId) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    return after;
  } };
}

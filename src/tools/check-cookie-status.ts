import { isPlatformExposed } from '../platform-exposure.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { AlimamaReportSnapshotError, loadCookieSnapshots, loadLatestCookie, loadLatestTaobaoBuyerCookie, getValidCookie } from '../cookie/manager.js';
import { EXPOSED_PLATFORMS, getPlatform } from '../cookie/platform-registry.js';
import { clearPlatformAccessStatus, loadPlatformAccessStatus, recordPlatformPermissionDenied } from '../cookie/platform-status.js';
import type { StoredCookie } from '../cookie/types.js';

export interface CookiePlatformStatus {
  platform: string;
  status: 'VALID' | 'NOT_FOUND' | 'EXPIRED' | 'NEEDS_VERIFICATION' | 'PERMISSION_DENIED' | 'NEEDS_SELECTION' | 'UNVERIFIED' | 'ERROR';
  accountId?: string;
  updatedAt?: string;
  code?: string;
  /** 状态为非 VALID 时的行动建议 */
  action?: string;
}

function loginToolFor(platformId: string): string {
  const group = getPlatform(platformId).loginEntry?.group;
  const system = group ?? (platformId === 'taobao' ? 'taobao' : platformId.startsWith('jd_') ? 'jd' : platformId.startsWith('pdd_') ? 'pdd' : 'xiaohongshu');
  return `login({"platform":"${system}","primary_platform":"${platformId}","platforms":["${platformId}"]})`;
}

async function checkOnePlatform(platformId: string): Promise<CookiePlatformStatus> {
  let stored: StoredCookie | null = null;
  let reportRegistrations: Awaited<ReturnType<typeof loadCookieSnapshots>> | undefined;
  try {
    if (getPlatform(platformId).getReportPage) reportRegistrations = await loadCookieSnapshots(platformId);
    const reportSnapshots = reportRegistrations?.snapshots;
    stored = reportSnapshots ? reportSnapshots[0] ?? null
      : platformId === 'taobao' ? await loadLatestTaobaoBuyerCookie() : await loadLatestCookie(platformId);
    if (!stored) {
      const denied = await loadPlatformAccessStatus(platformId).catch(() => null);
      if (denied) {
        return {
          platform: platformId, status: 'PERMISSION_DENIED', code: 'PERMISSION_DENIED',
          ...(denied.accountId && { accountId: denied.accountId }), updatedAt: denied.updatedAt,
          action: `${new CdpPageError('PERMISSION_DENIED').message}；权限可能已变化，可重新调用 ${loginToolFor(platformId)} 核验`,
        };
      }
      return { platform: platformId, status: 'NOT_FOUND', action: `请调用 ${loginToolFor(platformId)} 登录` };
    }
    const valid = await getValidCookie(platformId, { reportRegistrations });
    await clearPlatformAccessStatus(platformId).catch(() => {});
    return {
      platform: platformId,
      status: 'VALID',
      accountId: valid.accountId,
      updatedAt: valid.updatedAt,
    };
  } catch (error) {
    const knownSnapshot = error instanceof AlimamaReportSnapshotError ? error.snapshot : reportRegistrations ? null : stored;
    const metadata = knownSnapshot ? { accountId: knownSnapshot.accountId, updatedAt: knownSnapshot.updatedAt } : {};
    if (error instanceof CdpPageError) {
      if (error.code === 'PERMISSION_DENIED') {
        await recordPlatformPermissionDenied(platformId, {
          code: error.code, ...(metadata.accountId && { accountId: metadata.accountId }),
        }).catch(() => {});
      }
      return {
        platform: platformId,
        status: error.code === 'AUTH_EXPIRED' ? 'EXPIRED' : error.code === 'SESSION_REQUIRED' ? 'NOT_FOUND' :
          error.code === 'PLATFORM_VERIFICATION' ? 'NEEDS_VERIFICATION' : error.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' :
          ['TAB_REQUIRED', 'ROLE_SELECTION_REQUIRED'].includes(error.code) ? 'NEEDS_SELECTION' :
          ['AUTH_UNVERIFIED', 'IDENTITY_MISMATCH', 'PAGE_UNSUPPORTED'].includes(error.code) ? 'UNVERIFIED' : 'ERROR',
        ...(!getPlatform(platformId).merchantPage && metadata),
        code: error.code,
        action: error.message,
      };
    }
    return {
      platform: platformId,
      status: error instanceof Error && error.message.startsWith('COOKIE_EXPIRED:') ? 'EXPIRED' : 'ERROR',
      ...metadata,
      action: `无法确认会话，请调用 ${loginToolFor(platformId)} 核验`,
    };
  }
}

export async function checkCookieStatusTool(
  { platform }: { platform: string },
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const platformIds =
    platform === 'all'
      ? EXPOSED_PLATFORMS.map((p) => p.id)
      : [platform];

  const results = await checkPlatformStatuses(platformIds);

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(results, null, 2),
      },
    ],
  };
}

export async function checkPlatformStatuses(platformIds: string[]) {
  for (const id of platformIds) {
    if (!isPlatformExposed(id)) throw new Error(`Platform not exposed: ${id}`);
  }
  return Promise.all([...new Set(platformIds)].map(checkOnePlatform));
}

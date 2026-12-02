import { CdpPageError } from '../cdp/page-errors.js';
import { AlimamaReportSnapshotError, loadCookieSnapshots, loadLatestCookie, loadLatestTaobaoBuyerCookie, getValidCookie } from '../cookie/manager.js';
import { PLATFORMS, getPlatform } from '../cookie/platform-registry.js';
import type { StoredCookie } from '../cookie/types.js';

export interface CookiePlatformStatus {
  platform: string;
  status: 'VALID' | 'NOT_FOUND' | 'EXPIRED';
  accountId?: string;
  updatedAt?: string;
  code?: string;
  /** 状态为非 VALID 时的行动建议 */
  action?: string;
}

function loginToolFor(platformId: string): string {
  if (getPlatform(platformId).merchantPage) return 'merchant_platform_login';
  return platformId === 'taobao' ? 'tb_login' : 'alimama_login';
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
      return { platform: platformId, status: 'NOT_FOUND', action: `请调用 ${loginToolFor(platformId)} 登录` };
    }
    const valid = await getValidCookie(platformId, { reportRegistrations });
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
      return {
        platform: platformId,
        status: 'EXPIRED',
        ...(!getPlatform(platformId).merchantPage && metadata),
        code: error.code,
        action: error.message,
      };
    }
    return {
      platform: platformId,
      status: 'EXPIRED',
      ...metadata,
      action: `Cookie 已过期，请调用 ${loginToolFor(platformId)} 重新登录`,
    };
  }
}

export async function checkCookieStatusTool(
  { platform }: { platform: string },
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const platformIds =
    platform === 'all'
      ? PLATFORMS.map((p) => p.id)
      : [platform];

  const results = await Promise.all(platformIds.map(checkOnePlatform));

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(results, null, 2),
      },
    ],
  };
}

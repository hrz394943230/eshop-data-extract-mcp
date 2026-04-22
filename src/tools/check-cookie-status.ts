import { loadLatestCookie, getValidCookie } from '../cookie/manager.js';
import { PLATFORMS } from '../cookie/platform-registry.js';

export interface CookiePlatformStatus {
  platform: string;
  status: 'VALID' | 'NOT_FOUND' | 'EXPIRED';
  accountId?: string;
  updatedAt?: string;
  /** 状态为非 VALID 时的行动建议 */
  action?: string;
}

function loginToolFor(platformId: string): string {
  return platformId === 'taobao' ? 'tb_login' : 'alimama_login';
}

async function checkOnePlatform(platformId: string): Promise<CookiePlatformStatus> {
  // 先查本地是否有 cookie 文件，区分 NOT_FOUND 和 EXPIRED
  const stored = await loadLatestCookie(platformId);

  if (!stored) {
    return {
      platform: platformId,
      status: 'NOT_FOUND',
      action: `请调用 ${loginToolFor(platformId)} 登录`,
    };
  }

  // 复用 getValidCookie：checkAccess → CDP 自动恢复 → throw
  try {
    const valid = await getValidCookie(platformId);
    return {
      platform: platformId,
      status: 'VALID',
      accountId: valid.accountId,
      updatedAt: valid.updatedAt,
    };
  } catch {
    // getValidCookie throw → 自动恢复也失败了
    return {
      platform: platformId,
      status: 'EXPIRED',
      accountId: stored.accountId,
      updatedAt: stored.updatedAt,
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

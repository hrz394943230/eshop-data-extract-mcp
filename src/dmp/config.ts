// 达摩盘（DMP）私有配置常量

export const SOURCE = 'dmp' as const;

/** dmp.taobao.com — api_2/* 端点（用户信息、资产概览、竞争分析） */
export const DMP_API_BASE = 'https://dmp.taobao.com';

/** dmp.advgateway.taobao.com — api/* 端点（商品数据、打爆路径、报表） */
export const DMP_GW_BASE = 'https://dmp.advgateway.taobao.com';

export const TOOL_VERSION = '0.1.0';

export function dmpAccountId(data: { nick?: unknown; loginUser?: unknown }): string {
  const loginUser = data.loginUser && typeof data.loginUser === 'object' && !Array.isArray(data.loginUser)
    ? data.loginUser as { nickname?: unknown } : undefined;
  for (const value of [data.nick, data.loginUser, loginUser?.nickname]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  }
  return '';
}

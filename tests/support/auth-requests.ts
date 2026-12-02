/** Convert report fixture setup to the public system-level authentication contract.
 * tab_id is intentionally not forwarded: login owns selection/continuation internally.
 * Raw wire contracts are tested separately in auth.test.ts and the contract checker.
 */
function system(platform: string): string {
  if (platform === 'taobao') return 'taobao';
  if (platform.startsWith('douyin_')) return 'douyin';
  if (platform.startsWith('jd_')) return 'jd';
  if (platform.startsWith('pdd_')) return 'pdd';
  if (platform.startsWith('xhs_')) return 'xiaohongshu';
  return 'taobao_tmall';
}
export function fixtureLoginArgs(args: Record<string, unknown>) {
  const platform = String(args.platform);
  return { platform: system(platform), primary_platform: platform, platforms: [platform] };
}
export function fixtureGroupArgs(args: Record<string, unknown>) {
  const { group, tab_ids: _tabs, tab_id: _tab, ...rest } = args;
  return { ...rest, platform: group };
}
export function fixtureAlimamaArgs(_args: Record<string, unknown>) {
  return { platform: 'taobao_tmall', primary_platform: 'wxt', platforms: ['wxt', 'dmp'] };
}
export function fixtureBuyerArgs(args: Record<string, unknown>) { return { ...args, platform: 'taobao' }; }
export function fixtureCheckArgs(args: Record<string, unknown>) {
  return args.platform === 'all' ? { platform: 'all' } : { platform: system(String(args.platform)), platforms: [String(args.platform)] };
}
/** Preserve report-fixture assertions on account metadata, while checking raw login results elsewhere. */
export function fixtureAuthResult(data: any): any {
  if (!data || !Array.isArray(data.platforms)) return data;
  if (data.success === undefined && typeof data.platform === 'string') return data.platforms;
  if (!data.platforms.some((p: any) => p.status)) return data;
  const first = data.platforms[0];
  return { ...data, accountId: first?.identity?.accountId ?? '', code: data.platforms.find((p: any) => p.code)?.code,
    platforms: data.platforms.map((p: any) => ({ ...p, platformId: p.platform, success: p.status === 'ready', accountId: p.identity?.accountId ?? '' })) };
}

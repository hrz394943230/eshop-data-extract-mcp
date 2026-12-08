import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { EXPOSED_PLATFORMS } from '../cookie/platform-registry.js';
import { latestTaobaoMerchantLogin, loginMerchantGroup } from '../cookie/group-login.js';
import { taobaoLogin } from '../cookie/manager.js';
import { checkPlatformStatuses } from './check-cookie-status.js';
import { pageToolResponse } from './browser-page.js';

export const authSystems = ['taobao_tmall', 'douyin', 'taobao'] as const;
export type AuthSystem = typeof authSystems[number];
const members: Record<AuthSystem, string[]> = {
  taobao_tmall: EXPOSED_PLATFORMS.filter(p => p.loginEntry?.group === 'taobao_tmall').map(p => p.id),
  douyin: EXPOSED_PLATFORMS.filter(p => p.loginEntry?.group === 'douyin').map(p => p.id),
  taobao: ['taobao'],
};
const defaults: Record<AuthSystem, string> = {
  taobao_tmall: 'sycm', douyin: 'douyin_shop', taobao: 'taobao',
};
const child = z.enum(EXPOSED_PLATFORMS.map(p => p.id));
const selection = { platforms: z.array(child).min(1).max(20).optional().describe('需要联动或检查的子平台；省略时使用该体系全部已开放平台') };
function validateSelection(args: { platform: AuthSystem | 'all'; platforms?: string[]; primary_platform?: string }, ctx: z.RefinementCtx) {
  const allowed = args.platform === 'all' ? EXPOSED_PLATFORMS.map(p => p.id) : members[args.platform];
  for (const id of [...(args.platforms ?? []), ...(args.primary_platform ? [args.primary_platform] : [])]) {
    if (!allowed.includes(id)) ctx.addIssue({ code: 'custom', message: `子平台 ${id} 不属于 ${args.platform}`, path: ['platforms'] });
  }
}
export const loginInput = z.strictObject({
  platform: z.enum(authSystems).describe('登录体系；taobao 是隔离的淘宝买家，taobao_tmall 是商家'),
  ...selection,
  primary_platform: child.optional().describe('主登录后台，默认生意参谋或抖店；主入口始终加入登录结果'),
  reuse_local_chrome: z.boolean().optional().describe('仅淘宝买家：首次接入已授权本机 Chrome，自动核验唯一淘宝首页的买家身份'),
}).superRefine((args, ctx) => {
  validateSelection(args, ctx);
  if (args.platform !== 'taobao' && args.reuse_local_chrome !== undefined) {
    ctx.addIssue({ code: 'custom', message: '买家参数只能用于 platform=taobao' });
  }
});
export const checkLoginInput = z.strictObject({
  platform: z.enum([...authSystems, 'all']).default('all'), ...selection,
}).superRefine(validateSelection);

export async function login(args: z.infer<typeof loginInput>) {
  args = loginInput.parse(args);
  if (args.platform === 'taobao') {
    const result = await taobaoLogin({ reuseLocalChrome: args.reuse_local_chrome });
    return { platform: args.platform, ...result };
  }
  const primary = args.primary_platform ?? defaults[args.platform];
  const { group, tab_ids: _tabs, platforms, ...result } = await loginMerchantGroup({
    group: args.platform, primary_platform: primary, platforms: args.platforms ?? members[args.platform],
  });
  return { platform: group, ...result, platforms: platforms.map(({ tab_id: _tab, ...entry }) => entry) };
}

export function registerAuthTools(server: McpServer) {
  server.registerTool('login', {
    description: '统一登录入口。按登录体系和主后台复用官方 SSO 并逐平台核验。默认管理模式下，淘宝天猫商家完成官方操作后再次用相同参数调用 login，MCP 接管独立 Chrome 并继续核验。淘宝买家配置独立。',
    inputSchema: loginInput,
  }, args => pageToolResponse(() => login(args)));
  server.registerTool('check_login_status', {
    description: '检查登录体系及选定子平台的会话状态；默认全部已开放平台。不会打开登录页或触发交互式登录，分别报告认证、验证、权限及未核验状态。',
    inputSchema: checkLoginInput,
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => {
    const ids = args.platforms ?? (args.platform === 'all' ? EXPOSED_PLATFORMS.map(p => p.id) : members[args.platform]);
    const platforms = await checkPlatformStatuses(ids);
    const handoff = latestTaobaoMerchantLogin();
    const lastLogin = handoff?.requested.some(id => ids.includes(id))
      ? { pending: handoff.pending, phase: handoff.phase,
        started_at: handoff.started_at, updated_at: handoff.updated_at,
        ...(handoff.code && { code: handoff.code, action: new CdpPageError(handoff.code).message }),
        platforms: handoff.statuses.filter(result => ids.includes(result.platform)),
        pending_platforms: handoff.unvisited.filter(id => ids.includes(id)) }
      : undefined;
    return { platform: args.platform, platforms, ...(lastLogin && { last_taobao_merchant_login: lastLogin }) };
  }));
}

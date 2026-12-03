import { z } from 'zod';
import { ALL_SCENES, PAGE_SIZE, SCENE_CONFIG } from '../wxt/config.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { wxtGetSceneSummaryTool, wxtListCampaignPageTool, wxtReportDate, wxtExpectedIdentitySchema, wxtReportMetricsSchema } from './wxt-reports.js';
const scenes = z.array(z.enum(ALL_SCENES)).min(1).max(ALL_SCENES.length).refine(v => new Set(v).size === v.length);
const scope = { scenes: scenes.default(['onesite']), startDate: wxtReportDate.optional(), endDate: wxtReportDate.optional() };
const windowValid = (v: { startDate?: string; endDate?: string }) => !v.startDate || !v.endDate || v.startDate <= v.endDate;
export const wxtSummaryInput = z.strictObject({ ...scope, mode: z.enum(['realtime', 'settled', 'both']).default('realtime') }).refine(windowValid, '日期范围无效');
const summary = z.strictObject({ mode: z.enum(['realtime', 'settled']), status: z.enum(['results', 'empty']), metrics: wxtReportMetricsSchema.nullable() });
export const wxtSummaryOutput = z.strictObject({ account_id: z.string(), member_id: z.string().nullable(), start_date: wxtReportDate, end_date: wxtReportDate,
  attribution_window_days: z.number(), attribution_model: z.string(), mode: z.enum(['realtime', 'settled', 'both']),
  scenes: z.array(z.strictObject({ scene: z.enum(ALL_SCENES), scene_name: z.string(), reports: z.array(z.union([summary, z.strictObject({ mode: z.enum(['realtime','settled']), status: z.literal('permission_denied'), code: z.literal('PERMISSION_DENIED') })])) })) });
export async function wxtSummaryTool(args: z.infer<typeof wxtSummaryInput>) {
  let pinnedScope: { account_id: string; member_id: string | null; start_date: string; end_date: string } | undefined;
  const pinScope = (scope: NonNullable<typeof pinnedScope>) => {
    if (pinnedScope && (pinnedScope.account_id !== scope.account_id || pinnedScope.member_id !== scope.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    if (pinnedScope && (pinnedScope.start_date !== scope.start_date || pinnedScope.end_date !== scope.end_date)) throw new CdpPageError('REPORT_FILTER_INVALID');
    pinnedScope ??= scope;
  };
  const reports: Array<Awaited<ReturnType<typeof wxtGetSceneSummaryTool>>> = [];
  const failures: Array<{ scene: typeof ALL_SCENES[number]; mode: 'realtime' | 'settled'; status: 'permission_denied'; code: 'PERMISSION_DENIED' }> = [];
  for (const scene of args.scenes) for (const mode of args.mode === 'both' ? ['realtime', 'settled'] as const : [args.mode]) {
    try {
    const result = await wxtGetSceneSummaryTool({ scene, mode, startDate: pinnedScope?.start_date ?? args.startDate, endDate: pinnedScope?.end_date ?? args.endDate }, pinScope);
    pinScope(result);
    reports.push(result);
    } catch (error) {
      if (!(error instanceof CdpPageError) || error.code !== 'PERMISSION_DENIED') throw error;
      failures.push({ scene, mode, status: 'permission_denied', code: 'PERMISSION_DENIED' });
    }
  }
  if (!reports.length) throw new CdpPageError('PERMISSION_DENIED');
  const first = reports[0]!;
  return { account_id: first.account_id, member_id: first.member_id, start_date: first.start_date, end_date: first.end_date,
    attribution_window_days: first.attribution_window_days, attribution_model: first.attribution_model, mode: args.mode,
    scenes: args.scenes.map(scene => ({ scene, scene_name: SCENE_CONFIG[scene].name,
      reports: [...reports.filter(r => r.scene === scene).map(({ mode, status, metrics }) => ({ mode, status, metrics })), ...failures.filter(r => r.scene === scene).map(({ scene: _scene, ...result }) => result)] })) };
}
export const wxtCampaignsInput = z.strictObject({ ...scope,
  item_ids: z.array(z.string().trim().min(1).max(128)).min(1).max(100).optional(),
  statusList: z.array(z.enum(['start','pause','terminate','wait_pay'])).max(4).optional(),
  offsets: z.partialRecord(z.enum(ALL_SCENES), z.int().nonnegative().nullable()).optional(),
  max_pages: z.int().min(1).max(10).default(1).describe('每个场景最多读取页数；按 next_offsets 续读'),
  expected_identity: wxtExpectedIdentitySchema.optional(), expected_mode: z.enum(['realtime','settled']).optional(),
}).refine(windowValid, '日期范围无效').refine(v => !v.offsets || Object.values(v.offsets).every(o => o === 0) || !!(v.expected_identity && v.expected_mode && v.startDate && v.endDate), '续页需固定身份、日期和模式')
.refine(v => !v.offsets || Object.keys(v.offsets).every(s => v.scenes.includes(s as typeof ALL_SCENES[number])), 'offsets 只能包含请求场景');
export async function wxtCampaignsTool(args: z.infer<typeof wxtCampaignsInput>) {
  type Page = Awaited<ReturnType<typeof wxtListCampaignPageTool>>;
  let first: Page | undefined;
  let pinnedScope: Pick<Page, 'account_id' | 'member_id' | 'start_date' | 'end_date' | 'mode'> | undefined;
  const pinScope = (scope: NonNullable<typeof pinnedScope>) => {
    if (pinnedScope && (pinnedScope.account_id !== scope.account_id || pinnedScope.member_id !== scope.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    if (pinnedScope && (pinnedScope.start_date !== scope.start_date || pinnedScope.end_date !== scope.end_date || pinnedScope.mode !== scope.mode)) throw new CdpPageError('REPORT_FILTER_INVALID');
    pinnedScope ??= scope;
  };
  const groups: Array<{ scene: typeof ALL_SCENES[number]; total_count: number | null; pages_read: number; next_offset: number | null; rows: Page['rows']; status: 'results' | 'empty' | 'partial' | 'permission_denied'; code: 'PERMISSION_DENIED' | null }> = [];
  for (const scene of args.scenes) {
    let offset: number | null = args.offsets && Object.hasOwn(args.offsets, scene) ? args.offsets[scene]! : 0;
    const seenCampaigns = new Set<string>();
    const group = { scene, total_count: null as number | null, pages_read: 0, next_offset: offset as number | null, rows: [] as Page['rows'], status: 'empty' as 'results' | 'empty' | 'partial' | 'permission_denied', code: null as 'PERMISSION_DENIED' | null };
    while (offset !== null && group.pages_read < args.max_pages) {
      try {
      const result = await wxtListCampaignPageTool({ scene, offset, startDate: pinnedScope?.start_date ?? args.startDate, endDate: pinnedScope?.end_date ?? args.endDate,
        statusList: args.statusList, expected_identity: pinnedScope ? { account_id: pinnedScope.account_id, member_id: pinnedScope.member_id } : args.expected_identity, expected_mode: pinnedScope?.mode ?? args.expected_mode }, pinScope);
      pinScope(result);
      first ??= result;
      if (group.total_count !== null && result.total_count !== null && group.total_count !== result.total_count) throw new CdpPageError('PAGE_READ_FAILED');
      if (result.total_count === null && group.total_count !== null && result.rows.length !== Math.min(PAGE_SIZE, Math.max(0, group.total_count - offset))) throw new CdpPageError('PAGE_READ_FAILED');
      if (result.next_offset !== null && (!Number.isSafeInteger(result.next_offset) || result.next_offset <= offset)) throw new CdpPageError('PAGE_READ_FAILED');
      for (const row of result.rows) {
        if (seenCampaigns.has(row.campaign_id)) throw new CdpPageError('PAGE_READ_FAILED');
        seenCampaigns.add(row.campaign_id);
      }
      group.total_count = result.total_count ?? group.total_count; group.pages_read++;
      group.rows.push(...result.rows.filter(r => !args.item_ids || args.item_ids.includes(r.item_id)));
      offset = result.next_offset; group.next_offset = offset;
      group.status = group.rows.length ? 'results' : 'empty';
      } catch (error) {
        if (!(error instanceof CdpPageError) || error.code !== 'PERMISSION_DENIED') throw error;
        group.status = group.pages_read ? 'partial' : 'permission_denied'; group.code = 'PERMISSION_DENIED';
        break;
      }
    }
    groups.push(group);
  }
  if (!first) throw new CdpPageError(groups.some(g => g.code) ? 'PERMISSION_DENIED' : 'REPORT_FILTER_INVALID');
  return { account_id: first.account_id, member_id: first.member_id, start_date: first.start_date, end_date: first.end_date,
    mode: first.mode, attribution_window_days: first.attribution_window_days, attribution_model: first.attribution_model,
    statuses: first.statuses, item_ids: args.item_ids ?? null, groups,
    next_offsets: Object.fromEntries(groups.map(g => [g.scene, g.next_offset])) };
}

const planRow = z.strictObject({
  scene: z.string(), campaign_id: z.string(), campaign_name: z.string(), item_id: z.string(), product: z.string(), plan: z.string(), group: z.string(),
  spend: z.number(), roi: z.number(), gmv: z.number(), clicks: z.number(), impressions: z.number(), ctr: z.number(), cvr: z.number(), cpc: z.number(), cart_count: z.number(), order_count: z.number(),
  metrics: wxtReportMetricsSchema.nullable(), online_status: z.number().nullable(),
  adgroups: z.array(z.strictObject({ id: z.string().nullable(), name: z.string().nullable(), material_id: z.string().nullable(), material_name: z.string().nullable() })),
});
export const wxtCampaignsOutput = z.strictObject({
  account_id: z.string(), member_id: z.string().nullable(), start_date: wxtReportDate, end_date: wxtReportDate,
  mode: z.enum(['realtime','settled']), attribution_window_days: z.number(), attribution_model: z.string(), statuses: z.array(z.string()), item_ids: z.array(z.string()).nullable(),
  groups: z.array(z.strictObject({ scene: z.enum(ALL_SCENES), total_count: z.number().nullable(), pages_read: z.int().nonnegative(), next_offset: z.int().nonnegative().nullable(), rows: z.array(planRow),
    status: z.enum(['results','empty','partial','permission_denied']), code: z.literal('PERMISSION_DENIED').nullable() })),
  next_offsets: z.partialRecord(z.enum(ALL_SCENES), z.int().nonnegative().nullable()),
});

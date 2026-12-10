import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { fetchPlanPage, fetchSummary, SUMMARY_ATTRIBUTION } from '../wxt/api/client.js';
import { ALL_SCENES, PAGE_SIZE, SCENE_CONFIG } from '../wxt/config.js';
import type { AdgroupItem, ReportSummaryItem } from '../wxt/api/types.js';
import { readSceneSummaryMetrics } from '../wxt/normalize/overview-scene.js';
import { campaignToPlanRow } from '../wxt/normalize/plan-row.js';
import { getWxtPlansSchema } from './get-wxt-plans.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';
import { trimStringArray } from './params.js';

export const wxtGetAccountSchema = { tab_id: getWxtPlansSchema.tab_id };

export async function wxtGetAccountTool({ tab_id }: { tab_id?: string }) {
  return withWxtReportSession(tab_id, async ({ accountId, memberId }) => ({
    account_id: accountId,
    account_name: accountId.split(':')[0] || accountId,
    member_id: memberId ?? null,
  }));
}

export const wxtReportDate = z.iso.date().refine(value => !value.startsWith('0000-'), '公历年份必须大于 0');
const entityId = /^(?!0+$)\d{1,32}$/;
export const wxtEntityIdSchema = z.string().trim().regex(entityId);
export const wxtExpectedIdentitySchema = z.strictObject({
  account_id: z.string().min(1).max(256), member_id: z.string().min(1).max(128).nullable(),
});
const sceneSummaryMode = z.enum(['realtime', 'settled']);

const sceneSummaryQuery = z.strictObject({
  ...wxtGetAccountSchema,
  scene: z.enum(ALL_SCENES).optional().describe('推广场景，默认 onesite'),
  startDate: wxtReportDate.optional().describe('开始日期，默认同步结束日期或会话所在时区的今天'),
  endDate: wxtReportDate.optional().describe('结束日期，默认同开始日期'),
});
type SceneSummaryQuery = z.infer<typeof sceneSummaryQuery>;
const validSceneSummaryWindow = ({ startDate, endDate }: SceneSummaryQuery) => startDate === undefined || endDate === undefined || startDate <= endDate;
const invalidSummaryWindow = { path: ['endDate'], message: '结束日期不能早于开始日期' };

export const wxtGetSceneSummarySchema = sceneSummaryQuery.extend({
  mode: sceneSummaryMode.optional().describe('请求实时或结算口径，默认 realtime'),
}).refine(validSceneSummaryWindow, invalidSummaryWindow);
export const wxtCompareSceneSummarySchema = sceneSummaryQuery.refine(validSceneSummaryWindow, invalidSummaryWindow);

const metric = z.number().nullable();
const count = z.int().nonnegative().nullable();
const sceneSummaryFields = {
  tab_id: z.string(), account_id: z.string(), member_id: z.string().nullable(),
  scene: z.enum(ALL_SCENES), scene_name: z.string(),
  start_date: wxtReportDate, end_date: wxtReportDate,
  attribution_window_days: z.literal(SUMMARY_ATTRIBUTION.windowDays),
  attribution_model: z.literal(SUMMARY_ATTRIBUTION.model),
};
export const wxtReportMetricsSchema = z.strictObject({
  spend: metric, roi: metric, gmv: metric, clicks: count, impressions: count,
  ctr: metric, cvr: metric, cpc: metric, cart_count: count, order_count: count,
});

export const wxtSceneSummaryOutputSchema = z.strictObject({
  ...sceneSummaryFields, mode: sceneSummaryMode,
  status: z.enum(['results', 'empty']),
  metrics: wxtReportMetricsSchema.nullable(),
});

const summaryComparisonMode = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('results'), metrics: wxtReportMetricsSchema }),
  z.strictObject({ status: z.literal('empty'), metrics: z.null() }),
]);
export const wxtSceneSummaryComparisonOutputSchema = z.strictObject({
  ...sceneSummaryFields, realtime: summaryComparisonMode, settled: summaryComparisonMode,
});

function summaryScope(params: SceneSummaryQuery, today: string) {
  const scene = params.scene ?? 'onesite';
  const start_date = params.startDate ?? params.endDate ?? today;
  const end_date = params.endDate ?? start_date;
  if (start_date > end_date || end_date > today) throw new CdpPageError('REPORT_FILTER_INVALID');
  return { scene, scene_name: SCENE_CONFIG[scene].name, start_date, end_date,
    attribution_window_days: SUMMARY_ATTRIBUTION.windowDays, attribution_model: SUMMARY_ATTRIBUTION.model };
}

function summaryResult(summary: ReportSummaryItem | undefined, requireMetric = false) {
  if (!summary) return { status: 'empty' as const, metrics: null };
  const metrics = readSceneSummaryMetrics(summary);
  if (requireMetric && Object.values(metrics).every(value => value === null)) throw new CdpPageError('PAGE_READ_FAILED');
  return { status: 'results' as const, metrics };
}

export async function wxtGetSceneSummaryTool(params: z.infer<typeof wxtGetSceneSummarySchema>, onScope?: (scope: { account_id: string; member_id: string | null; start_date: string; end_date: string }) => void) {
  const mode = params.mode ?? 'realtime';
  return withWxtReportSession(params.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const scope = summaryScope(params, await readLocalDay());
    onScope?.({ account_id: accountId, member_id: memberId ?? null, start_date: scope.start_date, end_date: scope.end_date });
    const summary = await fetchSummary(scope.scene, post, scope.start_date, scope.end_date, mode === 'realtime', 'summaryComparison');
    return { tab_id: tabId, account_id: accountId, member_id: memberId ?? null, ...scope, mode, ...summaryResult(summary, true) };
  });
}

export async function wxtCompareSceneSummaryTool(params: z.infer<typeof wxtCompareSceneSummarySchema>) {
  return withWxtReportSession(params.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const scope = summaryScope(params, await readLocalDay());
    const realtime = summaryResult(await fetchSummary(scope.scene, post, scope.start_date, scope.end_date, true, 'summaryComparison'), true);
    const settled = summaryResult(await fetchSummary(scope.scene, post, scope.start_date, scope.end_date, false, 'summaryComparison'), true);
    return { tab_id: tabId, account_id: accountId, member_id: memberId ?? null, ...scope, realtime, settled };
  });
}

export const wxtListCampaignPageSchema = z.strictObject({
  ...wxtGetAccountSchema,
  scene: z.enum(ALL_SCENES).optional().describe('推广场景，默认 onesite'),
  startDate: wxtReportDate.optional().describe('开始日期，默认会话所在时区的今天'),
  endDate: wxtReportDate.optional().describe('结束日期，默认同开始日期'),
  statusList: getWxtPlansSchema.statusList.describe('计划状态过滤，支持 start、pause、terminate 和 wait_pay，省略时使用 start，空数组查询全部状态'),
  expected_identity: wxtExpectedIdentitySchema.optional(),
  expected_mode: sceneSummaryMode.optional(),
  offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER - PAGE_SIZE).optional()
    .describe('从 0 开始的偏移量，默认 0。翻页时使用 next_offset'),
}).refine(({ offset, scene, startDate, endDate, expected_identity, expected_mode }) =>
  !offset || [scene, startDate, endDate, expected_identity, expected_mode].every(value => value !== undefined), {
  path: ['offset'], message: '续页须提供 scene、startDate、endDate、expected_identity 和 expected_mode',
});

export async function wxtListCampaignPageTool(params: z.infer<typeof wxtListCampaignPageSchema>, onScope?: (scope: { account_id: string; member_id: string | null; start_date: string; end_date: string; mode: 'realtime' | 'settled' }) => void) {
  const scene = params.scene ?? 'onesite';
  const statusList = (params.statusList?.length === 0 ? [] : trimStringArray(params.statusList)) ?? ['start'];
  const offset = params.offset ?? 0;
  return withWxtReportSession(params.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (params.expected_identity && (params.expected_identity.account_id !== accountId ||
      params.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const today = await readLocalDay();
    const startDate = params.startDate ?? params.endDate ?? today;
    const endDate = params.endDate ?? startDate;
    if (startDate > endDate || endDate > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const mode = startDate === today && endDate === today ? 'realtime' : 'settled';
    if (params.expected_mode && params.expected_mode !== mode) throw new CdpPageError('REPORT_FILTER_INVALID');
    onScope?.({ ...identity, start_date: startDate, end_date: endDate, mode });
    const { items, totalCount, nextOffset } = await fetchPlanPage(post, { scene, startDate, endDate, statusList, offset }, mode);
    return {
      tab_id: tabId,
      ...identity,
      scene,
      start_date: startDate,
      end_date: endDate,
      mode: mode as 'realtime' | 'settled',
      attribution_window_days: SUMMARY_ATTRIBUTION.windowDays,
      attribution_model: SUMMARY_ATTRIBUTION.model,
      statuses: statusList,
      offset,
      total_count: totalCount,
      next_offset: nextOffset,
      rows: items.map(item => ({
        ...campaignToPlanRow(item, scene),
        metrics: item.reportInfoList?.length ? readSceneSummaryMetrics(item.reportInfoList[0]) : null,
        online_status: item.onlineStatus == null || item.onlineStatus === '' || !Number.isSafeInteger(Number(item.onlineStatus))
          ? null : Number(item.onlineStatus),
        adgroups: (item.adgroupList ?? []).map(adgroup => ({
          id: adgroup.adgroupId == null ? null : String(adgroup.adgroupId),
          name: typeof adgroup.adgroupName === 'string' ? adgroup.adgroupName : null,
          material_id: adgroup.material?.materialId == null ? null : String(adgroup.material.materialId),
          material_name: typeof adgroup.material?.materialName === 'string' ? adgroup.material.materialName : null,
        })),
      })),
    };
  });
}

const campaignStatus = z.enum(['start', 'pause', 'terminate', 'wait_pay']);
const maxCampaignLookupPages = 10;

export const wxtGetCampaignAdgroupsSchema = z.strictObject({
  ...wxtGetAccountSchema,
  campaign_id: wxtEntityIdSchema.describe('要查找的计划 ID，可从 wxt_list_campaign_page 取得'),
  scene: z.enum(ALL_SCENES).optional().describe('推广场景，默认 onesite'),
  startDate: wxtReportDate.optional().describe('开始日期，默认本地今天'),
  endDate: wxtReportDate.optional().describe('结束日期，默认同开始日期'),
  statusList: z.array(campaignStatus).max(4).optional().describe('计划状态筛选，默认查全部状态'),
  offset: z.int().nonnegative().optional().describe('计划列表起始偏移，默认 0。续读用 next_offset，并带回上次的会话和报表范围'),
  expected_identity: wxtExpectedIdentitySchema.optional().describe('使用上一轮返回的账号和会员标识；offset 大于 0 时必填'),
  expected_mode: sceneSummaryMode.optional(),
  max_pages: z.int().min(1).max(maxCampaignLookupPages).optional().describe('本次最多查询多少页计划，默认 3'),
}).refine(validSceneSummaryWindow, invalidSummaryWindow)
.refine(({ offset, scene, startDate, endDate, expected_identity, expected_mode }) =>
  !offset || [scene, startDate, endDate, expected_identity, expected_mode].every(value => value !== undefined), {
  path: ['offset'], message: '续页须提供 scene、startDate、endDate、expected_identity 和 expected_mode',
});

const adgroupOutput = z.strictObject({
  id: z.string().regex(entityId).nullable(), name: z.string().nullable(),
  material_id: z.string().regex(entityId).nullable(), material_name: z.string().nullable(),
});
export const wxtCampaignAdgroupsOutputSchema = z.strictObject({
  tab_id: z.string(), account_id: z.string(), member_id: z.string().nullable(), scene: z.enum(ALL_SCENES),
  start_date: wxtReportDate, end_date: wxtReportDate, mode: sceneSummaryMode, statuses: z.array(campaignStatus),
  campaign_id: z.string().regex(entityId), campaign_name: z.string().nullable(),
  status: z.enum(['found', 'not_found', 'partial']),
  scan_start_offset: z.int().nonnegative(), pages_read: z.int().min(1).max(maxCampaignLookupPages),
  next_offset: z.int().nonnegative().nullable(), adgroups: z.array(adgroupOutput).nullable(),
});

export function readWxtEntityId(value: unknown): string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  const id = typeof value === 'string' ? value.trim() : '';
  return id && entityId.test(id) ? id : null;
}

export function readWxtReportText(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && name !== '[redacted]' ? name : null;
}

function readCampaignAdgroups(source: AdgroupItem[] | undefined) {
  return source?.map(group => {
    const row = { id: readWxtEntityId(group.adgroupId), name: readWxtReportText(group.adgroupName),
      material_id: readWxtEntityId(group.material?.materialId), material_name: readWxtReportText(group.material?.materialName) };
    if (Object.values(row).every(value => value === null)) throw new CdpPageError('PAGE_READ_FAILED');
    return row;
  }) ?? null;
}

export async function wxtGetCampaignAdgroupsTool(params: z.infer<typeof wxtGetCampaignAdgroupsSchema>) {
  let scene = params.scene;
  const statusList = [...new Set(params.statusList ?? [])];
  const campaignId = params.campaign_id.replace(/^0+/, '');
  const startOffset = params.offset ?? 0;
  const maxPages = params.max_pages ?? 3;

  return withWxtReportSession(params.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    scene ??= await inferWxtCampaignScene(post, campaignId);
    const today = await readLocalDay();
    const startDate = params.startDate ?? params.endDate ?? today;
    const endDate = params.endDate ?? startDate;
    if (startDate > endDate || endDate > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const mode = startDate === today && endDate === today ? 'realtime' : 'settled';
    if (params.expected_mode && params.expected_mode !== mode) throw new CdpPageError('REPORT_FILTER_INVALID');
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (params.expected_identity && (params.expected_identity.account_id !== identity.account_id ||
      params.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const context = { tab_id: tabId, ...identity, scene, start_date: startDate,
      end_date: endDate, mode, statuses: statusList, campaign_id: campaignId, scan_start_offset: startOffset };
    const inspected = new Set<string>();
    let offset = startOffset;
    let reportedTotal: number | null = null;
    for (let page = 1; page <= maxPages; page++) {
      const { items, totalCount, nextOffset } = await fetchPlanPage(post, { scene, startDate, endDate, statusList, offset }, mode);
      if (totalCount !== null && reportedTotal !== null && totalCount !== reportedTotal) throw new CdpPageError('PAGE_READ_FAILED');
      reportedTotal = totalCount ?? reportedTotal;
      const remaining = reportedTotal === null ? null : reportedTotal - offset;
      if (totalCount === null && remaining !== null && items.length !== Math.min(PAGE_SIZE, Math.max(0, remaining))) {
        throw new CdpPageError('PAGE_READ_FAILED');
      }
      const candidates = items.map(item => {
        const id = readWxtEntityId(item.campaignId);
        if (!id || inspected.has(id)) throw new CdpPageError('PAGE_READ_FAILED');
        inspected.add(id);
        return { id, item };
      });
      const match = candidates.find(({ id }) => id === campaignId);
      if (match) return { ...context, status: 'found' as const, pages_read: page, next_offset: null,
        campaign_name: readWxtReportText(match.item.campaignName), adgroups: readCampaignAdgroups(match.item.adgroupList) };
      if (nextOffset === null || (remaining !== null && remaining <= items.length)) {
        return { ...context, status: 'not_found' as const, pages_read: page, next_offset: null, campaign_name: null, adgroups: null };
      }
      if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset) throw new CdpPageError('PAGE_READ_FAILED');
      offset = nextOffset;
    }
    return { ...context, status: 'partial' as const, pages_read: maxPages, next_offset: offset, campaign_name: null, adgroups: null };
  });
}

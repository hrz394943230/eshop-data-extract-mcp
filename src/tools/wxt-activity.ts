import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { OPERATION_LOG_PAGE_SIZE } from '../wxt/api/client.js';
import { ALL_SCENES, SCENE_CONFIG } from '../wxt/config.js';
import { daysBefore } from '../wxt/utils/time.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';
import {
  readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema, wxtReportDate,
} from './wxt-reports.js';

const status = z.enum(['results', 'empty', 'unavailable']);
const sceneSchema = z.enum(ALL_SCENES);
const reportScope = {
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: sceneSchema, scene_name: z.string(), status,
  reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
};
const filterFields = { campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema, keyword_id: wxtEntityIdSchema };

export const wxtOperationLogsInput = z.strictObject({
  ...wxtGetAccountSchema, scene: sceneSchema.optional().describe('推广场景，默认 onesite'),
  startDate: wxtReportDate.optional().describe('开始日期，默认同步结束日期或本地今天'),
  endDate: wxtReportDate.optional().describe('结束日期，默认同步开始日期或本地今天'),
  campaign_id: filterFields.campaign_id.optional().describe('按计划 ID 筛选操作日志'),
  adgroup_id: filterFields.adgroup_id.optional().describe('按推广单元 ID 筛选操作日志'),
  keyword_id: filterFields.keyword_id.optional().describe('按关键词 ID 筛选操作日志'),
  offset: z.int().nonnegative().optional().describe('首页省略，续页传 next_offset 并沿用上页的场景、解析后的日期和筛选'),
  expected_identity: wxtExpectedIdentitySchema.optional().describe('续页使用上一页返回的 account_id 与 member_id'),
}).refine(({ campaign_id, adgroup_id, keyword_id }) =>
  [campaign_id, adgroup_id, keyword_id].filter(value => value !== undefined).length <= 1, {
  message: '计划、推广单元和关键词筛选请选择其一',
}).refine(({ offset, scene, startDate, endDate, expected_identity }) =>
  !offset || [scene, startDate, endDate, expected_identity].every(value => value !== undefined), {
  path: ['offset'], message: '续页须同时提供 scene、startDate、endDate 和 expected_identity',
});

const reportValue = z.union([z.string(), z.number()]).nullable();
const logRow = z.strictObject({
  operation_time: reportValue, operator_name: z.string().nullable(), platform_name: z.string().nullable(),
  entity_type: z.string().nullable(), operation_type: z.string().nullable(), content: z.string().nullable(),
});
export const wxtOperationLogsOutput = z.strictObject({
  ...reportScope, start_date: wxtReportDate, end_date: wxtReportDate, offset: z.int().nonnegative(),
  page_size: z.literal(OPERATION_LOG_PAGE_SIZE), has_more: z.boolean().nullable(), next_offset: z.int().nonnegative().nullable(),
  filters: z.strictObject({
    campaign_id: filterFields.campaign_id.nullable(), adgroup_id: filterFields.adgroup_id.nullable(),
    keyword_id: filterFields.keyword_id.nullable(),
  }),
  rows: z.array(logRow),
});

export const wxtCrowdBindingsInput = z.strictObject({
  ...wxtGetAccountSchema, scene: sceneSchema.optional().describe('推广场景，默认 display'),
  campaign_id: wxtEntityIdSchema.describe('推广计划 ID'),
  adgroup_id: wxtEntityIdSchema.optional().describe('推广单元 ID，省略时查询计划级绑定'),
});
export const wxtCrowdBindingsOutput = z.strictObject({
  ...reportScope, campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema.nullable(),
  binding_level: z.enum(['campaign', 'adgroup']),
  rows: z.array(z.strictObject({
    crowd_id: wxtEntityIdSchema, name: z.string().nullable(), label_group_name: z.string().nullable(),
    online_status: reportValue, discount: reportValue,
  })),
});

function reportValueFrom(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) ? value : null;
  return readWxtReportText(value);
}

function summarizeRows<T>(source: unknown[] | null | undefined, rows: T[]) {
  const reported_rows = source?.length ?? null;
  const status = rows.length ? 'results' as const : reported_rows === 0 ? 'empty' as const : 'unavailable' as const;
  return { status, reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, rows };
}

interface RawLog {
  operTime?: unknown; operName?: unknown; operPlatformName?: unknown; entityTypeGroupName?: unknown;
  operationGroupName?: unknown; content?: unknown;
}

export async function wxtOperationLogsTool(args: z.infer<typeof wxtOperationLogsInput>) {
  let scene = args.scene;
  const offset = args.offset ?? 0;
  const page_size = OPERATION_LOG_PAGE_SIZE;
  const filters = { campaign_id: args.campaign_id ?? null, adgroup_id: args.adgroup_id ?? null, keyword_id: args.keyword_id ?? null };

  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    if (scene === undefined && args.campaign_id) scene = await inferWxtCampaignScene(post, args.campaign_id);
    scene ??= 'onesite';
    const config = SCENE_CONFIG[scene];
    const today = await readLocalDay();
    const start_date = args.startDate ?? args.endDate ?? today;
    const end_date = args.endDate ?? start_date;
    if (start_date < daysBefore(today, 89) || start_date > end_date || end_date > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const { data } = await post<{ data: { list?: Array<RawLog | null> | null; hasMore?: boolean | null } }>('operationLogs', config.bizCode, {
      startTime: start_date, endTime: end_date, entityTypeGroupCode: 'all', operationTypeGroupCode: 'all', offset, pageSize: page_size,
      ...(filters.campaign_id && { campaignIdList: [filters.campaign_id] }),
      ...(filters.adgroup_id && { adgroupIdList: [filters.adgroup_id] }),
      ...(filters.keyword_id && { bidwordIdList: [filters.keyword_id] }),
    });
    const rows = (data.list ?? []).flatMap(raw => {
      if (!raw) return [];
      const row = { operation_time: reportValueFrom(raw.operTime), operator_name: readWxtReportText(raw.operName),
        platform_name: readWxtReportText(raw.operPlatformName), entity_type: readWxtReportText(raw.entityTypeGroupName),
        operation_type: readWxtReportText(raw.operationGroupName), content: readWxtReportText(raw.content) };
      return Object.values(row).some(value => value !== null) ? [row] : [];
    });
    const has_more = data.hasMore ?? null;
    const next_offset = has_more ? offset + page_size : null;
    if (next_offset !== null && !Number.isSafeInteger(next_offset)) throw new CdpPageError('PAGE_READ_FAILED');
    return { tab_id: tabId, ...identity, scene, scene_name: config.name, start_date, end_date, filters,
      offset, page_size, has_more, next_offset, ...summarizeRows(data.list, rows) };
  });
}

interface RawCrowdBinding {
  crowdId?: unknown; crowdName?: unknown; labelGroupName?: unknown; onlineStatus?: unknown; discount?: unknown;
}

export async function wxtCrowdBindingsTool(args: z.infer<typeof wxtCrowdBindingsInput>) {
  const campaign_id = args.campaign_id;
  const adgroup_id = args.adgroup_id ?? null;
  const binding_level = adgroup_id === null ? 'campaign' as const : 'adgroup' as const;
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post }) => {
    const scene = args.scene ?? await inferWxtCampaignScene(post, campaign_id);
    const config = SCENE_CONFIG[scene];
    const { data } = await post<{ data: { list?: Array<RawCrowdBinding | null> | null } }>('crowdBindings', config.bizCode, {
      crowdBindQueryList: [{ campaignId: campaign_id, ...(adgroup_id !== null && { adgroupId: adgroup_id }) }],
    });
    const rows = (data.list ?? []).flatMap(raw => {
      const crowd_id = readWxtEntityId(raw?.crowdId);
      return raw && crowd_id ? [{ crowd_id, name: readWxtReportText(raw.crowdName), label_group_name: readWxtReportText(raw.labelGroupName),
        online_status: reportValueFrom(raw.onlineStatus), discount: reportValueFrom(raw.discount) }] : [];
    });
    return { tab_id: tabId, account_id: accountId, member_id: memberId ?? null, scene,
      scene_name: config.name, campaign_id, adgroup_id, binding_level, ...summarizeRows(data.list, rows) };
  });
}

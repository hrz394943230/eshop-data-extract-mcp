import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import {
  SUMMARY_ATTRIBUTION, SUMMARY_METRIC_FIELDS, type WxtEntityPageOperation, type WxtPagedReportOperation, type WxtReportPost,
} from '../wxt/api/client.js';
import type { WxtEntityReportPage, WxtEntityReportRow, WxtReportMetricRow } from '../wxt/api/types.js';
import { ALL_SCENES, PAGE_SIZE, SCENE_CONFIG, type SceneKey } from '../wxt/config.js';
import { readSceneSummaryMetrics } from '../wxt/normalize/overview-scene.js';
import {
  readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema,
  wxtGetAccountSchema, wxtReportDate, wxtReportMetricsSchema,
} from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

const scene = z.enum(ALL_SCENES);
const mode = z.enum(['realtime', 'settled']);
const reportSources: Record<WxtEntityPageOperation, string> = {
  creativePage: 'creative_list', keywordPage: 'bidword_list', crowdPage: 'crowd_list', adgroupPage: 'adgroup_list',
};

export const wxtEntityPlatformCode = z.union([z.string(), z.int()]).nullable();
export const wxtEntityPlatformValue = z.union([z.string(), z.number()]).nullable();
export const wxtEntityReportRowFields = {
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema.nullable(), metrics: wxtReportMetricsSchema.nullable(),
};

export const wxtPagedReportInputFields = {
  ...wxtGetAccountSchema,
  startDate: wxtReportDate.optional().describe('开始日期，默认同步结束日期或万相台会话所在时区的今天'),
  endDate: wxtReportDate.optional().describe('结束日期，默认同步开始日期或万相台会话所在时区的今天'),
  offset: z.int().nonnegative().optional(),
  expected_identity: wxtExpectedIdentitySchema.optional().describe('续页使用上一页返回的 account_id 与 member_id'),
  expected_mode: mode.optional().describe('续页使用上一页返回的 mode，避免跨过午夜后混用实时和结算口径'),
};

type WxtPagedReportArgs = z.infer<z.ZodObject<typeof wxtPagedReportInputFields>>;

export function hasWxtReportContinuation({ startDate, endDate, expected_identity, expected_mode }: WxtPagedReportArgs) {
  return [startDate, endDate, expected_identity, expected_mode].every(value => value !== undefined);
}

export function wxtEntityPageInput(defaultScene: SceneKey, entity: string) {
  return z.strictObject({
    ...wxtPagedReportInputFields,
    scene: scene.optional().describe('推广场景，默认 ' + defaultScene),
    campaign_id: wxtEntityIdSchema.describe('推广计划 ID'),
    adgroup_id: wxtEntityIdSchema.optional().describe('推广单元 ID，省略时查该计划下的' + entity),
    offset: wxtPagedReportInputFields.offset
      .describe('首页省略。续页传上一页的 next_offset，并显式传 scene、startDate、endDate、expected_identity 和 expected_mode'),
  }).refine(args => !args.offset || (args.scene !== undefined && hasWxtReportContinuation(args)), {
    path: ['offset'], message: '续页须同时提供 scene、startDate、endDate、expected_identity 和 expected_mode',
  });
}

export const wxtPagedReportOutputFields = {
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape,
  start_date: wxtReportDate, end_date: wxtReportDate, mode,
  attribution_window_days: z.literal(SUMMARY_ATTRIBUTION.windowDays),
  attribution_model: z.literal(SUMMARY_ATTRIBUTION.model),
  offset: z.int().nonnegative(), page_size: z.literal(PAGE_SIZE),
  total_count: z.int().nonnegative().nullable(), next_offset: z.int().nonnegative().nullable(),
  status: z.enum(['results', 'empty', 'unavailable']),
  reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
};

export const wxtEntityPageOutputFields = {
  ...wxtPagedReportOutputFields, scene, scene_name: z.string(),
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema.nullable(),
};

export function readWxtEntityPlatformCode(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : readWxtReportText(value);
}

export function readWxtEntityPlatformValue(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) ? value : null;
  return readWxtReportText(value);
}

type WxtEntityPageArgs = z.infer<ReturnType<typeof wxtEntityPageInput>>;

const MAX_ADGROUP_RESOLUTION_PAGES = 10;

interface WxtReportFilterContext {
  post: WxtReportPost;
  start_date: string;
  end_date: string;
  isRt: boolean;
}

async function resolveKeywordAdgroups(
  { post, start_date, end_date, isRt }: WxtReportFilterContext,
  scene: SceneKey,
  campaignId: string,
) {
  const adgroupIds: string[] = [];
  const seen = new Set<string>();
  let offset = 0;

  for (let page = 0; page < MAX_ADGROUP_RESOLUTION_PAGES; page++) {
    const { data } = await post<{ data: WxtEntityReportPage<WxtEntityReportRow> }>('adgroupPage', SCENE_CONFIG[scene].bizCode, {
      offset, pageSize: PAGE_SIZE, campaignIdList: [campaignId], requestSource: 'campaignAdgroupHorizontal',
      rptQuery: wxtEntityReportQuery(['campaign_detail', 'adgroup_list'], start_date, end_date, isRt),
    });
    const rows = data.list ?? [];
    for (const row of rows) {
      if (row === null) continue;
      const rowCampaignId = readWxtEntityId(row.campaignId);
      const rowAdgroupId = readWxtEntityId(row.adgroupId);
      if (rowCampaignId !== campaignId || rowAdgroupId === null) throw new CdpPageError('PAGE_READ_FAILED');
      if (seen.has(rowAdgroupId)) throw new CdpPageError('PAGE_READ_FAILED');
      seen.add(rowAdgroupId);
      adgroupIds.push(rowAdgroupId);
    }
    const canAdvance = rows.length === PAGE_SIZE && offset <= Number.MAX_SAFE_INTEGER - PAGE_SIZE;
    if (!canAdvance || (data.count !== null && offset + PAGE_SIZE >= data.count)) return adgroupIds;
    offset += PAGE_SIZE;
  }

  throw new CdpPageError('PAGE_READ_FAILED');
}

export async function readWxtEntityPage<Row extends WxtEntityReportRow, Fields extends Record<string, unknown>>(
  args: WxtEntityPageArgs,
  operation: WxtEntityPageOperation,
  defaultScene: SceneKey,
  readFields: (raw: Row) => Fields | null,
) {
  let scene = args.scene ?? defaultScene;
  const campaign_id = args.campaign_id.replace(/^0+/, '');
  const adgroup_id = args.adgroup_id?.replace(/^0+/, '') ?? null;
  const { result, keywordScoreLookup, scene: resolvedScene } = await readWxtPagedReport(args, {
    operation,
    async bizCode(post) {
      if (args.scene === undefined) scene = await inferWxtCampaignScene(post, campaign_id);
      return { bizCode: SCENE_CONFIG[scene].bizCode, scene };
    },
    // Keyword ads do not exist under non-search scenes; an empty page is the
    // platform's business result, not a read failure.
    skipWhen: context => operation === 'keywordPage' && context.scene !== 'search',
    async filters(context) {
      const adgroupIds = adgroup_id !== null ? [adgroup_id]
        : operation === 'keywordPage' && context.scene === 'search'
          ? await resolveKeywordAdgroups(context, context.scene, campaign_id)
          : null;
      if (operation === 'keywordPage' && context.scene === 'search' && !adgroupIds?.length) return null;
      return {
        campaignIdList: [campaign_id],
        ...(adgroupIds?.length && { adgroupIdList: adgroupIds }),
        ...(operation === 'adgroupPage' && { requestSource: 'campaignAdgroupHorizontal' }),
      };
    },
    sourceList: [adgroup_id === null ? 'campaign_detail' : 'adgroup_detail', reportSources[operation]],
  }, (raw: Row) => {
    const campaignId = readWxtEntityId(raw.campaignId);
    const adgroupId = readWxtEntityId(raw.adgroupId);
    if (!campaignId || (adgroup_id !== null && !adgroupId)) return null;
    const fields = readFields(raw);
    return fields && { ...fields, campaign_id: campaignId, adgroup_id: adgroupId };
  });
  scene = resolvedScene ?? scene;
  const config = SCENE_CONFIG[scene];
  return { result: { ...result, scene, scene_name: config.name, campaign_id, adgroup_id }, keywordScoreLookup };
}

interface WxtPagedReportRequest {
  operation: WxtPagedReportOperation;
  bizCode: string | ((post: WxtReportPost) => Promise<{ bizCode: string; scene?: SceneKey }>);
  skipWhen?: (context: { bizCode: string; scene?: SceneKey }) => boolean;
  filters: Record<string, unknown> |
    ((context: WxtReportFilterContext & { bizCode: string; scene?: SceneKey }) => Promise<Record<string, unknown> | null>);
  sourceList: string[];
}

export function wxtEntityReportQuery(sourceList: string[], startTime: string, endTime: string, isRt: boolean) {
  return {
    fields: SUMMARY_METRIC_FIELDS.join(','),
    conditionList: [{ sourceList, adzonePkgIdList: [], effectEqual: String(SUMMARY_ATTRIBUTION.windowDays),
      unifyType: SUMMARY_ATTRIBUTION.model, startTime, endTime, isRt }],
  };
}

export async function readWxtPagedReport<Row extends WxtReportMetricRow, Fields extends Record<string, unknown>>(
  args: WxtPagedReportArgs,
  { operation, bizCode, skipWhen, filters, sourceList }: WxtPagedReportRequest,
  readFields: (raw: Row) => Fields | null,
) {
  const offset = args.offset ?? 0;
  const { windowDays, model } = SUMMARY_ATTRIBUTION;

  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== accountId ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const today = await readLocalDay();
    const start_date = args.startDate ?? args.endDate ?? today;
    const end_date = args.endDate ?? start_date;
    if (start_date > end_date || end_date > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const isRt = start_date === today && end_date === today;
    const mode = isRt ? 'realtime' : 'settled';
    if (args.expected_mode !== undefined && args.expected_mode !== mode) throw new CdpPageError('REPORT_FILTER_INVALID');

    const resolved = typeof bizCode === 'function' ? await bizCode(post) : { bizCode };
    const skipped = skipWhen?.(resolved) === true;
    const requestFilters = skipped ? null : typeof filters === 'function'
      ? await filters({ ...resolved, post, start_date, end_date, isRt }) : filters;
    const data: WxtEntityReportPage<Row> = requestFilters === null ? { list: [], count: 0 } : (await post<{ data: WxtEntityReportPage<Row> }>(operation, resolved.bizCode, {
      offset, pageSize: PAGE_SIZE, ...requestFilters,
      rptQuery: wxtEntityReportQuery(sourceList, start_date, end_date, isRt),
    })).data;
    const rows = (data.list ?? []).flatMap(raw => {
      if (!raw) return [];
      const fields = readFields(raw);
      if (fields === null) return [];
      const metrics = raw.metrics ? readSceneSummaryMetrics(raw.metrics) : null;
      return [{ ...fields,
        metrics: metrics && Object.values(metrics).some(value => value !== null) ? metrics : null }];
    });
    const reported_rows = data.list?.length ?? null;
    const canAdvance = reported_rows === PAGE_SIZE && offset <= Number.MAX_SAFE_INTEGER - PAGE_SIZE;
    const next_offset = canAdvance && (data.count === null || offset + PAGE_SIZE < data.count) ? offset + PAGE_SIZE : null;
    const result = {
      tab_id: tabId, ...identity, start_date, end_date, mode,
      attribution_window_days: windowDays, attribution_model: model,
      offset, page_size: PAGE_SIZE, total_count: data.count, next_offset,
      status: rows.length ? 'results' as const : reported_rows === 0 || data.count === 0 ? 'empty' as const : 'unavailable' as const,
      reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, rows,
    };
    return { result, keywordScoreLookup: data.keywordScoreLookup, requestFilters, scene: resolved.scene };
  });
}

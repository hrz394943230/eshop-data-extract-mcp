import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { readWxtReportOwner, SUMMARY_ATTRIBUTION, SUMMARY_METRIC_FIELDS } from '../wxt/api/client.js';
import type { CampaignTrendReportPage } from '../wxt/api/types.js';
import { SCENE_CONFIG } from '../wxt/config.js';
import { readSceneSummaryMetrics } from '../wxt/normalize/overview-scene.js';
import { hasWxtReportContinuation, wxtPagedReportInputFields } from './wxt-entity-page.js';
import { readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtReportDate, wxtReportMetricsSchema } from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

const PAGE_SIZE = 10;
const { offset, expected_mode, ...reportInput } = wxtPagedReportInputFields;
const trendInput = z.strictObject({
  ...reportInput,
  campaign_id: wxtEntityIdSchema,
  adgroup_id: wxtEntityIdSchema.optional(),
});

export const wxtTrendTopicsInput = trendInput.extend({ offset, expected_mode }).refine(
  args => !args.offset || hasWxtReportContinuation(args),
  { path: ['offset'], message: '续页须同时提供 startDate、endDate、expected_identity 和 expected_mode' },
);
export const wxtTrendKeywordsInput = trendInput;

const trendResult = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: z.literal('search'),
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema.nullable(),
  start_date: wxtReportDate, end_date: wxtReportDate, mode: z.enum(['realtime', 'settled']),
  attribution_window_days: z.literal(SUMMARY_ATTRIBUTION.windowDays), attribution_model: z.literal(SUMMARY_ATTRIBUTION.model),
  status: z.enum(['results', 'not_found', 'empty', 'unavailable']),
  reported_rows: z.int().min(0).max(PAGE_SIZE).nullable(), skipped_rows: z.int().min(0).max(PAGE_SIZE),
});

export const wxtTrendTopicsOutput = trendResult.extend({
  offset: z.int().nonnegative(), page_size: z.literal(PAGE_SIZE), total_count: z.int().nonnegative().nullable(),
  next_offset: z.int().nonnegative().nullable(), rows: z.array(z.strictObject({
    topic_name: z.string(), theme_tips: z.string().nullable(), metrics: wxtReportMetricsSchema,
  })).max(PAGE_SIZE),
});
export const wxtTrendKeywordsOutput = trendResult.extend({
  order_by: z.literal('gmv_desc'), limit: z.literal(PAGE_SIZE), rows: z.array(z.strictObject({
    rank: z.int().min(1).max(PAGE_SIZE), keyword: z.string(), theme_tips: z.string().nullable(),
    shielded: z.boolean().nullable(), metrics: wxtReportMetricsSchema,
  })).max(PAGE_SIZE),
});

async function readTrendReport(args: z.infer<typeof wxtTrendTopicsInput>, operation: 'trendTopics' | 'trendKeywords') {
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id?.replace(/^0+/, '');
  const rowOffset = args.offset ?? 0;
  const { bizCode } = SCENE_CONFIG.search;
  const { windowDays, model } = SUMMARY_ATTRIBUTION;

  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const today = await readLocalDay();
    const startDate = args.startDate ?? args.endDate ?? today;
    const endDate = args.endDate ?? startDate;
    if (startDate > endDate || endDate > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const fromRealTime = startDate === today && endDate === today;
    const mode = fromRealTime ? 'realtime' as const : 'settled' as const;
    if (args.expected_mode && args.expected_mode !== mode) throw new CdpPageError('REPORT_FILTER_INVALID');

    const context = { tab_id: tabId, ...identity, scene: 'search' as const, campaign_id: campaignId, adgroup_id: adgroupId ?? null,
      start_date: startDate, end_date: endDate, mode, attribution_window_days: windowDays, attribution_model: model };
    // Trend topics/keywords only exist for keyword promotion campaigns.
    if (await inferWxtCampaignScene(post, campaignId) !== 'search') {
      return { ...context, status: 'empty' as const, reported_rows: 0, skipped_rows: 0, total: 0, rows: [] };
    }
    if (!await readWxtReportOwner(post, bizCode, campaignId, adgroupId)) {
      return { ...context, status: 'not_found' as const, reported_rows: null, skipped_rows: 0, total: null, rows: [] };
    }
    const topics = operation === 'trendTopics';
    const { data } = await post<{ data: CampaignTrendReportPage }>(operation, bizCode, {
      startTime: startDate, endTime: endDate, fromRealTime, splitType: 'sum', byPage: true,
      strategyCampaignIdIn: [campaignId], ...(adgroupId && { strategyAdgroupIdIn: [adgroupId] }),
      strategyBidwordIdIn: [6], isAutoMatchedIn: [24], pageSize: PAGE_SIZE, offset: rowOffset,
      queryDomains: ['account', 'campaign', topics ? 'theme' : 'word'],
      sourceList: [topics ? 'theme_campare' : 'theme_top_keyword'],
      queryFieldIn: [topics ? 'trendThemeName' : 'originalWord', ...SUMMARY_METRIC_FIELDS],
      ...(!topics && { disPlaySystemWord: true, orderField: 'alipayInshopAmt', orderBy: 'desc' }),
      effectEqual: String(windowDays), unifyType: model,
    });
    const rows = (data.list ?? []).flatMap((row, index) => {
      const name = readWxtReportText(row?.name);
      if (!row || !name || name.includes('[redacted]')) return [];
      return [{ name, rank: index + 1, theme_tips: readWxtReportText(row.themeTips), shielded: row.shielded,
        metrics: readSceneSummaryMetrics(row.metrics) }];
    });
    const reported_rows = data.list?.length ?? null;
    const status = rows.length ? 'results' as const : reported_rows === 0 || data.count === 0 ? 'empty' as const : 'unavailable' as const;
    return { ...context, status, reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, total: data.count, rows };
  });
}

export async function wxtTrendTopicsTool(args: z.infer<typeof wxtTrendTopicsInput>): Promise<z.infer<typeof wxtTrendTopicsOutput>> {
  const { rows, total, ...result } = await readTrendReport(args, 'trendTopics');
  const offset = args.offset ?? 0;
  const after = offset + PAGE_SIZE;
  const hasNext = result.reported_rows === PAGE_SIZE && Number.isSafeInteger(after) && (total === null || after < total);
  return { ...result, offset, page_size: PAGE_SIZE, total_count: total, next_offset: hasNext ? after : null,
    rows: rows.map(({ name, theme_tips, metrics }) => ({ topic_name: name, theme_tips, metrics })) };
}

export async function wxtTrendKeywordsTool(args: z.infer<typeof wxtTrendKeywordsInput>): Promise<z.infer<typeof wxtTrendKeywordsOutput>> {
  const { rows, total: _total, ...result } = await readTrendReport(args, 'trendKeywords');
  return { ...result, order_by: 'gmv_desc', limit: PAGE_SIZE,
    rows: rows.map(({ rank, name, theme_tips, shielded, metrics }) => ({ rank, keyword: name, theme_tips, shielded, metrics })) };
}

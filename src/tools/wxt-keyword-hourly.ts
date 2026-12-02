import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { SUMMARY_ATTRIBUTION, SUMMARY_METRIC_FIELDS } from '../wxt/api/client.js';
import type { KeywordHourlyReportRow, KeywordReportRow, WxtEntityReportPage } from '../wxt/api/types.js';
import { PAGE_SIZE, SCENE_CONFIG } from '../wxt/config.js';
import { readSceneSummaryMetrics } from '../wxt/normalize/overview-scene.js';
import { wxtEntityReportQuery } from './wxt-entity-page.js';
import { wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema, wxtReportDate, wxtReportMetricsSchema } from './wxt-reports.js';

export const wxtKeywordHourlyInput = z.strictObject({
  ...wxtGetAccountSchema,
  campaign_id: wxtEntityIdSchema,
  adgroup_id: wxtEntityIdSchema,
  keyword_id: wxtEntityIdSchema,
  keyword_page_offset: z.int().nonnegative().optional().describe('关键词所在的分页偏移量，默认为首页'),
  expected_identity: wxtExpectedIdentitySchema.optional(),
});

export const wxtKeywordHourlyOutput = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: z.literal('search'),
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema, keyword_id: wxtEntityIdSchema,
  date: wxtReportDate, mode: z.literal('realtime'),
  attribution_window_days: z.literal(SUMMARY_ATTRIBUTION.windowDays),
  attribution_model: z.literal(SUMMARY_ATTRIBUTION.model),
  status: z.enum(['results', 'empty', 'keyword_not_on_page', 'unavailable']),
  rows: z.array(z.strictObject({ hour: z.int().min(0).max(23), metrics: wxtReportMetricsSchema })).max(24),
});

export async function wxtKeywordHourlyTool(args: z.infer<typeof wxtKeywordHourlyInput>): Promise<z.infer<typeof wxtKeywordHourlyOutput>> {
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id.replace(/^0+/, '');
  const keywordId = args.keyword_id.replace(/^0+/, '');
  const { bizCode } = SCENE_CONFIG.search;
  const { windowDays, model } = SUMMARY_ATTRIBUTION;
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const date = await readLocalDay();
    const context = { tab_id: tabId, ...identity, scene: 'search' as const, campaign_id: campaignId, adgroup_id: adgroupId,
      keyword_id: keywordId, date, mode: 'realtime' as const, attribution_window_days: windowDays, attribution_model: model };
    const { data: page } = await post<{ data: WxtEntityReportPage<KeywordReportRow> }>('keywordMembership', bizCode, {
      campaignIdList: [campaignId], adgroupIdList: [adgroupId], offset: args.keyword_page_offset ?? 0, pageSize: PAGE_SIZE,
      rptQuery: wxtEntityReportQuery(['adgroup_detail', 'bidword_list'], date, date, true),
    });
    const matches = page.list?.filter(row => row?.keywordId === keywordId && row.campaignId === campaignId && row.adgroupId === adgroupId);
    if (matches?.length !== 1) {
      const pageReadable = page.list !== null && page.list.every(row => row !== null);
      return { ...context, status: pageReadable && !matches?.length ? 'keyword_not_on_page' : 'unavailable', rows: [] };
    }
    const { data } = await post<{ data: KeywordHourlyReportRow[] | null }>('keywordHourly', bizCode, {
      queryDomains: ['date', 'word'], byPage: false, fromRealTime: true, splitType: 'hour', source: 'campaign_detail',
      startTime: date, endTime: date, strategyCampaignIdIn: [campaignId], strategyAdgroupIdIn: [adgroupId],
      bidWordTypeIn: ['word'], strategyBidwordIdIn: [keywordId], queryFieldIn: SUMMARY_METRIC_FIELDS,
      unifyType: model, effectEqual: String(windowDays),
    });
    const rows = (data ?? []).map(row => ({ hour: row.hour, metrics: readSceneSummaryMetrics(row.metrics) }));
    return { ...context, status: rows.length ? 'results' : data === null ? 'unavailable' : 'empty', rows };
  });
}

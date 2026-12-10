import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { POTENTIAL_KEYWORD_METRICS, readWxtReportOwner } from '../wxt/api/client.js';
import type { PotentialKeywordReportRow } from '../wxt/api/types.js';
import { SCENE_CONFIG } from '../wxt/config.js';
import { readDecimal, readReportCount, readSceneSummaryMetrics } from '../wxt/normalize/overview-scene.js';
import { daysBefore } from '../wxt/utils/time.js';
import { readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema, wxtReportDate,
  wxtReportMetricsSchema } from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

const limit = z.int().min(1).max(200);
export const wxtPotentialKeywordsInput = z.strictObject({
  ...wxtGetAccountSchema, campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema,
  expected_identity: wxtExpectedIdentitySchema.optional(), startDate: wxtReportDate.optional(), endDate: wxtReportDate.optional(),
  include_potential_index: z.boolean().optional().describe('当该账号的原生报表包含潜力指数时设为 true'),
  limit: limit.default(100),
});
export const wxtPotentialKeywordsOutput = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: z.literal('search'),
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema, start_date: wxtReportDate, end_date: wxtReportDate,
  limit, status: z.enum(['results', 'not_found', 'empty', 'unavailable']),
  reported_rows: z.int().min(0).max(1000).nullable(), skipped_rows: z.int().min(0).max(1000), truncated: z.boolean(),
  rows: z.array(z.strictObject({
    keyword: z.string(), shielded: z.boolean().nullable(), potential_index: z.number().nullable(),
    metrics: wxtReportMetricsSchema.omit({ gmv: true, order_count: true }).extend({
      item_favorites: z.int().nonnegative().nullable(), shop_favorites: z.int().nonnegative().nullable(),
      favorites_and_carts: z.int().nonnegative().nullable(),
    }),
  })).max(200),
});

export async function wxtPotentialKeywordsTool(args: z.infer<typeof wxtPotentialKeywordsInput>): Promise<z.infer<typeof wxtPotentialKeywordsOutput>> {
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id.replace(/^0+/, '');
  const { bizCode } = SCENE_CONFIG.search;
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const today = await readLocalDay();
    const startDate = args.startDate ?? args.endDate ?? daysBefore(today, 7);
    const endDate = args.endDate ?? args.startDate ?? daysBefore(today, 1);
    if (startDate > endDate || endDate >= today || startDate < daysBefore(today, 90)) throw new CdpPageError('REPORT_FILTER_INVALID');
    const context = { tab_id: tabId, ...identity, scene: 'search' as const, campaign_id: campaignId, adgroup_id: adgroupId,
      start_date: startDate, end_date: endDate, limit: args.limit };
    // Potential keywords only exist for keyword promotion campaigns.
    if (await inferWxtCampaignScene(post, campaignId) !== 'search') {
      return { ...context, status: 'empty', reported_rows: 0, skipped_rows: 0, truncated: false, rows: [] };
    }
    if (!await readWxtReportOwner(post, bizCode, campaignId, adgroupId)) {
      return { ...context, status: 'not_found', reported_rows: null, skipped_rows: 0, truncated: false, rows: [] };
    }
    const { data } = await post<{ data: Array<PotentialKeywordReportRow | null> | null }>('potentialKeywords', bizCode, {
      campaignId, adgroupId, startTime: startDate, endTime: endDate,
      queryFieldIn: [...POTENTIAL_KEYWORD_METRICS, ...(args.include_potential_index ? ['potentialIndex'] : [])],
    });
    const available = (data ?? []).flatMap(row => {
      const word = readWxtReportText(row?.word);
      if (!row || !word || word.includes('[redacted]')) return [];
      const { gmv: _gmv, order_count: _order_count, ...metrics } = readSceneSummaryMetrics(row.metrics);
      return [{ keyword: word, shielded: row.shielded, potential_index: args.include_potential_index ? readDecimal(row.potentialIndex) : null,
        metrics: { ...metrics, item_favorites: readReportCount(row.itemFavorites), shop_favorites: readReportCount(row.shopFavorites),
          favorites_and_carts: readReportCount(row.favoritesAndCarts) } }];
    });
    const reported_rows = data?.length ?? null;
    return { ...context, status: available.length ? 'results' : reported_rows === 0 ? 'empty' : 'unavailable', reported_rows,
      skipped_rows: (reported_rows ?? 0) - available.length, truncated: available.length > args.limit, rows: available.slice(0, args.limit) };
  });
}

import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { readWxtReportOwner } from '../wxt/api/client.js';
import { SCENE_CONFIG } from '../wxt/config.js';
import { readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema } from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

export const wxtNegativeKeywordsInput = z.strictObject({
  ...wxtGetAccountSchema,
  campaign_id: wxtEntityIdSchema,
  adgroup_id: wxtEntityIdSchema.optional(),
  expected_identity: wxtExpectedIdentitySchema.optional(),
  limit: z.number().int().min(1).max(200).default(100),
});
export const wxtNegativeKeywordsOutput = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: z.literal('search'),
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema.nullable(), scope: z.enum(['campaign', 'adgroup']),
  limit: z.number().int().min(1).max(200), status: z.enum(['results', 'empty', 'not_found', 'unavailable']),
  reported_rows: z.number().int().min(0).max(1000).nullable(), truncated: z.boolean(),
  rows: z.array(z.strictObject({ word: z.string().max(160), match_scope: z.enum(['exact', 'contains']),
    block_type: z.union([z.string(), z.number()]).nullable() })).max(200),
});

type NegativeKeywordReply = { rows: Array<{ word?: string; matchScope: 'exact' | 'contains'; blockType?: string | number }>; reportedRows: number };

export async function wxtNegativeKeywordsTool(args: z.infer<typeof wxtNegativeKeywordsInput>): Promise<z.infer<typeof wxtNegativeKeywordsOutput>> {
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id?.replace(/^0+/, '');
  const { bizCode } = SCENE_CONFIG.search;

  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const context = { tab_id: tabId, ...identity, scene: 'search' as const, campaign_id: campaignId,
      adgroup_id: adgroupId ?? null, scope: adgroupId ? 'adgroup' as const : 'campaign' as const, limit: args.limit };
    // Negative keywords only exist for keyword promotion campaigns.
    if (await inferWxtCampaignScene(post, campaignId) !== 'search') {
      return { ...context, status: 'empty', reported_rows: 0, truncated: false, rows: [] };
    }
    const filter = { campaignId, ...(adgroupId && { adgroupId }) };
    if (!await readWxtReportOwner(post, bizCode, campaignId, adgroupId)) {
      return { ...context, status: 'not_found', reported_rows: null, truncated: false, rows: [] };
    }
    const { data } = await post<{ data: NegativeKeywordReply }>('negativeKeywords', bizCode, filter);
    const rows = data.rows.flatMap(row => {
      if (!row.word || row.word.includes('[redacted]')) return [];
      return [{ word: row.word, match_scope: row.matchScope,
        block_type: typeof row.blockType === 'number' ? row.blockType : readWxtReportText(row.blockType) }];
    }).slice(0, args.limit);
    return { ...context, status: rows.length ? 'results' : data.reportedRows ? 'unavailable' : 'empty',
      reported_rows: data.reportedRows, truncated: rows.length !== data.reportedRows, rows };
  });
}

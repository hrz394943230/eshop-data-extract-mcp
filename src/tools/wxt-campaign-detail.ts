import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import type { CampaignDetail } from '../wxt/api/types.js';
import { ALL_SCENES, SCENE_CONFIG } from '../wxt/config.js';
import { readDecimal } from '../wxt/normalize/overview-scene.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema } from './wxt-reports.js';

const scene = z.enum(ALL_SCENES);
const platformCode = z.union([z.string(), z.number()]).nullable();

export const wxtCampaignDetailInput = z.strictObject({
  ...wxtGetAccountSchema,
  campaign_id: wxtEntityIdSchema.describe('计划 ID，可从 wxt_list_campaign_page 取得'),
  scene: scene.optional().describe('计划所属营销场景，默认 onesite'),
  expected_identity: wxtExpectedIdentitySchema.optional().describe('可传列表所在商家的账号和会员标识，以验证读到同一身份'),
});

export const wxtCampaignDetailOutput = z.strictObject({
  tab_id: z.string(), account_id: z.string(), member_id: z.string().nullable(),
  scene, scene_name: z.string(), campaign_id: wxtEntityIdSchema,
  status: z.enum(['found', 'not_found']),
  campaign: z.strictObject({
    name: z.string().nullable(), campaign_group_id: wxtEntityIdSchema.nullable(),
    online_status: platformCode, display_status: platformCode, promotion_model: platformCode,
    budget: z.strictObject({
      mode: platformCode, period: platformCode, base_daily_yuan: z.number().nullable(), total_yuan: z.number().nullable(),
    }),
    bidding: z.strictObject({
      type: platformCode, type_v2: platformCode, target_v2: platformCode, optimize_target: platformCode,
      constraint_type: platformCode, constraint_value: platformCode,
    }),
  }).nullable(),
});

function readCode(value: string | number | undefined) {
  return typeof value === 'number' ? value : readWxtReportText(value);
}

export async function wxtGetCampaignDetailTool(args: z.infer<typeof wxtCampaignDetailInput>): Promise<z.infer<typeof wxtCampaignDetailOutput>> {
  let scene = args.scene;
  const campaignId = args.campaign_id.replace(/^0+/, '');
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    scene ??= await inferWxtCampaignScene(post, campaignId);
    const { bizCode, name: sceneName } = SCENE_CONFIG[scene];
    const context = { tab_id: tabId, ...identity, scene, scene_name: sceneName, campaign_id: campaignId };
    const { data } = await post<{ data: CampaignDetail | null }>('campaignDetail', bizCode, { campaignId });
    if (data === null) return { ...context, status: 'not_found', campaign: null };
    if (data.campaignId !== campaignId) throw new CdpPageError('PAGE_READ_FAILED');
    return { ...context, status: 'found', campaign: {
      name: readWxtReportText(data.campaignName), campaign_group_id: readWxtEntityId(data.campaignGroupId),
      online_status: readCode(data.onlineStatus), display_status: readCode(data.displayStatus),
      promotion_model: readCode(data.promotionModel),
      budget: { mode: readCode(data.dmcType), period: readCode(data.budgetPeriod),
        base_daily_yuan: readDecimal(data.dayBudget), total_yuan: readDecimal(data.totalBudget) },
      bidding: { type: readCode(data.bidType), type_v2: readCode(data.bidTypeV2), target_v2: readCode(data.bidTargetV2),
        optimize_target: readCode(data.optimizeTarget), constraint_type: readCode(data.constraintType),
        constraint_value: readCode(data.constraintValue) },
    } };
  });
}

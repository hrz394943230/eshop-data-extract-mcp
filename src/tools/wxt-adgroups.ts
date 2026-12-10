import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import type { AdgroupDetail, AdgroupReportRow } from '../wxt/api/types.js';
import { ALL_SCENES, SCENE_CONFIG } from '../wxt/config.js';
import { readDecimal } from '../wxt/normalize/overview-scene.js';
import {
  readWxtEntityPage, readWxtEntityPlatformCode, wxtEntityPageInput, wxtEntityPageOutputFields,
  wxtEntityPlatformCode, wxtEntityReportRowFields,
} from './wxt-entity-page.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema } from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

const scene = z.enum(ALL_SCENES);
export const wxtAdgroupDetailInput = z.strictObject({
  ...wxtGetAccountSchema,
  campaign_id: wxtEntityIdSchema.describe('推广单元所属的计划 ID'),
  adgroup_id: wxtEntityIdSchema.describe('推广单元 ID，可从 wxt_list_adgroup_report_page 取得'),
  scene: scene.optional().describe('推广单元所属场景，默认 onesite'),
  expected_identity: wxtExpectedIdentitySchema.optional().describe('使用已有结果中的 account_id 和 member_id 来核对账户'),
});

export const wxtAdgroupDetailOutput = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape,
  scene, scene_name: z.string(), campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema,
  status: z.enum(['found', 'not_found']),
  adgroup: z.strictObject({
    name: z.string().nullable(), campaign_name: z.string().nullable(),
    display_status: wxtEntityPlatformCode, promotion_type: wxtEntityPlatformCode,
    material_id: wxtEntityIdSchema.nullable(), material_name: z.string().nullable(),
    ocpc: z.strictObject({ enabled: z.boolean().nullable(), ratio_percent: z.number().nullable() }),
  }).nullable(),
});

function readOcpcEnabled(value: AdgroupDetail['ocpcEnabled']) {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

export async function wxtAdgroupDetailTool(args: z.infer<typeof wxtAdgroupDetailInput>): Promise<z.infer<typeof wxtAdgroupDetailOutput>> {
  let scene = args.scene;
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id.replace(/^0+/, '');
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post }) => {
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    scene ??= await inferWxtCampaignScene(post, campaignId);
    const { bizCode, name: sceneName } = SCENE_CONFIG[scene];
    const context = { tab_id: tabId, ...identity, scene, scene_name: sceneName, campaign_id: campaignId, adgroup_id: adgroupId };
    const { data } = await post<{ data: AdgroupDetail | null }>('adgroupDetail', bizCode, { campaignId, adgroupId });
    if (data === null) return { ...context, status: 'not_found', adgroup: null };
    if (data.campaignId !== campaignId || data.adgroupId !== adgroupId) throw new CdpPageError('PAGE_READ_FAILED');
    const materialName = readWxtReportText(data.materialName);
    return { ...context, status: 'found', adgroup: {
      name: readWxtReportText(data.name) ?? materialName,
      campaign_name: readWxtReportText(data.campaignName),
      display_status: readWxtEntityPlatformCode(data.displayStatus), promotion_type: readWxtEntityPlatformCode(data.promotionType),
      material_id: readWxtEntityId(data.materialId), material_name: materialName,
      ocpc: { enabled: readOcpcEnabled(data.ocpcEnabled), ratio_percent: readDecimal(data.ocpcRatio) },
    } };
  });
}

const adgroupRow = z.strictObject({
  ...wxtEntityReportRowFields,
  adgroup_id: wxtEntityIdSchema,
  name: z.string().nullable(),
  campaign_name: z.string().nullable(),
  display_status: wxtEntityPlatformCode,
  promotion_type: wxtEntityPlatformCode,
  material_id: wxtEntityIdSchema.nullable(),
  material_name: z.string().nullable(),
});

export const wxtAdgroupPageInput = wxtEntityPageInput('onesite', '所有推广单元');
export const wxtAdgroupPageOutput = z.strictObject({ ...wxtEntityPageOutputFields, rows: z.array(adgroupRow) });

export async function wxtAdgroupPageTool(args: z.infer<typeof wxtAdgroupPageInput>) {
  const { result } = await readWxtEntityPage(args, 'adgroupPage', 'onesite', (raw: AdgroupReportRow) => {
    if (!readWxtEntityId(raw.adgroupId)) return null;
    const materialName = readWxtReportText(raw.materialName);
    return {
      name: readWxtReportText(raw.name) ?? materialName,
      campaign_name: readWxtReportText(raw.campaignName),
      display_status: readWxtEntityPlatformCode(raw.displayStatus),
      promotion_type: readWxtEntityPlatformCode(raw.promotionType),
      material_id: readWxtEntityId(raw.materialId),
      material_name: materialName,
    };
  });
  return result;
}

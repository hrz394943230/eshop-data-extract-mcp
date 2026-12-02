import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { ALL_SCENES, SCENE_CONFIG } from '../wxt/config.js';
import type { CampaignGroupReportRow } from '../wxt/api/types.js';
import {
  hasWxtReportContinuation, readWxtPagedReport, wxtPagedReportInputFields, wxtPagedReportOutputFields,
} from './wxt-entity-page.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtReportMetricsSchema } from './wxt-reports.js';
import { readWxtMarketingScenes, wxtMarketingSceneCode, wxtSceneByBizCode } from './wxt-scenes.js';

const scene = z.enum(ALL_SCENES);
const bizCode = wxtMarketingSceneCode;
const bizCodes = z.array(bizCode);

export const wxtCampaignGroupPageInput = z.strictObject({
  ...wxtPagedReportInputFields,
  scenes: z.array(scene).optional().describe('所选营销场景，默认使用当前目录中适用于计划组筛选的全部场景'),
  biz_codes: bizCodes.optional().describe('使用场景目录中适用于计划组筛选的原码，可沿用上次返回的 biz_codes，与非空 scenes 二选一'),
  campaign_group_id: wxtEntityIdSchema.optional().describe('计划组 ID，与 name_like 二选一'),
  name_like: z.string().trim().min(1).optional().describe('按平台规则匹配计划组名称中的片段，与 campaign_group_id 二选一'),
  offset: wxtPagedReportInputFields.offset
    .describe('首页省略。续页传上一页的 next_offset，并带回 scenes 或 biz_codes、tab_id、日期、expected_identity、expected_mode 和 expected_biz_codes'),
  expected_biz_codes: bizCodes.optional().describe('续页使用上一页返回的 biz_codes，确保实际营销场景范围一致'),
}).refine(args => !args.campaign_group_id || !args.name_like, {
  path: ['name_like'], message: '计划组 ID 和名称片段只能选择一种查询条件',
}).refine(args => !args.scenes?.length || !args.biz_codes?.length, {
  path: ['biz_codes'], message: '营销场景别名和原码只能选择一种查询条件',
}).refine(args => !args.offset || ((args.scenes !== undefined || args.biz_codes !== undefined) &&
    args.expected_biz_codes !== undefined && hasWxtReportContinuation(args)), {
  path: ['offset'], message: '续页须提供 scenes 或 biz_codes、tab_id、startDate、endDate、expected_identity、expected_mode 和 expected_biz_codes',
});

export const wxtCampaignGroupPageOutput = z.strictObject({
  ...wxtPagedReportOutputFields,
  scenes: z.array(scene),
  biz_codes: bizCodes,
  campaign_group_id: wxtEntityIdSchema.nullable(),
  name_like: z.string().nullable(),
  rows: z.array(z.strictObject({
    campaign_group_id: wxtEntityIdSchema, name: z.string().nullable(), biz_code: bizCode,
    scene: scene.nullable(), scene_name: z.string().nullable(), pinned: z.boolean().nullable(),
    metrics: wxtReportMetricsSchema.nullable(),
  })),
});

function readPinned(value?: boolean | string | number) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return null;
}

export async function wxtCampaignGroupPageTool(args: z.infer<typeof wxtCampaignGroupPageInput>) {
  const scenes = [...new Set(args.scenes ?? [])];
  const campaign_group_id = args.campaign_group_id?.replace(/^0+/, '') ?? null;
  const name_like = args.name_like ?? null;
  const { result, requestFilters } = await readWxtPagedReport(args, {
    operation: 'campaignGroupPage', bizCode: 'universalBP', sourceList: ['campaign_group_list'],
    async filters(post) {
      const catalog = await readWxtMarketingScenes(post);
      const selected = [...new Set(args.biz_codes?.length ? args.biz_codes : scenes.map(key => SCENE_CONFIG[key].bizCode))];
      const allowed = new Set(catalog.filter(entry => entry.campaign_group_filter).map(entry => entry.biz_code));
      if (selected.some(code => !allowed.has(code))) throw new CdpPageError('PERMISSION_DENIED');
      const bizCodeList = selected.length ? selected : [...allowed];
      if (args.expected_biz_codes !== undefined) {
        const expected = new Set(args.expected_biz_codes);
        if (expected.size !== bizCodeList.length || !bizCodeList.every(code => expected.has(code))) {
          throw new CdpPageError('REPORT_FILTER_INVALID');
        }
      }
      if (!bizCodeList.length) return null;
      return {
        bizCodeList,
        ...(campaign_group_id !== null && { campaignGroupId: campaign_group_id }),
        ...(name_like !== null && { campaignGroupNameLike: name_like }),
      };
    },
  }, (raw: CampaignGroupReportRow) => {
    const groupId = readWxtEntityId(raw.campaignGroupId);
    const code = bizCode.safeParse(readWxtReportText(raw.bizCode));
    if (!groupId || !code.success) return null;
    const scene = wxtSceneByBizCode.get(code.data) ?? null;
    return {
      campaign_group_id: groupId, name: readWxtReportText(raw.name), biz_code: code.data,
      scene, scene_name: scene === null ? null : SCENE_CONFIG[scene].name, pinned: readPinned(raw.topStatus),
    };
  });
  return { ...result, scenes, biz_codes: bizCodes.parse(requestFilters?.bizCodeList ?? []), campaign_group_id, name_like };
}

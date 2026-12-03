import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { MARKETING_SCENE_COMPONENT, type WxtReportPost } from '../wxt/api/client.js';
import { ALL_SCENES, SCENE_CONFIG, type SceneKey } from '../wxt/config.js';
import { readWxtReportText, wxtExpectedIdentitySchema, wxtGetAccountSchema } from './wxt-reports.js';

export const wxtMarketingSceneCode = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
export const wxtSceneByBizCode = new Map<string, SceneKey>(ALL_SCENES.map(key => [SCENE_CONFIG[key].bizCode, key]));

const catalogEntry = z.strictObject({ code: wxtMarketingSceneCode, name: z.string().nullish() });
const catalogSchema = z.array(catalogEntry);
const sceneList = z.array(z.strictObject({
  biz_code: wxtMarketingSceneCode, scene: z.enum(ALL_SCENES).nullable(), name: z.string().nullable(),
  campaign_group_filter: z.boolean(),
}));

export async function readWxtMarketingScenes(post: WxtReportPost): Promise<z.infer<typeof sceneList>> {
  const { data } = await post<{ data: unknown }>('marketingScenes', 'universalBP', { componentCode: MARKETING_SCENE_COMPONENT });
  const catalog = catalogSchema.safeParse(data);
  if (!catalog.success) throw new CdpPageError('PAGE_READ_FAILED');
  const names = new Map<string, string | null>();
  for (const { code, name } of catalog.data) {
    if (!names.get(code)) names.set(code, readWxtReportText(name));
  }
  return [...names].map(([biz_code, name]) => {
    const scene = wxtSceneByBizCode.get(biz_code) ?? null;
    return { biz_code, scene, name: name ?? (scene === null ? null : SCENE_CONFIG[scene].name),
      campaign_group_filter: biz_code !== 'onebpUnion' };
  });
}

export const wxtListMarketingScenesInput = z.strictObject({ ...wxtGetAccountSchema });
export const wxtListMarketingScenesOutput = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scenes: sceneList,
});

export async function wxtListMarketingScenesTool(args: z.infer<typeof wxtListMarketingScenesInput>) {
  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post }) => ({
    tab_id: tabId, account_id: accountId, member_id: memberId ?? null, scenes: await readWxtMarketingScenes(post),
  }));
}

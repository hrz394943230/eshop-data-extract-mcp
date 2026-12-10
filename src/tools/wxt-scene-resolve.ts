import { CdpPageError } from '../cdp/page-errors.js';
import type { WxtReportPost } from '../wxt/api/client.js';
import { ALL_SCENES, SCENE_CONFIG, type SceneKey } from '../wxt/config.js';

/** Resolve a campaign's marketing scene from the platform instead of assuming a default. */
export async function inferWxtCampaignScene(post: WxtReportPost, campaignId: string): Promise<SceneKey> {
  for (const candidate of ALL_SCENES) {
    const { data } = await post<{ data: { campaignId?: unknown } | null }>(
      'campaignDetail', SCENE_CONFIG[candidate].bizCode, { campaignId });
    if (data && String(data.campaignId) === campaignId) return candidate;
  }
  throw new CdpPageError('PAGE_READ_FAILED');
}

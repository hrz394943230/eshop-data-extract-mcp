import { SOURCE, SCENE_CONFIG, ALL_SCENES, TOOL_VERSION, type SceneKey } from './config.js';
import { fetchSummary } from './api/client.js';
import { assertReportOutcome, reportSceneError, withWxtReportSession } from './api/cdp-session.js';
import { summaryToOverviewScene } from './normalize/overview-scene.js';
import { formatTimestamp, todayLocal } from './utils/time.js';
import type {
  OverviewResult,
  OverviewSceneData,
  SceneError,
  SceneOverviewMeta,
} from './api/types.js';

export interface GetOverviewParams {
  scenes?: string[];
  startDate?: string;
  endDate?: string;
  tabId?: string;
}

export async function getOverview(
  params: GetOverviewParams = {},
): Promise<OverviewResult> {
  const scenes = params.scenes ?? [...ALL_SCENES];
  const startDate = params.startDate ?? todayLocal();
  const endDate = params.endDate ?? startDate;

  if (startDate > endDate) {
    throw new Error(
      `INVALID_DATE_RANGE: startDate (${startDate}) 必须 <= endDate (${endDate})`,
    );
  }

  return withWxtReportSession(params.tabId, async ({ accountId, post }) => {
    const storeName = accountId.split(':')[0] || accountId;

    const sceneData: Record<string, OverviewSceneData> = {};
    const byScene: Record<string, SceneOverviewMeta> = {};
    const errors: SceneError[] = [];

    for (const sceneKey of new Set(scenes)) {
      const key = sceneKey as SceneKey;
      if (!Object.hasOwn(SCENE_CONFIG, key)) {
        errors.push({ scene: sceneKey, error: `未知场景: ${sceneKey}` });
        continue;
      }
      try {
        const summary = await fetchSummary(key, post, startDate, endDate, true, 'overview');
        sceneData[key] = summaryToOverviewScene(summary ?? {}, key);
        byScene[key] = { fetchedAt: formatTimestamp(), ...(summary === undefined && { empty: true }) };
      } catch (err) {
        errors.push(reportSceneError(sceneKey, err));
      }
    }

    assertReportOutcome(Object.keys(sceneData).length, errors);

    return {
      meta: {
        source: SOURCE,
        storeName,
        accountId,
        filters: { scenes, startDate, endDate },
        byScene,
        fetchedAt: formatTimestamp(),
        toolVersion: TOOL_VERSION,
        errors,
      },
      scenes: sceneData,
    };
  });
}

import { SOURCE, SCENE_CONFIG, ALL_SCENES, TOOL_VERSION, type SceneKey } from './config.js';
import { fetchSummary } from './api/client.js';
import { getValidWxtCookie, runWithWxtCookieRefresh } from './auth.js';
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

  const cookie = await getValidWxtCookie();
  const storeName = cookie.accountId.split(':')[0] || cookie.accountId;

  const sceneData: Record<string, OverviewSceneData> = {};
  const byScene: Record<string, SceneOverviewMeta> = {};
  const errors: SceneError[] = [];

  await Promise.all(
    scenes.map(async (sceneKey) => {
      const key = sceneKey as SceneKey;
      if (!(key in SCENE_CONFIG)) {
        errors.push({ scene: sceneKey, error: `未知场景: ${sceneKey}` });
        return;
      }
      try {
        const summary = await runWithWxtCookieRefresh(
          cookie,
          (activeCookie) => fetchSummary(
            key,
            activeCookie.cookieString,
            activeCookie.csrfId,
            startDate,
            endDate,
          ),
        );
        sceneData[key] = summaryToOverviewScene(summary, key);
        byScene[key] = { fetchedAt: formatTimestamp() };
      } catch (err) {
        errors.push({
          scene: sceneKey,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );

  if (Object.keys(sceneData).length === 0 && errors.length > 0) {
    throw new Error(
      `NO_DATA: 所有场景数据获取失败 - ${errors
        .map((e) => `${e.scene}: ${e.error}`)
        .join('; ')}`,
    );
  }

  return {
    meta: {
      source: SOURCE,
      storeName,
      accountId: cookie.accountId,
      filters: { scenes, startDate, endDate },
      byScene,
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      errors,
    },
    scenes: sceneData,
  };
}

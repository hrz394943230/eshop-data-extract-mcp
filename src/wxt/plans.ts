import {
  SOURCE,
  SCENE_CONFIG,
  ALL_SCENES,
  TOOL_VERSION,
  PLAN_COLUMNS,
  type SceneKey,
} from './config.js';
import { fetchPlans } from './api/client.js';
import { getValidWxtCookie, runWithWxtCookieRefresh } from './auth.js';
import { campaignToPlanRow } from './normalize/plan-row.js';
import { formatTimestamp, todayLocal } from './utils/time.js';
import type {
  PlansResult,
  PlanRow,
  SceneError,
  ScenePlansMeta,
} from './api/types.js';

export interface GetPlansParams {
  scenes?: string[];
  startDate?: string;
  endDate?: string;
  statusList?: string[];
  itemIds?: string[];
}

export async function getPlans(params: GetPlansParams = {}): Promise<PlansResult> {
  const scenes = params.scenes ?? [...ALL_SCENES];
  const startDate = params.startDate ?? todayLocal();
  const endDate = params.endDate ?? startDate;
  const statusList = params.statusList ?? ['start'];
  const itemIds = params.itemIds?.filter(Boolean);
  const itemIdSet = itemIds?.length ? new Set(itemIds) : undefined;

  if (startDate > endDate) {
    throw new Error(
      `INVALID_DATE_RANGE: startDate (${startDate}) 必须 <= endDate (${endDate})`,
    );
  }

  const cookie = await getValidWxtCookie();
  const storeName = cookie.accountId.split(':')[0] || cookie.accountId;

  const allRows: PlanRow[] = [];
  const byScene: Record<string, ScenePlansMeta> = {};
  const errors: SceneError[] = [];

  await Promise.all(
    scenes.map(async (sceneKey) => {
      const key = sceneKey as SceneKey;
      if (!(key in SCENE_CONFIG)) {
        errors.push({ scene: sceneKey, error: `未知场景: ${sceneKey}` });
        return;
      }
      try {
        const { items, totalCount } = await runWithWxtCookieRefresh(
          cookie,
          (activeCookie) => fetchPlans(
            key,
            activeCookie.cookieString,
            activeCookie.csrfId,
            startDate,
            endDate,
            statusList,
          ),
        );
        const rows = items
          .map((c) => campaignToPlanRow(c, key))
          .filter((row) => !itemIdSet || itemIdSet.has(row.item_id));
        allRows.push(...rows);
        byScene[key] = { totalCount, fetchedCount: rows.length };
      } catch (err) {
        errors.push({
          scene: sceneKey,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );

  if (Object.keys(byScene).length === 0 && errors.length > 0) {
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
      filters: {
        scenes,
        startDate,
        endDate,
        statusList,
        ...(itemIds?.length ? { itemIds } : {}),
      },
      byScene,
      columns: PLAN_COLUMNS,
      loadSnippet: "df = pd.DataFrame(json.load(open('保存路径见 [TRUNCATED] 提示'))['rows'])",
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      errors,
    },
    rows: allRows,
  };
}

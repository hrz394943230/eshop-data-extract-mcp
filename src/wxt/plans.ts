import {
  SOURCE,
  SCENE_CONFIG,
  ALL_SCENES,
  TOOL_VERSION,
  PLAN_COLUMNS,
  type SceneKey,
} from './config.js';
import { fetchPlans } from './api/client.js';
import { assertReportOutcome, reportSceneError, withWxtReportSession } from './api/cdp-session.js';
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
  tabId?: string;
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

  return withWxtReportSession(params.tabId, async ({ accountId, post }) => {
    const storeName = accountId.split(':')[0] || accountId;

    const allRows: PlanRow[] = [];
    const byScene: Record<string, ScenePlansMeta> = {};
    const errors: SceneError[] = [];

    for (const sceneKey of new Set(scenes)) {
      const key = sceneKey as SceneKey;
      if (!Object.hasOwn(SCENE_CONFIG, key)) {
        errors.push({ scene: sceneKey, error: `未知场景: ${sceneKey}` });
        continue;
      }
      try {
        const { items, totalCount } = await fetchPlans(key, post, startDate, endDate, statusList);
        const rows = items
          .map((c) => campaignToPlanRow(c, key))
          .filter((row) => !itemIdSet || itemIdSet.has(row.item_id));
        allRows.push(...rows);
        byScene[key] = { totalCount, fetchedCount: rows.length };
      } catch (err) {
        errors.push(reportSceneError(sceneKey, err));
      }
    }

    assertReportOutcome(Object.keys(byScene).length, errors);

    return {
      meta: {
        source: SOURCE,
        storeName,
        accountId,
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
  });
}

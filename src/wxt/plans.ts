import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SOURCE,
  SCENE_CONFIG,
  ALL_SCENES,
  PREVIEW_ROWS,
  TOOL_VERSION,
  PLAN_COLUMNS,
  type SceneKey,
} from './config.js';
import { DEFAULT_PLANS_DIR } from '../config.js';
import { getValidCookie } from '../cookie/manager.js';
import { fetchPlans } from './api/client.js';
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
  save_file_dir?: string;
}

/**
 * 生成落盘文件名。
 * 单日：{store}_{yyyyMMdd}_{HHmmss}.json
 * 跨日：{store}_{startYMD}_{endYMD}_{HHmmss}.json
 */
function buildFileName(storeName: string, startDate: string, endDate: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const safeName = storeName.replace(/[<>:"/\\|?*\s]+/g, '_');
  const startYmd = startDate.replace(/-/g, '');
  const endYmd = endDate.replace(/-/g, '');
  const datePart = startDate === endDate ? startYmd : `${startYmd}_${endYmd}`;
  return `${safeName}_${datePart}_${hms}.json`;
}

/**
 * 从所有行中按场景轮询取前 N 条作为预览。
 * 保证每个有数据的场景至少出现 1 条（如果总行数允许）。
 */
function pickPreviewRows(rows: PlanRow[], scenes: string[], limit: number): PlanRow[] {
  if (rows.length <= limit) return rows;

  const byScene = new Map<string, PlanRow[]>();
  for (const r of rows) {
    const list = byScene.get(r.scene) ?? [];
    list.push(r);
    byScene.set(r.scene, list);
  }

  const result: PlanRow[] = [];
  const cursors = new Map<string, number>();

  // 按请求的场景顺序轮询
  while (result.length < limit) {
    let added = false;
    for (const s of scenes) {
      if (result.length >= limit) break;
      const list = byScene.get(s);
      if (!list) continue;
      const idx = cursors.get(s) ?? 0;
      if (idx < list.length) {
        result.push(list[idx]);
        cursors.set(s, idx + 1);
        added = true;
      }
    }
    if (!added) break;
  }

  return result;
}

export async function getPlans(params: GetPlansParams = {}): Promise<PlansResult> {
  const scenes = params.scenes ?? [...ALL_SCENES];
  const startDate = params.startDate ?? todayLocal();
  const endDate = params.endDate ?? startDate;
  const statusList = params.statusList ?? ['start'];

  if (startDate > endDate) {
    throw new Error(
      `INVALID_DATE_RANGE: startDate (${startDate}) 必须 <= endDate (${endDate})`,
    );
  }

  const saveDir = params.save_file_dir ?? DEFAULT_PLANS_DIR;
  if (!path.isAbsolute(saveDir)) {
    throw new Error(
      `INVALID_PATH: save_file_dir must be absolute, got: ${saveDir}`,
    );
  }

  const cookie = await getValidCookie('wxt');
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
        const { items, totalCount } = await fetchPlans(
          key,
          cookie.cookieString,
          cookie.csrfId,
          startDate,
          endDate,
          statusList,
        );
        const rows = items.map((c) => campaignToPlanRow(c, key));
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

  // --- 每次必落盘 ---
  const fileName = buildFileName(storeName, startDate, endDate);
  const filePath = path.join(saveDir, fileName);
  await fs.mkdir(saveDir, { recursive: true });

  const fullResult: PlansResult = {
    meta: {
      source: SOURCE,
      storeName,
      accountId: cookie.accountId,
      filters: { scenes, startDate, endDate, statusList },
      byScene,
      columns: PLAN_COLUMNS,
      loadSnippet: "df = pd.DataFrame(json.load(open(path))['rows'])",
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      errors,
      savedTo: filePath,
    },
    rows: allRows,
  };

  await fs.writeFile(filePath, JSON.stringify(fullResult, null, 2));

  // 返回预览
  const previewRows = pickPreviewRows(allRows, scenes, PREVIEW_ROWS);

  return {
    meta: {
      ...fullResult.meta,
      previewOnly: allRows.length > PREVIEW_ROWS,
    },
    rows: previewRows,
  };
}

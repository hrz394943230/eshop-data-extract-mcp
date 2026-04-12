import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SCENE_CONFIG,
  ALL_SCENES,
  MAX_PLANS,
  MAX_PLANS_UPPER_BOUND,
  MAX_PREVIEW_ROWS,
  TOOL_VERSION,
  type SceneKey,
} from './config.js';
import { getValidCookie } from './cookie/manager.js';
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
  maxPlans?: number;
  previewRows?: number;
  save_file_path?: string;
}

const DEFAULT_PREVIEW_ROWS = 5;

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

  const rawMax = params.maxPlans ?? MAX_PLANS;
  const maxPlans = Math.min(Math.max(rawMax, 1), MAX_PLANS_UPPER_BOUND);

  const rawPreview = params.previewRows ?? DEFAULT_PREVIEW_ROWS;
  const previewRows = Math.min(Math.max(rawPreview, 0), MAX_PREVIEW_ROWS);

  if (params.save_file_path !== undefined && !path.isAbsolute(params.save_file_path)) {
    throw new Error(
      `INVALID_PATH: save_file_path must be absolute, got: ${params.save_file_path}`,
    );
  }

  const cookie = await getValidCookie();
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
          maxPlans,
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

  const fullResult: PlansResult = {
    meta: {
      storeName,
      accountId: cookie.accountId,
      filters: { scenes, startDate, endDate, statusList, maxPlans },
      byScene,
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      errors,
    },
    rows: allRows,
  };

  // --- 返回体策略 ---
  if (params.save_file_path) {
    // 落盘：写文件，返回预览
    await fs.mkdir(path.dirname(params.save_file_path), { recursive: true });
    await fs.writeFile(
      params.save_file_path,
      JSON.stringify(fullResult, null, 2),
    );
    return {
      meta: {
        ...fullResult.meta,
        savedTo: params.save_file_path,
        previewOnly: true,
      },
      rows: allRows.slice(0, previewRows),
    };
  }

  if (allRows.length <= previewRows) {
    return {
      meta: { ...fullResult.meta, previewOnly: false },
      rows: allRows,
    };
  }

  return {
    meta: {
      ...fullResult.meta,
      previewOnly: true,
      hint: '结果超过 previewRows，请传 save_file_path 落盘后用 pandas 读取',
    },
    rows: allRows.slice(0, previewRows),
  };
}

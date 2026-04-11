import { SCENE_CONFIG, ALL_SCENES, MAX_PLANS, type SceneKey } from '../config.js';
import { getValidCookie } from '../cookie/manager.js';
import { fetchPlans, fetchSummary } from '../api/client.js';
import { mapCampaignToPlanItem } from '../patrol-diagnosis/field-mapper.js';
import { diagnose } from '../patrol-diagnosis/diagnose.js';
import { saveSnapshot } from '../storage/snapshot.js';
import type { PatrolResult, PatrolResponse, SceneResult, SceneResultSummary, SceneError } from '../api/types.js';

export async function patrolStoreTool(params: {
  scenes?: string[];
  date?: string;
  statusList?: string[];
  maxPlans?: number;
} = {}): Promise<PatrolResponse> {
  const {
    scenes = ALL_SCENES,
    date = new Date().toISOString().slice(0, 10),
    statusList = ['start'],
    maxPlans = MAX_PLANS,
  } = params;

  // Get valid cookie (auto-refresh if needed)
  const cookie = await getValidCookie();

  // storeName 从 accountId 自动提取（去掉 :后缀）
  const storeName = cookie.accountId.split(':')[0] || cookie.accountId;

  const results: Record<string, SceneResult> = {};
  const errors: SceneError[] = [];

  // Run scenes in parallel
  const scenePromises = scenes.map(async (sceneKey) => {
    const key = sceneKey as SceneKey;
    if (!(key in SCENE_CONFIG)) {
      errors.push({ scene: sceneKey, error: `未知场景: ${sceneKey}` });
      return;
    }

    try {
      // Fetch plans and summary in parallel within each scene
      const [plansResult, summaryResult] = await Promise.all([
        fetchPlans(key, cookie.cookieString, cookie.csrfId, date, statusList, maxPlans),
        fetchSummary(key, cookie.cookieString, cookie.csrfId, date),
      ]);

      const planItems = plansResult.items.map(mapCampaignToPlanItem);

      const toNum = (v: string | number | undefined) =>
        typeof v === 'number' ? v : parseFloat(v || '0') || 0;
      let summaryRoi = toNum(summaryResult.roi);
      let summarySpend = toNum(summaryResult.charge);
      let summaryGmv = toNum(summaryResult.alipayInshopAmt);

      // 降级：report/query 返回空时，从计划数据汇总
      if (summarySpend === 0 && summaryGmv === 0 && planItems.length > 0) {
        summarySpend = planItems.reduce((s, p) => s + (parseFloat(p.spend) || 0), 0);
        summaryGmv = planItems.reduce((s, p) => s + (parseFloat(p.totalGmv) || 0), 0);
        summaryRoi = summarySpend > 0 ? summaryGmv / summarySpend : 0;
      }

      const diagnosis = diagnose(planItems, summaryRoi);

      results[key] = {
        sceneName: SCENE_CONFIG[key].name,
        summary: {
          roi: summaryRoi,
          spend: summarySpend,
          gmv: summaryGmv,
        },
        diagnosis,
        totalPlans: plansResult.totalCount,
        fetchedPlans: plansResult.items.length,
      };
    } catch (err) {
      errors.push({
        scene: sceneKey,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await Promise.all(scenePromises);

  if (Object.keys(results).length === 0 && errors.length > 0) {
    throw new Error(`NO_DATA: 所有场景数据获取失败 - ${errors.map((e) => `${e.scene}: ${e.error}`).join('; ')}`);
  }

  const patrolResult: PatrolResult = {
    storeName,
    timestamp: Date.now(),
    date,
    scenes: results,
    errors,
  };

  // 保存完整快照到文件
  let snapshotFilePath = '';
  try {
    snapshotFilePath = await saveSnapshot(patrolResult);
  } catch {
    // 快照保存失败不阻塞返回
  }

  // 返回摘要（不含完整计划列表），完整数据在快照文件中
  const sceneSummaries: Record<string, SceneResultSummary> = {};
  for (const [key, scene] of Object.entries(results)) {
    sceneSummaries[key] = {
      sceneName: scene.sceneName,
      summary: scene.summary,
      diagnosis: {
        aboveCount: scene.diagnosis.above.length,
        belowCount: scene.diagnosis.below.length,
        noReturnCount: scene.diagnosis.noReturn.length,
        zeroSpendCount: scene.diagnosis.zeroSpend.length,
        totalSpend: scene.diagnosis.totalSpend,
        benchmarkRoi: scene.diagnosis.benchmarkRoi,
      },
      totalPlans: scene.totalPlans,
      fetchedPlans: scene.fetchedPlans,
    };
  }

  return {
    storeName,
    timestamp: patrolResult.timestamp,
    date,
    scenes: sceneSummaries,
    errors,
    snapshotPath: snapshotFilePath,
  };
}

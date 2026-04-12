import type { ReportSummaryItem, OverviewSceneData } from '../api/types.js';
import { SCENE_CONFIG, type SceneKey } from '../config.js';

function toNum(v: string | number | undefined): number {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const n = parseFloat(v || '0');
  return isNaN(n) ? 0 : n;
}

function toInt(v: string | number | undefined): number {
  if (typeof v === 'number') return Math.round(v);
  const n = parseInt(v || '0', 10);
  return isNaN(n) ? 0 : n;
}

export function summaryToOverviewScene(
  summary: ReportSummaryItem,
  sceneKey: SceneKey,
): OverviewSceneData {
  return {
    scene_name: SCENE_CONFIG[sceneKey].name,
    spend: toNum(summary.charge),
    roi: toNum(summary.roi),
    gmv: toNum(summary.alipayInshopAmt),
    clicks: toInt(summary.click),
    impressions: toInt(summary.adPv),
    ctr: toNum(summary.ctr),
    cvr: toNum(summary.cvr),
    cpc: toNum(summary.ecpc),
    cart_count: toInt(summary.cartInshopNum),
    order_count: toInt(summary.alipayInshopNum),
  };
}

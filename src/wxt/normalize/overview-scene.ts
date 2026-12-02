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
  return { scene_name: SCENE_CONFIG[sceneKey].name, ...readMetrics(summary, toNum, toInt) };
}

function readMetrics<T>(
  summary: ReportSummaryItem,
  decimal: (value: string | number | undefined) => T,
  count: (value: string | number | undefined) => T,
) {
  return {
    spend: decimal(summary.charge),
    roi: decimal(summary.roi),
    gmv: decimal(summary.alipayInshopAmt),
    clicks: count(summary.click),
    impressions: count(summary.adPv),
    ctr: decimal(summary.ctr),
    cvr: decimal(summary.cvr),
    cpc: decimal(summary.ecpc),
    cart_count: count(summary.cartInshopNum),
    order_count: count(summary.alipayInshopNum),
  };
}

export function readDecimal(value: string | number | undefined): number | null {
  const numeric = typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())
    ? Number(value) : value;
  return typeof numeric === 'number' && Number.isFinite(numeric) ? numeric : null;
}

export function readReportCount(value: string | number | undefined): number | null {
  const count = readDecimal(value);
  return count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function readCreativeRatio(value: string | number | undefined): number | null {
  const decimal = readDecimal(value);
  if (decimal === null || decimal < 0 || decimal > 100) return null;
  return decimal > 1 ? decimal / 100 : decimal;
}

const countFields = new Set<keyof ReportSummaryItem>(['click', 'adPv', 'cartInshopNum', 'alipayInshopNum']);

export function sceneSummaryValueIsSafe(
  field: keyof ReportSummaryItem, value: string | number, accepts: (display: string) => boolean,
): boolean {
  const decimal = readDecimal(value);
  const legacy = countFields.has(field) ? toInt(value) : toNum(value);
  return accepts(String(value)) && (decimal === null || accepts(String(decimal))) && accepts(String(legacy));
}

export function readSceneSummaryMetrics(summary: ReportSummaryItem) {
  return readMetrics(summary, readDecimal, readReportCount);
}

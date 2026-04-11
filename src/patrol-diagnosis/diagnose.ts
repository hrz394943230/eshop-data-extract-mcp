import type { PlanItem, Diagnosis } from '../api/types.js';
import { parsePlanName } from './plan-parser.js';

export function diagnose(plans: PlanItem[], benchmarkRoi: number): Diagnosis {
  const above: PlanItem[] = [];
  const below: PlanItem[] = [];
  const noReturn: PlanItem[] = [];
  const zeroSpend: PlanItem[] = [];

  for (const p of plans) {
    const parsed = parseFloat(p.spend);
    const sp = isNaN(parsed) ? null : parsed;
    const roi = parseFloat(p.roi) || 0;

    const item: PlanItem = {
      ...p,
      spendVal: sp === 0 ? 0 : sp,
      roiVal: roi,
      gmvVal: parseFloat(p.totalGmv) || 0,
      parsed: parsePlanName(p.name),
    };

    if (sp === null || sp === undefined) continue;
    if (sp === 0) { zeroSpend.push(item); continue; }
    if (roi > benchmarkRoi) above.push(item);
    else if (roi > 0) below.push(item);
    else noReturn.push(item);
  }

  above.sort((a, b) => b.roiVal - a.roiVal);
  below.sort((a, b) => a.roiVal - b.roiVal);
  noReturn.sort((a, b) => (b.spendVal || 0) - (a.spendVal || 0));

  const totalSpend = [...above, ...below, ...noReturn].reduce(
    (sum, p) => sum + (p.spendVal || 0),
    0,
  );

  return { above, below, noReturn, zeroSpend, totalSpend, benchmarkRoi };
}

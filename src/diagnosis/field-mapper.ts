import type { CampaignItem, PlanItem } from '../api/types.js';
import { cleanPlanName, parsePlanName } from './plan-parser.js';

function fmt2(val: string | number | undefined): string {
  const n = typeof val === 'number' ? val : parseFloat(val || '0');
  return isNaN(n) ? '0.00' : n.toFixed(2);
}

function fmtInt(val: string | number | undefined): string {
  const n = typeof val === 'number' ? Math.round(val) : parseInt(val || '0', 10);
  return isNaN(n) ? '0' : String(n);
}

function fmtPercent(val: string | number | undefined): string {
  const n = typeof val === 'number' ? val : parseFloat(val || '0');
  if (isNaN(n)) return '0.00%';
  return (n * 100).toFixed(2) + '%';
}

export function mapCampaignToPlanItem(campaign: CampaignItem): PlanItem {
  const report = campaign.reportInfoList?.[0] ?? {};
  const rawName = String(campaign.campaignName || '');
  const name = cleanPlanName(rawName);

  const spend = fmt2(report.charge);
  const roi = fmt2(report.roi);
  const totalGmv = fmt2(report.alipayInshopAmt);

  return {
    name,
    spend,
    roi,
    totalGmv,
    clicks: fmtInt(report.click),
    impressions: fmtInt(report.adPv),
    convRate: fmtPercent(report.cvr),
    ctr: fmtPercent(report.ctr),
    cpc: fmt2(report.ecpc),
    cart: fmtInt(report.cartInshopNum),
    orders: fmtInt(report.alipayInshopNum),
    itemId: '',
    planId: String(campaign.campaignId),
    spendVal: parseFloat(spend) || null,
    roiVal: parseFloat(roi) || 0,
    gmvVal: parseFloat(totalGmv) || 0,
    parsed: parsePlanName(name),
  };
}

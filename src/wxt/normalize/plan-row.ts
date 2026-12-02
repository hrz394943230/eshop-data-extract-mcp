import type { CampaignItem, PlanRow } from '../api/types.js';
import { cleanPlanName, parsePlanName } from './plan-parser.js';

export function readPlanNames(value: string) {
  const campaign_name = cleanPlanName(value);
  return { campaign_name, ...parsePlanName(campaign_name) };
}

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

export function campaignToPlanRow(
  campaign: CampaignItem,
  scene: string,
): PlanRow {
  const report = campaign.reportInfoList?.[0] ?? {};
  const names = campaign.planNames ?? readPlanNames(String(campaign.campaignName || ''));

  const itemId = campaign.adgroupList?.[0]?.material?.materialId;

  return {
    scene,
    campaign_id: String(campaign.campaignId),
    campaign_name: names.campaign_name,
    item_id: itemId ? String(itemId) : '',
    product: names.product,
    plan: names.plan,
    group: names.group,
    spend: toNum(report.charge),
    roi: toNum(report.roi),
    gmv: toNum(report.alipayInshopAmt),
    clicks: toInt(report.click),
    impressions: toInt(report.adPv),
    ctr: toNum(report.ctr),
    cvr: toNum(report.cvr),
    cpc: toNum(report.ecpc),
    cart_count: toInt(report.cartInshopNum),
    order_count: toInt(report.alipayInshopNum),
  };
}

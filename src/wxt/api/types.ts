// --- API response types ---

export interface CheckAccessResponse {
  data?: {
    meta?: {
      nickName?: string;
      memberId?: number;
    };
    accessInfo?: {
      csrfId?: string;
    };
  };
  info?: {
    ok?: boolean;
    message?: string;
  };
}

export interface FindPageResponse {
  data?: {
    list?: CampaignItem[];
    result?: CampaignItem[];  // 兼容旧字段名
    count?: number;
    totalCount?: number;      // 兼容旧字段名
  };
  info?: {
    ok?: boolean;
    message?: string;
  };
}

export interface CampaignItem {
  campaignId: string | number;
  campaignName: string;
  planNames?: Pick<PlanRow, 'campaign_name' | 'product' | 'plan' | 'group'>;
  onlineStatus?: number | string;
  reportInfoList?: ReportInfo[];
  adgroupList?: AdgroupItem[];
}

export interface CampaignDetail {
  campaignId: string;
  campaignName?: string;
  campaignGroupId: string | null;
  promotionModel?: string | number;
  onlineStatus?: string | number;
  displayStatus?: string | number;
  dmcType?: string | number;
  budgetPeriod?: string | number;
  dayBudget?: string | number;
  totalBudget?: string | number;
  bidType?: string | number;
  bidTypeV2?: string | number;
  bidTargetV2?: string | number;
  optimizeTarget?: string | number;
  constraintType?: string | number;
  constraintValue?: string | number;
}

export interface AdgroupItem {
  adgroupId?: string | number;
  adgroupName?: string;
  material?: MaterialItem;
}

export interface AdgroupDetail {
  campaignId: string;
  adgroupId: string;
  name?: string | number;
  campaignName?: string | number;
  displayStatus?: string | number;
  promotionType?: string | number;
  materialId: string | null;
  materialName?: string | number;
  itemId?: string | null;
  ocpcEnabled?: boolean | string | number;
  ocpcRatio?: string | number;
}

export interface MaterialItem {
  materialId?: string | number;
  materialName?: string;
}

export interface ReportInfo {
  charge?: string | number;
  roi?: string | number;
  alipayInshopAmt?: string | number;
  click?: string | number;
  adPv?: string | number;
  ctr?: string | number;
  cvr?: string | number;
  ecpc?: string | number;
  cartInshopNum?: string | number;
  alipayInshopNum?: string | number;
}

export interface ReportQueryResponse {
  data?: {
    list?: ReportSummaryItem[];
    result?: ReportSummaryItem[];  // 兼容旧字段名
  };
  info?: {
    ok?: boolean;
    message?: string;
  };
}

export interface ReportSummaryItem {
  roi?: string | number;
  charge?: string | number;
  click?: string | number;
  alipayInshopAmt?: string | number;
  alipayInshopNum?: string | number;
  adPv?: string | number;
  ctr?: string | number;
  cvr?: string | number;
  ecpc?: string | number;
  cartInshopNum?: string | number;
}

export interface CreativeReportMaterial {
  id: string | null;
  name?: string | number;
  content?: string | number;
  originType?: string | number;
  format?: string | number;
  auditStatus?: string | number;
}

export interface WxtReportMetricRow {
  metrics: ReportSummaryItem | null;
}

export interface WxtEntityReportRow extends WxtReportMetricRow {
  campaignId: string;
  adgroupId: string | null;
}

export interface WxtEntityReportPage<Row extends WxtReportMetricRow> {
  list: Array<Row | null> | null;
  count: number | null;
  keywordScoreLookup?: KeywordScoreLookup;
}

export type KeywordScoreLookup = 'not_requested' | 'read' | 'permission_denied' | 'unavailable';

export interface CreativeReportRow extends WxtEntityReportRow {
  creativeId: string;
  name?: string | number;
  onlineStatus?: string | number;
  auditStatus?: string | number;
  creativeType?: string | number;
  primaryMaterialId: string | null;
  promotionMaterial: CreativeReportMaterial | null;
  mediaMaterials: CreativeReportMaterial[] | null;
  titleMaterials: CreativeReportMaterial[] | null;
  variantMaterials: Array<CreativeReportMaterial[] | null> | null;
}

export interface KeywordReportRow extends WxtEntityReportRow {
  keywordId: string;
  word?: string | number;
  matchScope?: string | number;
  status?: string | number;
  bidPrice?: string | number;
  qualityScore?: string | number;
}

export interface KeywordHourlyReportRow {
  hour: number;
  metrics: ReportSummaryItem;
}

export interface CampaignTrendReportRow {
  name?: string;
  themeTips?: string;
  shielded: boolean | null;
  metrics: ReportSummaryItem;
}

export interface CampaignTrendReportPage {
  list: Array<CampaignTrendReportRow | null> | null;
  count: number | null;
}

export interface PotentialKeywordReportRow {
  word?: string;
  shielded: boolean | null;
  potentialIndex?: string | number;
  metrics: ReportSummaryItem;
  itemFavorites?: string | number;
  shopFavorites?: string | number;
  favoritesAndCarts?: string | number;
}

export interface CreativeMaterialReportRow {
  materialId: string | null;
  impressions?: string | number;
  ctr?: string | number;
}

export interface AigcCreativeTotalReport {
  impressions?: string | number;
  clicks?: string | number;
  ctr?: string | number;
  newCustomerImpressions?: string | number;
  newCustomerClicks?: string | number;
  newCustomerCtr?: string | number;
}

export interface CreativeMaterialContent {
  summary?: string;
  details: Array<{ label?: string; description?: string }> | null;
}

export interface CreativeMaterialInterestWord {
  word?: string;
  ctr?: string | number;
}

export interface CreativeMaterialInterest {
  top: CreativeMaterialInterestWord[] | null;
  bottom: CreativeMaterialInterestWord[] | null;
}

export interface CrowdReportRow extends WxtEntityReportRow {
  crowdId: string;
  name?: string | number;
  labelGroupName?: string | number;
  onlineStatus?: string | number;
  bidPrice?: string | number;
  discount?: string | number;
}

export interface AdgroupReportRow extends WxtEntityReportRow {
  adgroupId: string;
  name?: string | number;
  campaignName?: string | number;
  displayStatus?: string | number;
  promotionType?: string | number;
  materialId: string | null;
  materialName?: string | number;
}

export interface CampaignGroupReportRow extends WxtReportMetricRow {
  campaignGroupId: string;
  name?: string | number;
  bizCode?: string;
  topStatus?: boolean | string | number;
}

export interface SceneError {
  scene: string;
  error: string;
  code?: import('../../cdp/page-errors.js').CdpPageError['code'];
}

// --- Cookie storage (re-export from platform-agnostic module) ---

export type { CookieEntry, StoredCookie } from '../../cookie/types.js';

// --- Normalized row types (rows/scenes output) ---

export interface PlanRow {
  scene: string;
  campaign_id: string;
  campaign_name: string;
  item_id: string;
  product: string;
  plan: string;
  group: string;
  spend: number;
  roi: number;
  gmv: number;
  clicks: number;
  impressions: number;
  ctr: number;
  cvr: number;
  cpc: number;
  cart_count: number;
  order_count: number;
}

export interface OverviewSceneData {
  scene_name: string;
  spend: number;
  roi: number;
  gmv: number;
  clicks: number;
  impressions: number;
  ctr: number;
  cvr: number;
  cpc: number;
  cart_count: number;
  order_count: number;
}

export interface ScenePlansMeta {
  totalCount: number;
  fetchedCount: number;
}

export interface SceneOverviewMeta {
  fetchedAt: string;
  empty?: true;
}

export interface ColumnMeta {
  name: string;
  type: 'string' | 'number';
  desc: string;
}

export interface CommonMeta {
  source: string;
  storeName: string;
  accountId: string;
  filters: {
    scenes: string[];
    startDate: string;
    endDate: string;
    statusList?: string[];
    itemIds?: string[];
  };
  byScene: Record<string, ScenePlansMeta | SceneOverviewMeta>;
  columns?: ColumnMeta[];
  loadSnippet?: string;
  fetchedAt: string;
  toolVersion: string;
  errors: SceneError[];
  hint?: string;
}

export interface PlansResult {
  meta: CommonMeta;
  rows: PlanRow[];
}

export interface OverviewResult {
  meta: CommonMeta;
  scenes: Record<string, OverviewSceneData>;
}

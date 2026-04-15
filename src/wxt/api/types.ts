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
  reportInfoList?: ReportInfo[];
  adgroupList?: AdgroupItem[];
}

export interface AdgroupItem {
  adgroupId?: string | number;
  adgroupName?: string;
  material?: MaterialItem;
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

export interface SceneError {
  scene: string;
  error: string;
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
  };
  byScene: Record<string, ScenePlansMeta | SceneOverviewMeta>;
  columns?: ColumnMeta[];
  loadSnippet?: string;
  fetchedAt: string;
  toolVersion: string;
  errors: SceneError[];
  savedTo?: string;
  previewOnly?: boolean;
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

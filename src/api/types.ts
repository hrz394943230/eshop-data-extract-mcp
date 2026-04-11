import type { SceneKey } from '../config.js';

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
  alipayInshopAmt?: string | number;
}

// --- Output types ---

export interface PlanItem {
  name: string;
  spend: string;
  roi: string;
  totalGmv: string;
  clicks: string;
  impressions: string;
  convRate: string;
  ctr: string;
  cpc: string;
  cart: string;
  orders: string;
  itemId: string;
  planId: string;
  spendVal: number | null;
  roiVal: number;
  gmvVal: number;
  parsed: {
    product: string;
    plan: string;
    group: string;
  };
}

export interface Diagnosis {
  above: PlanItem[];
  below: PlanItem[];
  noReturn: PlanItem[];
  zeroSpend: PlanItem[];
  totalSpend: number;
  benchmarkRoi: number;
}

export interface SceneSummary {
  roi: number;
  spend: number;
  gmv: number;
}

export interface SceneResult {
  sceneName: string;
  summary: SceneSummary;
  diagnosis: Diagnosis;
  totalPlans: number;
  fetchedPlans: number;
}

export interface SceneError {
  scene: string;
  error: string;
}

export interface PatrolResult {
  storeName: string;
  timestamp: number;
  date: string;
  scenes: Record<string, SceneResult>;
  errors: SceneError[];
}

export interface DiagnosisSummary {
  aboveCount: number;
  belowCount: number;
  noReturnCount: number;
  zeroSpendCount: number;
  totalSpend: number;
  benchmarkRoi: number;
}

export interface SceneResultSummary {
  sceneName: string;
  summary: SceneSummary;
  diagnosis: DiagnosisSummary;
  totalPlans: number;
  fetchedPlans: number;
}

export interface PatrolResponse {
  storeName: string;
  timestamp: number;
  date: string;
  scenes: Record<string, SceneResultSummary>;
  errors: SceneError[];
  snapshotPath: string;
}

// --- Cookie storage ---

export interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
}

export interface StoredCookie {
  accountId: string;
  cookieString: string;
  csrfId: string;
  cookies: CookieEntry[];
  updatedAt: string;
}

// --- Snapshot ---

export interface Snapshot {
  ts: number;
  summary: Record<string, {
    spend: number;
    gmv: number;
    roi: number;
    wasteSpend: number;
  }>;
  plans: Record<string, Record<string, {
    cat: 'above' | 'below' | 'noReturn' | 'zeroSpend';
    spend: number;
    roi: number;
    name: string;
    planId: string;
  }>>;
}

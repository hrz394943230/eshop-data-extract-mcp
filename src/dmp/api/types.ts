// 达摩盘 API 响应类型定义

/** 通用 DMP API 响应信封 */
export interface DmpResponse<T = unknown> {
  data?: T;
  info?: {
    ok?: boolean;
    message?: string;
    code?: string;
  };
}

// ─── 认证 ───

export interface DmpUserInfo {
  loginUser?: string;
  csrfId?: string;
  accountLevel?: string;
  nick?: string;
}

// ─── 店铺 ───

export interface ShopCategoryLeaf {
  leafCateId: number;
  leafCateName: string;
}

export interface ShopCategory2 {
  cate2Id: number;
  cate2Name: string;
  children?: ShopCategoryLeaf[];
}

export interface ShopCategory1 {
  cate1Id: number;
  cate1Name: string;
  children?: ShopCategory2[];
}

export interface ShopItem {
  itemId: number;
  itemName: string;
  cateName?: string;
  lifeStage?: string;
  price?: number;
  gmv30d?: number;
  picUrl?: string;
}

export interface ShopItemsPage {
  list: ShopItem[];
  pager: { total: number; page: number };
}

// ─── 商品 ───

export interface ItemInfo {
  id: number;
  name: string;
  cateName?: string;
  curStage?: string;
  curStageDays?: number;
  gmv30d?: number;
  rankPercent?: number;
  onlineDays?: number;
  [key: string]: unknown;
}

export interface ItemLabel {
  name?: string;
  desc?: string;
  insightList?: Array<{ shortName?: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface ItemLabelsData {
  labelList?: ItemLabel[];
  [key: string]: unknown;
}

// ─── 对标 ───

export interface BenchmarkItem {
  benchmarkId: number;
  benchmarkName: string;
  benchmarkDesc?: string;
  benchmarkType?: string;
}

export interface BenchmarkListData {
  list: BenchmarkItem[];
}

// ─── 元数据 ───

export interface DateRangeData {
  startDate?: string;
  endDate?: string;
  [key: string]: unknown;
}

export interface LatestDateData {
  latestDate?: string;
  [key: string]: unknown;
}

// ─── 单品洞察 ───

export interface AssetOverviewLayer {
  laminationKey?: string;
  laminationName?: string;
  uv?: number;
  gmv?: number;
  uvGrowthRate?: number;
  [key: string]: unknown;
}

export interface AssetOverviewData {
  list?: AssetOverviewLayer[];
  [key: string]: unknown;
}

export interface GrowDiagnoseData {
  tips?: string;
  [key: string]: unknown;
}

export interface StrategyDiagnoseData {
  [key: string]: unknown;
}

// ─── 竞争分析 ───

export interface CompeteSubject {
  subjectId?: number;
  subjectName?: string;
  shopName?: string;
  transferValue?: number;
  rank?: number;
  itemId?: number;
  itemTitle?: string;
  [key: string]: unknown;
}

export interface CompeteSubjectsData {
  list: CompeteSubject[];
  [key: string]: unknown;
}

export interface CompeteDiagnoseItem {
  name?: string;
  desc?: string;
  [key: string]: unknown;
}

export interface CompeteDiagnoseData {
  list?: CompeteDiagnoseItem[];
  [key: string]: unknown;
}

// ─── 报表查询 ───

export interface ReportField {
  name: string;
  [key: string]: unknown;
}

export interface ReportCell {
  value?: string | number;
  c_value?: string | number;
  trend?: string;
  [key: string]: unknown;
}

export interface ReportRowDim {
  cells?: Array<{ value?: string; [key: string]: unknown }>;
}

export interface ReportTableData {
  columns?: Array<{ cells?: Array<{ field?: ReportField }> }>;
  rows?: ReportRowDim[];
  values?: ReportCell[][];
}

export interface ReportIndexCardData {
  fields?: ReportField[];
  values?: ReportCell[];
}

export interface ReportQueryResult {
  TABLE?: ReportTableData;
  INDEX_CARD?: ReportIndexCardData;
  [key: string]: unknown;
}

/** 解析后的对比结果（compare_key_metrics） */
export interface KeyMetricsCompareResult {
  my: Record<string, string | number>;
  comp: Record<string, string | number>;
}

/** 解析后的表格对比结果（compare_promo_scene / compare_crowd） */
export interface TableCompareResult {
  colNames: string[];
  rowNames: string[];
  data: Array<Record<string, string | number>>;
}

// ─── 落盘结构 ───

export interface DmpFileMeta {
  source: 'dmp';
  toolName: string;
  params: Record<string, unknown>;
  fetchedAt: string;
  toolVersion: string;
  savedTo: string;
}

export interface DmpFileResult<T = unknown> {
  meta: DmpFileMeta;
  rows: T;
}

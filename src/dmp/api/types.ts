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
  id: number;
  name: string;
  pictUrl?: string;
  // 类目
  cateId?: number;
  cateName?: string;
  cateLevel1Id?: number;
  cateLevel2Id?: number;
  leafCateId?: number;
  // 价格
  price?: number;
  reservePrice?: number;
  // 核心指标
  gmv30d?: number;
  paidIpv30d?: number;
  amt30day?: number;
  charge?: number;
  // 生命周期
  onlineDays?: number;
  curStageDays?: number;
  curStage?: string;
  curStatge?: number;
  lifeStage?: string;
  lifeStageCode?: number;
  // 排名
  isNew?: number;
  potenLevel?: number;
  itemLevel?: number;
  amtRank?: number;
  rankPercent?: number;
  // 其他
  uv30d?: number;
  cartNum30d?: number;
  collectNum30d?: number;
  payBuyerCnt30d?: number;
  payByrCntIndex?: number;
  onlineDaysBucket?: string;
}

export interface ShopItemsPage {
  list: ShopItem[];
  pager: { total: number; page: number };
}

// ─── 商品 ───

export interface ItemInfo {
  id: number;
  name: string;
  detailUrl?: string;
  pictUrl?: string;
  attribute?: string;
  sellerBcType?: string;
  // 类目
  cateId?: number;
  cateName?: string;
  cateLevel1Id?: number;
  cateLevel2Id?: number;
  leafCateId?: number;
  // 价格
  price?: number;
  reservePrice?: number;
  priceLevel?: number;
  // 30天核心指标
  gmv30d?: number;
  gmv30dGrowthRate?: number;
  gmv30dRank?: number;
  gmv30dRankIncr?: number;
  amt30day?: number;
  amt30DayAvg?: number;
  amtRank?: number;
  maxAmtRank?: number;
  ipv30day?: number;
  paidIpv30d?: number;
  freeIpv30d?: number;
  charge?: number;
  // 生命周期
  onlineDays?: number;
  curStageDays?: number;
  lastStageDays?: number;
  leafCateAvgStageDays?: number;
  curStage?: string;
  curStatge?: number;
  lastStage?: number;
  lifeStage?: string;
  lifeStageCode?: number;
  // 排名/标签
  rankPercent?: number;
  isNew?: number;
  isBrandNew?: number;
  hotItemLabel?: number;
  growItemLabel?: number;
  newItemLabel?: number;
  potenLevel?: number;
  itemLevel?: number;
  sellerLevel?: number;
  superTop?: boolean;
  // 扩展
  updateDate?: string;
  firstStartsTime?: string;
  uv30d?: number;
  cartNum30d?: number;
  collectNum30d?: number;
  payBuyerCnt30d?: number;
  payByrCntIndex?: number;
  extension?: {
    newProductPotentialLevel?: string;
    newProductSupportRights?: string[];
    [key: string]: unknown;
  };
  strategy?: unknown[];
  [key: string]: unknown;
}

export interface LabelInsight {
  id?: number;
  score?: number;
  shortName?: string;
  longName?: string;
  name?: string;
  value?: string;
  valueDesc?: string;
  directionFlag?: number;
  actionDTO?: {
    promotionScene?: string;
    promotionSceneName?: string;
    sceneLevel1Name?: string;
    bidType?: number;
    bidTypeName?: string;
    optimizeTarget?: string;
    crowdIds?: number[];
    crowdNames?: string[];
    audienceTag?: string;
    audienceTagName?: string;
    shortName?: string;
    longName?: string;
    targetUrl?: string;
    actionType?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ItemLabel {
  id?: number;
  name?: string;
  desc?: string;
  score?: number;
  directionFlag?: number;
  insightList?: LabelInsight[];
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

export function readDmpReportValue(value: unknown): number | string | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) ? value : null;
  }
  if (typeof value !== 'string') return null;
  const display = value.trim();
  return display && display !== '[redacted]' ? value : null;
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

export interface StrategySuggestion {
  title?: string;
  suggestion?: string;
  [key: string]: unknown;
}

export interface StrategyDiagnoseData {
  deliverId?: number;
  moduleId?: string;
  strategyCenterId?: string;
  suggestions?: StrategySuggestion[];
  text?: string;
  [key: string]: unknown;
}

// ─── 策略诊断 — 原始 API 响应嵌套结构 ───

export interface StrategyDiagnoseRaw {
  traceId?: string;
  result?: StrategyDiagnoseResult[];
  pager?: unknown;
}

export interface StrategyDiagnoseResult {
  deliverId?: number;
  moduleId?: number;
  sortNum?: number;
  strategyCenterId?: number;
  businessCode?: string | null;
  clickRate?: string | null;
  actionData?: {
    strategyCenterId?: number;
    moduleValues?: string;
  };
  pidLogDTO?: {
    deliverId?: number;
    type?: string;
    pid?: string;
    strategyId?: string;
    valueMap?: {
      newContent?: string;
      moduleValues?: string;
    };
  };
}

export interface StrategyModuleData {
  view?: string;
  data?: {
    strategys?: StrategyGroup[];
  };
}

export interface StrategyGroup {
  list?: StrategyItem[];
  suggestions?: StrategySuggestion[];
}

export interface StrategyItem {
  mark?: string;
  text?: string;
  buttons?: Array<{
    type?: string;
    buttonText?: string;
    buttonUrl?: string;
  }>;
}

export interface StrategyDiagnoseParsed {
  deliverId: number;
  moduleId: number;
  strategyCenterId: number;
  bidType: string;
  promoScene: string;
  suggestions: StrategySuggestion[];
  strategyText: string;
}

// ─── 打爆路径：成功品 ───

export interface GrowSuccessItem {
  itemId?: number;
  itemTitle?: string;
  itemPictUrl?: string;
  desc?: string;
  [key: string]: unknown;
}

export interface GrowSuccessPager {
  total?: number;
  pageSize?: number;
  currentPage?: number;
  pageNum?: number;
  position?: number;
}

export interface GrowSuccessItemsData {
  list?: GrowSuccessItem[];
  pager?: GrowSuccessPager;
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
  id: number;
  name: string;
  description?: string;
  type?: string;
  format?: string;
  fuzzy?: string;
  tempOrder?: number | null;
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

/** 推广场景对比增强结果（含派生字段） */
export interface PromoSceneCompareResult extends TableCompareResult {
  spend?: { my: number | null; comp: number | null };
  avg_daily_spend?: { my: number | null; comp: number | null };
  cvr?: { my: number | null; comp: number | null };
  stat_days?: number;
  confidence?: Record<string, 'exact' | 'range' | 'fuzzy' | 'hidden'>;
}

/** 关键指标字段 ID → 英文名映射 (datasetId=156) */
export const KEY_METRICS_FIELD_MAP: Record<number, string> = {
  6813: 'ipv',
  6894: 'promo_ipv',
  6893: 'organic_ipv',
  6986: 'pay_cnt',
  6896: 'pay_cvr',
  6895: 'avg_order_value',
  6897: 'cart_rate',
};

/** 关键指标英文名 → 中文显示名 */
export const KEY_METRICS_DISPLAY_NAMES: Record<string, string> = {
  ipv: 'IPV',
  promo_ipv: '推广IPV',
  organic_ipv: '非推广IPV',
  pay_cnt: '成交笔数',
  pay_cvr: '支付转化率',
  avg_order_value: '笔单价',
  cart_rate: '加购率',
};

/** 推广场景字段 ID → 英文名映射 (datasetId=160) */
export const PROMO_SCENE_FIELD_MAP: Record<number, string> = {
  6911: 'impressions',
  6985: 'clicks',
  6910: 'ctr',
  6909: 'cpc',
  6984: 'direct_gmv',
  6908: 'direct_roi',
};

/** 推广场景英文名 → 中文显示名 */
export const PROMO_SCENE_DISPLAY_NAMES: Record<string, string> = {
  impressions: '展现量',
  clicks: '点击量',
  ctr: '点击率',
  cpc: '点击成本',
  direct_gmv: '直接引导成交金额',
  direct_roi: '直接ROI',
};

/** 人群对比字段 ID → 英文名映射 (datasetId=175) */
export const CROWD_FIELD_MAP: Record<number, string> = {
  7469: 'crowd_size',
  7468: 'pay_cnt',
  7465: 'pay_cvr',
  7464: 'cart_collect_rate',
};

/** 人群对比英文名 → 中文显示名 */
export const CROWD_DISPLAY_NAMES: Record<string, string> = {
  crowd_size: '人群数',
  pay_cnt: '成交笔数',
  pay_cvr: '支付转化率',
  cart_collect_rate: '收加率',
};

/** 三周期分桶类型 */
export type OnlineDaysBucket = 'new_30d' | 'growth_30_60d' | 'mature_60d_plus';

/** 根据 onlineDays 返回分桶 */
export function bucketByOnlineDays(onlineDays: number): OnlineDaysBucket {
  if (onlineDays <= 30) return 'new_30d';
  if (onlineDays <= 60) return 'growth_30_60d';
  return 'mature_60d_plus';
}

/** 分桶中文显示名 */
export const BUCKET_DISPLAY_NAMES: Record<OnlineDaysBucket, string> = {
  new_30d: '新品期(0-30天)',
  growth_30_60d: '成长期(30-60天)',
  mature_60d_plus: '成熟期(60天+)',
};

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

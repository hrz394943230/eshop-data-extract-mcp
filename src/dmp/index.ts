// 达摩盘域 barrel：tools 层只从这里拿能力函数。

export {
  getDmpAuth,
  resetCsrfCache,
  resolveEndDate,
  listShopCategories,
  listShopItems,
  getItemInfo,
  getItemLabels,
  getBenchmarkList,
  getLatestDate,
  getDateRange,
  getAssetOverview,
  getGrowDiagnose,
  getStrategyDiagnose,
  getGrowSuccessItems,
  getCompeteSubjects,
  getCompeteDiagnose,
  parseStrategyDiagnose,
} from './api/client.js';

export {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryPromoSceneDetail,
  queryCrowdCompare,
} from './api/report.js';

export {
  getInsightContext,
  getInsightItemInfo,
  getInsightBenchmarkList,
  getInsightGrowthPath,
  getInsightLabels,
  getInsightStrategyDiagnose,
  getInsightAssetOverview,
  getInsightAssetFlowDiagnose,
  getInsightAssetFlowOverview,
  getInsightAssetChannelContribution,
  getInsightPeerAssetInflow,
  getInsightAssetFlowAnalysis,
  getInsightTrafficAnalysis,
  getInsightChannelAnalysis,
  getInsightCrowdAnalysis,
  getInsightKeywordAnalysis,
} from './api/insight-raw.js';

export { SOURCE, TOOL_VERSION } from './config.js';

export type {
  ShopCategory1,
  ShopItemsPage,
  ShopItem,
  ItemInfo,
  ItemLabel,
  LabelInsight,
  ItemLabelsData,
  BenchmarkListData,
  LatestDateData,
  AssetOverviewData,
  GrowDiagnoseData,
  StrategyDiagnoseData,
  StrategyDiagnoseRaw,
  StrategyDiagnoseResult,
  StrategyModuleData,
  StrategyGroup,
  StrategyItem,
  StrategyDiagnoseParsed,
  StrategySuggestion,
  GrowSuccessItem,
  GrowSuccessItemsData,
  CompeteSubjectsData,
  CompeteDiagnoseData,
  KeyMetricsCompareResult,
  TableCompareResult,
  PromoSceneCompareResult,
  OnlineDaysBucket,
} from './api/types.js';

export {
  KEY_METRICS_FIELD_MAP,
  KEY_METRICS_DISPLAY_NAMES,
  PROMO_SCENE_FIELD_MAP,
  PROMO_SCENE_DISPLAY_NAMES,
  CROWD_FIELD_MAP,
  CROWD_DISPLAY_NAMES,
  BUCKET_DISPLAY_NAMES,
  bucketByOnlineDays,
} from './api/types.js';

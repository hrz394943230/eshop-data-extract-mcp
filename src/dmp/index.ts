// 达摩盘域 barrel：tools 层只从这里拿能力函数。

export {
  resolveEndDate,
  getShopOverview,
  getShopOverviewLatestDate,
  getShopLeafCategoryLatestDate,
  getShopLeafCategoryPage,
  getLeafCategoryOverview,
  getLeafCategoryPriceBands,
  getLeafCategoryGrowthStages,
  getLeafCategoryPriceTrend,
  getLeafCategoryChannelAnalysis,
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
  getVerifiedInsightItemInfo,
  getInsightBenchmarkList,
  getInsightGrowthPath,
  getInsightLabels,
  getInsightStrategyDiagnose,
  getInsightAssetOverview,
  getInsightAssetFlowDiagnose,
  getInsightAssetFlowOverview,
  getInsightAssetFlowBenchmarkOverview,
  getInsightAssetFlowComparison,
  getInsightAssetTransferChannel,
  getInsightAssetBenchmarkTransferChannel,
  getInsightAssetDeepenTransferChannel,
  getInsightAssetBenchmarkDeepenTransferChannel,
  getInsightAssetOutflowTransferChannel,
  getInsightAssetBenchmarkOutflowTransferChannel,
  getInsightAssetTransferChannels,
  getInsightAssetTransferChannelComparison,
  getInsightAssetChannelContribution,
  getInsightPeerAssetInflow,
  getInsightPeerAssetOutflow,
  listInsightPeerAssetTransfers,
  getInsightAssetFlowAnalysis,
  getInsightTrafficAnalysis,
  getInsightTrafficSeries,
  getInsightTrafficChannels,
  getInsightChannelAnalysis,
  getInsightChannelDistribution,
  getInsightMemberValueDifference,
  getInsightCrowdAnalysis,
  getInsightAudienceReport,
  getInsightRelatedAudience,
  getInsightKeywordAnalysis,
  getInsightKeywordOverview,
  getInsightKeywordReportPage,
} from './api/insight-raw.js';

export { getDmpReportCalendarDay, getDmpReportIdentity, withDmpReportPage } from './api/cdp-session.js';
export { getDmpBenchmarkPools } from './api/benchmark-pools.js';
export { getNewProductGrowthInsights, getNewProductGrowthTrend, getNewProductMonitorCategoryPage, getNewProductMonitorOverview,
  newProductCategoryMetrics, newProductGrowthIntervals, newProductGrowthMetrics, newProductMetrics, showsNewProductGrowthPeers } from './api/new-product-monitor.js';
export { getShopChannelAudienceCategories, getShopChannelAudienceDistribution, getShopChannelAudienceFunnel,
  getShopChannelAudienceOverview, readDmpChannelCode, type ShopChannelAudienceScope } from './api/shop-channel-audience.js';
export {
  getMarketCategories, getMarketDateRange, getMarketLatestDay, getMarketOverview, getMarketRanking, getMarketRankTypes,
  getMarketRankingPriceBands, getMarketRankingProperties, getMarketRankingAudienceTags,
  getMarketGrowthProperties, getMarketGrowthTags, getMarketItemGrowth, getMarketCrowdGrowth,
  getMarketOpportunityDivisions, getMarketTrackOpportunityList, getMarketCrowdOpportunityList,
  marketCategoryId, marketOverviewMetrics, marketRankCode, marketRankMetrics, marketRankWireCode,
  type MarketItemGrowthCell, type MarketRankMetric, type MarketRankingFilters, type MarketScene,
} from './api/market.js';
export {
  getSpuAssetFlowSubject, listShopSpus, getSpuAssetBenchmarks, spuAssetFlowRequest, readSpuReportId,
  getSpuAssetFlowOverview, getSpuAssetTransferChannels, getSpuPeerAssetTransfers, type SpuAssetFlowSubject,
  getSpuSubject, resolveSpuReportDate, getSpuAssetDistribution,
  getSpuAssetTrend, getSpuActiveTouchpoints, readSpuTouchpointId, spuTouchpointId,
  getSpuAudienceOpportunity,
  getSpuItemsDates, getSpuItemIndicators, listSpuItems, spuItemIndicatorKey, readSpuReportDays, type SpuLinkedItemRow,
} from './api/spu-asset-flow.js';
export {
  findLeafAudienceCategories, findLeafAudienceItem, getLeafAudienceChannels, getLeafAudienceSelection, getLeafAudienceCoverage,
  getLeafAudienceTags, getLeafAudienceTagCharts, getSpuAudienceSelection,
  type AudienceBehavior, type AudienceSubject, type AudienceSubjectKind, type LeafAudienceTagBucket, type LeafAudienceTagChart,
} from './api/leaf-audience.js';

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
  readDmpReportValue,
} from './api/types.js';

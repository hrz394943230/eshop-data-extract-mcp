const portraitGateway = 'https://dmp-gateway.alimama.com';
const portraitRoutes = [
  '/api/dmp/insight/targets',
  '/api/dmp/v2/analysis/coverage',
  '/api/dmp/insight/tag/chart',
] as const;

const creatorSelections = ['nick', 'koxId', 'koxStatusCode', 'koxTypeEqual', 'authorizedEqual',
  'contentAuditStatusEqual', 'contentPassBackEqual', 'draftAuditStatusEqual', 'itemStatusValuesEqual'];
const creatorRanges = ['coopEcpe', 'coopEcpm', 'expectedCpe', 'expectedCpm', 'persEcpe', 'persEcpm',
  ...['Pers', 'Coop'].flatMap(kind => ['30d', '90d'].flatMap(days => [
    'Count', 'InteractionCountAvg', 'InteractionsMedian', 'PlayCountAvg', 'PlayCountMedian',
  ].map(metric => 'content' + kind + metric + days)))];
const creatorDistributions = ['Age', 'Device', 'Gender', 'Region'].map(dimension => 'fans' + dimension + 'Distribution');

export const starDetailPathname = '/portal/v2/pages/myAdstar/order/detail.htm';
export const starPortraitCookieUrls = portraitRoutes.map(path => portraitGateway + path);
export const starCreatorInfoFilterKeys = [...creatorSelections, ...creatorRanges.flatMap(key => [key + 'Min', key + 'Max']),
  ...creatorDistributions.flatMap(key => [key + 'Min', key + 'Max', key + 'Enum'])];

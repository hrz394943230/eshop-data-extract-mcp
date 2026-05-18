import { DMP_API_BASE, DMP_GW_BASE } from '../config.js';
import { cdpDmpGet, cdpDmpPost } from './cdp-proxy.js';

type JsonObject = Record<string, unknown>;

export interface InsightDateParams {
  itemId: string;
  benchmarkId?: number;
  endDate?: string;
  period?: number;
}

export interface InsightReportParams extends InsightDateParams {
  startDate?: string;
  page?: number;
  pageSize?: number;
  sceneId?: string;
  keyword?: string;
}

function compactParams(params: Record<string, string | number | undefined>) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  ) as Record<string, string | number>;
}

function toYmd(date: Date): string {
  return date.toISOString().split('T')[0];
}

function normalizeDate(date: string): string {
  return date.replaceAll('-', '');
}

function defaultStartDate(endDate: string, period = 30): string {
  const d = new Date(endDate);
  d.setDate(d.getDate() - Math.max(1, period) + 1);
  return toYmd(d);
}

async function resolveInsightEndDate(endDate?: string): Promise<string> {
  if (endDate) return endDate;
  const data = await cdpDmpGet<any>(DMP_API_BASE, '/api_2/latestDay/dateRange', {
    sceneCode: 'goodsSpuCompete',
  });
  return data?.maxDate || data?.latestDate || data || toYmd(new Date(Date.now() - 86400000));
}

function readBenchmarkList(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (data && typeof data === 'object' && Array.isArray((data as any).list)) {
    return (data as any).list as Array<Record<string, unknown>>;
  }
  return [];
}

function readBenchmarkId(item: Record<string, unknown>): number | undefined {
  const raw = item.benchmarkId ?? item.id ?? item.value;
  const id = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(id) && id > 0 ? id : undefined;
}

async function resolveInsightBenchmarkId(itemId: string, benchmarkId?: number): Promise<number> {
  if (benchmarkId !== undefined && benchmarkId !== null) return benchmarkId;

  const data = await getInsightBenchmarkList(itemId);
  const resolved = readBenchmarkList(data).map(readBenchmarkId).find((id) => id !== undefined);
  if (!resolved) {
    throw new Error(`DMP benchmarkId 自动获取失败：商品 ${itemId} 没有可用 benchmark，请先调用 dmp_insight_get_benchmark_list 检查返回值`);
  }
  return resolved;
}

function reportFilter(datasetId: number, itemId: string, startDate: string, endDate: string) {
  const start = normalizeDate(startDate);
  const end = normalizeDate(endDate);
  if (datasetId === 156) {
    return [
      { datasetId, fieldId: 6794, expression: 'thedate', values: [start, end], dataType: 'date', displayType: 'DATE_RANGE', name: 'thedate', type: 'dim', shown: 'Y', conditionRequired: 1 },
      { datasetId, fieldId: 6797, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 1 },
    ];
  }
  if (datasetId === 160) {
    return [
      { datasetId, fieldId: 6902, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 0 },
      { datasetId, fieldId: 6914, expression: 'ds', values: [start, end], dataType: 'date', displayType: 'DATE_RANGE', name: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, displayRules: '{"range":400}' },
    ];
  }
  return [
    { datasetId, fieldId: 7460, expression: 'item_id', values: [itemId], dataType: 'number', displayType: 'MULTI_SELECTOR', name: '商品ID', type: 'dim', shown: 'Y', conditionRequired: 0 },
    { datasetId, fieldId: 7463, expression: 'ds', values: [start, end], dataType: 'string', displayType: 'DATE_RANGE', name: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, displayRules: '{"range":600}' },
  ];
}

async function queryRawReport(body: JsonObject): Promise<unknown> {
  return cdpDmpPost(DMP_GW_BASE, '/dataplatform/dataset/report/query.json', body);
}

async function queryReport156(params: InsightReportParams) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const startDate = params.startDate || defaultStartDate(endDate, params.period);
  return queryRawReport({
    datasetId: 156,
    type: 'INDEX_CARD',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      fuzzyConfig: { compare: Boolean(params.benchmarkId) },
      displayTotal: true,
      mergeRowCell: false,
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 6794 }, { fieldId: 6797 }],
      indexList: [
        { aggr: 'SUM', fieldId: 6813, format: '', fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6894, fuzzy: 'fineGrainedDataGeneralization', format: null },
        { aggr: 'SUM', fieldId: 6893, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { fieldId: '6986', aggr: 'SUM', format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6896, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6895, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6897, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [],
      userPageSize: params.pageSize ?? 10,
    }),
    filterCondition: JSON.stringify(reportFilter(156, params.itemId, startDate, endDate)),
  });
}

async function queryReport160(params: InsightReportParams, rows: Array<Record<string, unknown>>, extraFilter: Array<Record<string, unknown>> = []) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const startDate = params.startDate || defaultStartDate(endDate, params.period);
  const filters: Array<Record<string, unknown>> = reportFilter(160, params.itemId, startDate, endDate);
  filters.push(...extraFilter);
  return queryRawReport({
    datasetId: 160,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: true },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: filters.map((f) => ({ fieldId: f.fieldId })),
      indexList: [
        { aggr: 'SUM', fieldId: 6911, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6985, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6910, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6909, format: 'ROUND_OFF_1', fuzzy: 'smallScaleDataGeneralization' },
        { aggr: 'SUM', fieldId: 6984, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6908, format: 'ROUND_OFF_2', fuzzy: 'smallScaleDataGeneralization' },
      ],
      rowList: rows,
      userPageSize: params.pageSize ?? 50,
    }),
    filterCondition: JSON.stringify(filters),
  });
}

async function queryReport175(params: InsightReportParams) {
  const endDate = await resolveInsightEndDate(params.endDate);
  const startDate = params.startDate || defaultStartDate(endDate, params.period);
  return queryRawReport({
    datasetId: 175,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: false },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 7460 }, { fieldId: 7463 }],
      indexList: [
        { aggr: 'SUM', fieldId: 7469, format: null, fuzzy: 'coarseGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7468, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7465, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 7464, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [{ fieldId: 7459, format: null }],
      userPageSize: params.pageSize ?? 50,
    }),
    filterCondition: JSON.stringify(reportFilter(175, params.itemId, startDate, endDate)),
  });
}

export async function getInsightContext(params: InsightDateParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  const [itemInfo, benchmarkList, assetOverview] = await Promise.all([
    getInsightItemInfo(params.itemId),
    getInsightBenchmarkList(params.itemId),
    getInsightAssetOverview({ ...params, benchmarkId, endDate }),
  ]);
  return { endDate, benchmarkId, itemInfo, benchmarkList, assetOverview };
}

export async function getInsightItemInfo(itemId: string): Promise<unknown> {
  return cdpDmpGet(DMP_GW_BASE, '/api/goods/item/info', { scene: 1, itemId });
}

export async function getInsightBenchmarkList(itemId: string): Promise<unknown> {
  return cdpDmpGet(DMP_API_BASE, '/api_2/goods/benchmark/list', { itemId });
}

export async function getInsightGrowthPath(params: InsightDateParams): Promise<unknown> {
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return cdpDmpGet(DMP_GW_BASE, '/api/goods/analysis/grow/diagnose', {
    itemId: params.itemId,
    benchmarkId,
  });
}

export async function getInsightLabels(itemId: string): Promise<unknown> {
  return cdpDmpGet(DMP_GW_BASE, '/api/goods/analysis/label', { itemId });
}

export async function getInsightStrategyDiagnose(params: {
  itemId: string;
  deliverIds?: number[];
  moduleId?: string;
}): Promise<unknown> {
  return cdpDmpPost(DMP_GW_BASE, '/api/dmp/strategy/diagnose', {
    deliverIds: params.deliverIds ?? [163],
    moduleId: params.moduleId ?? '20',
    contextParams: { itemId: params.itemId },
  });
}

export async function getInsightAssetOverview(params: InsightDateParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return cdpDmpGet(DMP_API_BASE, '/api_2/goods/view/overview/v2', compactParams({
    subjectType: 1,
    subjectId: params.itemId,
    benchmarkId,
    endDate,
  }));
}

export async function getInsightAssetFlowDiagnose(params: InsightDateParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return cdpDmpGet(DMP_API_BASE, '/api_2/goods/compete/diagnose', compactParams({
    itemId: params.itemId,
    benchmarkId,
    period: params.period ?? 30,
    endDate,
  }));
}

export async function getInsightAssetFlowOverview(params: InsightReportParams): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return cdpDmpGet(DMP_API_BASE, '/api/goods/view/compete/transfer/overview', compactParams({
    subjectType: 1,
    subjectId: params.itemId,
    benchmarkId,
    period: params.period ?? 30,
    endDate,
  }));
}

export async function getInsightAssetChannelContribution(params: InsightReportParams): Promise<unknown> {
  return queryReport160({
    ...params,
    benchmarkId: await resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
  }, [{ fieldId: 6907, format: null }]);
}

export async function getInsightPeerAssetInflow(params: InsightDateParams & { page?: number; pageSize?: number }): Promise<unknown> {
  const endDate = await resolveInsightEndDate(params.endDate);
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return cdpDmpGet(DMP_API_BASE, '/api_2/goods/view/compete/subject/list', compactParams({
    subjectType: 1,
    subjectId: params.itemId,
    benchmarkId,
    endDate,
    period: params.period ?? 30,
    statusId: 0,
    transferType: 1,
    page: params.page,
    pageSize: params.pageSize,
  }));
}

export async function getInsightTrafficAnalysis(params: InsightReportParams): Promise<unknown> {
  return queryReport156({
    ...params,
    benchmarkId: await resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
  });
}

export async function getInsightChannelAnalysis(params: InsightReportParams): Promise<unknown> {
  return queryReport160({
    ...params,
    benchmarkId: await resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
  }, [
    { fieldId: 6907, format: null },
    { fieldId: 6900, format: null },
  ]);
}

export async function getInsightCrowdAnalysis(params: InsightReportParams): Promise<unknown> {
  return queryReport175({
    ...params,
    benchmarkId: await resolveInsightBenchmarkId(params.itemId, params.benchmarkId),
  });
}

export async function getInsightKeywordAnalysis(params: InsightReportParams): Promise<unknown> {
  const benchmarkId = await resolveInsightBenchmarkId(params.itemId, params.benchmarkId);
  return queryReport160(
    { ...params, benchmarkId },
    [
      { fieldId: 6907, format: null },
      { fieldId: 6900, format: null },
    ],
    params.sceneId
      ? [{
          datasetId: 160,
          fieldId: 6903,
          expression: 'scene_level1_id',
          values: [params.sceneId],
          dataType: 'number',
          displayType: 'MULTI_SELECTOR',
          name: '一级场景ID',
          type: 'dim',
          shown: 'Y',
          conditionRequired: 0,
        }]
      : [],
  );
}

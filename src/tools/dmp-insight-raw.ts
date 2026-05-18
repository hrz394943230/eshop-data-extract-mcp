import { z } from 'zod';
import {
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
} from '../dmp/index.js';
import { trimOptionalString, trimString } from './params.js';

const itemId = z.string().trim().describe('商品ID（必填）');
const benchmarkId = z.number().optional().describe('标杆 benchmarkId（可选；不传会自动从 dmp_insight_get_benchmark_list 获取第一个可用标杆）');
const endDate = z.string().trim().optional().describe('截止日期 YYYY-MM-DD；不传则取 DMP 最新可用日期');
const startDate = z.string().trim().optional().describe('开始日期 YYYY-MM-DD；报表类工具不传则按 period 自动计算');
const period = z.number().optional().describe('分析周期天数，默认 30');
const page = z.number().optional().describe('页码（可选）');
const pageSize = z.number().optional().describe('每页数量（可选）');

export const dmpInsightContextSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
};

export async function dmpInsightContextTool(params: {
  item_id: string;
  benchmark_id?: number;
  end_date?: string;
}) {
  return getInsightContext({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
  });
}

export const dmpInsightItemInfoRawSchema = { item_id: itemId };

export async function dmpInsightItemInfoRawTool(params: { item_id: string }) {
  return getInsightItemInfo(trimString(params.item_id));
}

export const dmpInsightBenchmarkListRawSchema = { item_id: itemId };

export async function dmpInsightBenchmarkListRawTool(params: { item_id: string }) {
  return getInsightBenchmarkList(trimString(params.item_id));
}

export const dmpInsightGrowthPathSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
};

export async function dmpInsightGrowthPathTool(params: {
  item_id: string;
  benchmark_id?: number;
}) {
  return getInsightGrowthPath({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
  });
}

export const dmpInsightLabelsRawSchema = { item_id: itemId };

export async function dmpInsightLabelsRawTool(params: { item_id: string }) {
  return getInsightLabels(trimString(params.item_id));
}

export const dmpInsightStrategyDiagnoseRawSchema = {
  item_id: itemId,
  deliver_ids: z.array(z.number()).optional().describe('投放渠道ID列表，默认 [163]'),
  module_id: z.string().trim().optional().describe('模块ID，默认 "20"'),
};

export async function dmpInsightStrategyDiagnoseRawTool(params: {
  item_id: string;
  deliver_ids?: number[];
  module_id?: string;
}) {
  return getInsightStrategyDiagnose({
    itemId: trimString(params.item_id),
    deliverIds: params.deliver_ids,
    moduleId: trimOptionalString(params.module_id),
  });
}

export const dmpInsightAssetOverviewRawSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
};

export async function dmpInsightAssetOverviewRawTool(params: {
  item_id: string;
  benchmark_id?: number;
  end_date?: string;
}) {
  return getInsightAssetOverview({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
  });
}

export const dmpInsightAssetFlowDiagnoseSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
  period,
};

export async function dmpInsightAssetFlowDiagnoseTool(params: {
  item_id: string;
  benchmark_id?: number;
  end_date?: string;
  period?: number;
}) {
  return getInsightAssetFlowDiagnose({
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    endDate: trimOptionalString(params.end_date),
    period: params.period,
  });
}

const reportSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  start_date: startDate,
  end_date: endDate,
  period,
  page,
  page_size: pageSize,
};

const assetFlowAnalysisSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  start_date: startDate,
  end_date: endDate,
  period,
};

function reportParams(params: {
  item_id: string;
  benchmark_id?: number;
  start_date?: string;
  end_date?: string;
  period?: number;
  page?: number;
  page_size?: number;
  scene_id?: string;
}) {
  return {
    itemId: trimString(params.item_id),
    benchmarkId: params.benchmark_id,
    startDate: trimOptionalString(params.start_date),
    endDate: trimOptionalString(params.end_date),
    period: params.period,
    page: params.page,
    pageSize: params.page_size,
    sceneId: trimOptionalString(params.scene_id),
  };
}

export const dmpInsightAssetFlowOverviewSchema = reportSchema;

export async function dmpInsightAssetFlowOverviewTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightAssetFlowOverview(reportParams(params));
}

export const dmpInsightAssetChannelContributionSchema = reportSchema;

export async function dmpInsightAssetChannelContributionTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightAssetChannelContribution(reportParams(params));
}

export const dmpInsightPeerAssetInflowSchema = {
  item_id: itemId,
  benchmark_id: benchmarkId,
  end_date: endDate,
  period,
  page,
  page_size: pageSize,
};

export async function dmpInsightPeerAssetInflowTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightPeerAssetInflow(reportParams(params));
}

export const dmpInsightTrafficAnalysisSchema = reportSchema;

export async function dmpInsightTrafficAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightTrafficAnalysis(reportParams(params));
}

export const dmpInsightAssetFlowAnalysisSchema = assetFlowAnalysisSchema;

export async function dmpInsightAssetFlowAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightAssetFlowAnalysis(reportParams(params));
}

export const dmpInsightChannelAnalysisSchema = reportSchema;

export async function dmpInsightChannelAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightChannelAnalysis(reportParams(params));
}

export const dmpInsightCrowdAnalysisSchema = reportSchema;

export async function dmpInsightCrowdAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightCrowdAnalysis(reportParams(params));
}

export const dmpInsightKeywordAnalysisSchema = {
  ...reportSchema,
  scene_id: z.string().trim().optional().describe('一级推广场景ID；关键词推广通常为 371'),
};

export async function dmpInsightKeywordAnalysisTool(params: Parameters<typeof reportParams>[0]) {
  return getInsightKeywordAnalysis(reportParams(params));
}

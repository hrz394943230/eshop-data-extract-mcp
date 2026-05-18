import { z } from 'zod';
import {
  getAssetOverview,
  getGrowDiagnose,
  getStrategyDiagnose,
  getLatestDate,
} from '../dmp/index.js';
import { trimOptionalString, trimString } from './params.js';

// ─── dmp_insight_get_asset_overview ───

export const dmpGetAssetOverviewSchema = {
  item_id: z.string().trim().describe('商品ID（必填）'),
  end_date: z.string().trim().describe('截止日期 YYYY-MM-DD（必填）'),
  benchmark_id: z
    .number()
    .optional()
    .describe('对标ID（可选，不传=不对标，从 dmp_insight_get_benchmark_list 获取）'),
};

export async function dmpGetAssetOverviewTool(params: {
  item_id: string;
  end_date: string;
  benchmark_id?: number;
}) {
  return await getAssetOverview(
    trimString(params.item_id),
    trimString(params.end_date),
    params.benchmark_id,
  );
}

// ─── dmp_insight_get_grow_diagnose ───

export const dmpGetGrowDiagnoseSchema = {
  item_id: z.string().trim().describe('商品ID（必填）'),
  benchmark_id: z
    .number()
    .describe('对标ID（必填，从 dmp_insight_get_benchmark_list 获取）。返回 tips 成长诊断文本'),
};

export async function dmpGetGrowDiagnoseTool(params: {
  item_id: string;
  benchmark_id: number;
}) {
  return await getGrowDiagnose(trimString(params.item_id), params.benchmark_id);
}

// ─── dmp_insight_get_strategy_diagnose ───

export const dmpGetStrategyDiagnoseSchema = {
  item_id: z
    .string()
    .trim()
    .describe(
      '商品ID（必填）。返回策略诊断原始数据，含 deliverId, moduleId, strategyCenterId。嵌套 JSON（actionData.moduleValues）已可通过 parseStrategyDiagnose 解析为结构化 bidType, promoScene, suggestions, strategyText',
    ),
  deliver_ids: z
    .array(z.number())
    .optional()
    .describe('投放渠道ID列表，默认 [163]'),
  module_id: z.string().trim().optional().describe('模块ID，默认 "20"'),
};

export async function dmpGetStrategyDiagnoseTool(params: {
  item_id: string;
  deliver_ids?: number[];
  module_id?: string;
}) {
  return await getStrategyDiagnose(
    trimString(params.item_id),
    params.deliver_ids,
    trimOptionalString(params.module_id),
  );
}

// ─── dmp_boom_get_latest_date ───

export const dmpGetLatestDateSchema = {
  scene_code: z
    .string()
    .trim()
    .optional()
    .describe('场景码，默认 "goodsSpuCompete"。返回 latestDate'),
};

export async function dmpGetLatestDateTool(params: {
  scene_code?: string;
}) {
  return await getLatestDate(trimOptionalString(params.scene_code));
}

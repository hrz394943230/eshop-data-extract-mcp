import { z } from 'zod';
import {
  getGrowSuccessItems,
  getItemInfo,
  getCompeteDiagnose,
} from '../dmp/index.js';
import { trimOptionalString, trimString } from './params.js';

// ─── dmp_boom_list_success_items ───

export const dmpGetCompeteSubjectsSchema = {
  item_id: z.string().trim().describe('商品ID（必填）。返回打爆路径中已成功的同品类商品列表，可作为竞品分析对象'),
  max_count: z.number().optional().describe('最大返回数量，默认 20'),
  cate_id: z.number().optional().describe('叶子类目ID（可选，不传则自动从商品信息获取）'),
};

export async function dmpGetCompeteSubjectsTool(params: {
  item_id: string;
  max_count?: number;
  cate_id?: number;
}) {
  let cateId = params.cate_id;
  if (!cateId) {
    const info = await getItemInfo(trimString(params.item_id));
    cateId = info.cateId;
    if (!cateId) throw new Error('无法获取商品类目ID，请手动传入 cate_id');
  }
  return await getGrowSuccessItems(trimString(params.item_id), params.max_count, cateId);
}

// ─── dmp_insight_get_compete_diagnose ───

export const dmpGetCompeteDiagnoseSchema = {
  item_id: z.string().trim().describe('商品ID（必填）'),
  benchmark_id: z
    .number()
    .describe('对标ID（必填，从 dmp_insight_get_benchmark_list 获取）。返回 list[] 诊断项'),
  period: z.number().optional().describe('分析周期（天），默认 30'),
  end_date: z.string().trim().optional().describe('截止日期 YYYY-MM-DD，默认今天'),
};

export async function dmpGetCompeteDiagnoseTool(params: {
  item_id: string;
  benchmark_id: number;
  period?: number;
  end_date?: string;
}) {
  return await getCompeteDiagnose(trimString(params.item_id), params.benchmark_id, {
    period: params.period,
    endDate: trimOptionalString(params.end_date),
  });
}

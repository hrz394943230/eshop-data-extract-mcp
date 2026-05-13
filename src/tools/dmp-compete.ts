import { z } from 'zod';
import {
  getGrowSuccessItems,
  getCompeteDiagnose,
} from '../dmp/index.js';

// ─── dmp_get_compete_subjects ───

export const dmpGetCompeteSubjectsSchema = {
  item_id: z.string().describe('商品ID（必填）。返回打爆路径中已成功的同品类商品列表，可作为竞品分析对象'),
};

export async function dmpGetCompeteSubjectsTool(params: {
  item_id: string;
}) {
  return await getGrowSuccessItems(params.item_id);
}

// ─── dmp_get_compete_diagnose ───

export const dmpGetCompeteDiagnoseSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  benchmark_id: z
    .number()
    .describe('对标ID（必填，从 dmp_get_benchmark_list 获取）。返回 list[] 诊断项'),
  period: z.number().optional().describe('分析周期（天），默认 30'),
  end_date: z.string().optional().describe('截止日期 YYYY-MM-DD，默认今天'),
};

export async function dmpGetCompeteDiagnoseTool(params: {
  item_id: string;
  benchmark_id: number;
  period?: number;
  end_date?: string;
}) {
  return await getCompeteDiagnose(params.item_id, params.benchmark_id, {
    period: params.period,
    endDate: params.end_date,
  });
}

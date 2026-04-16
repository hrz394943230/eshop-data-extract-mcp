import { z } from 'zod';
import {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
} from '../dmp/index.js';

// ─── dmp_compare_key_metrics ───

export const dmpCompareKeyMetricsSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('竞品商品ID（必填，从 dmp_get_compete_subjects 获取）'),
  start_date: z.string().describe('开始日期 YYYY-MM-DD（必填）'),
  end_date: z.string().describe('结束日期 YYYY-MM-DD（必填）'),
};

export async function dmpCompareKeyMetricsTool(params: {
  my_item_id: string;
  comp_item_id: string;
  start_date: string;
  end_date: string;
}) {
  const data = await queryKeyMetricsCompare(
    params.my_item_id,
    params.comp_item_id,
    params.start_date,
    params.end_date,
  );
  if (!data) throw new Error('报表查询返回空结果');
  return data;
}

// ─── dmp_compare_promo_scene ───

export const dmpComparePromoSceneSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('竞品商品ID（必填）'),
  start_date: z.string().describe('开始日期 YYYY-MM-DD（必填）'),
  end_date: z.string().describe('结束日期 YYYY-MM-DD（必填）'),
};

export async function dmpComparePromoSceneTool(params: {
  my_item_id: string;
  comp_item_id: string;
  start_date: string;
  end_date: string;
}) {
  const data = await queryPromoSceneCompare(
    params.my_item_id,
    params.comp_item_id,
    params.start_date,
    params.end_date,
  );
  if (!data) throw new Error('报表查询返回空结果');
  return data;
}

// ─── dmp_compare_crowd ───

export const dmpCompareCrowdSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('竞品商品ID（必填）'),
  start_date: z.string().describe('开始日期 YYYY-MM-DD（必填）'),
  end_date: z.string().describe('结束日期 YYYY-MM-DD（必填）'),
};

export async function dmpCompareCrowdTool(params: {
  my_item_id: string;
  comp_item_id: string;
  start_date: string;
  end_date: string;
}) {
  const data = await queryCrowdCompare(
    params.my_item_id,
    params.comp_item_id,
    params.start_date,
    params.end_date,
  );
  if (!data) throw new Error('报表查询返回空结果');
  return data;
}

import { z } from 'zod';
import {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
  queryPromoSceneDetail,
} from '../dmp/index.js';

// ─── dmp_boom_compare_key_metrics ───

export const dmpCompareKeyMetricsSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('成功品商品ID（必填，从 dmp_boom_list_success_items 获取）'),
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

// ─── dmp_boom_compare_promo_scene ───

export const dmpComparePromoSceneSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('成功品商品ID（必填）'),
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

// ─── dmp_boom_compare_crowd ───

export const dmpCompareCrowdSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('成功品商品ID（必填）'),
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

// ─── dmp_boom_get_promo_scene_detail ───

export const dmpGetPromoSceneDetailSchema = {
  my_item_id: z.string().describe('本品商品ID（必填）'),
  comp_item_id: z.string().describe('成功品商品ID（必填）'),
  start_date: z.string().describe('开始日期 YYYY-MM-DD（必填）'),
  end_date: z.string().describe('结束日期 YYYY-MM-DD（必填）'),
  scene_id: z
    .string()
    .optional()
    .describe('推广场景ID（可选）：370=人群推广,371=关键词推广,372=全站推广,373=推荐推广。不传则返回所有场景'),
};

export async function dmpGetPromoSceneDetailTool(params: {
  my_item_id: string;
  comp_item_id: string;
  start_date: string;
  end_date: string;
  scene_id?: string;
}) {
  const data = await queryPromoSceneDetail(
    params.my_item_id,
    params.comp_item_id,
    params.start_date,
    params.end_date,
    params.scene_id,
  );
  if (!data) throw new Error('报表查询返回空结果');
  return data;
}

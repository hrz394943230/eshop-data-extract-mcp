import { z } from 'zod';
import { getItemInfo, getItemLabels, getBenchmarkList } from '../dmp/index.js';

// ─── dmp_get_item_info ───

export const dmpGetItemInfoSchema = {
  item_id: z
    .string()
    .optional()
    .describe('商品ID，不传则返回 DMP 当前选中的商品'),
};

export async function dmpGetItemInfoTool(params: { item_id?: string }) {
  return await getItemInfo(params.item_id);
}

// ─── dmp_get_item_labels ───

export const dmpGetItemLabelsSchema = {
  item_id: z.string().describe('商品ID（必填）'),
};

export async function dmpGetItemLabelsTool(params: { item_id: string }) {
  return await getItemLabels(params.item_id);
}

// ─── dmp_get_benchmark_list ───

export const dmpGetBenchmarkListSchema = {
  item_id: z.string().describe('商品ID（必填）'),
};

export async function dmpGetBenchmarkListTool(params: { item_id: string }) {
  return await getBenchmarkList(params.item_id);
}

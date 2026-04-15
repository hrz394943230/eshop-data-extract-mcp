import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
  SOURCE,
  TOOL_VERSION,
} from '../dmp/index.js';
import type { DmpFileResult } from '../dmp/index.js';
import { formatTimestamp } from '../wxt/utils/time.js';

const DMP_DATA_DIR = path.join(DATA_DIR, 'dmp');

function buildFileName(toolName: string, myItemId: string, compItemId: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `dmp_${toolName}_${myItemId}_vs_${compItemId}_${ymd}_${hms}.json`;
}

async function saveCompareResult<T>(
  toolName: string,
  myItemId: string,
  compItemId: string,
  params: Record<string, unknown>,
  rows: T,
): Promise<DmpFileResult<T>> {
  const fileName = buildFileName(toolName, myItemId, compItemId);
  const filePath = path.join(DMP_DATA_DIR, fileName);
  await fs.mkdir(DMP_DATA_DIR, { recursive: true });

  const result: DmpFileResult<T> = {
    meta: {
      source: SOURCE,
      toolName: `dmp_${toolName}`,
      params,
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      savedTo: filePath,
    },
    rows,
  };

  await fs.writeFile(filePath, JSON.stringify(result, null, 2));
  return result;
}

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
  return await saveCompareResult(
    'compare_key_metrics',
    params.my_item_id,
    params.comp_item_id,
    params,
    data,
  );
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
  return await saveCompareResult(
    'compare_promo_scene',
    params.my_item_id,
    params.comp_item_id,
    params,
    data,
  );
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
  return await saveCompareResult(
    'compare_crowd',
    params.my_item_id,
    params.comp_item_id,
    params,
    data,
  );
}

import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import {
  getAssetOverview,
  getGrowDiagnose,
  getStrategyDiagnose,
  getLatestDate,
  SOURCE,
  TOOL_VERSION,
} from '../dmp/index.js';
import type { DmpFileResult, DmpFileMeta } from '../dmp/index.js';
import { formatTimestamp } from '../wxt/utils/time.js';

const DMP_DATA_DIR = path.join(DATA_DIR, 'dmp');

function buildFileName(toolName: string, itemId: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `dmp_${toolName}_${itemId}_${ymd}_${hms}.json`;
}

async function saveToFile<T>(
  toolName: string,
  itemId: string,
  params: Record<string, unknown>,
  rows: T,
): Promise<DmpFileResult<T>> {
  const fileName = buildFileName(toolName, itemId);
  const filePath = path.join(DMP_DATA_DIR, fileName);
  await fs.mkdir(DMP_DATA_DIR, { recursive: true });

  const result: DmpFileResult<T> = {
    meta: {
      source: SOURCE,
      toolName,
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

// ─── dmp_get_asset_overview ───

export const dmpGetAssetOverviewSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  end_date: z.string().describe('截止日期 YYYY-MM-DD（必填）'),
  benchmark_id: z
    .number()
    .optional()
    .describe('对标ID（可选，不传=不对标，从 dmp_get_benchmark_list 获取）'),
};

export async function dmpGetAssetOverviewTool(params: {
  item_id: string;
  end_date: string;
  benchmark_id?: number;
}) {
  const data = await getAssetOverview(
    params.item_id,
    params.end_date,
    params.benchmark_id,
  );
  return await saveToFile('asset_overview', params.item_id, params, data);
}

// ─── dmp_get_grow_diagnose ───

export const dmpGetGrowDiagnoseSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  benchmark_id: z
    .number()
    .describe('对标ID（必填，从 dmp_get_benchmark_list 获取）'),
};

export async function dmpGetGrowDiagnoseTool(params: {
  item_id: string;
  benchmark_id: number;
}) {
  return await getGrowDiagnose(params.item_id, params.benchmark_id);
}

// ─── dmp_get_strategy_diagnose ───

export const dmpGetStrategyDiagnoseSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  deliver_ids: z
    .array(z.number())
    .optional()
    .describe('投放渠道ID列表，默认 [163]'),
  module_id: z.string().optional().describe('模块ID，默认 "20"'),
};

export async function dmpGetStrategyDiagnoseTool(params: {
  item_id: string;
  deliver_ids?: number[];
  module_id?: string;
}) {
  return await getStrategyDiagnose(
    params.item_id,
    params.deliver_ids,
    params.module_id,
  );
}

// ─── dmp_get_latest_date ───

export const dmpGetLatestDateSchema = {
  scene_code: z
    .string()
    .optional()
    .describe('场景码，默认 "goodsSpuCompete"'),
};

export async function dmpGetLatestDateTool(params: {
  scene_code?: string;
}) {
  return await getLatestDate(params.scene_code);
}

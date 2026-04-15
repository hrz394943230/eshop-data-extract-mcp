import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import {
  getCompeteSubjects,
  getCompeteDiagnose,
  SOURCE,
  TOOL_VERSION,
} from '../dmp/index.js';
import type { DmpFileResult } from '../dmp/index.js';
import { formatTimestamp } from '../wxt/utils/time.js';

const DMP_DATA_DIR = path.join(DATA_DIR, 'dmp');

function buildFileName(toolName: string, itemId: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `dmp_${toolName}_${itemId}_${ymd}_${hms}.json`;
}

// ─── dmp_get_compete_subjects ───

export const dmpGetCompeteSubjectsSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  transfer_type: z
    .number()
    .optional()
    .describe('1=流入方向竞品（谁在抢你的用户），2=流出方向竞品（用户流向谁），默认 1'),
  status_id: z.number().optional().describe('状态筛选，0=全部，默认 0'),
  period: z.number().optional().describe('分析周期（天），默认 30'),
  end_date: z.string().optional().describe('截止日期 YYYY-MM-DD，默认今天'),
};

export async function dmpGetCompeteSubjectsTool(params: {
  item_id: string;
  transfer_type?: number;
  status_id?: number;
  period?: number;
  end_date?: string;
}) {
  const data = await getCompeteSubjects(params.item_id, {
    transferType: params.transfer_type,
    statusId: params.status_id,
    period: params.period,
    endDate: params.end_date,
  });

  // 落盘
  const fileName = buildFileName('compete_subjects', params.item_id);
  const filePath = path.join(DMP_DATA_DIR, fileName);
  await fs.mkdir(DMP_DATA_DIR, { recursive: true });

  const result: DmpFileResult<typeof data> = {
    meta: {
      source: SOURCE,
      toolName: 'dmp_get_compete_subjects',
      params,
      fetchedAt: formatTimestamp(),
      toolVersion: TOOL_VERSION,
      savedTo: filePath,
    },
    rows: data,
  };

  await fs.writeFile(filePath, JSON.stringify(result, null, 2));
  return result;
}

// ─── dmp_get_compete_diagnose ───

export const dmpGetCompeteDiagnoseSchema = {
  item_id: z.string().describe('商品ID（必填）'),
  benchmark_id: z
    .number()
    .describe('对标ID（必填，从 dmp_get_benchmark_list 获取）'),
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

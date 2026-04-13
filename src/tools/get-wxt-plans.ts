import { z } from 'zod';
import { getPlans } from '../wxt/index.js';
import { PLAN_STATUS, type PlanStatusKey } from '../wxt/config.js';

const statusDesc = Object.entries(PLAN_STATUS)
  .map(([k, v]) => `"${k}"(${v.label})`)
  .join('、');

export const getWxtPlansSchema = {
  scenes: z
    .array(z.string())
    .optional()
    .describe("要拉取的场景列表，默认 ['onesite','search','display']"),
  startDate: z
    .string()
    .optional()
    .describe('报表起始日期 YYYY-MM-DD，默认今天（服务器本地时区）'),
  endDate: z
    .string()
    .optional()
    .describe('报表结束日期 YYYY-MM-DD，省略时等于 startDate（单日查询）'),
  statusList: z
    .array(z.string())
    .optional()
    .describe(
      `计划状态过滤，可选值：${statusDesc}。` +
      `默认 ['start']。不传或传空数组 [] 表示全部状态。` +
      `有效推广 = ['start','pause','wait_pay']`,
    ),
  save_file_dir: z
    .string()
    .optional()
    .describe(
      '落盘目录（绝对路径），默认 {用户主目录}/.eshop-mcp/plans/（跨平台）。' +
      '文件名自动生成，返回完整路径',
    ),
};

export async function getWxtPlansTool(params: {
  scenes?: string[];
  startDate?: string;
  endDate?: string;
  statusList?: string[];
  save_file_dir?: string;
}) {
  return await getPlans(params);
}

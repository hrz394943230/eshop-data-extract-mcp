import { z } from 'zod';
import { getPlans } from '../wxt/index.js';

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
    .describe("计划状态过滤，默认 ['start']"),
  maxPlans: z
    .number()
    .optional()
    .describe('每个场景最大拉取计划数，默认 200，上限 500'),
  previewRows: z
    .number()
    .optional()
    .describe('返回体里预览 rows 的条数，默认 5，上限 20'),
  save_file_path: z
    .string()
    .optional()
    .describe('只接受绝对路径。传相对路径会报错。文件存在即覆写'),
};

export async function getWxtPlansTool(params: {
  scenes?: string[];
  startDate?: string;
  endDate?: string;
  statusList?: string[];
  maxPlans?: number;
  previewRows?: number;
  save_file_path?: string;
}) {
  return await getPlans(params);
}

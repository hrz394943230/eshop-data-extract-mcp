import { z } from 'zod';
import { getOverview } from '../wxt/index.js';
import { trimOptionalString, trimStringArray } from './params.js';

export const getWxtOverviewSchema = {
  scenes: z
    .array(z.string().trim())
    .optional()
    .describe("要拉取的场景列表，默认 ['onesite','search','display']"),
  startDate: z
    .string()
    .trim()
    .optional()
    .describe('报表起始日期 YYYY-MM-DD，默认今天（服务器本地时区）'),
  endDate: z
    .string()
    .trim()
    .optional()
    .describe('报表结束日期 YYYY-MM-DD，省略时等于 startDate（单日查询）'),
};

export async function getWxtOverviewTool(params: {
  scenes?: string[];
  startDate?: string;
  endDate?: string;
}) {
  return await getOverview({
    scenes: trimStringArray(params.scenes),
    startDate: trimOptionalString(params.startDate),
    endDate: trimOptionalString(params.endDate),
  });
}

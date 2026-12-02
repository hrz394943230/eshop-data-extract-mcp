import { z } from 'zod';
import { getPlans } from '../wxt/index.js';
import { PLAN_STATUS } from '../wxt/config.js';
import { trimOptionalString, trimStringArray } from './params.js';

const statusDesc = Object.entries(PLAN_STATUS)
  .map(([k, v]) => `"${k}"(${v.label})`)
  .join('、');

export const getWxtPlansSchema = {
  tab_id: z.string().min(1).max(128).optional().describe('万相台页面标签，由 browser_list_tabs 获取'),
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
  statusList: z
    .array(z.string().trim())
    .optional()
    .describe(
      `计划状态过滤，可选值：${statusDesc}。` +
      `省略或传空数组 [] 时使用 ['start']。` +
      `有效推广 = ['start','pause','wait_pay']`,
    ),
  itemIds: z
    .array(z.string().trim())
    .optional()
    .describe('商品 ID 列表过滤。传入后仅返回 item_id 在该列表内的计划明细'),
};

export async function getWxtPlansTool(params: {
  tab_id?: string;
  scenes?: string[];
  startDate?: string;
  endDate?: string;
  statusList?: string[];
  itemIds?: string[];
}) {
  return await getPlans({
    tabId: params.tab_id,
    scenes: trimStringArray(params.scenes),
    startDate: trimOptionalString(params.startDate),
    endDate: trimOptionalString(params.endDate),
    statusList: trimStringArray(params.statusList),
    itemIds: trimStringArray(params.itemIds),
  });
}

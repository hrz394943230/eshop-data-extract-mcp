import { z } from 'zod';
import { listShopCategories, listShopItems } from '../dmp/index.js';
import { trimOptionalString } from './params.js';

// ─── dmp_boom_list_shop_categories ───

export const dmpListShopCategoriesSchema = {};

export async function dmpListShopCategoriesTool() {
  return await listShopCategories();
}

// ─── dmp_boom_list_shop_items ───

export const dmpListShopItemsSchema = {
  cate1_id: z.number().optional().describe('一级类目ID'),
  cate2_id: z.number().optional().describe('二级类目ID'),
  leaf_cate_id: z.number().optional().describe('叶子类目ID（最精确）'),
  keyword: z.string().trim().optional().describe('按商品标题或ID搜索'),
  life_stage_codes: z
    .string()
    .trim()
    .optional()
    .describe('生命周期阶段代码，逗号分隔（2=新品,4=成熟,5=稳定）'),
  page: z.number().optional().describe('页码，默认 1'),
  page_size: z.number().optional().describe('每页数量，默认 20'),
  sort: z.string().trim().optional().describe('排序字段，如 gmv30d, onlineDays'),
  order: z.enum(['asc', 'desc']).optional().describe('排序方向，默认 desc'),
  begin_date: z
    .string()
    .trim()
    .optional()
    .describe('开始日期 YYYY-MM-DD，不传则自动计算（endDate - 180天）'),
  end_date: z
    .string()
    .trim()
    .optional()
    .describe('结束日期 YYYY-MM-DD，不传则自动获取最新可用日期（T+1）'),
};

export async function dmpListShopItemsTool(params: {
  cate1_id?: number;
  cate2_id?: number;
  leaf_cate_id?: number;
  keyword?: string;
  life_stage_codes?: string;
  page?: number;
  page_size?: number;
  sort?: string;
  order?: 'asc' | 'desc';
  begin_date?: string;
  end_date?: string;
}) {
  return await listShopItems({
    cate1Id: params.cate1_id,
    cate2Id: params.cate2_id,
    leafCateId: params.leaf_cate_id,
    keyword: trimOptionalString(params.keyword),
    lifeStageCodes: trimOptionalString(params.life_stage_codes),
    page: params.page,
    pageSize: params.page_size,
    sort: trimOptionalString(params.sort),
    order: params.order,
    beginDate: trimOptionalString(params.begin_date),
    endDate: trimOptionalString(params.end_date),
  });
}

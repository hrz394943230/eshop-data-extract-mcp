import { z } from 'zod';
import { listShopCategories, listShopItems } from '../dmp/index.js';

// ─── dmp_list_shop_categories ───

export const dmpListShopCategoriesSchema = {};

export async function dmpListShopCategoriesTool() {
  return await listShopCategories();
}

// ─── dmp_list_shop_items ───

export const dmpListShopItemsSchema = {
  cate1_id: z.number().optional().describe('一级类目ID'),
  cate2_id: z.number().optional().describe('二级类目ID'),
  leaf_cate_id: z.number().optional().describe('叶子类目ID（最精确）'),
  keyword: z.string().optional().describe('按商品标题或ID搜索'),
  life_stage_codes: z
    .string()
    .optional()
    .describe('生命周期阶段代码，逗号分隔'),
  page: z.number().optional().describe('页码，默认 1'),
  page_size: z.number().optional().describe('每页数量，默认 20'),
};

export async function dmpListShopItemsTool(params: {
  cate1_id?: number;
  cate2_id?: number;
  leaf_cate_id?: number;
  keyword?: string;
  life_stage_codes?: string;
  page?: number;
  page_size?: number;
}) {
  return await listShopItems({
    cate1Id: params.cate1_id,
    cate2Id: params.cate2_id,
    leafCateId: params.leaf_cate_id,
    keyword: params.keyword,
    lifeStageCodes: params.life_stage_codes,
    page: params.page,
    pageSize: params.page_size,
  });
}

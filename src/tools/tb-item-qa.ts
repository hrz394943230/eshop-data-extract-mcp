import { z } from 'zod';
import { getItemQa } from '../taobao/api/qa.js';

export const tbItemQaSchema = {
  item_id: z.string().describe('商品 ID'),
  max_count: z.number().optional().describe('最大抓取条数，默认 20，硬上限 50'),
  page: z.number().optional().describe('起始页码，默认 1'),
  include_all_answers: z.boolean().optional().describe('是否获取每个问题的全部回答，默认 false（只返回置顶回答）'),
};

export async function tbItemQaTool(params: {
  item_id: string;
  max_count?: number;
  page?: number;
  include_all_answers?: boolean;
}) {
  return await getItemQa({
    item_id: params.item_id,
    max_count: params.max_count,
    page: params.page,
    include_all_answers: params.include_all_answers,
  });
}

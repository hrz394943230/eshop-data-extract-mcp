import { z } from 'zod';
import { getItemDetail } from '../taobao/api/detail.js';

export const tbItemDetailSchema = {
  item_id: z.string().describe('商品数字 ID'),
};

export async function tbItemDetailTool(params: { item_id: string }) {
  return await getItemDetail(params.item_id);
}

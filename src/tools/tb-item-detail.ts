import { z } from 'zod';
import { getItemDetail } from '../taobao-cdp/api/detail.js';

export const tbItemDetailSchema = {
  item_id: z.string().trim().regex(/^\d{1,32}$/).describe('淘宝或天猫商品数字 ID'),
};

export async function tbItemDetailTool(params: { item_id: string }) {
  return getItemDetail(tbItemDetailSchema.item_id.parse(params.item_id));
}

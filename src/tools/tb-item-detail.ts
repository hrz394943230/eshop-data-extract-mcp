import { z } from 'zod';
import type { ItemDetail } from '../taobao/api/detail.js';
import { TAOBAO_BACKEND } from '../taobao/backend.js';

export const tbItemDetailSchema = {
  item_id: z.string().describe('商品数字 ID'),
};

const getItemDetailPromise: Promise<(id: string) => Promise<ItemDetail>> =
  TAOBAO_BACKEND === 'cdp'
    ? import('../taobao-cdp/index.js').then((m) => m.getItemDetail)
    : import('../taobao/api/detail.js').then((m) => m.getItemDetail);

export async function tbItemDetailTool(params: { item_id: string }) {
  const getItemDetail = await getItemDetailPromise;
  return await getItemDetail(params.item_id);
}

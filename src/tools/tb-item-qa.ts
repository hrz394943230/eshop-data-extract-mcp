import { z } from 'zod';
import type { QaParams, QaResult } from '../taobao/api/qa.js';
import { TAOBAO_BACKEND } from '../taobao/backend.js';
import { trimString } from './params.js';

export const tbItemQaSchema = {
  item_id: z.string().trim().describe('商品 ID'),
  max_count: z.number().optional().describe('最大抓取条数，默认 20，硬上限 50'),
  page: z.number().optional().describe('起始页码，默认 1'),
  include_all_answers: z.boolean().optional().describe('是否获取每个问题的全部回答，默认 false（只返回置顶回答）'),
  answer_page: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 10).optional()
    .describe('展开回答的起始页，默认 1。续荷取工具返回的 answer_next_page'),
  answer_question_id: z.string().trim().min(1).optional()
    .describe('只展开指定 question_id 的回答，用于续读单个问题'),
};

const getItemQaPromise: Promise<(p: QaParams) => Promise<QaResult>> =
  TAOBAO_BACKEND === 'cdp'
    ? import('../taobao-cdp/index.js').then((m) => m.getItemQa)
    : import('../taobao/api/qa.js').then((m) => m.getItemQa);

export async function tbItemQaTool(params: {
  item_id: string;
  max_count?: number;
  page?: number;
  include_all_answers?: boolean;
  answer_page?: number;
  answer_question_id?: string;
}) {
  const getItemQa = await getItemQaPromise;
  return await getItemQa({
    item_id: trimString(params.item_id),
    max_count: params.max_count,
    page: params.page,
    include_all_answers: params.include_all_answers,
    answer_page: params.answer_page,
    answer_question_id: params.answer_question_id,
  });
}

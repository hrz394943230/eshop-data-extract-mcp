import { collectItemQa, type QaParams, type QaResult } from '../../taobao/api/qa.js';
import { openWorkerMtopSession } from '../evaluate.js';
import { verifyItemId } from './detail.js';

export async function getItemQa(params: QaParams): Promise<QaResult> {
  const startTime = Date.now();
  const { request, getUserId } = await openWorkerMtopSession();
  return collectItemQa(params, {
    startTime,
    request: request<Record<string, unknown>>,
    verifyItem: id => verifyItemId(id, request),
    getUserId,
  });
}

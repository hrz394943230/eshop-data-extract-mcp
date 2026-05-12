/**
 * 商品详情（CDP backend）：并发调 getdetail + getdesc + pcdetail.data.get，
 * 响应已由 callMtop 走过 classifyMtopResult 分类；getdesc / pcdetail 失败静默降级为空。
 */

import { assertUsableItemDetail, parseItemDetail, type ItemDetail } from '../../taobao/api/detail.js';
import { callMtop } from '../evaluate.js';

export async function getItemDetail(itemId: string): Promise<ItemDetail> {
  const [detailRes, descSettled, pcDetailSettled] = await Promise.all([
    callMtop<Record<string, unknown>>(
      'mtop.taobao.detail.getdetail',
      '6.0',
      { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
    ),
    callMtop<Record<string, unknown>>(
      'mtop.taobao.detail.getdesc',
      '6.0',
      { id: itemId, type: '1' },
    ).catch(() => null),
    callMtop<Record<string, unknown>>(
      'mtop.taobao.pcdetail.data.get',
      '1.0',
      { id: itemId },
    ).catch(() => null),
  ]);

  const detail = parseItemDetail(detailRes, descSettled, pcDetailSettled, itemId);
  assertUsableItemDetail(detail);
  return detail;
}

/** 轻量存在性校验（供 reviews/qa CDP 实现兜底用） */
export async function verifyItemId(itemId: string): Promise<void> {
  await callMtop<Record<string, unknown>>(
    'mtop.taobao.detail.getdetail',
    '6.0',
    { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
  );
}

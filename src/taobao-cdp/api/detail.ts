/**
 * 商品详情优先读取图文（getdesc）与 PC 扩展（pcdetail），主详情（getdetail）作为兜底。
 * 平台验证中止余下请求。
 */

import { assertUsableItemDetail, parseItemDetail, type ItemDetail } from '../../taobao/api/detail.js';
import { callMtop, openWorkerMtopSession } from '../evaluate.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import { TaobaoError } from '../../taobao/api/errors.js';
import type { MtopResponse } from '../../taobao/api/types.js';

async function settleDetailSource(
  request: Promise<MtopResponse<Record<string, unknown>>>,
) {
  try {
    return { response: await request, rateLimited: false };
  } catch (error) {
    if (error instanceof CdpPageError && error.code !== 'PAGE_READ_FAILED') throw error;
    if (error instanceof TaobaoError && ['AUTH_EXPIRED', 'IDENTITY_MISMATCH'].includes(error.code)) throw error;
    return { response: null, rateLimited: error instanceof TaobaoError && error.code === 'RATE_LIMITED' };
  }
}

export async function getItemDetail(
  itemId: string,
  request?: typeof callMtop,
): Promise<ItemDetail> {
  const call = request ?? (await openWorkerMtopSession()).request;
  const requestPcDetail = (timeout?: number) => call<Record<string, unknown>>(
    'mtop.taobao.pcdetail.data.get', '1.0', {
      id: itemId, detail_v: '3.3.2',
      exParams: JSON.stringify({ id: itemId, queryParams: `id=${itemId}`,
        domain: 'https://item.taobao.com', path_name: '/item.htm', pcSource: 'pcTaobaoMain' }),
    }, timeout,
  );
  // 2026-12 起 mtop.taobao.detail.getdetail 在页面内也会被风控 deny 并挂起；
  // 优先读仍可用的 pcdetail + getdesc，只有 pcdetail 没有响应时才回退 getdetail。
  const descSettled = await settleDetailSource(call<Record<string, unknown>>(
    'mtop.taobao.detail.getdesc',
    '6.0',
    { id: itemId, type: '1' },
  ));
  const pcDetailSettled = await settleDetailSource(requestPcDetail());
  let detailSettled: Awaited<ReturnType<typeof settleDetailSource>> | null = null;
  if (!pcDetailSettled.response) {
    detailSettled = await settleDetailSource(call<Record<string, unknown>>(
      'mtop.taobao.detail.getdetail',
      '6.0',
      { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
    ));
  }
  const detailRes = detailSettled?.response ?? null;

  const detail = parseItemDetail(detailRes, descSettled.response, pcDetailSettled.response, itemId);
  if (descSettled.rateLimited) detail.source_status.description = 'rate_limited';
  if (pcDetailSettled.rateLimited) {
    if (detail.source_status.sku !== 'available') detail.source_status.sku = 'rate_limited';
    if (detail.source_status.videos === 'unavailable') detail.source_status.videos = 'rate_limited';
  }
  assertUsableItemDetail(detail);
  return detail;
}

/** 存在性校验（供 reviews/qa CDP 实现兜底用） */
export async function verifyItemId(itemId: string, request = callMtop): Promise<void> {
  await request<Record<string, unknown>>(
    'mtop.taobao.pcdetail.data.get',
    '1.0',
    {
      id: itemId, detail_v: '3.3.2',
      exParams: JSON.stringify({ id: itemId, queryParams: `id=${itemId}`,
        domain: 'https://item.taobao.com', path_name: '/item.htm', pcSource: 'pcTaobaoMain' }),
    },
  );
}

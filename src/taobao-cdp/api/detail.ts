/**
 * 商品详情按主详情、图文、PC 扩展的顺序读取。平台验证中止余下请求。
 */

import { assertUsableItemDetail, parseItemDetail, type ItemDetail } from '../../taobao/api/detail.js';
import { callMtop, openWorkerMtopSession } from '../evaluate.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import { TaobaoError } from '../../taobao/api/errors.js';
import type { MtopResponse } from '../../taobao/api/types.js';
import type { DesktopItemSnapshot } from './detail-page.js';

async function settleDetailSource(
  request: Promise<MtopResponse<Record<string, unknown>>>,
) {
  try {
    return { response: await request, rateLimited: false };
  } catch (error) {
    if (error instanceof CdpPageError && error.code !== 'PAGE_READ_FAILED') throw error;
    return { response: null, rateLimited: error instanceof TaobaoError && error.code === 'RATE_LIMITED' };
  }
}

export async function getItemDetail(
  itemId: string,
  request?: typeof callMtop,
  desktop?: DesktopItemSnapshot | null,
): Promise<ItemDetail> {
  const call = request ?? (await openWorkerMtopSession()).request;
  const requestPcDetail = (timeout?: number) => call<Record<string, unknown>>(
    'mtop.taobao.pcdetail.data.get', '1.0', { id: itemId }, timeout,
  );
  const desktopHasMatrix = desktop?.skuBase?.skus.every(({ skuId }) => {
    if (skuId === undefined) return false;
    const price = desktop?.skuCore?.sku2info[String(skuId)]?.price?.priceText;
    return typeof price === 'string' ? price.trim().length > 0 : typeof price === 'number' && Number.isFinite(price);
  });
  const detailRes = await call<Record<string, unknown>>(
    'mtop.taobao.detail.getdetail',
    '6.0',
    { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
  );
  const descSettled = await settleDetailSource(call<Record<string, unknown>>(
    'mtop.taobao.detail.getdesc',
    '6.0',
    { id: itemId, type: '1' },
  ));
  const pcDetailSettled = await settleDetailSource(requestPcDetail(desktopHasMatrix ? 4_000 : undefined));

  const detail = parseItemDetail(detailRes, descSettled.response, pcDetailSettled.response, itemId, desktop);
  if (descSettled.rateLimited) detail.source_status.description = 'rate_limited';
  if (pcDetailSettled.rateLimited) {
    if (detail.source_status.sku !== 'available') detail.source_status.sku = 'rate_limited';
    if (detail.source_status.videos === 'unavailable') detail.source_status.videos = 'rate_limited';
  }
  assertUsableItemDetail(detail);
  return detail;
}

/** 轻量存在性校验（供 reviews/qa CDP 实现兜底用） */
export async function verifyItemId(itemId: string, request = callMtop): Promise<void> {
  await request<Record<string, unknown>>(
    'mtop.taobao.detail.getdetail',
    '6.0',
    { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
  );
}

import { z } from 'zod';
import type { ItemDetail } from '../taobao/api/detail.js';
import { TAOBAO_BACKEND } from '../taobao/backend.js';
import { trimString } from './params.js';
import { listSupportedPages, readAuthorizedPage, type PageProbe } from '../cdp/page-session.js';
import { taobaoItemPageDefinition, taobaoPageDefinition } from '../cdp/taobao-page.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { TaobaoError } from '../taobao/api/errors.js';
import { getItemDetail as getCdpItemDetail } from '../taobao-cdp/api/detail.js';
import { pageMtopCaller } from '../taobao-cdp/evaluate.js';
import { readDesktopItemSnapshot } from '../taobao-cdp/api/detail-page.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';

export const tbItemDetailSchema = {
  item_id: z.string().trim().optional().describe('商品数字 ID，省略时读取已打开的商品页'),
  tab_id: z.string().min(1).max(128).optional().describe('读取已打开商品页时可指定标签，由 browser_list_tabs 获取'),
};

const getItemDetailPromise: Promise<(id: string) => Promise<ItemDetail>> =
  TAOBAO_BACKEND === 'cdp'
    ? import('../taobao-cdp/index.js').then((m) => m.getItemDetail)
    : import('../taobao/api/detail.js').then((m) => m.getItemDetail);

export async function tbItemDetailTool(params: { item_id?: string; tab_id?: string }) {
  if (params.item_id !== undefined) {
    if (params.tab_id !== undefined) throw new Error('item_id 与 tab_id 只能提供一个');
    const id = trimString(params.item_id);
    if (TAOBAO_BACKEND === 'cdp' && /^\d{1,32}$/.test(id)) {
      const detail = await tryDetailInBuyerSession(id);
      if (detail) return detail;
    }
    const getItemDetail = await getItemDetailPromise;
    return await getItemDetail(id);
  }
  return unwrapPageDetail(await readAuthorizedPage(taobaoItemPageDefinition, { tabId: params.tab_id },
    page => readPageDetail(page)));
}

const sessionSelectionErrors = new Set([
  'CDP_UNAVAILABLE', 'TAB_REQUIRED', 'TAB_NOT_FOUND', 'AUTH_UNVERIFIED',
  'AUTH_EXPIRED', 'PLATFORM_VERIFICATION', 'IDENTITY_MISMATCH',
]);

async function tryDetailInBuyerSession(itemId: string): Promise<ItemDetail | null> {
  const accountId = (await loadLatestTaobaoBuyerCookie())?.accountId;
  if (!accountId) return null;
  const expectedIdentity = { accountId };
  const matchesProduct = (url: URL) => taobaoItemPageDefinition.classify(url) === 'supported' &&
    url.searchParams.getAll('id').length === 1 && url.searchParams.get('id') === itemId;
  let sourceAuthorized = false;
  const onSourceAuthorized = () => { sourceAuthorized = true; };
  try {
    const pages = await listSupportedPages(taobaoItemPageDefinition);
    const product = pages.find(page => matchesProduct(new URL(page.url)));
    const workUrl = new URL('https://item.taobao.com/item.htm');
    workUrl.searchParams.set('id', itemId);
    return unwrapPageDetail(await readAuthorizedPage(
      product ? taobaoItemPageDefinition : taobaoPageDefinition,
      product
        ? { tabId: product.targetId, expectedIdentity, onSourceAuthorized }
        : { workUrl, matchesWorkUrl: matchesProduct, expectedIdentity, onSourceAuthorized },
      page => readPageDetail(page, itemId),
    ));
  } catch (error) {
    if (!sourceAuthorized && error instanceof CdpPageError && sessionSelectionErrors.has(error.code)) return null;
    throw error;
  }
}

type PageDetailOutcome = { detail: ItemDetail } | { error: TaobaoError };

function unwrapPageDetail(outcome: PageDetailOutcome): ItemDetail {
  if ('error' in outcome) throw outcome.error;
  return outcome.detail;
}

async function readPageDetail(page: PageProbe, expectedId?: string): Promise<PageDetailOutcome> {
  const identity = await page.evaluate(`(() => {
    const url = new URL(location.href);
    const ids = url.searchParams.getAll('id');
    return ids.length === 1 && /^\\d{1,32}$/.test(ids[0])
      ? { itemId: ids[0], canonicalUrl: url.origin + url.pathname + '?id=' + ids[0] }
      : null;
  })()`) as { itemId: string; canonicalUrl: string } | null;
  if (!identity) throw new CdpPageError('PAGE_UNSUPPORTED');
  const { itemId, canonicalUrl } = identity;
  if (expectedId && itemId !== expectedId) throw new CdpPageError('IDENTITY_MISMATCH');
  try {
    const desktop = await readDesktopItemSnapshot(page);
    if (desktop && desktop.item.itemId !== itemId) throw new CdpPageError('IDENTITY_MISMATCH');
    const detail = await getCdpItemDetail(itemId, pageMtopCaller(page), desktop);
    if (detail.item_id !== itemId) throw new CdpPageError('IDENTITY_MISMATCH');
    return { detail: { ...detail, detail_url: canonicalUrl } };
  } catch (error) {
    if (error instanceof TaobaoError) return { error };
    throw error;
  }
}

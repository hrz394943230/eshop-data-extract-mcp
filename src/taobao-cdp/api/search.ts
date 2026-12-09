/**
 * 使用搜索页内的 lib.mtop 搜索。
 *
 * 搜索接口必须从 s.taobao.com/search 页面上下文发起，并且要使用买家 Chrome
 * Profile 的默认上下文：复制到隔离上下文里的登录 Cookie 缺少 x5sec 等设备
 * 风控 Cookie，平台会直接对推荐接口下发 punish/滑块。默认上下文等价于真实
 * 浏览器会话，读完仍立即关闭临时页，不污染共用 worker tab。
 */

import type CDP from 'chrome-remote-interface';
import {
  buildSearchRequestData,
  parseSearchResponse,
  type SearchParams,
} from '../../taobao/api/search.js';
import type { SearchResult } from '../../taobao/api/types.js';
import { CdpPageError, browserHasVerificationNotice } from '../../cdp/page-errors.js';
import { readTaobaoIdentityFromClient } from '../../cdp/taobao-page.js';
import { withBuyerBrowserRead } from '../../cookie/managed-chrome.js';
import { loadLatestTaobaoBuyerCookie } from '../../cookie/manager.js';
import { connectBuyerPageTarget, openBuyerChrome } from '../../cookie/taobao-buyer-login.js';
import { TaobaoError } from '../../taobao/api/errors.js';
import { callMtopInClient } from '../evaluate.js';

const SEARCH_ORIGIN = 'https://s.taobao.com';
const SEARCH_PAGE = `${SEARCH_ORIGIN}/search`;
const READY_TIMEOUT_MS = 20_000;

export async function searchItems(params: SearchParams): Promise<SearchResult> {
  const { page = 1 } = params;
  const data = buildSearchRequestData(params);
  const url = buildSearchPageUrl(params);
  const buyer = await loadLatestTaobaoBuyerCookie();
  if (!buyer) {
    throw new TaobaoError(
      'AUTH_EXPIRED',
      '淘宝买家 cookie 不可用或来源不明确，请先调用 login（platform=taobao） 登录个人淘宝账号。login（platform=taobao_tmall） 保存的商家账号不会用于淘宝 C 端搜索。',
    );
  }

  return withBuyerBrowserRead(async () => {
    const browser = await openBuyerChrome(true);
    let targetId: string | undefined;
    let client: CDP.Client | undefined;
    try {
      ({ targetId } = await browser.Target.createTarget({ url, background: true }));
      client = await connectBuyerPageTarget(targetId);
      await client.Runtime.enable();
      await client.Network.enable();
      await client.Page.enable();
      await waitForSearchPage(client);

      const { accountId } = await readTaobaoIdentityFromClient(client);
      if (accountId !== buyer.accountId) throw new CdpPageError('IDENTITY_MISMATCH');

      const response = await callMtopInClient<Record<string, unknown>>(
        client,
        'mtop.relationrecommend.WirelessRecommend.recommend',
        '2.0',
        data,
      );
      return parseSearchResponse(response?.data ?? {}, page);
    } finally {
      await client?.close().catch(() => {});
      if (targetId) await browser.Target.closeTarget({ targetId }).catch(() => {});
      await browser.close().catch(() => {});
    }
  });
}

export function buildSearchPageUrl(params: SearchParams): string {
  const { keyword, sort = 'default', price_min, price_max, page = 1 } = params;
  const url = new URL(SEARCH_PAGE);
  url.searchParams.set('q', keyword);
  url.searchParams.set('tab', 'all');
  if (page > 1) url.searchParams.set('page', String(page));
  if (sort === 'sales') url.searchParams.set('sort', 'sale');
  if (sort === 'price_asc') url.searchParams.set('sort', 'price-asc');
  if (sort === 'price_desc') url.searchParams.set('sort', 'price-desc');
  if (price_min !== undefined) url.searchParams.set('start_price', String(price_min));
  if (price_max !== undefined) url.searchParams.set('end_price', String(price_max));
  return url.href;
}

async function waitForSearchPage(client: CDP.Client): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let readyAt = 0;
  while (Date.now() < deadline) {
    const { result } = await client.Runtime.evaluate({
      expression: `(() => {
        if (${browserHasVerificationNotice}) return 'verification';
        if (document.querySelector('iframe[src*="punish"],iframe[src*="action=deny"]')) return 'punish';
        const host = location.hostname;
        if (host === 'login.taobao.com' || host === 'login.tmall.com' || host === 'passport.taobao.com') return 'login';
        if (host !== 's.taobao.com') return 'loading';
        return typeof window.lib?.mtop?.request === 'function' ? 'ready' : 'loading';
      })()`,
      returnByValue: true,
    });
    switch (result.value) {
      case 'ready':
        if (readyAt === 0) readyAt = Date.now();
        if (Date.now() - readyAt >= 1_000) return;
        break;
      case 'verification': throw new CdpPageError('PLATFORM_VERIFICATION');
      case 'punish': throw new CdpPageError('PLATFORM_RISK_CONTROL');
      case 'login': throw new CdpPageError('AUTH_EXPIRED');
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new CdpPageError('PAGE_READ_FAILED');
}

/**
 * 使用买家 Chrome 的 lib.mtop 调用淘宝移动搜索 appsearch 接口。
 *
 * PC 搜索页主接口在部分账号下会返回 RGV587 并弹出滑块；官方移动 H5 搜索页
 * 使用同一移动搜索服务，实测可正常返回 JSON 且支持 page 翻页。请求仍需从已登录的持久化买家
 * Chrome 发起，以复用完整 Cookie 和签名上下文；业务数据只读取 mtop JSON。
 */

import type CDP from 'chrome-remote-interface';
import {
  SEARCH_API,
  SEARCH_API_VERSION,
  buildSearchRequestData,
  parseSearchResponse,
  type SearchParams,
} from '../../taobao/api/search.js';
import type { SearchResult } from '../../taobao/api/types.js';
import { CdpPageError, browserHasVerificationNotice } from '../../cdp/page-errors.js';
import { readTaobaoIdentityFromClient } from '../../cdp/taobao-page.js';
import { withBuyerBrowserRead, withInteractiveChrome } from '../../cookie/managed-chrome.js';
import { loadLatestTaobaoBuyerCookie } from '../../cookie/manager.js';
import { connectBuyerPageTarget, openBuyerChrome } from '../../cookie/taobao-buyer-login.js';
import { TaobaoError } from '../../taobao/api/errors.js';
import { callMtopInClient } from '../evaluate.js';

const SEARCH_CONTEXT_ORIGIN = 'https://s.m.taobao.com';
const SEARCH_CONTEXT_PATH = '/h5';
const MOBILE_USER_AGENT = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const READY_TIMEOUT_MS = 20_000;
const PAGE_CACHE_TTL_MS = 120_000;
const PAGE_CACHE_LIMIT = 16;
let activeTargetId: string | undefined;
let searchQueue = Promise.resolve();

interface PageChain {
  /** ids[page-1] 是第 page 页商品的 ID 链，翻页时作为 itemIds 传给平台。 */
  ids: string[][];
  results: SearchResult[];
  at: number;
}

const pageChains = new Map<string, PageChain>();

function chainKey(params: SearchParams, accountId: string): string {
  return JSON.stringify([accountId, params.keyword, params.sort ?? 'default',
    params.price_min ?? null, params.price_max ?? null]);
}

function readChain(key: string): PageChain {
  const now = Date.now();
  const current = pageChains.get(key);
  if (current && now - current.at <= PAGE_CACHE_TTL_MS) return current;
  const chain: PageChain = { ids: [], results: [], at: now };
  pageChains.set(key, chain);
  if (pageChains.size > PAGE_CACHE_LIMIT) {
    const oldest = pageChains.keys().next().value;
    if (oldest !== undefined) pageChains.delete(oldest);
  }
  return chain;
}

function serializeSearch<T>(run: () => Promise<T>): Promise<T> {
  const result = searchQueue.then(run, run);
  searchQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function searchItems(params: SearchParams): Promise<SearchResult> {
  const { page = 1 } = params;
  const buyer = await loadLatestTaobaoBuyerCookie();
  if (!buyer) {
    throw new TaobaoError(
      'AUTH_EXPIRED',
      '淘宝买家 cookie 不可用或来源不明确，请先调用 login（platform=taobao） 登录个人淘宝账号。login（platform=taobao_tmall） 保存的商家账号不会用于淘宝 C 端搜索。',
    );
  }

  // Switch to the persistent interactive browser before taking the read
  // lease. The lease protects active page reads from a concurrent headless
  // switch, but the switch itself must not be blocked by our own lease.
  return serializeSearch(() => withInteractiveChrome('buyer', async () => {
    const browser = await openBuyerChrome();
    try {
      return await withBuyerBrowserRead(async () => {
        let client: CDP.Client | undefined;
        let targetId: string | undefined;
        let keepTarget = false;
        try {
          targetId = await ensureSearchTarget(browser);
          client = await connectBuyerPageTarget(targetId);
          await client.Runtime.enable();
          await client.Network.enable();
          await client.Page.enable();
          await client.Emulation.setUserAgentOverride({
            userAgent: MOBILE_USER_AGENT,
            platform: 'Linux armv8l',
            acceptLanguage: 'zh-CN,zh;q=0.9',
          });
          await client.Page.bringToFront();
          await client.Page.navigate({ url: buildSearchPageUrl(params) });
          await waitForSearchContext(client);

          const { accountId } = await readTaobaoIdentityFromClient(client);
          if (accountId !== buyer.accountId) throw new CdpPageError('IDENTITY_MISMATCH');

          const chain = readChain(chainKey(params, accountId));
          const cached = chain.results[page - 1];
          if (cached) return cached;

          // 平台翻页依赖上一页 itemIds：请求第 N 页前必须先拿到第 N-1 页。
          // 已缓存的前置页直接复用，避免每次 page 请求都从第 1 页重放。
          let current: SearchResult | undefined;
          for (let index = chain.results.length; index < page; index += 1) {
            const nextPage = index + 1;
            const previousIds = nextPage === 1 ? [] : chain.ids[nextPage - 2] ?? [];
            const response = await callMtopInClient<Record<string, unknown>>(
              client,
              SEARCH_API,
              SEARCH_API_VERSION,
              buildSearchRequestData({ ...params, page: nextPage }, previousIds),
            );
            current = parseSearchResponse(response?.data ?? {}, nextPage);
            chain.ids[nextPage - 1] = current.items.map(item => item.item_id);
            chain.results[nextPage - 1] = current;
            chain.at = Date.now();
            if (!current.items.length && nextPage < page) {
              return { items: [], totalResults: current.totalResults, currentPage: page, hasMore: false };
            }
          }
          return current ?? chain.results[page - 1];
        } catch (error) {
          keepTarget = error instanceof CdpPageError &&
            (error.code === 'PLATFORM_VERIFICATION' || error.code === 'PLATFORM_RISK_CONTROL');
          throw error;
        } finally {
          await client?.close().catch(() => {});
          if (targetId && !keepTarget) {
            await browser.Target.closeTarget({ targetId }).catch(() => {});
            // closeTarget 是异步生效的：目标在短时间内仍可能出现在
            // Target.getTargets() 里，下次复用会连接到一个正在关闭的
            // target，DevTools 返回 500。关闭后立即作废缓存，强制新建。
            if (activeTargetId === targetId) activeTargetId = undefined;
          }
        }
      });
    } finally {
      await browser.close().catch(() => {});
    }
  }));
}

async function ensureSearchTarget(browser: CDP.Client): Promise<string> {
  if (activeTargetId) {
    const { targetInfos } = await browser.Target.getTargets();
    if (targetInfos.some(target => target.type === 'page' && target.targetId === activeTargetId)) return activeTargetId;
    activeTargetId = undefined;
  }
  const { targetId } = await browser.Target.createTarget({ url: 'about:blank' });
  activeTargetId = targetId;
  return targetId;
}

export function buildSearchPageUrl(params: SearchParams): string {
  const url = new URL(SEARCH_CONTEXT_PATH, SEARCH_CONTEXT_ORIGIN);
  url.searchParams.set('q', params.keyword);
  url.searchParams.set('tab', 'all');
  return url.href;
}

async function waitForSearchContext(client: CDP.Client): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let readyAt = 0;
  while (Date.now() < deadline) {
    const { result } = await client.Runtime.evaluate({
      expression: `(() => {
        if (${browserHasVerificationNotice}) return 'verification';
        const host = location.hostname;
        if (host === 'login.taobao.com' || host === 'login.tmall.com' || host === 'passport.taobao.com') return 'login';
        if (host !== 's.m.taobao.com' || location.pathname !== '/h5') return 'loading';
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
      case 'login': throw new CdpPageError('AUTH_EXPIRED');
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new CdpPageError('PAGE_READ_FAILED');
}

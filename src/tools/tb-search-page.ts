import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readAuthorizedPage, readWithPageCookieSanitizer } from '../cdp/page-session.js';
import { taobaoSearchPageDefinition } from '../cdp/taobao-page.js';
import { pageToolResponse } from './browser-page.js';

const MAX_ROWS = 50;
const MAX_CLIPPED_SOURCE_CHARS = 200_000;
const product = z.strictObject({
  item_id: z.string().regex(/^\d{1,32}$/).nullable(),
  item_url: z.string().max(128).nullable(),
  title: z.string().max(200).nullable(),
  price: z.string().max(40).nullable(),
  sales_text: z.string().max(80).nullable(),
  shop_name: z.string().max(120).nullable(),
  image_url: z.string().max(512).nullable(),
  placement: z.enum(['ad', 'organic', 'unknown']),
  ad_creative_url: z.string().max(512).nullable(),
});
const resultSchema = z.strictObject({
  query: z.string().max(200).nullable(),
  sort: z.enum(['default', 'sales', 'price_asc', 'price_desc']).nullable(),
  filters: z.strictObject({
    price_min: z.string().max(20).nullable(),
    price_max: z.string().max(20).nullable(),
  }),
  status: z.enum(['results', 'empty', 'unrecognized']),
  items: z.array(product).max(MAX_ROWS),
  truncated: z.boolean(),
});
const searchSnapshot = resultSchema.extend({ clippedText: z.array(z.strictObject({ visible: z.string(), full: z.string() })) });

const readSearchPage = String.raw`(() => {
  const url = new URL(location.href);
  const applied = window.__last_search_params && typeof window.__last_search_params === 'object'
    ? window.__last_search_params : null;
  const firms = new Set(['item.taobao.com', 'detail.tmall.com']);
  const seen = new Set();
  const items = [];
  const clippedText = [];
  let clippedChars = 0;
  let truncated = false;
  function clean(value, limit) {
    if (typeof value !== 'string') return null;
    const full = value.trim().replace(/\s+/g, ' ');
    const visible = full.slice(0, limit);
    if (full.length > limit) {
      if (clippedChars + full.length > ${MAX_CLIPPED_SOURCE_CHARS}) return null;
      clippedChars += full.length;
      clippedText.push({ visible, full });
    }
    return visible || null;
  }
  function shown(element) {
    return element && (element.checkVisibility
      ? element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      : element.getClientRects().length > 0);
  }
  function renderedText(root, selector) {
    const element = root.querySelector(selector);
    return shown(element) ? element.innerText : null;
  }
  function text(root, selector, limit) {
    return clean(renderedText(root, selector), limit);
  }
  function productLink(anchor) {
    try {
      const item = new URL(anchor.href);
      const ids = item.searchParams.getAll('id');
      if (item.protocol === 'https:' && !item.port && !item.username && !item.password &&
          firms.has(item.hostname) && item.pathname === '/item.htm' &&
          ids.length === 1 && /^\d{1,32}$/.test(ids[0])) {
        return { item_id: ids[0], item_url: item.origin + '/item.htm?id=' + ids[0] };
      }
    } catch {}
    return null;
  }
  function imageUrl(image, declaredCardImage = false) {
    if (!image || (!declaredCardImage && !shown(image))) return null;
    try {
      const media = new URL(image.currentSrc || image.src);
      if (media.protocol === 'https:' && !media.username && !media.password && !media.port &&
          /(^|\.)(alicdn\.com|taobaocdn\.com|tbcdn\.cn)$/.test(media.hostname)) {
        const cleanUrl = media.origin + media.pathname;
        if (cleanUrl.length <= 512) return cleanUrl;
      }
    } catch {}
    return null;
  }
  function isTrackedAd(anchor) {
    try {
      const href = new URL(anchor.href);
      return href.protocol === 'https:' && !href.port && !href.username && !href.password &&
        href.hostname === 'click.simba.taobao.com' && href.pathname === '/cc_im';
    } catch { return false; }
  }
  function placement(card) {
    // The desktop search page declares its ad badge as a small CDN image.
    const ad = card.querySelector('img[class^="mainP4pPic--"]');
    if (imageUrl(ad, true)) return 'ad';
    const badges = card.querySelectorAll('[data-ad-label],[class*="adTag"],[class*="adIcon"]');
    for (const badge of badges) {
      if (!shown(badge)) continue;
      const label = badge.getAttribute('aria-label') || badge.innerText || badge.textContent || '';
      if (/^(广告|广告推广)$/.test(label.trim())) return 'ad';
    }
    return card.getAttribute('data-placement') === 'organic' ? 'organic' : 'unknown';
  }
  function price(card) {
    const whole = renderedText(card, '[class*="priceInt--"]')?.trim();
    const decimal = renderedText(card, '[class*="priceFloat--"]')?.trim();
    return text(card, '[itemprop="price"],[data-price]', 40) ??
      (whole ? clean(whole + (decimal ? (decimal.startsWith('.') ? decimal : '.' + decimal) : ''), 40) : null);
  }
  const results = document.getElementById('content_items_wrapper');
  for (const anchor of results?.querySelectorAll('a[href]') ?? []) {
    const directItem = productLink(anchor);
    if ((!directItem && !isTrackedAd(anchor)) || !shown(anchor)) continue;
    const card = anchor.closest('[data-item-id],[class*="doubleCardWrapper"]');
    if (!card || !results.contains(card) || seen.has(card)) continue;
    const kind = placement(card);
    const links = [directItem, ...Array.from(card.querySelectorAll('a[href]'), productLink)].filter(Boolean);
    const item = links[0] ?? null;
    if (links.some(other => other.item_id !== item.item_id)) continue;
    seen.add(card);
    if (items.length >= ${MAX_ROWS}) {
      truncated = true;
      break;
    }
    const mainImage = card.querySelector('img[class^="mainImg--"]');
    const identifiedImage = imageUrl(mainImage, true) ??
      imageUrl(card.querySelector('img[itemprop="image"],img[data-ad-creative],img[class*="mainPic"]'));
    const image = identifiedImage ?? imageUrl(card.querySelector('img'));
    items.push({
      item_id: item?.item_id ?? null,
      item_url: item?.item_url ?? null,
      title: text(card, '[itemprop="name"],[class*="title--"],h2,h3', 200) ??
        clean(anchor.getAttribute('aria-label') || anchor.getAttribute('title'), 200),
      price: price(card),
      sales_text: text(card, '[class*="realSales--"],[data-sales]', 80),
      shop_name: text(card, '[class*="shopName--"],[itemprop="seller"],[data-shop-name]', 120),
      image_url: image,
      placement: kind,
      ad_creative_url: kind === 'ad' ? identifiedImage : null,
    });
  }
  const sortMap = { _coefp: 'default', _sale: 'sales', _price: 'price_asc', _rPrice: 'price_desc', default: 'default' };
  const rawSort = applied ? applied.sort : url.searchParams.get('sort');
  const selectedSort = text(document, '[class^="sortBarWrapTop--"] [role="tab"][aria-selected="true"]', 32);
  const searchContent = document.getElementById('search-content-leftWrap') ?? document.getElementById('content_wrapper') ?? results;
  const empty = !items.length && Array.from(searchContent?.querySelectorAll('[role="status"],[class*="empty"],[class*="Empty"]') ?? [])
    .some(node => shown(node) && /^(没有找到相关的?宝贝|没有找到相关商品|暂无搜索结果)[。！! ]*$/.test(
      (node.innerText ?? node.textContent ?? '').trim(),
    ));
  function priceFilter(key, camelCaseKey) {
    const value = applied ? applied[key] ?? applied[camelCaseKey] : url.searchParams.get(key);
    const decimal = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
    return /^\d{1,14}(\.\d{1,2})?$/.test(decimal) ? decimal : null;
  }
  function query() {
    const value = applied?.q;
    if (typeof value === 'string') {
      try { return clean(decodeURIComponent(value), 200); } catch { return clean(value, 200); }
    }
    return clean(url.searchParams.get('q'), 200);
  }
  return {
    query: query(),
    sort: typeof rawSort === 'string' && Object.hasOwn(sortMap, rawSort) ? sortMap[rawSort] :
      selectedSort === '综合' ? 'default' : selectedSort === '销量' ? 'sales' : null,
    filters: { price_min: priceFilter('start_price', 'startPrice'), price_max: priceFilter('end_price', 'endPrice') },
    status: items.length ? 'results' : empty ? 'empty' : 'unrecognized',
    items,
    truncated,
    clippedText,
  };
})()`;

export function registerTaobaoSearchPageTool(server: McpServer): void {
  server.registerTool('tb_search_current_page', {
    description: '只读采集已打开的淘宝搜索结果页。读取现有结果、筛选和排序，单列可确认的广告素材。',
    inputSchema: z.strictObject({
      tab_id: z.string().min(1).max(128).optional().describe('结果页标签，由 browser_list_tabs 获取'),
    }),
    outputSchema: resultSchema,
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => readAuthorizedPage(
    taobaoSearchPageDefinition,
    { tabId: tab_id },
    async page => {
      const { value, sanitizer } = await readWithPageCookieSanitizer(page, () => page.evaluate(readSearchPage, 'main', 1_500_000));
      const { clippedText, ...report } = searchSnapshot.parse(value);
      const safeText = sanitizer.forClippedText(clippedText);
      const clean = (value: string | null, limit: number) => {
        const safe = value === null ? null : safeText(value);
        return safe !== null && safe.length <= limit ? safe : null;
      };
      const unchanged = (value: string | null) => value === null || safeText(value) === value ? value : null;
      return resultSchema.parse({
        ...report, query: clean(report.query, 200),
        filters: { price_min: unchanged(report.filters.price_min), price_max: unchanged(report.filters.price_max) },
        items: report.items.map(card => ({
          ...card, item_id: unchanged(card.item_id), item_url: unchanged(card.item_url), title: clean(card.title, 200),
          price: clean(card.price, 40), sales_text: clean(card.sales_text, 80), shop_name: clean(card.shop_name, 120),
          image_url: unchanged(card.image_url), ad_creative_url: unchanged(card.ad_creative_url),
        })),
      });
    },
  )));
}

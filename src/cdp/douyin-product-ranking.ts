import { browserHasCompassRankingVerification, compassIdentifier, compassOrigin, compassProductRankPaths } from './douyin-compass.js';
import { visibleFunctions } from './merchant-page.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import { readReportPeriod } from './report-period.js';

const boards = {
  总榜: 'total', 搜索榜: 'search', 直播榜: 'live', 商品卡榜: 'product_card', 达人带货榜: 'creator', 短视频榜: 'short_video',
  实时爆品挖掘榜: 'real_time_hot_products', 退后购买榜: 'post_refund_purchase', 同行低退榜: 'peer_low_refund',
} as const;
export const compassRankingBoards = Object.values(boards);
export const compassRankingMetrics = [
  '用户支付金额', '点击次数', '成交件数', '点击成交转化率', '直播间用户支付金额', '直播间点击次数',
  '直播间成交件数', '带货直播间数', '达人成交件数', '带货达人数', '短视频用户支付金额', '短视频点击次数',
  '短视频成交件数', '带货视频数', '商品卡用户支付金额', '商品卡点击次数', '商品卡成交件数',
  '流失人数', '退款率', '商品退款率', '播报时间', '上榜动态', '上榜内容', '上榜达人',
] as const;

type RankingMetric = typeof compassRankingMetrics[number];
type RankingBoard = typeof compassRankingBoards[number];
type RankingMode = 'ranking' | 'search_results';
type RankingSort = { column: RankingMetric; direction: 'ascending' | 'descending' };
type RankingFilters = { industry_category: string | null; brand_type: string | null; product_carrier: string | null; price_band: string | null };
type RankingRow = {
  item_id: string | null; item_name: string; rank: number | null; price_band: string | null; shop_name: string | null;
  metrics: Array<{ label: RankingMetric; display: string }>;
};
type Capture = {
  status: 'results' | 'empty' | 'unrecognized' | 'outside' | 'permission' | 'verification' | 'changed';
  board?: RankingBoard;
  mode?: RankingMode;
  period?: string | null;
  filters?: RankingFilters;
  sort?: RankingSort | null;
  pagination?: { page: number; total: number | null; has_next: boolean | null } | null;
  rows?: RankingRow[];
  skipped_rows?: number;
  truncated?: boolean;
};

export async function readCompassProductRanking(page: PageProbe, sanitize: (text: string) => string) {
  const capture = await page.evaluate(`(async () => {
    ${visibleFunctions}
    const paths = ${JSON.stringify(compassProductRankPaths)};
    const boards = ${JSON.stringify(boards)};
    const metricLabels = new Set(${JSON.stringify(compassRankingMetrics)});
    const itemId = ${compassIdentifier};
    const hasRankingVerification = ${browserHasCompassRankingVerification};
    const unknown = { status: 'unrecognized' };
    // Both component libraries expose the same report semantics; keep all scope checks shared.
    const componentSelector = selector => selector.replace(/\\.ecom-([a-zA-Z0-9_-]+)/g, ':is(.ecom-$1,.aurora-$1)');
    const nodes = (root, selector) => root ? [...root.querySelectorAll(componentSelector(selector))].filter(visible) : [];
    function only(root, selector) {
      const matches = nodes(root, selector);
      return matches.length === 1 ? matches[0] : null;
    }
    function shown(node, cap = 240) {
      const value = visibleText(node, cap);
      return value && value.length <= cap ? value : null;
    }
    function cellText(cell, cap) {
      // A sticky cell border can be clipped while every glyph is visible.
      // visibleText already rejects clipped or ellipsized text itself.
      return shown(cell, cap);
    }
    function semanticEllipsisLeaf(node, cap) {
      // Only the leaf's own horizontal ellipsis may hide semantic label characters.
      // Ancestor clipping, incomplete text height and hidden descendants remain rejected.
      if (!node || node.childElementCount || !visible(node) || hasUnmodelledClip(node)) return null;
      const style = styleFor(node);
      if (style.textOverflow !== 'ellipsis' || !/^(hidden|clip)$/.test(style.overflowX) ||
          style.whiteSpace !== 'nowrap' || node.scrollWidth <= node.clientWidth || hidesText(style) ||
          style.writingMode !== 'horizontal-tb' || node.scrollTop !== 0 || node.scrollLeft !== 0) return null;
      const bounds = node.getBoundingClientRect();
      if (!node.parentElement || !hasVisibleArea(bounds, node.parentElement, true)) return null;
      // Range rectangles include font leading which can extend outside an intact CSS
      // line box (the official 12px font / 16px line reports a 16.5px font box).
      // Require the complete line box and all vertical scroll content instead.
      const lineHeight = Number.parseFloat(style.lineHeight);
      const contentHeight = node.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
      // Unresolved line-height:normal is intentionally not inferred from font metrics.
      const requiredHeight = Math.max(lineHeight, Number.parseFloat(style.fontSize));
      if (!Number.isFinite(requiredHeight) || contentHeight < requiredHeight ||
          node.scrollHeight > node.clientHeight) return null;
      const value = node.textContent?.trim();
      return value && value.length <= cap ? value : null;
    }
    function productName(node) {
      // Unlike numeric intervals, the product-name field represents the full semantic label.
      return shown(node) ?? semanticEllipsisLeaf(node, 240);
    }
    function positive(value) {
      return /^[1-9]\\d*$/.test(value || '') && Number.isSafeInteger(Number(value)) ? Number(value) : null;
    }
    function rankValue(cell) {
      const rank = only(cell, '.rank-bw90Qy');
      const number = positive(shown(rank ?? cell, 20));
      if (number !== null) return number;
      const src = only(rank, 'img[src^="data:image/svg+xml;base64,"]')?.getAttribute('src');
      if (!src || src.length > 12_000) return null;
      let svg;
      try { svg = new DOMParser().parseFromString(atob(src.slice(src.indexOf(',') + 1)), 'image/svg+xml'); }
      catch { return null; }
      if (svg.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg' ||
          svg.documentElement.getAttribute('viewBox') !== '0 0 20 24') return null;
      // The published Rank component uses these two SVG filter IDs on each of its three unlabelled badges.
      const badgeIds = ['525_2233', '525_2727', '525_2254'];
      const matches = badgeIds.filter(id => svg.querySelector('defs > filter[id="filter0_d_' + id + '"]') &&
        svg.querySelector('defs > filter[id="filter1_d_' + id + '"]'));
      return matches.length === 1 ? badgeIds.indexOf(matches[0]) + 1 : null;
    }
    function selectedFilter(root, label) {
      const fields = [...new Set(nodes(root, '.label-s7z121,.label-sO7j4R,.ecom-form-item-label,label')
        .filter(node => shown(node, 32)?.replace(/[：:]$/, '') === label)
        .map(node => node.closest(componentSelector('.filterItem-_rK5gf,.ecom-form-item,.wrapper-YLyoaJ'))).filter(Boolean))];
      if (fields.length !== 1) return null;
      const field = fields[0];
      const selection = nodes(field, '.activeItem-L7As5w,.activeItem-eBkSoc,.ecom-select-selection-item,.ecom-cascader-selection-item,' +
        '.ecom-cascader-picker-label,.aurora-select-content-value,' +
        '[role="option"][aria-selected="true"],[role="radio"][aria-checked="true"]');
      // Only the explicit current choice is read. Option pop-ups and editable drafts are excluded.
      const values = [...new Set(selection.filter(node => !node.closest(componentSelector('[role="listbox"],.ecom-select-dropdown')))
        .map(node => {
          const displayed = shown(node, 96);
          if (displayed) return displayed;
          if (label !== '行业类目' || !node.matches('.aurora-select-content-value')) return null;
          const semantic = semanticEllipsisLeaf(node, 96);
          return semantic && node.getAttribute('title') === semantic ? semantic : null;
        }).filter(Boolean))];
      // The custom price control becomes highlighted before its confirmation dialog submits any bounds.
      if (label === '价格带' && values.includes('自定义')) return null;
      if (values.length) return values.join(' / ').length <= 160 ? values.join(' / ') : null;
      const labelValues = label === '行业类目' ? nodes(field, 'input[readonly]').map(node => node.value.trim()).filter(Boolean) : [];
      return labelValues.length === 1 && labelValues[0].length <= 160 ? labelValues[0] : null;
    }
    function pagination(wrapper) {
      const pager = only(wrapper, '.ecom-pagination');
      if (!pager) return null;
      const page = positive(shown(only(pager, '[aria-current="page"],.ecom-pagination-item-active'), 14));
      if (!page) return null;
      const next = only(pager, '.ecom-pagination-next');
      const totalText = shown(only(pager, '.ecom-pagination-total-text'), 32);
      const total = /^共\\s*(0|[1-9]\\d*)\\s*条$/.exec(totalText || '')?.[1];
      return { page, total: total !== undefined && Number.isSafeInteger(Number(total)) ? Number(total) : null,
        has_next: next ? !next.matches(componentSelector('.ecom-pagination-disabled,[aria-disabled="true"],:disabled')) &&
          !next.querySelector('button:disabled,[aria-disabled="true"]') : null };
    }
    function reportDate(header) {
      const picker = only(header, '.datePicker-VHnAy2');
      const display = shown(only(picker, '.ecom-dorami-date-picker-picker-display'), 80) ??
        shown(only(picker, '.ecom-dorami-date-picker-default-display'), 80);
      if (display) return display;
      const custom = only(picker, '.ecom-dorami-date-picker-picker-custom');
      if (!custom || nodes(custom, '.ecom-picker-focused,[aria-expanded="true"]').length) return null;
      const inputs = nodes(custom, '.ecom-picker-range .ecom-picker-input input');
      if (inputs.length !== 2 || inputs.includes(document.activeElement)) return null;
      const bounds = inputs.map(input => input.value.trim());
      return bounds.every(value => /^\\d{4}[-/]\\d{2}[-/]\\d{2}$/.test(value)) ? bounds.join(' - ') : null;
    }
    function emptyMessage(root) {
      return nodes(root, '.emptyWrapper-YBUMrE,.fallback-qwO8Ek .text-Dv_mB7')
        .some(node => /^暂无数据[。！]?$/.test(shown(node) ?? ''));
    }
    function realtime(body, board, filters) {
      const stream = only(body, '.wrapper-wB4nBi');
      if (!stream) return unknown;
      const cards = nodes(stream, '.timeline-mhMOQA');
      if (!cards.length) return emptyMessage(stream) ? { status: 'empty', board, filters } : unknown;
      const rows = cards.slice(0, 200).flatMap(card => {
        const content = only(card, '.content-u4vQXK');
        const left = only(content, '.left-BOhpvV');
        const name = shown(only(left, '.name-gzzl8F'));
        if (!name || /^(?:-|—|暂无数据)$/.test(name)) return [];
        const right = only(content, '.right-lf4jQX');
        const header = only(card, '.header-F2sggO');
        const movement = only(header, '.first-v7ldgw,.improve-qinUqc');
        const metrics = [
          ['播报时间', only(header, '.time-kqw4Hb')], ['上榜动态', movement],
          ['上榜内容', only(right, '.name-gzzl8F')], ['上榜达人', only(right, '.authorName-OIQo3v')],
        ].flatMap(([label, node]) => {
          const display = shown(node, 80);
          return display ? [{ label, display }] : [];
        });
        const rank = positive(shown(only(left, '.rank-PKvGqo > span'), 20));
        return [{ item_id: null, item_name: name, rank, price_band: null, shop_name: null, metrics }];
      });
      return { status: rows.length ? 'results' : 'unrecognized', board, mode: 'ranking', filters, rows,
        skipped_rows: Math.min(cards.length, 200) - rows.length, truncated: cards.length > 200 };
    }
    function refundProduct(cell) {
      const cards = nodes(cell, 'div[style]').filter(node => node.style.alignItems === 'center' && node.style.gap === '12px');
      if (cards.length !== 1) return null;
      const sections = [...cards[0].lastElementChild?.children ?? []].filter(visible);
      const name = shown(sections[0]);
      const shop = sections[1];
      const label = shown(shop?.firstElementChild, 8);
      return name ? { name, shop: label === '店铺' ? shown(shop.lastElementChild) : null } : null;
    }
    function scan() {
      if (location.origin !== ${JSON.stringify(compassOrigin)} || !paths.includes(location.pathname)) return { status: 'outside' };
      if (${browserHasVerificationNotice}) return { status: 'verification' };
      const card = only(document, '.card-iHMCKJ');
      const body = only(card, '.rankContent-tmzPMF');
      const header = only(card, '.header-rHXLCN');
      const filterArea = only(card, '.filterArea-xjtmjq');
      if (!body || !header || !filterArea) return unknown;
      if (hasRankingVerification(body)) return { status: 'verification' };
      const outerTabs = only(header, '.tabs-E3ZK9C');
      const selected = nodes(outerTabs, '[role="tab"][aria-selected="true"],.ecom-tabs-tab-active')
        .filter(node => !node.closest('.datePicker-VHnAy2'));
      const selectedLabels = [...new Set(selected.map(node => shown(node, 24)).filter(Boolean))];
      const active = selectedLabels.length === 1 ? selectedLabels[0] : null;
      if (!active || !Object.hasOwn(boards, active)) return unknown;
      const board = boards[active];
      if (nodes(body, '[aria-busy="true"],.ecom-spin-spinning,[class*="-status-loading"]').length) return unknown;
      const period = reportDate(header);
      const filters = { industry_category: selectedFilter(filterArea, '行业类目'), brand_type: selectedFilter(filterArea, '品牌类型'),
        product_carrier: selectedFilter(filterArea, '商品载体'), price_band: selectedFilter(filterArea, '价格带') };
      if (board === 'real_time_hot_products' && only(body, '.wrapper-wB4nBi')) return realtime(body, board, filters);
      const refund = board === 'post_refund_purchase' || board === 'peer_low_refund';
      const tableArea = refund ? only(body, '.buyAfterRefundRank-U4O9W0 .tableSection-iuYqyI') : body;
      const wrappers = nodes(tableArea, '.ecom-table-wrapper').filter(node => !node.parentElement.closest(componentSelector('.ecom-table-wrapper')));
      const wrapper = wrappers.length === 1 ? wrappers[0] : null;
      if (!wrapper) {
        if (wrappers.length) return unknown;
        const text = shown(body, 240) || '';
        if (/您的账号暂未被授予该权限|您没有访问权限|由于平台数据管控，本类目部分市场数据暂时无法查看/.test(text) ||
            only(body, '.fallback-M2p342')) return { status: 'permission' };
        if (emptyMessage(body)) {
          return { status: 'empty', board, period, filters };
        }
        return unknown;
      }
      const own = selector => nodes(wrapper, selector).filter(node => node.closest(componentSelector('.ecom-table-wrapper')) === wrapper);
      const headings = own('thead tr').map(row => [...row.cells]).filter(cells => {
        const labels = cells.map(cell => cellText(cell, 48));
        return labels.some(label => ['排名','序号'].includes(label)) && labels.some(label => ['商品','商品信息','商品名称'].includes(label));
      });
      if (headings.length !== 1) return unknown;
      const cells = headings[0];
      const labels = cells.map(cell => cellText(cell, 48));
      const rankColumns = labels.map((label, index) => ['排名','序号'].includes(label) ? index : -1).filter(index => index >= 0);
      const productColumns = labels.map((label, index) => ['商品','商品信息','商品名称'].includes(label) ? index : -1).filter(index => index >= 0);
      if (rankColumns.length !== 1 || productColumns.length !== 1) return unknown;
      const [rankCol] = rankColumns;
      const [productCol] = productColumns;
      const mode = labels[rankCol] === '排名' ? 'ranking' : 'search_results';
      const shopCol = labels.findIndex(label => ['店铺信息','店铺名称','店铺'].includes(label));
      const metricColumns = labels.flatMap((label, index) => metricLabels.has(label) && labels.indexOf(label) === labels.lastIndexOf(label)
        ? [{ label, index }] : []);
      const sorted = cells.map((cell, index) => ({ column: labels[index], direction: cell.getAttribute('aria-sort') }))
        .filter(info => ['ascending', 'descending'].includes(info.direction));
      const sort = sorted.length === 1 && metricLabels.has(sorted[0].column) ? sorted[0] : null;
      const dataRows = own('tbody tr').filter(row => !row.matches(componentSelector('.ecom-table-placeholder,.ecom-table-measure-row,.ecom-table-expanded-row')));
      if (!dataRows.length) {
        const empty = own('.ecom-table-placeholder').some(row => /暂无数据|暂无相关数据|暂无商品/.test(shown(row) ?? ''));
        return empty ? { status: 'empty', board, mode, period, filters, sort, pagination: pagination(wrapper) } : unknown;
      }
      const rows = [];
      let skipped = 0;
      for (const row of dataRows.slice(0, 200)) {
        if (row.cells.length !== cells.length || [...row.cells].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) { skipped++; continue; }
        const product = row.cells[productCol];
        const refundRow = refund ? refundProduct(product) : null;
        const name = refund ? refundRow?.name : productName(only(product, '.name-_RjZ_K,.title-Ce386W,.productTitle-P7mUnV'));
        if (!name || /^(?:-|—|暂无数据)$/.test(name)) { skipped++; continue; }
        const key = row.getAttribute('data-row-key') || '';
        const groupedKey = ['total','live','creator','short_video'].includes(board) ? /^([1-9]\\d{0,31})_(\\d+)$/.exec(key) : null;
        const searchKey = board === 'search' ? /^([1-9]\\d{0,31})-\\d+$/.exec(key) : null;
        const id = groupedKey?.[1] ?? searchKey?.[1];
        const keyedRank = positive(groupedKey?.[2]);
        const shownRank = mode === 'ranking' ? rankValue(row.cells[rankCol]) : null;
        if (mode === 'ranking' && keyedRank !== null && shownRank !== null && keyedRank !== shownRank) { skipped++; continue; }
        const rank = mode === 'ranking' ? shownRank ?? keyedRank : null;
        const price = shown(only(product, '.price-sYBWgD,.sale-k1VxZx,.infoPriceBin-R_ULdA'), 72)?.replace(/^价格带\\s*[：:]?\\s*/, '');
        const shopCell = shopCol >= 0 ? row.cells[shopCol] : null;
        const shop = refund ? refundRow?.shop : shown(only(shopCell, '.name-gvfxfw,.title-Ce386W,.shopName-eTLmso') ?? shopCell);
        const metrics = metricColumns.flatMap(({ label, index }) => {
          const display = cellText(row.cells[index], 80);
          return display ? [{ label, display }] : [];
        });
        rows.push({ item_id: itemId.test(id || '') ? id : null, item_name: name, rank, price_band: price && price !== '-' ? price : null,
          shop_name: shop && shop !== '-' ? shop : null, metrics });
      }
      return { status: rows.length ? 'results' : 'unrecognized', board, mode, period, filters, sort, pagination: pagination(wrapper),
        rows, skipped_rows: skipped,
        truncated: dataRows.length > 200 };
    }
    const before = scan();
    if (before.status === 'verification') return before;
    // The search board throttles a changed request by up to 300 ms.
    await new Promise(resolve => setTimeout(resolve, 350));
    const after = scan();
    if (after.status === 'verification') return after;
    return JSON.stringify(before) === JSON.stringify(after) ? before : { status: 'changed' };
  })()`, 'isolated', 750_000, value => (value as Capture | undefined)?.status === 'verification') as Capture | undefined;

  if (!capture) throw new CdpPageError('PAGE_READ_FAILED');
  if (capture.status === 'outside') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (capture.status === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  if (capture.status === 'permission') throw new CdpPageError('PERMISSION_DENIED');
  if (capture.status === 'changed') throw new CdpPageError('PAGE_CHANGED');
  const safe = (value: string | null | undefined) => value && sanitize(value) === value ? value : null;
  const safeNumber = (value: number | null) => value === null || !safe(String(value)) ? null : value;
  const period = safe(capture.period);
  const dates = period && /^(\d{4}[-/]\d{2}[-/]\d{2})(?:\s*[-~～—至]\s*(\d{4}[-/]\d{2}[-/]\d{2}))?$/.exec(period);
  const day = (value: string) => safe(value.replaceAll('/', '-')) ?? '';
  const normalized = dates ? readReportPeriod({ 开始日期: day(dates[1]), 结束日期: day(dates[2] ?? dates[1]) }) : null;
  const rows = (capture.rows ?? []).flatMap(row => {
    const name = safe(row.item_name);
    const rank = safeNumber(row.rank);
    if (!name) return [];
    return [{ ...row, rank, item_id: safe(row.item_id), item_name: name, price_band: safe(row.price_band),
      shop_name: safe(row.shop_name), metrics: row.metrics.filter(metric => safe(metric.display)) }];
  });
  const pager = capture.pagination;
  const pageNumber = pager ? safeNumber(pager.page) : null;
  return {
    board: capture.board ?? null, mode: capture.mode ?? null,
    status: capture.status === 'results' && !rows.length ? 'unrecognized' as const : capture.status,
    period_text: dates && !normalized?.period_text ? null : period,
    start_date: normalized?.start_date ?? null, end_date: normalized?.end_date ?? null,
    filters: capture.filters ? { industry_category: safe(capture.filters.industry_category), brand_type: safe(capture.filters.brand_type),
      product_carrier: safe(capture.filters.product_carrier), price_band: safe(capture.filters.price_band) } : null,
    sort: capture.sort ?? null, pagination: pager && pageNumber ? { ...pager, page: pageNumber, total: safeNumber(pager.total) } : null,
    rows, skipped_rows: (capture.skipped_rows ?? 0) + (capture.rows?.length ?? 0) - rows.length, truncated: capture.truncated ?? false,
  };
}

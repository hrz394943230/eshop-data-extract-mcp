import { z } from 'zod';
import { readPlatformVerifiedMerchantContent } from './merchant-page.js';
import { browserPddShopScope } from './pdd-shop-dom.js';
import { pddShopOrigin } from './pdd-shop.js';
import {
  pddMoneyFen as amount, pddOrderId as orderId, pddTimestampPattern as timeText, pddTimeRange as timeRange,
  safePddText as safeText, validPddDisplayDate as validTime, type CleanPddText as Clean,
} from './pdd-shop-values.js';
import type { PageIdentity, PageProbe } from './page-session.js';

const orderPath = /^\/orders\/list\/?$/;
const goodsId = /^[1-9]\d{0,29}$/;
const nullableText = z.string().nullable();
const fen = z.int().nullable();
const count = z.int().nonnegative();
const orderOutput = z.strictObject({
  order_id: z.string().regex(orderId), order_status: nullableText, ordered_at: nullableText, transacted_at: nullableText,
  goods_total_fen: fen, merchant_received_fen: fen, items_truncated:z.boolean(),
  items: z.array(z.strictObject({ goods_id: z.string().regex(goodsId).nullable(), title: nullableText,
    sku: nullableText, quantity: z.int().positive().nullable() })).max(100),
});
export const pddShopOrdersOutput = z.strictObject({
  status: z.enum(['results','empty','unrecognized']),
  displayed_filters: z.strictObject({ order_status: nullableText, ordered_from: nullableText, ordered_to: nullableText }),
  pagination: z.strictObject({ page: z.int().positive().nullable(), has_next: z.boolean().nullable() }).nullable(),
  observed_orders: count, skipped_orders: count, truncated: z.boolean(),
  rows: z.array(orderOutput).max(200),
});
interface OrderPage {
  status: 'results' | 'empty' | 'unrecognized';
  controls?: { order_status: string; range: string };
  pagination?: { page: number | null; has_next: boolean | null } | null;
  observed?: number;
  rows?: Array<{
    id: string; status: string; times: Array<[string,string]>; total: string; received: string; itemsTruncated: boolean;
    items: Array<{ id: string; title: string; sku: string; quantity: string }>;
  }>;
}

const orderTime = new RegExp('(?:^|\\s)(下单时间|成交时间)\\s*[:：]\\s*(' + timeText + ')(?=\\s|$)','g');

export function isPddShopOrders(url: URL): boolean {
  return url.origin === pddShopOrigin && !url.username && !url.password && !url.hash && orderPath.test(url.pathname);
}

const browserOrderView = String.raw`
    ${browserPddShopScope}
    const orderID = ${orderId};
    const productID = ${goodsId};
    const mainTable = '[data-testid="beast-core-table"]';
    const rowMarker = 'tr[data-testid="beast-core-table-body-tr"][data-row-key]';
    const middleSelector = 'tbody[data-testid="beast-core-table-middle-tbody"]';
    const rangeSelector = 'input[data-testid="beast-core-rangePicker-htmlInput"]';
    const disabled = '[disabled],:disabled,[aria-disabled="true"],[data-disabled="true"], [inert]';
    function isDisabled(node) {
      if (node.closest(disabled) || node.querySelector(disabled)) return true;
      for (let current = node; current; current = current.parentElement) {
        if (/(?:^|[-\s])disabled(?:[-\s]|$)/i.test(current.getAttribute('class') ?? '')) return true;
      }
      return false;
    }
    const findVisible = (root,selector) => [...root.querySelectorAll(selector)].filter(visible);
    const unique = (root,selector) => {
      const candidates = findVisible(root,selector);
      return candidates.length === 1 ? candidates[0] : null;
    };
    const leafControls = (root,selector) => {
      const candidates = findVisible(root,selector);
      return candidates.filter(node => !candidates.some(other => other !== node && node.contains(other)));
    };
    function orderView() {
    if (location.origin !== ${JSON.stringify(pddShopOrigin)} || !${orderPath}.test(location.pathname) || location.hash) return null;
    const tableRoot = unique(document,'._list-table-wrapper ' + mainTable);
    if (!tableRoot) return null;
    const wrapper = tableRoot.closest('._list-table-wrapper');
    const middleBodies = [...tableRoot.querySelectorAll(middleSelector)].filter(node => {
      const table = node.closest('table');
      return table && node.closest(mainTable) === tableRoot && visible(table) && !node.closest('[hidden],[aria-hidden="true"]');
    });
    if (middleBodies.length > 1) return null;
    const middle = middleBodies[0];
    const middleTable = middle?.closest('table');
    const belongsToOrders = reportOwnership(wrapper,tableRoot,[middle?.id,middleTable?.id]);
    const ownsScope = reportOwnership(wrapper,tableRoot,[middle?.id,middleTable?.id],() => true);
    const binding = storeBinding(wrapper,[wrapper,tableRoot,middleTable,middle].filter(Boolean),null,pddMetadata,
      {belongs:ownsScope,ownsMetadata:ownsScope,observeLoading:false});
    if (binding === 'mismatch') return {changed:true};
    const busy = !!wrapper.closest('[aria-busy="true"]') ||
      findVisible(wrapper,loading + ',[class*="loading"] [role="progressbar"]').length > 0;
    const pagers = findVisible(wrapper,'[data-testid="beast-core-pagination"],nav[aria-label="分页"]').filter(node => {
      if (node.closest('table') || !belongsToOrders(node)) return false;
      if (node.hasAttribute('aria-controls')) return true;
      return node.getAttribute('data-testid') === 'beast-core-pagination' &&
        (node.parentElement === wrapper || node.parentElement === tableRoot);
    });
    const pagerBindings = pagers.map(pager => pagerStoreBinding(pager,belongsToOrders));
    if (pagerBindings.includes('mismatch')) return {changed:true};
    const pager = pagerBindings.includes('ambiguous') ? null : single(pagers);
    const currentControls = pager ? leafControls(pager,'[aria-current="page"],[data-testid="beast-core-pagination-item-active"]') : [];
    const nextControls = pager ? leafControls(pager,'[data-testid="beast-core-pagination-next"],button[aria-label="下一页"]') : [];
    const current = currentControls.length === 1 ? currentControls[0] : null;
    const shownPage = visibleText(current,12,true,true);
    const page = /^[1-9]\d{0,8}$/.test(shownPage) ? Number(shownPage) : null;
    const next = nextControls.length === 1 ? nextControls[0] : null;
    const has_next = next ? !isDisabled(next) : null;
    const pagination = page !== null || has_next !== null ? {page,has_next} : null;
    const orderRows = findVisible(middle ?? tableRoot,rowMarker).filter(node => node.closest(mainTable) === tableRoot);
    // Row expansion can use aria-controls independently of which shop the selected record belongs to.
    const recordRows = new Set(orderRows.flatMap(row => [row,row.previousElementSibling]
      .filter(node => node?.matches('tr') && visible(node))));
    const rowClaims = [...recordRows].flatMap(row => [row,...findVisible(row,storeClaimSelector)].flatMap(storesOf));
    if (rowClaims.some(value => value && value !== identity.storeId)) return {changed:true};
    const verifyScope = binding === 'matched' && !rowClaims.includes('');
    return {tableRoot,middle,middleTable,belongsToOrders,ownsScope,wrapper,orderRows,pagination,busy,verifyScope};
    }
    function orderFilters(view = orderView()) {
    const filterField = '[data-testid="beast-core-grid-row"]';
    const landmark = 'main,[role="main"],section,[role="region"]';
    const auxiliary = 'aside,[role="complementary"],header,footer,nav,dialog,[role="dialog"],[role="alertdialog"]';
    const scopeOf = node => node.closest(landmark) ?? node.parentElement;
    const root = view?.wrapper ? scopeOf(view.wrapper) : null;
    // The widgets inside a filter can control their own popup. Only check declarations on the filter region and its parents.
    const ownsFilter = root && view.ownsScope;
    const hasLabel = (root,labels) => !!root && [...root.querySelectorAll('label,span,div')].some(node =>
      node.children.length === 0 && labels.includes(visibleText(node,32)));
    const ranges = ownsFilter ? findVisible(root,rangeSelector).filter(node => {
      const form = node.closest('form');
      const field = node.closest(filterField);
      return form && field && !node.closest(auxiliary) && scopeOf(form) === root &&
        ownsFilter(field) && hasLabel(field,['订单下单时间','下单时间']);
    }) : [];
    const range = ranges.length === 1 ? ranges[0] : null;
    const form = range?.closest('form');
    const binding = form ? storeBinding(form,[form],null,pddMetadata,{belongs:ownsFilter,ownsMetadata:ownsFilter,observeLoading:false}) : 'unknown';
    if (binding === 'mismatch') return {changed:true};
    if (binding === 'ambiguous') return {form:null,controls:{range:'',order_status:''}};
    const statusLabels = form ? findVisible(form,filterField).filter(node => ownsFilter(node) && hasLabel(node,['订单状态'])) : [];
    const statusControl = statusLabels.length === 1 ? unique(statusLabels[0],'[data-testid="beast-core-select"]') : null;
    const input = statusControl && unique(statusControl,'input[data-testid="beast-core-select-htmlInput"]');
    const controls = { range:range?.value.slice(0,100) ?? '',order_status:visibleText(statusControl,60) || input?.value?.trim().slice(0,60) || '' };
    return {range,form,statusControl,controls};
    }
`;

function browserOrderSnapshot(limit: number) {
  return String.raw`
    function orderSnapshot(view, controls) {
    const result = {status:'unrecognized'};
    if (!view || !view.verifyScope || view.busy) return result;
    const {tableRoot,middle,middleTable,belongsToOrders,pagination,orderRows} = view;
    const observation = {controls,pagination,observed:orderRows.length,rows:[]};
    const unrecognized = {...result,...observation};
    if (!orderRows.length) {
      const nativeEmpty = '[data-testid="beast-core-table-empty"],[data-testid="beast-core-empty"]';
      const separateRegion = 'section,[role="region"],aside,[role="complementary"],dialog,[role="dialog"],[role="table"],[role="grid"]';
      const empty = findVisible(tableRoot,nativeEmpty + ',tr > td[colspan],[role="status"]').some(node => {
        if (node.closest(mainTable) !== tableRoot || !belongsToOrders(node)) return false;
        const nested = node.closest(separateRegion);
        if (nested && nested !== tableRoot && nested !== middleTable && tableRoot.contains(nested)) return false;
        if (findVisible(node,separateRegion + ',table').length) return false;
        const enclosingTable = node.closest('table');
        if (enclosingTable && enclosingTable !== middleTable) return false;
        if (!/^(?:暂无订单|暂无相关订单|暂无数据|没有相关订单)$/.test(visibleText(node,40))) return false;
        const cell = node.closest('td');
        const emptySlot = cell && cell.colSpan > 1 && cell.parentElement?.cells.length === 1 && cell.parentElement.parentElement === middle;
        return emptySlot || node.hasAttribute('aria-controls') || (node.matches(nativeEmpty) && !enclosingTable);
      });
      return empty ? {...observation,status:'empty'} : unrecognized;
    }
    const rows = [];
    let remaining = 1_800_000;
    const body = middle ?? orderRows[0].closest('tbody');
    if (!body || orderRows.some(row => row.parentElement !== body) ||
        [...body.rows].some(row => [...row.cells].some(cell => cell.rowSpan !== 1))) return unrecognized;
    const table = body.closest('table');
    const header = table && unique(table,'thead[data-testid="beast-core-table-middle-thead"],thead');
    const headerRow = header && unique(header,'tr');
    if (!headerRow) return unrecognized;
    const columns = [...headerRow.cells].map(cell => visibleText(cell,80).replace(/\s/g,''));
    const labels = [/^商品信息$/, /^订单[\/／]售后状态$|^订单状态$/, /^数量$/, /^商品总价(?:\(元\)|（元）)?$/, /^实收金额(?:\(元\)|（元）)?$/];
    const indexes = labels.map(label => columns.flatMap((value,index) => label.test(value) ? [index] : []));
    if (indexes.some(values => values.length !== 1) || [...headerRow.cells].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) {
      return unrecognized;
    }
    const [goodsColumn,statusColumn,quantityColumn,totalColumn,receivedColumn] = indexes.map(values => values[0]);
    const occurrence = new Map();
    for (const row of orderRows) {
      const id = row.getAttribute('data-row-key');
      occurrence.set(id,(occurrence.get(id) ?? 0) + 1);
    }
    for (const row of orderRows) {
      if (rows.length >= ${JSON.stringify(limit)}) break;
      const id = row.getAttribute('data-row-key');
      const before = row.previousElementSibling;
      if (!orderID.test(id) || occurrence.get(id) !== 1 || !before?.matches('tr') || before.matches(rowMarker) || !visible(before)) continue;
      const headerText = visibleText(before,384,false,true);
      if (headerText.length > 384) continue;
      const ids = [...headerText.matchAll(/(?:^|\s)(?:订单编号|订单号)\s*[:：]\s*(\d{6}-\d{8,30})(?=\s|$)/g)].map(match => match[1]);
      if (ids.length !== 1 || ids[0] !== id) continue;
      const cells = [...row.cells];
      if (cells.length !== columns.length || cells.some(cell => cell.colSpan !== 1)) continue;
      const orderState = unique(cells[statusColumn],'.orderState');
      const shownStatus = visibleText(orderState,100,false,true);
      const statusMatch = /^(?:已发货[，,](?:待签收|退款中|退款成功)|已签收[，,](?:退款中|退款成功)|已付定金[，,]已成团[，,]待确认|已成团待发货|待付款|待支付|未付款|待发货|待出库|待收货|运输中|已发货|已签收|已完成|交易成功|已关闭|交易关闭|已取消|订单取消|待成团|待付定金|售后中|退款中|申请售后|售后处理中)(?=\s|$)/.exec(shownStatus);
      const status = statusMatch?.[0] ?? '';
      const goods = findVisible(cells[goodsColumn],'.goods-record-container');
      const quantities = findVisible(cells[quantityColumn],'[data-testid="item-quantity"],.goods-quantity,.item-quantity');
      const inReadingOrder = nodes => nodes.map(node => node.getBoundingClientRect()).every((rect,index,positions) => {
        if (index === 0) return true;
        const before = positions[index - 1];
        return rect.top >= before.bottom - 0.05 ||
          (rect.bottom > before.top && rect.top < before.bottom && rect.left >= before.right - 0.05);
      });
      const pairedQuantities = quantities.length === goods.length && inReadingOrder(goods) && inReadingOrder(quantities);
      const items = goods.slice(0,100).map((item,index) => {
        const title = unique(item,'._list-goodsName');
        const skuMarker = '.sku-text,[data-testid="item-sku"]';
        const sku = unique(item,skuMarker);
        const textFields = '._list-goodsName,' + skuMarker;
        const itemIds = new Set(findVisible(item,'div,span,p').flatMap(node => {
          if (node.closest(textFields) || node.querySelector(textFields)) return [];
          for (let parent = node.parentElement; parent && item.contains(parent); parent = parent.parentElement) {
            if ([...parent.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim())) return [];
          }
          const match = /^(?:商品\s*)?ID\s*[:：]\s*([1-9]\d{0,29})$/.exec(visibleText(node,48,false,true));
          return match ? [match[1]] : [];
        }));
        const itemId = itemIds.size === 1 ? [...itemIds][0] : '';
        const attr = item.getAttribute('data-goods-id');
        const product = !attr || attr === itemId ? itemId : '';
        return {id:productID.test(product) ? product : '',title:visibleText(title,240),sku:visibleText(sku,240),
          quantity:goods.length === 1 ? visibleText(cells[quantityColumn],30,true,true) :
            pairedQuantities ? visibleText(quantities[index],30,true,true) : ''};
      });
      const times = [...headerText.matchAll(${orderTime})].map(match => [match[1],match[2]]);
      const entry = {id,status,times,items,itemsTruncated:goods.length > items.length,
        total:visibleText(cells[totalColumn],40,true,true),received:visibleText(cells[receivedColumn],40,true,true)};
      remaining -= JSON.stringify(entry).length + 1;
      if (remaining < 0) break;
      rows.push(entry);
    }
    return {...observation,status:rows.length ? 'results' : 'unrecognized',rows};
    }
  `;
}

function normalizeOrders(snapshot: OrderPage, clean: Clean) {
  const range = timeRange.exec(snapshot.controls?.range ?? '');
  const [from,to] = range && range[1] <= range[2] && [range[1],range[2]].every(validTime) ? range.slice(1) : [];
  const rows = (snapshot.rows ?? []).flatMap(row => {
    if (clean(row.id) !== row.id) return [];
    function selectTime(label: string) {
      const values = row.times.filter(([kind]) => kind === label).map(([,value]) => value);
      return values.length === 1 && validTime(values[0]) ? safeText(values[0],clean) : null;
    }
    return [{
      order_id:row.id,order_status:safeText(row.status,clean),ordered_at:selectTime('下单时间'),transacted_at:selectTime('成交时间'),
      goods_total_fen:amount(row.total,clean),merchant_received_fen:amount(row.received,clean),items_truncated:row.itemsTruncated,
      items:row.items.map(item => ({
        goods_id:item.id && clean(item.id) === item.id ? item.id : null,title:safeText(item.title,clean),sku:safeText(item.sku,clean),
        quantity:/^[1-9]\d{0,5}$/.test(item.quantity) && clean(item.quantity) === item.quantity ? Number(item.quantity) : null,
      })),
    }];
  });
  const observed_orders = snapshot.observed ?? 0;
  const skipped_orders = Math.max(0,observed_orders - rows.length);
  const pager = snapshot.pagination;
  const pageNumber = pager?.page != null && clean(String(pager.page)) === String(pager.page) ? pager.page : null;
  return pddShopOrdersOutput.parse({
    status:snapshot.status === 'results' && !rows.length ? 'unrecognized' : snapshot.status,
    displayed_filters:{order_status:safeText(snapshot.controls?.order_status,clean),ordered_from:safeText(from,clean),ordered_to:safeText(to,clean)},
    pagination:pager && (pageNumber !== null || pager.has_next !== null) ? {page:pageNumber,has_next:pager.has_next} : null,
    observed_orders,skipped_orders,truncated:skipped_orders > 0 || rows.some(row => row.items_truncated),rows,
  });
}

export async function readPddShopCurrentOrders(page: PageProbe, identity: PageIdentity, limit: number, clean: Clean) {
  const snapshot = await readPlatformVerifiedMerchantContent<OrderPage>(page,identity,String.raw`
    ${browserOrderView}
    ${browserOrderSnapshot(limit)}
    const view = orderView();
    if (view?.changed) return {changed:true};
    const filters = orderFilters(view);
    return filters.changed ? {changed:true} : orderSnapshot(view,filters.controls);
  `,2_000_000);
  return normalizeOrders(snapshot,clean);
}

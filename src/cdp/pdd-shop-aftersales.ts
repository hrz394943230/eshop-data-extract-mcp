import { z } from 'zod';
import { readPlatformVerifiedMerchantContent } from './merchant-page.js';
import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import { pddShopOrigin } from './pdd-shop.js';
import { browserPddShopScope } from './pdd-shop-dom.js';
import {
  pddMoneyFen, pddOrderId, pddTimestamp, pddTimeRange, safePddText, validPddDisplayDate, type CleanPddText,
} from './pdd-shop-values.js';

const listPath = /^\/aftersales\/aftersale_list\/?$/;
const detailPath = /^\/aftersales-ssr\/detail\/?$/;
export const pddAfterSaleId = /^[1-9]\d{0,29}$/;
const afterSaleType = /^(仅退款|退货退款|退货\s*[/／]\s*退款|退货并退款|换货\s*[/／]\s*补寄|换货|补寄|维修)(?=\s|$)/;
const afterSaleStatus = /^(待商家处理|待商家收货|待消费者发货|待买家处理|平台处理中|申请售后|退款中|退款成功|退款关闭|换货\s*[/／]\s*补寄(?:成功|关闭)|换货(?:成功|关闭)|补寄(?:成功|关闭)|维修(?:成功|关闭)|售后(?:处理中|成功|关闭)|处理完成|已完成|已关闭)(?=\s|$)/;
const filterStatus = /^(?:全部|全部状态|待商家处理|待商家收货|待消费者发货|待买家处理|平台处理中|退款中|退款成功|退款关闭|售后中|售后成功|售后关闭)$/;
const nullableText = z.string().nullable();
const recordSchema = z.strictObject({
  after_sale_id:z.string().regex(pddAfterSaleId), order_id:z.string().regex(pddOrderId),
  after_sale_type:nullableText, after_sale_status:nullableText, applied_at:nullableText, refund_amount_fen:z.int().nonnegative().nullable(),
});
const paginationSchema = z.strictObject({page:z.int().positive().nullable(),has_next:z.boolean().nullable()}).nullable();

export const pddShopAfterSalesOutput = z.strictObject({
  status:z.enum(['results','empty','unrecognized']),
  displayed_filters:z.strictObject({after_sale_status:nullableText,applied_from:nullableText,applied_to:nullableText}),
  pagination:paginationSchema,
  observed_rows:z.int().nonnegative(), skipped_rows:z.int().nonnegative(), truncated:z.boolean(), rows:z.array(recordSchema).max(200),
});

export const pddShopAfterSaleDetailOutput = z.strictObject({
  status:z.enum(['result','unrecognized']),
  detail:recordSchema.extend({refund_reason:nullableText,requested_refund_fen:z.int().nonnegative().nullable(),
    refunded_at:nullableText}).nullable(),
});

interface AfterSaleFields {
  id: string;
  order: string;
  type: string;
  state: string;
  applied: string;
  amount: string;
}

interface AfterSalesView {
  status: 'results' | 'empty' | 'unrecognized';
  controls?: { status: string; range: string };
  pagination?: z.infer<typeof paginationSchema>;
  observed?: number;
  rows?: AfterSaleFields[];
}

type AfterSaleDetailView = {state:'unrecognized'|'mismatch'|'unsupported'} |
  {state:'ready'; record:AfterSaleFields; reason:string; requested:string; refunded:string};

export function isPddShopAfterSales(url: URL): boolean {
  return url.origin === pddShopOrigin && !url.username && !url.password && !url.hash && listPath.test(url.pathname);
}

export function isPddShopAfterSaleDetail(url: URL): boolean {
  return url.origin === pddShopOrigin && !url.username && !url.password && !url.hash && detailPath.test(url.pathname);
}

const pddReadTime = (value: string | undefined, clean: CleanPddText) =>
  value && pddTimestamp.test(value) && validPddDisplayDate(value) ? safePddText(value,clean) : null;

function refundFen(value: string, clean: CleanPddText): number | null {
  const amount = pddMoneyFen(value,clean);
  return amount !== null && amount >= 0 ? amount : null;
}

function normalizeAfterSale(row: AfterSaleFields, clean: CleanPddText): z.infer<typeof recordSchema> | null {
  if (clean(row.id) !== row.id || clean(row.order) !== row.order) return null;
  return {after_sale_id:row.id,order_id:row.order,after_sale_type:safePddText(row.type,clean),
    after_sale_status:safePddText(row.state,clean),applied_at:pddReadTime(row.applied,clean),refund_amount_fen:refundFen(row.amount,clean)};
}

const afterSaleBrowserScope = String.raw`
    const afterSaleID = ${pddAfterSaleId};
    const orderID = ${pddOrderId};
    ${browserPddShopScope}
`;

export async function readPddShopCurrentAfterSales(page: PageProbe, identity: PageIdentity, limit: number, clean: CleanPddText) {
  const view = await readPlatformVerifiedMerchantContent<AfterSalesView>(page,identity,String.raw`
    ${afterSaleBrowserScope}
    const unrecognized = {status:'unrecognized'};
    if (location.origin !== ${JSON.stringify(pddShopOrigin)} || !${listPath}.test(location.pathname) || location.hash) return unrecognized;
    const app = single(find(document,'#mf-mms-aftersales-container'));
    const listMarker = '[class*="after-sales-table_wrap"]';
    const rowMarker = '[class*="after-sales-table_order_item"]';
    const list = app && single(find(app,listMarker));
    if (!list) return unrecognized;

    const owns = reportOwnership(list);
    const binding = storeBinding(list,[list],rowMarker);
    if (binding === 'mismatch') return {changed:true};
    if (binding === 'ambiguous') return unrecognized;

    const noForeignRegion = node => {
      const region = node.closest('aside,[role="complementary"],dialog,[role="dialog"],section,[role="region"]');
      return !region || region === list || !list.contains(region);
    };
    const cards = find(list,rowMarker).filter(row => row.closest(listMarker) === list &&
      !row.parentElement.closest(rowMarker) && noForeignRegion(row));
    const cardFields = (card,selector) => find(card,selector).filter(node => node.closest(rowMarker) === card && noForeignRegion(node));
    // A global heading or current login can change while an old results region remains rendered.
    if (binding !== 'matched' && (!cards.length || cards.some(card => !storesOf(card).length))) return unrecognized;

    const area = single(find(app,'[class*="search_filter_area"]').filter(node => !node.closest('dialog,[role="dialog"],aside')));
    const ownsFilter = reportOwnership(list,null,[],() => true);
    const candidateForm = area && single(find(area,'form').filter(ownsFilter));
    const filterBinding = candidateForm ? storeBinding(candidateForm,[candidateForm],null,pddMetadata,
      {belongs:ownsFilter,ownsMetadata:ownsFilter,observeLoading:false}) : 'unknown';
    if (filterBinding === 'mismatch') return {changed:true};
    const form = filterBinding === 'ambiguous' ? null : candidateForm;
    const fieldSelector = '[data-testid="beast-core-grid-col-wrapper"],[data-testid="beast-core-grid-row"]';
    function fieldLabel(control,selector,knownLabels) {
      const scope = control.parentElement?.closest(fieldSelector);
      if (scope && form.contains(scope) && !ownsFilter(scope)) return null;
      const distinct = labels => [...new Set(labels.filter(Boolean))];
      const aria = control.getAttribute('aria-label')?.trim() ?? '';
      const explicit = distinct([knownLabels.includes(aria) || /(?:时间|状态)$/.test(aria) ? aria : '',
        ...[...(control.labels ?? [])].filter(label => form.contains(label)).map(label => visibleText(label,24))]);
      if (explicit.length) return explicit.length === 1 ? explicit[0] : null;
      for (let node = control.parentElement; node && node !== form; node = node.parentElement) {
        if (!node.matches(fieldSelector)) continue;
        if (!ownsFilter(node)) return null;
        const labels = distinct([...find(node,'label').map(label => visibleText(label,24)),
          ...find(node,'span,div').filter(label => label.children.length === 0).map(label => visibleText(label,24))
            .filter(name => knownLabels.includes(name))]);
        if (labels.length) return labels.length === 1 && find(node,selector).length === 1 ? labels[0] : null;
      }
    }
    const selectControl = '[data-testid="beast-core-select"]';
    const selectLabels = ['售后状态','退款状态','售后类型','售后原因','处理状态','订单状态'];
    const filters = form ? find(form,selectControl).filter(control => fieldLabel(control,selectControl,selectLabels) === '售后状态') : [];
    const statusControl = single(filters);
    const statusInput = statusControl && single(find(statusControl,'input[data-testid="beast-core-select-htmlInput"]'));
    const status = visibleText(statusControl,60) || statusInput?.value.trim().slice(0,60) || '';
    const dateSelector = 'input[data-testid="beast-core-rangePicker-htmlInput"]';
    const applicationLabels = ['申请时间','售后申请时间'];
    const dateLabels = [...applicationLabels,'下单时间','成交时间','处理时间','退款时间','完成时间','更新时间'];
    const dates = form ? find(form,dateSelector).map(control => ({control,label:fieldLabel(control,dateSelector,dateLabels)})) : [];
    const labelled = dates.filter(({label}) => applicationLabels.includes(label));
    const onlyDate = single(dates);
    const applicationDate = labelled.length ? single(labelled) : onlyDate && onlyDate.label === undefined ? onlyDate : null;
    const range = applicationDate?.control.value.slice(0,100) ?? '';
    const controls = {status,range};

    const pagers = find(app,'[data-testid="beast-core-pagination"],nav[aria-label="分页"]').filter(node =>
      !node.closest(rowMarker) && owns(node) && (list.contains(node) ? noForeignRegion(node) : node.hasAttribute('aria-controls')));
    const pagerBindings = pagers.map(pager => pagerStoreBinding(pager,owns));
    if (pagerBindings.includes('mismatch')) return {changed:true};
    const pager = pagerBindings.includes('ambiguous') ? null : single(pagers);
    let pagination = null;
    if (pager) {
      const control = selector => {
        const matches = find(pager,selector);
        return single(matches.filter(node => !matches.some(other => other !== node && node.contains(other))));
      };
      const active = control('[aria-current="page"],[data-testid="beast-core-pagination-item-active"]');
      const current = visibleText(active,12,true,true);
      const next = control('[data-testid="beast-core-pagination-next"],button[aria-label="下一页"]');
      const disabled = '[disabled],:disabled,[aria-disabled="true"],[data-disabled="true"],[inert]';
      let disabledClass = false;
      for (let node = next; node && node !== pager; node = node.parentElement) {
        if (/(?:^|[-\s])disabled(?:[-\s]|$)/i.test(node.getAttribute('class') ?? '')) disabledClass = true;
      }
      const page = /^[1-9]\d{0,8}$/.test(current) ? Number(current) : null;
      const has_next = next ? !disabledClass && !next.closest(disabled) && !next.querySelector(disabled) : null;
      if (page !== null || has_next !== null) pagination = {page,has_next};
    }
    const observation = {controls,pagination,observed:cards.length,rows:[]};
    if (!cards.length) {
      const empty = find(list,'[data-testid="beast-core-empty"],[data-testid="beast-core-table-empty"]').some(node =>
        node.closest(listMarker) === list && !node.closest(rowMarker) && noForeignRegion(node) && owns(node) &&
        /^(?:暂无数据|暂无售后(?:记录|订单)?|暂无相关售后(?:记录|订单)?|没有相关售后(?:记录|订单)?)$/.test(visibleText(node,40)));
      return {...observation,status:empty ? 'empty' : 'unrecognized'};
    }

    const fieldsIn = (card,region,selector) => cardFields(card,selector).filter(node => region.contains(node));
    function identifiers(card,header,content) {
      const orderLeaves = fieldsIn(card,header,'[class*="table-item-header_sn__"]');
      const saleLeaves = fieldsIn(card,header,'[data-testid="after-sales-id"],[data-field="after-sales-id"]');
      const visibleOrders = [card.getAttribute('data-order-sn'),...orderLeaves.map(node => visibleText(node,50,true,true))]
        .filter(value => value !== null)
        .map(value => value.trim().replace(/^订单(?:编号|号)\s*[:：]\s*/,''));
      const visibleSales = [card.getAttribute('data-after-sales-id'),card.getAttribute('data-after-sale-id'),
        ...saleLeaves.map(node => visibleText(node,50,true,true))].filter(value => value !== null)
        .map(value => value.trim().replace(/^售后(?:编号|单号)\s*[:：]\s*/,''));
      const links = fieldsIn(card,content,'a[data-testid="beast-core-button-link"]').filter(node => visibleText(node,12) === '查看详情');
      if (links.length > 1) return null;
      if (links[0]?.getAttribute('href')?.trim()) {
        let url;
        try { url = new URL(links[0].href); } catch { return null; }
        if (url.origin !== location.origin || url.username || url.password || url.hash || !${detailPath}.test(url.pathname) ||
            [...url.searchParams.keys()].length !== 2 || url.searchParams.getAll('id').length !== 1 ||
            url.searchParams.getAll('orderSn').length !== 1) return null;
        visibleSales.push(url.searchParams.get('id'));
        visibleOrders.push(url.searchParams.get('orderSn'));
      }
      const id = visibleSales[0];
      const order = visibleOrders[0];
      return afterSaleID.test(id) && orderID.test(order) && visibleSales.every(value => value === id) &&
        visibleOrders.every(value => value === order) ? {id,order} : null;
    }
    const keyed = cards.map(card => {
      const header = single(cardFields(card,'[class*="after-sales-table_item_header"]'));
      const content = single(cardFields(card,'[class*="after-sales-table_item_content"]'));
      const ids = header && content ? identifiers(card,header,content) : null;
      return {card,header,content,ids};
    });
    const repeats = new Map();
    for (const {ids} of keyed) if (ids) repeats.set(ids.id,(repeats.get(ids.id) ?? 0) + 1);
    const rows = [];
    for (const {card,header,content,ids} of keyed) {
      if (rows.length >= ${limit}) break;
      if (!ids || repeats.get(ids.id) !== 1) continue;
      const cells = [...content.children].filter(node => node.matches('[class*="after-sales-table_item_cell"]'));
      const type = ${afterSaleType}.exec(visibleText(cells[3],80,false,true))?.[1] ?? '';
      const state = ${afterSaleStatus}.exec(visibleText(cells[4],100,false,true))?.[1] ?? '';
      if (!type && !state) continue;
      const applied = visibleText(single(fieldsIn(card,header,'[class*="table-item-header_apply_time"]')),70,false,true)
        .replace(/^申请时间\s*[:：]\s*/,'');
      const refundCell = cells[1];
      const amountField = refundCell && single(fieldsIn(card,refundCell,'[class*="table-item-amount_refund"]'));
      const amountText = visibleText(amountField,50,true,true);
      const refundLabel = /^退款(?:金额)?\s*[:：]\s*/;
      const shownCell = visibleText(refundCell,140,false,true);
      const requested = /^申请退款/.test(amountText) || (!refundLabel.test(amountText) && /申请退款金额\s*[:：]/.test(shownCell));
      const amount = requested ? '' : amountText.replace(refundLabel,'');
      rows.push({...ids,type,state,applied,amount});
    }
    return {...observation,status:rows.length ? 'results' : 'unrecognized',rows};
  `);
  const range = pddTimeRange.exec(view.controls?.range ?? '');
  const [from,to] = range && range[1] <= range[2] && range.slice(1).every(validPddDisplayDate) ? range.slice(1) : [];
  const rows = (view.rows ?? []).flatMap(row => {
    const record = normalizeAfterSale(row,clean);
    return record ? [record] : [];
  });
  const observed = view.observed ?? 0;
  const skipped = observed - rows.length;
  const current = view.pagination?.page;
  const pageNumber = current != null && clean(String(current)) === String(current) ? current : null;
  const nextPage = view.pagination?.has_next ?? null;
  return pddShopAfterSalesOutput.parse({
    status:view.status === 'results' && !rows.length ? 'unrecognized' : view.status,
    displayed_filters:{after_sale_status:filterStatus.test(view.controls?.status ?? '') ? safePddText(view.controls?.status,clean) : null,
      applied_from:pddReadTime(from,clean),applied_to:pddReadTime(to,clean)},
    pagination:pageNumber !== null || nextPage !== null ? {page:pageNumber,has_next:nextPage} : null,
    observed_rows:observed,skipped_rows:skipped,truncated:skipped > 0,rows,
  });
}

// These are reason categories, distinct from the buyer's explanation or negotiation history.
const refundReason = /^(?:商品破损|商品质量问题|质量问题|不喜欢|不想要了|七天无理由|商品与描述不符|与描述不符|发错货|少件漏发|未收到货|未按约定时间发货)$/;

export async function readPddShopCurrentAfterSaleDetail(
  page: PageProbe, identity: PageIdentity, expectedId: string | undefined, clean: CleanPddText,
) {
  const view = await readPlatformVerifiedMerchantContent<AfterSaleDetailView>(page,identity,String.raw`
    ${afterSaleBrowserScope}
    const unread = {state:'unrecognized'};
    const mismatch = {state:'mismatch'};
    function route(value) {
      let url;
      try { url = new URL(value); } catch { return null; }
      if (url.origin !== ${JSON.stringify(pddShopOrigin)} || url.username || url.password || url.hash || !${detailPath}.test(url.pathname)) return null;
      const query = url.searchParams;
      const id = query.get('id');
      const order = query.get('orderSn');
      if ([...query.keys()].some(key => key !== 'id' && key !== 'orderSn') || query.getAll('id').length !== 1 || !afterSaleID.test(id) ||
          query.getAll('orderSn').length > 1 || (order !== null && !orderID.test(order))) return null;
      return {id,order};
    }
    const current = route(location.href);
    if (!current) return {state:'unsupported'};
    const expected = ${JSON.stringify(expectedId ?? null)};
    if (expected && current.id !== expected) return mismatch;

    // Retain the original document identity when code changes the address using history.replaceState.
    const loaded = route(single(performance.getEntriesByType('navigation'))?.name);
    if (loaded && (loaded.id !== current.id || (loaded.order && current.order && loaded.order !== current.order))) return mismatch;

    const outsideContent = 'aside,dialog,[role="complementary"],[role="dialog"],[aria-modal="true"]';
    const root = single(find(document,'#aftersale-detail-page').filter(node => !node.closest(outsideContent)));
    if (!root) return unread;
    const left = single(find(root,':scope > .aftersalesLeft').filter(node => !node.closest(outsideContent)));
    if (!left) return unread;
    const binding = storeBinding(root,[root,left]);
    if (binding === 'mismatch') return {changed:true};
    if (binding !== 'matched') return unread;

    const owns = reportOwnership(root);
    const fieldVisible = node => visible(node) && !node.closest(outsideContent) && owns(node);
    const containsAction = node => node.matches('button,[role="button"],a[href],input,textarea') ||
      node.querySelector('button,[role="button"],a[href],input,textarea');
    function fields(region,names,max = 100) {
      const values = [];
      for (const node of region.children) {
        if (!fieldVisible(node) || !node.matches('div,p,span') || containsAction(node) || node.querySelector(outsideContent)) continue;
        const text = visibleText(node,max,false,true);
        const label = /^([^：:]+?)\s*[:：]\s*/.exec(text);
        if (label && names.includes(label[1])) values.push(text.length <= max ? text.slice(label[0].length) : '');
      }
      for (const term of find(region,':scope > dl > dt')) {
        if (term.parentElement.matches('[role="region"]') || !fieldVisible(term) || !names.includes(visibleText(term,32))) continue;
        const value = term.nextElementSibling;
        const text = value?.matches('dd') && fieldVisible(value) && !containsAction(value) ? visibleText(value,max,false,true) : '';
        values.push(text.length <= max ? text : '');
      }
      return values;
    }
    const saleClaims = fields(left,['售后编号','售后单号','售后ID','售后 ID'],55);
    const orderClaims = fields(left,['订单编号','订单号'],55);
    for (const node of [root,left]) {
      for (const attribute of ['data-after-sales-id','data-after-sale-id']) {
        if (node.hasAttribute(attribute)) saleClaims.push(node.getAttribute(attribute).trim());
      }
      if (node.hasAttribute('data-order-sn')) orderClaims.push(node.getAttribute('data-order-sn').trim());
    }
    const orderMarkers = find(left,'[data-testid="order-sn"]').filter(node =>
      node.parentElement === left && fieldVisible(node) && !containsAction(node));
    for (const marker of orderMarkers) orderClaims.push(visibleText(marker,55,false,true).replace(/^订单(?:编号|号)\s*[:：]\s*/,''));
    if (saleClaims.some(value => value && value !== current.id)) return mismatch;
    const orders = [...new Set(orderClaims.filter(Boolean))];
    if (orders.length > 1 || orders.some(value => !orderID.test(value) ||
        (current.order && value !== current.order) || (loaded?.order && value !== loaded.order))) return mismatch;
    if ((!loaded && !saleClaims.includes(current.id)) || saleClaims.includes('') || orderClaims.includes('') || orders.length !== 1) return unread;

    const uniqueField = names => single(fields(left,names)) ?? '';
    const type = ${afterSaleType}.exec(uniqueField(['售后类型']))?.[1] ?? '';
    const titles = find(root,':scope > .after-wrap-title').filter(node => fieldVisible(node) && !containsAction(node));
    const displayedStatus = visibleText(single(titles),80,false,true).replace(/^售后状态\s*[:：]?\s*/,'');
    const state = ${afterSaleStatus}.exec(displayedStatus)?.[1] ?? '';
    const reason = uniqueField(['申请原因','售后原因','退款原因']);
    return {state:'ready',record:{id:current.id,order:orders[0],type,state,
      applied:uniqueField(['申请时间','售后申请时间']),amount:uniqueField(['退款金额','退款'])},
      reason:${refundReason}.test(reason) ? reason : '',requested:uniqueField(['申请退款金额']),
      refunded:uniqueField(['退款成功时间','退款完成时间'])};
  `);
  if (view.state === 'mismatch') throw new CdpPageError('PAGE_CHANGED');
  if (view.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (view.state !== 'ready') return pddShopAfterSaleDetailOutput.parse({status:'unrecognized',detail:null});
  const detail = normalizeAfterSale(view.record,clean);
  return pddShopAfterSaleDetailOutput.parse(detail ? {status:'result',detail:{...detail,refund_reason:safePddText(view.reason,clean),
    requested_refund_fen:refundFen(view.requested,clean),refunded_at:pddReadTime(view.refunded,clean)}} : {status:'unrecognized',detail:null});
}

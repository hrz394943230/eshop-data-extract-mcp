import { z } from 'zod';
import { readPlatformVerifiedMerchantContent } from './merchant-page.js';
import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import { pddShopOrigin } from './pdd-shop.js';
import { browserPddShopScope } from './pdd-shop-dom.js';
import { pddMoneyFen, pddOrderId, safePddText, type CleanPddText } from './pdd-shop-values.js';

const detailPath = /^\/orders\/detail\/?$/;
const receiptLabels = {
  goods_total_fen:['商品总价','商品金额','商品总金额'],
  buyer_paid_fen:['买家实付','买家实付金额','消费者实付','消费者实付金额','用户实付','用户实付金额'],
  merchant_received_fen:['商家实收','商家实收金额','实收金额'],
  estimated_merchant_received_fen:['预估实收','预估实收金额','商家预估实收','商家预估实收金额'],
  shipping_fee_fen:['运费','运费金额'],
  discount_total_fen:['优惠合计','优惠总额','优惠合计金额'],
  platform_discount_fen:['平台优惠','平台优惠金额'],
  merchant_discount_fen:['商家优惠','商家优惠金额'],
  platform_funded_discount_fen:['平台承担','平台承担优惠','平台承担优惠金额','平台实际承担优惠金额','平台出资优惠','平台出资优惠金额'],
  merchant_funded_discount_fen:['商家承担','商家承担优惠','商家承担优惠金额','商家实际承担优惠金额','商家出资优惠','商家出资优惠金额'],
} as const;
type AmountKey = keyof typeof receiptLabels;
const amountKeys = Object.keys(receiptLabels) as AmountKey[];
const funding = z.enum(['merchant','platform','joint']);
const amountField = z.int().nullable();
const amountFields = Object.fromEntries(amountKeys.map(key => [key,amountField])) as Record<AmountKey,typeof amountField>;
export const pddShopOrderReceiptOutput = z.strictObject({
  status:z.enum(['result','unrecognized']),
  detail:z.strictObject({order_id:z.string().regex(pddOrderId),currency:z.literal('CNY'),amounts:z.strictObject(amountFields),
    discounts:z.array(z.strictObject({name:z.string(),amount_fen:z.int(),funded_by:funding.nullable()})).max(100).nullable(),
    discounts_truncated:z.boolean().nullable(),
  }).nullable(),
});

type ReceiptView = {state:'unrecognized'|'unsupported'|'changed'} | {state:'ready';id:string;amounts:Partial<Record<AmountKey,string>>;
  discounts:{rows:Array<{name:string;amount:string;funder:string}>;observed:number;hasContinuation:boolean} | null};

export function isPddShopOrderDetail(url: URL): boolean {
  return url.origin === pddShopOrigin && !url.username && !url.password && !url.hash && detailPath.test(url.pathname);
}

const funders = new Map<string,z.infer<typeof funding>>([
  ['平台','platform'],['平台承担','platform'],['平台出资','platform'],['拼多多平台','platform'],
  ['商家','merchant'],['商家承担','merchant'],['商家出资','merchant'],
  ['平台与商家共同承担','joint'],['商家与平台共同承担','joint'],['平台和商家共同承担','joint'],
]);

export async function readPddShopCurrentOrderReceipt(page: PageProbe, identity: PageIdentity, expectedId: string | undefined,
  maxDiscounts: number, clean: CleanPddText) {
  const view = await readPlatformVerifiedMerchantContent<ReceiptView>(page,identity,String.raw`
    ${browserPddShopScope}
    const orderPattern = ${pddOrderId};
    const unread = {state:'unrecognized'};
    const changedOrder = {state:'changed'};
    function orderRoute(value) {
      let url;
      try { url = new URL(value); } catch { return null; }
      if (url.origin !== ${JSON.stringify(pddShopOrigin)} || url.username || url.password || url.hash || !${detailPath}.test(url.pathname)) return null;
      const order = url.searchParams.get('sn');
      return [...url.searchParams].length === 1 && orderPattern.test(order) ? order : null;
    }
    const id = orderRoute(location.href);
    if (!id) return {state:'unsupported'};
    const expected = ${JSON.stringify(expectedId ?? null)};
    if (expected && id !== expected) return changedOrder;
    const loadedId = orderRoute(single(performance.getEntriesByType('navigation'))?.name);
    if (loadedId && loadedId !== id) return changedOrder;

    const outside = 'aside,[role="complementary"],dialog,[role="dialog"],[aria-modal="true"]';
    const native = 'div[class^="detail_detail__"],div[class*=" detail_detail__"]';
    const canonical = find(document,native).filter(node => !node.closest(outside));
    const root = single(canonical.length ? canonical : find(document,'[data-testid="order-detail"],[data-page="order-detail"],main[aria-label="订单详情"]')
      .filter(node => !node.closest(outside)));
    if (!root) return unread;

    const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
    const structuralTestIds = 'table[data-testid="beast-core-table"],thead[data-testid="beast-core-table-middle-thead"],' +
      'tbody[data-testid="beast-core-table-body"],tbody[data-testid="beast-core-table-middle-tbody"],' +
      'tr[data-testid="beast-core-table-body-tr"],th[data-testid="beast-core-table-th"],td[data-testid="beast-core-table-td"]';
    const fieldDeclaration = '[data-field],[data-label],[data-testid]:not(' + structuralTestIds + '),[aria-labelledby]';
    const own = reportOwnership(root);
    const visibleOwn = node => visible(node) && !node.closest(outside) && own(node);
    function namedChildren(names, allowsTable = false) {
      return [...root.children].filter(node => {
        if (!node.matches('section,[role="region"],div,article') || node.matches(fieldDeclaration) || !visible(node) || node.closest(outside)) return false;
        const ownsRegion = reportOwnership(node,allowsTable ? single(find(node,':scope > table')) : null,[root.id]);
        if (!ownsRegion(node)) return false;
        const titles = [node.getAttribute('aria-label')?.trim(), ...[...node.children]
          .filter(heading => heading.matches(headings) && visible(heading)).map(heading => visibleText(heading,36))].filter(Boolean);
        return titles.length && titles.every(title => names.includes(title));
      });
    }
    const identityTitles = ['订单信息','订单基本信息'];
    const amountTitles = ['订单金额','订单金额明细','金额明细','支付信息','费用明细'];
    const discountTitles = ['优惠明细','订单优惠明细'];
    const identityRegions = namedChildren(identityTitles);
    const amountsRegions = namedChildren(amountTitles);
    const discountRegions = namedChildren(discountTitles,true);
    const regionTitles = new Map([[root,identityTitles],...identityRegions.map(node => [node,identityTitles]),
      ...amountsRegions.map(node => [node,amountTitles]),...discountRegions.map(node => [node,discountTitles])]);
    function metadataOptions(region) {
      const acceptedTitles = regionTitles.get(region);
      const acceptGroup = node => {
        if (node.closest(outside) || node.matches(fieldDeclaration)) return false;
        if (node.hasAttribute('aria-label') && !acceptedTitles.includes(node.getAttribute('aria-label').trim())) return false;
        return find(node,':scope > :is(' + headings + ')').every(heading => acceptedTitles.includes(visibleText(heading,36,true,true)));
      };
      const acceptScalar = node => acceptGroup(node) && find(node,fieldDeclaration + ',[aria-label]').every(acceptGroup);
      return {preserveInlineGaps:true,acceptGroup,acceptScalar};
    }
    const separate = nestedReportContent + ',dialog,[role="dialog"],form,button,[role="button"],input,select,textarea,a[href]';
    const orderNames = ['订单号','订单编号'];
    const orderMarkers = '[data-testid="order-sn"],[data-field="order-sn"],[data-field="orderSn"],.order-sn';
    function markerId(node) {
      const field = node.getAttribute('data-field');
      const label = node.getAttribute('data-label')?.trim();
      if ((field && field !== 'order-sn' && field !== 'orderSn') || (label && !orderNames.includes(label))) return '';
      return visibleText(node,62,true,true).replace(/^订单(?:编号|号)\s*[:：]\s*/,'');
    }
    const contentClaims = new Set();
    const orderClaim = '[data-order-sn]';
    function observeOrderClaim(node) {
      if (!node || !visible(node)) return;
      for (let current = node; current && current !== root; current = current.parentElement) {
        if (current.matches(orderClaim)) contentClaims.add(current.getAttribute('data-order-sn').trim());
      }
      for (const child of find(node,orderClaim)) {
        if (!child.closest(outside)) contentClaims.add(child.getAttribute('data-order-sn').trim());
      }
    }
    function fields(region, recognizes) {
      const options = metadataOptions(region);
      const pairs = pddMetadata(region,recognizes,outside,{...options,observePair(term,definition) {
        observeOrderClaim(term);
        observeOrderClaim(definition);
      }}).map(pair => ({label:pair.label,value:pair.value.length <= 48 ? pair.value : ''}));
      const headerFields = find(region,':scope > header > :is(div,p,span)').filter(node => options.acceptGroup(node.parentElement));
      for (const node of [...region.children,...headerFields]) {
        if (!visibleOwn(node) || !node.matches('div,p,span') || node.matches(separate) || node.querySelector(separate) || !options.acceptScalar(node)) continue;
        const text = visibleText(node,95,false,true);
        const prefix = /^([^:：]+?)\s*[:：]\s*/.exec(text);
        if (prefix && recognizes(prefix[1])) {
          observeOrderClaim(node);
          const identityLabel = orderNames.includes(prefix[1]) || /^店铺(?: ?ID|编号)$/.test(prefix[1]);
          const simpleLineBreak = identityLabel && node.children.length === 1 && node.firstElementChild.matches('br');
          const readable = text.length <= 95 && (simpleLineBreak || text === visibleText(node,95,true,true));
          pairs.push({label:prefix[1],value:readable ? text.slice(prefix[0].length) : ''});
        }
      }
      return pairs;
    }
    function orderClaims(region) {
      const claims = [];
      if (region.hasAttribute('data-order-sn')) claims.push(region.getAttribute('data-order-sn').trim());
      claims.push(...fields(region,label => orderNames.includes(label)).map(pair => pair.value));
      for (const node of [...region.children]) {
        if (node.matches(orderMarkers) && visibleOwn(node) && !node.matches(separate) && !node.querySelector(separate)) {
          observeOrderClaim(node);
          claims.push(markerId(node));
        }
      }
      return claims;
    }
    function nestedMarkers(region,ownedMarkers = reportOwnership(region,null,[root.id])) {
      return find(region,orderMarkers + ',' + orderClaim).filter(node => {
        for (let current = node; current !== region; current = current.parentElement) {
          if (current.matches(separate)) return false;
        }
        return !node.querySelector(separate) && ownedMarkers(node);
      }).flatMap(node => {
        const claims = node.matches(orderMarkers) ? [markerId(node)] : [];
        if (node.matches(orderClaim)) claims.push(node.getAttribute('data-order-sn').trim());
        return claims;
      });
    }
    const scope = storeBinding(root,regionTitles.keys(),outside,fields);
    if (scope === 'mismatch') return {changed:true};
    if (scope !== 'matched') return unread;
    const sharedScope = storeBinding(root,[root,...identityRegions],outside,fields);
    function verifiedRegion(region) {
      return sharedScope === 'matched' || storeBinding(region,[region],outside,fields) === 'matched';
    }
    const anchors = [root,...identityRegions].flatMap(orderClaims);
    const claims = [...anchors,...[...amountsRegions,...discountRegions].flatMap(orderClaims),
      ...[root,...identityRegions,...amountsRegions,...discountRegions].flatMap(region => nestedMarkers(region))];
    const otherOrder = value => orderPattern.test(value) && value !== id;
    const unknownOrder = value => !orderPattern.test(value);
    if (claims.some(otherOrder)) return changedOrder;
    if (!anchors.length || claims.some(unknownOrder)) return unread;

    const labels = ${JSON.stringify(receiptLabels)};
    const normalize = value => value.replace(/\s+/g,'').replace(/(?:\(元\)|（元）)$/,'');
    const labelToKey = new Map(Object.entries(labels).flatMap(([key,aliases]) => aliases.map(label => [label,key])));
    const amounts = Object.create(null);
    const entries = amountsRegions.filter(verifiedRegion).flatMap(region => fields(region,label => labelToKey.has(normalize(label))));
    for (const key of Object.keys(labels)) {
      const matches = entries.filter(({label}) => labelToKey.get(normalize(label)) === key);
      if (matches.length === 1) amounts[key] = matches[0].value;
    }

    function readDiscounts() {
      const region = single(discountRegions);
      if (!region || !verifiedRegion(region)) return null;
      const {acceptGroup,acceptScalar} = metadataOptions(region);
      const table = single(find(region,':scope > table').filter(node => acceptGroup(node) && !node.closest(outside)));
      const ownsDiscounts = reportOwnership(region,table,[root.id]);
      if (!table || !ownsDiscounts(table)) return null;
      const caption = table.caption;
      if (caption && visible(caption) && (!acceptScalar(caption) || !discountTitles.includes(visibleText(caption,36,true,true)))) return null;
      observeOrderClaim(table);
      for (const orderClaim of nestedMarkers(table,ownsDiscounts)) contentClaims.add(orderClaim);
      const header = table.tHead;
      if (!header || !acceptGroup(header) || header.rows.length !== 1 || !acceptGroup(header.rows[0])) return null;
      const cells = [...header.rows[0].cells];
      if (cells.some(cell => cell.tagName !== 'TH' || cell.colSpan !== 1 || cell.rowSpan !== 1 || !acceptScalar(cell))) return null;
      const names = cells.map(cell => normalize(visibleText(cell,36,true,true)));
      const columnTitles = [/^(?:优惠名称|优惠项目|优惠类型)$/, /^优惠金额$/, /^(?:承担方|出资方)$/, /^(?:关联)?订单(?:号|编号)$/];
      const columnKinds = names.map(label => columnTitles.findIndex(pattern => pattern.test(label)));
      if (columnKinds.includes(-1) || new Set(columnKinds).size !== columnKinds.length) return null;
      const [name,money,funder,order] = columnTitles.map((_,index) => columnKinds.indexOf(index));
      if (name === -1 || money === -1) return null;
      const body = [...table.tBodies].flatMap(group => [...group.rows]);
      const rows = [];
      const visibleRows = body.filter(visible);
      const nativePagination = '[data-testid="beast-core-pagination"]';
      const pagination = nativePagination + ',[data-testid="beast-core-pagination-next"],[data-testid="beast-core-pagination-prev"],' +
        'nav[aria-label="分页"],button[aria-label="下一页"],button[aria-label="上一页"],[aria-current="page"],' +
        '[data-testid="beast-core-pagination-item-active"]';
      const discountIds = [table.id,region.id].filter(Boolean);
      function hasPageNumbers(node) {
        const pageNumber = element => /^[1-9]\d{0,8}$/.test(visibleText(element,10,true,true));
        return pageNumber(node) && [...node.parentElement.children].some(sibling => sibling !== node &&
          sibling.matches('button,a[href],[role="button"]') && pageNumber(sibling) &&
          visibleText(sibling,10,true,true) !== visibleText(node,10,true,true));
      }
      const hasContinuation = body.length !== visibleRows.length || find(document,pagination).some(node => {
        if (node.closest(outside) || !ownsDiscounts(node)) return false;
        const controls = node.closest('[aria-controls]');
        if (controls) return controls.getAttribute('aria-controls').trim().split(/\s+/).some(id => discountIds.includes(id));
        if (node.matches(nativePagination) && node === region.nextElementSibling) return true;
        const footer = node.closest('tfoot');
        if (footer && footer === table.tFoot && node.closest('table') === table) return true;
        if (node.matches('[aria-current="page"]') && !node.closest(nativePagination + ',nav[aria-label="分页"]') && !hasPageNumbers(node)) return false;
        if (!region.contains(node) || node.closest('table')) return false;
        for (let wrapper = node.parentElement; wrapper !== region; wrapper = wrapper.parentElement) {
          if (!wrapper.matches('div,footer,' + nativePagination + ',nav[aria-label="分页"]') ||
              (!wrapper.matches(pagination) && !acceptGroup(wrapper)) || wrapper.querySelector(nestedReportContent)) return false;
        }
        return true;
      });
      const emptyCell = visibleRows.length === 1 && visibleRows[0].cells.length === 1 ? visibleRows[0].cells[0] : null;
      if (body.length === 1 && emptyCell?.colSpan === names.length && /^(?:暂无优惠|暂无优惠明细|暂无数据)$/.test(visibleText(emptyCell,24,true,true))) {
        const [row] = visibleRows;
        return acceptGroup(row) && acceptGroup(row.parentElement) && acceptScalar(emptyCell) && ownsDiscounts(emptyCell) &&
          !emptyCell.querySelector(separate) ? {rows,observed:0,hasContinuation} : null;
      }
      if (!visibleRows.length) return null;
      for (const row of visibleRows) {
        if (!ownsDiscounts(row) || !acceptGroup(row) || !acceptGroup(row.parentElement) || row.cells.length !== names.length ||
            [...row.cells].some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) continue;
        const text = (index,singleLine) => {
          const cell = row.cells[index];
          if (!cell || !visible(cell) || cell.querySelector(separate) || !acceptScalar(cell)) return '';
          const value = visibleText(cell,120,singleLine,true);
          return value.length <= 120 ? value : '';
        };
        if (order !== -1) {
          const rowOrder = text(order,true);
          contentClaims.add(orderPattern.test(rowOrder) ? rowOrder : '');
        }
        if (rows.length < ${maxDiscounts}) rows.push({name:text(name,false),amount:text(money,true),funder:text(funder,true)});
      }
      return {rows,observed:visibleRows.length,hasContinuation};
    }
    const discounts = readDiscounts();
    if ([...contentClaims].some(otherOrder)) return changedOrder;
    if ([...contentClaims].some(unknownOrder)) return unread;
    return {state:'ready',id,amounts,discounts};
  `,100_000);
  if (view.state === 'unsupported') throw new CdpPageError('PAGE_UNSUPPORTED');
  if (view.state === 'changed') throw new CdpPageError('PAGE_CHANGED');
  const unread = {status:'unrecognized' as const,detail:null};
  if (view.state !== 'ready' || clean(view.id) !== view.id) return pddShopOrderReceiptOutput.parse(unread);
  const amounts = Object.fromEntries(amountKeys.map(key => [key,pddMoneyFen(view.amounts[key] ?? '',clean)])) as Record<AmountKey,number | null>;
  const discounts = view.discounts?.rows.flatMap(row => {
    const name = safePddText(row.name,clean);
    const amount = pddMoneyFen(row.amount,clean);
    return name && amount !== null ? [{name,amount_fen:amount,funded_by:clean(row.funder) === row.funder ? funders.get(row.funder) ?? null : null}] : [];
  }) ?? null;
  if (Object.values(amounts).every(value => value === null) && discounts === null) return pddShopOrderReceiptOutput.parse(unread);
  return pddShopOrderReceiptOutput.parse({status:'result',detail:{order_id:view.id,currency:'CNY',amounts,discounts,
    discounts_truncated:view.discounts ? view.discounts.hasContinuation || view.discounts.observed > (discounts?.length ?? 0) : null}});
}

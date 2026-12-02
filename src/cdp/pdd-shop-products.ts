import { z } from 'zod';
import { readPlatformVerifiedMerchantContent } from './merchant-page.js';
import { CdpPageError } from './page-errors.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import { pddShopOrigin } from './pdd-shop.js';
import { browserPddShopScope } from './pdd-shop-dom.js';
import { pddMoneyFen, safePddText, type CleanPddText } from './pdd-shop-values.js';

const path = /^\/goods\/goods_list\/?$/;
export const pddProductId = /^[1-9]\d{0,29}$/;
const count = z.int().nonnegative();
const nullableCount = count.nullable();
const pagerSchema = z.strictObject({ page:z.int().positive().nullable(),has_next:z.boolean().nullable() }).nullable();
const state = z.enum(['results','empty','unrecognized']);
export const pddShopProductsOutput = z.strictObject({
  status:state,pagination:pagerSchema,total_products:nullableCount,observed_rows:count,skipped_rows:count,truncated:z.boolean(),
  rows:z.array(z.strictObject({product_id:z.string().regex(pddProductId),title:z.string().nullable(),
    price_min_fen:nullableCount,price_max_fen:nullableCount,promotion_price_fen:nullableCount,total_stock:nullableCount})).max(200),
});
const editableFields = z.enum(['stock','available_stock','group_price_fen','single_price_fen']);
export const pddShopProductSkusOutput = z.strictObject({
  status:state,product_id:z.string().regex(pddProductId),pagination:pagerSchema,total_skus:nullableCount,
  coverage:z.enum(['visible','complete']).nullable(),observed_rows:count,skipped_rows:count,truncated:z.boolean(),
  rows:z.array(z.strictObject({sku_id:z.string().regex(pddProductId).nullable(),sku_code:z.string().nullable(),
    specifications:z.array(z.strictObject({name:z.string(),value:z.string()})).max(12),stock:nullableCount,available_stock:nullableCount,
    group_price_fen:nullableCount,single_price_fen:nullableCount,editable_fields:z.array(editableFields)})).max(200),
});

type Pagination = z.infer<typeof pagerSchema>;
interface PageRows<T> {
  status: z.infer<typeof state>;
  pagination?: Pagination;
  total?: string;
  observed?: number;
  rows?: T[];
}
interface Product { id: string; title: string; price: string; promo: string; stock: string }
interface Sku { id: string; code: string; specs: Array<[string,string]>; stock: string; available_stock: string;
  group_price_fen: string; single_price_fen: string; editable: Array<z.infer<typeof editableFields>> }

export function isPddShopProducts(url: URL): boolean {
  return url.origin === pddShopOrigin && !url.username && !url.password && !url.hash && path.test(url.pathname);
}

function nonNegativeCount(value: string | undefined, clean: CleanPddText) {
  if (!value || !/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(value) || clean(value) !== value) return null;
  const number = Number(value.replaceAll(',',''));
  return Number.isSafeInteger(number) && clean(String(number)) === String(number) ? number : null;
}

function priceFen(value: string, clean: CleanPddText) {
  const valueFen = pddMoneyFen(value,clean);
  return valueFen !== null && valueFen >= 0 ? valueFen : null;
}

function priceRange(value: string, clean: CleanPddText) {
  if (clean(value) !== value) return [null,null];
  const [first,last = first] = value.split(/\s*(?:~|～|至|[-–—])\s*/);
  const low = priceFen(first,clean);
  const high = priceFen(last,clean);
  return low !== null && high !== null && low <= high ? [low,high] : [null,null];
}

function pageSummary<T>(view: PageRows<unknown>, rows: T[], clean: CleanPddText) {
  const observed = view.observed ?? 0;
  const skipped = observed - rows.length;
  const page = view.pagination?.page;
  const safePage = page != null && clean(String(page)) === String(page) ? page : null;
  const next = view.pagination?.has_next ?? null;
  return {status:view.status === 'results' && !rows.length ? 'unrecognized' as const : view.status,
    pagination:safePage === null && next === null ? null : {page:safePage,has_next:next},
    observed_rows:observed,skipped_rows:skipped,truncated:skipped > 0,rows};
}

const browserCatalog = String.raw`
  ${browserPddShopScope}
  const productID = ${pddProductId};
  const unrecognized = {status:'unrecognized'};
  if (location.origin !== ${JSON.stringify(pddShopOrigin)} || !${path}.test(location.pathname) || location.hash) return unrecognized;
  const separate = 'aside,[role="complementary"],dialog,[role="dialog"],section,[role="region"]';
  const section = node => node.closest(separate);
  const headingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const numberText = '[¥￥]?\\s*\\d[\\d,]*(?:\\.\\d{1,2})?';
  const priceToken = new RegExp('^(' + numberText + '(?:\\s*[~～至–—-]\\s*' + numberText + ')?)' +
    '(?=\\s*(?:活动价|修改价格|以[¥￥]|$))');
  const promoToken = new RegExp('(?:^|\\s)活动价\\s*[:：]\\s*(' + numberText + ')(?=\\s*(?:修改价格|以[¥￥]|$))');
  const tableHeading = table => {
    const header = table.tHead;
    if (!header || header.rows.length !== 1) return null;
    const cells = [...header.rows[0].cells];
    return cells.every(cell => cell.tagName === 'TH' && cell.colSpan === 1 && cell.rowSpan === 1) ?
      cells.map(cell => visibleText(cell,80).replace(/\s/g,'').replace(/^[*＊]/,'')) : null;
  };
  const column = (columns,rx) => {
    const matches = columns.flatMap((name,index) => rx.test(name) ? [index] : []);
    return single(matches);
  };
  const bodyRows = table => [...table.tBodies].flatMap(body => [...body.rows]);
  const isRecord = (row,width) => row.cells.length === width && [...row.cells].every(cell => cell.colSpan === 1 && cell.rowSpan === 1);

  function identifyCatalog() {
    const headings = find(document,headingSelector).filter(node => !node.closest('aside,dialog,[role="dialog"],table') && visibleText(node,24) === '商品列表');
    const pageHeading = single(headings);
    if (!pageHeading) return null;
    const main = pageHeading.closest('main,[role="main"]') ?? document.body;
    const tables = find(main,'table').filter(table => !table.parentElement.closest('table,aside,dialog,[role="dialog"]'));
    const matches = tables.flatMap(table => {
      const containingSection = section(table);
      if (containingSection && !containingSection.contains(pageHeading) && find(containingSection,headingSelector).some(node =>
          section(node) === containingSection && !node.closest('table') && visibleText(node,40) !== '商品列表')) return [];
      const cols = tableHeading(table);
      if (!cols) return [];
      const info = column(cols,/^商品信息(?:批量修改标题)?$/);
      const price = column(cols,/^价格(?:\(元\)|（元）)?(?:批量修改)?$/);
      const stock = column(cols,/^总库存(?:批量修改)?$/);
      if ([info,price,stock].includes(null)) return [];
      const wrapper = table.closest('[data-testid="beast-core-table"]');
      const region = wrapper ?? (containingSection?.contains(pageHeading) ? containingSection : table);
      return [{table,columns:cols,info,price,stock,region,main}];
    });
    return single(matches);
  }

  function productKey(row,cell) {
    const claims = [row.getAttribute('data-goods-id'),row.getAttribute('data-product-id')].filter(value => value !== null);
    const label = /^(?:商品\s*)?ID\s*[:：]\s*([1-9]\d{0,29})$/i;
    for (const node of [cell,...find(cell,'div,span,p,dd')]) {
      if (node.closest('a,button,[role="button"],aside,dialog,[role="dialog"]') || node.querySelector('a,button,[role="button"],table')) continue;
      const text = visibleText(node,50,true,true);
      const id = label.exec(text)?.[1];
      if (id) claims.push(id);
    }
    return claims.length && claims.every(value => value === claims[0]) && productID.test(claims[0]) ? claims[0] : '';
  }

  function paging(table,region,container) {
    const owns = reportOwnership(region,table);
    const tableRegion = section(table);
    const pagers = find(document,'[data-testid="beast-core-pagination"],nav[aria-label="分页"]').filter(node => !node.closest('table'));
    const local = node => container.contains(node) && section(node) === tableRegion;
    const candidates = pagers.filter(local);
    // Explicit links to the table can point across the panel boundary.
    const nodes = pagers.filter(node => owns(node) && (
        node.hasAttribute('aria-controls') || (local(node) && region !== table && region.contains(node) &&
          node.getAttribute('data-testid') === 'beast-core-pagination')));
    const pagerBindings = nodes.map(pager => pagerStoreBinding(pager,owns));
    if (pagerBindings.includes('mismatch')) return {changed:true};
    const pager = pagerBindings.includes('ambiguous') ? null : single(nodes);
    if (!pager) return {pagination:null,total:'',present:candidates.length > 0 || nodes.length > 0};
    function control(selector) {
      const matches = find(pager,selector);
      return single(matches.filter(node => !matches.some(other => other !== node && node.contains(other))));
    }
    const active = visibleText(control('[aria-current="page"],[data-testid="beast-core-pagination-item-active"]'),12,true,true);
    const page = /^[1-9]\d{0,8}$/.test(active) ? Number(active) : null;
    const next = control('[data-testid="beast-core-pagination-next"],button[aria-label="下一页"]');
    let disabledClass = false;
    for (let node = next; node && node !== pager; node = node.parentElement) {
      if (/(?:^|[-\s])disabled(?:[-\s]|$)/i.test(node.getAttribute('class') ?? '')) disabledClass = true;
    }
    const disabled = '[disabled],:disabled,[aria-disabled="true"],[data-disabled="true"],[inert]';
    const has_next = next ? !disabledClass && !next.closest(disabled) && !next.querySelector(disabled) : null;
    const totals = [...visibleText(pager,320,false,true).matchAll(/(?:^|\s)共有?\s*(\d[\d,]*)\s*条(?=\s|$)/g)];
    return {pagination:page !== null || has_next !== null ? {page,has_next} : null,total:single(totals)?.[1] ?? '',present:true};
  }

  function isEmpty(table) {
    return bodyRows(table).some(row => visible(row) && row.cells.length === 1 && row.cells[0].colSpan > 1 &&
      !row.querySelector('table,aside,dialog,[role="region"],[role="complementary"]') &&
      /^(?:暂无数据|暂无商品|暂无相关商品|暂无规格|暂无SKU)$/.test(visibleText(row.cells[0],40)));
  }
`;

export async function readPddShopCurrentProducts(page: PageProbe, identity: PageIdentity, limit: number, clean: CleanPddText) {
  const view = await readPlatformVerifiedMerchantContent<PageRows<Product>>(page,identity,String.raw`
    ${browserCatalog}
    const catalog = identifyCatalog();
    if (!catalog) return unrecognized;
    const {table,columns,info,price,stock,region,main} = catalog;
    const binding = storeBinding(region,[table,region]);
    if (binding === 'mismatch') return {changed:true};
    if (binding !== 'matched') return unrecognized;
    const page = paging(table,region,main);
    if (page.changed) return {changed:true};
    const {pagination,total} = page;
    const visibleRows = bodyRows(table).filter(row => visible(row) && isRecord(row,columns.length));
    const keyed = visibleRows.map(row => ({row,id:productKey(row,row.cells[info])}));
    const occurrences = new Map();
    for (const {id} of keyed) if (id) occurrences.set(id,(occurrences.get(id) ?? 0) + 1);
    const rows = [];
    for (const {row,id} of keyed) {
      if (rows.length >= ${limit}) break;
      if (!id || occurrences.get(id) !== 1) continue;
      const infoCell = row.cells[info];
      const names = find(infoCell,'a').filter(node => node.closest('td') === infoCell).map(node => visibleText(node,240)).filter(value =>
        value && !/^(?:查看|查看商品|查看详情|预览|编辑|复制|ID\s*[:：].*)$/i.test(value));
      const priceText = visibleText(row.cells[price],240,false,true);
      const stockText = visibleText(row.cells[stock],140,false,true);
      const promotion = [...priceText.matchAll(/活动价\s*[:：]/g)].length === 1 ? promoToken.exec(priceText)?.[1].trim() ?? '' : '';
      rows.push({id,title:single(names) ?? '',price:priceToken.exec(priceText)?.[1].trim() ?? '',
        promo:promotion,stock:/^(\d[\d,]*)(?=\s*(?:修改库存|低库存|$))/.exec(stockText)?.[1] ?? ''});
    }
    return {status:rows.length ? 'results' : !visibleRows.length && isEmpty(table) ? 'empty' : 'unrecognized',
      observed:visibleRows.length,rows,pagination,total};
  `,150_000);
  const rows = (view.rows ?? []).flatMap(row => {
    if (clean(row.id) !== row.id) return [];
    const [price_min_fen,price_max_fen] = priceRange(row.price,clean);
    return [{product_id:row.id,title:safePddText(row.title,clean),price_min_fen,price_max_fen,
      promotion_price_fen:priceFen(row.promo,clean),total_stock:nonNegativeCount(row.stock,clean)}];
  });
  return pddShopProductsOutput.parse({...pageSummary(view,rows,clean),total_products:nonNegativeCount(view.total,clean)});
}

export async function readPddShopCurrentProductSkus(page: PageProbe, identity: PageIdentity, productId: string, limit: number, clean: CleanPddText) {
  if (clean(productId) !== productId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const view = await readPlatformVerifiedMerchantContent<PageRows<Sku> & {fullyObserved?:boolean}>(page,identity,String.raw`
    ${browserCatalog}
    const expected = ${JSON.stringify(productId)};
    const titles = /^(?:商品规格与库存|规格与库存|价格及库存|修改库存|修改价格)$/;
    const panels = find(document,separate).filter(panel => !panel.matches('aside,[role="complementary"]') &&
      [...panel.querySelectorAll(headingSelector)].some(node => section(node) === panel && titles.test(visibleText(node,40))));
    const panel = single(panels);
    if (!panel) return unrecognized;
    const metadata = pattern => pddMetadata(panel,label => pattern.test(label)).map(pair => pair.value);
    const productClaims = [panel.getAttribute('data-goods-id'),panel.getAttribute('data-product-id'),...metadata(/^商品\s*(?:ID|编号)$/i)]
      .filter(value => value !== null);
    if (!productClaims.length || productClaims.some(value => value !== expected)) return unrecognized;
    const maps = find(panel,'table').filter(table => section(table) === panel && !table.parentElement.closest('table')).flatMap(table => {
      const headings = tableHeading(table);
      if (!headings) return [];
      const specNames = /^(?:商品规格|规格|规格值|规格名称|颜色|颜色分类|尺码|尺寸|款式|型号)$/;
      const spec = headings.flatMap((name,index) => specNames.test(name) ? [{name,index}] : []);
      const sku = column(headings,/^(?:SKUID|规格ID)$/i);
      const code = column(headings,/^(?:SKU编码|规格编码)$/i);
      const currentStockLabel = /^当前库存(?:\(件\)|（件）)?$/;
      const explicitStock = column(headings,currentStockLabel);
      const valueCols = {
        stock:headings.some(heading => currentStockLabel.test(heading)) ? explicitStock : column(headings,/^(?:库存|库存数量)(?:\(件\)|（件）)?$/),
        available_stock:column(headings,/^可售库存(?:\(件\)|（件）)?$/),
        group_price_fen:column(headings,/^(?:拼单价|团购价)(?:\(元\)|（元）)?$/), single_price_fen:column(headings,/^单买价(?:\(元\)|（元）)?$/),
      };
      if ((!spec.length && sku === null) || spec.length > 12 || new Set(spec.map(({name}) => name)).size !== spec.length ||
          Object.values(valueCols).every(value => value === null)) return [];
      return [{table,headings,spec,sku,code,valueCols,explicitStock}];
    });
    const grid = single(maps);
    if (!grid) return unrecognized;
    const {table,headings,spec,sku,code,valueCols,explicitStock} = grid;
    const binding = storeBinding(panel,[panel,table]);
    if (binding === 'mismatch') return {changed:true};
    if (binding === 'ambiguous') return unrecognized;
    if (binding !== 'matched') {
      const catalog = identifyCatalog();
      if (!catalog) return unrecognized;
      const catalogBinding = storeBinding(catalog.region,[catalog.table,catalog.region]);
      if (catalogBinding === 'mismatch') return {changed:true};
      const row = single(bodyRows(catalog.table).filter(row => visible(row) && isRecord(row,catalog.columns.length) &&
        productKey(row,row.cells[catalog.info]) === expected));
      if (catalogBinding !== 'matched' || !row || !panel.id || document.querySelectorAll('#' + CSS.escape(panel.id)).length !== 1 ||
          (!row.contains(panel) && !find(row,'[aria-controls][aria-expanded="true"]').some(node =>
            node.getAttribute('aria-controls').trim() === panel.id))) return unrecognized;
    }
    const page = paging(table,panel,panel);
    if (page.changed) return {changed:true};
    const fullCountLabel = /^全部\s*(?:SKU|规格)\s*(?:数|数量)$/i;
    const totalPair = single(pddMetadata(panel,label => fullCountLabel.test(label) || /^(?:SKU\s*总数|规格总数)$/i.test(label)));
    const total = totalPair?.value ?? '';
    const body = bodyRows(table);
    const allRows = body.filter(row => isRecord(row,headings.length));
    const visibleRows = allRows.filter(visible);
    const rowProducts = [table,...visibleRows].flatMap(node => ['data-product-id','data-goods-id'].map(key => node.getAttribute(key)))
      .filter(value => value !== null);
    if (rowProducts.some(value => value !== expected)) return unrecognized;
    const keyed = visibleRows.map(row => {
      const cells = [...row.cells];
      const id = visibleText(cells[sku],40,true,true);
      const specs = spec.flatMap(({name,index}) => {
        const value = visibleText(cells[index],240);
        return value && value.length <= 240 ? [[name,value]] : [];
      });
      const specKey = spec.length && specs.length === spec.length ? JSON.stringify(specs) : '';
      return {cells,id:productID.test(id) ? id : '',specs,specKey};
    });
    const ids = new Map();
    const specifications = new Map();
    for (const {id,specKey} of keyed) {
      if (id) ids.set(id,(ids.get(id) ?? 0) + 1);
      if (specKey) specifications.set(specKey,(specifications.get(specKey) ?? 0) + 1);
    }
    const rows = [];
    for (const {cells,id,specs,specKey} of keyed) {
      if (rows.length >= ${limit}) break;
      if (id ? ids.get(id) !== 1 : !specKey || specifications.get(specKey) !== 1) continue;
      const editable = [];
      const values = Object.fromEntries(Object.entries(valueCols).map(([name,index]) => {
        const cell = cells[index];
        if (!cell) return [name,''];
        const genericStock = name === 'stock' && explicitStock === null;
        if (genericStock && cell.querySelector('button,[role="button"],select,[role="combobox"]')) return [name,''];
        const controls = find(cell,'input:not([type]),input[type="text"],input[type="number"]').filter(node => node.closest('td') === cell);
        if (controls.length > 1) return [name,''];
        if (!controls.length) return [name,visibleText(cell,50,true,true)];
        const editableControl = !controls[0].readOnly && !controls[0].closest(':disabled,[inert],[aria-disabled="true"]');
        // “库存” in price editing can be a delta while “当前库存” shows the actual quantity.
        if (genericStock && editableControl) return [name,''];
        if (editableControl) editable.push(name);
        return [name,controls[0].value.trim().slice(0,50)];
      }));
      rows.push({id,specs,code:visibleText(cells[code],120,false,true),editable,...values});
    }
    const empty = !visibleRows.length && isEmpty(table);
    const completeShape = body.length === allRows.length || (empty && body.length === 1);
    const fullyObserved = fullCountLabel.test(totalPair?.label ?? '') && completeShape && allRows.length === visibleRows.length && (!page.present ||
      (page.pagination?.page === 1 && page.pagination?.has_next === false));
    return {status:rows.length ? 'results' : empty ? 'empty' : 'unrecognized',
      observed:visibleRows.length,rows,pagination:page.pagination,total,fullyObserved};
  `,800_000);
  const rows = (view.rows ?? []).flatMap(row => {
    if (row.id && clean(row.id) !== row.id) return [];
    const specifications = row.specs.flatMap(([name,value]) => {
      const text = safePddText(value,clean);
      return text && clean(name) === name ? [{name,value:text}] : [];
    });
    if (!row.id && specifications.length !== row.specs.length) return [];
    return [{sku_id:row.id || null,sku_code:safePddText(row.code,clean),specifications,stock:nonNegativeCount(row.stock,clean),
      available_stock:nonNegativeCount(row.available_stock,clean),group_price_fen:priceFen(row.group_price_fen,clean),
      single_price_fen:priceFen(row.single_price_fen,clean),editable_fields:row.editable}];
  });
  const summary = pageSummary(view,rows,clean);
  const total = nonNegativeCount(view.total,clean);
  const coverage = summary.status === 'unrecognized' ? null : view.fullyObserved && total === rows.length && !summary.truncated ? 'complete' : 'visible';
  return pddShopProductSkusOutput.parse({...summary,product_id:productId,total_skus:total,coverage});
}

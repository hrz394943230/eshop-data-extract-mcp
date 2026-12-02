import { isReportCredentialField } from './report-sanitizer.js';

export const starContentLinksPath = '/openapi/param2/1/gateway.unionpub/union.adstar.event.media.cps.info.list';

export type StarContentLinksQuery = { page?: number; pageSize?: number };
export type StarContentLinkProduct = {
  id: string | null;
  title: string | null;
  url: string | null;
  imageUrl: string | null;
  priceYuan: string | null;
  salesText: string | null;
};
export type StarContentLinksResult = {
  kind: 'content_links';
  orderId: string;
  displayOrderId: string;
  media: string;
  page: number;
  pageSize: number;
  totalCount: number;
  rows: Array<{
    taskName: string | null;
    contentId: string | null;
    creatorPid: string | null;
    contentUrl: string | null;
    product: StarContentLinkProduct | null;
  }>;
};

type CleanLinkText = (value: string) => string | null;
const contentCredentialField = /token|cookie|secret|pass(?:word|wd)|csrf|credential|session|authorization|^(?:auth|sid|ticket|signature|sign|api[-_]?key)$/i;

function decodeLinkSyntax(value: string): string {
  // Decode ASCII URL syntax even when opaque values contain non-UTF-8 octets.
  return value.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function credentialLinkKey(name: string): boolean {
  for (let layer = 0; ; layer++) {
    if (isReportCredentialField(name) || contentCredentialField.test(name)) return true;
    const decoded = decodeLinkSyntax(name);
    if (decoded === name) return false;
    if (layer === 4) return true;
    name = decoded;
  }
}

function parseLinkTarget(target: string, base: URL): URL | null {
  // A redirect may parse an explicit scheme independently of the outer URL.
  try { return new URL(target); } catch {
    try { return new URL(target, base); } catch { return null; }
  }
}

function hasEmbeddedLinkCredential(target: string, base: URL): boolean {
  let candidates = 0;
  for (const match of target.matchAll(/https?:|[\\/]{2}/gi)) {
    if (match.index === 0) continue;
    if (++candidates > 32) return true;
    const candidate = target.slice(match.index).split(/[\s"'<>[\]{}]/u, 1)[0];
    const address = parseLinkTarget(candidate, base);
    if (address && (address.username || address.password || [...address.searchParams.keys()].some(credentialLinkKey))) return true;
  }
  return false;
}

function contentLinkHasCredential(target: string, base: URL, inspected: Set<string>, clean: CleanLinkText, depth = 0): boolean {
  for (let layer = 0; ; layer++) {
    if (clean(target) === null || hasEmbeddedLinkCredential(target, base)) return true;
    const url = target ? parseLinkTarget(target, base) : null;
    if (url) {
      if (url.username || url.password || /^(?:javascript|vbscript|file):$/.test(url.protocol)) return true;
      if ((url.search || url.hash || url.pathname.includes(';')) && !inspected.has(url.href)) {
        if (depth > 4 || inspected.size >= 96) return true;
        inspected.add(url.href);
        const fragment = url.hash.slice(1);
        const fragmentQuery = fragment.indexOf('?');
        const fields = [...url.searchParams, ...new URLSearchParams(fragment)];
        if (fragmentQuery !== -1) fields.push(...new URLSearchParams(fragment.slice(fragmentQuery + 1)));
        for (const path of [url.pathname, fragment]) {
          for (const [, key, value] of path.matchAll(/;([^;/?#=]+)=([^;?#]*)/g)) fields.push([key, value]);
        }
        url.search = '';
        url.hash = '';
        if (fields.some(([key, value]) => credentialLinkKey(key) ||
            [key, value].some(part => contentLinkHasCredential(part.trim(), url, inspected, clean, depth + 1)))) return true;
      }
    }
    // A parseable target can still hide URL delimiters in a partially encoded path.
    const decoded = decodeLinkSyntax(target);
    if (decoded === target) return false;
    if (layer === 4) return true;
    target = decoded;
  }
}

export function sanitizeStarContentLink(value: string | null, clean: CleanLinkText): string | null {
  if (value === null || value.length > 2048 || !/^(?:https?:)?\/\//i.test(value) ||
      /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    url.hash = '';
    return url.href.length <= 2048 && !contentLinkHasCredential(url.href, url, new Set(), clean) ? url.href : null;
  } catch { return null; }
}

// Composed with the checked Star order reader. The drawer is a React portal
// outside the order's DOM, so it must be proven against the committed owner.
export const starContentLinkBrowserFunctions = (pageSizes: readonly number[]) => String.raw`
  const contentLinkPageSizes = ${JSON.stringify(pageSizes)};
  const contentLinkTrigger = '[data-spm-click="gostr=/alimama_bp.4.1;locaid=d_7bc093e8"]';
  const contentIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value) ? value : null;
  const contentLinkText = value => typeof value === 'string' && value.length <= 2048 ? value : null;

  function contentLinkDescendants(fiber) {
    const pending = fiber.child ? [fiber.child] : [];
    const nodes = [];
    while (pending.length && nodes.length < 4096) {
      const node = pending.pop();
      nodes.push(node);
      if (node.sibling) pending.push(node.sibling);
      if (node.child) pending.push(node.child);
    }
    return pending.length === 0 ? nodes : [];
  }
  function contentLinkView(branch, order) {
    if (order.feed) return null;
    const triggers = [...branch.querySelectorAll(contentLinkTrigger)].filter(node =>
      visible(node) && visibleText(node) === '内容挂链url以及商品解析');
    if (triggers.length !== 1) return null;
    const summary = committedContext(triggers[0], () => false, null, fiber => {
      if (fiber.stateNode instanceof Element) return null;
      const props = own(fiber, 'memoizedProps');
      const native = own(props, 'bizType');
      if (own(native, 'summary') !== effectVariants.promotion[0] || own(native, 'list') !== effectVariants.promotion[1]) return null;
      const candidate = orderScope(own(props, 'data'));
      return candidate?.canRead && sameOrder(candidate, order) ? fiber : null;
    })?.scope;
    if (!summary) return null;
    const titles = [...document.querySelectorAll('.mux-drawer-header > .mux-drawer-title')].filter(
      node => visible(node) && visibleText(node) === '解析明细');
    if (titles.length !== 1) return null;
    const [title] = titles;
    const surface = title.parentElement?.parentElement;
    if (!surface?.matches('.mux-drawer-wrapper-body')) return null;
    const drawers = contentLinkDescendants(summary).filter(fiber => {
      const props = own(fiber, 'memoizedProps');
      return own(own(fiber, 'elementType'), 'displayName') === 'MuxDrawer' && own(props, 'title') === '解析明细' &&
        own(props, 'visible') === true && typeof own(props, 'onClose') === 'function' &&
        positiveId(own(own(own(props, 'children'), 'props'), 'eventId')) === order.displayOrderId;
    });
    if (drawers.length !== 1) return null;
    const [drawer] = drawers;
    const component = own(own(own(drawer, 'memoizedProps'), 'children'), 'type');
    const hosts = contentLinkDescendants(drawer);
    if (typeof component !== 'function' || !hosts.some(fiber => fiber.stateNode === title)) return null;
    const lists = hosts.filter(fiber => own(fiber, 'elementType') === component &&
      positiveId(own(own(fiber, 'memoizedProps'), 'eventId')) === order.displayOrderId && isVisibleSubtree(fiber, surface));
    if (lists.length !== 1) return null;
    const [list] = lists;
    const download = own(list, 'memoizedState');
    const paging = own(download, 'next');
    const page = contentLinkCount(own(paging, 'memoizedState'));
    const pageSize = contentLinkCount(own(own(paging, 'next'), 'memoizedState'));
    if (own(download, 'memoizedState') !== false || !page ||
        !contentLinkPageSizes.includes(pageSize) || !Number.isSafeInteger(page * pageSize)) return null;
    return { surface, settings: { page, pageSize } };
  }
  function contentLinkCount(value) {
    if (typeof value === 'string' && /^\d{1,16}$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  function contentLinkPrice(value) {
    return typeof value === 'string' && /^\d{1,32}(?:\.\d{1,2})?$/.test(value) ? value : null;
  }
  async function readStarContentLinks(current, settings, query, read) {
    const page = query.page ?? settings.page, pageSize = query.pageSize ?? settings.pageSize;
    if (!Number.isSafeInteger(page * pageSize)) return fail('REPORT_FILTER_INVALID');
    const result = await read(${JSON.stringify(starContentLinksPath)}, {
      eventId: current.displayOrderId, pageNo: page, pageSize,
    }, 'PAGE_READ_FAILED', false, 'data');
    if (result.failure) return result;
    const data = result.model;
    const matchesOrder = value => [['eventId', current.displayOrderId], ['orderId', current.orderId]].every(([key, expected]) => {
      const actual = own(value, key);
      return actual == null || positiveId(actual) === expected;
    });
    if (![data, result.scope].every(matchesOrder)) return fail('IDENTITY_MISMATCH');
    const totalCount = contentLinkCount(own(data, 'totalCount'));
    if (totalCount === null || contentLinkCount(own(data, 'pageNo')) !== page ||
        contentLinkCount(own(data, 'pageSize')) !== pageSize) return fail('PAGE_READ_FAILED');
    const expectedRows = Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize));
    const nativeRows = own(data, 'result');
    const entries = nativeRows == null && expectedRows === 0 ? [] : nativeRows;
    if (!Array.isArray(entries) || entries.length !== expectedRows || !entries.every(record)) return fail('PAGE_READ_FAILED');
    if (!entries.every(matchesOrder)) return fail('IDENTITY_MISMATCH');
    const rows = entries.map(row => {
      const product = { id: positiveId(own(row, 'itemId')), title: fieldText(own(row, 'title')),
        url: contentLinkText(own(row, 'itemUrl')), imageUrl: contentLinkText(own(row, 'picUrl')),
        priceYuan: contentLinkPrice(own(row, 'zkPrice')), salesText: fieldText(own(row, 'sellCountStr')) };
      return { taskName: fieldText(own(row, 'subEventName')), contentId: contentIdentifier(own(row, 'contentId')),
        creatorPid: contentIdentifier(own(row, 'pid')), contentUrl: contentLinkText(own(row, 'cpsUrl')),
        product: Object.values(product).some(value => value !== null) ? product : null };
    });
    return { kind: 'content_links', orderId: current.orderId, displayOrderId: current.displayOrderId,
      media: current.media, page, pageSize, totalCount, rows };
  }
`;

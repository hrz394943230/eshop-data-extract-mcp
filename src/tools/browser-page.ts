import { wxtPageDefinition } from '../wxt/api/cdp-session.js';
import { sycmPageDefinition, sycmSpec } from '../cdp/merchant-platforms.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { listSupportedPages, readAuthorizedPage, readTabTitle } from '../cdp/page-session.js';
import { taobaoPageDefinition } from '../cdp/taobao-page.js';

const MAX_TABS = 50;
const MAX_TITLE_CHARS = 512;
const MAX_URL_CHARS = 512;
const MAX_TEXT_CHARS = 12_000;
const tabId = z.string().min(1).max(128).describe('从 browser_list_tabs 获得的页面标识');
const resource = z.enum(['metadata', 'body', 'selection']);
const tab = z.strictObject({
  tab_id: tabId,
  title: z.string().max(MAX_TITLE_CHARS),
  url: z.string().max(MAX_URL_CHARS),
});
const tabList = z.strictObject({
  tabs: z.array(tab).max(MAX_TABS),
  truncated: z.boolean(),
});
const text = z.strictObject({
  text: z.string().max(MAX_TEXT_CHARS),
  truncated: z.boolean(),
});
const pageResource = z.strictObject({
  result: z.discriminatedUnion('resource', [
    tab.extend({ resource: z.literal('metadata') }),
    text.extend({ resource: z.literal('body'), tab_id: tabId }),
    text.extend({ resource: z.literal('selection'), tab_id: tabId }),
  ]),
});

function safeUrl(value: string): string {
  const url = new URL(value);
  return url.origin + url.pathname;
}

function boundedTitle(title: string): string {
  const boundary = title.charCodeAt(MAX_TITLE_CHARS - 1);
  return title.slice(0, boundary >= 0xd800 && boundary <= 0xdbff ? MAX_TITLE_CHARS - 1 : MAX_TITLE_CHARS);
}

const bodyText = `(() => {
  const body = document.body;
  if (!body) return '';
  const max = ${MAX_TEXT_CHARS};
  const styles = new WeakMap();
  function styleFor(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }
  function hasEmptyClip(element, style) {
    const clip = /^rect\\(([^)]+)\\)$/.exec(style.clip);
    if (clip && (style.position === 'absolute' || style.position === 'fixed')) {
      const [top, right, bottom, left] = clip[1].split(',').map(value => Number.parseFloat(value));
      if (right <= left || bottom <= top) return true;
    }
    const inset = /^inset\\(([^()]+)\\)$/.exec(style.clipPath);
    if (!inset) return false;
    const [top, right = top, bottom = top, left = right] = inset[1].split(' round ')[0].split(/\\s+/);
    const { width, height } = element.getBoundingClientRect();
    function pixels(value, size) {
      return value.endsWith('%') ? Number.parseFloat(value) * size / 100 : Number.parseFloat(value);
    }
    return pixels(left, width) + pixels(right, width) >= width ||
      pixels(top, height) + pixels(bottom, height) >= height;
  }
  function hidesContents(element) {
    const style = styleFor(element);
    return style.display === 'none' || Number(style.opacity) === 0 ||
      style.contentVisibility === 'hidden' || hasEmptyClip(element, style);
  }
  if (hidesContents(body) || hidesContents(document.documentElement)) return '';
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (node.matches('script, style, template, noscript') || hidesContents(node)) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  function containingBlock(element) {
    while (element !== body && /^(inline|contents|ruby)/.test(styleFor(element).display)) {
      element = element.parentElement;
    }
    return element;
  }
  function hasVisibleArea(rect, element) {
    let { left, top, right, bottom } = rect;
    let positionedWithin;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = styleFor(ancestor);
      if (ancestor === positionedWithin) positionedWithin = undefined;
      if (!positionedWithin) {
        const clipsX = style.overflowX === 'hidden' || style.overflowX === 'clip';
        const clipsY = style.overflowY === 'hidden' || style.overflowY === 'clip';
        if (clipsX || clipsY) {
          const bounds = ancestor.getBoundingClientRect();
          if (clipsX) {
            const edge = bounds.left + ancestor.clientLeft;
            left = Math.max(left, edge);
            right = Math.min(right, edge + ancestor.clientWidth);
          }
          if (clipsY) {
            const edge = bounds.top + ancestor.clientTop;
            top = Math.max(top, edge);
            bottom = Math.min(bottom, edge + ancestor.clientHeight);
          }
        }
      }
      if (!positionedWithin && (style.position === 'absolute' || style.position === 'fixed')) {
        positionedWithin = ancestor.offsetParent ?? document.documentElement;
      }
    }
    return right > left && bottom > top;
  }
  const range = document.createRange();
  let previousBlock;
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const style = styleFor(element);
    if (style.visibility !== 'visible') continue;
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.getClientRects().length) text += '\\n';
    } else {
      range.selectNodeContents(node);
      if (!Array.from(range.getClientRects()).some(rect => hasVisibleArea(rect, element))) continue;
      const block = containingBlock(element);
      if (text && previousBlock !== block && !text.endsWith('\\n')) text += '\\n\\n';
      if (text.length > max) break;
      const collapsesSpaces = style.whiteSpaceCollapse !== 'preserve' && !/^(pre|break-spaces)/.test(style.whiteSpace);
      const value = collapsesSpaces ? node.data.replace(/[ \\t\\r\\n\\f]+/g, ' ') : node.data;
      text += value.slice(0, max + 1 - text.length);
      previousBlock = block;
    }
    if (text.length > max) break;
  }
  return text;
})()`;

function textExpression(resource: 'body' | 'selection'): string {
  const source = resource === 'body' ? bodyText : `(() => {
    const body = document.body;
    if (!body) return '';
    const style = getComputedStyle(body);
    const visible = style.display === 'contents' || (body.checkVisibility
      ? body.checkVisibility({ checkOpacity: true, contentVisibilityAuto: true })
      : Boolean(body.getClientRects().length));
    return visible ? window.getSelection()?.toString() : '';
  })()`;
  return `(() => {
    const text = ${source} ?? '';
    const max = ${MAX_TEXT_CHARS};
    if (text.length <= max) return { text, truncated: false };
    const boundary = text.charCodeAt(max - 1);
    return { text: text.slice(0, boundary >= 0xd800 && boundary <= 0xdbff ? max - 1 : max), truncated: true };
  })()`;
}

const metadataExpression = `({ title: document.title.slice(0, ${MAX_TITLE_CHARS + 1}), url: location.origin + location.pathname })`;
const metadataValue = z.object({ title: z.string(), url: z.string() });

export async function pageToolResponse<T extends Record<string, unknown>>(run: () => Promise<T>) {
  try {
    const data = await run();
    return { structuredContent: data, content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
  } catch (error) {
    const failure = error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ code: failure.code, error: failure.message }) }],
    };
  }
}

export function registerBrowserPageTools(server: McpServer): void {
  server.registerTool('browser_list_tabs', {
    description: '列出本机 Chrome 中支持读取的淘宝／天猫、生意参谋和万相台页面，用于选择标签。标题仅在登录核验通过后返回。',
    inputSchema: z.strictObject({}).default({}),
    outputSchema: tabList,
    annotations: { readOnlyHint: true },
  }, () => pageToolResponse(async () => {
    const definitions = [taobaoPageDefinition, sycmPageDefinition, wxtPageDefinition];
    const candidates = await Promise.all(definitions.map(async definition =>
      (await listSupportedPages(definition)).map(page => ({ definition, page }))));
    const pages = candidates.flat();
    const tabs = await Promise.all(pages.slice(0, MAX_TABS).map(async ({ definition, page }) => ({
      tab_id: page.targetId,
      title: boundedTitle(await readTabTitle(definition, page, MAX_TITLE_CHARS + 1)),
      url: definition === sycmPageDefinition ? sycmSpec.origins[0] : safeUrl(page.url),
    })));
    return tabList.parse({
      tabs,
      truncated: pages.length > MAX_TABS,
    });
  }));

  server.registerTool('browser_read_page', {
    description: '从本机 Chrome 中已登录的淘宝／天猫页面读取标题与 URL、可见正文或选中文本。',
    inputSchema: z.strictObject({ resource, tab_id: tabId.optional() }),
    outputSchema: pageResource,
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => {
    const result = await readAuthorizedPage(taobaoPageDefinition, { tabId: args.tab_id }, async (page, id) => {
      if (args.resource === 'metadata') {
        const { title, url } = metadataValue.parse(await page.evaluate(metadataExpression));
        return { resource: args.resource, tab_id: id, title: boundedTitle(title), url };
      }
      const value = text.parse(await page.evaluate(textExpression(args.resource)));
      return { resource: args.resource, tab_id: id, ...value };
    });
    return pageResource.parse({ result });
  }));
}

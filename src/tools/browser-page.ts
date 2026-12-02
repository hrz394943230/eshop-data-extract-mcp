import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { listSupportedPages, readAuthorizedPage, readTabTitle, readWithPageCookieSanitizer, type PageClassifier, type PageDefinition } from '../cdp/page-session.js';
import { visibleTextFunctions } from '../cdp/visible-text.js';
import { taobaoPageDefinition } from '../cdp/taobao-page.js';
import { wxtPageDefinition } from '../wxt/api/cdp-session.js';
import { API_BASE as WXT_ORIGIN } from '../wxt/config.js';
import { dmpPageDefinition } from '../dmp/api/cdp-session.js';
import { DMP_API_BASE } from '../dmp/config.js';
import { merchantDefinitionForOrigin, merchantPlatformForOrigin, merchantPlatforms } from '../cdp/merchant-platforms.js';
import { xhsNotePage, xhsNoteUrl } from '../cdp/xhs-note-page.js';

const MAX_TABS = 50;
const MAX_TITLE_CHARS = 512;
const MAX_URL_CHARS = 512;
const MAX_TEXT_CHARS = 12_000;
// Include the end of a Cookie value even when it straddles the public output limit.
const MAX_SOURCE_TEXT_CHARS = MAX_TEXT_CHARS + 36_000;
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
const sourceText = text.extend({ text: z.string().max(MAX_SOURCE_TEXT_CHARS) });
const pageResource = z.strictObject({
  result: z.discriminatedUnion('resource', [
    tab.extend({ resource: z.literal('metadata') }),
    text.extend({ resource: z.literal('body'), tab_id: tabId }),
    text.extend({ resource: z.literal('selection'), tab_id: tabId }),
  ]),
});

function safeUrl(value: string): string {
  const url = new URL(value);
  if (merchantDefinitionForOrigin(url.origin)) return url.origin;
  return xhsNoteUrl(url) ?? url.origin + url.pathname;
}

function boundedText(value: string, limit: number): string {
  const boundary = value.charCodeAt(limit - 1);
  return value.slice(0, boundary >= 0xd800 && boundary <= 0xdbff ? limit - 1 : limit);
}

const bodyText = `(() => {
  const body = document.body;
  if (!body) return '';
  const max = ${MAX_SOURCE_TEXT_CHARS};
  ${visibleTextFunctions}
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
    const max = ${MAX_SOURCE_TEXT_CHARS};
    if (text.length <= max) return { text, truncated: false };
    const boundary = text.charCodeAt(max - 1);
    return { text: text.slice(0, boundary >= 0xd800 && boundary <= 0xdbff ? max - 1 : max), truncated: true };
  })()`;
}

const metadataExpression = `({ title: document.title.slice(0, ${MAX_SOURCE_TEXT_CHARS}), url: location.origin + location.pathname })`;
const metadataValue = z.object({ title: z.string(), url: z.string() });

function definitionForOrigin(origin: unknown): PageDefinition {
  if (origin === WXT_ORIGIN) return wxtPageDefinition;
  if (origin === DMP_API_BASE) return dmpPageDefinition;
  return merchantDefinitionForOrigin(origin) ?? taobaoPageDefinition;
}

const listablePageDefinition: PageDefinition = {
  classify: url => definitionForOrigin(url.origin).classify(url),
  async identify(page) {
    return definitionForOrigin(await page.evaluate('location.origin')).identify(page);
  },
};
const discoverablePage: PageClassifier = { classify: url => xhsNotePage.classify(url) ?? listablePageDefinition.classify(url) };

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
    description: '列出本机 Chrome 中支持取数的消费者和商家页面。淘宝、天猫、生意参谋和万相台显示核验后的标题，其余商家后台和小红书笔记显示固定名称。',
    inputSchema: z.strictObject({}).default({}),
    outputSchema: tabList,
    annotations: { readOnlyHint: true },
  }, () => pageToolResponse(async () => {
    const pages = await listSupportedPages(discoverablePage);
    const tabs = await Promise.all(pages.slice(0, MAX_TABS).map(async page => {
      const merchant = merchantPlatformForOrigin(new URL(page.url).origin);
      return {
        tab_id: page.targetId,
        title: merchant && merchant !== 'sycm' ? merchantPlatforms[merchant].name : xhsNotePage.classify(new URL(page.url)) === 'supported' ? '小红书笔记'
          : boundedText(await readTabTitle(listablePageDefinition, page, MAX_SOURCE_TEXT_CHARS), MAX_TITLE_CHARS),
        url: safeUrl(page.url),
      };
    }));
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
      const resource = args.resource;
      const { value: snapshot, sanitizer } = await readWithPageCookieSanitizer(page, () => resource === 'metadata'
        ? page.evaluate(metadataExpression)
        : page.evaluate(textExpression(resource), 'isolated', MAX_SOURCE_TEXT_CHARS * 6 + 100));
      if (resource === 'metadata') {
        const { title, url } = metadataValue.parse(snapshot);
        return { resource, tab_id: id, title: boundedText(sanitizer.textWithJson(title), MAX_TITLE_CHARS), url };
      }
      const value = sourceText.parse(snapshot);
      const cleaned = sanitizer.textWithJson(value.text);
      return { resource, tab_id: id, text: boundedText(cleaned, MAX_TEXT_CHARS),
        truncated: value.truncated || value.text.length > MAX_TEXT_CHARS || cleaned.length > MAX_TEXT_CHARS };
    });
    return pageResource.parse({ result });
  }));
}

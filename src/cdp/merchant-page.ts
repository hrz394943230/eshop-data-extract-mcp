import { CdpPageError, verificationNoticePattern, verificationNoticeSelector, verificationSurfaceSelector } from './page-errors.js';
import type { PageDefinition, PageIdentity, PageProbe } from './page-session.js';
import type { ClippedReportText } from './report-sanitizer.js';
import { visibleTextFunctions } from './visible-text.js';

export const visibleFunctions = String.raw`
  ${visibleTextFunctions}
  function hasVisibleStyle(node) {
    if (styleFor(node).visibility !== 'visible') return false;
    for (let current = node; current; current = current.parentElement) {
      if (hidesContents(current) || current.getAttribute('aria-hidden') === 'true') return false;
    }
    return true;
  }
  function visible(node) {
    return hasVisibleStyle(node) && [...node.getClientRects()].some(rect => hasVisibleArea(rect, node));
  }
  function visibleText(node, maximum = 240, singleVisibleLine = false, preserveInlineGaps = false, ignoreElement = null) {
    if (!node || !visible(node) || hasUnmodelledClip(node)) return '';
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const rootAuxiliary = node.closest(auxiliarySelector);
    let previous;
    let text = '';
    for (let part = walker.nextNode(); part; part = walker.nextNode()) {
      if (ignoreElement?.(part.parentElement)) continue;
      if (!hasVisibleStyle(part.parentElement)) continue;
      if (part.parentElement.closest(auxiliarySelector) !== rootAuxiliary) continue;
      if (hasUnmodelledClip(part.parentElement) || hasUnmodelledTextOverflow(part.parentElement)) return '';
      const style = styleFor(part.parentElement);
      if (hidesText(style)) continue;
      range.selectNodeContents(part);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
      if (!rects.length) continue;
      const shown = rects.filter(rect => hasVisibleArea(rect, part.parentElement));
      if (!shown.length && !singleVisibleLine) continue;
      if (!rects.every(rect => hasVisibleArea(rect, part.parentElement, true))) return '';
      const lineBreak = previous && (previous.bottom <= rects[0].top || rects[0].bottom <= previous.top);
      const wraps = rects.some(rect => rect.bottom <= rects[0].top || rects[0].bottom <= rect.top);
      if (singleVisibleLine && (lineBreak || wraps)) return '';
      const gap = previous ? rects[0].left - previous.right : 0;
      if (singleVisibleLine && preserveInlineGaps && gap < -0.05) return '';
      const inlineGap = preserveInlineGaps && previous && (gap > 0.05 || previous.left - rects[0].right > 0.05);
      text = (text + (lineBreak || inlineGap ? ' ' : '') + part.data).replace(/\s+/g, ' ').trimStart();
      previous = rects[rects.length - 1];
      if (text.trimEnd().length > maximum) break;
    }
    return clean(text, maximum + 1);
  }
  function clean(value, length = 240) {
    return (value || '').replace(/\s+/g, ' ').trim().slice(0, length);
  }
  const auxiliarySelector = 'aside,[role="complementary"]';
  const reportOverlaySelector = auxiliarySelector + ',nav,dialog,[role="navigation"],[role="dialog"],[role="alertdialog"],[role="tooltip"],[aria-modal="true"]';
  const paginationLabel = /^(?:分页|分页导航|pagination)$/i;
  function isReportPager(node) {
    const navigation = node.closest('nav[aria-controls],[role="navigation"][aria-controls]');
    return !!navigation && paginationLabel.test(clean(navigation.getAttribute('aria-label')));
  }
  const reportSectionSelector = 'section,[role="region"]';
  const reportTableSelector = 'table,[role="table"],[role="grid"]';
  const reportHeadingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const nestedReportContent = reportSectionSelector + ',' + reportTableSelector + ',' + auxiliarySelector;
  const visibleReportLabels = 'div,p,span,label,dt,[role="term"]';
  function normalizeReportLabel(display) {
    return display.replace(/\s+/g,'').replace(/[（(](?:元|件|个)[）)]$/,'').toLowerCase();
  }
  function readVisibleReportLabels(container, selector, labels, {excluded, owns, scope = false}) {
    const declared = new Map();
    for (const field of container.querySelectorAll(selector)) {
      const nested = field.closest(nestedReportContent);
      if (nested && nested !== container && container.contains(nested)) continue;
      if (!visible(field) || field.closest(excluded) || field.querySelector(nestedReportContent)) continue;
      if (!scope && field.querySelector('button,[role="button"],input,select,textarea')) continue;
      if (field.matches('div') && field.querySelector(':scope > :is(' + visibleReportLabels + ',dl)')) continue;
      const display = visibleText(field,80,true,true) || (scope ? visibleText(field,80) : '');
      const pair = /^([^:：]+)\s*[:：]\s*(.*)$/.exec(display);
      const key = labels.get(normalizeReportLabel(pair?.[1] ?? display));
      if (!key || (owns && !owns(field))) continue;
      const adjacent = field.nextElementSibling;
      const valueTypes = 'span,a[href],dd,[role="definition"]' + (scope ? ',button,[role="button"]' : '');
      const value = pair?.[2] || (adjacent?.matches(valueTypes) && !adjacent.closest(excluded) &&
        (!owns || owns(adjacent)) ? visibleText(adjacent,50,true,true) : '');
      if (!declared.has(key)) declared.set(key,new Set());
      declared.get(key).add(value);
    }
    return declared;
  }
  function visibleReportHeadingEntries(region, selector, sectionSelector = reportSectionSelector, excluded = auxiliarySelector) {
    if (!region) return [];
    return [...region.querySelectorAll(selector)].filter(node => node.closest(sectionSelector) === region &&
      !node.closest(reportTableSelector) && !node.closest(excluded) && visible(node))
      .map(node => ({ node, title: hasUnmodelledClip(node) ? '' : visibleText(node) }));
  }
  function visibleReportHeadings(region, selector, excluded = auxiliarySelector) {
    return visibleReportHeadingEntries(region, selector, reportSectionSelector, excluded).map(entry => entry.title).filter(Boolean);
  }
  function hasOneReportTitle(region, title, excluded = auxiliarySelector) {
    return visibleReportHeadings(region, reportHeadingSelector, excluded).every(heading => heading === title);
  }
  const attributeIds = (node, attribute) => (node.getAttribute(attribute) ?? '').trim().split(/\s+/).filter(Boolean);
  function uniqueId(id) {
    const elements = document.querySelectorAll('#' + CSS.escape(id));
    return elements.length === 1 ? elements[0] : null;
  }
  function activeReportPanels(region, tabs) {
    const selector = '[role="tabpanel"]';
    const result = [];
    for (let panel = region.closest(selector); panel; panel = panel.parentElement?.closest(selector)) {
      const labels = attributeIds(panel, 'aria-labelledby');
      const owners = tabs.filter(tab => labels.includes(tab.id) || attributeIds(tab, 'aria-controls').includes(panel.id));
      if (owners.length > 1) return null;
      if (!owners.length) {
        if (labels.some(id => !panel.contains(uniqueId(id)))) return null;
        result.push({ panel, tab: null });
        continue;
      }
      const [tab] = owners;
      const targets = attributeIds(tab, 'aria-controls');
      const tabList = tab.closest('[role="tablist"]');
      if (labels.length && (!labels.includes(tab.id) || uniqueId(tab.id) !== tab ||
          labels.some(id => id !== tab.id && !panel.contains(uniqueId(id))))) return null;
      if (!tabList || !visible(tab) || tab.getAttribute('aria-selected') !== 'true' ||
          tabs.some(other => other !== tab && other.closest('[role="tablist"]') === tabList &&
            visible(other) && other.getAttribute('aria-selected') === 'true') ||
          (targets.length && (targets.length !== 1 || targets[0] !== panel.id || uniqueId(panel.id) !== panel))) return null;
      result.push({ panel, tab });
    }
    return result;
  }
  function reportOwnership(region, table = null, relatedIds = [], ignoreControl = null) {
    const eligibleIds = new Set([region.id, table?.id, ...relatedIds].filter(id => id && document.querySelectorAll('#' + CSS.escape(id)).length === 1));
    function targetsReport(node) {
      const ids = node.getAttribute('aria-controls').trim().split(/\s+/);
      return ids.every(id => eligibleIds.has(id));
    }
    return function belongsToReport(node) {
      for (let current = node; current; current = current.parentElement) {
        if (current.hasAttribute('aria-controls') && !targetsReport(current)) return false;
      }
      return [...node.querySelectorAll('[aria-controls]')].every(control => ignoreControl?.(control) || targetsReport(control));
    };
  }
  function noData(text) {
    return /^(暂无数据|没有数据|无数据)[。！]?$/.test(text);
  }
  function showsReportLoading(node) {
    return node.getAttribute('aria-busy') === 'true' ||
      /^(?:(?:正在)?加载(?:中)?|loading)[.…\s]*$/i.test(visibleText(node));
  }
  function hasReportEmptyState(region, { insideHeading = () => true, sectionSelector = reportSectionSelector, excluded = auxiliarySelector } = {}) {
    const belongsToReport = reportOwnership(region);
    const nestedContent = sectionSelector + ',' + reportTableSelector + ',' + excluded;
    return [...region.querySelectorAll('[role="status"]')].some(node =>
      node.closest(sectionSelector) === region && !node.closest(reportTableSelector) &&
      !node.closest(excluded) && !node.querySelector(nestedContent) &&
      insideHeading(node) && noData(visibleText(node)) && belongsToReport(node));
  }
  function readPairedValues(region, labels, {
    table = null, scopeLabels = labels, observeValue = null, insideHeading = () => true,
    sectionSelector = reportSectionSelector, preserveInlineGaps = false, excluded = auxiliarySelector,
  } = {}) {
    const belongsToReport = reportOwnership(region, table);
    const nestedContent = sectionSelector + ',' + reportTableSelector + ',' + excluded;
    const values = Object.create(null);
    const seen = new Set();
    const duplicates = new Set();
    for (const term of region.querySelectorAll('dt,[role="term"]')) {
      const definition = term.nextElementSibling;
      if (term.closest(sectionSelector) !== region || term.closest(reportTableSelector) || term.closest(excluded) ||
          !definition?.matches('dd,[role="definition"]') || definition.closest(sectionSelector) !== region ||
          definition.closest(reportTableSelector) || definition.closest(excluded) ||
          term.querySelector(nestedContent) || definition.querySelector(nestedContent) ||
          !insideHeading(term) || !insideHeading(definition) || !belongsToReport(term) || !belongsToReport(definition)) continue;
      const name = visibleText(term, 48);
      if (!labels.has(name) || (duplicates.has(name) && !observeValue)) continue;
      const readable = visible(definition) && !hasUnmodelledClip(definition);
      if (!readable && !scopeLabels.has(name)) continue;
      const value = readable ? visibleText(definition, 48, true, preserveInlineGaps) : '';
      if (observeValue) observeValue(value.length <= 48 ? value : '');
      if (duplicates.has(name)) continue;
      if (seen.has(name)) {
        delete values[name];
        duplicates.add(name);
        continue;
      }
      seen.add(name);
      if (value.length <= 48) values[name] = value;
      else if (scopeLabels.has(name)) values[name] = '';
    }
    return { values, duplicates };
  }
`;

const identityFunction = String.raw`function visibleMerchantAccessNotice() {
  let permissionDenied = false;
  for (const alert of document.querySelectorAll(${JSON.stringify(verificationNoticeSelector)})) {
    if (!visible(alert)) continue;
    if (alert.matches(${JSON.stringify(verificationSurfaceSelector)})) return 'verification';
    const message = visibleText(alert);
    if (${verificationNoticePattern}.test(message) || ${verificationNoticePattern}.test(alert.getAttribute('aria-label') ?? '')) return 'verification';
    if (/^(?:您没有访问权限|当前账号无权限|当前账户无权限|权限不足|暂无访问权限)(?:[，。！：: ]|$)/.test(message)) permissionDenied = true;
  }
  if ([...document.querySelectorAll('input[type="password"]')].some(visible)) return 'login';
  if (permissionDenied) return 'permission';
  return null;
}
function identifyMerchant(requireCurrentStore = false, includeMallId = false, ignoreReportPanels = false, accountHeaderOnly = false,
  shellOnly = accountHeaderOnly) {
  const state = visibleMerchantAccessNotice();
  if (state) return { state };
  const reportPanels = 'main,[role="main"],section,article,[role="region"],aside,[role="complementary"],dialog,[role="dialog"],[role="tabpanel"],' +
    reportTableSelector;
  const roots = [...document.querySelectorAll('header, nav, [role="banner"], [role="navigation"]')].filter(root =>
    !shellOnly || (root.matches('header,[role="banner"]') && !root.closest(reportPanels)));
  function findIds(attributes, requireCurrent = false, accountId = null) {
    const ids = new Set();
    const selectedIds = new Set();
    const selector = attributes.map(attribute => '[' + attribute + ']').join(',');
    for (const root of roots) {
      const candidates = [...root.querySelectorAll(selector)];
      if (root.matches(selector)) candidates.push(root);
      for (const node of candidates) {
        if (!visible(node) || isReportPager(node) || (ignoreReportPanels && node.closest('[role="tabpanel"]')) ||
            (shellOnly && node.closest(reportPanels))) continue;
        if (accountId && (node.getAttribute('data-account-id') ?? node.getAttribute('data-merchant-id'))?.trim() !== accountId) continue;
        if (requireCurrent && (node.closest(auxiliarySelector) || hasUnmodelledClip(node) ||
            ![...node.getClientRects()].some(rect => hasVisibleArea(rect, node, true)))) continue;
        const ariaCurrent = node.getAttribute('aria-current');
        const dataCurrent = node.getAttribute('data-current');
        const current = ariaCurrent === 'true' || dataCurrent === 'true';
        if (ariaCurrent === 'false' || dataCurrent === 'false' ||
            (!current && (requireCurrent || node.matches('a[href],button,[role="button"],[role="option"],[role="menuitem"]')))) continue;
        for (const attribute of attributes) {
          const raw = (node.getAttribute(attribute) || '').trim();
          if (!/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u.test(raw)) continue;
          if (['data-shop-id', 'data-store-id', 'data-mall-id'].includes(attribute) && /^(?:0+|null|undefined|nan)$/i.test(raw)) continue;
          ids.add(raw);
          if (current) selectedIds.add(raw);
        }
      }
    }
    return selectedIds.size ? selectedIds : ids;
  }
  const explicitAccounts = findIds(['data-account-id']);
  const accounts = explicitAccounts.size ? explicitAccounts : findIds(['data-merchant-id']);
  const storeAttributes = includeMallId ? ['data-shop-id', 'data-store-id', 'data-mall-id'] : ['data-shop-id', 'data-store-id'];
  const stores = accountHeaderOnly && accounts.size !== 1 ? new Set() :
    findIds(storeAttributes, requireCurrentStore, accountHeaderOnly ? [...accounts][0] : null);
  if (requireCurrentStore && shellOnly && accounts.size === 0 && stores.size === 0 &&
      location.origin === 'https://sycm.taobao.com') {
    const appoint = window.globalSycm?.Appoint;
    const meta = window.metaCacheData;
    const exactId = value => {
      if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
      const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
      return /^[1-9]\d{0,31}$/.test(id) ? id : null;
    };
    try {
      const accountId = appoint?.loginUserName;
      const storeId = exactId(appoint?.runAsShopId);
      const loginId = exactId(appoint?.loginUserId);
      const actingSeller = exactId(appoint?.runAsUserId);
      const title = appoint?.runAsShopTitle;
      const switches = [...document.querySelectorAll(
        '.ebase-frame-header-inner-v2 .ebase-frame-header-headerShopSelect > a',
      )].filter(visible);
      const matchingTitles = switches[0] ? [...switches[0].querySelectorAll(':scope > span')]
        .filter(span => visible(span) && span.childElementCount === 0 && clean(span.textContent) === clean(title)) : [];
      if (typeof accountId === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u.test(accountId) &&
          storeId && loginId && actingSeller && loginId === exactId(meta?.loginUserId) && actingSeller === exactId(meta?.runAsUserId) &&
          typeof title === 'string' && title.trim() && switches.length === 1 &&
          matchingTitles.length === 1) return { state: 'ok', accountId, storeId };
    } catch { return { state: 'unverified' }; }
  }
  if (!accounts.size && stores.size <= 1 && !requireCurrentStore) return { state: 'missing', storeId: [...stores][0] };
  if (accounts.size !== 1 || stores.size > 1 || (requireCurrentStore && stores.size !== 1)) return { state: 'unverified' };
  return { state: 'ok', accountId: [...accounts][0], storeId: [...stores][0] };
}`;

function assertMerchantState(state: string | undefined): void {
  if (state === 'ok') return;
  if (state === 'login') throw new CdpPageError('AUTH_EXPIRED');
  if (state === 'permission') throw new CdpPageError('PERMISSION_DENIED');
  if (state === 'verification') throw new CdpPageError('PLATFORM_VERIFICATION');
  throw new CdpPageError('AUTH_UNVERIFIED');
}

export function merchantDomIdentityExpression(requireCurrentStore = false, accountHeaderOnly = false, shellOnly = accountHeaderOnly): string {
  return `(() => {
    ${visibleFunctions}
    ${identityFunction}
    return identifyMerchant(${JSON.stringify(requireCurrentStore)}, ${JSON.stringify(accountHeaderOnly)}, false,
      ${JSON.stringify(accountHeaderOnly)}, ${JSON.stringify(shellOnly)});
  })()`;
}

export async function inspectMerchantDomIdentity(page: PageProbe, requireCurrentStore = false, accountHeaderOnly = false,
  shellOnly = accountHeaderOnly): Promise<PageIdentity | undefined> {
  const answer = await page.evaluate(merchantDomIdentityExpression(requireCurrentStore, accountHeaderOnly, shellOnly),
    requireCurrentStore && shellOnly ? 'main' : 'isolated') as
    { state?: string; accountId?: string; storeId?: string } | undefined;
  if (answer?.state === 'missing') return undefined;
  assertMerchantState(answer?.state);
  if (!answer?.accountId) throw new CdpPageError('AUTH_UNVERIFIED');
  return { accountId: answer.accountId, storeId: answer.storeId };
}

export function merchantPageDefinition(
  origins: readonly string[], verifySession?: PageDefinition['identify'], requireCurrentStore = false, shellOnly = false,
): PageDefinition {
  const allowedOrigins = new Set(origins);
  return {
    classify(url) {
      if (!allowedOrigins.has(url.origin) || url.username || url.password) return;
      const path = url.pathname + url.hash.split('?')[0];
      if (/(?:^|[\/#])(?:login|signin|passport)(?:[/.#]|$)/i.test(path)) return 'login';
      if (/(?:^|[\/#])(?:captcha|verify|_____tmd_____)(?:[/.#]|$)/i.test(path)) return 'verification';
      return 'supported';
    },
    async identify(page) {
      const identity = await inspectMerchantDomIdentity(page, requireCurrentStore, false, shellOnly);
      if (!identity || !verifySession) throw new CdpPageError('AUTH_UNVERIFIED');
      const verified = await verifySession(page);
      if (verified.accountId !== identity.accountId) throw new CdpPageError('IDENTITY_MISMATCH');
      return identity;
    },
  };
}

export interface MerchantReportSnapshot {
  status: 'results' | 'empty' | 'unrecognized';
  report_title: string | null;
  columns: string[];
  rows: string[][];
  truncated: boolean;
  pagination: { page: number | null; has_next: boolean | null } | null;
  context?: Record<string, string>;
  clippedText?: ClippedReportText[];
}

const supportedColumns = [
  '来源', '流量来源', '渠道', '日期', '访客数', '访问次数', '浏览量', '曝光量', '点击量', '点击率',
  '商品', '商品ID', '商品名称', '排名', '成交金额', '成交单量', '支付金额', '支付订单数', '转化率',
  '加购人数', '退款金额', '库存', '可售库存', 'SKU', 'SKU ID', '花费', '消耗', '推广计划', '计划名称',
  '素材名称', '展现量', '笔记标题', '点赞数', '收藏数', '评论数', '关键词', '搜索热度', '消费者人数',
];
export const reportStoreAttributes = ['data-shop-id', 'data-store-id', 'data-mall-id'];
export const explicitReportStoreAttributes = ['data-report-shop-id', 'data-owner-shop-id'];
const reportStoreLabels = ['店铺ID', '店铺 ID', '店铺编号'];

async function evaluateMerchantContent<T extends object>(
  page: PageProbe, identity: PageIdentity, requireCurrentStore: boolean, read: string, maxResultChars?: number,
  platformVerifiedStore = false, ignoreReportPanels = false, accountHeaderOnly = false, shellOnly = accountHeaderOnly,
  platformVerifiedAccount = false,
): Promise<T> {
  const expression = String.raw`(() => {
    ${visibleFunctions}
    ${identityFunction}
    const identity = ${JSON.stringify(identity)};
    const verifiedStore = ${JSON.stringify(platformVerifiedStore)} && !!identity.storeId;
    const verifiedIdentity = verifiedStore || (${JSON.stringify(platformVerifiedAccount)} && !!identity.accountId);
    const actual = identifyMerchant(${JSON.stringify(requireCurrentStore)}, verifiedIdentity || ${JSON.stringify(accountHeaderOnly)},
      ${JSON.stringify(ignoreReportPanels)},${JSON.stringify(accountHeaderOnly)},${JSON.stringify(shellOnly)});
    if (actual.state === 'ok') {
      if (actual.accountId !== identity.accountId || ((actual.storeId !== undefined || !verifiedStore) && actual.storeId !== identity.storeId)) {
        return { changed: true };
      }
    } else if (actual.state === 'missing' && verifiedIdentity) {
      if (actual.storeId !== undefined && actual.storeId !== identity.storeId) return { changed: true };
    } else if (!(actual.state === 'missing' && identity.brandId && !identity.storeId)) {
      return { authState: actual.state };
    }
    ${read}
  })()`;
  const result = await page.evaluate(expression, requireCurrentStore && shellOnly ? 'main' : 'isolated', maxResultChars) as
    T | { status: 'ambiguous' } | { changed: true } | { authState: string };
  if (!result || typeof result !== 'object') throw new CdpPageError('PAGE_READ_FAILED');
  if ('changed' in result) throw new CdpPageError('IDENTITY_MISMATCH');
  if ('authState' in result) {
    assertMerchantState(result.authState);
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  if ('status' in result && result.status === 'ambiguous') throw new CdpPageError('REPORT_REQUIRED');
  return result as T;
}

export async function assertPlatformVerifiedMerchantDom(page: PageProbe, identity: PageIdentity, ignoreReportPanels = false): Promise<void> {
  await evaluateMerchantContent(page, identity, false, 'return {};', undefined, true, ignoreReportPanels);
}

export async function assertMerchantPageAccessNotice(page: PageProbe): Promise<void> {
  const state = await page.evaluate(`(() => {
    ${visibleFunctions}
    ${identityFunction}
    return visibleMerchantAccessNotice();
  })()`);
  if (state !== null) assertMerchantState(typeof state === 'string' ? state : undefined);
}

export function readPlatformVerifiedMerchantContent<T extends object>(
  page: PageProbe, identity: PageIdentity, read: string, maxResultChars?: number, ignoreReportPanels = false,
): Promise<T> {
  return evaluateMerchantContent(page, identity, false, read, maxResultChars, true, ignoreReportPanels);
}

export async function readMerchantReport(
  page: PageProbe, identity: PageIdentity, reportTitles: readonly string[], title: string | undefined, maxRows: number,
  requireCurrentStore = false,
  details: {
    columns: readonly string[];
    includeDefaultColumns?: boolean;
    ownershipTitles?: readonly string[];
    contextLabels: readonly string[];
    strictContext?: boolean;
    platformVerifiedStore?: boolean;
    platformVerifiedBusiness?: boolean;
    platformVerifiedIdentity?: boolean;
    shellOnly?: boolean;
    checkDeclaredStore?: boolean;
    checkDeclaredBusiness?: boolean;
    checkReportBrand?: boolean;
    auditClippedText?: boolean;
    declaredReportAccountAttributes?: readonly string[];
    reportAccountAttribute?: string;
    entityStoreReports?: readonly string[];
    columnsByReport?: Readonly<Record<string, readonly string[]>>;
  } = { columns: [], contextLabels: [] },
): Promise<MerchantReportSnapshot> {
  return evaluateMerchantContent(page, identity, requireCurrentStore, String.raw`
    const expected = ${JSON.stringify(title ?? null)};
    const maxRows = ${JSON.stringify(maxRows)};
    const reportTitles = new Set(${JSON.stringify(reportTitles)});
    const supportedColumns = new Set(${JSON.stringify(details.includeDefaultColumns === false
      ? details.columns : [...supportedColumns, ...details.columns])});
    const columnsByReport = new Map(Object.entries(${JSON.stringify(details.columnsByReport ?? {})}));
    const contextLabels = new Set(${JSON.stringify(details.contextLabels)});
    const ownershipTitles = new Set(${JSON.stringify(details.ownershipTitles ?? [])});
    const strictOwnership = ownershipTitles.size > 0;
    const strictContext = strictOwnership || ${JSON.stringify(details.strictContext ?? details.contextLabels.length > 0)};
    const strictReport = strictOwnership || ${JSON.stringify(details.strictContext === true)};
    const verifiedBusiness = ${JSON.stringify(details.platformVerifiedBusiness ?? false)} && !!identity.businessId;
    const declaredBusiness = ${JSON.stringify(details.checkDeclaredBusiness ?? false)};
    const declaredAccountAttributes = ${JSON.stringify(details.declaredReportAccountAttributes ?? [])};
    const accountAttribute = ${JSON.stringify(details.reportAccountAttribute ?? null)};
    const requireStoreScope = (${JSON.stringify(details.platformVerifiedStore ?? false)} && !!identity.storeId) || verifiedBusiness;
    const checkBrand = ${JSON.stringify(details.checkReportBrand ?? false)};
    const auditClippedText = ${JSON.stringify(details.auditClippedText ?? details.checkReportBrand ?? false)};
    const requireBrandScope = checkBrand && !!identity.brandId;
    const requireReportScope = requireStoreScope || requireBrandScope || accountAttribute !== null;
    const checkDeclaredStore = ${JSON.stringify(details.checkDeclaredStore ?? false)} || accountAttribute !== null;
    const checkDeclaredScope = checkDeclaredStore || checkBrand || declaredBusiness || declaredAccountAttributes.length > 0;
    const checkReportScope = requireReportScope || checkDeclaredScope;
    const entityStoreReports = new Set(${JSON.stringify(details.entityStoreReports ?? [])});
    const reportExcluded = checkDeclaredScope ? reportOverlaySelector : auxiliarySelector;
    const ignoreOverlayText = checkDeclaredScope ? element => Boolean(element.closest(reportExcluded)) : null;
    const attributes = new Map();
    const scopeLabels = new Map();
    if (requireStoreScope || checkDeclaredStore) {
      for (const name of ${JSON.stringify(reportStoreAttributes)}) attributes.set(name,identity.storeId);
      for (const name of ${JSON.stringify(reportStoreLabels)}) scopeLabels.set(name,identity.storeId);
    }
    const brandAttributes = ['data-brand-id','data-report-brand-id','data-owner-brand-id'];
    const brandLabels = ['品牌ID','品牌 ID','品牌编号'];
    if (checkBrand) {
      for (const name of brandAttributes) attributes.set(name,identity.brandId);
      for (const name of brandLabels) scopeLabels.set(name,identity.brandId);
    }
    const explicitStoreAttributes = ${JSON.stringify(explicitReportStoreAttributes)};
    if (checkDeclaredStore) for (const name of explicitStoreAttributes) attributes.set(name,identity.storeId);
    if (accountAttribute) attributes.set(accountAttribute,identity.accountId);
    for (const name of declaredAccountAttributes) attributes.set(name,identity.accountId);
    if (verifiedBusiness || declaredBusiness) {
      for (const name of ['data-belong-biz-id','data-vender-id','data-business-id']) attributes.set(name,identity.businessId);
      scopeLabels.set('业务主体编号',identity.businessId);
    }
    const scopeLabelNames = new Map([...scopeLabels.keys()].map(name => [normalizeReportLabel(name), name]));
    const scopeSelector = [...attributes.keys()].map(attribute => '[' + attribute + ']').join(',');
    const claimsOf = (node, names = [...attributes.keys()]) => names.filter(name => node.hasAttribute(name))
      .map(name => [node.getAttribute(name).trim(),attributes.get(name),name]);
    const conflictsWithScope = ([value,expected]) => value && expected && value !== expected;
    const missingScope = ([value,expected]) => !value || !expected;
    function reportStore(table, region, ownsRegion = true) {
      if (!checkReportScope) return 'matched';
      function claimsAt(node) {
        if (!node) return { claims:[], ambiguous:false };
        const claims = claimsOf(node);
        let ambiguous = false;
        const isSection = node.matches(sectionSelector);
        if (isSection) {
          for (const [label,expected] of scopeLabels) {
            const allowed = new Set([label]);
            const { duplicates } = readPairedValues(node, allowed, { table, excluded: reportExcluded,
              observeValue: value => claims.push([value, expected, label]) });
            if (duplicates.size) ambiguous = true;
          }
        }
        if (checkDeclaredScope && !node.matches(tableSelector)) {
          const belongs = reportOwnership(node, table);
          const scopeRegions = sectionSelector + ',[role="tabpanel"]';
          const owns = field => field.closest(scopeRegions) === node.closest(scopeRegions) &&
            (node.matches(scopeRegions) || field.parentElement === node ||
              (field.parentElement?.parentElement === node && field.parentElement.matches('dl'))) &&
            !field.closest(tableSelector) && belongs(field);
          const declared = readVisibleReportLabels(node, visibleReportLabels, scopeLabelNames, { excluded: reportExcluded,
            owns, scope: true });
          for (const [name,values] of declared) for (const value of values) claims.push([value,scopeLabels.get(name),name]);
          for (const marker of node.querySelectorAll(scopeSelector)) {
            if (!marker.closest(reportExcluded) && visible(marker) && owns(marker)) claims.push(...claimsOf(marker));
          }
        }
        return { claims, ambiguous };
      }
      const tableClaims = claimsAt(table);
      const regionClaims = claimsAt(region);
      const scopes = [tableClaims, regionClaims];
      for (let node = (table ?? region).parentElement; node; node = node.parentElement) {
        if (node === region) continue;
        if (root.contains(node)) scopes.push(claimsAt(node));
        else if (verifiedBusiness) scopes.push({claims:claimsOf(node),ambiguous:false});
        else break;
      }
      if (checkDeclaredScope) {
        for (const { tab } of activeReportPanels(table ?? region, tabs) ?? []) {
          if (tab) scopes.push({ claims: claimsOf(tab), ambiguous: false });
        }
      }
      const declared = scopes.flatMap(scope => scope.claims);
      if (declared.some(conflictsWithScope)) return 'mismatch';
      if (scopes.some(scope => scope.ambiguous) || declared.some(missingScope)) return 'unknown';
      // Ancestors and shared regions can expose conflicts. Positive evidence belongs to the selected report.
      const ownedClaims = [...tableClaims.claims, ...(ownsRegion ? regionClaims.claims : [])];
      if (accountAttribute && !ownedClaims.some(([, , name]) => name === accountAttribute)) return 'unknown';
      if (requireBrandScope && !ownedClaims.some(([, , name]) => brandAttributes.includes(name) || brandLabels.includes(name))) return 'unknown';
      return !requireStoreScope || ownedClaims.some(([, , name]) => !accountAttribute || name !== accountAttribute) ? 'matched' : 'unknown';
    }
    function scopeContext(region, table = null) {
      if (!contextLabels.size) return {};
      if (!region || roots.length !== 1) return { context: {} };
      const { values, duplicates } = readPairedValues(region, contextLabels, { table, excluded: reportExcluded });
      return { context: duplicates.size ? {} : values };
    }
    const empty = (status, reportTitle = null, region = null) => ({
      status, report_title: reportTitle, columns: [], rows: [], truncated: false, pagination: null,
      ...scopeContext(region),
    });
    const visibleReportNode = node => visible(node) && !hasUnmodelledClip(node);
    const roots = [...document.querySelectorAll('main,[role="main"]')].filter(visibleReportNode);
    const root = roots[0];
    if (!root || (strictContext && roots.length !== 1)) return empty('unrecognized');
    function reportSection(node) {
      const section = node?.closest(reportSectionSelector) ?? null;
      return requireReportScope && section && !root.contains(section) ? null : section;
    }
    const declaredTitles = node => {
      const labelId = node.getAttribute('aria-labelledby');
      const caption = visibleText(node.caption, 240, false, false, ignoreOverlayText);
      const ariaLabel = clean(node.getAttribute('aria-label'));
      let label = document.getElementById(labelId || '');
      if (strictReport && labelId !== null) {
        const id = labelId.trim();
        if (!id || /\s/.test(id)) return null;
        const matches = document.querySelectorAll('#' + CSS.escape(id));
        if (matches.length !== 1) return null;
        label = matches[0];
        if ((strictOwnership || requireReportScope) && (!root.contains(label) || (label.closest(reportTableSelector) && label !== node.caption) ||
            reportSection(label) !== reportSection(node))) return null;
      }
      if (checkDeclaredScope && label?.closest(reportExcluded)) return null;
      const labelText = label?.closest(reportExcluded) ? '' : visibleText(label, 240, false, false, ignoreOverlayText);
      const titles = [caption, ariaLabel, labelText].filter(Boolean);
      if (strictReport && ((labelId !== null && !labelText) || new Set(titles).size > 1)) return null;
      return titles;
    };
    const titleFor = node => {
      const titles = declaredTitles(node);
      if (!titles) return '';
      const section = reportSection(node);
      const title = titles[0] || sectionHeading(section);
      if (strictOwnership && title) {
        if (!hasOneReportTitle(section, title, reportExcluded)) return '';
        for (let region = section; region && root.contains(region); region = region.parentElement?.closest(sectionSelector)) {
          const regionTitles = declaredTitles(region);
          if (!regionTitles || [...regionTitles, ...visibleReportHeadings(region, reportHeadingSelector, reportExcluded)]
            .some(name => name !== title && ownershipTitles.has(name))) return '';
        }
      }
      return title;
    };
    const matchesTitle = value => reportTitles.has(value) && (!expected || value === expected);
    const tableSelector = reportTableSelector;
    const sectionSelector = reportSectionSelector;
    const tabs = checkDeclaredScope ? [...document.querySelectorAll('[role="tab"]')] : [];
    const inOpenReport = node => !checkDeclaredScope || (!node.closest('[aria-expanded="false"],details:not([open])') &&
      activeReportPanels(node, tabs) !== null);
    const tableHeadingSelector = 'h1,h2,h3,[role="heading"]';
    function sectionHeading(section) {
      const heading = visibleReportHeadings(section, tableHeadingSelector, reportExcluded)[0] ?? '';
      return strictReport && !hasOneReportTitle(section, heading, reportExcluded) ? '' : heading;
    }
    function reportIsLoading(region, table = null, linkedStatusOnly = false) {
      if (region.closest('[aria-busy="true"]') || table?.closest('[aria-busy="true"]')) return true;
      const targets = [table?.id, region.id].filter(Boolean);
      const belongs = reportOwnership(region, table);
      const busyRows = 'tbody[aria-busy="true"],[role="rowgroup"][aria-busy="true"]';
      if (table && [...table.querySelectorAll(busyRows)].some(group =>
        group.closest(tableSelector) === table && hasVisibleStyle(group) && belongs(group))) return true;
      return [...region.querySelectorAll('[role="status"]')].some(status => {
        const ownerTable = status.closest(tableSelector);
        const controls = status.getAttribute('aria-controls')?.trim();
        const explicitlyTargetsReport = controls && controls.split(/\s+/).every(id => targets.includes(id));
        return ((table && ownerTable === table) || (ownerTable === null && status.closest(sectionSelector) === region &&
          (!linkedStatusOnly || explicitlyTargetsReport))) &&
          !status.closest(reportExcluded) && visibleReportNode(status) && belongs(status) && showsReportLoading(status);
      });
    }
    function linkedReportIsLoading(table, section) {
      const ids = [];
      for (let node = table ?? section; node && root.contains(node); node = node.parentElement) {
        if (node.id) ids.push(node.id);
      }
      const belongs = reportOwnership(root, table, ids);
      return [...document.querySelectorAll('[role="status"][aria-controls],[aria-busy="true"][aria-controls]')].some(status => {
        const ownerTable = status.closest(tableSelector);
        return (!ownerTable || ownerTable === table) && !status.closest(reportExcluded) && inOpenReport(status) &&
          visibleReportNode(status) && belongs(status) && showsReportLoading(status);
      });
    }
    const candidates = [...root.querySelectorAll(tableSelector)].filter(table =>
      visibleReportNode(table) && !table.parentElement.closest(tableSelector) && !table.closest(reportExcluded) && inOpenReport(table));
    const selected = candidates.map(table => ({ table, title: titleFor(table) })).filter(entry => matchesTitle(entry.title));
    const emptyCandidates = strictContext || !selected.length ? [...root.querySelectorAll(sectionSelector)].filter(section => {
      const regionTitle = titleFor(section);
      return visibleReportNode(section) && !section.closest(reportExcluded) && matchesTitle(regionTitle) && inOpenReport(section) &&
        (!strictContext || (strictReport ? hasOneReportTitle(section, regionTitle) :
          visibleReportHeadings(section, tableHeadingSelector, reportExcluded).every(heading => heading === regionTitle))) &&
        (!strictReport || !candidates.some(table => table.closest(sectionSelector) === section)) &&
        !selected.some(entry => entry.title === regionTitle && entry.table.closest(sectionSelector) === section) &&
        hasReportEmptyState(section, { excluded: reportExcluded });
    }) : [];
    const emptySections = strictReport || checkDeclaredScope ? emptyCandidates.filter(section => !reportIsLoading(section) &&
      !linkedReportIsLoading(null, section)) : emptyCandidates;
    if (selected.length + emptySections.length > 1) return { status: 'ambiguous' };
    if (!selected.length) {
      const section = emptySections[0];
      if (!section && checkReportScope && emptyCandidates.length === 1 && reportStore(null, emptyCandidates[0]) === 'mismatch') {
        return { changed:true };
      }
      if (section) {
        const store = reportStore(null, section);
        if (store === 'mismatch') return { changed:true };
        if (store !== 'matched') return empty('unrecognized', titleFor(section));
      }
      const sectionOwnsNoTables = section && !candidates.some(table => table.closest(sectionSelector) === section);
      return section ? empty('empty', titleFor(section), sectionOwnsNoTables && hasOneReportTitle(section, titleFor(section), reportExcluded) ? section : null)
        : empty('unrecognized');
    }
    function readPagination(table) {
      const section = reportSection(table);
      const reportId = table.id;
      if (!section || !reportId || document.querySelectorAll('#' + CSS.escape(reportId)).length !== 1) return null;
      const belongsToReport = reportOwnership(section, table);
      const navigationSelector = 'nav,[role="navigation"]';
      function targetsReport(node) {
        const ids = node.getAttribute('aria-controls')?.trim().split(/\s+/);
        return ids?.every(id => id === reportId) === true;
      }
      function confirmsOwner(node) {
        for (let ancestor = node; ancestor !== section; ancestor = ancestor.parentElement) {
          if (ancestor.hasAttribute('aria-controls') && !targetsReport(ancestor)) return false;
        }
        return true;
      }
      function canReadControl(node) {
        return hasVisibleStyle(node) && !hasUnmodelledClip(node) &&
          [...node.getClientRects()].some(rect => hasVisibleArea(rect, node, true));
      }
      const controls = [...section.querySelectorAll(navigationSelector)].filter(control =>
        control.closest(sectionSelector) === section && !control.parentElement.closest(reportExcluded) &&
        !control.closest(tableSelector) && canReadControl(control) && targetsReport(control) && confirmsOwner(control) &&
        (!strictOwnership || belongsToReport(control)) && isReportPager(control));
      const pages = new Set();
      const nextValues = new Set();
      let nextConflict = false;
      let unknownScope = false;
      for (const control of controls) {
        const belongsToControl = node => node.closest(navigationSelector) === control &&
          node.closest(sectionSelector) === section && !node.parentElement.closest(auxiliarySelector) &&
          (!checkDeclaredScope || node.closest(reportExcluded) === control) &&
          !node.closest(tableSelector) && canReadControl(node) && confirmsOwner(node);
        if (checkReportScope) {
          const claims = [];
          for (let node = control; node !== section; node = node.parentElement) claims.push(...claimsOf(node));
          for (const node of control.querySelectorAll(scopeSelector)) {
            if (belongsToControl(node)) claims.push(...claimsOf(node));
          }
          const excluded = auxiliarySelector + ',dialog,[role="dialog"],[role="alertdialog"],[role="tooltip"],[aria-modal="true"]';
          const labels = readVisibleReportLabels(control,visibleReportLabels,scopeLabelNames,{
            excluded, owns:belongsToControl, scope:true,
          });
          for (const [name,values] of labels) for (const value of values) claims.push([value,scopeLabels.get(name)]);
          if (claims.some(conflictsWithScope)) return {changed:true};
          if (claims.some(missingScope)) unknownScope = true;
        }
        for (const current of control.querySelectorAll('[aria-current="page"]')) {
          if (!belongsToControl(current)) continue;
          for (const label of [clean(current.getAttribute('aria-label'), 30), visibleText(current, 20)]) {
            const match = /^(?:第\s*|page\s+)?(\d{1,10})(?:\s*页)?$/i.exec(label);
            if (match && Number(match[1]) >= 1) pages.add(Number(match[1]));
          }
        }
        for (const next of control.querySelectorAll('button,a[href],[role="button"]')) {
          if (!belongsToControl(next)) continue;
          const labels = [clean(next.getAttribute('aria-label')), visibleText(next, 30)];
          if (!next.relList?.contains('next') && !labels.some(label => /^(?:下一页|next(?: page)?)$/i.test(label))) continue;
          if (next.relList?.contains('prev') || labels.some(label => /^(?:上一页|prev(?:ious)?(?: page)?)$/i.test(label))) {
            nextConflict = true;
            continue;
          }
          let disabledClass = false;
          for (let node = next; node !== control.parentElement; node = node.parentElement) {
            if (/(?:^|[-\s])disabled(?:[-\s]|$)/i.test(node.getAttribute('class') ?? '')) disabledClass = true;
          }
          nextValues.add(!disabledClass && !next.matches(':disabled') &&
            !next.closest('[aria-disabled="true"],[data-disabled="true"],[disabled],[inert]'));
        }
      }
      const page = pages.size === 1 ? [...pages][0] : null;
      const has_next = !nextConflict && nextValues.size === 1 ? [...nextValues][0] : null;
      return unknownScope || (page === null && has_next === null) ? null : { page, has_next };
    }
    const { table, title } = selected[0];
    const section = reportSection(table);
    const regionTitle = section ? titleFor(section) : '';
    const matchedSection = contextLabels.size && section && (!regionTitle || regionTitle === title) && hasOneReportTitle(section, title, reportExcluded) &&
      candidates.filter(candidate => candidate.closest(sectionSelector) === section).length === 1
      ? section : null;
    const store = reportStore(table, section, Boolean(matchedSection));
    if (store === 'mismatch') return { changed:true };
    if (store !== 'matched') return empty('unrecognized', title);
    if ((strictReport || checkDeclaredScope) && (reportIsLoading(matchedSection ?? table, table) ||
        (strictOwnership && section && !matchedSection && reportIsLoading(section, table, true)) ||
        linkedReportIsLoading(table, section))) {
      return empty('unrecognized', title);
    }
    const rowSelector = 'tr,[role="row"]';
    const headers = 'th:not([scope="row"]),[role="columnheader"]';
    const allRows = [...table.querySelectorAll(rowSelector)].filter(row => visible(row) && row.closest(tableSelector) === table &&
      (!checkDeclaredScope || !row.closest(reportExcluded)));
    const cells = row => [...row.querySelectorAll('th,td,[role="columnheader"],[role="cell"],[role="gridcell"],[role="rowheader"]')]
      .filter(node => node.closest(rowSelector) === row && node.closest(tableSelector) === table);
    const inspectedRows = allRows.map(row => ({ row, cells: cells(row) }));
    const lines = inspectedRows.map(line => line.cells).filter(line => line.length > 0);
    const headerLines = lines.filter(line => line.some(cell => cell.matches(headers)));
    const hasSimpleColumns = cells => cells.every((cell, index) =>
      !cell.querySelector(tableSelector) &&
      [cell.colSpan, cell.rowSpan, cell.getAttribute('aria-colspan'), cell.getAttribute('aria-rowspan')]
        .every(span => span == null || String(span) === '1') &&
      (cell.getAttribute('aria-colindex') ?? String(index + 1)) === String(index + 1));
    const header = headerLines[0];
    if (headerLines.length !== 1 || !header.every(cell => cell.matches(headers)) || !hasSimpleColumns(header)) {
      return empty('unrecognized', title);
    }
    const maximumColumns = 30;
    const reportSpecificColumns = columnsByReport.get(title) ?? [];
    const cellText = (cell, limit, oneLine) => visibleText(cell, limit, oneLine, false, ignoreOverlayText);
    const tableHeaders = header.map((cell, index) => ({ index, value: cellText(cell, 120) }));
    if (checkReportScope) {
      const rowHasPeerStore = entityStoreReports.has(title);
      const rowClaims = [...table.querySelectorAll(scopeSelector)]
        .filter(node => node.closest(tableSelector) === table && !node.closest(reportExcluded) && visibleReportNode(node))
        .flatMap(node => claimsOf(node, rowHasPeerStore && node.closest(rowSelector) ? explicitStoreAttributes : undefined));
      if (verifiedBusiness || checkDeclaredScope) {
        const belongs = reportOwnership(matchedSection ?? table,table);
        const declared = readVisibleReportLabels(table,visibleReportLabels,scopeLabelNames,{
          excluded:reportOverlaySelector,
          owns:node => (!rowHasPeerStore || !node.closest(rowSelector)) && belongs(node),scope:true,
        });
        for (const [name,values] of declared) for (const value of values) rowClaims.push([value,scopeLabels.get(name)]);
      }
      const scopeColumns = rowHasPeerStore ? [] : tableHeaders.flatMap(({ index, value }) => {
        const name = scopeLabelNames.get(normalizeReportLabel(value));
        return name ? [{ index, expected: scopeLabels.get(name) }] : [];
      });
      for (const data of lines) {
        if (data === header || data.length !== header.length || !hasSimpleColumns(data)) continue;
        for (const column of scopeColumns) rowClaims.push([cellText(data[column.index],48,true),column.expected]);
      }
      if (rowClaims.some(conflictsWithScope)) return { changed:true };
      if (rowClaims.some(missingScope)) return empty('unrecognized', title);
    }
    const displayed = tableHeaders
      .filter(cell => supportedColumns.has(cell.value) || reportSpecificColumns.includes(cell.value)).slice(0, maximumColumns);
    const columns = displayed.map(cell => cell.value);
    if (!columns.length || new Set(columns).size !== columns.length) return empty('unrecognized', title);
    const rows = [];
    const clippedText = [];
    const ownsEmptyStatus = strictReport ? reportOwnership(matchedSection ?? table, table) : null;
    let truncated = displayed.length < header.length;
    let mismatched = strictReport && inspectedRows.some(line => !line.cells.length && visibleText(line.row));
    for (const data of lines) {
      if (data === header) continue;
      if (data.length === 1 && noData(visibleText(data[0]))) {
        if (!strictReport) continue;
        const cell = data[0];
        const spansColumns = header.length > 1 &&
          (cell.colSpan === header.length || cell.getAttribute('aria-colspan') === String(header.length));
        const markers = [cell, ...cell.querySelectorAll('[role="status"]')].filter(status =>
          status.matches('[role="status"]') && visibleReportNode(status) && noData(visibleText(status)));
        if (!ownsEmptyStatus(cell) || !markers.every(ownsEmptyStatus)) { mismatched = true; continue; }
        if (spansColumns || markers.length) continue;
      }
      if (data.length !== header.length || !hasSimpleColumns(data)) {
        if (data.some(cell => visibleText(cell))) mismatched = true;
        continue;
      }
      const texts = displayed.map(({ index }) => {
        const cell = data[index];
        const visible = cellText(cell);
        if (auditClippedText && visible) {
          const full = cell.textContent.trim();
          if (full && full !== visible) clippedText.push({ visible, full });
        }
        return visible;
      });
      if (!texts.some(Boolean)) {
        if (strictReport && data.some(cell => visibleText(cell))) mismatched = true;
        continue;
      }
      if (rows.length === maxRows) { truncated = true; break; }
      rows.push(texts.map(text => {
        if (text.length <= 240) return text;
        truncated = true;
        return '';
      }));
    }
    const pagination = readPagination(table);
    if (pagination?.changed) return {changed:true};
    return { status: rows.length ? 'results' : mismatched ? 'unrecognized' : 'empty', report_title: title,
      columns, rows, truncated: truncated || mismatched, pagination, ...scopeContext(matchedSection, table),
      ...(clippedText.length ? { clippedText } : {}) };
  `, 2_000_000, details.platformVerifiedStore || details.platformVerifiedIdentity, false, details.platformVerifiedBusiness,
    details.shellOnly ?? (details.platformVerifiedBusiness || details.platformVerifiedIdentity),
    Boolean(details.reportAccountAttribute) || details.platformVerifiedIdentity);
}

interface MerchantMetricCards {
  reportTitle: string | null;
  values: Record<string, string>;
  hasEmptyState: boolean;
  contextAmbiguous: boolean;
}

/** Read visible, explicitly paired metric labels and values inside one known report region. */
export function readMerchantMetricCards(
  page: PageProbe, identity: PageIdentity, titles: readonly string[], labelsByTitle: Readonly<Record<string, readonly string[]>>,
  contextLabels: readonly string[], aliasesByTitle: Readonly<Record<string, readonly string[]>>,
): Promise<MerchantMetricCards> {
  return evaluateMerchantContent(page, identity, true, String.raw`
    const titles = new Set(${JSON.stringify(titles)});
    const labelsByTitle = ${JSON.stringify(labelsByTitle)};
    const aliasesByTitle = ${JSON.stringify(aliasesByTitle)};
    const contextLabels = new Set(${JSON.stringify(contextLabels)});
    const unrecognized = { reportTitle: null, values: {}, hasEmptyState: false, contextAmbiguous: false };
    const main = [...document.querySelectorAll('main,[role="main"]')].filter(visible);
    if (main.length !== 1) return unrecognized;
    const regionSelector = reportSectionSelector + ',[role="tabpanel"]';
    const tableSelector = reportTableSelector;
    const excluded = reportOverlaySelector;
    const collapsed = '[aria-expanded="false"],details:not([open])';
    const declaredBindings = [...document.querySelectorAll(
      '[aria-labelledby]:is([aria-controls],[aria-expanded],section,[role="region"],[role="tabpanel"])')];
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    function ownsHeading(region, heading, title, panels) {
      const belongs = reportOwnership(region);
      if (!belongs(heading) || heading.closest(collapsed) || heading.querySelector(collapsed)) return false;
      const names = new Set([title, ...(aliasesByTitle[title] ?? [])]);
      const explicitNameAgrees = node => !node.hasAttribute('aria-label') || names.has(node.getAttribute('aria-label').trim());
      const namedByHeadingOrTab = (node, tab) => attributeIds(node, 'aria-labelledby').every(id => {
        const label = uniqueId(id);
        return label && (heading.contains(label) || label === tab);
      });
      if (!explicitNameAgrees(region) || (!region.matches('[role="tabpanel"]') && !namedByHeadingOrTab(region, null))) return false;
      if (panels.some(({ panel, tab }) => {
        if (!explicitNameAgrees(panel) || !namedByHeadingOrTab(panel, tab)) return true;
        if (!tab) return false;
        const labelRefs = attributeIds(tab, 'aria-labelledby').map(uniqueId);
        const visibleName = visibleText(tab);
        return !explicitNameAgrees(tab) || (visibleName && !names.has(visibleName)) ||
          labelRefs.some(label => !label || !names.has(visibleText(label))) ||
          (!visibleName && !labelRefs.length && !tab.hasAttribute('aria-label'));
      })) return false;
      const ids = new Set([heading, ...heading.querySelectorAll('[id]')].map(node => node.id).filter(Boolean));
      if (!ids.size) return true;
      return declaredBindings.every(node => {
        const linked = attributeIds(node, 'aria-labelledby').filter(id => ids.has(id));
        if (!linked.length) return true;
        if (linked.some(id => !uniqueId(id))) return false;
        if (node === region) return visible(node) && !node.closest(collapsed);
        if (node.matches(regionSelector)) return false;
        // Named controls may sit next to the heading. A separately labelled region owns its own data.
        return node.matches('[aria-controls],[aria-expanded]') && node.closest(regionSelector) === region &&
          !node.closest(collapsed) && belongs(node);
      });
    }
    const candidates = [...main[0].querySelectorAll(regionSelector)]
      .filter(region => !region.closest(tableSelector) && !region.closest(excluded) && visible(region))
      .flatMap(region => {
        const panels = activeReportPanels(region, tabs);
        if (!panels) return [];
        const headings = visibleReportHeadingEntries(region, reportHeadingSelector, regionSelector, excluded);
        const owned = headings.filter(({ node, title }) => Object.hasOwn(labelsByTitle, title) && ownsHeading(region, node, title, panels));
        return [{ region, headings, owned, panels }];
      });
    const eligible = candidates.filter(({ headings, owned }) => owned.length && headings[0] === owned[0]);
    if (eligible.some(({ owned }) => owned.length > 1 && owned.some(({ title }) => titles.has(title)))) return { status: 'ambiguous' };
    const selected = eligible.filter(({ owned }) => titles.has(owned[0].title));
    if (selected.length > 1) return { status: 'ambiguous' };
    if (!selected.length) return unrecognized;
    const { region, headings, panels } = selected[0];
    const [{ node: heading, title: reportTitle }, next] = headings;
    const follows = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !first.contains(second);
    const insideHeading = node => follows(heading, node) && (!next || follows(node, next.node));
    const owners = new Set([region, ...panels.map(({ panel }) => panel)]);
    const reportIds = [...owners].map(owner => owner.id).filter(id => id && uniqueId(id));
    const belongsToReport = reportOwnership(region, null, reportIds);
    const loadingMarkers = [...region.querySelectorAll('[role="status"]'),
      ...document.querySelectorAll('[role="status"][aria-controls],[aria-busy="true"][aria-controls]')];
    if (region.closest('[aria-busy="true"]') || loadingMarkers.some(status => {
      if (!visible(status) || status.closest(excluded) || status.closest(tableSelector) || !showsReportLoading(status) ||
          !belongsToReport(status) || activeReportPanels(status, tabs) === null) return false;
      const controls = attributeIds(status, 'aria-controls');
      return controls.length ? controls.every(id => reportIds.includes(id)) : status.closest(regionSelector) === region && insideHeading(status);
    })) return unrecognized;
    if (identity.storeId) {
      const attributes = ${JSON.stringify([...reportStoreAttributes, ...explicitReportStoreAttributes])};
      const selector = attributes.map(attribute => '[' + attribute + ']').join(',');
      const storeLabels = new Map(${JSON.stringify(reportStoreLabels)}.map(label => [normalizeReportLabel(label), label]));
      const claims = [];
      const addAttributes = node => {
        for (const attribute of attributes) if (node.hasAttribute(attribute)) claims.push(node.getAttribute(attribute).trim());
      };
      for (let ancestor = region.parentElement; ancestor && main[0].contains(ancestor); ancestor = ancestor.parentElement) addAttributes(ancestor);
      for (const { tab } of panels) if (tab) addAttributes(tab);
      for (const owner of owners) {
        addAttributes(owner);
        const belongs = reportOwnership(owner);
        const owns = node => node.closest(regionSelector) === owner && !node.closest(excluded) && !node.closest(tableSelector) &&
          !node.closest(collapsed) && visible(node) && belongs(node) && (owner !== region || !next || follows(node, next.node));
        for (const node of owner.querySelectorAll(selector)) if (owns(node)) addAttributes(node);
        const labels = readVisibleReportLabels(owner, visibleReportLabels, storeLabels, { excluded, owns, scope: true });
        for (const values of labels.values()) claims.push(...values);
      }
      if (claims.some(value => value && value !== identity.storeId)) return { changed: true };
      if (claims.some(value => !value)) return unrecognized;
    }
    const labels = new Set([...labelsByTitle[reportTitle], ...contextLabels]);
    const ownership = { sectionSelector: regionSelector, insideHeading, excluded };
    const { values, duplicates } = readPairedValues(region, labels, { ...ownership, scopeLabels: contextLabels, preserveInlineGaps: true });
    return { reportTitle, values, hasEmptyState: hasReportEmptyState(region, ownership),
      contextAmbiguous: headings.length > 1 || [...duplicates].some(label => contextLabels.has(label)) };
  `, undefined, false, false, false, true);
}

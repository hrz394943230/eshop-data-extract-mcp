import { starContentLinkBrowserFunctions } from './taobao-star-content-links.js';
import { starCreatorInfoBrowserFunctions } from './taobao-star-creator-info.js';
import { isStarCrowdReport, starAnalysisBrowserFunctions, starAnalysisTabs, type StarAnalysisMode } from './taobao-star-analysis.js';
import { starConversionBrowserFunctions } from './taobao-star-conversion.js';
import { starGoodsConversionBrowserFunctions } from './taobao-star-goods-conversion.js';
import { starCrowdAnalysisBrowserFunctions } from './taobao-star-crowd-funnel.js';
import { starCrowdPortraitBrowserFunctions } from './taobao-star-crowd-portrait.js';
import { starSearchWordsBrowserFunctions } from './taobao-star-search-words.js';
import { starTopItemsBrowserFunctions } from './taobao-star-top-items.js';
import { starEffectDetailBrowserFunctions, starEffectDetailPaths } from './taobao-star-effect-details.js';
import { starFeedProductBrowserFunctions } from './taobao-star-feed-products.js';
import { starTalentBrowserFunctions } from './taobao-star-talents.js';

export const starDetailPathname = '/portal/v2/pages/myAdstar/order/detail.htm';
export const starOrderDetailApiPath = '/api/one/order/get';
const configPath = '/api/report/render/config/get';
const filtersPath = '/api/report/render/filter/get';
const orderSummaryPath = '/api/report/multiscene/query/summary/data';
const orderTrendPath = '/api/report/multiscene/query/list/data';
const feedSummaryPath = '/api/report/multiscene/summary/data/get';
const feedTrendPath = '/api/report/multiscene/list/data/get';
export const starEffectPaths = [starOrderDetailApiPath, configPath, filtersPath, orderSummaryPath, orderTrendPath, feedSummaryPath, feedTrendPath, ...starEffectDetailPaths];

const variants = {
  promotion: ['selfOfficial_orderSum_summary', 'selfOfficial_onebpOrderEffectTrendChart_list', orderSummaryPath, orderTrendPath],
  feed_delivery: ['feed_eventMediaData_summary', 'feed_eventMediaData_list', feedSummaryPath, feedTrendPath],
  feed_effect: ['feed_eventEffectData_summary', 'feed_eventEffectData_list', feedSummaryPath, feedTrendPath],
} as const;
export const starEffectVariants = ['promotion', 'feed_delivery', 'feed_effect'] as const;
export type StarEffectFilter = string | number | boolean | null;
export type StarEffectReport = {
  kind: 'effect';
  orderId: string;
  displayOrderId: string;
  variant: (typeof starEffectVariants)[number];
  media: string;
  contentId: string | null;
  start: string;
  end: string;
  filters: Record<string, StarEffectFilter>;
  updatedAt: string | null;
  metrics: Array<{ key: string; title: string; group: string | null; displayType: string | null; definition: string | null; value: string | null }>;
  trend: Array<{ date: string; values: Array<string | null> }>;
};

// Runs in the selected Star tab together with its fixed, authenticated GET reader.
export const starEffectBrowserFunctions = (listPath: string,
  mode: 'summary' | 'details' | 'content' | 'feedProducts' | 'talents' | 'creatorInfo' | StarAnalysisMode,
  pageSizes: readonly number[]) => {
  const analysis = mode in starAnalysisTabs;
  const crowd = isStarCrowdReport(mode);
  const portrait = mode === 'crowdPortrait';
  return String.raw`
  const effectVariants = ${JSON.stringify(variants)};
  const scopeKeys = ['eventId', 'media', 'saleType', 'businessMode', 'deliveryMode', 'projectId'];
  const sensitiveKey = /^(?:__|constructor$|prototype$|.*(?:cookie|token|authorization|csrf|credential|password)|(?:order|settleSeq|event|asset(?:Account)?|employee|member|brand|project|buyer|seller)Id$)/i;
  const keyPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
  const fieldText = value => typeof value === 'string' && value.trim() !== '' && value.length <= 240 ? value : null;
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function starPageCount(value) {
    if (typeof value === 'string' && /^\d{1,16}$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  const boundedScalar = value => value === null || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) ||
    (typeof value === 'string' && value.length <= 240 && !/[\u0000-\u001f\u007f]/.test(value));

  function effectDay(value) {
    if (typeof value !== 'string') return null;
    const day = value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return null;
    const time = new Date(day + 'T00:00:00Z');
    return Number.isFinite(+time) && time.toISOString().slice(0, 10) === day ? day : null;
  }
  function activeFilters(value, ext) {
    if (!record(value)) return null;
    const entries = Object.entries(value).filter(([, selected]) => selected !== undefined);
    if (entries.length > 32 || entries.some(([key, selected]) => !keyPattern.test(key) || sensitiveKey.test(key) ||
        Object.hasOwn(ext, key) || !boundedScalar(selected))) return null;
    return Object.fromEntries(entries);
  }
  function sameFilters(left, right) {
    return !!left && Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(
      key => Object.hasOwn(right, key) && JSON.stringify(left[key]) === JSON.stringify(right[key]));
  }
  function filterSearch(fiber, scope, selected, feed = false) {
    // Both native controls keep options, remote search terms and selections awaiting confirmation in this order.
    const optionsHook = own(fiber, 'memoizedState');
    const searchHook = own(optionsHook, 'next');
    const pendingSelection = own(own(searchHook, 'next'), 'memoizedState');
    if (!sameFilters(activeFilters(pendingSelection, scope), selected)) return null;
    const search = activeFilters(own(searchHook, 'memoizedState'), { ...scope, ...selected });
    if (!search || !Object.keys(search).length) return search;
    const options = own(optionsHook, 'memoizedState');
    if (!Array.isArray(options) || options.length > 64) return null;
    const keys = new Set(options.filter(option => feed || own(option, 'useQuerySearch') === true)
      .map(option => own(option, 'searchSubmitKey')));
    return Object.keys(search).every(key => keys.has(key)) ? search : null;
  }
  function orderScope(data) {
    const orderId = positiveId(own(data, 'orderId'));
    const displayOrderId = positiveId(own(data, 'settleSeqId'));
    const media = code(own(data, 'media'));
    const deliveryMode = own(data, 'deliveryModeCode') || own(data, 'deliveryMode');
    const resourceMode = code(own(data, 'resourceModeCode'));
    if (!orderId || !displayOrderId || !media) return null;
    const ext = { settleSeqId: displayOrderId, eventId: own(data, 'eventId'), media,
      saleType: own(data, 'saleType'), businessMode: own(data, 'businessMode'), deliveryMode, projectId: own(data, 'projectId') };
    ${portrait ? `
    const saleTemplateId = own(data, 'saleTemplateId');
    if (saleTemplateId != null && !positiveId(saleTemplateId)) return null;
    ext.saleTemplateId = saleTemplateId;
    ext.portraitStart = legacyPortraitDate(own(data, 'startTime')) ? own(data, 'startTime') : null;
    ext.portraitEnd = legacyPortraitDate(own(data, 'endTime')) ? own(data, 'endTime') : null;` : ''}
    ${mode === 'creatorInfo' ? `
    const productKey = own(data, 'productUniqueKey');
    if (!validCreatorProductKey(productKey)) return null;
    ext.productUniqueKey = productKey;` : ''}
    for (const key of ['eventId', 'projectId']) {
      if (ext[key] != null && ext[key] !== '' && !positiveId(ext[key])) return null;
    }
    for (const key of ['saleType', 'businessMode', 'deliveryMode']) {
      if (ext[key] != null && ext[key] !== '' && !code(ext[key])) return null;
    }
    const nativeTab = own(own(own(data, 'buttonDetail'),
      ${JSON.stringify({ feedProducts: 'orderFeedTab', talents: 'orderSubEventTab', creatorInfo: 'orderSeedTab', searchWords: 'orderFinalDataTab',
        topItems: 'orderFinalDataTab', conversion: 'orderFinalDataTab', goodsConversion: 'orderFinalDataTab',
        crowdFunnel: 'orderFinalDataTab', crowdSearch: 'orderFinalDataTab', crowdPortrait: 'orderFinalDataTab',
        summary: 'orderDataTab', details: 'orderDataTab',
        content: 'orderDataTab' }[mode])}), 'status');
    return { orderId, displayOrderId, media, ext, feed: String(own(data, 'deliveryMode')) === '88' && resourceMode === 'feed',
      canRead: nativeTab === 1 || nativeTab === '1' };
  }
  function sameOrder(left, right) {
    return left.orderId === right.orderId && left.feed === right.feed &&
      ${portrait ? `left.ext.businessMode === right.ext.businessMode && left.ext.saleTemplateId === right.ext.saleTemplateId &&
      left.ext.portraitStart === right.ext.portraitStart && left.ext.portraitEnd === right.ext.portraitEnd &&` : ''}
      ${mode === 'creatorInfo' ? 'sameCreatorProductKey(left.ext.productUniqueKey, right.ext.productUniqueKey) &&' : ''}
      ['settleSeqId', ...scopeKeys].every(key => String(left.ext[key] ?? '') === String(right.ext[key] ?? ''));
  }
  function isVisibleSubtree(fiber, branch) {
    const pending = fiber.child ? [fiber.child] : [];
    for (let seen = 0; pending.length && seen < 1024; seen++) {
      const node = pending.pop();
      if (node.sibling) pending.push(node.sibling);
      if (node.stateNode instanceof Element) {
        if (branch.contains(node.stateNode) && visible(node.stateNode)) return true;
      } else if (node.child) pending.push(node.child);
    }
    return false;
  }
  function effectSettings(host, branch, order) {
    const found = [];
    const controlPeriods = [];
    const pending = host.child ? [host.child] : [];
    for (let seen = 0; pending.length && seen < 4096; seen++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      if (fiber.child) pending.push(fiber.child);
      if (fiber.stateNode instanceof Element || fiber.tag === 10) continue;
      const props = own(fiber, 'memoizedProps');
      if (!order.feed && own(props, 'bizType') === effectVariants.promotion[0] && record(own(props, 'extExtraParam')) &&
          record(own(props, 'filterValue'))) {
        const params = own(props, 'extraParam');
        controlPeriods.push({ fiber, startTime: own(params, 'startTime'), endTime: own(params, 'endTime'),
          ext: own(props, 'extExtraParam'), filters: own(props, 'filterValue') });
      }
      const summary = order.feed ? own(props, 'bizType') : own(props, 'summaryDataBizType');
      const variant = (order.feed ? ['feed_delivery', 'feed_effect'] : ['promotion'])
        .find(candidate => effectVariants[candidate][0] === summary);
      const time = own(props, 'time');
      const filters = own(props, 'filterValue');
      if (!variant || !Array.isArray(time) || time.length !== 2 || !record(filters) || !isVisibleSubtree(fiber, branch)) continue;
      const start = effectDay(time[0]), end = effectDay(time[1]);
      if (!start || !end || start > end) return null;
      let contentId = null;
      const ext = {};
      if (order.feed) {
        if (positiveId(own(props, 'eventId')) !== order.displayOrderId || own(props, 'mediaType') !== order.media) return null;
      } else {
        const actual = own(props, 'extExtraParam');
        if (own(props, 'apiVersion') !== 'new' || own(props, 'renderBizType') !== summary ||
            own(props, 'chartDataBizType') !== effectVariants.promotion[1] || !record(actual) ||
            !['settleSeqId', ...scopeKeys].every(key => String(own(actual, key) ?? '') === String(order.ext[key] ?? ''))) return null;
        // The browser's order settings may already use lossless strings for long IDs.
        ext.settleSeqId = own(actual, 'settleSeqId');
        for (const key of scopeKeys) {
          const value = own(actual, key);
          if (value !== undefined) ext[key] = value;
        }
        const selectedContent = own(actual, 'contentId');
        if (selectedContent != null && selectedContent !== '') {
          contentId = positiveId(selectedContent) ?? (typeof selectedContent === 'string' &&
            /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(selectedContent) ? selectedContent : null);
          if (!contentId) return null;
          ext.contentId = contentId;
        }
      }
      const selected = activeFilters(filters, { ...order.ext, contentId });
      if (!selected) return null;
      const search = order.feed ? filterSearch(fiber, order.ext, selected, true) : null;
      if (order.feed && !search) return null;
      found.push({ variant, start, end, ext, contentId, filters: selected, search });
    }
    if (found.length !== 1 || pending.length) return null;
    const [settings] = found;
    if (order.feed) return settings;
    if (controlPeriods.length !== 1) return null;
    const [control] = controlPeriods;
    const timestamp = /^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
    if (!timestamp.test(control.startTime) || !timestamp.test(control.endTime) ||
        control.startTime.slice(0, 10) !== settings.start || control.endTime.slice(0, 10) !== settings.end ||
        control.startTime > control.endTime || !['settleSeqId', ...scopeKeys, 'contentId'].every(
          key => String(own(control.ext, key) ?? '') === String(settings.ext[key] ?? '')) ||
        !sameFilters(activeFilters(control.filters, settings.ext), settings.filters)) return null;
    const search = filterSearch(control.fiber, settings.ext, settings.filters);
    if (!search) return null;
    return { ...settings, search, filterPeriod: { startTime: control.startTime, endTime: control.endTime } };
  }
  function starOrderBreadcrumb(routeId) {
    // The order breadcrumb remains mounted across the detail tabs.
    const listPath = ${JSON.stringify(listPath)};
    const candidates = [];
    for (const link of document.querySelectorAll('a[href]')) {
      if (link.href !== location.origin + listPath || !visible(link) || visibleText(link) !== '订单管理') continue;
      const context = committedContext(link, () => false, null, fiber => {
        const props = own(fiber, 'memoizedProps');
        return own(props, 'listPageUrl') === listPath && own(props, 'listLabel') === '订单管理' &&
          own(props, 'detailLabel') === '订单详情' ? orderScope(own(props, 'data')) : null;
      });
      if (context?.scope?.orderId === routeId) candidates.push({ branch: link, host: context.host, order: context.scope, settings: null });
    }
    return candidates.length === 1 ? candidates[0] : null;
  }
  function starReactRoot(fiber) {
    for (let depth = 0; fiber?.return && depth < 80; depth++) fiber = fiber.return;
    return fiber?.return ? null : fiber?.stateNode?.current ?? null;
  }
  function starOrderTab(routeId, tabName) {
    const context = starOrderBreadcrumb(routeId);
    if (!context || !context.order.canRead) return context;
    const panes = [...document.querySelectorAll('[data-spm="' + tabName + '"]')].filter(visible);
    if (panes.length === 0) return context;
    if (panes.length !== 1) return null;
    const [surface] = panes;
    const tabHost = committedContext(surface, () => false)?.host;
    const root = starReactRoot(context.host);
    return tabHost && root && starReactRoot(tabHost) === root ? { ...context, surface, tabHost } : null;
  }
  function effectView() {
    if (starPageDenied()) return 'PERMISSION_DENIED';
    const ids = new URL(location.href).searchParams.getAll('orderId');
    const routeId = ids.length === 1 ? positiveId(ids[0]) : null;
    if (!routeId) return null;
    ${mode === 'feedProducts' ? 'return feedProductView(routeId);' : mode === 'talents' ? 'return talentView(routeId);' :
    mode === 'creatorInfo' ? 'return creatorInfoView(routeId);' : mode === 'searchWords' ? 'return searchWordsView(routeId);' :
    mode === 'topItems' ? 'return topItemsView(routeId);' : mode === 'conversion' ? 'return conversionView(routeId);' :
    mode === 'goodsConversion' ? 'return goodsConversionView(routeId);' :
    crowd ? 'return crowdAnalysisView(routeId);' : portrait ? 'return crowdPortraitView(routeId);' : `
    const panes = [...document.querySelectorAll('[data-spm="promoEffect"]')].filter(visible);
    if (panes.length === 0) return starOrderBreadcrumb(routeId);
    if (panes.length !== 1) return null;
    const branches = [...panes[0].querySelectorAll('[data-spm="orderDetailPromoEffect"],[data-spm="orderDetailPromoEffect_feed"]')].filter(visible);
    if (branches.length !== 1) return null;
    const branch = branches[0];
    const context = committedContext(branch, () => false, null, fiber => {
      if (fiber.stateNode instanceof Element) return null;
      const data = own(own(fiber, 'memoizedProps'), 'data');
      const order = orderScope(data);
      return order?.orderId === routeId ? order : null;
    });
    const order = context?.scope;
    if (!order || order.orderId !== routeId) return null;
    if (!order.canRead) return { branch, order, settings: null };
    if ((branch.getAttribute('data-spm') === 'orderDetailPromoEffect_feed') !== order.feed) return null;
    ${mode === 'content' ? `
    const content = contentLinkView(branch, order);
    return content ? { branch, order, ...content } : null;
    ` : `
    const settings = ${mode === 'details' ? 'effectDetailSettings' : 'effectSettings'}(context.host, branch, order);
    return settings ? { branch, order, settings } : null;
    `}`}
  }
  function effectDefinitions(model) {
    const groups = own(model, 'columns');
    if (!Array.isArray(groups) || groups.length > 50) return null;
    const seen = new Set();
    const metrics = [];
    for (const group of groups) {
      const children = own(group, 'children') ?? [];
      if (!Array.isArray(children) || children.length + metrics.length > 150) return null;
      for (const column of children) {
        const key = own(column, 'dataIndex');
        const title = fieldText(own(column, 'title'));
        const displayType = code(own(column, 'dataType'));
        if (typeof key !== 'string' || !keyPattern.test(key) || sensitiveKey.test(key) || !title || seen.has(key)) return null;
        seen.add(key);
        metrics.push({ key, title, group: fieldText(own(group, 'title')), displayType, definition: effectTip(own(column, 'tips')) });
      }
    }
    return metrics;
  }
  function effectTip(markup) {
    if (typeof markup !== 'string' || !markup.trim() || markup.length > 8192) return null;
    const template = document.createElement('template');
    try { template.innerHTML = markup; } catch { return null; }
    template.content.querySelectorAll('script,style,template,iframe,[hidden],[aria-hidden="true"]').forEach(node => node.remove());
    template.content.querySelectorAll('br,p,div,li,dt,dd,th,td').forEach(node => node.after(' '));
    const text = template.content.textContent.replace(/\s+/g, ' ').trim();
    return text && text.length <= 1024 ? text : null;
  }
  function confirmedFilters(model, selected) {
    const filters = own(model, 'filters');
    if (!Array.isArray(filters) || filters.length > 64) return false;
    const seen = new Set();
    const confirmed = Object.create(null);
    for (const filter of filters) {
      const key = own(filter, 'dataKey');
      const choices = own(filter, 'dataSource') ?? [];
      if (typeof key !== 'string' || seen.has(key) || !Array.isArray(choices)) return false;
      seen.add(key);
      const picked = selected[key];
      if (picked && choices.some(choice => {
        const value = own(choice, 'value');
        return boundedScalar(value) && value == picked; // The native selector compares wire strings and numbers here.
      })) {
        confirmed[key] = picked;
        continue;
      }
      const fallback = choices.find(choice => !!own(choice, 'isDefault'));
      if (fallback) confirmed[key] = own(fallback, 'value');
    }
    return sameFilters(confirmed, selected);
  }
  function effectValue(value) {
    return typeof value === 'string' && value.length <= 96 &&
      /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d{1,4})?$/i.test(value) ? value : null;
  }
  ${mode === 'details' ? starEffectDetailBrowserFunctions(configPath, filtersPath, pageSizes) :
    mode === 'content' ? starContentLinkBrowserFunctions(pageSizes) :
      mode === 'feedProducts' ? starFeedProductBrowserFunctions(filtersPath, pageSizes) :
        mode === 'talents' ? starTalentBrowserFunctions() : mode === 'creatorInfo' ? starCreatorInfoBrowserFunctions() :
          mode === 'searchWords' ? starSearchWordsBrowserFunctions() : mode === 'topItems' ? starTopItemsBrowserFunctions() :
            mode === 'conversion' ? starConversionBrowserFunctions() :
              mode === 'goodsConversion' ? starGoodsConversionBrowserFunctions() :
                crowd ? starCrowdAnalysisBrowserFunctions(mode === 'crowdSearch' ? 'search' : 'funnel') :
                  portrait ? starCrowdPortraitBrowserFunctions() : ''}
  ${analysis ? starAnalysisBrowserFunctions(mode as StarAnalysisMode) : ''}
  async function readStarEffect(before, read, query) {
    const { order, settings } = before;
    const owned = await read(${JSON.stringify(starOrderDetailApiPath)}, { orderId: order.orderId });
    if (owned.failure) return owned;
    const current = orderScope(owned.model);
    if (!current || !sameOrder(order, current)) return fail('IDENTITY_MISMATCH');
    ${analysis ? `if (![owned.scope${mode === 'conversion' || mode === 'goodsConversion' || crowd || portrait ? ', owned.model' : ''}]
      .every(entry => ${crowd ? 'crowdEcho(entry, current, {})' :
        'analysisScopeMatches(entry, current, undefined, { orderMetadata: true })'})) return fail('IDENTITY_MISMATCH');` : ''}
    if (!current.canRead) return fail('PERMISSION_DENIED');
    if (!settings) return null;
    return ${mode === 'details' ? 'readStarEffectDetails(current, settings, query, read)' :
    mode === 'content' ? 'readStarContentLinks(current, settings, query, read)' :
      mode === 'feedProducts' ? 'readStarFeedProducts(current, settings, query, read)' :
        mode === 'talents' ? 'readStarTalents(current, settings, query, read, owned.model)' :
          mode === 'creatorInfo' ? 'readStarCreatorInfo(current, settings, query, read)' :
            analysis ? 'readStarAnalysis(current, settings, read)' : 'readStarEffectSummary(current, settings, read)'};
  }
  async function readStarEffectSummary(current, settings, read) {
    const [summaryType, trendType, summaryPath, trendPath] = effectVariants[settings.variant];
    const date = { startTime: settings.start + ' 00:00:00', endTime: settings.end + ' 23:59:59' };
    const ext = JSON.stringify({ ...settings.filters, ...settings.ext });
    const configExt = JSON.stringify({ ...settings.ext, ...settings.filters });
    const filterExt = JSON.stringify({ ...settings.ext, ...settings.filters, ...settings.search });
    if (csrf !== 'test' && [ext, filterExt].some(value => value.includes(csrf))) return fail('AUTH_UNVERIFIED');
    const feedScope = current.feed ? { mediaType: current.media } : {};
    const configScope = current.feed ? { ...date, ...feedScope } : {};
    const reportScope = current.feed ? { ...feedScope, eventId: current.displayOrderId } : {};
    const filterScope = current.feed ? { ...date, ...reportScope } : settings.filterPeriod;
    const filterConfig = await read(${JSON.stringify(filtersPath)}, { bizType: summaryType, ext: filterExt, ...filterScope });
    if (filterConfig.failure) return filterConfig;
    if (!confirmedFilters(filterConfig.model, settings.filters)) return null;
    const config = await read(${JSON.stringify(configPath)}, { bizType: summaryType, ext: configExt, ...configScope });
    if (config.failure) return config;
    const definitions = effectDefinitions(config.model);
    if (!definitions) return fail('PAGE_READ_FAILED');
    const summary = await read(summaryPath, { bizType: summaryType, ext, ...date, ...reportScope }, 'PAGE_READ_FAILED', true);
    if (summary.failure) return summary;
    const series = await read(trendPath, { bizType: trendType, ext, ...date, ...reportScope }, 'PAGE_READ_FAILED', true);
    if (series.failure) return series;
    const totals = summary.model ?? {};
    const timeline = series.model ?? [];
    if (!record(totals) || !Array.isArray(timeline) || timeline.length > 3660) return fail('PAGE_READ_FAILED');
    const metrics = definitions.map(definition => ({ ...definition, value: effectValue(own(totals, definition.key)) }));
    const byDay = new Map();
    for (const item of timeline) {
      const day = effectDay(own(item, 'theDate') ?? own(item, 'ds'));
      if (!day || day < settings.start || day > settings.end || byDay.has(day)) return fail('PAGE_READ_FAILED');
      byDay.set(day, { date: day, values: metrics.map(metric => effectValue(own(item, metric.key))) });
    }
    const trend = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { kind: 'effect', orderId: current.orderId, displayOrderId: current.displayOrderId, media: current.media,
      variant: settings.variant, contentId: settings.contentId, start: settings.start, end: settings.end,
      filters: settings.filters, updatedAt: fieldText(own(totals, 'lastUpdateTime')), metrics, trend };
  }
`;
};

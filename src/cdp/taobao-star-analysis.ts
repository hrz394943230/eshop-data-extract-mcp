import type { StarGoodsSelection } from './taobao-star-goods-conversion.js';
import type { StarCrowdFunnelSelection } from './taobao-star-crowd-funnel.js';
import type { StarCrowdPortraitSelection } from './taobao-star-crowd-portrait.js';
import { starLegacyPortraitTab } from './taobao-star-crowd-portrait.js';

export const starAnalysisContentOptionsPath = '/openapi/param2/1/gateway.unionpub/union.adstar.event.advanced.data.filter.json';
export const starAnalysisTabsPath = '/api/report/multiscene/effect/tab/get';
export const starAnalysisLimit = 5000;
export const starAnalysisTabs = { searchWords: 'topSearchKeywordData', topItems: 'topPurchaseItemData',
  conversion: 'effectConversionAnalysisData', goodsConversion: 'goodsConversionAnalysisData',
  crowdFunnel: 'crowdAnalysisData', crowdSearch: 'crowdAnalysisData', crowdPortrait: 'crowdAnalysisData' } as const;
export type StarAnalysisMode = keyof typeof starAnalysisTabs;
export const isStarCrowdReport = (mode: string) => mode === 'crowdFunnel' || mode === 'crowdSearch';
export type StarAnalysisScope = { orderId: string; displayOrderId: string; media: string };
export type StarAnalysisSelection = StarAnalysisScope & {
  kind: 'analysis_selection';
  contentId: string | null;
  ownerType?: string | number;
  goods?: StarGoodsSelection;
  crowd?: StarCrowdFunnelSelection;
  portrait?: StarCrowdPortraitSelection;
  orderSnapshot: string;
};

export const starAnalysisBrowserFunctions = (mode: StarAnalysisMode) => {
  const orderContext = mode === 'goodsConversion' || mode === 'crowdPortrait' || isStarCrowdReport(mode);
  const mediaTypeEcho = mode === 'conversion' || mode === 'goodsConversion' || mode === 'crowdPortrait';
  return String.raw`
  const analysisTab = ${JSON.stringify(starAnalysisTabs[mode])};
  const analysisIdentifierKeys = ['orderId', 'settleSeqId', 'eventId', 'projectId', 'contentId'];
  const analysisTabEnabled = value => value === true || value === 1 || value === '1';
  const analysisContentId = value => {
    const text = Number.isSafeInteger(value) && value > 0 ? String(value) : value;
    return typeof text === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(text) ? text : null;
  };

  function numericAnalysisIdentifier(source) {
    if (typeof source !== 'string' || source.length > 256) return false;
    const parts = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(source);
    if (!parts) return false;
    const [, sign, whole, fraction = '', exponent = '0'] = parts;
    const coefficient = whole + fraction;
    const nonzero = coefficient.replace(/^0+/, '');
    if (!nonzero) return 0;
    const digits = nonzero.replace(/0+$/, '');
    const length = whole.length - (coefficient.length - nonzero.length) + Number(exponent);
    return sign !== '-' && length >= digits.length && length <= 128 ? digits.padEnd(length, '0') : false;
  }

${mode === 'searchWords' || mode === 'conversion' ? String.raw`
  function analysisSelectors(component, pane) {
    const pending = component.child ? [component.child] : [], controls = [];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const props = own(fiber, 'memoizedProps');
      if (own(own(fiber, 'elementType'), 'displayName') === 'MuxSelect' &&
          own(props, 'mode') === 'single' && isVisibleSubtree(fiber, pane)) {
        controls.push(props);
        continue;
      }
      // The phrase cloud is outside the content control, and can render many descendant nodes.
      const node = fiber.stateNode;
      if ((node instanceof Element && (!pane.contains(node) || node.classList.contains('cloud-chart'))) ||
          (Array.isArray(own(props, 'columns')) && Array.isArray(own(props, 'dataSource')))) continue;
      if (fiber.child) pending.push(fiber.child);
    }
    return pending.length ? null : controls;
  }

  function analysisContentSelection(hook, media, selectors) {
    const selected = own(hook, 'memoizedState');
    const allContent = selected === '' || selected === 0 || selected == null;
    const contentId = allContent ? null : analysisContentId(selected);
    if (!allContent && contentId === null) return null;
    if (media === 'RED_BOOK') {
      if (contentId !== null) return null;
    } else {
      const controls = selectors?.filter(props => own(props, 'emptyLabel') === '全部内容');
      if (controls?.length !== 1 || !Object.hasOwn(controls[0], 'value') || own(controls[0], 'value') !== selected) return null;
      const options = own(controls[0], 'dataSource');
      if (!Array.isArray(options) || options.length > ${starAnalysisLimit}) return null;
      if (contentId !== null && options.filter(option => own(option, 'value') === selected).length !== 1) return null;
    }
    return { contentId };
  }

  async function confirmAnalysisContent(order, contentId, read) {
    const eventId = order.displayOrderId;
    if (contentId !== null) {
      const directory = await read(${JSON.stringify(starAnalysisContentOptionsPath)}, { eventId }, 'PAGE_READ_FAILED', false, 'data');
      if (directory.failure) return directory;
      if (!record(directory.model)) return fail('PAGE_READ_FAILED');
      if (![directory.scope, directory.model].every(entry => analysisScopeMatches(entry, order, contentId, { allowAllContent: true })))
        return fail('IDENTITY_MISMATCH');
      const options = own(directory.model, 'dataSource');
      if (!Array.isArray(options) || options.length > ${starAnalysisLimit}) return fail('PAGE_READ_FAILED');
      const selected = options.filter(option => analysisContentId(own(option, 'value')) === contentId);
      if (selected.length !== 1) return null;
      if (!analysisScopeMatches(selected[0], order, contentId)) return fail('IDENTITY_MISMATCH');
    }
    return true;
  }

` : ''}

  function starAnalysisView(routeId, tab) {
    const context = starOrderTab(routeId, 'closeCase');
    if (!context?.tabHost) return context;
    const { order, surface, tabHost } = context;
    const owner = own(tabHost, 'child');
    const props = own(owner, 'memoizedProps');
    const suppliedOrder = orderScope(own(props, 'data'));
    if (!suppliedOrder?.canRead || !sameOrder(suppliedOrder, order)) return null;
    if (!analysisTabEnabled(own(own(props, 'tabsVisible'), tab)) ||
        own(own(owner, 'memoizedState'), 'memoizedState') !== tab) return context;
    const panes = [...surface.querySelectorAll('[data-spm="' + tab + '"]')].filter(visible);
    if (panes.length !== 1) return null;
    const [pane] = panes;
    const host = committedContext(pane, () => false)?.host;
    if (!host || starReactRoot(host) !== starReactRoot(tabHost)) return null;
    let ancestor = host;
    ${orderContext ? "const providers = [];" : ''}
    for (let depth = 0; ancestor && ancestor !== owner && depth < 80; depth++) {
      ${orderContext ? `
      const value = ancestor.tag === 10 ? own(own(ancestor, 'memoizedProps'), 'value') : null;
      if (own(value, 'orderInfo') !== undefined) providers.push(value);` : ''}
      ancestor = ancestor.return;
    }
    if (ancestor !== owner) return null;
    const component = own(host, 'child');
    if (!component || component.sibling) return null;
    ${orderContext ? `
    if (providers.length !== 1 || own(providers[0], 'orderInfo') !== own(props, 'data') ||
        !record(own(providers[0], 'enumInfo'))) return null;` : ''}
    ${!orderContext || mode === 'crowdPortrait' ? `
    ${mode === 'crowdPortrait' ? 'if (tab === legacyPortraitTab) {' : ''}
    const reportProps = own(component, 'memoizedProps');
    if (positiveId(own(reportProps, 'eventId')) !== order.displayOrderId || own(reportProps, 'media') !== order.media) return null;
    ${mode === 'crowdPortrait' ? '}' : ''}` : ''}
    return { ...context, surface: pane, component };
  }

  function analysisScopeMatches(payload, order, contentId, { orderMetadata = false, allowAllContent = false, mediaAlias } = {}) {
    const orderEcho = own(payload, 'orderId'), eventEcho = own(payload, 'eventId'), contentEcho = own(payload, 'contentId');
    const displayEcho = own(payload, 'settleSeqId'), projectEcho = own(payload, 'projectId');
    const mediaEcho = own(payload, 'media');
    ${mediaTypeEcho ? "const mediaTypeEcho = own(payload, 'mediaType');" : ''}
    const echoedEventId = positiveId(eventEcho);
    const eventMatches = eventEcho == null || (echoedEventId !== null && (echoedEventId === order.displayOrderId ||
      (orderMetadata && echoedEventId === positiveId(order.ext.eventId))));
    const projectId = positiveId(order.ext.projectId);
    const allContentEcho = contentEcho == null || contentEcho === '' || contentEcho === 0;
    const contentMatches = contentId === undefined || !Object.hasOwn(payload ?? {}, 'contentId') ||
      (allContentEcho ? contentId === null || allowAllContent : contentId !== null && analysisContentId(contentEcho) === contentId);
    return (orderEcho == null || positiveId(orderEcho) === order.orderId) && (mediaEcho == null || code(mediaEcho) === order.media) && eventMatches &&
      ${mediaTypeEcho ? '(mediaTypeEcho == null || code(mediaTypeEcho) === order.media || mediaTypeEcho === mediaAlias) &&' : ''}
      (displayEcho == null || positiveId(displayEcho) === order.displayOrderId) &&
      (projectEcho == null || (projectId !== null && positiveId(projectEcho) === projectId)) && contentMatches;
  }

  async function readStarAnalysis(order, settings, read, tab = ${mode === 'crowdPortrait' ?
    `settings.selection.view === 'legacy_event' ? ${JSON.stringify(starLegacyPortraitTab)} : analysisTab` : 'analysisTab'}) {
    const tabs = await read(${JSON.stringify(starAnalysisTabsPath)}, { orderId: order.orderId });
    if (tabs.failure) return tabs;
    if (!record(tabs.model)) return fail('PAGE_READ_FAILED');
    if (![tabs.scope, tabs.model].every(entry =>
      ${isStarCrowdReport(mode) ? 'crowdEcho(entry, order, {})' : 'analysisScopeMatches(entry, order, undefined, { orderMetadata: true })'}))
      return fail('IDENTITY_MISMATCH');
    if (!analysisTabEnabled(own(tabs.model, tab))) return fail('PERMISSION_DENIED');
    return ${{ searchWords: 'readStarSearchWords(order, settings, read)', topItems: 'readStarTopItems(order, read)',
      conversion: 'readStarConversion(order, settings, read)', goodsConversion: 'readStarGoodsConversion(order, settings, read)',
      crowdFunnel: 'readStarCrowdAnalysis(order, settings, read)', crowdSearch: 'readStarCrowdAnalysis(order, settings, read)',
      crowdPortrait: 'readStarCrowdPortrait(order, settings)' }[mode]};
  }
`;
};

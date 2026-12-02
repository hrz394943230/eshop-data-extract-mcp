import { starAnalysisLimit, type StarAnalysisScope } from './taobao-star-analysis.js';

export const starSearchWordsPath = '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.searchwords.json';
export type StarSearchWordsResult = StarAnalysisScope & {
  contentId: string | null;
  kind: 'search_words';
  rows: Array<{ keyword: string | null; weight: string | null }>;
};

export const starSearchWordsBrowserFunctions = () => String.raw`
  function searchWordsView(routeId) {
    const context = starAnalysisView(routeId, analysisTab);
    if (!context?.component) return context;
    const { order, surface: pane, component } = context;
    const hook = own(component, 'memoizedState');
    if (!hook || !Object.hasOwn(hook, 'memoizedState')) return null;
    const selection = analysisContentSelection(hook, order.media, order.media === 'RED_BOOK' ? [] : analysisSelectors(component, pane));
    if (!selection) return null;
    return { ...context, settings: selection };
  }

  async function readStarSearchWords(order, settings, read) {
    const { contentId } = settings;
    const eventId = order.displayOrderId;
    const confirmed = await confirmAnalysisContent(order, contentId, read);
    if (confirmed !== true) return confirmed;
    const result = await read(${JSON.stringify(starSearchWordsPath)}, { eventId, contentId: contentId ?? undefined },
      'PAGE_READ_FAILED', false, 'data');
    if (result.failure) return result;
    const rows = result.model;
    if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
    if (![result.scope, ...rows].every(entry => analysisScopeMatches(entry, order, contentId))) return fail('IDENTITY_MISMATCH');
    return { kind: 'search_words', orderId: order.orderId, displayOrderId: eventId, media: order.media, contentId,
      rows: rows.map(row => ({ keyword: fieldText(own(row, 'searchWord')), weight: effectValue(own(row, 'value')) })) };
  }
`;

import { starAnalysisLimit, type StarAnalysisScope } from './taobao-star-analysis.js';

export const starTopItemsPath = '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.top.items.json';
export type StarTopItemsResult = StarAnalysisScope & {
  kind: 'top_items';
  rows: Array<{
    itemId: string | null;
    itemTitle: string | null;
    itemType: '任务商品' | '其他商品' | null;
    itemUrl: string | null;
    imageUrl: string | null;
  }>;
};

export const starTopItemsBrowserFunctions = () => String.raw`
  function topItemsView(routeId) {
    const context = starAnalysisView(routeId, analysisTab);
    return context?.component ? { ...context, settings: { contentId: null } } : context;
  }

  async function readStarTopItems(order, read) {
    const result = await read(${JSON.stringify(starTopItemsPath)}, { eventId: order.displayOrderId }, 'PAGE_READ_FAILED', false, 'data');
    if (result.failure) return result;
    const rows = result.model;
    if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
    if (![result.scope, ...rows].every(row => analysisScopeMatches(row, order, null))) return fail('IDENTITY_MISMATCH');
    const urlText = value => typeof value === 'string' && value.length <= 2048 ? value : null;
    return { kind: 'top_items', orderId: order.orderId, displayOrderId: order.displayOrderId, media: order.media,
      rows: rows.map(row => {
        const flag = own(row, 'belongToEvent');
        const label = flag == null || ['boolean', 'number', 'string'].includes(typeof flag) ? flag ? '任务商品' : '其他商品' : null;
        return { itemId: analysisContentId(own(row, 'itemId')), itemTitle: fieldText(own(row, 'itemTitle')), itemType: label,
          itemUrl: urlText(own(row, 'itemUrl')), imageUrl: urlText(own(row, 'pictureUrl')) };
      }) };
  }
`;

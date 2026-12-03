import { starConfiguredColumnsBrowserFunctions, type StarConfiguredColumn } from './taobao-star-report-columns.js';
import type { StarEffectFilter } from './taobao-star-effect.js';

const creatorConfigPath = '/api/report/render/config/get';
const creatorRowsPath = '/api/report/multiscene/query/detail/data';
const creatorStatusPath = '/api/kox/status/list';

export const starCreatorInfoCookiePaths = [creatorStatusPath];
export const starCreatorInfoPageSize = 50;
export const starCreatorInfoMaxPage = Math.floor(Number.MAX_SAFE_INTEGER / starCreatorInfoPageSize);

type StarCreatorItem = { item_id: string | null; item_name: string | null; expired: boolean };
type StarCreatorEntry = { label: string; value: string | boolean };
export type StarCreatorCell = string | boolean | string[] | StarCreatorItem | StarCreatorEntry[] | null;
export type StarCreatorInfoQuery = { page?: number };
export type StarCreatorInfoResult = {
  kind: 'creator_info';
  orderId: string;
  displayOrderId: string;
  media: string;
  page: number;
  totalCount: number;
  filters: Record<string, StarEffectFilter>;
  columns: StarConfiguredColumn[];
  rows: StarCreatorCell[][];
};

const creatorSelections = ['nick', 'koxId', 'koxStatusCode', 'koxTypeEqual', 'authorizedEqual',
  'contentAuditStatusEqual', 'contentPassBackEqual', 'draftAuditStatusEqual', 'itemStatusValuesEqual'];
const creatorRanges = ['coopEcpe', 'coopEcpm', 'expectedCpe', 'expectedCpm', 'persEcpe', 'persEcpm',
  ...['Pers', 'Coop'].flatMap(kind => ['30d', '90d'].flatMap(days => [
    'Count', 'InteractionCountAvg', 'InteractionsMedian', 'PlayCountAvg', 'PlayCountMedian',
  ].map(metric => 'content' + kind + metric + days)))];
const creatorDistributions = ['Age', 'Device', 'Gender', 'Region'].map(dimension => 'fans' + dimension + 'Distribution');
export const starCreatorInfoFilterKeys = [...creatorSelections, ...creatorRanges.flatMap(key => [key + 'Min', key + 'Max']),
  ...creatorDistributions.flatMap(key => [key + 'Min', key + 'Max', key + 'Enum'])];

export const starCreatorInfoBrowserFunctions = () => String.raw`
  const creatorFilterKeys = new Set(${JSON.stringify(starCreatorInfoFilterKeys)});
  const creatorPageSize = ${starCreatorInfoPageSize};
  const creatorMaxPage = ${starCreatorInfoMaxPage};
  const creatorLinkTypes = ['url', 'shortUrl', 'urlList', 'shortUrlList'];
  ${starConfiguredColumnsBrowserFunctions()}

  function validCreatorProductKey(value) {
    return value == null || (typeof value === 'string' && boundedScalar(value)) || Number.isSafeInteger(value);
  }
  function sameCreatorProductKey(left, right) {
    return validCreatorProductKey(right) && (left === right || (left != null && right != null && String(left) === String(right)));
  }

  function creatorFilterState(component) {
    const candidates = [];
    let hook = own(component, 'memoizedState');
    for (let depth = 0; hook && depth < 128; depth++, hook = own(hook, 'next')) {
      const state = own(hook, 'memoizedState');
      if (record(state) && Object.hasOwn(state, 'pageNo') && Object.hasOwn(state, 'pageSize')) candidates.push(state);
    }
    if (hook || candidates.length !== 1) return null;
    const { pageNo: page, pageSize, ...raw } = candidates[0];
    if (!Number.isSafeInteger(page) || page < 1 || page > creatorMaxPage || pageSize !== creatorPageSize) return null;
    const entries = Object.entries(raw).filter(([, value]) => value !== undefined);
    if (entries.some(([key, value]) => !creatorFilterKeys.has(key) || !boundedScalar(value) ||
        (['koxId', 'nick'].includes(key) && typeof value !== 'string'))) return null;
    return { page, filters: Object.fromEntries(entries) };
  }

  function creatorTable(component, surface, page) {
    const pending = component.child ? [component.child] : [], found = [];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const props = own(fiber, 'memoizedProps');
      if (own(props, 'primaryKey') === 'eventKoxUniqId' &&
          own(own(props, 'paginationProps'), 'pageSizeSelector') === false &&
          Array.isArray(own(props, 'dataSource')) && isVisibleSubtree(fiber, surface)) {
        found.push(props);
        continue;
      }
      if (fiber.child && !(fiber.stateNode instanceof Element && !surface.contains(fiber.stateNode))) pending.push(fiber.child);
    }
    if (pending.length || found.length !== 1) return null;
    const [table] = found;
    const pagination = own(table, 'pagination');
    return starPageCount(own(pagination, 'current')) === page && starPageCount(own(pagination, 'pageSize')) === creatorPageSize
      ? configuredReportColumns(own(table, 'columns')) : null;
  }

  function creatorInfoView(routeId) {
    const context = starOrderTab(routeId, 'koxInfo');
    if (!context?.tabHost) return context;
    const { tabHost, surface, order } = context;
    const owner = own(tabHost, 'child'), component = own(owner, 'child');
    if (!component || owner.sibling || component.sibling || !positiveId(order.ext.projectId)) return null;
    for (const fiber of [owner, component]) {
      const props = own(fiber, 'memoizedProps');
      const visibleOrder = orderScope(own(props, 'orderInfo'));
      if (!visibleOrder?.canRead || !sameOrder(visibleOrder, order) || own(props, 'isMatchingEvent') !== false ||
          own(props, 'eventId') != null || positiveId(own(props, 'orderId')) !== order.orderId ||
          own(props, 'mediaId') !== order.media) return null;
    }
    const state = creatorFilterState(component);
    if (!state) return null;
    const columns = creatorTable(component, surface, state.page);
    return columns?.length ? { ...context, settings: { ...state, projectId: order.ext.projectId,
      productUniqueKey: order.ext.productUniqueKey, columns } } : null;
  }

  function creatorCell(row, column) {
    const value = own(row, column.key);
    const plain = entry => typeof entry === 'string' && entry.trim() && entry.length <= 2048 ? entry : null;
    if (column.key === 'itemInfo') {
      if (!record(value)) return null;
      return { item_id: positiveId(own(value, 'itemId')), item_name: fieldText(own(value, 'itemName')),
        expired: !!own(value, 'repeatFlag') };
    }
    if (['urlList', 'shortUrlList'].includes(column.displayType)) {
      return Array.isArray(value) && value.length <= 32 ? value.map(plain).filter(entry => entry !== null) : null;
    }
    if (column.displayType === 'jsonToNRows') {
      if (typeof value !== 'string' || value.length > 32768) return null;
      let parsed;
      try {
        parsed = JSON.parse(value, (_key, entry, context) => typeof entry === 'number' ? context?.source ?? null : entry);
      } catch { return null; }
      if (!record(parsed)) return null;
      const entries = Object.entries(parsed);
      if (entries.length > 32) return null;
      return entries.sort(([left], [right]) => left.localeCompare(right)).flatMap(([label, entry]) => {
        const cell = typeof entry === 'boolean' ? entry : plain(entry);
        return fieldText(label) && !configuredColumnPrivateKey(label) && cell !== null
          ? [{ label, value: cell }] : [];
      });
    }
    if (typeof value === 'boolean') return creatorLinkTypes.includes(column.displayType) ? null : value;
    return plain(value);
  }

  function creatorResponseMatches(entry, orderId, projectId, productKey) {
    const orderEcho = own(entry, 'orderId'), projectEcho = own(entry, 'projectId');
    return (orderEcho == null || positiveId(orderEcho) === orderId) &&
      (projectEcho == null || positiveId(projectEcho) === projectId) &&
      (!Object.hasOwn(entry, 'productUniqueKey') || sameCreatorProductKey(productKey, own(entry, 'productUniqueKey')));
  }

  async function readStarCreatorInfo(current, settings, query, read) {
    const roleName = fieldText(mounted.roleName);
    if (!roleName) return fail('AUTH_UNVERIFIED');
    const serviceProvider = roleName === '服务商';
    const bizType = serviceProvider ? 'selfOfficial_oneSPKoxInfo_detail' : 'selfOfficial_oneSellerKoxInfo_detail';
    const orderId = current.orderId;
    const projectId = positiveId(current.ext.projectId);
    const matches = entry => creatorResponseMatches(entry, orderId, projectId, settings.productUniqueKey);
    const { koxId, ...filters } = settings.filters;
    const ext = { projectId: settings.projectId, productUniqueKey: settings.productUniqueKey, ...filters, orderId };
    if (koxId && serviceProvider && koxId.includes(',')) ext.koxIds = koxId.replace(/ /g, '').split(',').filter(Boolean);
    else if (koxId) ext.koxId = koxId;
    const wire = JSON.stringify(ext);
    if (csrf !== 'test' && wire.includes(csrf)) return fail('AUTH_UNVERIFIED');

    const status = own(filters, 'koxStatusCode');
    if (status !== null && status !== undefined) {
      const directory = await read(${JSON.stringify(creatorStatusPath)}, { version: 2, orderId,
        statusTypeList: roleName === '官方' ? [0, 1, 2] : [0] });
      if (directory.failure) return directory;
      if (!matches(directory.model)) return fail('IDENTITY_MISMATCH');
      const list = own(directory.model, 'koxStatusList');
      if (!Array.isArray(list) || list.length > 128) return fail('PAGE_READ_FAILED');
      if (list.filter(option => own(option, 'statusCode') === status).length !== 1) return null;
    }
    const config = await read(${JSON.stringify(creatorConfigPath)}, { bizType,
      ext: JSON.stringify({ productUniqueKey: settings.productUniqueKey }) });
    if (config.failure) return config;
    if (!matches(config.model)) return fail('IDENTITY_MISMATCH');
    const columns = configuredReportColumns(own(config.model, 'columns'));
    if (!columns) return fail('PAGE_READ_FAILED');
    if (JSON.stringify(columns) !== JSON.stringify(settings.columns)) return null;

    const page = query.page ?? settings.page;
    const result = await read(${JSON.stringify(creatorRowsPath)}, { bizType, mediaType: 'SELF_OFFICIAL', ext: wire,
      pageNo: page, pageSize: creatorPageSize }, 'PAGE_READ_FAILED', true, 'model', false);
    if (result.failure) return result;
    const model = result.model;
    const entries = own(model, 'result');
    const totalCount = starPageCount(own(model, 'totalCount'));
    const pageEcho = own(model, 'pageNo'), sizeEcho = own(model, 'pageSize');
    if (totalCount === null || (pageEcho != null && starPageCount(pageEcho) !== page) ||
        (sizeEcho != null && starPageCount(sizeEcho) !== creatorPageSize) || !Array.isArray(entries) ||
        entries.length !== Math.min(creatorPageSize, Math.max(0, totalCount - (page - 1) * creatorPageSize)) ||
        !entries.every(record)) return fail('PAGE_READ_FAILED');
    if (![model, ...entries].every(matches)) return fail('IDENTITY_MISMATCH');
    return { kind: 'creator_info', orderId, displayOrderId: current.displayOrderId, media: current.media, page, totalCount,
      filters: settings.filters, columns, rows: entries.map(row => columns.map(column => creatorCell(row, column))) };
  }
`;

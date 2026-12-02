import type { StarEffectFilter } from './taobao-star-effect.js';

const promotionTabs = '/openapi/param2/1/gateway.unionpub/union.adstar.multi.scene.query.tab.data.json';
const feedTabs = '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.databatch.tab.display.json';
const promotionRows = '/api/report/multiscene/query/detail/data';
const feedRows = '/api/report/multiscene/detail/data/get';

export const starEffectDetailPaths = [promotionTabs, feedTabs, promotionRows, feedRows];
export const starNamedIdentifiers = { campaignName: 'campaignId', unitName: 'unitId', creativeName: 'creativeId', eventName: 'eventId' } as const;
export type StarEffectDetailQuery = { page?: number; pageSize?: number };
export type StarEffectDetailResult = {
  kind: 'effect_details';
  orderId: string;
  displayOrderId: string;
  variant: 'promotion' | 'feed_delivery' | 'feed_effect';
  media: string;
  dimension: { key: string; label: string };
  startTime: string;
  endTime: string;
  updatedAt: string | null;
  filters: Record<string, StarEffectFilter>;
  contentSearch: { key: 'contentId' | 'subEventId'; value: string } | null;
  sort: { key: string; direction: 'asc' | 'desc' } | null;
  page: number;
  pageSize: number;
  totalCount: number;
  columns: Array<{ key: string; title: string; group: string | null; displayType: string | null; definition: string | null }>;
  rows: Array<{ cells: Array<string | boolean | null>; identifiers: Record<string, string> }>;
};

// Composed with the Star effect browser reader so order ownership, filters and errors use the same checks.
export const starEffectDetailBrowserFunctions = (configPath: string, filtersPath: string, pageSizes: readonly number[]) => String.raw`
  const detailModes = {
    promotion: ['selfOfficial_orderInfo_detail', ${JSON.stringify(promotionTabs)}, ${JSON.stringify(promotionRows)}],
    feed_delivery: ['feed_eventMediaData_detail', ${JSON.stringify(feedTabs)}, ${JSON.stringify(feedRows)}],
    feed_effect: ['feed_eventEffectData_detail', ${JSON.stringify(feedTabs)}, ${JSON.stringify(feedRows)}],
  };
  const detailPageSizes = ${JSON.stringify(pageSizes)};
  const timePattern = /^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
  const namedIdentifiers = ${JSON.stringify(starNamedIdentifiers)};
  const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

  function detailDateTime(value) {
    if (typeof value === 'string') {
      const candidate = effectDay(value) ? effectDay(value) + ' 00:00:00' : value;
      return timePattern.test(candidate) && effectDay(candidate.slice(0, 10)) ? candidate : null;
    }
    // The ordinary view stores Moment instances in its independent detail date range.
    const date = own(value, '_d');
    if (own(value, '_isAMomentObject') !== true || !(date instanceof Date) || !Number.isFinite(Date.prototype.getTime.call(date))) return null;
    const utc = own(value, '_isUTC') === true ? 'UTC' : '';
    const part = (name, delta = 0) => String(Date.prototype['get' + utc + name].call(date) + delta).padStart(2, '0');
    return detailDateTime(part('FullYear') + '-' + part('Month', 1) + '-' + part('Date') + ' ' +
      part('Hours') + ':' + part('Minutes') + ':' + part('Seconds'));
  }
  function detailHooks(fiber, count) {
    const values = [];
    let hook = own(fiber, 'memoizedState');
    for (let i = 0; hook && i < count; i++, hook = own(hook, 'next')) values.push(own(hook, 'memoizedState'));
    return values.length === count ? values : [];
  }
  function detailControls(owner, branch, bizType, feed) {
    const controls = [];
    const pending = owner.child ? [owner.child] : [];
    for (let walked = 0; pending.length && walked < 2048; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      if (fiber.child) pending.push(fiber.child);
      if (fiber.stateNode instanceof Element || fiber.tag === 10) continue;
      const props = own(fiber, 'memoizedProps');
      if (own(props, 'bizType') === bizType && own(props, 'disabled') !== true && record(own(props, 'filterValue')) &&
          typeof own(props, 'onFilterChange') === 'function' && (!feed || isVisibleSubtree(fiber, branch))) controls.push({ fiber, props });
    }
    return pending.length === 0 ? controls : null;
  }
  function mountedDetailTable(owner, branch, order) {
    const props = own(owner, 'memoizedProps');
    const variant = !order.feed ? 'promotion' : { media: 'feed_delivery', effect: 'feed_effect' }[own(props, 'dataType')];
    if (!variant || !Object.hasOwn(detailModes, variant)) return null;
    const [bizType] = detailModes[variant];
    const extra = own(props, 'extraParam');
    const dimensionValue = order.feed ? own(props, 'dataBatch') : own(extra, 'dataBatch');
    const dimension = code(dimensionValue);
    if (!dimension || (order.feed ?
      positiveId(own(props, 'eventId')) !== order.displayOrderId || own(props, 'mediaType') !== order.media :
      own(props, 'detailDataBizType') !== bizType || own(props, 'renderBizType') !== bizType ||
        own(props, 'filterBizType') !== bizType || own(props, 'hasTimeRange') !== true)) return null;
    const hooks = detailHooks(owner, order.feed ? 5 : 9);
    const [time, active, page, pageSize, rawSort] = order.feed ? hooks : [hooks[3], hooks[0], hooks[6], hooks[7], hooks[8]];
    if (!Array.isArray(time) || time.length !== 2 || !record(active) || !Number.isSafeInteger(page) || page < 1 ||
        !detailPageSizes.includes(pageSize) || !Number.isSafeInteger(page * pageSize)) return null;
    const startDay = order.feed ? effectDay(time[0]) : null;
    const endDay = order.feed ? effectDay(time[1]) : null;
    const startTime = order.feed ? startDay && startDay + ' 00:00:00' : detailDateTime(time[0]);
    const endTime = order.feed ? endDay && endDay + ' 23:59:59' : detailDateTime(time[1]);
    if (!startTime || !endTime || startTime > endTime) return null;
    const sortType = own(rawSort, 'sortType'), sortItem = own(rawSort, 'sortItem');
    if (!['', 'default', 'asc', 'desc'].includes(sortType) || typeof sortItem !== 'string' ||
        (sortItem && (!keyPattern.test(sortItem) || sensitiveKey.test(sortItem))) ||
        ((sortType === 'asc' || sortType === 'desc') && !sortItem) || (!sortType && sortItem)) return null;
    const wireSort = { orderByColumn: sortType === 'default' ? null : sortItem,
      orderByDirection: sortType === 'default' ? null : sortType };
    const sort = sortType === 'asc' || sortType === 'desc' ? { key: sortItem, direction: sortType } : null;

    const scope = {};
    const configScope = {};
    let contentSearch = null;
    if (!order.feed) {
      const nativeScope = own(props, 'extExtraParam'), nativeConfig = own(props, 'renderExtParam');
      if (!record(nativeScope) || !record(nativeConfig) || own(nativeScope, 'dataBatch') !== dimensionValue ||
          own(nativeConfig, 'dataBatch') !== dimensionValue || own(nativeConfig, 'settleSeqId') !== undefined ||
          !['settleSeqId', ...scopeKeys].every(key => String(own(nativeScope, key) ?? '') === String(order.ext[key] ?? '')) ||
          !scopeKeys.every(key => String(own(nativeConfig, key) ?? '') === String(order.ext[key] ?? ''))) return null;
      for (const key of ['settleSeqId', ...scopeKeys, 'dataBatch']) {
        const wire = own(nativeScope, key), config = own(nativeConfig, key);
        if ((wire !== undefined && !boundedScalar(wire)) || (config !== undefined && !boundedScalar(config))) return null;
        if (wire !== undefined) scope[key] = wire;
        if (config !== undefined) configScope[key] = config;
      }
      const term = hooks[4], field = hooks[5];
      const allowSearch = dimension === 'content' && own(props, 'hasSearch') === true && own(props, 'searchKey') === 'contentId';
      if (term) {
        if (!allowSearch || !['contentId', ...(order.media === 'ZHIHU' ? ['subEventId'] : [])].includes(field) ||
            typeof term !== 'string' || !identifierPattern.test(term)) return null;
        scope[field] = term;
        contentSearch = { key: field, value: term };
      } else if (term !== '') return null;
    }
    const reserved = { ...order.ext, ...scope, dataBatch: dimension, contentId: null, subEventId: null };
    const filters = activeFilters(active, reserved);
    const expectControl = !order.feed || dimensionValue !== 0;
    const controls = detailControls(owner, branch, bizType, order.feed);
    if (!filters || !controls || controls.length !== Number(expectControl)) return null;
    let search = {};
    if (expectControl) {
      const [control] = controls;
      if (!sameFilters(activeFilters(own(control.props, 'filterValue'), reserved), filters) ||
          own(own(control.props, 'extraParam'), 'dataBatch') !== dimensionValue) return null;
      if (order.feed) {
        const controlTime = own(control.props, 'time');
        if (!Array.isArray(controlTime) || controlTime.length !== 2 || effectDay(controlTime[0]) !== startDay ||
            effectDay(controlTime[1]) !== endDay || positiveId(own(control.props, 'eventId')) !== order.displayOrderId ||
            own(control.props, 'mediaType') !== order.media) return null;
      } else if (!Object.keys(scope).every(key => String(own(own(control.props, 'extExtraParam'), key) ?? '') === String(scope[key] ?? ''))) {
        return null;
      }
      search = filterSearch(control.fiber, reserved, filters, order.feed);
    } else if (Object.keys(filters).length) {
      return null;
    }
    return search && isVisibleSubtree(owner, branch) ? { variant, dimension, dimensionValue, startTime, endTime, page, pageSize,
      sort, wireSort, scope, configScope, filters, search, contentSearch, expectControl } : null;
  }
  function effectDetailSettings(host, branch, order) {
    const pending = host.child ? [host.child] : [];
    const found = [];
    for (let seen = 0; pending.length && seen < 4096; seen++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      if (fiber.child) pending.push(fiber.child);
      if (fiber.stateNode instanceof Element || fiber.tag === 10) continue;
      const settings = mountedDetailTable(fiber, branch, order);
      if (settings) found.push(settings);
    }
    return pending.length === 0 && found.length === 1 ? found[0] : null;
  }
  function detailColumns(model) {
    const root = own(model, 'columns');
    if (!Array.isArray(root) || root.length > 150) return null;
    const columns = [];
    const seen = new Set();
    let walked = 0;
    function visit(node, group, depth) {
      if (!record(node) || depth > 16 || ++walked > 2048) return false;
      if (own(node, 'visible') === false || own(node, 'hidden') === true) return true;
      const children = own(node, 'children');
      const title = fieldText(own(node, 'title'));
      if (children != null) return Array.isArray(children) && children.every(child => visit(child, title ?? group, depth + 1));
      const key = own(node, 'dataIndex');
      if (typeof key !== 'string' || !keyPattern.test(key) || !title || seen.has(key)) return false;
      seen.add(key);
      if (sensitiveKey.test(key) && key !== 'eventId') return true;
      if (columns.length >= 150) return false;
      columns.push({ key, title, group, displayType: code(own(node, 'dataType')), definition: effectTip(own(node, 'tips')),
        sortKey: depth === 0 ? own(node, 'sortKey') || key : null, displayedId: depth === 0 ? own(namedIdentifiers, key) ?? null : null });
      return true;
    }
    return root.every(node => visit(node, null, 0)) ? columns : null;
  }
  function detailCell(value, displayType) {
    if (typeof value === 'boolean') return value;
    if (typeof value !== 'string' || value.length > 2048) return null;
    if (displayType === 'url' || /^https?:\/\//i.test(value)) {
      try {
        const url = new URL(value);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
        url.search = '';
        url.hash = '';
        return url.href.length <= 2048 ? url.href : null;
      } catch { return null; }
    }
    return value;
  }
  async function readStarEffectDetails(current, settings, query, read) {
    const [bizType, tabsPath, rowsPath] = detailModes[settings.variant];
    const date = { startTime: settings.startTime, endTime: settings.endTime };
    const tabs = await read(tabsPath, current.feed ? { eventId: current.displayOrderId } : { bizType });
    if (tabs.failure) return tabs;
    if (!Array.isArray(tabs.model) || tabs.model.length > 64) return fail('PAGE_READ_FAILED');
    const matches = tabs.model.filter(tab => code(own(tab, 'value')) === settings.dimension);
    const label = matches.length === 1 && own(matches[0], 'value') === settings.dimensionValue ?
      fieldText(own(matches[0], 'label')) : null;
    if (!label) return null;

    const common = { bizType, dataBatch: settings.dimensionValue };
    const media = current.feed ? { mediaType: current.media } : {};
    const event = current.feed ? { eventId: current.displayOrderId } : {};
    const ext = JSON.stringify({ ...settings.scope, ...settings.filters });
    const filterExt = JSON.stringify({ ...settings.scope, ...settings.filters, ...settings.search });
    const configExt = JSON.stringify({ ...settings.filters, ...settings.configScope });
    if (csrf !== 'test' && [ext, filterExt].some(value => value.includes(csrf))) return fail('AUTH_UNVERIFIED');
    if (settings.expectControl) {
      const filterRequest = current.feed ? { ...common, ...media, ...event, ...date } : common;
      const filterConfig = await read(${JSON.stringify(filtersPath)}, { ...filterRequest, ext: filterExt });
      if (filterConfig.failure) return filterConfig;
      if (!confirmedFilters(filterConfig.model, settings.filters)) return null;
    }
    const config = await read(${JSON.stringify(configPath)}, { ...common, ...(current.feed ? { ...media, ...date } : {}), ext: configExt });
    if (config.failure) return config;
    const columns = detailColumns(config.model);
    if (!columns) return fail('PAGE_READ_FAILED');
    const sortItems = own(config.model, 'sortItems') ?? [];
    if (!Array.isArray(sortItems) || (settings.sort && !columns.some(column => column.sortKey === settings.sort.key &&
        sortItems.includes(column.key)))) return null;
    const page = query.page ?? 1, pageSize = query.pageSize ?? settings.pageSize;
    if (!Number.isSafeInteger(page * pageSize)) return fail('REPORT_FILTER_INVALID');
    const result = await read(rowsPath, { ...common, ...media, ...event, ...date, ext, pageNo: page, pageSize,
      ...settings.wireSort }, 'PAGE_READ_FAILED', true);
    if (result.failure) return result;
    const wireTotal = own(result.model, 'totalCount');
    const totalCount = typeof wireTotal === 'string' && /^\d{1,16}$/.test(wireTotal) ? Number(wireTotal) : NaN;
    const entries = own(result.model, 'result');
    if (!Number.isSafeInteger(totalCount) || totalCount < 0 || !Array.isArray(entries) || !entries.every(record) ||
        entries.length !== Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize)) ||
        (entries.length > 0 && columns.length === 0)) return fail('PAGE_READ_FAILED');
    const visibleIds = current.feed ? columns.flatMap(column => column.displayedId ? [column.displayedId] : []) : [];
    const rows = entries.map(row => ({
      cells: columns.map(column => detailCell(own(row, column.key), column.displayType)),
      identifiers: Object.fromEntries(visibleIds.flatMap(key => {
        const id = own(row, key);
        return typeof id === 'string' && identifierPattern.test(id) ? [[key, id]] : [];
      })),
    }));
    return { kind: 'effect_details', orderId: current.orderId, displayOrderId: current.displayOrderId, media: current.media,
      variant: settings.variant, dimension: { key: settings.dimension, label }, startTime: settings.startTime, endTime: settings.endTime,
      updatedAt: current.feed && settings.expectControl ? fieldText(own(entries[0], 'lastUpdateTime')) : null,
      filters: settings.filters,
      contentSearch: settings.contentSearch, sort: settings.sort, page, pageSize, totalCount,
      columns: columns.map(({ sortKey, displayedId, ...column }) => column), rows };
  }
`;

export const starFeedProductsPath = '/api/one/feed/list';

export type StarFeedProductsQuery = { page?: number; pageSize?: number };
export type StarFeedProductsResult = {
  kind: 'feed_products';
  orderId: string;
  displayOrderId: string;
  media: string;
  page: number;
  pageSize: number;
  totalCount: number;
  statusFilter: { value: string | number; label: string | null } | null;
  rows: Array<{
    name: string | null;
    propertyName: string | null;
    statusLabel: string | null;
    budgetAmountText: string | null;
    targetDeliveryAmountText: string | null;
  }>;
};

export const starFeedProductBrowserFunctions = (filtersPath: string, pageSizes: readonly number[]) => String.raw`
  const feedProductPageSizes = ${JSON.stringify(pageSizes)};
  function feedProductStatus(value) {
    return Number.isSafeInteger(value) || (typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value));
  }
  function feedProductOptions(value) {
    if (!Array.isArray(value) || value.length > 100 || !value.every(record)) return null;
    const options = value.map(item => ({ value: own(item, 'value'), label: fieldText(own(item, 'label')) }));
    return options.every(option => feedProductStatus(option.value)) && new Set(options.map(option => option.value)).size === options.length
      ? options : null;
  }
  function feedProductView(routeId) {
    const context = starOrderTab(routeId, 'feedProduct');
    if (!context?.tabHost) return context;
    const { surface, tabHost } = context;
    const component = own(tabHost, 'child');
    if (!component || component.sibling || positiveId(own(own(component, 'memoizedProps'), 'orderId')) !== routeId) return null;
    const loading = own(component, 'memoizedState');
    const pageHook = own(loading, 'next');
    const pageSizeHook = own(pageHook, 'next');
    const statusHook = own(pageSizeHook, 'next');
    const page = starPageCount(own(pageHook, 'memoizedState')), pageSize = starPageCount(own(pageSizeHook, 'memoizedState'));
    const status = own(statusHook, 'memoizedState');
    if (own(loading, 'memoizedState') !== false || !page || !feedProductPageSizes.includes(pageSize) ||
        !Number.isSafeInteger(page * pageSize) || !feedProductStatus(status)) return null;
    const controls = [];
    const pending = component.child ? [component.child] : [];
    for (let count = 0; pending.length && count < 4096; count++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      if (fiber.child) pending.push(fiber.child);
      const props = own(fiber, 'memoizedProps');
      if (own(own(fiber, 'elementType'), 'displayName') === 'MuxSelect' && own(props, 'label') === '任务状态:' &&
          isVisibleSubtree(fiber, surface)) controls.push(props);
    }
    if (pending.length || controls.length !== 1 || own(controls[0], 'value') !== status) return null;
    const options = feedProductOptions(own(controls[0], 'dataSource'));
    return options ? { ...context, surface, settings: { page, pageSize, status, options } } : null;
  }
  async function readStarFeedProducts(current, settings, query, read) {
    const page = query.page ?? settings.page, pageSize = query.pageSize ?? settings.pageSize;
    if (!Number.isSafeInteger(page * pageSize)) return fail('REPORT_FILTER_INVALID');
    const directory = await read(${JSON.stringify(filtersPath)}, { bizType: 'selfOfficial_oneFeedPlan_list' });
    if (directory.failure) return directory;
    const filters = own(directory.model, 'filters') ?? [];
    if (!Array.isArray(filters) || filters.length > 64 || !filters.every(record)) return fail('PAGE_READ_FAILED');
    const statusFields = filters.filter(filter => own(filter, 'dataKey') === 'statusName');
    if (statusFields.length > 1) return fail('PAGE_READ_FAILED');
    const source = own(statusFields[0], 'dataSource') ?? [];
    const options = feedProductOptions(source);
    if (!options) return fail('PAGE_READ_FAILED');
    if (JSON.stringify(options) !== JSON.stringify(settings.options)) return null;
    const selected = options.find(option => option.value === settings.status);
    const fallback = own(source.find(item => !!own(item, 'isDefault')), 'value') || '';
    if (!selected && (settings.status !== '' || fallback !== '')) return null;
    if (typeof settings.status === 'string' && csrf !== 'test' && settings.status.includes(csrf)) return fail('AUTH_UNVERIFIED');
    const response = await read(${JSON.stringify(starFeedProductsPath)}, { orderId: current.orderId, statusName: settings.status, pageNo: page, pageSize });
    if (response.failure) return response;
    const { model } = response;
    const totalCount = starPageCount(own(model, 'totalCount'));
    const echoedOrder = own(model, 'orderId');
    if (echoedOrder != null && positiveId(echoedOrder) !== current.orderId) return fail('IDENTITY_MISMATCH');
    const echoPage = own(model, 'pageNo'), echoSize = own(model, 'pageSize');
    if (totalCount === null || (echoPage != null && starPageCount(echoPage) !== page) ||
        (echoSize != null && starPageCount(echoSize) !== pageSize)) return fail('PAGE_READ_FAILED');
    const expectedRows = Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize));
    const nativeRows = own(model, 'result');
    const entries = nativeRows == null && expectedRows === 0 ? [] : nativeRows;
    if (!Array.isArray(entries) || entries.length !== expectedRows || !entries.every(record)) return fail('PAGE_READ_FAILED');
    if (entries.some(row => own(row, 'orderId') != null && positiveId(own(row, 'orderId')) !== current.orderId)) return fail('IDENTITY_MISMATCH');
    const text = value => {
      const native = fieldText(value);
      return native?.trim() === '--' ? null : native;
    };
    const rows = entries.map(row => ({
      name: text(own(row, 'feedProductName')), propertyName: text(own(row, 'feedProductPropertyName')),
      statusLabel: text(own(row, 'statusDesc')), budgetAmountText: text(own(row, 'feedProductBudget')),
      targetDeliveryAmountText: text(own(row, 'advertisingAmount')),
    }));
    return { kind: 'feed_products', orderId: current.orderId, displayOrderId: current.displayOrderId, media: current.media,
      page, pageSize, totalCount, statusFilter: selected ?? null, rows };
  }
`;

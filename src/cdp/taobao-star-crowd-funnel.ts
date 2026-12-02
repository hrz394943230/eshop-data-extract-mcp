import { starAnalysisLimit, type StarAnalysisScope } from './taobao-star-analysis.js';
import { starFormattedColumnsBrowserFunctions, starReportControlsBrowserFunctions,
  type StarFormattedColumn, type StarReportFilters } from './taobao-star-report-columns.js';

const funnelType = 'selfOfficial_businessOrderBuyerFunnel_detail';
const searchType = 'selfOfficial_umpOrderFinalCrowdSearch_list';
const detailTypes = {
  funnel: 'selfOfficial_businessOrderBuyerFunnelDetail_detail', search: 'selfOfficial_umpOrderFinalCrowdSearch_detail',
} as const;
const frameworkPath = '/api/order/annual/framework/get';
const dimensionsPath = '/openapi/param2/1/gateway.unionpub/union.adstar.multi.scene.query.tab.data.json';
const configPath = '/api/report/render/config/get';
const rowsPath = '/api/report/multiscene/detail/data/get';
const searchPath = '/api/report/multiscene/list/data/get';
const funnelMedia = 'SELF_OFFICIAL';
export const starCrowdFunnelCookiePaths = [frameworkPath, dimensionsPath];

type StarCrowdDetailSelection = {
  dimension: string | number;
  label: string;
  start: string;
  end: string | null;
  filters: StarReportFilters;
  page: number;
  pageSize: number;
  orderByColumn: string | null;
  orderByDirection: '' | 'asc' | 'desc' | null;
};
export type StarCrowdFunnelSelection = {
  filters: StarReportFilters;
  detail: StarCrowdDetailSelection | null;
  annual: boolean | number | string;
  businessMode: string | number | null;
  saleType: string | number | null;
};
type StarCrowdReport = StarAnalysisScope & StarCrowdFunnelSelection & {
  detailReport: { label: string; columns: StarFormattedColumn[]; rows: Array<Array<string | boolean | null>>; total: number } | null;
};
export type StarCrowdFunnelResult = StarCrowdReport & {
  kind: 'crowd_funnel';
  stages: Array<{ column: StarFormattedColumn; count: string | null; ratePercent: string | null }>;
};
export type StarCrowdSearchResult = StarCrowdReport & {
  kind: 'crowd_search';
  words: Array<{ word: string | null; searchPv: string | null }>;
};

export const starCrowdAnalysisBrowserFunctions = (view: keyof typeof detailTypes) => String.raw`
  ${starFormattedColumnsBrowserFunctions()}
  ${starReportControlsBrowserFunctions()}
  const isCrowdSearch = ${view === 'search'};
  const chartType = ${JSON.stringify(view === 'search' ? searchType : funnelType)}, detailType = ${JSON.stringify(detailTypes[view])};
  const funnelMedia = ${JSON.stringify(funnelMedia)};
  const crowdSubtab = ${JSON.stringify(view === 'search' ? 'crowdSearchWordsAnalysis' : 'crowdFunnelChart')};
  const crowdAnnualFlag = value => [true, false, 0, 1, '0', '1'].includes(value);
  const crowdTime = value => typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value) && !!effectDay(value.slice(0, 10));
  const crowdColumns = input => formattedReportColumns(input)?.filter(column => column.displayType !== 'ossFile');
  const crowdDimension = value => code(value) && (typeof value === 'string' || Number.isSafeInteger(value));
  const crowdWireFields = ['hasAnnualFramework', 'annual_framework_brand', 'mediaType', 'bizType',
    'dataBatch', 'startTime', 'endTime', 'orderByColumn', 'orderByDirection', 'pageNo', 'pageSize', 'saleType', 'businessMode'];
  function crowdHooks(fiber, count) {
    const values = [];
    for (let hook = own(fiber, 'memoizedState'); hook && values.length < count; hook = own(hook, 'next'))
      values.push(own(hook, 'memoizedState'));
    return values;
  }

  function crowdSourceMatches(value, expected) {
    return record(value) && Object.entries(expected).every(([key, entry]) =>
      key === 'orderId' ? positiveId(own(value, key)) === entry : reportWireMatches(own(value, key), entry));
  }

  function crowdDetailView(drawer, pane, order, framework) {
    const [dimension, annual] = crowdHooks(drawer, 2);
    if (annual !== framework) return null;
    let tabRoot = null;
    const owners = [];
    if (!visitReportSections(drawer, pane, (fiber, props) => {
      if (!tabRoot && Object.hasOwn(props ?? {}, 'activeValue')) tabRoot = fiber;
      if (own(props, 'detailDataBizType') !== detailType) return false;
      if (isVisibleSubtree(fiber, pane)) owners.push(fiber);
      return true;
    }) || !tabRoot || own(own(tabRoot, 'memoizedProps'), 'activeValue') !== dimension) return null;
    if (dimension === '') return owners.length === 0 ? { selection: null, columns: null } : null;
    if (!crowdDimension(dimension) || owners.length !== 1) return null;
    const children = own(own(tabRoot, 'memoizedProps'), 'children');
    if (!Array.isArray(children) || children.length > 100) return null;
    const expected = children.map(child => own(child, 'props')).filter(child => own(child, 'value') === dimension);
    const label = expected.length === 1 ? fieldText(own(expected[0], 'title')) : null;
    if (!label) return null;
    const [owner] = owners, props = own(owner, 'memoizedProps'), extra = own(props, 'extraParam');
    let parent = owner.return;
    for (let depth = 0; parent && parent !== tabRoot && depth < 30; depth++) parent = parent.return;
    if (parent !== tabRoot) return null;
    const { saleType, businessMode } = order.ext;
    const nativeScope = { orderId: order.orderId, businessMode, saleType, hasAnnualFramework: annual };
    if (own(props, 'renderBizType') !== detailType || own(props, 'filterBizType') !== detailType ||
        own(props, 'hasTimeRange') || own(props, 'hasSearch') || own(props, 'apiVersion') || own(props, 'mediaType') ||
        !crowdSourceMatches(own(props, 'extExtraParam'), nativeScope) ||
        !crowdSourceMatches(own(props, 'renderExtParam'), { saleType, hasAnnualFramework: annual }) ||
        own(extra, 'dataBatch') !== dimension) return null;
    const start = own(extra, 'startTime'), end = own(extra, 'endTime');
    const [active,,,,,page,pageSize,sort] = crowdHooks(owner, 8);
    const filters = reportFilterSnapshot(active), sortItem = own(sort, 'sortItem'), sortType = own(sort, 'sortType');
    if (!crowdTime(start) || (isCrowdSearch ? end !== undefined : !crowdTime(end) || start > end) || !filters ||
        reportDateKeys.some(key => Object.hasOwn(filters, key)) ||
        !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 ||
        pageSize > ${starAnalysisLimit} || !Number.isSafeInteger(page * pageSize) ||
        typeof sortItem !== 'string' || (sortItem !== '' && (!keyPattern.test(sortItem) || configuredColumnPrivateKey(sortItem))) ||
        !['', 'asc', 'desc', 'default'].includes(sortType) || (!sortType && sortItem) ||
        (['asc', 'desc'].includes(sortType) && !sortItem)) return null;
    const tables = [], paginations = [];
    if (!visitReportSections(owner, pane, (fiber, tableProps) => {
      const className = own(tableProps, 'className');
      if (className === 'report-table-body' && Array.isArray(own(tableProps, 'columns')) &&
          Array.isArray(own(tableProps, 'dataSource')) && isVisibleSubtree(fiber, pane)) tables.push(tableProps);
      if (className === 'report-table-pagination' && isVisibleSubtree(fiber, pane)) {
        paginations.push(tableProps);
        return true;
      }
      return false;
    }) || tables.length !== 1 || paginations.length !== 1 ||
        own(paginations[0], 'current') !== page || own(paginations[0], 'pageSize') !== pageSize) return null;
    const columns = crowdColumns(own(tables[0], 'columns'));
    return columns?.length ? { selection: { dimension, label, start, end: end ?? null, filters, page, pageSize,
      orderByColumn: sortType === 'default' ? null : sortItem, orderByDirection: sortType === 'default' ? null : sortType }, columns } : null;
  }

  function crowdAnalysisView(routeId) {
    const context = starAnalysisView(routeId, analysisTab);
    if (!context?.component) return context;
    const { order, surface: pane, component } = context;
    const [annual, tab] = crowdHooks(component, 2);
    if (!(isCrowdSearch ? crowdAnnualFlag(annual) : analysisTabEnabled(annual)) ||
        tab !== crowdSubtab || own(own(component.child, 'memoizedProps'), 'activeValue') !== tab) return null;
    const controls = [], drawers = [];
    if (!visitReportSections(component, pane, (fiber, props) => {
      if (own(props, 'bizType') === chartType && record(own(props, 'filterValue'))) {
        const parent = reportControlOwner(fiber, component);
        const filterScope = isCrowdSearch ? { orderId: order.orderId, annual_framework_brand: annual } :
          { orderId: order.orderId, businessMode: order.ext.businessMode };
        if (parent && isVisibleSubtree(parent, pane) &&
            crowdSourceMatches(own(props, 'extExtraParam'), filterScope)) controls.push(props);
        return true;
      }
      if (own(props, 'bizType') === detailType && own(props, 'isTimeRange') === !isCrowdSearch) {
        const supplied = orderScope(own(props, 'data'));
        if (supplied?.canRead && sameOrder(supplied, order) && isVisibleSubtree(fiber, pane)) drawers.push(fiber);
        return true;
      }
      return false;
    }) || controls.length !== 1 || drawers.length !== 1) return null;
    const filters = reportFilterSnapshot(own(controls[0], 'filterValue'));
    const detail = crowdDetailView(drawers[0], pane, order, annual);
    if (!filters || !Object.keys(filters).length || !detail || reportDateKeys.some(key =>
      Object.hasOwn(filters, key) && (typeof filters[key] !== 'string' || effectDay(filters[key]) !== filters[key]))) return null;
    if (filters.startTime && filters.endTime && filters.startTime > filters.endTime) return null;
    return { ...context, settings: { selection: { filters, detail: detail.selection, annual,
      businessMode: order.ext.businessMode ?? null, saleType: order.ext.saleType ?? null }, detailColumns: detail.columns } };
  }

  function crowdEcho(payload, order, expected, expectedMedia = order.media) {
    const media = own(payload, 'mediaType');
    return analysisScopeMatches(payload, order, undefined, { orderMetadata: true }) &&
      (media == null || media === expectedMedia) &&
      Object.entries(expected).every(([key, value]) => !Object.hasOwn(payload ?? {}, key) || reportWireMatches(own(payload, key), value));
  }
  async function readStarCrowdAnalysis(order, settings, read) {
    const { filters, detail, annual } = settings.selection;
    const { saleType, businessMode } = order.ext;
    const ownedScope = { orderId: order.orderId };
    const chartExt = JSON.stringify({ ...ownedScope, ...(isCrowdSearch ? {} : { businessMode }), ...filters });
    // The native detail directory loads once before the independent annual flag resolves.
    const directoryExt = JSON.stringify({ annual_framework_brand: false, ...ownedScope });
    const configExt = detail && JSON.stringify({ ...detail.filters, saleType, hasAnnualFramework: annual });
    const detailExt = detail && JSON.stringify({ ...ownedScope, businessMode, saleType, hasAnnualFramework: annual, ...detail.filters });
    if (csrf !== 'test' && [chartExt, directoryExt, configExt, detailExt].some(value => value?.includes(csrf))) return null;
    const framework = await read(${JSON.stringify(frameworkPath)}, ownedScope);
    if (framework.failure) return framework;
    if (![framework.scope, framework.model].every(entry => crowdEcho(entry, order, {}))) return fail('IDENTITY_MISMATCH');
    if (!record(framework.model)) return fail('PAGE_READ_FAILED');
    const authorized = own(framework.model, 'hasAnnualFramework');
    if (!isCrowdSearch && !analysisTabEnabled(authorized)) return fail('PERMISSION_DENIED');
    if (!crowdAnnualFlag(authorized)) return fail('PAGE_READ_FAILED');
    if (authorized !== annual || !crowdEcho(framework.scope, order, { hasAnnualFramework: annual })) return null;
    const directory = await read(${JSON.stringify(dimensionsPath)},
      { bizType: detailType, ext: directoryExt }, 'PAGE_READ_FAILED', false, 'model', true);
    if (directory.failure) return directory;
    const options = directory.model ?? [];
    if (!Array.isArray(options) || options.length > 100 || !options.every(record)) return fail('PAGE_READ_FAILED');
    if (![directory.scope, ...options].every(entry => crowdEcho(entry, order, { bizType: detailType, annual_framework_brand: false })))
      return fail('IDENTITY_MISMATCH');
    const option = detail ? options.filter(entry => own(entry, 'value') === detail.dimension) : [];
    const detailLabel = option.length === 1 ? fieldText(own(option[0], 'label')) : null;
    if (detail ? detailLabel !== detail.label : options.length !== 0) return null;
    const chart = isCrowdSearch ? await readCrowdSearch(order, filters, chartExt, read) : await readCrowdStages(order, filters, chartExt, read);
    if (chart.failure) return chart;
    let detailReport = null;
    if (detail) {
      const selected = { bizType: detailType, dataBatch: detail.dimension, startTime: detail.start, endTime: detail.end ?? undefined };
      const detailConfig = await read(${JSON.stringify(configPath)}, { ...selected, ext: configExt });
      if (detailConfig.failure) return detailConfig;
      if (![detailConfig.scope, detailConfig.model].every(entry => crowdEcho(entry, order, { ...detail.filters, ...selected, saleType, hasAnnualFramework: annual })))
        return fail('IDENTITY_MISMATCH');
      const columns = crowdColumns(own(detailConfig.model, 'columns'));
      if (!columns?.length) return fail('PAGE_READ_FAILED');
      if (JSON.stringify(columns) !== JSON.stringify(settings.detailColumns)) return null;
      const sortItems = own(detailConfig.model, 'sortItems') ?? [];
      if (!Array.isArray(sortItems) || sortItems.length > 150) return fail('PAGE_READ_FAILED');
      if (detail.orderByColumn && !sortItems.some(key => {
        const configColumns = own(detailConfig.model, 'columns');
        const column = configColumns.find(entry => own(entry, 'dataIndex') === key);
        return (own(column, 'sortKey') || key) === detail.orderByColumn;
      })) return null;
      const pageScope = { pageNo: detail.page, pageSize: detail.pageSize, orderByColumn: detail.orderByColumn, orderByDirection: detail.orderByDirection };
      const result = await read(${JSON.stringify(rowsPath)}, { ...selected, ...pageScope, ext: detailExt }, 'PAGE_READ_FAILED', true);
      if (result.failure) return result;
      if (result.model !== null && !record(result.model)) return fail('PAGE_READ_FAILED');
      const rows = own(result.model, 'result') ?? [], rawTotal = own(result.model, 'totalCount');
      if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
      const total = rawTotal == null && rows.length === 0 ? 0 : starPageCount(rawTotal);
      if (total === null) return fail('PAGE_READ_FAILED');
      if (rows.length > detail.pageSize) return fail('PAGE_RESULT_TOO_LARGE');
      if (rows.length && (detail.page - 1) * detail.pageSize + rows.length > total) return fail('PAGE_READ_FAILED');
      const detailScope = { ...detail.filters, ...selected, saleType, businessMode, hasAnnualFramework: annual };
      if (![result.scope, result.model].every(entry => crowdEcho(entry, order, { ...detailScope, ...pageScope })) ||
          !rows.every(row => crowdEcho(row, order, detailScope))) return fail('IDENTITY_MISMATCH');
      detailReport = { label: detailLabel, columns, rows: rows.map(row => formattedReportRow(row, columns)), total };
    }
    return { kind: isCrowdSearch ? 'crowd_search' : 'crowd_funnel', orderId: order.orderId, displayOrderId: order.displayOrderId,
      media: order.media, ...settings.selection, ...chart, detailReport };
  }

  async function readCrowdStages(order, filters, ext, read) {
    const config = await read(${JSON.stringify(configPath)}, { bizType: chartType });
    if (config.failure) return config;
    if (![config.scope, config.model].every(entry => crowdEcho(entry, order, { bizType: chartType }, funnelMedia)))
      return fail('IDENTITY_MISMATCH');
    const columns = crowdColumns(own(config.model, 'columns'));
    if (!columns?.length) return fail('PAGE_READ_FAILED');
    const chart = await read(${JSON.stringify(rowsPath)}, { bizType: chartType, mediaType: funnelMedia, ext }, 'PAGE_READ_FAILED', true);
    if (chart.failure) return chart;
    if (chart.model !== null && !record(chart.model)) return fail('PAGE_READ_FAILED');
    const rows = own(chart.model, 'result') ?? [];
    if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
    if (![chart.scope, chart.model, ...rows].every(entry =>
        crowdEcho(entry, order, { ...filters, businessMode: order.ext.businessMode, bizType: chartType }, funnelMedia)))
      return fail('IDENTITY_MISMATCH');
    const [first] = rows;
    return { stages: first && Object.keys(first).length ? columns.map(column => ({
      column, count: effectValue(own(first, column.key)), ratePercent: effectValue(own(first, column.key + 'Rate')),
    })) : [] };
  }

  async function readCrowdSearch(order, filters, ext, read) {
    const page = { pageNo: 1, pageSize: 20 };
    const chart = await read(${JSON.stringify(searchPath)}, { bizType: chartType, ...page, ext }, 'PAGE_READ_FAILED', true);
    if (chart.failure) return chart;
    const rows = chart.model ?? [];
    if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
    const expected = { ...filters, bizType: chartType };
    if (!crowdEcho(chart.scope, order, { ...expected, ...page }) || !rows.every(row => crowdEcho(row, order, expected)))
      return fail('IDENTITY_MISMATCH');
    return { words: rows.map(row => ({ word: fieldText(own(row, 'searchWord')), searchPv: effectValue(own(row, 'searchPv')) })) };
  }
`;

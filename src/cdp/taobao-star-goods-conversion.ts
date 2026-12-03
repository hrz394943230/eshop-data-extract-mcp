import { starAnalysisLimit, type StarAnalysisScope } from './taobao-star-analysis.js';
import { starFormattedColumnsBrowserFunctions, starReportControlsBrowserFunctions, type StarFormattedColumn, type StarReportFilters } from './taobao-star-report-columns.js';

const trendType = 'selfOfficial_umpOrderEventItemData_list';
const reports = {
  dailyTaskProductData: { filter: trendType, detail: 'selfOfficial_umpOrderEventItemData_detail', batch: 'day' },
  summaryTaskProductData: { filter: 'selfOfficial_umpOrderEventItemData_summary', detail: 'selfOfficial_umpOrderEventItemData_summary', batch: 'summary' },
  summaryTopItemData: { filter: 'selfOfficial_umpOrderShopTop50Item_summary', detail: 'selfOfficial_umpOrderShopTop50Item_summary', batch: 'summary' },
} as const;
const configPath = '/api/report/render/config/get';
const trendPath = '/api/report/multiscene/list/data/get';
const detailPath = '/api/report/multiscene/detail/data/get';
export type StarGoodsTab = keyof typeof reports;
export const starGoodsTabs = Object.keys(reports) as StarGoodsTab[];
export type StarGoodsSelection = {
  tab: StarGoodsTab;
  start: string | null;
  end: string | null;
  filters: StarReportFilters;
  page: number;
  pageSize: number;
};
type GoodsCells = Array<string | boolean | null>;
export type StarGoodsConversionResult = StarAnalysisScope & StarGoodsSelection & {
  kind: 'goods_conversion';
  columns: StarFormattedColumn[];
  rows: GoodsCells[];
  total: number;
  trend: { columns: StarFormattedColumn[]; rows: Array<{ date: string; values: GoodsCells }> } | null;
};

export const starGoodsConversionBrowserFunctions = () => String.raw`
  ${starFormattedColumnsBrowserFunctions()}
  ${starReportControlsBrowserFunctions()}
  const goodsReports = ${JSON.stringify(reports)};
  const goodsTrendType = ${JSON.stringify(trendType)};
  function goodsConversionView(routeId) {
    const context = starAnalysisView(routeId, analysisTab);
    if (!context?.component) return context;
    const { component, surface: pane, order } = context;
    const tab = own(own(component, 'memoizedState'), 'memoizedState');
    if (!Object.hasOwn(goodsReports, tab) || own(own(component.child, 'memoizedProps'), 'activeValue') !== tab) return null;
    const report = goodsReports[tab], daily = tab === 'dailyTaskProductData';
    const controls = [];
    if (!visitReportSections(component, pane, (fiber, props) => {
      if (own(props, 'bizType') !== report.filter || !record(own(props, 'filterValue'))) return false;
      if (positiveId(own(own(props, 'extExtraParam'), 'orderId')) === order.orderId && reportControlOwner(fiber, component))
        controls.push(fiber);
      return true;
    }) || controls.length !== 1) return null;
    const control = controls[0], section = reportControlOwner(control, component);
    // Settings from a sibling pane or a previously mounted tab cannot supply the current request.
    if (!isVisibleSubtree(section, pane) || (!daily && own(own(control.memoizedProps, 'extraParam'), 'dataBatch') !== report.batch)) return null;
    const tables = [], paginations = [], charts = [];
    if (!visitReportSections(section, pane, (fiber, props) => {
      if (own(props, 'className') === 'report-table-body' && Array.isArray(own(props, 'columns')) &&
          Array.isArray(own(props, 'dataSource')) && isVisibleSubtree(fiber, pane)) {
        tables.push(props);
        return true;
      }
      if (!daily && own(props, 'className') === 'report-table-pagination' && isVisibleSubtree(fiber, pane)) {
        paginations.push(props);
        return true;
      }
      if (daily && own(props, 'timeKey') === 'ds' && Array.isArray(own(props, 'list')) &&
          Array.isArray(own(props, 'listData')) && isVisibleSubtree(fiber, pane)) {
        charts.push(props);
        return true;
      }
      return false;
    }) || tables.length !== 1 || (daily ? charts.length !== 1 : paginations.length !== 1)) return null;
    const [table] = tables;
    const pagination = daily ? own(table, 'pagination') : paginations[0];
    const page = starPageCount(own(pagination, 'current')), pageSize = starPageCount(own(pagination, 'pageSize'));
    const values = own(control.memoizedProps, 'filterValue');
    const rawStart = own(values, 'startTime'), rawEnd = own(values, 'endTime');
    const start = effectDay(rawStart), end = effectDay(rawEnd);
    const validRange = (rawStart === undefined || (start !== null && rawStart === start)) &&
      (rawEnd === undefined || (end !== null && rawEnd === end)) && (start === null || end === null || start <= end);
    const filters = reportFilterSnapshot(values, reportDateKeys);
    const columns = formattedReportColumns(own(table, 'columns'));
    const trendColumns = daily ? formattedReportColumns(own(charts[0], 'list')) : null;
    if (!filters || !page || !pageSize || pageSize > ${starAnalysisLimit} || !Number.isSafeInteger(page * pageSize) ||
        !columns?.length || (daily && !trendColumns?.length) ||
        !validRange || (start === null && end === null && !Object.keys(filters).length)) return null;
    return { ...context, settings: { selection: { tab, start, end, filters, page, pageSize }, columns, trendColumns } };
  }

  function goodsEcho(payload, order, selection, bizType, batch) {
    const matches = (key, expected, normalize = value => value) =>
      !Object.hasOwn(payload ?? {}, key) || normalize(own(payload, key)) === expected;
    const echoDate = value => value === null ? null : effectDay(value) ?? false;
    return analysisScopeMatches(payload, order, undefined, { orderMetadata: true }) &&
      matches('bizType', bizType) && matches('dataBatch', batch) &&
      matches('startTime', selection.start, echoDate) && matches('endTime', selection.end, echoDate) &&
      Object.entries(selection.filters).every(([key, value]) => !Object.hasOwn(payload ?? {}, key) || reportWireMatches(own(payload, key), value));
  }

  async function readGoodsColumns(bizType, batch, settings, columns, order, read, trend = false) {
    const result = await read(${JSON.stringify(configPath)}, { bizType, dataBatch: batch });
    if (result.failure) return result;
    if (!record(result.model)) return fail('PAGE_READ_FAILED');
    if (![result.scope, result.model].every(entry => goodsEcho(entry, order, settings, bizType, batch)))
      return fail('IDENTITY_MISMATCH');
    const input = own(result.model, 'columns');
    if (!Array.isArray(input)) return fail('PAGE_READ_FAILED');
    const current = formattedReportColumns(trend ? input.filter(column => own(column, 'dataIndex') !== 'ds') : input);
    if (!current?.length) return fail('PAGE_READ_FAILED');
    return JSON.stringify(current) === JSON.stringify(columns) ? current : null;
  }

  async function readStarGoodsConversion(order, settings, read) {
    const { selection, columns, trendColumns } = settings;
    const { tab, start, end, filters, page, pageSize } = selection;
    const report = goodsReports[tab], daily = tab === 'dailyTaskProductData';
    const inRange = day => day !== null && (start === null || day >= start) && (end === null || day <= end);
    const ext = JSON.stringify({ orderId: order.orderId, startTime: start ?? undefined, endTime: end ?? undefined, ...filters });
    if (csrf !== 'test' && ext.includes(csrf)) return null;
    const checked = await readGoodsColumns(report.detail, daily ? undefined : report.batch, selection, columns, order, read);
    if (!Array.isArray(checked)) return checked;
    let trend = null;
    if (daily) {
      const checkedTrend = await readGoodsColumns(goodsTrendType, undefined, selection, trendColumns, order, read, true);
      if (!Array.isArray(checkedTrend)) return checkedTrend;
      const result = await read(${JSON.stringify(trendPath)}, { bizType: goodsTrendType, ext }, 'PAGE_READ_FAILED', true);
      if (result.failure) return result;
      const rows = result.model ?? [];
      if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
      if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
      if (![result.scope, ...rows].every(entry => goodsEcho(entry, order, selection, goodsTrendType)))
        return fail('IDENTITY_MISMATCH');
      const dates = rows.map(row => effectDay(own(row, 'ds')));
      if (!dates.every(inRange)) return fail('IDENTITY_MISMATCH');
      trend = { columns: checkedTrend, rows: rows.map((row, index) => ({ date: dates[index], values: formattedReportRow(row, checkedTrend) })) };
    }
    const result = await read(${JSON.stringify(detailPath)}, {
      bizType: report.detail, dataBatch: report.batch, pageNo: page, pageSize, ext,
    }, 'PAGE_READ_FAILED', true);
    if (result.failure) return result;
    const rows = result.model === null ? [] : own(result.model, 'result');
    const total = result.model === null ? 0 : starPageCount(own(result.model, 'totalCount'));
    if (!Array.isArray(rows) || !rows.every(record) || total === null) return fail('PAGE_READ_FAILED');
    if (rows.length > pageSize) return fail('PAGE_RESULT_TOO_LARGE');
    if (rows.length && (page - 1) * pageSize + rows.length > total) return fail('PAGE_READ_FAILED');
    if (![result.scope, result.model, ...rows].every(entry => goodsEcho(entry, order, selection, report.detail, report.batch)))
      return fail('IDENTITY_MISMATCH');
    if (![result.scope, result.model].every(entry =>
      (!Object.hasOwn(entry ?? {}, 'pageNo') || starPageCount(own(entry, 'pageNo')) === page) &&
      (!Object.hasOwn(entry ?? {}, 'pageSize') || starPageCount(own(entry, 'pageSize')) === pageSize)))
      return fail('IDENTITY_MISMATCH');
    if (daily && rows.some(row => Object.hasOwn(row, 'ds') && !inRange(effectDay(own(row, 'ds'))))) return fail('IDENTITY_MISMATCH');
    return { kind: 'goods_conversion', orderId: order.orderId, displayOrderId: order.displayOrderId, media: order.media,
      ...selection, total, columns: checked, rows: rows.map(row => formattedReportRow(row, checked)), trend };
  }
`;

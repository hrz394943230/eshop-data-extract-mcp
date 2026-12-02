import { starAnalysisLimit, type StarAnalysisScope } from './taobao-star-analysis.js';
import { starFormattedColumnsBrowserFunctions, type StarFormattedColumn } from './taobao-star-report-columns.js';

export const starConversionConfigPath = '/api/report/render/config/get';
export const starConversionPath = '/openapi/param2/1/gateway.unionpub/union.adstar.event.advanced.persona.conversion.json';
export type StarConversionResult = StarAnalysisScope & {
  kind: 'conversion';
  contentId: string | null;
  ownerType: string | number;
  ownerTypeLabel: string | null;
  columns: StarFormattedColumn[];
  rows: Array<Array<string | boolean | null>>;
};

export const starConversionBrowserFunctions = () => String.raw`
  ${starFormattedColumnsBrowserFunctions()}
  const conversionBizType = 'event_effect_advanced_persona_conversion_data';
  const validConversionOwner = value => Number.isSafeInteger(value) ||
    (typeof value === 'string' && value.length <= 120 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value));

  function conversionOwnerNumber(value, source) {
    const identifier = typeof source === 'string' ? numericAnalysisIdentifier(source.replace(/^-/, '')) : false;
    return identifier !== false && Number.isSafeInteger(value) && String(Math.abs(value)) === String(identifier) ? value : false;
  }

  function conversionOwnerOption(options, ownerType) {
    if (!Array.isArray(options) || options.length > ${starAnalysisLimit}) return null;
    const matches = options.filter(option => own(option, 'value') === ownerType);
    if (matches.length === 1) return { label: fieldText(own(matches[0], 'label')) };
    return ownerType === '' && matches.length === 0 ? { label: null } : null;
  }

  function conversionTableColumns(component, pane) {
    const pending = component.child ? [component.child] : [], tables = [];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const props = own(fiber, 'memoizedProps');
      const columns = own(props, 'columns');
      if (Array.isArray(columns) && Array.isArray(own(props, 'dataSource'))) {
        if (own(props, 'emptyContentStr') === '当前人群数量较少，暂无法分析' && isVisibleSubtree(fiber, pane))
          tables.push(columns);
        continue;
      }
      const node = fiber.stateNode;
      if (fiber.child && (!(node instanceof Element) || pane.contains(node))) pending.push(fiber.child);
    }
    return !pending.length && tables.length === 1 ? formattedReportColumns(tables[0]) : null;
  }

  function conversionView(routeId) {
    const context = starAnalysisView(routeId, analysisTab);
    if (!context?.component) return context;
    const { order, surface: pane, component } = context;
    const hook = own(component, 'memoizedState'), ownerHook = own(hook, 'next');
    if (!hook || !Object.hasOwn(hook, 'memoizedState') || !ownerHook || !Object.hasOwn(ownerHook, 'memoizedState')) return null;
    const ownerType = own(ownerHook, 'memoizedState');
    if (!validConversionOwner(ownerType)) return null;
    const selectors = analysisSelectors(component, pane);
    if (selectors?.length !== (order.media === 'RED_BOOK' ? 1 : 2)) return null;
    const content = analysisContentSelection(hook, order.media, selectors);
    if (!content) return null;
    const owners = selectors.filter(props => !Object.hasOwn(props, 'emptyLabel'));
    if (owners.length !== 1 || !Object.hasOwn(owners[0], 'value') || own(owners[0], 'value') !== ownerType) return null;
    const selected = conversionOwnerOption(own(owners[0], 'dataSource'), ownerType);
    const columns = conversionTableColumns(component, pane);
    return selected && columns?.length ? { ...context, settings: { ...content, ownerType, ownerTypeLabel: selected.label, columns } } : null;
  }

  function conversionOwnerMatches(payload, ownerType) {
    if (!Object.hasOwn(payload, 'ownerType')) return true;
    const echo = own(payload, 'ownerType');
    return echo === ownerType || (ownerType === '' && echo == null);
  }

  async function readStarConversion(order, settings, read) {
    const { contentId, ownerType } = settings;
    const config = await read(${JSON.stringify(starConversionConfigPath)}, { bizType: conversionBizType, mediaType: order.media });
    if (config.failure) return config;
    if (!record(config.model)) return fail('PAGE_READ_FAILED');
    if (![config.scope, config.model].every(entry => {
      const bizType = own(entry, 'bizType');
      return analysisScopeMatches(entry, order, undefined, { orderMetadata: true }) &&
        (bizType == null || bizType === conversionBizType);
    }))
      return fail('IDENTITY_MISMATCH');
    const columns = formattedReportColumns(own(config.model, 'columns'));
    if (!columns) return fail('PAGE_READ_FAILED');
    const filters = own(config.model, 'filters');
    if (filters != null && (!Array.isArray(filters) || filters.length > 64 || (filters.length && !record(filters[0]))))
      return fail('PAGE_READ_FAILED');
    const filter = filters?.[0];
    const options = own(filter, 'dataSource') ?? [];
    if (!Array.isArray(options) || options.length > ${starAnalysisLimit}) return fail('PAGE_READ_FAILED');
    const fallback = own(filter, 'defaultValue');
    if (fallback != null && !validConversionOwner(fallback)) return fail('PAGE_READ_FAILED');
    const option = conversionOwnerOption(options, ownerType);
    const selected = options.find(entry => own(entry, 'value') === ownerType);
    if (selected && (!analysisScopeMatches(selected, order, contentId, { allowAllContent: true }) || !conversionOwnerMatches(selected, ownerType)))
      return fail('IDENTITY_MISMATCH');
    const defaultPending = ownerType === '' && !!fallback && !options.some(entry => own(entry, 'value') === '');
    if (!option || defaultPending || option.label !== settings.ownerTypeLabel || JSON.stringify(columns) !== JSON.stringify(settings.columns))
      return null;

    const confirmed = await confirmAnalysisContent(order, contentId, read);
    if (confirmed !== true) return confirmed;
    const result = await read(${JSON.stringify(starConversionPath)}, { eventId: order.displayOrderId, ownerType,
      contentId: contentId ?? undefined }, 'PAGE_READ_FAILED', true, 'data', false);
    if (result.failure) return result;
    const rows = result.model;
    if (!Array.isArray(rows) || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.length > ${starAnalysisLimit}) return fail('PAGE_RESULT_TOO_LARGE');
    if (![result.scope, ...rows].every(entry => analysisScopeMatches(entry, order, contentId) && conversionOwnerMatches(entry, ownerType)))
      return fail('IDENTITY_MISMATCH');
    const ownerColumn = columns.findIndex(column => column.key === 'ownerType');
    return { kind: 'conversion', orderId: order.orderId, displayOrderId: order.displayOrderId, media: order.media,
      contentId, ownerType, ownerTypeLabel: option.label, columns, rows: rows.map(row => {
        const cells = formattedReportRow(row, columns);
        if (ownerColumn !== -1 && typeof own(row, 'ownerType') === 'number') cells[ownerColumn] = String(own(row, 'ownerType'));
        return cells;
      }) };
  }
`;

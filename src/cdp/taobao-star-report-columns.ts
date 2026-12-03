import { reportCredentialFieldPattern } from './report-sanitizer.js';

export type StarConfiguredColumn = { key: string; title: string; group: string | null; displayType: string | null; definition: string | null };
export type StarFormattedColumn = StarConfiguredColumn & { displayUnit: string | null; fractionDigits: number | null; displayFormat: string | null };
export type StarReportFilter = string | number | boolean | null;
export type StarReportFilters = Record<string, StarReportFilter | StarReportFilter[]>;

export const starConfiguredColumnsBrowserFunctions = () => String.raw`
  const configuredColumnSensitive = /session|secret|^auth$|^sign(?:ature)?$|^ticket$|^api[_-]?key$|^auditUrl$/i;
  const configuredColumnCredential = ${reportCredentialFieldPattern};
  const configuredColumnPrivateKey = key => sensitiveKey.test(key) || configuredColumnSensitive.test(key) || configuredColumnCredential.test(key);

  function configuredColumnTip(tip) {
    const markup = own(tip, 'type') === 'div' ? own(own(own(tip, 'props'), 'dangerouslySetInnerHTML'), '__html') : tip;
    return effectTip(markup);
  }

  function configuredReportColumns(input, project = column => column,
    columnType = node => code(own(node, 'dataTypeName') ?? own(node, 'dataType'))) {
    if (!Array.isArray(input) || input.length > 150) return null;
    const columns = [], seen = new Set();
    let walked = 0;
    function visit(node, group, depth) {
      if (!record(node) || ++walked > 2048 || depth > 12) return false;
      if (own(node, 'visible') === false || own(node, 'hidden') === true) return true;
      const title = fieldText(own(node, 'title'));
      const children = own(node, 'children');
      if (children != null) return Array.isArray(children) && children.every(child => visit(child, title ?? group, depth + 1));
      const key = own(node, 'dataIndex');
      const displayType = columnType(node);
      if (typeof key !== 'string' || !keyPattern.test(key) || !title || seen.has(key)) return false;
      seen.add(key);
      if (configuredColumnPrivateKey(key) || displayType === 'annex') return true;
      if (columns.length >= 150) return false;
      columns.push(project({ key, title, group, displayType, definition: configuredColumnTip(own(node, 'tips')) }, node));
      return true;
    }
    return input.every(node => visit(node, null, 0)) ? columns : null;
  }

`;

export const starFormattedColumnsBrowserFunctions = () => String.raw`
  ${starConfiguredColumnsBrowserFunctions()}
  function formattedReportColumns(input) {
    return configuredReportColumns(input, (column, node) => {
      const definition = [...new Set([column.definition, configuredColumnTip(own(node, 'popover')), configuredColumnTip(own(node, 'balloon'))]
        .filter(Boolean))].join('\n') || null;
      const format = own(node, 'dataTypeProps');
      const fractionDigits = starPageCount(own(format, 'fractionDigits'));
      const displayFormat = fieldText(own(format, 'format'));
      return { ...column, definition, displayUnit: fieldText(own(format, 'unit')),
        fractionDigits: fractionDigits !== null && fractionDigits <= 100 ? fractionDigits : null,
        displayFormat: displayFormat && displayFormat.length <= 120 ? displayFormat : null };
    }, node => {
      const nativeType = own(node, 'dataType');
      return nativeType === 'YYYY-MM-DD HH:mm:ss' ? nativeType : code(nativeType);
    });
  }

  function formattedReportRow(row, columns) {
    return columns.map(column => {
      const cell = own(row, column.key);
      return typeof cell === 'boolean' || (typeof cell === 'string' && cell.length <= 2048) ? cell : null;
    });
  }
`;

export const starReportControlsBrowserFunctions = () => String.raw`
  const privateReportFilter = /^(?:biz(?:Type|Code)|dataBatch|ext|page(?:No|Size)|(?:media|mediaType|saleType|businessMode|deliveryMode|hasAnnualFramework|annual_framework_brand)|(?:content|item|role)Id)$/i;
  const reportDateKeys = ['startTime', 'endTime'];

  function reportFilterSnapshot(value, excluded = []) {
    if (!record(value)) return null;
    const entries = Object.entries(value).filter(([key, entry]) => !excluded.includes(key) && entry !== undefined);
    if (entries.length > 32 || entries.some(([key, entry]) => !keyPattern.test(key) || configuredColumnPrivateKey(key) ||
        privateReportFilter.test(key) || !(Array.isArray(entry) ? entry.length <= 128 && entry.every(boundedScalar) : boundedScalar(entry)))) return null;
    return Object.fromEntries(entries.map(([key, entry]) => [key, Array.isArray(entry) ? entry.slice() : entry]));
  }

  function reportControlOwner(control, component) {
    const props = own(control, 'memoizedProps');
    const values = own(props, 'filterValue'), setter = own(props, 'onFilterChange');
    if (typeof setter !== 'function') return null;
    for (let parent = control.return, depth = 0; parent && parent !== component && depth < 30; parent = parent.return, depth++) {
      const hook = own(parent, 'memoizedState');
      if (own(hook, 'memoizedState') === values && own(own(hook, 'queue'), 'dispatch') === setter) return parent;
    }
    return null;
  }

  function visitReportSections(root, pane, visit) {
    const pending = root.child ? [root.child] : [];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const node = fiber.stateNode;
      if (node instanceof Element && (!pane.contains(node) || !hasVisibleStyle(node))) continue;
      const props = own(fiber, 'memoizedProps');
      if (visit(fiber, props) || (Array.isArray(own(props, 'columns')) && Array.isArray(own(props, 'dataSource'))) ||
          own(props, 'timeKey') === 'ds' || (Array.isArray(own(props, 'data')) && record(own(props, 'options')))) continue;
      if (fiber.child) pending.push(fiber.child);
    }
    return !pending.length;
  }

  function reportWireMatches(echo, value) {
    if (Array.isArray(value)) return Array.isArray(echo) && echo.length === value.length &&
      echo.every((entry, index) => reportWireMatches(entry, value[index]));
    return echo === value || (typeof value === 'number' && echo === String(value));
  }
`;

const talentSummaryPath = '/api/cpa/event/info/detail';
const talentStatusPath = '/openapi/param2/1/gateway.unionpub/union.adstar.media.seed.status.list.json';
const talentRowsPath = '/api/cpa/media/seed/event/sponsor/list';

export const starTalentPaths = [talentSummaryPath, talentStatusPath, talentRowsPath];
export const starTalentPageSizes = [10, 20, 40] as const;
export type StarTalentQuery = { page?: number; pageSize?: number };
export type StarTalentResult = {
  kind: 'talents';
  orderId: string;
  displayOrderId: string;
  media: string;
  page: number;
  pageSize: number;
  totalCount: number;
  statusFilter: { value: number | string; label: string | null } | null;
  mediaOrderSearch: string | null;
  fee: { contentBudgetFen: string | null; occupiedBudgetFen: string | null; settledServiceFeeFen: string | null;
    serviceFeeBudgetYuan: string | null };
  rows: Array<{
    mediaOrderId: string | null;
    mediaOrderName: string | null;
    nickname: string | null;
    mediaName: string | null;
    mediaOrderAmountYuan: string | null;
    statusLabel: string | null;
    platformServiceFeeYuan: string | null;
    serviceFeeDiscountDisabled: boolean;
    contentUrl: string | null;
  }>;
};

export function starTalentsFen(value: string | null): string | null {
  if (value === null || !/^[+-]?\d{1,32}(?:\.0{1,16})?$/.test(value)) return null;
  return BigInt(value.split('.')[0]).toString();
}

export function starTalentsYuanToFen(value: string | null): string | null {
  const parts = value?.match(/^([+-]?)(\d{1,32})(?:\.(\d{1,16}))?$/);
  if (!parts) return null;
  const [, sign, yuan, fraction = ''] = parts;
  const [fen, remainder] = [fraction.slice(0, 2).padEnd(2, '0'), fraction.slice(2)];
  const amount = BigInt(yuan) * 100n + BigInt(fen);
  // Match Math.round, including its tie direction for negative amounts.
  const digit = remainder[0] ?? '0';
  const rounds = digit > '5' || (digit === '5' && (sign !== '-' || /[1-9]/.test(remainder.slice(1))));
  const rounded = amount + (rounds ? 1n : 0n);
  return (sign === '-' ? -rounded : rounded).toString();
}

export const starTalentBrowserFunctions = () => String.raw`
  const talentPageSizes = ${JSON.stringify(starTalentPageSizes)};
  const talentIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value) ? value : null;
  function talentAmount(value) {
    if (typeof value !== 'string' || value.length > 256 || value.trim() !== value) return null;
    if (/^[+-]?\d{1,32}(?:\.\d{1,16})?$/.test(value)) return value;
    const parts = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(value);
    if (!parts) return null;
    const [, sign, whole, fraction = '', exponent = '0'] = parts;
    const coefficient = whole + fraction;
    const significant = coefficient.replace(/^0+/, '');
    if (!significant) return '0';
    const digits = significant.replace(/0+$/, '');
    const leadingZeroes = coefficient.length - significant.length;
    const point = whole.length - leadingZeroes + Number(exponent);
    if (point > 32 || digits.length - point > 16) return null;
    const integer = point > 0 ? digits.slice(0, point).padEnd(point, '0') : '0';
    const remainder = point < 0 ? '0'.repeat(-point) + digits : digits.slice(point);
    return sign + integer + (remainder ? '.' + remainder : '');
  }
  const talentStatus = value => Number.isSafeInteger(value) || (typeof value === 'string' && value.length > 0 && value.length <= 120 &&
    !/[\u0000-\u001f\u007f]/.test(value));
  const talentSponsor = value => starPageCount(positiveId(value));

  function talentChoices(entries, native = false) {
    if (!Array.isArray(entries) || entries.length > 100 || !entries.every(record)) return null;
    const options = entries.map(entry => ({ value: own(entry, native ? 'value' : 'statusCode'),
      label: fieldText(own(entry, native ? 'label' : 'statusMsg')) }));
    if (!native) options.unshift({ value: 'all', label: '全部' });
    return options.every(option => talentStatus(option.value)) && new Set(options.map(option => option.value)).size === options.length
      ? options : null;
  }
  function talentView(routeId) {
    const context = starOrderTab(routeId, 'taskFee');
    if (!context?.tabHost) return context;
    const { order, tabHost, surface } = context;
    const owner = own(tabHost, 'child'), component = own(owner, 'child');
    const ownerOrder = orderScope(own(own(owner, 'memoizedProps'), 'data'));
    const props = own(component, 'memoizedProps');
    const componentOrder = orderScope(own(props, 'orderInfo'));
    if (!ownerOrder || !componentOrder || !sameOrder(ownerOrder, order) || !sameOrder(componentOrder, order) ||
        !ownerOrder.canRead || !componentOrder.canRead || component.sibling || own(props, 'hideAction') !== true ||
        positiveId(own(props, 'eventId')) !== order.displayOrderId) return null;
    const sponsor = talentSponsor(own(props, 'sponsorRoleType'));
    const paging = own(component, 'memoizedState'), pagingSize = own(paging, 'next');
    const statusHook = own(pagingSize, 'next'), matchHook = own(statusHook, 'next');
    const page = starPageCount(own(paging, 'memoizedState')), pageSize = starPageCount(own(pagingSize, 'memoizedState'));
    const status = own(statusHook, 'memoizedState'), match = own(matchHook, 'memoizedState');
    if (!sponsor || !page || !talentPageSizes.includes(pageSize) || !Number.isSafeInteger(page * pageSize) ||
        !talentStatus(status) || typeof match !== 'string' || match.length > 240 || /[\u0000-\u001f\u007f]/.test(match)) return null;
    const controls = [];
    let tables = 0;
    const pending = component.child ? [component.child] : [];
    for (let count = 0; pending.length && count < 4096; count++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const control = own(fiber, 'memoizedProps');
      const pagination = own(control, 'pagination');
      if (record(pagination) && Array.isArray(own(control, 'columns')) && Array.isArray(own(control, 'dataSource'))) {
        if (starPageCount(own(pagination, 'current')) !== page || starPageCount(own(pagination, 'pageSize')) !== pageSize ||
            !isVisibleSubtree(fiber, surface)) return null;
        tables++;
        continue; // Table rows are outside the roster's filter controls.
      }
      if (fiber.child) pending.push(fiber.child);
      if (own(own(fiber, 'elementType'), 'displayName') === 'MuxSelect' && own(control, 'label') === '媒体任务状态' &&
          isVisibleSubtree(fiber, surface)) controls.push(control);
    }
    if (pending.length || tables !== 1 || controls.length !== 1) return null;
    const options = talentChoices(own(controls[0], 'dataSource'), true);
    return options ? { ...context, settings: { page, pageSize, status, match, sponsor, options } } : null;
  }
  async function readStarTalents(current, settings, query, read, owned) {
    const page = query.page ?? settings.page, pageSize = query.pageSize ?? settings.pageSize;
    if (!Number.isSafeInteger(page * pageSize)) return fail('REPORT_FILTER_INVALID');
    const eventId = current.displayOrderId;
    const summary = await read(${JSON.stringify(talentSummaryPath)}, { eventId, platformVersion: 1 });
    if (summary.failure) return summary;
    const info = own(summary.model, 'basicInfo'), fee = own(summary.model, 'eventFee');
    if (!record(info) || (fee != null && !record(fee))) return fail('PAGE_READ_FAILED');
    if ((own(info, 'eventId') != null && positiveId(own(info, 'eventId')) !== eventId) ||
        talentSponsor(own(info, 'sponsorRoleType')) !== settings.sponsor) return fail('IDENTITY_MISMATCH');
    const brand = role.roleType === 5;
    if ((brand && mounted.roleName !== '品牌') || (!brand && mounted.roleName === '品牌')) return fail('AUTH_UNVERIFIED');
    const directory = await read(${JSON.stringify(talentStatusPath)}, {}, 'PAGE_READ_FAILED', false, 'data', true);
    if (directory.failure) return directory;
    const statusOptions = directory.model === null ? [] : talentChoices(directory.model);
    if (!statusOptions) return fail('PAGE_READ_FAILED');
    const selected = statusOptions.find(option => option.value === settings.status);
    if (JSON.stringify(statusOptions) !== JSON.stringify(settings.options) ||
        (!selected && (settings.status !== 'all' || statusOptions.length))) return null;
    if (csrf !== 'test' && [settings.match, String(settings.status)].some(text => text.includes(csrf))) return fail('AUTH_UNVERIFIED');
    const result = await read(${JSON.stringify(talentRowsPath)}, { eventId, pageNo: page, pageSize,
      mediaType: current.media, sceneCode: 1, platformVersion: 1,
      statusCode: settings.status === 'all' ? undefined : settings.status,
      sponsorRoleType: brand && settings.sponsor === 6 ? settings.sponsor : undefined,
      matchStr: settings.match || undefined });
    if (result.failure) return result;
    const model = result.model;
    const rootEvent = own(model, 'eventId');
    if (rootEvent != null && positiveId(rootEvent) !== eventId) return fail('IDENTITY_MISMATCH');
    const totalCount = starPageCount(own(model, 'totalCount')), echoPage = own(model, 'pageNo'), echoSize = own(model, 'pageSize');
    if (totalCount === null || (echoPage != null && starPageCount(echoPage) !== page) ||
        (echoSize != null && starPageCount(echoSize) !== pageSize)) return fail('PAGE_READ_FAILED');
    const expectedRows = Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize));
    const nativeRows = own(model, 'result');
    const rows = nativeRows == null && expectedRows === 0 ? [] : nativeRows;
    if (!Array.isArray(rows) || rows.length !== expectedRows || !rows.every(record)) return fail('PAGE_READ_FAILED');
    if (rows.some(row => own(row, 'eventId') != null && positiveId(own(row, 'eventId')) !== eventId)) return fail('IDENTITY_MISMATCH');
    return { kind: 'talents', orderId: current.orderId, displayOrderId: eventId, media: current.media, page, pageSize, totalCount,
      statusFilter: settings.status === 'all' ? null : selected, mediaOrderSearch: settings.match || null,
      fee: { contentBudgetFen: talentAmount(own(fee, 'totalFee')), occupiedBudgetFen: talentAmount(own(fee, 'subEventUsedFee')),
        settledServiceFeeFen: talentAmount(own(fee, 'settledSubEventServiceFee')),
        serviceFeeBudgetYuan: talentAmount(own(own(owned, 'serviceFee'), 'serviceFeeBudget')) },
      rows: rows.map(row => ({
        mediaOrderId: talentIdentifier(own(row, 'mediaEventId')), mediaOrderName: fieldText(own(row, 'mediaEventName')),
        nickname: fieldText(own(row, 'koxNickName')), mediaName: fieldText(own(row, 'mediaTypeDesc')),
        mediaOrderAmountYuan: talentAmount(own(row, 'mediaTotalFee')), statusLabel: fieldText(own(row, 'statusMsg')),
        platformServiceFeeYuan: talentAmount(own(row, 'actualServiceFee')), serviceFeeDiscountDisabled: !!own(row, 'serviceFeeDiscountDisabled'),
        contentUrl: typeof own(row, 'contentUrl') === 'string' && own(row, 'contentUrl').length <= 2048 ? own(row, 'contentUrl') : null,
      })) };
  }
`;

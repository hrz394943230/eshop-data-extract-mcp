import { z } from 'zod';
import { storedAccountIdPattern } from '../cookie/types.js';
import { createReportSanitizer } from './report-sanitizer.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageIdentity, type PageProbe } from './page-session.js';
import { browserHasVerificationNotice, CdpPageError } from './page-errors.js';
import { evaluateJztRead, isJztFinance, jztAtomsBrowserRequest, jztAtomsOrigin, jztBrowserHasVerificationPayload,
  jztConsumptionPaths, jztFinanceRootId } from './jd-jzt-report-page.js';
import { assertJztRequestPin, jztExactAmount, jztReportCount, jztReportText, jztSpendAmountPattern } from './jd-jzt.js';

const funds = { 1: 'cash', 2: 'red_packet', 3: 'commission' } as const;
const rowFields = ['pk', 'nickname', 'userId', 'creatTime', 'settleTime', 'orderTypeName', 'amount', 'balanceAmount',
  'orderPayTypeName', 'invoiceApplyTypeName', 'jdShareMediaUserId', 'jdShareMediaUserName'];
const totalFields = ['totalCost', 'rtbTotalCost', 'cpdTotalCost', 'rtbConsumerAmount', 'rtbRefundAmount'];
const detailHeaderFields = ['pk', 'nickname', 'orderTypeName', 'amount', 'orderPayTypeName', 'remark'];
const detailPageSize = 10;
const pageSizeLimit = 100;
const pageableLimit = 10_000;
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const amount = z.string().regex(jztSpendAmountPattern).nullable();
const text = z.string().nullable();
const count = z.int().nonnegative();
const accountScope = z.enum(['merchant', 'all_visible_accounts', 'selected_accounts']);
export const jztConsumptionPagination = { page: z.int().min(1).max(pageableLimit), page_size: z.int().min(1).max(pageSizeLimit) };
const consumptionScope = {
  product_line: z.enum(['advertising', 'messaging']), fund_type: z.enum(Object.values(funds)), account_scope: accountScope,
  selected_account_ids: z.array(z.string()), selected_wallet_ids: z.array(z.string()),
  start_date: date, end_date: date, date_basis: z.enum(['transaction', 'booked']), timezone: z.literal('Asia/Shanghai'),
  currency: z.literal('CNY'), transaction_type_codes: z.array(z.string()), invoice_type_code: z.number().int().nullable(),
};
export const jztConsumptionOutput = {
  ...consumptionScope, record_details_available: z.boolean(),
  ...jztConsumptionPagination, total_rows: count, pageable_rows: count.max(pageableLimit), has_next: z.boolean(),
  status: z.enum(['results', 'empty']), summary: z.strictObject({ spend: amount, promotion_spend: amount,
    brand_contract_spend: amount, promotion_charge: amount, promotion_refund: amount }).nullable(),
  rows: z.array(z.strictObject({
    record_id: z.string().min(1), advertiser_name: text, advertiser_user_id: text, transaction_date: date.nullable(), booked_at_text: text,
    transaction_type: text, spend: amount, balance: amount, payment_method: text, invoice_type: text,
    remark: text, wallet_id: text, wallet_name: text,
  })).max(pageSizeLimit),
};
export const jztConsumptionDetailInput = {
  record_id: z.string().min(1).max(128).describe('当前消费记录列表返回的原始流水单号'),
  record_page: jztConsumptionPagination.page.optional().describe('流水在外层消费列表的页码，省略时沿用当前页'),
  record_page_size: jztConsumptionPagination.page_size.optional().describe('外层消费列表一页的条数，省略时沿用当前页大小'),
  page: z.int().positive().optional().describe('消费详情的页码，默认 1'),
};
const detailRow = z.strictObject({
  entry_id: text, amount, reference_id: text, reference_type: z.enum(['campaign', 'ad_group', 'message_order']).nullable(), remark: text,
});
export const jztConsumptionDetailOutput = {
  ...consumptionScope, record_page: jztConsumptionPagination.page, record_page_size: jztConsumptionPagination.page_size,
  record: z.strictObject({ record_id: z.string().min(1), advertiser_name: text, transaction_type: text,
    transaction_date: date, amount, payment_method: text, media_account: text, wallet_id: text, wallet_name: text }),
  page: z.int().positive(), page_size: z.literal(detailPageSize), total_rows: count, has_next: z.boolean(),
  status: z.enum(['results', 'empty']), rows: z.array(detailRow).max(detailPageSize),
};

type Value = Record<string, unknown>;
type Options = { page?: number; page_size?: number };
type DetailOptions = { recordId: string; page: number; confirmSession: () => Promise<void> };
type ConsumptionSelection = {
  state: 'selected'; product: 'advertising' | 'messaging'; fund: typeof funds[keyof typeof funds];
  accountScope: z.infer<typeof accountScope>; isMain: boolean; summary: Value | null; rowFields: string[]; scopePins: string[];
  canReadDetails: boolean;
  body: { beginDate: string; endDate: string; page: number; pageSize: number; timeFilterType: 0 | 1;
    pins: string[]; orderTypes: Array<string | number>; invoiceApplyType?: number; walletJdMediaUserIds?: string[] };
};

const record = (value: unknown): value is Value => value !== null && typeof value === 'object' && !Array.isArray(value);

const selectSource = String.raw`
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const accountPattern = new RegExp(input.accountPattern, input.accountFlags);
  const id = value => typeof value === 'string' && accountPattern.test(value);
  const walletId = value => typeof value === 'string' ? /^[1-9][0-9]{0,29}$/.test(value) : Number.isSafeInteger(value) && value > 0;
  const pageNumber = value => Number.isInteger(value) && value >= 1 && value <= input.pageableLimit;
  const pageSize = value => Number.isInteger(value) && value >= 1 && value <= input.pageSizeLimit;
  const date = value => typeof value === 'string' && /^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().startsWith(value + 'T');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const visible = element => element?.nodeType === 1 && element.isConnected && element.getClientRects().length > 0 &&
    !element.closest('[hidden], [aria-hidden="true"]') && getComputedStyle(element).visibility === 'visible';
  function select() {
    if (location.href !== input.href) return { state: 'changed' };
    if (${browserHasVerificationNotice}) return { state: 'verification' };
    if (window.top !== window || window.TrafficSourceHandler?.IS_AKSO) return { state: 'unsupported' };
    const root = document.getElementById(input.rootId)?.__vue__?.$root;
    if (!root?.$store || root.$store !== window.Store) return { state: 'unverified' };
    const store = root?.$store?.state;
    if (!store?.pin || !store.userInfo?.pin) return { state: 'unverified' };
    if (store.pin !== input.identity.accountId || store.userInfo.pin !== input.identity.accountId ||
        (store.userInfo.originMasterPin && store.userInfo.originMasterPin !== input.identity.masterAccountId)) return { state: 'mismatch' };
    if (root.$route?.path !== '/financialRecord') return { state: 'unsupported' };
    const matches = [], pending = [root], seen = new Set();
    while (pending.length) {
      const component = pending.pop();
      if (!component || seen.has(component)) continue;
      seen.add(component);
      if (typeof component.generateData === 'function' && typeof component.getCashConsumeList === 'function' &&
          typeof component.getAwardConsumeList === 'function' && typeof component.getCommissionConsumeList === 'function' &&
          typeof component.getOrderConsumeList === 'function' && visible(component.$el)) matches.push(component);
      if (Array.isArray(component.$children)) for (const child of component.$children) pending.push(child);
    }
    if (matches.length !== 1) return { state: 'unsupported' };
    const vm = matches[0];
    const product = vm.productType == 1 ? 'advertising' : vm.productType == 2 ? 'messaging' : null;
    const fund = input.funds[vm.selectedOp];
    if (vm.isCn !== true || vm.moneySymbol !== '(¥)' || vm.tenantCode === 'JDLK_JDI' || store.tenantCode === 'JDLK_JDI' ||
        vm.isKa || vm.isSeo || vm.isJbm || vm.isJyt || vm.isDXWH || !product || !fund) return { state: 'unsupported' };
    if (!Array.isArray(vm.selectedOpOptions) || !vm.selectedOpOptions.some(option => option?.label === vm.selectedOp)) {
      return { state: 'permission' };
    }
    const columns = Array.isArray(vm.columns) ? vm.columns.map(column => column?.key) : [];
    if (!['pk', 'creatTime', 'orderTypeName', 'amount'].every(field => columns.includes(field))) return { state: 'failure' };
    const rowFields = input.rowFields.filter(field => columns.includes(field) ||
      (columns.includes('userDisplayName') && ['nickname', 'userId'].includes(field)) ||
      (vm.showWalletFilter === true && ['jdShareMediaUserId', 'jdShareMediaUserName'].includes(field)));
    const raw = vm.generateData();
    if (!record(raw) || !Object.keys(raw).every(key => input.filterKeys.includes(key)) || !date(raw.beginDate) || !date(raw.endDate) ||
        raw.beginDate > raw.endDate || ![0, 1].includes(raw.timeFilterType) || !pageNumber(raw.page) || !pageSize(raw.pageSize) ||
        ![0, 1].includes(raw.isAllPin) || ![0, 1].includes(raw.isMaster) || raw.isMaster !== vm.isMaster ||
        typeof vm.isMain !== 'boolean' || vm.isMain !== store.isMain || (raw.isMaster && !vm.isMain) ||
        (store.userInfo.displayCharge != null && vm.isMain !== (store.userInfo.displayCharge == 1)) ||
        !Array.isArray(vm.curPin) || !Array.isArray(vm.subPins) || !Array.isArray(raw.pins) ||
        !Array.isArray(raw.orderTypes) || !raw.orderTypes.every(type =>
          Number.isSafeInteger(type) || (typeof type === 'string' && /^[A-Za-z0-9_-]{1,36}$/.test(type))) ||
        (raw.invoiceApplyType !== undefined && !Number.isSafeInteger(raw.invoiceApplyType))) return { state: 'failure' };
    if (raw.timeFilterType === 1 && (!raw.isMaster || fund === 'red_packet')) return { state: 'filter' };
    const pins = vm.curPin.filter(value => value != 0);
    const allowedPins = new Set(vm.subPins.map(option => option?.value));
    if (pins.some(value => !id(value) || !allowedPins.has(value)) || new Set(pins).size !== pins.length ||
        raw.isAllPin !== Number(vm.curPin.length === vm.subPins.length) || !same(raw.pins, raw.isAllPin ? [] : pins) ||
        (!raw.isAllPin && !raw.isMaster && !pins.length)) return { state: 'failure' };
    const hasWalletFilter = raw.needShowWallet !== undefined;
    if (hasWalletFilter !== (vm.showWalletFilter === true)) return { state: 'failure' };
    if (hasWalletFilter ? raw.needShowWallet !== true || ![0, 1].includes(raw.isAllWallet) || !Array.isArray(raw.walletJdMediaUserIds) ||
        !raw.walletJdMediaUserIds.every(walletId) ||
        Number(!raw.walletJdMediaUserIds.length) !== raw.isAllWallet || !same(raw.walletJdMediaUserIds, vm.curWalletIds) ||
        (raw.walletJdMediaUserIds.length > 0 && (!Array.isArray(vm.walletOptions) || raw.walletJdMediaUserIds.some(value =>
          !vm.walletOptions.some(option => option?.value === value)))) :
        raw.walletJdMediaUserIds !== undefined || raw.isAllWallet !== undefined) return { state: 'failure' };
    const body = { ...raw, page: input.options.page ?? raw.page, pageSize: input.options.page_size ?? raw.pageSize };
    if ((body.page - 1) * body.pageSize >= input.pageableLimit) return { state: 'filter' };
    if (product === 'messaging') body.moneyType = vm.selectedOp;
    const summary = hasWalletFilter && raw.isAllWallet === 0 ? null : {
      beginDate: raw.beginDate, endDate: raw.endDate, isAllPin: raw.isAllPin, isMaster: raw.isMaster, pins,
      orderTypes: raw.orderTypes, timeFilterType: raw.timeFilterType, moneyType: vm.selectedOp,
      type: product === 'advertising' ? 'ADS_PRODUCT' : 'MESSAGE_MARKETING',
      ...(raw.invoiceApplyType !== undefined ? { invoiceApplyType: raw.invoiceApplyType } : {}),
    };
    const canReadDetails = !raw.isMaster && columns.includes('operate');
    if (input.detail && !canReadDetails) return { state: 'permission' };
    if (input.detail && product === 'messaging' && input.detail.page !== 1) return { state: 'filter' };
    return { state: 'selected', product, fund, moneyType: vm.selectedOp, body, summary, rowFields, isMain: vm.isMain,
      scopePins: pins, canReadDetails,
      accountScope: raw.isMaster ? 'merchant' : raw.isAllPin ? 'all_visible_accounts' : 'selected_accounts' };
  }
`;

const requestSource = String.raw`
  ${jztAtomsBrowserRequest}
  const needsVerification = () => ${browserHasVerificationNotice};
  const hasVerificationPayload = ${jztBrowserHasVerificationPayload};
  function encodeBody(body, numericFields) {
    const numbers = Object.entries(numericFields);
    if (!numbers.length) return structuredClone(body);
    if (numbers.some(([, source]) => !/^-?(?:0|[1-9][0-9]*)$/.test(source))) return null;
    // The native SDK merges plain request objects. Its JSON string path leaves integer tokens intact.
    return '{' + Object.entries(body).map(([key, value]) => JSON.stringify(key) + ':' +
      (Object.hasOwn(numericFields, key) ? numericFields[key] : JSON.stringify(value))).join(',') + '}';
  }
  async function post(path, body, numericFields = {}) {
    const payload = encodeBody(body, numericFields);
    if (payload === null) return { state: 'failure' };
    const reply = await postAtomsRead(path, payload, input.atoms + path, signal, needsVerification);
    if (reply.state !== 'reply') return reply;
    const { status, text: raw } = reply;
    const oversized = raw.length > input.maxChars;
    let data;
    const rawNumbers = new WeakMap();
    try {
      data = JSON.parse(raw, oversized ? undefined : function(key, value, context) {
        if (typeof value !== 'number') return value;
        const source = context?.source;
        if (source && ['pk', 'orderType', 'adGroupId', 'jdShareMediaUserId'].includes(key)) {
          const fields = rawNumbers.get(this) ?? {};
          fields[key] = source;
          rawNumbers.set(this, fields);
        }
        return source;
      });
    } catch { /* An unsuccessful HTTP response can have a non-JSON body. */ }
    if (needsVerification() || hasVerificationPayload(data)) return { state: 'verification', verification: true };
    if (status === 401 || data?.error === 'NotLogin' || [data?.code, data?.subCode].some(code => String(code) === '-100')) return { state: 'auth' };
    if (status === 403 || [data?.code, data?.subCode].some(code => ['-200', '-204', '-300'].includes(String(code)))) return { state: 'permission' };
    if (oversized) return { state: 'tooLarge' };
    if (status !== 200 || String(data?.code) !== '1' || (Object.hasOwn(data, 'subCode') && String(data.subCode) !== '1') ||
        !record(data.data) || data.data.success === false) return { state: 'failure' };
    return { state: 'reply', data: data.data, rawNumbers };
  }
  const fields = (object, names) => Object.fromEntries(names.filter(name => Object.hasOwn(object, name)).map(name => [name, object[name]]));
  function truthyField(row, rawNumbers, key) {
    return Boolean(row[key]) && !(rawNumbers.get(row)?.[key] && Number(row[key]) === 0);
  }
  function reference(row, rawNumbers) {
    if (truthyField(row, rawNumbers, 'adGroupId')) {
      return { id: row.adGroupId, type: 'ad_group' };
    }
    return { id: row.planId, type: 'campaign' };
  }
  function selectDetailSource(selection, list, entries, total) {
    const { recordId, page } = input.detail;
    const offset = (selection.body.page - 1) * selection.body.pageSize;
    const remaining = Math.max(0, Math.min(total, input.pageableLimit) - offset);
    const source = entries.slice(0, remaining).find(row => row.pk === recordId);
    if (!source) return { state: 'filter' };
    if (entries.some(row => row !== source && row.pk === recordId)) return { state: 'failure' };
    if (!id(source.pin)) return { state: 'failure' };
    const types = selection.body.orderTypes;
    if (source.orderType != null && types.length && !types.some(code => String(code) === source.orderType)) return { state: 'failure' };
    const transactionDate = transactionDay(source.creatTime);
    if (!transactionDate || transactionDate < selection.body.beginDate || transactionDate > selection.body.endDate) return { state: 'failure' };
    const hasWallet = truthyField(source, list.rawNumbers, 'jdShareMediaUserId');
    const recordHeader = { ...fields(source, input.detailHeaderFields), transactionDate,
      ...(hasWallet ? fields(source, ['jdShareMediaUserId', 'jdShareMediaUserName']) : {}) };
    if (selection.product === 'messaging') {
      return { state: 'detail_result', record: recordHeader, total: '1', rows: [{ ...fields(source, ['pk', 'amount', 'remark']),
        reference: { id: source.orderNo, type: 'message_order' } }] };
    }
    if (typeof source.orderType !== 'string' || !/^[A-Za-z0-9_-]{1,36}$/.test(source.orderType)) {
      return { state: 'failure' };
    }
    const numeric = fields(list.rawNumbers.get(source) ?? {}, ['pk', 'orderType']);
    const body = { pk: source.pk, pin: source.pin, orderType: source.orderType, showDate: transactionDate.replaceAll('-', ''),
      moneyType: selection.moneyType,
      page, pageSize: input.detailPageSize, ...(hasWallet ? { needShowWallet: true } : {}) };
    return { state: 'detail_source', body, numeric, record: recordHeader, hasWallet, walletId: source.jdShareMediaUserId };
  }
  async function readDetail(selection, source) {
    const { body, numeric, hasWallet, walletId } = source;
    const detail = await post(input.paths.detail, body, numeric);
    if (detail.state !== 'reply') return detail;
    const after = select();
    if (after.state !== 'selected') return after;
    if (!same(after, selection)) return { state: 'changed' };
    const paginator = detail.data.paginator;
    const reportedRows = detail.data.data?.data;
    const rows = reportedRows == null && paginator?.total === '0' ? [] : reportedRows;
    if (!record(paginator) || (paginator.page != null && String(paginator.page) !== String(body.page)) ||
        (paginator.pageSize != null && String(paginator.pageSize) !== String(body.pageSize)) ||
        !Array.isArray(rows) || rows.length > input.detailPageSize || rows.some(row => !record(row))) return { state: 'failure' };
    if ([detail.data, detail.data.data, ...rows].some(row => row?.pin != null && row.pin !== body.pin)) return { state: 'mismatch' };
    if (hasWallet && rows.some(row => row.jdShareMediaUserId != null && row.jdShareMediaUserId !== walletId)) {
      return { state: 'mismatch' };
    }
    return { state: 'detail_result', record: source.record, total: paginator.total, rows: rows.map(row => ({
      ...fields(row, ['pk', 'amount', 'remark']), reference: reference(row, detail.rawNumbers),
    })) };
  }
  const selection = select();
  if (selection.state !== 'selected') return selection;
  if (!input.expected) return selection;
  if (!same(selection, input.expected)) return { state: 'changed' };
  const signal = AbortSignal.timeout(9500);
  if (input.detailSource) return readDetail(selection, input.detailSource);
  const path = input.paths[selection.product === 'messaging' ? 'messaging' : selection.fund];
  const list = await post(path, selection.body);
  if (list.state !== 'reply') return list;
  const afterList = select();
  if (afterList.state !== 'selected') return afterList;
  if (!same(afterList, selection)) return { state: 'changed' };
  const entries = list.data.data?.data;
  const paginator = list.data.paginator;
  if (!Array.isArray(entries) || entries.length > selection.body.pageSize || !record(paginator) ||
      String(paginator.page) !== String(selection.body.page) || String(paginator.pageSize) !== String(selection.body.pageSize) ||
      entries.some(row => !record(row))) return { state: 'failure' };
  const wallets = selection.body.walletJdMediaUserIds?.map(String) ?? [];
  if (wallets.length && entries.some(row => row.jdShareMediaUserId == null || row.jdShareMediaUserId === '')) return { state: 'failure' };
  if (entries.some(row => {
    const accountMismatch = row.pin != null && ((!selection.isMain && row.pin !== input.identity.accountId) ||
      (selection.accountScope === 'selected_accounts' && !selection.scopePins.includes(row.pin)) ||
      (selection.isMain && selection.accountScope === 'all_visible_accounts' && row.pin !== input.identity.accountId &&
        !selection.scopePins.includes(row.pin)));
    const walletMismatch = wallets.length && !wallets.includes(String(row.jdShareMediaUserId));
    return accountMismatch || walletMismatch;
  })) return { state: 'mismatch' };
  if (input.detail) {
    const total = Number(paginator.total);
    if (!/^[0-9]+$/.test(paginator.total) || !Number.isSafeInteger(total) ||
        (entries.length > 0 && (selection.body.page - 1) * selection.body.pageSize + entries.length > total)) return { state: 'failure' };
    return selectDetailSource(selection, list, entries, total);
  }
  const summary = selection.summary && await post(input.paths.summary, selection.summary);
  if (summary && summary.state !== 'reply') return summary;
  const afterSummary = select();
  if (afterSummary.state !== 'selected') return afterSummary;
  if (!same(afterSummary, selection)) return { state: 'changed' };
  const showRemarks = selection.product === 'advertising' && selection.fund === 'commission' && entries.some(row => row.amount < 0);
  const visibleFields = showRemarks ? [...selection.rowFields, 'remark'] : selection.rowFields;
  return { state: 'result', rows: entries.map(row => ({ ...fields(row, visibleFields),
      periodValue: selection.body.timeFilterType === 0 ? row.creatTime : row.settleTime })),
    paginator: fields(paginator, ['page', 'pageSize', 'total']), summary: summary ? fields(summary.data, input.totalFields) : null };
`;

const stateErrors = {
  unsupported: 'PAGE_UNSUPPORTED', unverified: 'AUTH_UNVERIFIED', unavailable: 'AUTH_UNVERIFIED', mismatch: 'IDENTITY_MISMATCH', changed: 'PAGE_READ_FAILED',
  verification: 'PLATFORM_VERIFICATION', permission: 'PERMISSION_DENIED', auth: 'AUTH_EXPIRED', tooLarge: 'PAGE_RESULT_TOO_LARGE',
  filter: 'REPORT_FILTER_INVALID',
} as const;

function assertState<State extends string>(value: unknown, expected: State): asserts value is Value & { state: State } {
  if (record(value) && value.state === expected) return;
  const state = record(value) ? value.state : null;
  throw new CdpPageError(typeof state === 'string' && Object.hasOwn(stateErrors, state)
    ? stateErrors[state as keyof typeof stateErrors] : 'PAGE_READ_FAILED');
}

function transactionDay(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (/^\d{13}$/.test(value)) return new Date(Number(value) + 8 * 3_600_000).toISOString().slice(0, 10);
  const parts = /^([1-9]\d{3}-\d{2}-\d{2})(?:([ T])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.exec(value);
  if (!parts) return null;
  const stamp = Date.parse(parts[1] + 'T00:00:00Z');
  if (!Number.isFinite(stamp) || !new Date(stamp).toISOString().startsWith(parts[1] + 'T')) return null;
  if (!parts[3]) return parts[1];
  const timestamp = Date.parse(value);
  if (parts[2] !== 'T' || !Number.isFinite(timestamp)) return null;
  const day = new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 10);
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) ? day : null;
}

async function readConsumptionPage(page: PageProbe, identity: PageIdentity, options: Options, initialClean: (value: string) => string,
  detail?: DetailOptions) {
  const href = await page.evaluate('location.href');
  if (typeof href !== 'string' || !isJztFinance(new URL(href))) throw new CdpPageError('PAGE_UNSUPPORTED');
  const input = { href, identity, options, funds, pageSizeLimit, pageableLimit, atoms: jztAtomsOrigin, paths: jztConsumptionPaths,
    rootId: jztFinanceRootId,
    rowFields, totalFields, detailHeaderFields, detailPageSize, detail: detail && { recordId: detail.recordId, page: detail.page },
    maxChars: MAX_BOUNDED_RESULT_CHARS,
    accountPattern: storedAccountIdPattern.source, accountFlags: storedAccountIdPattern.flags,
    filterKeys: ['beginDate', 'endDate', 'page', 'pageSize', 'isAllPin', 'isMaster', 'pins', 'orderTypes', 'timeFilterType',
      'invoiceApplyType', 'needShowWallet', 'walletJdMediaUserIds', 'isAllWallet'] };
  const evaluate = (expected?: ConsumptionSelection, detailSource?: Value & { state: 'detail_source' }) => evaluateJztRead(page, `(async () => {
    const input = ${JSON.stringify({ ...input, expected, detailSource })};
    ${transactionDay.toString()}
    ${selectSource}
    ${requestSource}
  })()`, MAX_BOUNDED_RESULT_CHARS);
  const selection = await evaluate();
  assertState(selection, 'selected');
  const selected = selection as unknown as ConsumptionSelection;
  const listPath = jztConsumptionPaths[selected.product === 'messaging' ? 'messaging' : selected.fund];
  const relatedPath = detail ? (selected.product === 'advertising' ? jztConsumptionPaths.detail : null)
    : selected.summary ? jztConsumptionPaths.summary : null;
  const urls = [jztAtomsOrigin + listPath, ...(relatedPath ? [jztAtomsOrigin + relatedPath] : [])];
  const checkPins = () => Promise.all(urls.map(url => assertJztRequestPin(page, url)));
  await checkPins();
  const before = await page.readCookies(urls, false);
  let result = await evaluate(selected);
  if (detail && selected.product === 'advertising') {
    assertState(result, 'detail_source');
    await checkPins();
    await detail.confirmSession();
    result = await evaluate(selected, result);
  }
  assertState(result, detail ? 'detail_result' : 'result');
  await checkPins();
  const sanitizer = createReportSanitizer([...before, ...await page.readCookies(urls, false)]);
  const clean = (value: string) => sanitizer.text(initialClean(value));
  return { result, selected, clean };
}

function readConsumptionScope(selected: ConsumptionSelection, clean: (value: string) => string) {
  const { body } = selected;
  const cleanList = (values: Array<string | number>) => values.map(String).filter(value => clean(value) === value);
  return { product_line: selected.product, fund_type: selected.fund, account_scope: selected.accountScope,
    selected_account_ids: cleanList(body.pins), selected_wallet_ids: cleanList(body.walletJdMediaUserIds ?? []),
    start_date: body.beginDate, end_date: body.endDate, date_basis: body.timeFilterType === 0 ? 'transaction' as const : 'booked' as const,
    timezone: 'Asia/Shanghai' as const, currency: 'CNY' as const, transaction_type_codes: cleanList(body.orderTypes),
    invoice_type_code: body.invoiceApplyType ?? null };
}

export async function readJztConsumption(page: PageProbe, identity: PageIdentity, options: Options, initialClean: (value: string) => string) {
  const { result, selected, clean } = await readConsumptionPage(page, identity, options, initialClean);
  const { body } = selected;
  const paginator = record(result.paginator) ? result.paginator : {};
  const total = jztReportCount(paginator.total);
  if (total === null || jztReportCount(paginator.page) !== body.page || jztReportCount(paginator.pageSize) !== body.pageSize ||
      !Array.isArray(result.rows) || (result.rows.length && (body.page - 1) * body.pageSize + result.rows.length > total)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const pageable_rows = Math.min(total, pageableLimit);
  const remaining = Math.max(0, pageable_rows - (body.page - 1) * body.pageSize);
  const rows = result.rows.slice(0, remaining).map((row: Value) => {
    const recordId = jztReportText(row.pk, clean);
    if (!recordId) throw new CdpPageError('PAGE_READ_FAILED');
    const periodDay = transactionDay(row.periodValue);
    if (periodDay && (periodDay < body.beginDate || periodDay > body.endDate)) throw new CdpPageError('PAGE_READ_FAILED');
    return { record_id: recordId, advertiser_name: jztReportText(row.nickname, clean), advertiser_user_id: jztReportText(row.userId, clean),
      transaction_date: transactionDay(jztReportText(row.creatTime, clean)), booked_at_text: jztReportText(row.settleTime, clean),
      transaction_type: jztReportText(row.orderTypeName, clean), spend: jztExactAmount(row.amount, clean),
      balance: jztExactAmount(row.balanceAmount, clean), payment_method: jztReportText(row.orderPayTypeName, clean),
      invoice_type: jztReportText(row.invoiceApplyTypeName, clean), remark: jztReportText(row.remark, clean),
      wallet_id: jztReportText(row.jdShareMediaUserId, clean),
      wallet_name: jztReportText(row.jdShareMediaUserName, clean) };
  });
  const totals = record(result.summary) ? result.summary : null;
  const promotionAmount = (key: string) => totals && selected.product === 'advertising' ? jztExactAmount(totals[key], clean) : null;
  const summary = totals ? { spend: jztExactAmount(totals.totalCost, clean), promotion_spend: promotionAmount('rtbTotalCost'),
    brand_contract_spend: promotionAmount('cpdTotalCost'), promotion_charge: promotionAmount('rtbConsumerAmount'),
    promotion_refund: promotionAmount('rtbRefundAmount') } : null;
  return { ...readConsumptionScope(selected, clean), record_details_available: selected.canReadDetails,
    page: body.page, page_size: body.pageSize, total_rows: total, pageable_rows,
    has_next: body.page * body.pageSize < pageable_rows, status: rows.length ? 'results' as const : 'empty' as const, summary, rows };
}

export async function readJztConsumptionDetail(page: PageProbe, identity: PageIdentity,
  input: z.infer<z.ZodObject<typeof jztConsumptionDetailInput>>, initialClean: (value: string) => string,
  confirmSession: () => Promise<void>) {
  const detailPage = input.page ?? 1;
  if (!Number.isSafeInteger(detailPage * detailPageSize)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { selected, result, clean } = await readConsumptionPage(page, identity,
    { page: input.record_page, page_size: input.record_page_size }, initialClean, { recordId: input.record_id, page: detailPage, confirmSession });
  const source = record(result.record) ? result.record : {};
  const recordId = jztReportText(source.pk, clean);
  const transactionDate = jztReportText(source.transactionDate, clean);
  const total = jztReportCount(result.total);
  const offset = (detailPage - 1) * detailPageSize;
  if (recordId !== input.record_id || !transactionDate || !date.safeParse(transactionDate).success || total === null ||
      !Array.isArray(result.rows) || (result.rows.length && offset + result.rows.length > total)) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const rows = result.rows.map((row: Value) => {
    const reference = record(row.reference) ? row.reference : {};
    const referenceId = jztReportText(reference.id, clean);
    return { entry_id: jztReportText(row.pk, clean), amount: jztExactAmount(row.amount, clean), reference_id: referenceId,
      reference_type: referenceId ? reference.type : null, remark: jztReportText(row.remark, clean) };
  });
  return { ...readConsumptionScope(selected, clean), record_page: selected.body.page, record_page_size: selected.body.pageSize,
    record: { record_id: recordId, advertiser_name: jztReportText(source.nickname, clean), transaction_type: jztReportText(source.orderTypeName, clean),
      transaction_date: transactionDate, amount: jztExactAmount(source.amount, clean), payment_method: jztReportText(source.orderPayTypeName, clean),
      media_account: jztReportText(source.remark, clean), wallet_id: jztReportText(source.jdShareMediaUserId, clean),
      wallet_name: jztReportText(source.jdShareMediaUserId, clean) ? jztReportText(source.jdShareMediaUserName, clean) : null },
    page: detailPage, page_size: detailPageSize, total_rows: total, has_next: detailPage * detailPageSize < total,
    status: rows.length ? 'results' as const : 'empty' as const, rows };
}

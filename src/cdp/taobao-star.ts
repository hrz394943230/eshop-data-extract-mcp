import { browserHasVerificationNotice,CdpPageError,verificationNoticePattern } from './page-errors.js';
import { evaluateUntilVerification,type PageDefinition,type PageIdentity,type PageProbe } from './page-session.js';
import { taobaoPageDefinition,taobaoVerificationRet } from './taobao-page.js';
import { starDetailPathname } from './taobao-star-constants.js';

export const taobaoStarOrigin = 'https://adstar.alimama.com';
const starRolePickerPath = '/portal/v2/pages/role/picker/index.htm';

export const selectTaobaoStarRoleExpression = String.raw`new Promise(resolve => {
  const onRolePicker = () => location.origin === ${JSON.stringify(taobaoStarOrigin)} &&
    location.pathname === ${JSON.stringify(starRolePickerPath)};
  if (!onRolePicker()) { resolve(false); return; }

  const observer = new MutationObserver(select);
  const timeout = setTimeout(() => finish(false), 5000);
  function finish(selected) {
    clearTimeout(timeout);
    observer.disconnect();
    resolve(selected);
  }
  function select() {
    if (!onRolePicker() || (${browserHasVerificationNotice})) { finish(false); return; }
    const roles = [];
    for (const card of document.querySelectorAll('[class*="RoleCardPicker__MuxCardWrapper"] > .mux-card')) {
      const buttons = [...card.querySelectorAll('button')].filter(button =>
        /^(?:主账号|员工)登录$/.test(button.textContent.replace(/\s+/g, '')) &&
        button.getClientRects().length > 0 && !button.disabled && button.getAttribute('aria-disabled') !== 'true');
      if (buttons.length === 1) roles.push({ button: buttons[0], previous: card.classList.contains('checked') });
    }
    if (!roles.length) return;
    const chosen = roles.find(role => role.previous) ?? roles[0];
    finish(true);
    chosen.button.click();
  }
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
  select();
})`;

const orderListPage = '/portal/v2/pages/myAdstar/order/list.htm';
export const taobaoStarApiEntryUrls = [taobaoStarOrigin + orderListPage] as const;
const signedInPages = new Set([
  orderListPage, starDetailPathname,
  '/portal/v2/pages/account/info.htm', '/portal/v2/pages/home/index.htm', '/portal/v2/pages/home/index_new.htm',
]);
const accountPath = '/openapi/param2/1/gateway.unionpub/union.adstar.userinfo.get.json';
const rolePath = '/openapi/param2/1/gateway.unionpub/union.oa.login.assetaccount.check';
const ordersPath = '/api/one/order/list';
const dictionaryPath = '/api/one/common/dict/list';
const columnVisibilityPath = '/api/one/order/column/display';
const taobaoStarRequestPaths = [accountPath, rolePath, ordersPath, dictionaryPath, columnVisibilityPath];
export const taobaoStarCookieUrls = taobaoStarRequestPaths.map(path => taobaoStarOrigin + path);

export const taobaoStarIdPattern = /^(?!0+$)\d{1,32}$/;
export const taobaoStarRoleTypes = [4, 5, 6, 7, 8, 9, 10] as const;
export const taobaoStarPageSizes = [10, 20, 30, 50] as const;
type StarRoleType = (typeof taobaoStarRoleTypes)[number];
type StarPageSize = (typeof taobaoStarPageSizes)[number];
export type StarOrderQuery = {
  page: number;
  pageSize: StarPageSize;
  searchBy?: 'order_id' | 'order_name';
  keyword?: string;
  status?: string;
  memberType?: string;
};

type StarOrderRow = {
  orderId: string | null;
  displayOrderId: string | null;
  orderName: string | null;
  projectId: string | null;
  projectName: string | null;
  proposalId: string | null;
  proposalName: string | null;
  proposalBriefNumber: string | null;
  memberId: string | null;
  memberName: string | null;
  serviceProviderName: string | null;
  statusCode: string | null;
  statusLabel: string | null;
  businessMode: string | null;
  media: string | null;
  resourceMode: string | null;
  paymentType: string | null;
  startTime: string | null;
  endTime: string | null;
  budget: string | null;
  serviceFee: string | null;
  serviceFeeMissing: boolean;
};
type StarAccount = { kind: 'account'; accountId: string; businessId: string; authorizationScope: string };
type StarOrders = { kind: 'orders'; roleType: StarRoleType; memberType: string | null; total: number; rows: StarOrderRow[] };
type StarFailure = { failure: CdpPageError['code'] };

export function isTaobaoStarOrderList(url: URL): boolean {
  return url.origin === taobaoStarOrigin && !url.username && !url.password && url.pathname === orderListPage;
}

export const starNativeReadScript = (request: StarOrderQuery | undefined, identity: PageIdentity | undefined, nativeBody?: string) => {
  return String.raw`(async () => {
  function own(object, key) {
    return object == null ? undefined : Object.getOwnPropertyDescriptor(object, key)?.value;
  }
  const verification = () => ${browserHasVerificationNotice};
  const fail = failure => ({ failure });
  const origin = ${JSON.stringify(taobaoStarOrigin)};
  const route = location.href;
  const query = ${JSON.stringify(request ?? null)};
  const expectedScope = ${JSON.stringify(identity?.authorizationScope ?? null)};
  const expectedOperator = ${JSON.stringify(identity?.accountId ?? null)};
  const expectedAssetMember = ${JSON.stringify(identity?.businessId ?? null)};
  const supported = ${JSON.stringify([...signedInPages])};
  const positiveId = value => {
    const raw = Number.isSafeInteger(value) ? String(value) : value;
    return typeof raw === 'string' && ${taobaoStarIdPattern}.test(raw) ? raw : null;
  };
  const code = value => {
    const raw = Number.isSafeInteger(value) ? String(value) : value;
    return typeof raw === 'string' && /^[A-Za-z0-9_.:-]{1,32}$/.test(raw) ? raw : null;
  };
  const opaqueId = value => {
    const raw = Number.isSafeInteger(value) ? String(value) : value;
    return typeof raw === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/.test(raw) ? raw : null;
  };
  function roleFrom(value) {
    const assetId = opaqueId(own(value, 'assetAccountId'));
    const employee = own(value, 'employeeId');
    const employeeId = employee == null || employee === '' ? null : opaqueId(employee);
    const wireType = own(value, 'roleType');
    const roleType = ${JSON.stringify(taobaoStarRoleTypes)}.find(type => wireType === type || wireType === String(type));
    if (!assetId || roleType === undefined || (employeeId === null && employee != null && employee !== '')) return null;
    return { assetId, employeeId, roleType, scope: [roleType, assetId, employeeId ?? ''].join('|') };
  }
  function storedRole() {
    try { return roleFrom(JSON.parse(localStorage.getItem('__role__') || 'null')); }
    catch { return null; }
  }
  function token() {
    try {
      const values = new Set(document.cookie.split(';').map(part => part.trim())
        .filter(part => part.startsWith('_tb_token_=')).map(part => decodeURIComponent(part.slice(11).replace(/\+/g, ' '))));
      return values.size > 1 ? null : [...values][0] || 'test';
    } catch { return null; }
  }
  if (location.origin !== origin || !supported.includes(location.pathname) ||
      (query && location.pathname !== ${JSON.stringify(orderListPage)})) return fail('PAGE_UNSUPPORTED');
  if (verification()) return fail('PLATFORM_VERIFICATION');
  // The saved role is only a candidate until the native account and permission APIs verify it.
  const role = storedRole();
  const csrf = token();
  if (csrf === null || !role) return fail('AUTH_UNVERIFIED');
  if (query && role.scope !== expectedScope) return fail('IDENTITY_MISMATCH');
  const signal = readSignalWithDeadline(AbortSignal.timeout(6500));
  const exactFields = new Set(['memberId', 'oaAssetAccountMemberId', 'orderId', 'settleSeqId',
    'projectId', 'eventId', 'proposalId', 'sellerBriefNo', 'orderBudget', 'serviceFeeBudget',
    'contentId', 'itemId', 'koxId', 'seedId', 'planId', 'campaignId', 'unitId', 'creativeId']);

  function localFailure() {
    if (verification()) return 'PLATFORM_VERIFICATION';
    if (location.href !== route) return 'PAGE_CHANGED';
    if (token() !== csrf) return 'AUTH_UNVERIFIED';
    if (storedRole()?.scope !== role.scope) return 'IDENTITY_MISMATCH';
  }
  async function read(path, params, rejectedAs = 'PAGE_READ_FAILED', root = 'model', allowNull = false) {
    const url = new URL(path, origin);
    const encoded = [];
    for (const [key, value] of Object.entries({ bizCode: 'adstar', _tb_token_: csrf, ...params })) {
      for (const entry of Array.isArray(value) ? value : [value]) {
        if (entry !== undefined) encoded.push(entry === null ? encodeURIComponent(key) : new URLSearchParams([[key, entry]]).toString());
      }
    }
    url.search = encoded.join('&');
    let response, body, raw;
    try {
      response = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store',
        redirect: 'manual', signal, headers: { 'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', _tb_token_: csrf } });
      raw = await response.text();
      if (raw.length > 3_000_000) return fail(localFailure() ?? 'PAGE_RESULT_TOO_LARGE');
      body = JSON.parse(raw, function (key, value, context) {
        if (typeof value !== 'number' || !exactFields.has(key)) return value;
        // Keep IDs and monetary amounts in their original wire spelling.
        return context?.source ?? (Number.isSafeInteger(value) ? String(value) : null);
      });
    } catch { /* Status and local verification can still be checked after a malformed body or failed fetch. */ }
    const messages = typeof body === 'string' ? [body] : body === undefined && raw ? [raw.replace(/<[^<>]*>/g, '')] :
      [body?.code, body?.errCode, body?.errorCode, body?.message, body?.bizErrorCode, body?.bizErrorDesc,
        body?.msgInfo, body?.info?.code, body?.info?.errCode, body?.info?.message];
    const message = messages
      .filter(value => typeof value === 'string').join(' ');
    if (verification() || ${taobaoVerificationRet}.test(message.toUpperCase()) || /安全验证|人机验证/.test(message) ||
        ${verificationNoticePattern}.test(message.trim())) return fail(stopForVerification());
    const drift = localFailure();
    if (drift) return fail(drift);
    if (response?.status === 401 || String(body?.code) === '601' || /nologin|未登录|登录(?:已)?(?:失效|过期)/i.test(message) ||
        body?.model?.noLogin === true) return fail('AUTH_EXPIRED');
    if (response?.status === 403 || /无权限|权限不足|没有权限|无权访问|PERMISSION_DENIED/i.test(message)) return fail('PERMISSION_DENIED');
    if (response?.type === 'opaqueredirect') return fail(stopForReadRedirect());
    if (response?.ok && body?.success === false) return fail(rejectedAs);
    const payload = body?.[root];
    if (!response?.ok || !body || body.info?.ok === false ||
        (payload === null ? !allowNull : payload === undefined || typeof payload !== 'object')) return fail('PAGE_READ_FAILED');
    return { model: payload, scope: body };
  }

  {
    const account = await read(${JSON.stringify(accountPath)}, { roleType: role?.roleType ?? '' });
    if (account.failure) return account;
    const accountId = positiveId(account.model.memberId);
    const businessId = positiveId(account.model.oaAssetAccountMemberId);
    if (!accountId || !businessId) return fail('AUTH_UNVERIFIED');
    if (query && (accountId !== expectedOperator || businessId !== expectedAssetMember)) return fail('IDENTITY_MISMATCH');
    const roleParams = { assetAccountId: role.assetId };
    if (role.employeeId !== null) roleParams.employeeId = role.employeeId;
    const confirmed = await read(${JSON.stringify(rolePath)}, roleParams, 'PERMISSION_DENIED');
    if (confirmed.failure) return confirmed;
    const { checkResult, valid } = confirmed.model;
    if (checkResult === false || valid === false) return fail('PERMISSION_DENIED');
    if (checkResult !== true && valid !== true) return fail('AUTH_UNVERIFIED');
    if (!query) return { kind: 'account', accountId, businessId, authorizationScope: role.scope };
  }

  ${nativeBody ? `return await (async () => { ${nativeBody} })();` : ''}
  const params = { saleType: 1, pageNo: query.page, pageSize: query.pageSize };
  if (role.roleType === 5) params.memberType = query.memberType ?? '5';
  else if (query.memberType !== undefined) return fail('REPORT_FILTER_INVALID');
  if (query.keyword) {
    if (csrf !== 'test' && query.keyword.includes(csrf)) return fail('REPORT_FILTER_INVALID');
    params.keyword = query.keyword;
    params.keywordType = query.searchBy === 'order_id' ? 101 : 103;
  }
  const selections = [['orderStatus', 'OneOrderStatusDict', query.status], ['memberType', 'OneMemberTypeDict', query.memberType]]
    .filter(([, , selected]) => selected !== undefined);
  if (selections.length) {
    const typeList = selections.map(([, dictionary]) => dictionary);
    const dictionary = await read(${JSON.stringify(dictionaryPath)}, { typeList });
    if (dictionary.failure) return dictionary;
    for (const [param, key, selected] of selections) {
      const options = dictionary.model[key];
      if (!Array.isArray(options)) return fail('PAGE_READ_FAILED');
      if (!options.some(row => code(row?.value) === selected)) return fail('REPORT_FILTER_INVALID');
      params[param] = selected;
    }
  }
  const response = await read(${JSON.stringify(ordersPath)}, params);
  if (response.failure) return response;
  const { result, totalCount } = response.model;
  const offset = (query.page - 1) * query.pageSize;
  if (!Array.isArray(result) || !Number.isSafeInteger(totalCount) || totalCount < 0 ||
      result.length !== Math.min(query.pageSize, Math.max(0, totalCount - offset))) {
    return fail('PAGE_READ_FAILED');
  }
  let canReadProposal = false;
  if (result.some(row => row?.proposalId || row?.proposalName || row?.sellerBriefNo)) {
    const visibility = await read(${JSON.stringify(columnVisibilityPath)}, { type: 'order',
      columnNames: 'proposalInfo', memberId: expectedAssetMember });
    if (visibility.failure && visibility.failure !== 'PERMISSION_DENIED') return visibility;
    canReadProposal = [1, '1'].includes(visibility.model?.proposalInfo);
  }
  const canReadAgency = role.roleType === 5 && params.memberType === '6';
  const text = value => typeof value === 'string' && value.trim() && value.length <= 240 ? value : null;
  const amount = value => typeof value === 'string' && /^\d{1,16}(?:\.\d{1,2})?$/.test(value) ? value : null;
  const seen = new Set();
  const rows = [];
  for (const entry of result) {
    const orderId = positiveId(entry?.orderId);
    const displayOrderId = positiveId(entry?.settleSeqId);
    const key = orderId ?? displayOrderId;
    if (!key || seen.has(key)) return fail('PAGE_READ_FAILED');
    seen.add(key);
    const rawFee = entry.serviceFee?.serviceFeeBudget;
    rows.push({
      orderId, displayOrderId, orderName: text(entry.orderName), projectId: positiveId(entry.projectId),
      projectName: text(entry.projectName), proposalId: canReadProposal ? positiveId(entry.proposalId) : null,
      proposalName: canReadProposal ? text(entry.proposalName) : null, proposalBriefNumber: canReadProposal ? text(entry.sellerBriefNo) : null,
      memberId: canReadAgency ? positiveId(entry.memberId) : null, memberName: canReadAgency ? text(entry.memberName) : null,
      serviceProviderName: text(entry.bearServiceProvider?.name),
      statusCode: code(entry.orderStatus), statusLabel: text(entry.orderStatusDesc), businessMode: text(entry.businessModeDesc),
      media: text(entry.mediaDesc), resourceMode: text(entry.resourceModeDesc), paymentType: text(entry.paymentTypeDesc),
      startTime: text(entry.startTime), endTime: entry.endTime === '2999-12-31' ? null : text(entry.endTime),
      budget: amount(entry.orderBudget), serviceFee: amount(rawFee), serviceFeeMissing: rawFee == null,
    });
  }
  return { kind: 'orders', roleType: role.roleType, memberType: params.memberType ?? null, total: totalCount, rows };
})()`;
};

async function readOnStarPage(page: PageProbe, request?: StarOrderQuery, identity?: PageIdentity) {
  const result = await evaluateUntilVerification(page, starNativeReadScript(request, identity), 'main', request ? 650_000 : 1_000) as
    StarAccount | StarOrders | StarFailure | null;
  if (result && 'failure' in result) throw new CdpPageError(result.failure);
  return result;
}

export function taobaoStarPageDefinition(base: PageDefinition): PageDefinition {
  return {
    classify(url) {
      if (url.username || url.password) return;
      if (taobaoPageDefinition.classify(url) === 'verification') return 'verification';
      if (url.origin === 'https://login.m.taobao.com' && url.pathname === '/login.htm') {
        const redirect = url.searchParams.getAll('tpl_redirect_url');
        try {
          if (redirect.length === 1) {
            const destination = new URL(redirect[0]);
            if (destination.origin === taobaoStarOrigin && !destination.username && !destination.password) return 'login';
          }
        } catch { /* Other Taobao login tabs do not identify a Star session. */ }
      }
      if (url.origin !== taobaoStarOrigin) return;
      const classified = base.classify(url);
      if (classified !== 'supported') return classified;
      if (url.pathname === starRolePickerPath) return 'role_selection';
      if (['/', '/index.htm', '/portal/v2/pages/login/index.htm'].includes(url.pathname)) return 'login';
      if (signedInPages.has(url.pathname)) return 'supported';
    },
    async identify(page) {
      const result = await readOnStarPage(page);
      if (result?.kind !== 'account') throw new CdpPageError('AUTH_UNVERIFIED');
      const { accountId, businessId, authorizationScope } = result;
      return { accountId, businessId, authorizationScope };
    },
  };
}

export async function readTaobaoStarOrders(page: PageProbe, identity: PageIdentity, query: StarOrderQuery) {
  const result = await readOnStarPage(page, query, identity);
  if (result?.kind !== 'orders') throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

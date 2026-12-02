import { randomUUID } from 'node:crypto';
import { visibleFunctions } from './merchant-page.js';
import { browserHasVerificationNotice, CdpPageError, verificationNoticePattern } from './page-errors.js';
import { evaluateUntilVerification, type PageDefinition, type PageIdentity, type PageProbe } from './page-session.js';
import { browserCommittedReactContextFunction, browserReactHostFunctions } from './react-context.js';
import { starContentLinksPath, type StarContentLinksQuery, type StarContentLinksResult } from './taobao-star-content-links.js';
import { starDetailPathname, starEffectBrowserFunctions, starEffectPaths, starOrderDetailApiPath, type StarEffectReport } from './taobao-star-effect.js';
import type { StarEffectDetailQuery, StarEffectDetailResult } from './taobao-star-effect-details.js';
import { starFeedProductsPath, type StarFeedProductsQuery, type StarFeedProductsResult } from './taobao-star-feed-products.js';
import { starTalentPaths, type StarTalentQuery, type StarTalentResult } from './taobao-star-talents.js';
import { starCreatorInfoCookiePaths, type StarCreatorInfoQuery, type StarCreatorInfoResult } from './taobao-star-creator-info.js';
import { isStarCrowdReport, starAnalysisContentOptionsPath, starAnalysisTabsPath, type StarAnalysisMode, type StarAnalysisSelection } from './taobao-star-analysis.js';
import { starConversionConfigPath, starConversionPath, type StarConversionResult } from './taobao-star-conversion.js';
import type { StarGoodsConversionResult } from './taobao-star-goods-conversion.js';
import { starCrowdFunnelCookiePaths, type StarCrowdFunnelResult, type StarCrowdSearchResult } from './taobao-star-crowd-funnel.js';
import { starPortraitCookieUrls, starPortraitRequestGuard, type StarCrowdPortraitResult } from './taobao-star-crowd-portrait.js';
import { starSearchWordsPath, type StarSearchWordsResult } from './taobao-star-search-words.js';
import { starTopItemsPath, type StarTopItemsResult } from './taobao-star-top-items.js';
import { taobaoPageDefinition, taobaoVerificationRet } from './taobao-page.js';

export const taobaoStarOrigin = 'https://adstar.alimama.com';
const orderListPage = '/portal/v2/pages/myAdstar/order/list.htm';
const signedInPages = new Set([
  orderListPage, starDetailPathname,
  '/portal/v2/pages/account/info.htm', '/portal/v2/pages/home/index.htm', '/portal/v2/pages/home/index_new.htm',
]);
const accountPath = '/openapi/param2/1/gateway.unionpub/union.adstar.userinfo.get.json';
const rolePath = '/openapi/param2/1/gateway.unionpub/union.oa.login.assetaccount.check';
const ordersPath = '/api/one/order/list';
const dictionaryPath = '/api/one/common/dict/list';
const columnVisibilityPath = '/api/one/order/column/display';
const taobaoStarRequestPaths = [accountPath, rolePath, ordersPath, dictionaryPath, columnVisibilityPath,
  ...starEffectPaths, starContentLinksPath, starFeedProductsPath, ...starTalentPaths, ...starCreatorInfoCookiePaths,
  starAnalysisTabsPath, starAnalysisContentOptionsPath, starSearchWordsPath, starTopItemsPath, starConversionPath, ...starCrowdFunnelCookiePaths];
export const taobaoStarCookieUrls = [...taobaoStarRequestPaths.map(path => taobaoStarOrigin + path), ...starPortraitCookieUrls];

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
export function isTaobaoStarOrderDetail(url: URL): boolean {
  return url.origin === taobaoStarOrigin && !url.username && !url.password && url.pathname === starDetailPathname;
}

type StarReadRequest = StarOrderQuery | 'effect' | { effectDetails: StarEffectDetailQuery } |
  { contentLinks: StarContentLinksQuery } | { feedProducts: StarFeedProductsQuery } | { talents: StarTalentQuery } |
  { creatorInfo: StarCreatorInfoQuery } | { analysis: { mode: StarAnalysisMode; selection: 'inspect' | StarAnalysisSelection } };

const browserRead = (request?: StarReadRequest, identity?: PageIdentity, portraitReadMarker?: string) => {
  const detailQuery = typeof request === 'object' && 'effectDetails' in request ? request.effectDetails : null;
  const contentQuery = typeof request === 'object' && 'contentLinks' in request ? request.contentLinks : null;
  const feedProductsQuery = typeof request === 'object' && 'feedProducts' in request ? request.feedProducts : null;
  const talentQuery = typeof request === 'object' && 'talents' in request ? request.talents : null;
  const creatorQuery = typeof request === 'object' && 'creatorInfo' in request ? request.creatorInfo : null;
  const analysis = typeof request === 'object' && 'analysis' in request ? request.analysis : null;
  const searchWordsQuery = analysis?.mode === 'searchWords';
  const conversionQuery = analysis?.mode === 'conversion';
  const goodsQuery = analysis?.mode === 'goodsConversion';
  const crowdQuery = analysis !== null && isStarCrowdReport(analysis.mode);
  const portraitQuery = analysis?.mode === 'crowdPortrait';
  const topItemsQuery = analysis?.mode === 'topItems';
  const effectMode = detailQuery ? 'details' : contentQuery ? 'content' : feedProductsQuery ? 'feedProducts' :
    talentQuery ? 'talents' : creatorQuery ? 'creatorInfo' : analysis?.mode ?? (request === 'effect' ? 'summary' : null);
  const effectRequest = effectMode !== null;
  return String.raw`(async () => {
  ${visibleFunctions}
  ${browserReactHostFunctions}
  ${browserCommittedReactContextFunction}
  const verification = () => ${browserHasVerificationNotice};
  const portraitReadMarker = ${JSON.stringify(portraitReadMarker ?? null)};
  const fail = failure => ({ failure });
  const origin = ${JSON.stringify(taobaoStarOrigin)};
  const route = location.href;
  const query = ${JSON.stringify(effectRequest ? null : request ?? null)};
  const effect = ${effectRequest};
  const effectQuery = ${JSON.stringify(detailQuery ?? contentQuery ?? feedProductsQuery ?? talentQuery ?? creatorQuery ?? analysis?.selection ?? null)};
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
  function committedIdentity(anchor) {
    if (!anchor) return null;
    const contexts = own(window, '__umd_context_');
    const roleProvider = own(own(contexts, 'RoleContext'), 'Provider');
    const userProvider = own(own(contexts, 'UserContext'), 'Provider');
    if (!roleProvider || !userProvider || roleProvider === userProvider) return null;
    const context = committedContext(anchor, () => false, null, (fiber, _parent, inherited) => {
      if (fiber.tag !== 10) return inherited;
      const type = own(fiber, 'type');
      const value = own(own(fiber, 'memoizedProps'), 'value');
      if (type === roleProvider) return { ...inherited, role: value };
      if (type === userProvider) return { ...inherited, user: value };
      return inherited;
    })?.scope;
    const role = roleFrom(context?.role);
    const accountId = positiveId(own(context?.user, 'memberId'));
    const businessId = positiveId(own(context?.user, 'oaAssetAccountMemberId'));
    const roleName = ${talentQuery !== null || creatorQuery !== null} ? own(context?.role, 'roleName') : undefined;
    return role && accountId && businessId && own(context.user, 'noLogin') !== true
      ? { role, accountId, businessId, roleName } : null;
  }
  function token() {
    try {
      const values = new Set(document.cookie.split(';').map(part => part.trim())
        .filter(part => part.startsWith('_tb_token_=')).map(part => decodeURIComponent(part.slice(11).replace(/\+/g, ' '))));
      return values.size > 1 ? null : [...values][0] || 'test';
    } catch { return null; }
  }
  function starPageDenied() {
    return [...document.querySelectorAll('.mt100.f16.tc')].some(node => visible(node) &&
      visibleText(node).startsWith('您查看的页面不存在或无权限查看当前页面，请返回'));
  }
  function orderSurface() {
    if (starPageDenied()) return 'PERMISSION_DENIED';
    const panels = [...document.querySelectorAll('.panel-body-single-table')].filter(visible);
    const search = [...document.querySelectorAll('[data-spm-click*="locaid=d_onebp_orderList_search"]')].some(visible);
    return panels.length === 1 && search ? panels[0] : null;
  }
  ${effectMode ? starEffectBrowserFunctions(orderListPage, effectMode, taobaoStarPageSizes) : ''}

  if (location.origin !== origin || !supported.includes(location.pathname) ||
      (query && location.pathname !== ${JSON.stringify(orderListPage)}) ||
      (effect && location.pathname !== ${JSON.stringify(starDetailPathname)})) return fail('PAGE_UNSUPPORTED');
  if (verification()) return fail('PLATFORM_VERIFICATION');
  const before = effect ? effectView() : null;
  if (before === 'PERMISSION_DENIED') return fail(before);
  if (effect && !before) return null;
  const panel = query ? orderSurface() : null;
  if (query && (!panel || panel === 'PERMISSION_DENIED')) return fail(panel ?? 'PAGE_READ_FAILED');
  const headers = query || effect ? [] : [...document.querySelectorAll('header[data-spm="portalLayoutHeader"]')].filter(visible);
  const anchor = before?.branch ?? panel ?? (headers.length === 1 ? headers[0] : null);
  const mounted = committedIdentity(anchor);
  const cachedRole = storedRole();
  if (mounted && mounted.role.scope !== cachedRole?.scope) return fail('IDENTITY_MISMATCH');
  const role = mounted?.role ?? cachedRole;
  const csrf = token();
  if (csrf === null || ((query || effect) && !mounted)) return fail('AUTH_UNVERIFIED');
  if ((query || effect) && (mounted.role.scope !== expectedScope || mounted.accountId !== expectedOperator ||
      mounted.businessId !== expectedAssetMember)) return fail('IDENTITY_MISMATCH');
  ${analysis ? `
  if (!before.order.canRead) return fail('PERMISSION_DENIED');
  if (!before.settings) return effectQuery === 'inspect' ? null : fail('PAGE_CHANGED');
  const selection = { kind: 'analysis_selection', orderId: before.order.orderId, displayOrderId: before.order.displayOrderId,
    media: before.order.media, contentId: ${goodsQuery || crowdQuery || portraitQuery ? 'null' : 'before.settings.contentId'}, orderSnapshot: JSON.stringify(before.order),
    ${conversionQuery ? 'ownerType: before.settings.ownerType,' : ''}
    ${goodsQuery ? 'goods: before.settings.selection,' : ''}
    ${crowdQuery ? 'crowd: before.settings.selection,' : ''}
    ${portraitQuery ? 'portrait: before.settings.selection,' : ''} };
  const wireValues = [selection.orderId, selection.displayOrderId, selection.media, selection.contentId, selection.ownerType];
  ${goodsQuery ? `wireValues.push(selection.goods.start, selection.goods.end, selection.goods.page, selection.goods.pageSize);
  for (const [key, value] of Object.entries(selection.goods.filters)) wireValues.push(key, ...[value].flat());` : ''}
  ${crowdQuery ? `
  wireValues.push(selection.crowd.annual, selection.crowd.businessMode, selection.crowd.saleType);
  for (const filters of [selection.crowd.filters, selection.crowd.detail?.filters ?? {}])
    for (const [key, value] of Object.entries(filters)) wireValues.push(key, ...[value].flat());
  if (selection.crowd.detail) {
    const { dimension, label, start, end, page, pageSize, orderByColumn, orderByDirection } = selection.crowd.detail;
    wireValues.push(dimension, label, start, end, page, pageSize, orderByColumn, orderByDirection);
  }` : ''}
  ${portraitQuery ? `
  const portrait = selection.portrait;
  wireValues.push(portrait.target, portrait.comparison, ...(portrait.view === 'legacy_event'
    ? [portrait.start, portrait.end, portrait.mediaType] : [portrait.days, portrait.scene, ...portrait.mediaKeys]));` : ''}
  if (csrf !== 'test' && wireValues.some(value => value != null && String(value).includes(csrf))) return null;
  if (effectQuery === 'inspect') return selection;
  if (JSON.stringify(selection) !== JSON.stringify(effectQuery)) return fail('PAGE_CHANGED');` : ''}
  const signal = readSignalWithDeadline(AbortSignal.timeout(effect ? 11000 : 6500));
  const exactTalentAmounts = new Set(${JSON.stringify(talentQuery ? ['serviceFeeBudget', 'mediaTotalFee', 'actualServiceFee',
    'totalFee', 'subEventUsedFee', 'settledSubEventServiceFee'] : [])});
  const exactFields = new Set(['memberId', 'oaAssetAccountMemberId', 'orderId', 'settleSeqId',
    'projectId', 'eventId', 'proposalId', 'sellerBriefNo', 'orderBudget', 'serviceFeeBudget', ...exactTalentAmounts,
    ...${JSON.stringify(contentQuery ? ['contentId', 'pid', 'itemId', 'zkPrice'] :
      feedProductsQuery ? ['feedProductBudget', 'advertisingAmount'] : talentQuery ? ['mediaEventId'] :
        creatorQuery ? ['productUniqueKey'] : searchWordsQuery ? ['contentId', 'value'] :
          conversionQuery ? ['contentId', 'ownerType', 'value', 'defaultValue'] : analysis ? ['contentId', 'itemId'] : [])}]);

  function localFailure() {
    if (verification()) return 'PLATFORM_VERIFICATION';
    if (location.href !== route) return 'PAGE_CHANGED';
    if (token() !== csrf) return 'AUTH_UNVERIFIED';
    if ((storedRole()?.scope ?? null) !== (cachedRole?.scope ?? null) ||
        JSON.stringify(committedIdentity(anchor)) !== JSON.stringify(mounted)) return 'IDENTITY_MISMATCH';
    if (effect) {
      const current = effectView();
      if (current === 'PERMISSION_DENIED') return current;
      if (current?.branch !== before.branch || current.surface !== before.surface ||
          !sameOrder(current.order, before.order) || current.order.canRead !== before.order.canRead ||
          JSON.stringify(current.settings) !== JSON.stringify(before.settings)) return 'PAGE_CHANGED';
    }
    if (query) {
      const current = orderSurface();
      if (current === 'PERMISSION_DENIED') return current;
      if (current !== panel) return 'PAGE_CHANGED';
    }
  }
  async function read(path, params, rejectedAs = 'PAGE_READ_FAILED', exactNumbers = false, envelope = 'model', allowNull = exactNumbers) {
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
      const itemFlags = ${creatorQuery !== null} && exactNumbers ? new WeakMap() : null;
      body = JSON.parse(raw, function (key, value, context) {
        if (itemFlags && key === 'repeatFlag' && typeof value === 'number') itemFlags.set(this, Boolean(value));
        if (itemFlags && key === 'itemInfo' && itemFlags.has(value)) value.repeatFlag = itemFlags.get(value);
        if (typeof value !== 'number' || (!exactNumbers && !exactFields.has(key))) return value;
        // The content drawer renders a numeric zero price as missing and a string "0" as a price.
        if (${contentQuery !== null} && envelope === 'data' && key === 'zkPrice' && value === 0) return value;
        ${analysis ? `
        // Preserve the scope carried by a wire number without treating it as an opaque ID string.
        if (analysisIdentifierKeys.includes(key) ||
            ${searchWordsQuery || conversionQuery ? `(path === ${JSON.stringify(starAnalysisContentOptionsPath)} && key === 'value')` :
              topItemsQuery ? `(path === ${JSON.stringify(starTopItemsPath)} && key === 'itemId')` : 'false'})
          return numericAnalysisIdentifier(context?.source);` : ''}
        ${conversionQuery ? `
        if (key === 'ownerType' || (path === ${JSON.stringify(starConversionConfigPath)} && ['value', 'defaultValue'].includes(key)))
          return conversionOwnerNumber(value, context?.source);` : ''}
        // A browser without the wire spelling can already have rounded a decimal to a safe integer.
        if (${creatorQuery !== null} && !context?.source &&
            (key === 'productUniqueKey' || (exactNumbers && ['orderId', 'projectId'].includes(key)))) return false;
        const exactCreatorCell = ${creatorQuery !== null} && exactNumbers && !['totalCount', 'pageNo', 'pageSize'].includes(key);
        const exactSearchWordValue = ${searchWordsQuery} && key === 'value';
        const exactAnalysisCell = ${conversionQuery || goodsQuery || crowdQuery} && exactNumbers
          ${goodsQuery || crowdQuery ? "&& !['totalCount', 'pageNo', 'pageSize'].includes(key)" : ''};
        return context?.source ?? (!exactTalentAmounts.has(key) && !exactCreatorCell && !exactSearchWordValue && !exactAnalysisCell && Number.isSafeInteger(value)
          ? String(value) : null);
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
    const payload = body?.[envelope];
    const emptyPayload = payload === null && allowNull && body?.success === true;
    if (!response?.ok || !body || body.info?.ok === false ||
        (!emptyPayload && (payload == null || typeof payload !== 'object'))) return fail('PAGE_READ_FAILED');
    ${analysis ? `
    const scope = Object.fromEntries([...analysisIdentifierKeys, 'media'${conversionQuery ? ", 'ownerType', 'mediaType', 'bizType'" : ''}
      ${goodsQuery ? ", 'mediaType', 'bizType', 'dataBatch', 'startTime', 'endTime', 'pageNo', 'pageSize', ...Object.keys(selection.goods.filters)" : ''}
      ${crowdQuery ? ", ...crowdWireFields, ...Object.keys(selection.crowd.filters), ...Object.keys(selection.crowd.detail?.filters ?? {})" : ''}
      ${portraitQuery ? ", 'mediaType'" : ''}]
      .filter(key => Object.hasOwn(body, key))
      .map(key => [key, own(body, key)]));
    return { model: payload, scope };` : contentQuery ?
      `return { model: payload, scope: { eventId: own(body, 'eventId'), orderId: own(body, 'orderId') } };` : 'return { model: payload };'}
  }

  if (effect) return readStarEffect(before, read, effectQuery);
  if (!query) {
    const account = await read(${JSON.stringify(accountPath)}, { roleType: role?.roleType ?? '' });
    if (account.failure) return account;
    if (!mounted) return fail('AUTH_UNVERIFIED');
    const accountId = positiveId(account.model.memberId);
    const businessId = positiveId(account.model.oaAssetAccountMemberId);
    if (!accountId || !businessId) return fail('AUTH_UNVERIFIED');
    if (accountId !== mounted.accountId || businessId !== mounted.businessId) return fail('IDENTITY_MISMATCH');
    const roleParams = { assetAccountId: role.assetId };
    if (role.employeeId !== null) roleParams.employeeId = role.employeeId;
    const confirmed = await read(${JSON.stringify(rolePath)}, roleParams, 'PERMISSION_DENIED');
    if (confirmed.failure) return confirmed;
    if (confirmed.model.checkResult === false) return fail('PERMISSION_DENIED');
    if (confirmed.model.checkResult !== true) return fail('AUTH_UNVERIFIED');
    return { kind: 'account', accountId, businessId, authorizationScope: role.scope };
  }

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

async function readOnStarPage(page: PageProbe, request?: StarReadRequest, identity?: PageIdentity) {
  const effect = request === 'effect' || (request && ('effectDetails' in request || 'contentLinks' in request ||
    'feedProducts' in request || 'talents' in request || 'creatorInfo' in request || 'analysis' in request));
  const maxSize = effect ? 2_000_000 : request ? 650_000 : 1_000;
  const marker = request && typeof request === 'object' && 'analysis' in request && request.analysis.mode === 'crowdPortrait' &&
    request.analysis.selection !== 'inspect' ? randomUUID() : undefined;
  const guard: Parameters<PageProbe['evaluate']>[6] = marker ? {
    ...starPortraitRequestGuard(marker),
    allowsUnmarkedRequest(request) {
      const url = new URL(request.url);
      return request.method === 'GET' && url.origin === taobaoStarOrigin && !url.username && !url.password &&
        [starOrderDetailApiPath, starAnalysisTabsPath].includes(url.pathname);
    },
  } : undefined;
  const result = await evaluateUntilVerification(page, browserRead(request, identity, marker), 'main', maxSize, guard) as
    StarAccount | StarOrders | StarEffectReport | StarEffectDetailResult | StarContentLinksResult | StarFeedProductsResult |
    StarTalentResult | StarCreatorInfoResult | StarAnalysisSelection | StarSearchWordsResult | StarTopItemsResult | StarConversionResult |
    StarGoodsConversionResult | StarCrowdFunnelResult | StarCrowdSearchResult | StarCrowdPortraitResult |
    StarFailure | null;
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
      if (['/', '/index.htm', '/portal/v2/pages/role/picker/index.htm', '/portal/v2/pages/login/index.htm'].includes(url.pathname)) return 'login';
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

export async function readTaobaoStarEffect(page: PageProbe, identity: PageIdentity) {
  const result = await readOnStarPage(page, 'effect', identity);
  return result?.kind === 'effect' ? result : null;
}

export async function readTaobaoStarEffectDetails(page: PageProbe, identity: PageIdentity, query: StarEffectDetailQuery) {
  const result = await readOnStarPage(page, { effectDetails: query }, identity);
  return result?.kind === 'effect_details' ? result : null;
}

export async function readTaobaoStarContentLinks(page: PageProbe, identity: PageIdentity, query: StarContentLinksQuery) {
  const result = await readOnStarPage(page, { contentLinks: query }, identity);
  return result?.kind === 'content_links' ? result : null;
}

export async function readTaobaoStarFeedProducts(page: PageProbe, identity: PageIdentity, query: StarFeedProductsQuery) {
  const result = await readOnStarPage(page, { feedProducts: query }, identity);
  return result?.kind === 'feed_products' ? result : null;
}

export async function readTaobaoStarTalents(page: PageProbe, identity: PageIdentity, query: StarTalentQuery) {
  const result = await readOnStarPage(page, { talents: query }, identity);
  return result?.kind === 'talents' ? result : null;
}

export async function readTaobaoStarCreatorInfo(page: PageProbe, identity: PageIdentity, query: StarCreatorInfoQuery) {
  const result = await readOnStarPage(page, { creatorInfo: query }, identity);
  return result?.kind === 'creator_info' ? result : null;
}

async function readTaobaoStarAnalysis(page: PageProbe, identity: PageIdentity, mode: StarAnalysisMode,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const selection = await readOnStarPage(page, { analysis: { mode, selection: 'inspect' } }, identity);
  if (selection?.kind !== 'analysis_selection' || !allowSelection(selection)) return null;
  return readOnStarPage(page, { analysis: { mode, selection } }, identity);
}

export async function readTaobaoStarSearchWords(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'searchWords', allowSelection);
  return result?.kind === 'search_words' ? result : null;
}

export async function readTaobaoStarTopItems(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'topItems', allowSelection);
  return result?.kind === 'top_items' ? result : null;
}

export async function readTaobaoStarConversion(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'conversion', allowSelection);
  return result?.kind === 'conversion' ? result : null;
}

export async function readTaobaoStarGoodsConversion(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'goodsConversion', allowSelection);
  return result?.kind === 'goods_conversion' ? result : null;
}

export async function readTaobaoStarCrowdFunnel(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'crowdFunnel', allowSelection);
  return result?.kind === 'crowd_funnel' ? result : null;
}

export async function readTaobaoStarCrowdSearch(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'crowdSearch', allowSelection);
  return result?.kind === 'crowd_search' ? result : null;
}

export async function readTaobaoStarCrowdPortrait(page: PageProbe, identity: PageIdentity,
  allowSelection: (selection: StarAnalysisSelection) => boolean) {
  const result = await readTaobaoStarAnalysis(page, identity, 'crowdPortrait', allowSelection);
  return result?.kind === 'crowd_portrait' ? result : null;
}

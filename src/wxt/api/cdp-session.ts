import { browserHasVerificationNotice, CdpPageError, isCdpSessionFailure } from '../../cdp/page-errors.js';
import { evaluateUntilVerification, type PageDefinition, type PageIdentity, type PageProbe } from '../../cdp/page-session.js';
import { createReportSanitizer, reportIdentityCookies } from '../../cdp/report-sanitizer.js';
import { wxtCsrfExpression, wxtCsrfReadyExpression } from '../../cookie/cdp-wxt-csrf.js';
import { resolveAlimamaReportSnapshot, withPlatformApiSession } from '../../cookie/manager.js';
import { MAX_CONCURRENCY, REQUEST_TIMEOUT } from '../../config.js';
import { API_BASE, HEADERS_BASE, PAGE_SIZE, SCENE_CONFIG, WXT_IDENTITY_COOKIE_NAMES } from '../config.js';
import { readCreativeRatio, readDecimal, sceneSummaryValueIsSafe } from '../normalize/overview-scene.js';
import { readPlanNames } from '../normalize/plan-row.js';
import { RateLimiter } from './rate-limiter.js';
import { OPERATION_LOG_PAGE_SIZE, SUMMARY_METRIC_FIELDS, type WxtReportOperation, type WxtReportPost } from './client.js';
import type {
  AdgroupDetail, AigcCreativeTotalReport, CampaignDetail, CampaignTrendReportPage, CreativeMaterialInterest, CreativeMaterialReportRow,
  FindPageResponse, KeywordHourlyReportRow, KeywordReportRow, KeywordScoreLookup, PotentialKeywordReportRow,
  ReportSummaryItem, SceneError, WxtEntityReportPage, WxtReportMetricRow,
} from './types.js';

const endpoints = {
  access: '/member/checkAccess.json',
  overview: '/report/query.json',
  summary: '/report/query.json',
  summaryComparison: '/report/query.json',
  plans: '/campaign/horizontal/findPage.json',
  campaignPage: '/campaign/horizontal/findPage.json',
  campaignDetail: '/campaign/get.json',
  adgroupDetail: '/adgroup/get.json',
  operationLogs: '/oplog/findList.json',
  crowdBindings: '/crowd/findList.json',
  creativePage: '/creative/horizontal/findPage.json',
  keywordPage: '/bidword/findList.json',
  keywordMembership: '/bidword/findList.json',
  keywordHourly: '/report/query.json',
  trendTopics: '/report/query.json',
  trendKeywords: '/report/query.json',
  potentialKeywords: '/potential/bidword/findList.json',
  creativeInsightEligibility: '/creative/tabCheck.json',
  creativeMaterials: '/creative/material/report.json',
  aigcCreativeTotal: '/creative/material/totalReport.json',
  creativeMaterialContent: '/creative/material/contentInsight.json',
  creativeMaterialInterest: '/creative/material/interestWord.json',
  keywordScores: '/bidword/qscore/list.json',
  negativeKeywords: '/bidword/blackword/findList.json',
  crowdPage: '/crowd/horizontal/findPage.json',
  adgroupPage: '/adgroup/horizontal/findPage.json',
  campaignGroupPage: '/campaignGroup/findPage.json',
  marketingScenes: '/component/findList.json',
} as const;

type Operation = keyof typeof endpoints;
type BrowserReply = { status: 'ok'; data: unknown; csrfId?: string } |
  { status: 'auth' | 'permission' | 'verification' | 'redirect' | 'unverified' | 'identity' | 'filter' | 'failed' };

function isEntityReportPage(operation: Operation) {
  return operation === 'creativePage' || operation === 'keywordPage' || operation === 'keywordMembership' || operation === 'crowdPage' ||
    operation === 'adgroupPage' || operation === 'campaignGroupPage';
}

const WXT_REQUEST_TIMEOUT = 25_000;
const reportLimiter = new RateLimiter(MAX_CONCURRENCY);
const browserCalendarDay = `date =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-')`;

function readExpression(operation: Operation, bizCode: string, body: Record<string, unknown>, identity?: PageIdentity, itemId?: string, csrfId?: string): string {
  return String.raw`(async () => {
    if (location.origin !== ${JSON.stringify(API_BASE)}) return { status: 'failed' };
    const hasVerification = () => ${browserHasVerificationNotice};
    if (hasVerification()) return { status: 'verification' };
    const csrfId = ${JSON.stringify(csrfId)};
    if (!csrfId) return { status: 'unverified' };
    const operation = ${JSON.stringify(operation === 'keywordMembership' ? 'keywordPage' : operation)};
    const entityReportPage = ${isEntityReportPage(operation)};
    const bizCode = ${JSON.stringify(bizCode)};
    const expected = ${JSON.stringify(identity ?? null)};
    const expectedItemId = ${JSON.stringify(itemId ?? null)};
    const requestBody = ${JSON.stringify(body)};
    // Abort the browser fetch before the CDP call times out.
    const signal = AbortSignal.timeout(${operation === 'keywordScores' ? REQUEST_TIMEOUT - 1_000 : WXT_REQUEST_TIMEOUT - 1_000});
    const verificationPattern = /CAPTCHA|VERIFY|USER_VALIDATE|RGV|_____tmd_____|x5sec|punish|安全验证|人机验证|完成验证|身份验证|验证码|滑块|风控/i;
    function responseReasons(raw) {
      return [raw?.info, raw, raw?.data].flatMap(value => [value?.code, value?.message, value?.msg, value?.errorCode, value?.errorMsg,
        value?.errorMessage, value?.msg?.globalMessage?.text, value?.url, ...[].concat(value?.ret ?? [])]).filter(value => typeof value === 'string');
    }
    async function send(path, bizCode, body) {
      if (hasVerification()) return { status: 'verification' };
      const url = new URL(path, location.origin);
      url.search = new URLSearchParams({ csrfId, bizCode });
      if (typeof body.componentCode === 'string') url.searchParams.set('componentCode', body.componentCode);
      const response = await fetch(url, {
        method: 'POST', credentials: 'same-origin', redirect: 'manual', signal,
        headers: ${JSON.stringify({ 'Content-Type': HEADERS_BASE['Content-Type'],
          'X-Requested-With': HEADERS_BASE['X-Requested-With'], 'bx-v': HEADERS_BASE['bx-v'] })},
        body: JSON.stringify({ ...body, bizCode, csrfId }),
      });
      if (hasVerification()) return { status: 'verification' };
      if (response.type === 'opaqueredirect') return { status: 'redirect' };
      const responseText = await response.text();
      if (hasVerification()) return { status: 'verification' };
      let raw;
      try { raw = JSON.parse(responseText); } catch {
        if (/RGV|USER_VALIDATE|_____tmd_____|x5sec|punish|安全验证|人机验证|["'=\s]\/verify(?:[\/?"']|$)/i.test(responseText)) return { status: 'verification' };
        if (/login\.(?:taobao|alimama)\.com|<title[^>]*>[^<]*登录/i.test(responseText)) return { status: 'auth' };
        if (/captcha|baxia|验证码|滑块/i.test(responseText)) return { status: 'verification' };
        return { status: response.status === 401 ? 'auth' : response.status === 403 ? 'permission' : 'failed' };
      }
      const reasons = responseReasons(raw);
      if (reasons.some(value => verificationPattern.test(value))) return { status: 'verification' };
      if (response.status === 401) return { status: 'auth' };
      const ok = raw?.info?.ok;
      if (ok === false || ok === 'false' || ok === 0) {
        const reason = reasons.find(value => /PERMISSION|FORBIDDEN|权限|未授权|LOGIN|SESSION|CSRF|登录/i.test(value));
        const status = reason ? (/PERMISSION|FORBIDDEN|权限|未授权/i.test(reason) ? 'permission' : 'auth') :
          response.status === 403 ? 'permission' : 'failed';
        return { status };
      }
      if (response.status === 403) return { status: 'permission' };
      if (!response.ok) return { status: 'failed' };
      return { status: 'ok', ok, data: raw?.data };
    }
    const scalar = value => typeof value === 'string' || typeof value === 'number' ? value : undefined;
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    const boundedText = (value, limit) => typeof value === 'string' && value.length <= limit && value.trim() || undefined;
    const id = value => {
      if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return null;
      if (typeof value !== 'number' && typeof value !== 'string') return null;
      const text = String(value).trim();
      return /^(?!0+$)\d{1,32}$/.test(text) ? text.replace(/^0+/, '') : null;
    };
    function memberScopeFailure(value) {
      if (value?.memberId == null && value?.memberIdStr == null) return;
      if (expected.storeId === undefined) return 'unverified';
      const observed = entityId(value.memberId, value.memberIdStr);
      if (observed === null || observed !== id(expected.storeId)) return 'identity';
    }
    const wrongScope = (wanted, ...values) => values.some(value => {
      const exact = id(value);
      if (exact !== null) return exact !== wanted;
      // A rounded JSON number still rules out an exact ID outside its numeric representation.
      return typeof value === 'number' && Number.isInteger(value) && value > 0 && value !== Number(wanted);
    });
    function entityId(value, stringValue) {
      if (stringValue == null) return id(value);
      const exact = id(stringValue);
      return exact && !wrongScope(exact, value) ? exact : null;
    }
    function explicitIdMismatch(value, key, wanted) {
      const raw = value[key];
      const exact = value[key + 'Str'];
      if (raw == null && exact == null) return false;
      const wantedId = id(wanted);
      return wantedId === null ? [raw, exact].some(claim => claim != null && String(claim) !== String(wanted))
        : entityId(raw, exact) !== wantedId;
    }
    function reportScopeMismatch(value, scene, dimensions = {}) {
      for (const claim of [value, value?.condition]) {
        if (!record(claim)) continue;
        if (claim.bizCode != null && claim.bizCode !== scene) return 'identity';
        const member = memberScopeFailure(claim);
        if (member) return member;
        if (Object.entries(dimensions).some(([key, wanted]) => wanted !== null && explicitIdMismatch(claim, key, wanted))) return 'identity';
      }
    }
    function reportListScopeMismatch(reports, scene, dimensions) {
      if (!Array.isArray(reports)) return;
      for (const entry of reports) {
        const scope = reportScopeMismatch(entry, scene, dimensions);
        if (scope) return scope;
      }
    }
    function adgroupFields(adgroup) {
      const material = adgroup.material;
      const title = material?.title;
      return { name: scalar(adgroup.adgroupName), campaignName: scalar(adgroup.campaignName),
        displayStatus: scalar(adgroup.displayStatus), promotionType: scalar(adgroup.promotionType),
        materialId: entityId(material?.materialId, material?.materialIdStr),
        materialName: typeof title === 'string' && title.trim() ? title : scalar(material?.materialName) };
    }
    const succeeded = ok => ok === true || ok === 'true' || ok === 1;
    async function checkIdentity() {
      const response = await send(${JSON.stringify(endpoints.access)}, 'universalBP', {});
      if (response.status !== 'ok') return response;
      const { ok, data } = response;
      if (!succeeded(ok) || !data?.meta) return { status: 'unverified' };
      const rawMemberId = data.meta.memberId;
      if (rawMemberId != null && typeof rawMemberId !== 'string' && !Number.isSafeInteger(rawMemberId)) {
        return { status: 'unverified' };
      }
      const memberId = String(rawMemberId ?? '').trim();
      const nickName = typeof data.meta.nickName === 'string' ? data.meta.nickName.trim() : '';
      const accountId = nickName || memberId;
      if (!accountId || accountId.length > 256 || memberId.length > 128) return { status: 'unverified' };
      return { status: 'ok', csrfId, data: { accountId, storeId: memberId || undefined } };
    }
    if (operation === 'access') return checkIdentity();
    if (!expected) return { status: 'identity' };
    if (entityReportPage) {
      const today = (${browserCalendarDay})(new Date());
      const { startTime, endTime, isRt } = requestBody.rptQuery.conditionList[0];
      if (endTime > today || isRt !== (startTime === today && endTime === today)) return { status: 'filter' };
    }
    if (operation === 'campaignPage') {
      const today = (${browserCalendarDay})(new Date());
      const { startTime, endTime, isRt } = requestBody.rptQuery.conditionList[0];
      if (endTime > today || isRt !== (startTime === today && endTime === today)) return { status: 'filter' };
    }
    const flatReport = operation === 'keywordHourly' || operation === 'trendTopics' || operation === 'trendKeywords';
    if (flatReport) {
      const today = (${browserCalendarDay})(new Date());
      if (requestBody.endTime > today || requestBody.fromRealTime !== (requestBody.startTime === today && requestBody.endTime === today)) {
        return { status: 'filter' };
      }
    }
    const creativeInsight = operation === 'creativeMaterials' || operation === 'aigcCreativeTotal';
    if (creativeInsight || operation === 'potentialKeywords') {
      const today = (${browserCalendarDay})(new Date());
      if (creativeInsight ? requestBody.endTime > today : requestBody.endTime >= today) return { status: 'filter' };
    }
    const reply = await send(${JSON.stringify(endpoints[operation])}, bizCode, requestBody);
    if (reply.status !== 'ok') return reply;
    const singleSummary = operation === 'summaryComparison' || operation === 'summary';
    if ((singleSummary || operation === 'campaignPage') && !succeeded(reply.ok)) return { status: 'failed' };
    const { data } = reply;
    if (operation === 'negativeKeywords') {
      if (!succeeded(reply.ok) || !record(data) || !Array.isArray(data.list) || data.list.length > 1000) return { status: 'failed' };
      const { campaignId, adgroupId } = requestBody;
      const scopeFailure = value => {
        const explicitGroups = [value.adgroupId, value.adgroupIdStr].filter(group => group != null && group !== 0 && group !== '0');
        if ((value.bizCode != null && value.bizCode !== bizCode) || wrongScope(campaignId, value.campaignId, value.campaignIdStr) ||
            (explicitGroups.length && (!adgroupId || wrongScope(adgroupId, ...explicitGroups)))) return 'identity';
        return memberScopeFailure(value);
      };
      const envelopeFailure = scopeFailure(data);
      if (envelopeFailure) return { status: envelopeFailure };
      const rows = [];
      for (const row of data.list) {
        if (!record(row)) continue;
        const failure = scopeFailure(row);
        if (failure) return { status: failure };
        if (typeof row.word !== 'string' || !row.word.trim() || row.word.length > 160 || /[\u0000-\u001f\u007f]/.test(row.word)) continue;
        const matchScope = row.matchScope === 1 || row.matchScope === '1' ? 'exact' : row.matchScope === 2 || row.matchScope === '2' ? 'contains' : null;
        if (!matchScope) continue;
        rows.push({ word: row.word.trim(), matchScope, blockType: scalar(row.blockQueryType) });
      }
      return { status: 'ok', csrfId, data: { rows, reportedRows: data.list.length } };
    }
    if (operation === 'campaignDetail' || operation === 'adgroupDetail') {
      const key = operation === 'adgroupDetail' ? 'adgroup' : 'campaign';
      if (!succeeded(reply.ok) || !record(data) || !Object.hasOwn(data, key)) return { status: 'failed' };
      const entity = data[key];
      const wantedCampaign = requestBody.campaignId;
      const wantedAdgroup = requestBody.adgroupId;
      function detailScopeFailure(value) {
        if ((value.bizCode != null && value.bizCode !== bizCode) || wrongScope(wantedCampaign, value.campaignId, value.campaignIdStr) ||
            (key === 'adgroup' && wrongScope(wantedAdgroup, value.adgroupId, value.adgroupIdStr))) return 'identity';
        return memberScopeFailure(value);
      }
      const envelopeFailure = detailScopeFailure(data);
      if (envelopeFailure === 'identity') return { status: envelopeFailure };
      if (entity !== null && !record(entity)) return { status: 'failed' };
      const scopeFailure = (entity !== null ? detailScopeFailure(entity) : undefined) ?? envelopeFailure;
      if (scopeFailure) return { status: scopeFailure };
      if (entity === null) return { status: 'ok', csrfId, data: null };
      let campaignId = entityId(entity.campaignId, entity.campaignIdStr);
      if (key === 'adgroup') {
        const adgroupId = entityId(entity.adgroupId, entity.adgroupIdStr);
        // Some detail responses may identify the parent on the response envelope.
        campaignId ??= entityId(data.campaignId, data.campaignIdStr);
        if (campaignId !== wantedCampaign || adgroupId !== wantedAdgroup) return { status: 'failed' };
        const ocpcEnabled = entity.adgroupOcpc?.enableOcpc;
        return { status: 'ok', csrfId, data: { campaignId, adgroupId, ...adgroupFields(entity),
          itemId: entityId(entity.material?.itemId, entity.material?.itemIdStr),
          ocpcEnabled: typeof ocpcEnabled === 'boolean' ? ocpcEnabled : scalar(ocpcEnabled),
          ocpcRatio: scalar(entity.adgroupOcpc?.ocpcRatio),
        } };
      }
      if (campaignId !== wantedCampaign) return { status: 'failed' };
      const campaign = entity;
      return { status: 'ok', csrfId, data: {
        campaignId, campaignName: typeof campaign.campaignName === 'string' ? campaign.campaignName : undefined,
        campaignGroupId: entityId(campaign.campaignGroupId, campaign.campaignGroupIdStr),
        promotionModel: scalar(campaign.promotionModel), onlineStatus: scalar(campaign.onlineStatus),
        displayStatus: scalar(campaign.displayStatus), dmcType: scalar(campaign.dmcType),
        budgetPeriod: scalar(campaign.budgetPeriod), dayBudget: scalar(campaign.dayBudget), totalBudget: scalar(campaign.totalBudget),
        bidType: scalar(campaign.bidType), bidTypeV2: scalar(campaign.bidTypeV2), bidTargetV2: scalar(campaign.bidTargetV2),
        optimizeTarget: scalar(campaign.optimizeTarget), constraintType: scalar(campaign.constraintType),
        constraintValue: scalar(campaign.constraintValue),
      } };
    }
    if (operation === 'marketingScenes') {
      if (!succeeded(reply.ok) || !Array.isArray(data?.list)) return { status: 'failed' };
      function children(node) {
        if (!record(node) || (node.subComponentList != null && !Array.isArray(node.subComponentList))) {
          throw new Error('Invalid scene configuration');
        }
        return node.subComponentList ?? [];
      }
      const root = data.list[0];
      if (!record(root) || (root.componentCode != null && root.componentCode !== requestBody.componentCode)) return { status: 'failed' };
      const scopeFailure = memberScopeFailure(data) ?? memberScopeFailure(root);
      if (scopeFailure) return { status: scopeFailure };
      const bizCodeNode = children(root).find(node => node?.code === 'bizCode');
      if (!Array.isArray(bizCodeNode?.subComponentList)) return { status: 'failed' };
      // The platform catalog lists individual scenes at the third level under bizCode.
      const categories = children(bizCodeNode);
      const groups = categories.flatMap(children);
      for (const branch of [bizCodeNode, ...categories, ...groups]) {
        const scopeFailure = memberScopeFailure(branch);
        if (scopeFailure) return { status: scopeFailure };
      }
      const leaves = [];
      for (const node of groups.flatMap(children)) {
        if (!record(node) || typeof node.code !== 'string') return { status: 'failed' };
        if (node.code === '_tags') continue;
        const scopeFailure = memberScopeFailure(node);
        if (scopeFailure) return { status: scopeFailure };
        leaves.push({ code: node.code, name: typeof node.name === 'string' ? node.name : null });
      }
      return { status: 'ok', csrfId, data: leaves };
    }
    const legacyPlansSucceeded = operation === 'plans' && succeeded(reply.ok);
    if (data == null && (legacyPlansSucceeded || (operation === 'overview' && succeeded(reply.ok)))) {
      return { status: 'ok', csrfId, data: { list: [] } };
    }
    if (operation === 'operationLogs' || operation === 'crowdBindings') {
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data != null && !record(data)) return { status: 'failed' };
      const operationFilters = [['campaignId', 'campaignIdList'], ['adgroupId', 'adgroupIdList'], ['bidwordId', 'bidwordIdList']];
      function activityScopeFailure(value) {
        if (!record(value)) return;
        if (value.bizCode != null && value.bizCode !== bizCode) return 'identity';
        if (operation === 'operationLogs' && operationFilters.some(([key, filter]) => {
          const wanted = id(requestBody[filter]?.[0]);
          return wanted !== null && explicitIdMismatch(value, key, wanted);
        })) return 'identity';
        const memberFailure = memberScopeFailure(value);
        if (memberFailure) return memberFailure;
        if (operation === 'operationLogs' && ['startTime', 'endTime'].some(key =>
          value[key] != null && reportDate(value[key]) !== requestBody[key])) return 'filter';
      }
      const envelopeFailure = activityScopeFailure(data);
      if (envelopeFailure) return { status: envelopeFailure };
      const list = data?.list;
      if (list != null && !Array.isArray(list)) return { status: 'failed' };
      for (const row of list ?? []) {
        const scope = activityScopeFailure(row);
        if (scope) return { status: scope };
      }
      if (operation === 'operationLogs') {
        const next = data?.isPageNext;
        const hasMore = next === true || next === 'true' ? true : next === false || next === 'false' ? false : null;
        if ((next != null && hasMore === null) || (list?.length ?? 0) > ${OPERATION_LOG_PAGE_SIZE}) return { status: 'failed' };
        if (list?.some(row => {
          const day = reportDate(row?.operTime);
          return day !== null && (day < requestBody.startTime || day > requestBody.endTime);
        })) return { status: 'filter' };
        function canonicalAddress(value) {
          if (typeof value !== 'string') return null;
          const address = value.trim();
          const ipv4 = /^(\d{1,3})[.](\d{1,3})[.](\d{1,3})[.](\d{1,3})$/.exec(address);
          if (ipv4) {
            const octets = ipv4.slice(1).map(Number);
            return octets.every(octet => octet <= 255) ? octets.join('.') : null;
          }
          if (!address.includes(':') || !/^[0-9a-f:.]{2,45}$/i.test(address)) return null;
          try {
            const normalized = new URL('http://[' + address + ']/').hostname.slice(1, -1);
            const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(normalized);
            if (!mapped) return normalized;
            const [high, low] = mapped.slice(1).map(word => Number.parseInt(word, 16));
            return [high >>> 8, high & 255, low >>> 8, low & 255].join('.');
          } catch { return null; }
        }
        function operationLogAddress(value) {
          if (typeof value !== 'string') return null;
          const host = value.trim()
            .replace(/^\[([^\]]+)\](?::\d{1,5})?$/, '$1')
            .replace(/^(\d+(?:[.]\d+){3}):\d{1,5}$/, '$1')
            .replace(/%[a-z0-9_.-]+$/i, '');
          return canonicalAddress(host);
        }
        function matchingAddressRanges(token, preceding, next, address) {
          const trailingWord = /[g-z]/i.test(next ?? '') ? Math.max(token.lastIndexOf(':'), token.lastIndexOf('.')) : -1;
          const core = (trailingWord > 0 ? token.slice(0, trailingWord) : token).replace(/\.+$/, '');
          const wordPrefix = /[g-z]/i.test(preceding ?? '') ? core.search(/[:.]/) + 1 : 0;
          const whole = canonicalAddress(core.slice(wordPrefix));
          if (whole !== null) return whole === address ? [[wordPrefix, core.length]] : [];
          // Prefer the split that recognizes the most address characters across the token.
          // A partial IPv6 address can otherwise consume the start of the next address.
          const covered = new Uint32Array(core.length + 2);
          const operatorMatches = new Uint32Array(core.length + 2);
          const matches = [];
          for (let start = core.length - 1; start >= wordPrefix; start--) {
            covered[start] = covered[start + 1];
            operatorMatches[start] = operatorMatches[start + 1];
            if (start > wordPrefix && !':.'.includes(core[start - 1])) continue;
            for (let end = Math.min(core.length, start + 45); end > start; end--) {
              if (end < core.length && !':.'.includes(core[end])) continue;
              const candidate = canonicalAddress(core.slice(start, end));
              if (candidate === null) continue;
              const count = end - start + covered[end + 1];
              const isOperator = candidate === address;
              const operatorCount = Number(isOperator) + operatorMatches[end + 1];
              if (count < covered[start] || (count === covered[start] && operatorCount <= operatorMatches[start])) continue;
              covered[start] = count;
              operatorMatches[start] = operatorCount;
              matches[start] = { end, isOperator };
            }
          }
          const ranges = [];
          for (let start = wordPrefix; start < core.length; start++) {
            const match = matches[start];
            if (!match) continue;
            if (match.isOperator) ranges.push([start, match.end]);
            start = match.end;
          }
          return ranges;
        }
        function redactLogAddress(value, address) {
          if (typeof value !== 'string' || address === null) return scalar(value);
          // Match on decoded boundaries but retain the original text outside the redacted token.
          const parts = value.includes('\\u') ? value.match(/\\u[0-9a-f]{4}|[\s\S]/gi) : null;
          const decoded = parts ? parts.map(part =>
            part.length === 6 ? String.fromCharCode(Number.parseInt(part.slice(2), 16)) : part,
          ).join('') : value;
          const original = (start, end) => parts ? parts.slice(start, end).join('') : value.slice(start, end);
          const fragments = [];
          let previous = 0;
          for (const match of decoded.matchAll(/(?:[0-9a-f:]|(?<![.])[.](?![.]))+/gi)) {
            const ranges = matchingAddressRanges(match[0], decoded[match.index - 1], decoded[match.index + match[0].length], address);
            for (const [start, end] of ranges) {
              fragments.push(original(previous, match.index + start), '[redacted]');
              previous = match.index + end;
            }
          }
          return fragments.length ? fragments.join('') + original(previous) : value;
        }
        return { status: 'ok', csrfId, data: { hasMore, list: list?.map(row => {
          if (!record(row)) return null;
          const address = operationLogAddress(row.ip);
          const logValue = value => redactLogAddress(value, address);
          return { operTime: logValue(row.operTime), operName: logValue(row.operName), operPlatformName: logValue(row.operPlatformName),
            entityTypeGroupName: logValue(row.entityTypeGroupName), operationGroupName: logValue(row.operationGroupName),
            content: logValue(row.content) };
        }) ?? null } };
      }
      const selection = requestBody.crowdBindQueryList[0];
      const wantedCampaign = id(selection.campaignId);
      const wantedAdgroup = id(selection.adgroupId);
      const scopeMatches = (row, required) => {
        if ((required || row.campaignId != null || row.campaignIdStr != null) &&
            entityId(row.campaignId, row.campaignIdStr) !== wantedCampaign) return false;
        if (row.adgroupId == null && row.adgroupIdStr == null) return !required || wantedAdgroup === null;
        const adgroup = entityId(row.adgroupId, row.adgroupIdStr);
        return adgroup !== null && adgroup === wantedAdgroup;
      };
      if (record(data) && !scopeMatches(data, false)) return { status: 'identity' };
      if (list?.some(row => !record(row))) return { status: 'failed' };
      if (list?.some(row => !scopeMatches(row, true))) return { status: 'identity' };
      if ((list?.length ?? 0) > 1) return { status: 'failed' };
      const crowds = list?.[0]?.crowdList;
      if (crowds != null && !Array.isArray(crowds)) return { status: 'failed' };
      for (const row of crowds ?? []) {
        if (!record(row)) continue;
        if (!scopeMatches(row, false)) return { status: 'identity' };
        const scope = activityScopeFailure(row) ?? activityScopeFailure(row.crowd);
        if (scope) return { status: scope };
      }
      return { status: 'ok', csrfId, data: { list: crowds?.map(row => {
        if (!record(row)) return null;
        const directId = entityId(row.crowdId, row.crowdIdStr);
        const nestedId = entityId(row.crowd?.crowdId, row.crowd?.crowdIdStr);
        if (((row.crowdId != null || row.crowdIdStr != null) && directId === null) ||
            ((row.crowd?.crowdId != null || row.crowd?.crowdIdStr != null) && nestedId === null) ||
            (directId !== null && nestedId !== null && directId !== nestedId)) return null;
        return { crowdId: directId ?? nestedId, crowdName: scalar(row.crowd?.crowdName),
          labelGroupName: scalar(row.crowd?.label?.labelGroupName), onlineStatus: scalar(row.onlineStatus),
          discount: scalar(row.price?.discount) };
      }) ?? null } };
    }
    const metrics = ${JSON.stringify(SUMMARY_METRIC_FIELDS)};
    const report = row => Object.fromEntries(metrics.map(key => [key, scalar(row?.[key])]));
    function reportDate(value) {
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1e7 && value < 1e8) value = String(value);
      if (typeof value === 'string') {
        const text = value.trim();
        const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
        if (compact) return compact.slice(1).join('-');
        const local = /^(\d{4}-\d{2}-\d{2})(?:[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:[.]\d+)?)?$/.exec(text);
        if (local) return local[1];
        if (/^\d{13}$/.test(text)) value = Number(text);
        else if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.]\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) return null;
        else value = text;
      } else if (!Number.isSafeInteger(value) || value < 1e12 || value >= 1e13) return null;
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return null;
      return (${browserCalendarDay})(date);
    }
    const dateMismatch = (value, key, wantedDay) => value[key] != null && reportDate(value[key]) !== wantedDay;
    function reportPeriodMismatch(value, period) {
      return dateMismatch(value, 'startTime', period.startTime) || dateMismatch(value, 'endTime', period.endTime) ||
        ['fromRealTime', 'isRt', 'unifyType', 'effectEqual', 'splitType'].some(key =>
          period[key] != null && value[key] != null && String(value[key]) !== String(period[key]));
    }
    function selectReport(reports, period) {
      if (!Array.isArray(reports)) return null;
      const matches = reports.filter(entry => {
        const condition = entry?.condition;
        return record(condition) && reportDate(condition.startTime) === period.startTime &&
          reportDate(condition.endTime) === period.endTime && !reportPeriodMismatch(condition, period) && !reportPeriodMismatch(entry, period);
      });
      return matches.length === 1 ? report(matches[0]) : null;
    }
    if (operation === 'creativeInsightEligibility') {
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data == null) return { status: 'ok', csrfId, data: null };
      if (!record(data)) return { status: 'failed' };
      if ((data.bizCode != null && data.bizCode !== bizCode) || explicitIdMismatch(data, 'adgroupId', String(requestBody.adgroupId)) ||
          explicitIdMismatch(data, 'itemId', String(requestBody.itemId))) return { status: 'identity' };
      const scope = memberScopeFailure(data);
      if (scope) return { status: scope };
      const support = requestBody.checkType === 'customCreativeTab' ? data.hasCustomCreativeTab : data.hasPersonalizedAigcTab;
      const status = [true, 1, '1', 'true'].includes(support) ? true : [false, 0, '0', 'false'].includes(support) ? false : null;
      return { status: 'ok', csrfId, data: status };
    }
    if (operation === 'creativeMaterialContent' || operation === 'creativeMaterialInterest') {
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data == null) return { status: 'ok', csrfId, data: null };
      if (!record(data)) return { status: 'failed' };
      function insightFailure(value) {
        if ((value.bizCode != null && value.bizCode !== bizCode) || ['materialId', 'itemId', 'adgroupId'].some(key =>
          requestBody[key] != null && explicitIdMismatch(value, key, String(requestBody[key])))) return 'identity';
        if (expectedItemId !== null && explicitIdMismatch(value, 'itemId', expectedItemId)) return 'identity';
        return memberScopeFailure(value);
      }
      const error = insightFailure(data);
      if (error) return { status: error };
      const lists = operation === 'creativeMaterialContent' ? { details: data.insightDetails } : { top: data.top, bottom: data.bottom };
      const projected = {};
      for (const [key, list] of Object.entries(lists)) {
        if (list != null && (!Array.isArray(list) || list.length > 200)) return { status: 'failed' };
        if (list?.some(row => !record(row))) return { status: 'failed' };
        for (const row of list ?? []) {
          const error = insightFailure(row);
          if (error) return { status: error };
        }
        projected[key] = list?.map(row => key === 'details' ? { label: boundedText(row.insightLabel, 256),
          description: boundedText(row.insightDescription, 2048) } : { word: boundedText(row.clusterWord, 256), ctr: scalar(row.ctr) }) ?? null;
      }
      if (operation === 'creativeMaterialContent') projected.summary = boundedText(data.summary, 4000);
      return { status: 'ok', csrfId, data: projected };
    }
    if (creativeInsight || operation === 'potentialKeywords') {
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data == null) return { status: 'ok', csrfId, data: null };
      if (!record(data)) return { status: 'failed' };
      const campaign = String(creativeInsight ? requestBody.campaignIdIn[0] : requestBody.campaignId);
      const adgroup = String(creativeInsight ? requestBody.adgroupIdIn[0] : requestBody.adgroupId);
      const boundsFailure = value => {
        if ((value.bizCode != null && value.bizCode !== bizCode) || explicitIdMismatch(value, 'campaignId', campaign) ||
            explicitIdMismatch(value, 'adgroupId', adgroup)) return 'identity';
        if (expectedItemId !== null && explicitIdMismatch(value, 'itemId', expectedItemId)) return 'identity';
        const scope = memberScopeFailure(value);
        if (scope) return scope;
        if (dateMismatch(value, 'startTime', requestBody.startTime) || dateMismatch(value, 'endTime', requestBody.endTime) ||
            (creativeInsight && value.rptQueryType != null && value.rptQueryType !== requestBody.rptQueryType)) return 'filter';
      };
      const scope = boundsFailure(data);
      if (scope) return { status: scope };
      if (operation === 'aigcCreativeTotal') {
        return { status: 'ok', csrfId, data: { impressions: scalar(data.adPv), clicks: scalar(data.click), ctr: scalar(data.ctr),
          newCustomerImpressions: scalar(data.newAdPv), newCustomerClicks: scalar(data.newClick), newCustomerCtr: scalar(data.newCtr) } };
      }
      const list = creativeInsight ? data.materialList ?? data.mediaMaterialList : data.list;
      if (list == null) return { status: 'ok', csrfId, data: null };
      if (!Array.isArray(list) || list.length > 1000) return { status: 'failed' };
      const rows = [];
      for (const row of list) {
        if (!record(row)) {
          rows.push(null);
          continue;
        }
        const scope = boundsFailure(row);
        if (scope) return { status: scope };
        if (creativeInsight) {
          const info = row.reportInfo;
          if (record(info)) {
            const scope = boundsFailure(info);
            if (scope) return { status: scope };
          }
          rows.push({ materialId: entityId(row.materialId, row.materialIdStr),
            impressions: scalar(info?.impressionCount ?? info?.adPv ?? row.adPv ?? row.impressionCount),
            ctr: scalar(info?.ctr ?? row.ctr) });
        } else {
          const word = typeof row.originalWord === 'string' && row.originalWord.length <= 256 ? row.originalWord.trim() : undefined;
          const shielded = [true, 1, '1'].includes(row.isBlackWord) ? true : [false, 0, '0'].includes(row.isBlackWord) ? false : null;
          rows.push(word ? { word, shielded, potentialIndex: scalar(row.potentialIndex), metrics: report(row),
            itemFavorites: scalar(row.itemColInshopNum), shopFavorites: scalar(row.shopColDirNum),
            favoritesAndCarts: scalar(row.colCartNum) } : null);
        }
      }
      return { status: 'ok', csrfId, data: rows };
    }
    function parseTotal(count) {
      return typeof count === 'number' ? count : typeof count === 'string' && /^\d+$/.test(count.trim()) ? Number(count) : undefined;
    }
    const validTotal = count => Number.isSafeInteger(count) && count >= 0;
    if (flatReport) {
      const hourly = operation === 'keywordHourly';
      const empty = hourly ? null : { list: null, count: null };
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data == null) return { status: 'ok', csrfId, data: empty };
      if (!record(data)) return { status: 'failed' };
      const dimensions = [
        [requestBody.strategyCampaignIdIn[0], ['campaignId', 'strategyCampaignId']],
        ...(requestBody.strategyAdgroupIdIn ? [[requestBody.strategyAdgroupIdIn[0], ['adgroupId', 'strategyAdgroupId']]] : []),
        ...(hourly ? [[requestBody.strategyBidwordIdIn[0], ['bidwordId', 'strategyBidwordId']]] : []),
      ];
      const validateScope = value => {
        if (value.bizCode != null && value.bizCode !== bizCode) return 'identity';
        for (const [wanted, names] of dimensions) {
          if (names.some(name => explicitIdMismatch(value, name, wanted))) return 'identity';
        }
        return memberScopeFailure(value);
      };
      const validateReport = value => reportPeriodMismatch(value, requestBody) || (hourly && dateMismatch(value, 'dayId', requestBody.startTime));
      const scope = validateScope(data);
      if (scope) return { status: scope };
      if (validateReport(data)) return { status: 'filter' };
      const count = parseTotal(data.count);
      if (!hourly && data.count != null && !validTotal(count)) return { status: 'failed' };
      if (data.list == null) return { status: 'ok', csrfId, data: hourly ? null : { list: null, count: count ?? null } };
      if (!Array.isArray(data.list) || data.list.length > (hourly ? 24 : requestBody.pageSize)) return { status: 'failed' };
      if (!hourly && count !== undefined &&
          data.list.length !== Math.min(requestBody.pageSize, Math.max(0, count - requestBody.offset))) return { status: 'failed' };
      const hours = new Set();
      const rows = [];
      for (const row of data.list) {
        if (!record(row)) {
          if (hourly) return { status: 'failed' };
          rows.push(null);
          continue;
        }
        const scope = validateScope(row);
        if (scope) return { status: scope };
        if (validateReport(row)) return { status: 'filter' };
        if (!hourly) {
          const name = operation === 'trendTopics' ? row.trendThemeName : row.originalWord;
          const label = boundedText(name, 256);
          const shielded = row.isWordShield === 1 || row.isWordShield === '1' ? true :
            row.isWordShield === 0 || row.isWordShield === '0' ? false : null;
          rows.push(label ? { name: label, themeTips: boundedText(row.trendThemeTips, 1024), shielded, metrics: report(row) } : null);
          continue;
        }
        const rawHour = row.hourId;
        const hour = typeof rawHour === 'string' && /^\d{1,2}$/.test(rawHour) ? Number(rawHour) : rawHour;
        if (!Number.isInteger(hour) || hour < 0 || hour > 23 || hours.has(hour)) return { status: 'failed' };
        hours.add(hour);
        rows.push({ hour, metrics: report(row) });
      }
      return { status: 'ok', csrfId, data: hourly ? rows.sort((left, right) => left.hour - right.hour) : { list: rows, count: count ?? null } };
    }
    if (entityReportPage || operation === 'keywordScores') {
      if (!succeeded(reply.ok)) return { status: 'failed' };
      if (data == null && entityReportPage) return { status: 'ok', csrfId, data: { list: null, count: null } };
      if (!record(data)) return { status: 'failed' };
      const campaignGroupPage = operation === 'campaignGroupPage';
      const campaignGroupScenes = new Set(campaignGroupPage ? requestBody.bizCodeList : []);
      const wrongScene = (value, envelope = false) => {
        if (!campaignGroupPage) return value?.bizCode != null && value.bizCode !== bizCode;
        if (envelope && value.bizCodeList != null) {
          if (!Array.isArray(value.bizCodeList)) return true;
          const reportedScenes = new Set(value.bizCodeList.map(code => typeof code === 'string' ? code.trim() : null));
          if (reportedScenes.size !== campaignGroupScenes.size ||
              [...reportedScenes].some(code => !campaignGroupScenes.has(code))) return true;
        }
        const code = typeof value?.bizCode === 'string' ? value.bizCode.trim() : '';
        return !!code && !(envelope && code === bizCode) && !campaignGroupScenes.has(code);
      };
      const wantedCampaign = id(requestBody.campaignIdList?.[0] ?? requestBody.campaignId);
      const wantedAdgroup = id(requestBody.adgroupIdList?.[0] ?? requestBody.adgroupId);
      const wantedCampaignGroup = id(requestBody.campaignGroupId);
      function reportScopeFailure(value, envelope = false) {
        const wrongEntity = campaignGroupPage
          ? wantedCampaignGroup !== null && wrongScope(wantedCampaignGroup, value?.campaignGroupId, value?.campaignGroupIdStr)
          : wrongScope(wantedCampaign, value?.campaignId, value?.campaignIdStr) ||
            (wantedAdgroup !== null && wrongScope(wantedAdgroup, value?.adgroupId, value?.adgroupIdStr));
        if (wrongScene(value, envelope) || wrongEntity) return 'identity';
        return memberScopeFailure(value);
      }
      const scopeFailure = reportScopeFailure(data, true);
      if (scopeFailure) return { status: scopeFailure };
      const list = data.list;
      if (operation === 'keywordScores') {
        if (!Array.isArray(list) || list.length > ${PAGE_SIZE}) return { status: 'failed' };
        const keywordIds = new Set(requestBody.bidwordIdList);
        const scoresById = new Map();
        for (const score of list) {
          const scopeFailure = reportScopeFailure(score);
          if (scopeFailure) return { status: scopeFailure };
          const keywordId = entityId(score?.bidwordId, score?.bidwordIdStr);
          if (keywordIds.has(keywordId)) scoresById.set(keywordId, scoresById.has(keywordId) ? null : scalar(score.qscore));
        }
        if (list.length && !scoresById.size) return { status: 'failed' };
        return { status: 'ok', csrfId, data: [...scoresById].map(([keywordId, qualityScore]) => ({ keywordId, qualityScore })) };
      }
      const count = data.count == null ? null : parseTotal(data.count);
      if ((count !== null && !validTotal(count)) || (list != null && !Array.isArray(list))) return { status: 'failed' };
      if (list == null) return { status: 'ok', csrfId, data: { list: null, count } };
      if (list.length > ${PAGE_SIZE} || (count !== null &&
          list.length !== Math.min(${PAGE_SIZE}, Math.max(0, count - requestBody.offset)))) return { status: 'failed' };
      const wantedPeriod = requestBody.rptQuery.conditionList[0];
      function readMaterial(material, includeContent = false) {
        if (!record(material)) return null;
        return { id: entityId(material.materialId, material.materialIdStr),
          name: scalar(material.materialName) ?? scalar(material.title), originType: scalar(material.originMaterialType),
          content: includeContent ? scalar(material.content) : undefined,
          format: scalar(material.format), auditStatus: scalar(material.audit?.status) };
      }
      const readMaterials = (items, includeContent = false) => Array.isArray(items)
        ? items.map(material => readMaterial(material, includeContent)).filter(item => item !== null) : null;
      const items = [];
      for (const row of list) {
        const scopeFailure = reportScopeFailure(row);
        if (scopeFailure) return { status: scopeFailure };
        if (campaignGroupPage) {
          const rowBizCode = typeof row?.bizCode === 'string' ? row.bizCode.trim() : '';
          const campaignGroupId = entityId(row?.campaignGroupId, row?.campaignGroupIdStr);
          if (!record(row) || !rowBizCode || !campaignGroupId) {
            items.push(null);
            continue;
          }
          const scope = reportListScopeMismatch(row.reportInfoList, rowBizCode);
          if (scope) return { status: scope };
          const reports = [];
          for (const report of Array.isArray(row.reportInfoList) ? row.reportInfoList : []) {
            const claims = [report, report?.condition].filter(record);
            const conflicting = claims.filter(claim => explicitIdMismatch(claim, 'campaignGroupId', campaignGroupId));
            if (!conflicting.length) reports.push(report);
            else if (wantedCampaignGroup !== null && conflicting.some(claim =>
              ![0, '0'].includes(claim.campaignGroupIdStr ?? claim.campaignGroupId))) {
              return { status: 'identity' };
            }
          }
          items.push({
            campaignGroupId, name: scalar(row.campaignGroupName), bizCode: rowBizCode,
            topStatus: typeof row.topStatus === 'boolean' ? row.topStatus : scalar(row.topStatus),
            metrics: selectReport(reports, wantedPeriod),
          });
          continue;
        }
        const campaignId = entityId(row?.campaignId, row?.campaignIdStr);
        const adgroupId = entityId(row?.adgroupId, row?.adgroupIdStr);
        if (!record(row) || !campaignId || (wantedAdgroup !== null && !adgroupId)) {
          items.push(null);
          continue;
        }
        const metricDimensions = { campaignId, adgroupId };
        const extraEntity = operation === 'creativePage' ? 'creativeId' : operation === 'keywordPage' ? 'bidwordId' :
          operation === 'crowdPage' ? 'crowdId' : null;
        if (extraEntity) {
          const exact = entityId(row[extraEntity], row[extraEntity + 'Str']);
          metricDimensions[extraEntity] = exact ?? (extraEntity === 'crowdId' ? entityId(row.crowd?.crowdId, row.crowd?.crowdIdStr) : null);
        }
        const metricScope = reportListScopeMismatch(row.reportInfoList, bizCode, metricDimensions);
        if (metricScope) return { status: metricScope };
        const common = { campaignId, adgroupId, metrics: selectReport(row.reportInfoList, wantedPeriod) };
        if (operation === 'adgroupPage') {
          items.push(adgroupId ? { ...common, ...adgroupFields(row) } : null);
          continue;
        }
        if (operation === 'keywordPage') {
          const keywordId = entityId(row.bidwordId, row.bidwordIdStr);
          items.push(keywordId ? { ...common, keywordId, word: scalar(row.word),
            matchScope: scalar(row.matchScope), status: scalar(row.status),
            bidPrice: scalar(row.bidPrice) } : null);
          continue;
        }
        if (operation === 'crowdPage') {
          const crowd = row.crowd;
          const crowdId = entityId(row.crowdId, row.crowdIdStr) ?? entityId(crowd?.crowdId, crowd?.crowdIdStr);
          if (!crowdId || wrongScope(crowdId, row.crowdId, row.crowdIdStr, crowd?.crowdId, crowd?.crowdIdStr)) {
            items.push(null);
            continue;
          }
          items.push({ ...common, crowdId, name: scalar(crowd?.crowdName), labelGroupName: scalar(crowd?.label?.labelGroupName),
            onlineStatus: scalar(row.onlineStatus), bidPrice: scalar(row.price?.bidPrice), discount: scalar(row.price?.discount) });
          continue;
        }
        const creativeId = entityId(row.creativeId, row.creativeIdStr);
        if (!creativeId) {
          items.push(null);
          continue;
        }
        const promotionMaterial = readMaterial(row.creativePromotionEntity?.material);
        items.push({ ...common, creativeId, name: scalar(row.creativeName),
          onlineStatus: scalar(row.onlineStatus), auditStatus: scalar(row.audit?.status), creativeType: scalar(row.creativeType),
          primaryMaterialId: entityId(row.materialId, row.materialIdStr) ?? promotionMaterial?.id ?? null,
          promotionMaterial, mediaMaterials: readMaterials(row.mediaMaterialList), titleMaterials: readMaterials(row.titleMaterialList, true),
          variantMaterials: Array.isArray(row.children) ? row.children.map(child => readMaterials(child?.materialList)) : null });
      }
      return { status: 'ok', csrfId, data: { list: items, count } };
    }
    if (!record(data)) return { status: 'failed' };
    const total = parseTotal(data.count ?? data.totalCount);
    const summary = operation === 'overview' || singleSummary;
    const period = summary ? { ...requestBody, isRt: requestBody.fromRealTime } : requestBody.rptQuery.conditionList[0];
    function rangeFailure(value, dimensions) {
      if (!record(value)) return;
      const condition = record(value.condition) ? value.condition : null;
      const scope = reportScopeMismatch(value, bizCode, dimensions);
      if (scope) return scope;
      return reportPeriodMismatch(value, period) || (condition !== null && reportPeriodMismatch(condition, period)) ? 'filter' : undefined;
    }
    const envelopeFailure = rangeFailure(data);
    if (envelopeFailure) return { status: envelopeFailure };
    const summaryRow = record;
    if (operation === 'overview') {
      const row = data.list?.[0] ?? data.result?.[0];
      if (row != null && !summaryRow(row)) return { status: 'failed' };
      const scope = rangeFailure(row);
      if (scope) return { status: scope };
      return { status: 'ok', csrfId, data: { list: row == null ? [] : [report(row)] } };
    }
    const comparisonRow = row => summaryRow(row) && metrics.every(key => row[key] == null || scalar(row[key]) !== undefined);
    if (operation === 'campaignPage' || singleSummary) {
      const totals = ['count', 'totalCount'].filter(key => Object.hasOwn(data, key)).map(key => parseTotal(data[key]));
      if (!totals.every(validTotal) || new Set(totals).size > 1) return { status: 'failed' };
      const lists = ['list', 'result'].filter(key => Object.hasOwn(data, key)).map(key => data[key]);
      if (!lists.every(Array.isArray) || (singleSummary && lists.some(list => !list.every(comparisonRow)))) return { status: 'failed' };
      for (const row of lists.flat()) {
        const scope = rangeFailure(row);
        if (scope) return { status: scope };
      }
      const observedLists = singleSummary ? lists.map(list => list.map(report)) : lists;
      if (observedLists.length === 2 && JSON.stringify(observedLists[0]) !== JSON.stringify(observedLists[1])) return { status: 'failed' };
    }
    const rows = data.list ?? data.result ?? (total === 0 || legacyPlansSucceeded ? [] : undefined);
    if (!Array.isArray(rows)) return { status: 'failed' };
    if (singleSummary && (rows.length > 1 || (validTotal(total) && rows.length !== total))) {
      return { status: 'failed' };
    }
    for (const row of rows) {
      const scope = rangeFailure(row);
      if (scope) return { status: scope };
    }
    if (singleSummary) return rows.length && !summaryRow(rows[0])
      ? { status: 'failed' } : { status: 'ok', csrfId, data: { list: rows.slice(0, 1).map(report) } };
    function legacyPlanId(raw, exact) {
      if (exact != null && entityId(raw, exact) === null) return null;
      if ((typeof raw === 'string' && raw.trim()) || (typeof raw === 'number' && Number.isSafeInteger(raw))) return raw;
      return entityId(raw, exact);
    }
    const campaignId = row => operation === 'plans' ? legacyPlanId(row?.campaignId, row?.campaignIdStr) : entityId(row?.campaignId, row?.campaignIdStr);
    if (rows.some(row => campaignId(row) === null)) return { status: 'failed' };
    function validAdgroups(value) {
      return value == null || (Array.isArray(value) && value.every(group => group && typeof group === 'object' && !Array.isArray(group)));
    }
    if (operation === 'campaignPage' && rows.some(row => !validAdgroups(row.adgroupList))) return { status: 'failed' };
    for (const row of rows) {
      const dimensions = { campaignId: campaignId(row) };
      if (operation === 'plans') {
        const scope = rangeFailure(row.reportInfoList?.[0], dimensions);
        if (scope) return { status: scope };
      }
      if (operation === 'campaignPage') {
        const scope = reportListScopeMismatch(row.reportInfoList, bizCode, dimensions);
        if (scope) return { status: scope };
      }
      for (const group of Array.isArray(row.adgroupList) ? row.adgroupList : []) {
        if (!record(group)) continue;
        if (explicitIdMismatch(group, 'campaignId', campaignId(row))) return { status: 'identity' };
        const scope = rangeFailure(group, dimensions);
        if (scope) return { status: scope };
      }
    }
    const adgroup = value => ({
      adgroupId: entityId(value?.adgroupId, value?.adgroupIdStr), adgroupName: scalar(value?.adgroupName),
      material: {
        materialId: entityId(value?.material?.materialId, value?.material?.materialIdStr),
        materialName: typeof value?.material?.materialName === 'string' ? value.material.materialName : scalar(value?.material?.title),
      },
    });
    function readAdgroups(row) {
      if (!Array.isArray(row?.adgroupList)) return;
      if (operation === 'campaignPage') return row.adgroupList.map(adgroup);
      const material = row.adgroupList[0]?.material;
      return [{ material: { materialId: legacyPlanId(material?.materialId, material?.materialIdStr) } }];
    }
    return { status: 'ok', csrfId, data: {
      list: rows.map(row => ({
        campaignId: campaignId(row), campaignName: scalar(row?.campaignName),
        onlineStatus: operation === 'campaignPage' ? scalar(row?.onlineStatus) : undefined,
        reportInfoList: operation === 'campaignPage' ? [selectReport(row.reportInfoList, period)].filter(Boolean) : [report(row?.reportInfoList?.[0])],
        adgroupList: readAdgroups(row),
      })),
      count: validTotal(total) ? total : undefined,
    } };
  })()`;
}

function isWxtVerificationReply(reply: unknown): boolean {
  return reply !== null && typeof reply === 'object' && 'status' in reply && reply.status === 'verification';
}

function isWxtRedirectReply(reply: unknown): boolean {
  return reply !== null && typeof reply === 'object' && 'status' in reply && reply.status === 'redirect';
}

async function requestPage(page: PageProbe, operation: Operation, bizCode: string, body: Record<string, unknown>,
  identity?: PageIdentity, itemId?: string): Promise<unknown> {
  const paths: string[] = operation === 'access' ? [endpoints.access] : [endpoints.access, endpoints[operation]];
  if (operation === 'keywordPage') paths.push(endpoints.keywordScores);
  const urls = paths.map(path => new URL(path, API_BASE).href);
  const result = await reportLimiter.run(async () => {
    const before = await page.readCookies(urls);
    const evaluate = async (request: Operation, scene: string, params: Record<string, unknown>, deadline = WXT_REQUEST_TIMEOUT) => {
      const token = await page.evaluate(wxtCsrfExpression, 'isolated', 1024);
      const reply = await page.evaluate(readExpression(request, scene, params, identity, itemId,
        typeof token === 'string' ? token : undefined), 'main', 2_000_000,
        isWxtVerificationReply, isWxtRedirectReply, deadline) as BrowserReply;
      if (reply?.status === 'auth') {
        await page.evaluate(`(() => { const state = globalThis.__eshopWxtCsrf;
          if (state) { state.token = ''; state.time = performance.now(); } })()`, 'isolated');
      }
      return reply;
    };
    const access = await evaluate('access', 'universalBP', {});
    if (access?.status !== 'ok') return access;
    const actual = access.data as PageIdentity;
    if (operation !== 'access' && (actual.accountId !== identity?.accountId || actual.storeId !== identity?.storeId)) {
      await page.evaluate(`(() => { const state = globalThis.__eshopWxtCsrf;
        if (state) { state.token = ''; state.time = performance.now(); } })()`, 'isolated');
      return { status: 'identity' as const };
    }
    const reply = operation === 'access' ? access : await evaluate(operation, bizCode, body);
    if (reply?.status !== 'ok') return reply;
    let payload = reply.data;
    const csrfIds = [access.csrfId, reply.csrfId].filter((value): value is string => Boolean(value));
    let keywordScoreLookup: KeywordScoreLookup | undefined;
    if (operation === 'keywordPage') {
      const primary = payload as WxtEntityReportPage<KeywordReportRow>;
      const keywordIds = [...new Set(primary.list?.flatMap(row => row ? [row.keywordId] : []) ?? [])];
      keywordScoreLookup = 'not_requested';
      if (keywordIds.length) {
        const campaignIds = body.campaignIdList as string[];
        const adgroupIds = body.adgroupIdList as string[] | undefined;
        const scoreBody = {
          campaignId: campaignIds[0], ...(adgroupIds && { adgroupId: adgroupIds[0] }), bidwordIdList: keywordIds,
        };
        let scoreReply: BrowserReply | undefined;
        // The optional lookup receives its own CDP deadline after the primary list has returned.
        try {
          const scoreAccess = await evaluate('access', 'universalBP', {});
          if (scoreAccess?.status !== 'ok') {
            scoreReply = scoreAccess;
          } else {
            const scoreIdentity = scoreAccess.data as PageIdentity;
            if (scoreIdentity.accountId !== identity?.accountId || scoreIdentity.storeId !== identity?.storeId) {
              return { status: 'identity' as const };
            }
            if (scoreAccess.csrfId) csrfIds.push(scoreAccess.csrfId);
            scoreReply = await evaluate('keywordScores', bizCode, scoreBody, REQUEST_TIMEOUT);
          }
        } catch (error) {
          if (!(error instanceof CdpPageError) || (error.code !== 'PAGE_READ_FAILED' && error.code !== 'PAGE_RESULT_TOO_LARGE')) throw error;
        }
        switch (scoreReply?.status) {
          case 'auth': case 'verification': case 'unverified': case 'identity':
            return scoreReply;
          case 'permission':
            keywordScoreLookup = 'permission_denied';
            break;
          case 'ok': {
            if (scoreReply.csrfId) csrfIds.push(scoreReply.csrfId);
            const scoreRows = scoreReply.data as Pick<KeywordReportRow, 'keywordId' | 'qualityScore'>[];
            const scores = new Map(scoreRows.map(row => [row.keywordId, row.qualityScore]));
            payload = { ...primary, list: primary.list?.map(row => row && { ...row, qualityScore: scores.get(row.keywordId) }) ?? null };
            keywordScoreLookup = 'read';
            break;
          }
          default:
            keywordScoreLookup = 'unavailable';
        }
      }
    }
    const after = await page.readCookies(urls);
    const cookies = [...before, ...after];
    const sanitizer = createReportSanitizer(cookies, csrfIds);
    const identitySanitizer = createReportSanitizer(reportIdentityCookies(cookies, actual, WXT_IDENTITY_COOKIE_NAMES), csrfIds);
    const storeName = actual.accountId.split(':', 1)[0].trim();
    if (!identitySanitizer.acceptsIdentity(actual) || identitySanitizer.text(storeName) !== storeName) {
      return { status: 'unverified' as const };
    }
    if (operation === 'access') {
      // Bind only a sanitized, verified identity. A new MCP call may legitimately
      // select a different logged-in account; invalidate its predecessor's token,
      // while leaving account selection and mismatch errors to the session checks.
      await page.evaluate(`(() => {
        const state = globalThis.__eshopWxtCsrf;
        if (!state) return;
        const identity = ${JSON.stringify(JSON.stringify(actual))};
        if (state.identity && state.identity !== identity) {
          state.token = ${JSON.stringify(reply.csrfId ?? '')}; state.time = performance.now();
        }
        state.identity = identity;
      })()`, 'isolated');
      return reply;
    }
    if ((operation === 'campaignDetail' || operation === 'adgroupDetail') && payload !== null) {
      const safeScalar = (value: string | number | undefined) => {
        const numeric = readDecimal(value);
        return numeric !== null && sanitizer.text(String(numeric)) !== String(numeric) ? undefined : value;
      };
      if (operation === 'adgroupDetail') {
        const adgroup = payload as AdgroupDetail;
        return { status: 'ok' as const, data: sanitizer.json({ ...adgroup, ocpcRatio: safeScalar(adgroup.ocpcRatio) }) };
      }
      const campaign = payload as CampaignDetail;
      return { status: 'ok' as const, data: sanitizer.json({ ...campaign,
        dayBudget: safeScalar(campaign.dayBudget), totalBudget: safeScalar(campaign.totalBudget),
        constraintValue: safeScalar(campaign.constraintValue),
      }) };
    }
    const safeMetrics = (row: ReportSummaryItem) => Object.fromEntries(SUMMARY_METRIC_FIELDS.map(field => {
      const value = row[field];
      const isSafe = value !== undefined && sceneSummaryValueIsSafe(field, value, display => sanitizer.text(display) === display);
      return [field, isSafe ? value : undefined];
    }));
    if (operation === 'keywordHourly') {
      const rows = reply.data as KeywordHourlyReportRow[] | null;
      return { status: 'ok' as const, data: rows?.map(row => ({ hour: row.hour, metrics: safeMetrics(row.metrics) })) ?? null };
    }
    if (operation === 'trendTopics' || operation === 'trendKeywords') {
      const { list, count } = reply.data as CampaignTrendReportPage;
      return { status: 'ok' as const, data: sanitizer.json({ count, list: list?.map(row => row && {
        ...row, metrics: safeMetrics(row.metrics),
      }) ?? null }) };
    }
    if (operation === 'potentialKeywords' || operation === 'creativeMaterials' || operation === 'aigcCreativeTotal' || operation === 'creativeMaterialInterest') {
      const safeNumeric = (value: string | number | undefined, read = readDecimal) => {
        const numeric = read(value);
        return numeric !== null && sanitizer.text(String(value)) === String(value) && sanitizer.text(String(numeric)) === String(numeric)
          ? value : undefined;
      };
      if (operation === 'potentialKeywords') {
        const rows = reply.data as Array<PotentialKeywordReportRow | null> | null;
        return { status: 'ok' as const, data: sanitizer.json(rows?.map(row => row && { ...row, metrics: safeMetrics(row.metrics),
          potentialIndex: safeNumeric(row.potentialIndex), itemFavorites: safeNumeric(row.itemFavorites),
          shopFavorites: safeNumeric(row.shopFavorites), favoritesAndCarts: safeNumeric(row.favoritesAndCarts),
        }) ?? null) };
      }
      if (operation === 'creativeMaterials') {
        const rows = reply.data as Array<CreativeMaterialReportRow | null> | null;
        return { status: 'ok' as const, data: sanitizer.json(rows?.map(row => row && { ...row,
          impressions: safeNumeric(row.impressions), ctr: safeNumeric(row.ctr, readCreativeRatio),
        }) ?? null) };
      }
      if (operation === 'creativeMaterialInterest') {
        const interest = reply.data as CreativeMaterialInterest | null;
        const safeList = (rows: CreativeMaterialInterest['top']) => rows?.map(row => ({ ...row, ctr: safeNumeric(row.ctr, readCreativeRatio) })) ?? null;
        return { status: 'ok' as const, data: sanitizer.json(interest && { top: safeList(interest.top), bottom: safeList(interest.bottom) }) };
      }
      const total = reply.data as AigcCreativeTotalReport | null;
      return { status: 'ok' as const, data: total && { impressions: safeNumeric(total.impressions), clicks: safeNumeric(total.clicks),
        ctr: safeNumeric(total.ctr), newCustomerImpressions: safeNumeric(total.newCustomerImpressions),
        newCustomerClicks: safeNumeric(total.newCustomerClicks), newCustomerCtr: safeNumeric(total.newCustomerCtr, readCreativeRatio) } };
    }
    if (operation === 'overview' || operation === 'summary' || operation === 'summaryComparison') {
      if (!reply.data || typeof reply.data !== 'object' || !('list' in reply.data) || !Array.isArray(reply.data.list)) {
        return { status: 'failed' as const };
      }
      const list = (reply.data.list as ReportSummaryItem[]).map(safeMetrics);
      return { status: 'ok' as const, data: { list } };
    }
    if (operation === 'plans' || operation === 'campaignPage') {
      const { list = [], count } = reply.data as NonNullable<FindPageResponse['data']>;
      const idIsSafe = (value: string | number | undefined) => value !== undefined && sanitizer.text(String(value)) === String(value);
      if (list.some(row => !idIsSafe(row.campaignId))) return { status: 'failed' as const };
      const projected = list.map(row => ({ ...row, reportInfoList: (row.reportInfoList ?? []).map(safeMetrics),
        adgroupList: row.adgroupList?.map(group => ({ ...group, adgroupId: idIsSafe(group.adgroupId) ? group.adgroupId : undefined,
          material: group.material && { ...group.material,
            materialId: idIsSafe(group.material.materialId) ? group.material.materialId : undefined },
        })),
      }));
      const data = sanitizer.json({ count, list: projected }) as NonNullable<FindPageResponse['data']>;
      for (const row of data.list ?? []) {
        const names = readPlanNames(String(row.campaignName || ''));
        row.planNames = { campaign_name: sanitizer.text(names.campaign_name), product: sanitizer.text(names.product),
          plan: sanitizer.text(names.plan), group: sanitizer.text(names.group) };
      }
      return { status: 'ok' as const, data };
    }
    if (isEntityReportPage(operation)) {
      const { count, list } = payload as WxtEntityReportPage<WxtReportMetricRow>;
      const rows = list?.map(row => row?.metrics ? { ...row, metrics: safeMetrics(row.metrics) } : row) ?? null;
      const data = sanitizer.json({ list: rows, count }) as WxtEntityReportPage<WxtReportMetricRow>;
      return { status: 'ok' as const, data: { ...data, keywordScoreLookup } };
    }
    return { status: 'ok' as const, data: sanitizer.json(reply.data) };
  });
  switch (result?.status) {
    case 'ok': return result.data;
    case 'auth': throw new CdpPageError('AUTH_EXPIRED');
    case 'permission': throw new CdpPageError('PERMISSION_DENIED');
    case 'verification': throw new CdpPageError('PLATFORM_VERIFICATION');
    case 'unverified': throw new CdpPageError('AUTH_UNVERIFIED');
    case 'identity': throw new CdpPageError('IDENTITY_MISMATCH');
    case 'filter': throw new CdpPageError('REPORT_FILTER_INVALID');
    default: throw new CdpPageError('PAGE_READ_FAILED');
  }
}

export const wxtPageDefinition: PageDefinition = {
  acceptsImplicitTab: url => url.origin === API_BASE,
  classify(url) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
    if (url.hostname === 'login.taobao.com' || url.hostname === 'login.alimama.com') return 'login';
    if (url.origin !== API_BASE) return;
    if (/\/_____tmd_____\/.*login/.test(url.pathname)) return 'login';
    if (url.pathname.startsWith('/_____tmd_____/')) return 'verification';
    if (url.pathname === '/' || url.pathname === '/index.html') return 'supported';
  },
  async prepare(page) {
    // Let readiness report an absent token before the outer evaluation deadline expires.
    if (await evaluateUntilVerification(page, wxtCsrfReadyExpression(REQUEST_TIMEOUT - 2_000), 'isolated', 1024) !== true) {
      throw new CdpPageError('AUTH_UNVERIFIED');
    }
  },
  async identify(page) {
    return await requestPage(page, 'access', 'universalBP', {}) as PageIdentity;
  },
};

interface ReportSession {
  tabId: string;
  accountId: string;
  memberId?: string;
  post: WxtReportPost;
  readLocalDay: () => Promise<string>;
}

export function reportSceneError(scene: string, error: unknown): SceneError {
  if (isCdpSessionFailure(error)) throw error;
  return {
    scene,
    error: error instanceof Error ? error.message : String(error),
    ...(error instanceof CdpPageError && { code: error.code }),
  };
}

export function assertReportOutcome(successCount: number, errors: SceneError[]): void {
  if (successCount || !errors.length) return;
  const requested = errors.filter(error => Object.hasOwn(SCENE_CONFIG, error.scene));
  const code = requested[0]?.code;
  if (code && requested.every(error => error.code === code)) throw new CdpPageError(code);
  throw new Error(`NO_DATA: 所有场景数据获取失败 - ${errors.map(error =>
    `${error.scene}: ${error.code ? `${error.code} ` : ''}${error.error}`).join('; ')}`);
}

export async function withWxtReportSession<T>(tabId: string | undefined, read: (session: ReportSession) => Promise<T>): Promise<T> {
  const outcome = await withPlatformApiSession('wxt', wxtPageDefinition, tabId, async (page, selectedTab, identity) => {
    await resolveAlimamaReportSnapshot('wxt', selectedTab, identity);
    const post: WxtReportPost = async <T>(operation: WxtReportOperation, bizCode: string, body: Record<string, unknown>,
      scope?: { itemId: string }) => ({
      data: await requestPage(page, operation, bizCode, body, identity, scope?.itemId),
    }) as T;
    const readLocalDay = async () => {
      const day = await page.evaluate(`(${browserCalendarDay})(new Date())`, 'isolated', 32);
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new CdpPageError('PAGE_READ_FAILED');
      return day;
    };
    try {
      return { value: await read({ tabId: selectedTab, accountId: identity.accountId, memberId: identity.storeId, post, readLocalDay }) } as const;
    } catch (error) {
      // A detected session failure must survive cleanup. In particular, an
      // identity mismatch clears CSRF; another identity read could then replace
      // the original mismatch with AUTH_UNVERIFIED in a managed document.
      if (isCdpSessionFailure(error)) throw error;
      return { error } as const;
    }
  });
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}

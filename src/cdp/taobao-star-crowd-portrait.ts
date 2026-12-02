import type { StarAnalysisScope } from './taobao-star-analysis.js';
import { merchantPageDefinition } from './merchant-page.js';
import { verificationNoticePattern } from './page-errors.js';
import type { PageRequestGuard } from './page-request-guard.js';
import { taobaoVerificationRet } from './taobao-page.js';

const indexPath = 'dmp-new/views/pages/cross-bp/insight/index';
const perspectivePath = 'dmp-new/views/pages/cross-bp/insight/perspective';
const chartPath = 'dmp-new/gallery-local/lg-chart/index';
const portraitGateway = 'https://dmp-gateway.alimama.com';
const portraitModels = {
  targets: 'dmp-advgateway_api_dmp_insight_targets_post',
  coverage: 'dmp-advgateway_api_dmp_v2_analysis_coverage_post',
  chart: 'dmp-advgateway_api_dmp_insight_tag_chart_post',
};
const portraitRoutes = {
  [portraitModels.targets]: '/api/dmp/insight/targets',
  [portraitModels.coverage]: '/api/dmp/v2/analysis/coverage',
  [portraitModels.chart]: '/api/dmp/insight/tag/chart',
};
export const starPortraitCookieUrls = Object.values(portraitRoutes).map(path => portraitGateway + path);
const portraitMarkerHeader = 'Content-Language';
const portraitGatewayPage = merchantPageDefinition([portraitGateway]);
const portraitVerificationReason = /安全验证|人机验证|风控|(?:^|[_\W])VERIFY(?:$|[_\W])/i;
const portraitErrorFields = ['code', 'errCode', 'errorCode', 'msg', 'message', 'errorMsg'];

function portraitVerificationText(value: string): 'PLATFORM_VERIFICATION' | undefined {
  const text = value.replace(/<[^<>]*>/g, '').trim();
  if (taobaoVerificationRet.test(text.toUpperCase()) || verificationNoticePattern.test(text) ||
      portraitVerificationReason.test(text)) return 'PLATFORM_VERIFICATION';
}

export function starPortraitRequestGuard(marker: string) {
  return {
    urls: starPortraitCookieUrls,
    marker,
    markerHeader: portraitMarkerHeader,
    checkInitiator: true,
    acceptPathWithQuery: true,
    classifyRedirect(url) {
      if (portraitGatewayPage.classify(url) === 'verification') return 'verification';
    },
    classifyText: portraitVerificationText,
    classifyResponse(response) {
      if (typeof response === 'string') return portraitVerificationText(response);
      if (!response || typeof response !== 'object') return;
      const reply = response as { info?: unknown; data?: { errorInfo?: unknown }; errorInfo?: unknown };
      for (const frame of [response, reply.info, reply.errorInfo, reply.data?.errorInfo]) {
        if (!frame || typeof frame !== 'object') continue;
        const fields = frame as Record<string, unknown>;
        if (portraitErrorFields.some(name =>
          typeof fields[name] === 'string' && portraitVerificationText(fields[name]) === 'PLATFORM_VERIFICATION')) {
          return 'PLATFORM_VERIFICATION';
        }
      }
    },
    expectedResponses(value: unknown) {
      const report = value as StarCrowdPortraitResult | null;
      if (report?.kind === 'crowd_portrait') return 1 + (report.comparison === null ? 1 : 2) * (1 + report.distributions.length);
    },
  } satisfies PageRequestGuard & { expectedResponses(value: unknown): number | undefined };
}
export const starPortraitMedia = ['red_book', 'bilibili', 'bytedance', 'tencent'] as const;
export const starPortraitDays = [15, 30, 90] as const;
export const starLegacyPortraitTab = 'personaData';
const legacyPortraitMedia = {
  RED_BOOK: 'red_book_seed', BILIBILI: 'bilibili_seed', ZHIHU: 'zhihu_seed', DOUYIN: 'douyin_seed',
  BILIBILI_FEED: 'bilibili_feed', ZHIHU_FEED: 'zhihu_feed', SELF_EVENT: 'self',
  SELF_OFFICIAL: 'self_official', MATCHING_EVENT: 'self_official', XIAOLVXING_EVENT: 'self_official',
} as const;
const portraitModes = [1, 2, 5, 8, 10, 11];
const sceneThreeTemplates = [10154, 10183, 10194, 10195, 10196, 10197, 10198, 10199, 10200, 10204, 10207, 10211, 10212, 10213,
  10214, 10215, 10217, 10227, 10228, 10229, 10230, 10231, 10232, 10235, 10236, 10250, 10258, 10263, 10268, 10276,
  10277, 10278, 10279, 10280, 10281, 10282, 10283, 10284, 10293, 10295, 10318, 10336, 10439, 10453, 10456];

export type StarCrowdPortraitSelection = {
  target: string;
  comparison: string | null;
  sortBy: 'rate' | 'tgi';
  excludeUnknown: boolean;
} & ({
  view: 'order_crowd';
  days: (typeof starPortraitDays)[number];
  mediaKeys: Array<(typeof starPortraitMedia)[number]>;
  scene: 2 | 3 | 5 | 6;
} | {
  view: 'legacy_event';
  start: string;
  end: string;
  mediaType: (typeof legacyPortraitMedia)[keyof typeof legacyPortraitMedia];
});
type PortraitScalar = string | number | null;
type PortraitCoverage = { status: 'available' | 'suppressed' | 'unavailable'; value: PortraitScalar; note: string | null };
type PortraitDistribution = {
  id: string;
  label: string;
  direction: 'asc' | 'desc';
  status: 'results' | 'empty' | 'unavailable';
  rows: Array<{ bucket: string; rate: PortraitScalar; comparisonRate: PortraitScalar; tgi: PortraitScalar }>;
};
export type StarCrowdPortraitResult = StarAnalysisScope & StarCrowdPortraitSelection & {
  kind: 'crowd_portrait';
  coverage: PortraitCoverage;
  comparisonCoverage: PortraitCoverage | null;
  distributions: PortraitDistribution[];
};

export const starCrowdPortraitBrowserFunctions = () => String.raw`
  const portraitIndexPath = ${JSON.stringify(indexPath)};
  const portraitPerspectivePath = ${JSON.stringify(perspectivePath)};
  const portraitChartPath = ${JSON.stringify(chartPath)};
  const portraitGateway = ${JSON.stringify(portraitGateway)};
  const portraitModels = ${JSON.stringify(portraitModels)};
  const portraitRoutes = ${JSON.stringify(portraitRoutes)};
  const portraitBusinessModes = ${JSON.stringify(portraitModes)};
  const portraitDays = ${JSON.stringify(starPortraitDays)};
  const portraitMediaKeys = ${JSON.stringify(starPortraitMedia)};
  const portraitSceneThree = ${JSON.stringify(sceneThreeTemplates)};
  const portraitSubtab = 'crowdPortraitAnalysis';
  const legacyPortraitMedia = ${JSON.stringify(legacyPortraitMedia)};
  const legacyPortraitTab = ${JSON.stringify(starLegacyPortraitTab)};

  function portraitFrameReader() {
    const seajs = window.seajs;
    if (window.__isRap__ || typeof seajs?.resolve !== 'function') return null;
    const magix = own(own(seajs.cache, seajs.resolve('magix')), 'exports');
    const runtime = own(magix, 'Vframe') ? magix : own(magix, 'default');
    const frames = own(runtime, 'Vframe');
    const host = typeof runtime?.config === 'function' ? runtime.config('dmp-advgateway.api.host') : null;
    if (typeof frames?.get !== 'function' || ![portraitGateway, '//dmp-gateway.alimama.com'].includes(host)) return null;
    // The loaded Vframe registry and each updater are read without mounting a view.
    return (element, path) => {
      if (!element.id || document.getElementById(element.id) !== element) return null;
      const frame = frames.get(element.id);
      const mountedPath = own(frame, 'path'), view = own(frame, '$v');
      if (typeof mountedPath !== 'string' || mountedPath.split('?')[0] !== path || !view) return null;
      const updater = own(view, 'updater');
      if (typeof updater?.get !== 'function') return null;
      const state = updater.get();
      return record(state) ? { state, view, options: own(view, 'options') } : null;
    };
  }

  function portraitParamsMatch(value, expected) {
    if (!record(value) || Object.keys(value).length !== Object.keys(expected).length) return false;
    return Object.entries(expected).every(([key, entry]) =>
      key === 'orderId' || key === 'event_id'
        ? positiveId(entry) !== null && positiveId(own(value, key)) === positiveId(entry) : own(value, key) === entry);
  }
  function portraitSupportsRequests(view, models) {
    if (typeof view?.fetch !== 'function' || typeof view?.getService !== 'function' ||
        typeof window.$ !== 'function' || typeof window.$.ajax !== 'function') return false;
    const service = view.getService();
    return typeof service?.meta === 'function' && models.every(name => {
      const meta = service.meta({ name });
      return own(meta, 'method') === 'POST' && own(meta, 'projectName') === 'dmp-advgateway' &&
        own(meta, 'url') === portraitRoutes[name] && own(meta, 'pathMap') == null && own(meta, 'pathParams') == null &&
        !own(meta, 'cache');
    });
  }
  function portraitVisibleNode(root, selector) {
    const nodes = [...root.querySelectorAll(selector)].filter(visible);
    return nodes.length === 1 ? nodes[0] : null;
  }

  function portraitBridge(pane, component, order, legacy) {
    const pending = component.child ? [component.child] : [], found = [];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      const node = fiber.stateNode;
      if (node instanceof Element && (!pane.contains(node) || !hasVisibleStyle(node))) continue;
      const props = own(fiber, 'memoizedProps');
      if (own(props, 'target') === portraitIndexPath) {
        const instance = own(fiber, 'stateNode'), nodeId = own(own(instance, 'state'), 'nodeId');
        const element = typeof nodeId === 'string' ? document.getElementById(nodeId) : null;
        if (!element || !/^mx_view_\d+$/.test(nodeId) || !pane.contains(element) || !visible(element) ||
            committedContext(element, () => false)?.host !== fiber.child) continue;
        let source = component;
        if (!legacy) {
          for (let parent = fiber.return, depth = 0; parent && parent !== component && depth < 30; depth++, parent = parent.return) {
            const parentProps = own(parent, 'memoizedProps');
            if (record(own(parentProps, 'orderInfo')) && own(parentProps, 'loading') === false) {
              source = parent;
              break;
            }
          }
          const supplied = orderScope(own(own(source, 'memoizedProps'), 'orderInfo'));
          if (!supplied?.canRead || !sameOrder(supplied, order)) continue;
        }
        found.push({ element, source, props });
        continue;
      }
      if (fiber.child) pending.push(fiber.child);
    }
    return !pending.length && found.length === 1 ? found[0] : null;
  }

  function portraitAudience(state, comparison) {
    const label = own(state, comparison ? 'compareTarget' : 'target');
    const options = own(state, comparison ? 'compareTargets' : 'targets');
    const descriptor = own(state, comparison ? 'selectTagOptionSetDTOCompare' : 'selectTagOptionSetDTO');
    if (!Array.isArray(options) || options.length > 100) return null;
    if (comparison && options.length === 0 && label == null && descriptor == null) return { label: null, descriptor };
    if (!fieldText(label) || !record(descriptor)) return null;
    const selected = options.filter(option => own(option, 'displayName') === label);
    return selected.length === 1 && own(selected[0], 'selectTagOptionSetDTO') === descriptor ? { label, descriptor } : null;
  }

  function portraitMetric(value) {
    if (typeof value === 'number') return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null;
    return effectValue(value);
  }
  function portraitCoverage(value) {
    if (!record(value)) return { status: 'unavailable', value: null, note: null };
    if (own(value, 'hintDataSecurity')) {
      return { status: 'suppressed', value: null, note: fieldText(own(value, 'hintDataSecurityInfo')) };
    }
    const coverage = portraitMetric(own(value, 'coverage'));
    return { status: coverage === null ? 'unavailable' : 'available', value: coverage, note: null };
  }

  function portraitTags(bridge, index, readFrame, target, comparison) {
    const element = portraitVisibleNode(bridge, '[data-spm="ce8927830"][mx-view]');
    const perspective = element && readFrame(element, portraitPerspectivePath);
    if (!perspective || !record(perspective.options)) return null;
    const { state, options } = perspective;
    const sortBy = own(state, 'sortType'), excludeUnknown = own(state, 'noNeedUnknown');
    if (!['rate', 'tgi'].includes(sortBy) || typeof excludeUnknown !== 'boolean') return null;
    for (const [key, value] of Object.entries({ selectTagOptionSetDTO: target.descriptor, selectTagOptionSetDTOCompare: comparison.descriptor })) {
      if (own(state, key) !== value || own(options, key) !== value) return null;
    }
    const tags = own(state, 'insightTags');
    if (!Array.isArray(tags) || tags.length > 100 || tags !== own(index.state, 'insightTags') || tags !== own(options, 'insightTags')) return null;
    if (['bizCode', 'appCode', 'moduleInstanceId'].some(key => own(options, key) !== own(index.state, key))) return null;
    let total = 0;
    const seenTags = new Set(), selectedTags = [];
    for (const tag of tags) {
      const wireId = own(tag, 'tagId'), id = code(wireId), label = fieldText(own(tag, 'tagName')), direction = own(tag, 'sort');
      const rows = own(tag, 'chartDataFull');
      if (!id || seenTags.has(id) || !label || !['asc', 'desc'].includes(direction) || own(tag, 'isLoading') !== false ||
          !Array.isArray(rows) || (total += rows.length) > 2000) return null;
      seenTags.add(id);
      if (rows.length) {
        // Confirm the same data belongs to the mounted chart, not a previous audience's detached view.
        const chart = portraitVisibleNode(element, '[id="chart' + id + '"][mx-view]');
        if (!chart || own(readFrame(chart, portraitChartPath)?.state, 'data') !== rows) return null;
      }
      selectedTags.push({ id, wireId, label, direction });
    }
    return { sortBy, excludeUnknown, tags: selectedTags, view: perspective.view };
  }

  function portraitOrderScope(order, bridge) {
    const mode = order.ext.businessMode, template = order.ext.saleTemplateId;
    const state = own(own(own(bridge.source, 'memoizedState'), 'next'), 'memoizedState');
    const days = own(state, 'time'), mediaKeys = own(state, 'media');
    if (!portraitDays.includes(days) || !Array.isArray(mediaKeys) || mediaKeys.length > portraitMediaKeys.length ||
        new Set(mediaKeys).size !== mediaKeys.length || !mediaKeys.every(value => portraitMediaKeys.includes(value))) return null;
    const scene = mode === 11 ? 5 : mode === 10 ? 6 : [2, 8].includes(mode) || portraitSceneThree.includes(template) ? 3 : 2;
    return { moduleId: 74, range: { view: 'order_crowd', days, mediaKeys: mediaKeys.slice(), scene },
      expected: { shopId: '', sceneType: scene, orderFilterGroupId: scene === 2 ? 253203 : 254004,
        orderId: order.orderId, media: mediaKeys.join(','), time: days } };
  }

  function legacyPortraitDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.test(value))
      return null;
    const day = effectDay(value.slice(0, 10));
    if (!day) return null;
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value.slice(10));
    const instant = hasZone ? new Date(value.replace(' ', 'T')) : null;
    if (instant && !Number.isFinite(instant.getTime())) return null;
    const month = instant ? String(instant.getFullYear()).padStart(4, '0') + String(instant.getMonth() + 1).padStart(2, '0') :
      day.slice(0, 7).replace('-', '');
    return { day, month, wire: value.replaceAll('-', '') };
  }

  function portraitLegacyScope(order, component) {
    const props = own(component, 'memoizedProps');
    const event = own(props, 'eventId'), rawStart = own(props, 'startTime'), rawEnd = own(props, 'endTime');
    const mediaType = own(legacyPortraitMedia, order.media);
    if (!mediaType || positiveId(event) !== order.displayOrderId || rawStart !== order.ext.portraitStart || rawEnd !== order.ext.portraitEnd)
      return null;
    const start = legacyPortraitDate(rawStart), end = legacyPortraitDate(rawEnd);
    if (!start || !end || start.day > end.day) return null;
    return { moduleId: '41', range: { view: 'legacy_event', start: start.day, end: end.day, mediaType },
      expected: { action: '种草', event_id: event, mediaType, startDate: start.wire, endDate: end.wire, startMonth: start.month, endMonth: end.month } };
  }

  function crowdPortraitView(routeId) {
    const current = starAnalysisView(routeId, analysisTab);
    if (!current) return null;
    const legacy = !current.component;
    const context = legacy ? starAnalysisView(routeId, legacyPortraitTab) : current;
    if (!context?.component) return context;
    const { component, order, surface: pane } = context;
    if (!legacy) {
      const tab = own(own(own(component, 'memoizedState'), 'next'), 'memoizedState');
      if (tab !== portraitSubtab || own(own(component.child, 'memoizedProps'), 'activeValue') !== tab ||
          !portraitBusinessModes.includes(order.ext.businessMode)) return null;
    }
    const bridge = portraitBridge(pane, component, order, legacy);
    if (!bridge) return null;
    const scope = legacy ? portraitLegacyScope(order, component) : portraitOrderScope(order, bridge);
    if (!scope) return null;
    const { moduleId, expected, range } = scope;
    const params = own(bridge.props, 'params');
    if (own(params, 'bizCode') !== 'alimama' || own(params, 'moduleInstanceId') !== moduleId || !portraitParamsMatch(own(params, 'contextParams'), expected) ||
        !portraitVisibleNode(bridge.element, '[data-spm="c3ee8363c"]')) return null;
    const readFrame = portraitFrameReader();
    const index = readFrame && readFrame(bridge.element, portraitIndexPath);
    if (!index || !portraitParamsMatch(own(index.options, 'contextParams'), expected) ||
        !portraitParamsMatch(own(index.state, 'contextParams'), expected) || own(index.state, 'bizCode') !== 'alimama' ||
        own(index.state, 'appCode') !== 'dmpInsight' || own(index.state, 'moduleInstanceId') !== moduleId) return null;
    const target = portraitAudience(index.state, false), comparison = portraitAudience(index.state, true);
    if (!target || !comparison || target.label === comparison.label) return null;
    if (own(index.state, 'coverageLoading') !== false ||
        (comparison.label !== null && own(index.state, 'coverageCompareLoading') !== false)) return null;
    const charts = portraitTags(bridge.element, index, readFrame, target, comparison);
    if (!charts || !portraitSupportsRequests(index.view, [portraitModels.targets, portraitModels.coverage]) ||
        !portraitSupportsRequests(charts.view, [portraitModels.chart])) return null;
    return { ...context, settings: { selection: { ...range, target: target.label, comparison: comparison.label,
      sortBy: charts.sortBy, excludeUnknown: charts.excludeUnknown }, tags: charts.tags },
      portrait: { index: index.view, charts: charts.view, contextParams: expected, moduleId } };
  }

  function portraitNativeFailure(raw) {
    const details = [raw, raw?.info, raw?.errorInfo, raw?.data?.errorInfo];
    const reason = details.flatMap(value => ${JSON.stringify(portraitErrorFields)}.map(key => value?.[key]))
      .filter(value => typeof value === 'string' || typeof value === 'number').join(' ');
    if (${taobaoVerificationRet}.test(reason.toUpperCase()) || ${verificationNoticePattern}.test(reason.trim()) ||
        ${portraitVerificationReason}.test(reason)) return 'PLATFORM_VERIFICATION';
    if (/LOGINOUT|LOGIN[_ -]?(?:REQUIRED|EXPIRED|INVALID)|(?:NO|NOT)[_ -]?LOGIN|SESSION|CSRF|DMP_AVAILABLE_USER|未登录|登录(?:已)?(?:失效|过期)|\bstatus\s*=\s*401\b/i.test(reason) ||
        String(raw?.status) === '401') return 'AUTH_EXPIRED';
    if (/PERMISSION|权限|未授权|无权访问|\bstatus\s*=\s*403\b/i.test(reason) || String(raw?.status) === '403')
      return 'PERMISSION_DENIED';
  }

  function portraitRequest(view, request) {
    return new Promise(resolve => {
      const events = window.$(document);
      if (typeof events?.on !== 'function' || typeof events.off !== 'function') return resolve(fail('PAGE_READ_FAILED'));
      let transport, settled = false;
      const complete = value => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      };
      const onAbort = () => {
        complete(fail(signal.reason === 'PLATFORM_VERIFICATION' ? 'PLATFORM_VERIFICATION' : 'PAGE_READ_FAILED'));
        transport?.abort();
      };
      // The mounted service calls jQuery synchronously for these noncached models and discards its jqXHR.
      // Capture only the request matching this call while it is being dispatched.
      const capture = (_event, xhr, settings) => {
        if (transport || typeof xhr?.abort !== 'function' || typeof xhr.setRequestHeader !== 'function' ||
            !portraitReadMarker || settings?.type !== 'POST' || typeof settings.data !== 'string') return;
        try {
          const url = new URL(settings.url, location.href);
          if (url.origin !== portraitGateway || url.username || url.password || url.pathname !== portraitRoutes[request.name] ||
              !Object.entries(request.urlParams).every(([key, value]) => url.searchParams.getAll(key).length === 1 &&
                url.searchParams.get(key) === String(value))) return;
          const form = request.isJson ? null : new URLSearchParams(settings.data);
          const json = request.isJson ? JSON.parse(settings.data) : null;
          if (!Object.entries(request.params).every(([key, value]) => request.isJson
            ? JSON.stringify(json?.[key]) === JSON.stringify(value)
            : form.getAll(key).length === 1 && form.get(key) === (typeof value === 'object' ? JSON.stringify(value) : String(value)))) return;
          xhr.setRequestHeader(${JSON.stringify(portraitMarkerHeader)}, portraitReadMarker);
          transport = xhr;
        } catch { /* An unrelated jQuery request does not belong to this read. */ }
      };
      const finish = (error, model) => {
        try {
          // The callback retains the Bag on a failed HTTP reply, unlike the rejected promise.
          const hasModel = typeof model?.get === 'function';
          const fromModel = hasModel && portraitNativeFailure({
            info: model.get('info'), data: model.get('data'), status: model.get('xhr.status'),
          });
          const fromError = portraitNativeFailure(error);
          const blocked = ['PLATFORM_VERIFICATION', 'AUTH_EXPIRED', 'PERMISSION_DENIED'].find(code => code === fromModel || code === fromError);
          if (blocked) complete(fail(blocked));
          else if (!transport || transport.status === 0) complete({ ...fail('PAGE_READ_FAILED'), networkStopped: true });
          else if (error || !hasModel) complete(fail('PAGE_READ_FAILED'));
          else complete({ value: model.get('data.result', null) });
        } catch (failure) {
          complete(fail(portraitNativeFailure(failure) ?? 'PAGE_READ_FAILED'));
        }
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        events.on('ajaxSend', capture);
        const pending = view.fetch([request], finish);
        if (typeof pending?.catch === 'function') pending.catch(error => finish(error));
      } catch (error) {
        finish(error);
      } finally {
        events.off('ajaxSend', capture);
      }
    });
  }

  function portraitTarget(options, label) {
    if (!Array.isArray(options) || options.length > 100) return null;
    if (label === null) return options.length === 0 ? { descriptor: null } : null;
    const matches = options.filter(option => own(option, 'displayName') === label);
    const descriptor = matches.length === 1 ? own(matches[0], 'selectTagOptionSetDTO') : null;
    return record(descriptor) ? { descriptor } : null;
  }

  function portraitReadGuard(readData) {
    let stopWaiting, stopped = null;
    const interrupted = new Promise(resolve => { stopWaiting = resolve; });
    const interrupt = code => { if (!stopped) stopWaiting(fail(stopped = code)); };
    const stop = () => interrupt(signal.reason === 'PLATFORM_VERIFICATION' || verification()
      ? 'PLATFORM_VERIFICATION' : 'PAGE_READ_FAILED');
    const onSession = event => {
      if (event.errorCode === 'LOGINOUT' || event.detail?.errorCode === 'LOGINOUT')
        interrupt(verification() ? 'PLATFORM_VERIFICATION' : 'AUTH_EXPIRED');
    };
    const guardedRequests = async (view, requests) => {
      const results = await Promise.all(requests.map(async request => {
        if (stopped) return fail(stopped);
        const result = await portraitRequest(view, request);
        if (result.failure === 'PLATFORM_VERIFICATION') stopForVerification();
        if (result.networkStopped || ['PLATFORM_VERIFICATION', 'AUTH_EXPIRED', 'PERMISSION_DENIED'].includes(result.failure)) {
          interrupt(result.failure);
        }
        return result;
      }));
      return results.find(result => result.failure) ?? { values: results.map(result => result.value) };
    };
    signal.addEventListener('abort', stop, { once: true });
    window.addEventListener('mxserviceerror', onSession);
    if (signal.aborted || verification()) stop();
    return Promise.race([interrupted, stopped ? interrupted : readData(guardedRequests, () => stopped)]).finally(() => {
      signal.removeEventListener('abort', stop);
      window.removeEventListener('mxserviceerror', onSession);
    });
  }

  function portraitScopeMatches(payload, order, contextParams, moduleId) {
    const mediaAlias = own(contextParams, 'mediaType');
    if (!analysisScopeMatches(payload, order, undefined, { orderMetadata: moduleId !== '41', mediaAlias })) return false;
    const scope = own(payload, 'contextParams'), servedModule = own(payload, 'moduleInstanceId');
    if ((scope != null && !portraitParamsMatch(scope, contextParams)) ||
        (servedModule != null && String(servedModule) !== String(moduleId))) return false;
    if (own(payload, 'event_id') != null && positiveId(own(payload, 'event_id')) !== order.displayOrderId) return false;
    if (moduleId === '41') {
      for (const key of ['action', 'startDate', 'endDate', 'startMonth', 'endMonth']) {
        const value = own(payload, key);
        if (value != null && String(value) !== String(contextParams[key])) return false;
      }
    }
    return true;
  }

  function portraitRows(data, tag, matchesScope) {
    if (data === null) return [];
    if (!record(data) || !matchesScope(data) ||
        (own(data, 'tagId') != null && String(own(data, 'tagId')) !== tag.id)) return null;
    const rows = own(data, 'chartDataFull') ?? [];
    return Array.isArray(rows) && rows.length <= 2000 && rows.every(record) ? rows : null;
  }

  function portraitDistribution(tag, rows, compared, selection) {
    const buckets = [];
    // The chart uses the analysis population's categories and looks up the comparison rate by category code.
    const bucketCode = value => value == null || (typeof value === 'string' && value.length <= 240) || Number.isSafeInteger(value);
    for (const row of rows) {
      const option = own(row, 'optionValue');
      const bucket = fieldText(own(row, 'optionName')) ?? fieldText(typeof option === 'number' ? String(option) : option);
      if (!bucket) return null;
      const rate = portraitMetric(own(row, 'rate'));
      const match = compared && bucketCode(option) && compared.find(entry => {
        const code = own(entry, 'optionValue');
        return bucketCode(code) && code == option; // The native chart matches mixed numeric and string codes.
      });
      const comparisonRate = compared === null ? null : match ? portraitMetric(own(match, 'rate')) : 0;
      const tgi = comparisonRate === null ? null : Number(comparisonRate) === 0 ? 0 :
        rate === null ? null : portraitMetric(Number((Number(rate) / Number(comparisonRate) * 100).toFixed(2)));
      buckets.push({ bucket, rate, comparisonRate, tgi });
    }
    const direction = tag.direction === 'asc' ? 1 : -1;
    if (selection.sortBy === 'rate' || compared !== null) buckets.sort((left, right) => {
      const first = left[selection.sortBy], last = right[selection.sortBy];
      return first === null || last === null ? 0 : direction * (Number(first) - Number(last));
    });
    return { id: tag.id, label: tag.label, direction: tag.direction, status: buckets.length ? 'results' : 'empty', rows: buckets };
  }

  async function readStarCrowdPortrait(order, settings) {
    const start = localFailure();
    if (start) return fail(start);
    const mounted = crowdPortraitView(order.orderId);
    if (!mounted?.portrait) return null;
    const { selection, tags } = settings;
    const { index, charts, contextParams, moduleId } = mounted.portrait;
    const appCode = 'dmpInsight', bizCode = 'alimama';
    const urlParams = { bizCode, moduleInstanceId: moduleId };
    const matchesScope = payload => portraitScopeMatches(payload, order, contextParams, moduleId);
    const request = (name, params, args = urlParams, isJson = true) => ({ name, params: { ...params, appCode }, urlParams: args, isJson });
    return portraitReadGuard(async (read, stopped) => {
      const targets = await read(index, [request(portraitModels.targets, { contextParams })]);
      const afterTargets = stopped() ?? localFailure();
      if (afterTargets) return fail(afterTargets);
      if (targets.failure) return targets;
      const [catalog] = targets.values;
      if (!record(catalog) || !matchesScope(catalog)) return fail('IDENTITY_MISMATCH');
      const target = portraitTarget(own(catalog, 'targets'), selection.target);
      const comparison = portraitTarget(own(catalog, 'compareTargets') ?? [], selection.comparison);
      if (!target || !comparison) return null;
      const audiences = comparison.descriptor === null ? [target] : [target, comparison];
      const [coverageResults, ...tagResults] = await Promise.all([
        Promise.all(audiences.map(({ descriptor }) =>
          read(index, [request(portraitModels.coverage, { selectTagOptionSetDTO: descriptor }, urlParams, false)]))),
        ...tags.map(tag => read(charts, audiences.map(({ descriptor }, side) => request(portraitModels.chart,
          { selectTagOptionSetDTO: descriptor, needUnknown: !selection.excludeUnknown, tagId: tag.wireId }, side === 0 ? urlParams : { bizCode })))),
      ]);
      const drift = stopped() ?? localFailure();
      if (drift) return fail(drift);
      const coverageValues = coverageResults.map(result => result.values?.[0]);
      if (!coverageValues.every(matchesScope))
        return fail('IDENTITY_MISMATCH');
      let total = 0;
      const distributions = [];
      for (const [i, tag] of tags.entries()) {
        const result = tagResults[i];
        if (result.failure) {
          distributions.push({ id: tag.id, label: tag.label, direction: tag.direction, status: 'unavailable', rows: [] });
          continue;
        }
        const rows = portraitRows(result.values[0], tag, matchesScope);
        const compared = audiences.length === 1 ? null : portraitRows(result.values[1], tag, matchesScope);
        if (!rows || (audiences.length === 2 && compared === null)) return fail('IDENTITY_MISMATCH');
        if ((total += rows.length + (compared?.length ?? 0)) > 4000) return fail('PAGE_RESULT_TOO_LARGE');
        const distribution = portraitDistribution(tag, rows, compared, selection);
        if (!distribution) return fail('PAGE_READ_FAILED');
        distributions.push(distribution);
      }
      return { kind: 'crowd_portrait', orderId: order.orderId, displayOrderId: order.displayOrderId, media: order.media,
        ...selection, coverage: portraitCoverage(coverageValues[0]),
        comparisonCoverage: audiences.length === 2 ? portraitCoverage(coverageValues[1]) : null, distributions };
    });
  }
`;

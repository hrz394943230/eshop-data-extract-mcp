import { z } from 'zod';
import { starCreatorInfoFilterKeys } from './taobao-star-creator-info.js';
import { CdpPageError } from './page-errors.js';
import { evaluateUntilVerification, type PageIdentity, type PageProbe } from './page-session.js';
import { starNativeReadScript, taobaoStarIdPattern } from './taobao-star.js';

const id = z.string().regex(taobaoStarIdPattern);
const contentId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
const scalar = z.union([z.string().max(240), z.number().finite(), z.boolean(), z.null()]);
const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/).refine(value => !/token|cookie|^auth$|authorization|orderId|eventId|settleSeqId|projectId|media|businessMode|saleType|deliveryMode|productUniqueKey|contentId|itemId|roleId|bizType|bizCode|dataBatch|pageNo|pageSize|startTime|endTime|annual|hasAnnualFramework|__proto__|constructor|^ext$/i.test(value));
// The archived native report contracts exercise these controls. Unknown names
// are rejected until a platform configuration response establishes another key.
const reportSelection = z.union([scalar, z.array(scalar).max(128)]);
const goodsFilters = z.strictObject({saleStatus:reportSelection.optional()}).default({});
const crowdFilters = z.strictObject({target:reportSelection.optional()}).default({});
const crowdDetailFilters = z.strictObject({grade:scalar.optional()}).default({});
const effectFilters = z.record(key, scalar).refine(value => Object.keys(value).length <= 32).default({});
const creatorFilters = z.partialRecord(z.enum(starCreatorInfoFilterKeys), scalar).default({});
const dates = { start_date: z.iso.date(), end_date: z.iso.date() };
const period = (value: {start_date: string; end_date: string}) => value.start_date <= value.end_date;
const variant = z.enum(['promotion', 'feed_delivery', 'feed_effect']);
const dimension = z.union([z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), z.int()]);
const paging = { page: z.int().min(1).max(100_000).default(1), page_size: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50)]).default(20) };
export const starNativeInputs = {
  content_links: z.strictObject({ order_id: id, ...paging }),
  feed_products: z.strictObject({ order_id: id, ...paging, status: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional() }),
  search_words: z.strictObject({ order_id: id, content_id: contentId.optional() }),
  top_items: z.strictObject({ order_id: id }),
  effect: z.strictObject({ order_id: id, ...dates, variant, filters:effectFilters, content_id: contentId.optional() }).refine(period),
  effect_details: z.strictObject({ order_id: id, ...dates, variant, dimension, filters:effectFilters, ...paging, content_id: contentId.optional() }).refine(period),
  talents: z.strictObject({ order_id: id, page: paging.page, page_size: z.union([z.literal(10), z.literal(20), z.literal(40)]).default(20), status: z.string().max(64).default('all'), match: z.string().trim().max(240).optional() }),
  creator_info: z.strictObject({ order_id: id, page: paging.page, filters:creatorFilters }),
  conversion: z.strictObject({ order_id: id, owner_type: z.union([z.string().max(120), z.int()]), content_id: contentId.optional() }),
  goods_conversion: z.strictObject({ order_id: id, ...dates, view: z.enum(['daily', 'summary']), filters:goodsFilters, ...paging }).refine(period),
  shop_top_items: z.strictObject({ order_id: id, ...dates, filters:goodsFilters, ...paging }).refine(period),
  crowd_funnel: z.strictObject({ order_id: id, ...dates, filters:crowdFilters, detail: z.strictObject({ dimension, ...dates, filters:crowdDetailFilters, ...paging }).refine(period).optional() }).refine(period),
  crowd_search: z.strictObject({ order_id: id, ...dates, filters:crowdFilters, detail: z.strictObject({ dimension, ...dates, filters:crowdDetailFilters, ...paging }).refine(period).optional() }).refine(period),
  crowd_portrait: z.strictObject({ order_id: id, view: z.enum(['order_crowd','legacy_event']).default('order_crowd'), start_date: z.iso.date().optional(), end_date: z.iso.date().optional(), days: z.union([z.literal(15), z.literal(30), z.literal(90)]).optional().describe('order_crowd 必填；legacy_event 禁止传入'), media: z.array(z.enum(['red_book','bilibili','bytedance','tencent'])).max(4).optional().describe('order_crowd 必填；legacy_event 禁止传入'), target: z.string().min(1).max(240), comparison: z.string().min(1).max(240).optional(), tag_ids: z.array(z.string().regex(/^[A-Za-z0-9_.:-]{1,32}$/)).min(1).max(12), exclude_unknown: z.boolean().default(false) }).superRefine((value, context) => {
    if (new Set(value.tag_ids).size !== value.tag_ids.length) context.addIssue({code:'custom',path:['tag_ids'],message:'标签不得重复'});
    if (value.view === 'order_crowd') {
      if (value.days === undefined) context.addIssue({code:'custom',path:['days'],message:'订单人群画像需要明确回溯天数'});
      if (value.media === undefined || new Set(value.media).size !== value.media.length) context.addIssue({code:'custom',path:['media'],message:'订单人群画像需要明确且不重复的媒体范围'});
      for (const field of ['start_date','end_date'] as const) if (value[field] !== undefined) context.addIssue({code:'custom',path:[field],message:'订单人群画像使用 days，不接受日期字段'});
    } else {
      if (!value.start_date || !value.end_date || value.start_date > value.end_date) context.addIssue({code:'custom',path:['start_date'],message:'事件画像需要有效的起止日期'});
      for (const field of ['days','media'] as const) if (value[field] !== undefined) context.addIssue({code:'custom',path:[field],message:'事件画像使用明确日期与订单媒体，不接受此字段'});
    }
  }),
} as const;
export type StarNativeKind = keyof typeof starNativeInputs;
export type StarNativeArgs = { order_id: string; [key: string]: unknown };
export const starNativeResult = z.strictObject({
  order_id: id, display_order_id: id, media: z.string(),
  query: z.json(), report: z.json(),
});

/** Only fixed, previously observed Star endpoints are used. No page selection or React state is consulted. */
export function starNativeReportBody(kind: StarNativeKind, args: StarNativeArgs) {
  const input = starNativeInputs[kind].parse(args);
  return String.raw`
    const input = ${JSON.stringify(input)}, kind = ${JSON.stringify(kind)};
    // A response may omit echoes, but must never contradict the requested
    // date, grouping, pagination or selected business filters when it includes them.
    function wireEqual(actual, expected) {
      if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((entry,index) => wireEqual(actual[index],entry));
      if (expected !== null && typeof expected === 'object') return actual !== null && typeof actual === 'object' && Object.entries(expected).every(([key,value]) => Object.hasOwn(actual,key) && wireEqual(actual[key],value));
      return actual === expected || actual !== null && expected !== null && typeof actual !== 'object' && typeof expected !== 'object' && String(actual) === String(expected);
    }
    async function scopedRead(path, params, ...options) {
      const response = await read(path,params,...options);
      if (response.failure) return response;
      const {ext,...scope} = params;
      if (ext !== undefined) {
        try { Object.assign(scope,typeof ext === 'string' ? JSON.parse(ext) : ext); }
        catch { return fail('REPORT_FILTER_INVALID'); }
      }
      function agrees(value) {
        if (Array.isArray(value)) return true;
        if (!value || typeof value !== 'object') return true;
        for (const [key,expected] of Object.entries(scope)) {
          // Conversion ownerType has a stricter native contract, including the
          // empty/all audience's null echo, checked explicitly on envelope and rows.
          if (kind === 'conversion' && key === 'ownerType') continue;
          if (expected !== undefined && Object.hasOwn(value,key) && !wireEqual(value[key],expected)) return false;
        }
        return true;
      }
      return agrees(response.scope) && agrees(response.model) ? response : fail('IDENTITY_MISMATCH');
    }
    const owned = await scopedRead('/api/one/order/get', {orderId: input.order_id});
    if (owned.failure) return owned;
    const order = owned.model;
    if (positiveId(order.orderId) !== input.order_id) return fail('IDENTITY_MISMATCH');
    const eventId = positiveId(order.settleSeqId), media = code(order.media);
    if (!eventId || !media) return fail('PAGE_READ_FAILED');
    const button = kind === 'feed_products' ? 'orderFeedTab' : ['content_links','effect','effect_details'].includes(kind) ? 'orderDataTab' : kind === 'talents' ? 'orderSubEventTab' : kind === 'creator_info' ? 'orderSeedTab' : 'orderFinalDataTab';
    if (![1, '1'].includes(order.buttonDetail?.[button]?.status)) return fail('PERMISSION_DENIED');
    function matches(value) {
      if (!value || typeof value !== 'object') return true;
      if (Array.isArray(value)) return value.every(matches);
      if (value.orderId != null && positiveId(value.orderId) !== input.order_id) return false;
      if (value.eventId != null && ![eventId,positiveId(order.eventId)].includes(positiveId(value.eventId))) return false;
      if (value.settleSeqId != null && positiveId(value.settleSeqId) !== eventId) return false;
      if (value.projectId != null && positiveId(value.projectId) !== positiveId(order.projectId)) return false;
      if (value.media != null && code(value.media) !== media) return false;
      if (input.content_id !== undefined && value.contentId != null && String(value.contentId) !== input.content_id) return false;
      for (const field of ['result','list','rows','summary','trend','chart','report']) if (value[field] && !matches(value[field])) return false;
      return true;
    }
    if (button === 'orderFinalDataTab') {
      const tab = {search_words:'topSearchKeywordData',top_items:'topPurchaseItemData',conversion:'effectConversionAnalysisData',goods_conversion:'goodsConversionAnalysisData',shop_top_items:'goodsConversionAnalysisData',crowd_funnel:'crowdAnalysisData',crowd_search:'crowdAnalysisData',crowd_portrait:input.view === 'legacy_event' ? 'personaData' : 'crowdAnalysisData'}[kind];
      const tabs = await scopedRead('/api/report/multiscene/effect/tab/get',{orderId:input.order_id});
      if (tabs.failure) return tabs;
      if (!matches(tabs.scope) || !matches(tabs.model)) return fail('IDENTITY_MISMATCH');
      if (![true,1,'1'].includes(tabs.model?.[tab])) return fail('PERMISSION_DENIED');
    }
    const configPath = '/api/report/render/config/get', filterPath = '/api/report/render/filter/get';
    const detailPath = '/api/report/multiscene/detail/data/get', listPath = '/api/report/multiscene/list/data/get';
    const directoryPath = '/openapi/param2/1/gateway.unionpub/union.adstar.multi.scene.query.tab.data.json';
    const date = input.start_date ? {startTime: input.start_date + ' 00:00:00', endTime: input.end_date + ' 23:59:59'} : {};
    const orderExt = {settleSeqId: eventId, eventId:order.eventId, media, saleType:order.saleType,
      businessMode:order.businessMode, deliveryMode:order.deliveryModeCode ?? order.deliveryMode, projectId:order.projectId};
    const feed = String(order.deliveryMode) === '88' && order.resourceModeCode === 'feed';
    const pageArgs = {pageNo:input.page, pageSize:input.page_size};
    const dataRead = (path,params) => scopedRead(path,params,'PAGE_READ_FAILED','model',true);
    async function checkFilters(bizType, selected, params = {}) {
      if (!Object.keys(selected).length) return true;
      const catalog = await scopedRead(filterPath, {bizType,...params});
      if (catalog.failure) return catalog;
      if (!Array.isArray(catalog.model?.filters)) return fail('PAGE_READ_FAILED');
      for (const [key,value] of Object.entries(selected)) {
        const options = catalog.model.filters.filter(item => item.dataKey === key);
        if (options.length !== 1 || !Array.isArray(options[0].dataSource) || !options[0].dataSource.some(option => String(option.value) === String(value))) return fail('REPORT_FILTER_INVALID');
      }
      return true;
    }
    async function checkContent() {
      if (input.content_id === undefined) return true;
      const directory = await scopedRead('/openapi/param2/1/gateway.unionpub/union.adstar.event.advanced.data.filter.json', {eventId}, 'PAGE_READ_FAILED', 'data');
      if (directory.failure) return directory;
      if (!Array.isArray(directory.model?.dataSource)) return fail('PAGE_READ_FAILED');
      return directory.model.dataSource.some(option => String(option.contentId ?? option.value) === input.content_id) ? true : fail('REPORT_FILTER_INVALID');
    }
    async function combine(parts) {
      const report = {};
      for (const [name, response] of Object.entries(parts)) {
        if (response.failure) return response;
        if (!matches(response.scope) || !matches(response.model)) return fail('IDENTITY_MISMATCH');
        report[name] = response.model;
      }
      return {model:report};
    }
    let result;
    if (kind === 'content_links') {
      result = await scopedRead('/openapi/param2/1/gateway.unionpub/union.adstar.event.media.cps.info.list',
        {eventId, pageNo: input.page, pageSize: input.page_size}, 'PAGE_READ_FAILED', 'data');
    } else if (kind === 'feed_products') {
      if (input.status !== undefined) {
        const filters = await scopedRead('/api/report/render/filter/get', {bizType:'selfOfficial_oneFeedPlan_list'});
        if (filters.failure) return filters;
        const options = filters.model?.filters ?? filters.model;
        if (!Array.isArray(options)) return fail('PAGE_READ_FAILED');
        const status = options.find(option => option.dataKey === 'statusName');
        const choices = status?.dataSource ?? status?.options;
        if (!Array.isArray(choices) || !choices.some(option => String(option.value) === input.status)) return fail('REPORT_FILTER_INVALID');
      }
      result = await scopedRead('/api/one/feed/list', {orderId: input.order_id, statusName: input.status,
        pageNo: input.page, pageSize: input.page_size});
    } else if (kind === 'search_words' || kind === 'top_items') {
      if (input.content_id !== undefined) {
        const directory = await scopedRead('/openapi/param2/1/gateway.unionpub/union.adstar.event.advanced.data.filter.json',
          {eventId}, 'PAGE_READ_FAILED', 'data');
        if (directory.failure) return directory;
        if (!Array.isArray(directory.model?.dataSource)) return fail('PAGE_READ_FAILED');
        if (!directory.model.dataSource.some(option => String(option.contentId ?? option.value) === input.content_id)) return fail('REPORT_FILTER_INVALID');
      }
      result = await scopedRead(kind === 'search_words'
        ? '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.searchwords.json'
        : '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.top.items.json',
        {eventId, contentId: input.content_id}, 'PAGE_READ_FAILED', 'data');
    } else if (kind === 'effect' || kind === 'effect_details') {
      if ((input.variant === 'promotion') === feed) return fail('REPORT_FILTER_INVALID');
      const checked = await checkContent(); if (checked !== true) return checked;
      const scope = feed ? {mediaType:media,eventId} : {};
      if (feed && input.content_id !== undefined) return fail('REPORT_FILTER_INVALID');
      const ext = JSON.stringify({...input.filters,...(feed ? {} : orderExt),...(input.content_id ? {contentId:input.content_id} : {})});
      const prefix = input.variant === 'promotion' ? 'selfOfficial' : input.variant === 'feed_delivery' ? 'feed_eventMediaData' : 'feed_eventEffectData';
      const bizType = kind === 'effect_details' ? (feed ? prefix + '_detail' : 'selfOfficial_orderInfo_detail') : (feed ? prefix + '_summary' : 'selfOfficial_orderSum_summary');
      if (kind === 'effect_details') {
        const directory = await scopedRead(feed ? '/openapi/param2/1/gateway.unionpub/union.adstar.event.effect.databatch.tab.display.json' : directoryPath, feed ? {eventId} : {bizType});
        if (directory.failure) return directory;
        if (!Array.isArray(directory.model) || !directory.model.some(option => String(option.value) === String(input.dimension))) return fail('REPORT_FILTER_INVALID');
        const dataBatch = directory.model.find(option => String(option.value) === String(input.dimension)).value;
        const reportExt = {...input.filters,...(feed ? {} : {...orderExt,dataBatch}),...(input.content_id ? {contentId:input.content_id} : {})};
        const params = {bizType,dataBatch,...date,...scope,ext:JSON.stringify(reportExt)};
        const filterCheck = await checkFilters(bizType,input.filters,{bizType,dataBatch,...(feed ? {...date,...scope} : {}),ext:params.ext}); if (filterCheck !== true) return filterCheck;
        const {settleSeqId:ignored,...configExt} = reportExt;
        const config = await scopedRead(configPath,{bizType,dataBatch,...(feed ? {...date,mediaType:media} : {}),ext:JSON.stringify(configExt)}); if (config.failure) return config;
        result = await combine({config, rows:await dataRead(feed ? detailPath : '/api/report/multiscene/query/detail/data', {...params,...pageArgs})});
      } else {
        const params = {bizType,...date,...scope,ext};
        const filterCheck = await checkFilters(bizType,input.filters,{ext,...date,...scope}); if (filterCheck !== true) return filterCheck;
        const config = await scopedRead(configPath,{bizType,ext,...(feed ? {...date,mediaType:media} : {})}); if (config.failure) return config;
        const summary = await dataRead(feed ? '/api/report/multiscene/summary/data/get' : '/api/report/multiscene/query/summary/data', params); if (summary.failure) return summary;
        result = await combine({config, summary, trend:await dataRead(feed ? listPath : '/api/report/multiscene/query/list/data', {...params,bizType:feed ? prefix + '_list' : 'selfOfficial_onebpOrderEffectTrendChart_list'})});
      }
    } else if (kind === 'talents') {
      const summary = await scopedRead('/api/cpa/event/info/detail', {eventId,platformVersion:1}); if (summary.failure) return summary;
      if (!matches(summary.model?.basicInfo)) return fail('IDENTITY_MISMATCH');
      const directory = await scopedRead('/openapi/param2/1/gateway.unionpub/union.adstar.media.seed.status.list.json', {}, 'PAGE_READ_FAILED','data'); if (directory.failure) return directory;
      if (input.status !== 'all' && (!Array.isArray(directory.model) || !directory.model.some(option => String(option.value ?? option.statusCode) === input.status))) return fail('REPORT_FILTER_INVALID');
      const rows = await scopedRead('/api/cpa/media/seed/event/sponsor/list', {eventId,...pageArgs,mediaType:media,sceneCode:1,platformVersion:1,
        statusCode:input.status === 'all' ? undefined : input.status, matchStr:input.match,
        sponsorRoleType:role.roleType === 5 && summary.model.basicInfo?.sponsorRoleType === 6 ? 6 : undefined});
      result = await combine({fees:{model:summary.model.eventFee ?? {}},rows});
    } else if (kind === 'creator_info') {
      if (!order.productUniqueKey || !order.projectId) return fail('PAGE_READ_FAILED');
      const bizType = role.roleType === 6 ? 'selfOfficial_oneSPKoxInfo_detail' : 'selfOfficial_oneSellerKoxInfo_detail';
      const creatorFilters = {...input.filters};
      if (creatorFilters.koxStatusCode != null) {
        const status = await scopedRead('/api/kox/status/list',{version:2,orderId:input.order_id,statusTypeList:[0]});
        if (status.failure) return status;
        if (!Array.isArray(status.model?.koxStatusList) || !status.model.koxStatusList.some(option => option.statusCode === creatorFilters.koxStatusCode)) return fail('REPORT_FILTER_INVALID');
      }
      if (role.roleType === 6 && typeof creatorFilters.koxId === 'string' && creatorFilters.koxId.includes(',')) {
        creatorFilters.koxIds = creatorFilters.koxId.replace(/ /g,'').split(',').filter(Boolean); delete creatorFilters.koxId;
      }
      const ext = JSON.stringify({...creatorFilters,orderId:input.order_id,projectId:order.projectId,productUniqueKey:order.productUniqueKey});
      const config = await scopedRead(configPath,{bizType,ext:JSON.stringify({productUniqueKey:order.productUniqueKey})}); if (config.failure) return config;
      result = await combine({config,rows:await scopedRead('/api/report/multiscene/query/detail/data',{bizType,mediaType:'SELF_OFFICIAL',ext,pageNo:input.page,pageSize:50})});
    } else if (kind === 'conversion') {
      const checked = await checkContent(); if (checked !== true) return checked;
      const config = await scopedRead(configPath,{bizType:'event_effect_advanced_persona_conversion_data',mediaType:media}); if (config.failure) return config;
      const filterList = config.model?.filters;
      if (filterList != null && !Array.isArray(filterList)) return fail('PAGE_READ_FAILED');
      const filter = filterList?.[0], choices = filter?.dataSource ?? [];
      if (!Array.isArray(choices) || choices.length > 5000) return fail('PAGE_READ_FAILED');
      const selected = choices.filter(option => option?.value === input.owner_type);
      if (selected.length > 1 || (selected.length === 0 && (input.owner_type !== '' || !!filter?.defaultValue))) return fail('REPORT_FILTER_INVALID');
      const ownerMatches = value => !Object.hasOwn(value,'ownerType') || value.ownerType === input.owner_type || (input.owner_type === '' && value.ownerType == null);
      if (selected.length && (!matches(selected[0]) || !ownerMatches(selected[0]))) return fail('IDENTITY_MISMATCH');
      const rows = await scopedRead('/openapi/param2/1/gateway.unionpub/union.adstar.event.advanced.persona.conversion.json', {eventId,ownerType:input.owner_type,contentId:input.content_id},'PAGE_READ_FAILED','data');
      if (rows.failure) return rows;
      if (!Array.isArray(rows.model) || !rows.model.every(row => row && typeof row === 'object' && !Array.isArray(row))) return fail('PAGE_READ_FAILED');
      if (rows.model.length > 5000) return fail('PAGE_RESULT_TOO_LARGE');
      if (![rows.scope,...rows.model].every(ownerMatches)) return fail('IDENTITY_MISMATCH');
      result = await combine({config,rows});
    } else if (kind === 'goods_conversion' || kind === 'shop_top_items') {
      const bizType = kind === 'shop_top_items' ? 'selfOfficial_umpOrderShopTop50Item_summary' : input.view === 'daily' ? 'selfOfficial_umpOrderEventItemData_detail' : 'selfOfficial_umpOrderEventItemData_summary';
      const dataBatch = kind === 'shop_top_items' || input.view === 'summary' ? 'summary' : 'day';
      const ext = JSON.stringify({...input.filters,orderId:input.order_id,startTime:input.start_date,endTime:input.end_date});
      const config = await scopedRead(configPath,{bizType,dataBatch:kind === 'goods_conversion' && input.view === 'daily' ? undefined : dataBatch}); if (config.failure) return config;
      const rows = await dataRead(detailPath,{bizType,dataBatch,...pageArgs,ext}); if (rows.failure) return rows;
      if (kind === 'goods_conversion' && input.view === 'daily') {
        const trendConfig = await scopedRead(configPath,{bizType:'selfOfficial_umpOrderEventItemData_list'}); if (trendConfig.failure) return trendConfig;
        result = await combine({config,rows,trend_config:trendConfig,trend:await dataRead(listPath,{bizType:'selfOfficial_umpOrderEventItemData_list',ext})});
      } else result = await combine({config,rows});
    } else if (kind === 'crowd_funnel' || kind === 'crowd_search') {
      const search = kind === 'crowd_search';
      const framework = await scopedRead('/api/order/annual/framework/get',{orderId:input.order_id}); if (framework.failure) return framework;
      const annual = framework.model?.hasAnnualFramework;
      if (!search && ![true,1,'1'].includes(annual)) return fail('PERMISSION_DENIED');
      if (annual === undefined || !matches(framework.model)) return fail('PAGE_READ_FAILED');
      const bizType = search ? 'selfOfficial_umpOrderFinalCrowdSearch_list' : 'selfOfficial_businessOrderBuyerFunnel_detail';
      const ext = JSON.stringify({...input.filters,orderId:input.order_id,startTime:input.start_date,endTime:input.end_date,...(search ? {} : {businessMode:order.businessMode})});
      const config = await scopedRead(configPath,{bizType}); if (config.failure) return config;
      const chart = await dataRead(search ? listPath : detailPath,{bizType,ext,...(search ? {pageNo:1,pageSize:20} : {mediaType:'SELF_OFFICIAL'})}); if (chart.failure) return chart;
      const parts = {config,chart};
      if (input.detail) {
        const detail = input.detail, bizType = search ? 'selfOfficial_umpOrderFinalCrowdSearch_detail' : 'selfOfficial_businessOrderBuyerFunnelDetail_detail';
        const directory = await scopedRead(directoryPath,{bizType,ext:JSON.stringify({annual_framework_brand:false,orderId:input.order_id})}); if (directory.failure) return directory;
        if (!Array.isArray(directory.model) || !directory.model.some(option => String(option.value) === String(detail.dimension))) return fail('REPORT_FILTER_INVALID');
        const dataBatch = directory.model.find(option => String(option.value) === String(detail.dimension)).value;
        const ext = JSON.stringify({...detail.filters,orderId:input.order_id,businessMode:order.businessMode,saleType:order.saleType,hasAnnualFramework:annual});
        parts.detail_config = await scopedRead(configPath,{bizType,dataBatch,ext}); if (parts.detail_config.failure) return parts.detail_config;
        parts.detail = await dataRead(detailPath,{bizType,dataBatch,ext,startTime:detail.start_date,endTime:detail.end_date,pageNo:detail.page,pageSize:detail.page_size});
      }
      result = await combine(parts);
    } else if (kind === 'crowd_portrait') {
            const mode = Number(order.businessMode), template = Number(order.saleTemplateId);
      const sceneThree = [10154,10183,10194,10195,10196,10197,10198,10199,10200,10204,10207,10211,10212,10213,10214,10215,10217,10227,10228,10229,10230,10231,10232,10235,10236,10250,10258,10263,10268,10276,10277,10278,10279,10280,10281,10282,10283,10284,10293,10295,10318,10336,10439,10453,10456];
      const scene = mode === 11 ? 5 : mode === 10 ? 6 : [2,8].includes(mode) || sceneThree.includes(template) ? 3 : 2;
      const legacyMedia = {RED_BOOK:'red_book_seed',BILIBILI:'bilibili_seed',ZHIHU:'zhihu_seed',DOUYIN:'douyin_seed',BILIBILI_FEED:'bilibili_feed',ZHIHU_FEED:'zhihu_feed',SELF_EVENT:'self',SELF_OFFICIAL:'self_official',MATCHING_EVENT:'self_official',XIAOLVXING_EVENT:'self_official'};
      const legacy = input.view === 'legacy_event', moduleId = legacy ? '41' : '74';
      if (!legacy && ![1,2,5,8,10,11].includes(mode)) return fail('REPORT_FILTER_INVALID');
      if (legacy && !legacyMedia[media]) return fail('REPORT_FILTER_INVALID');
      const contextParams = legacy ? {action:'种草',event_id:eventId,mediaType:legacyMedia[media],startDate:input.start_date.replaceAll('-',''),endDate:input.end_date.replaceAll('-',''),startMonth:input.start_date.slice(0,7).replace('-',''),endMonth:input.end_date.slice(0,7).replace('-','')} :
        {shopId:'',sceneType:scene,orderFilterGroupId:scene === 2 ? 253203 : 254004,orderId:input.order_id,media:input.media.join(','),time:input.days};
      async function portrait(path, params, json = true, comparison = false) {
        const drift = localFailure(); if (drift) return fail(drift);
        const url = new URL(path,'https://dmp-gateway.alimama.com');
        url.searchParams.set('bizCode','alimama');
        if (!comparison) url.searchParams.set('moduleInstanceId',moduleId);
        const payload = {...params,appCode:'dmpInsight'};
        let response, body;
        try {
          response = await fetch(url,{method:'POST',credentials:'include',redirect:'manual',cache:'no-store',signal,
            headers:{'Content-Type':json ? 'application/json' : 'application/x-www-form-urlencoded; charset=UTF-8'},
            body:json ? JSON.stringify(payload) : new URLSearchParams(Object.entries(payload).map(([key,value]) => [key,typeof value === 'object' ? JSON.stringify(value) : String(value)])).toString()});
          if (response.type === 'opaqueredirect') return fail(stopForReadRedirect());
          const raw = await response.text(); if (raw.length > 1000000) return fail('PAGE_RESULT_TOO_LARGE');
          body = JSON.parse(raw);
        } catch { return fail(localFailure() ?? 'PAGE_READ_FAILED'); }
        const reason = [body,body?.info,body?.errorInfo,body?.data?.errorInfo].flatMap(frame => ['code','errCode','errorCode','msg','message','errorMsg'].map(key => frame?.[key])).filter(value => typeof value === 'string').join(' ');
        if (/VERIFY|CAPTCHA|安全验证|人机验证|风控/i.test(reason)) return fail(stopForVerification());
        if (response.status === 401 || /LOGINOUT|LOGIN[_ -]?(?:REQUIRED|EXPIRED|INVALID)|(?:NO|NOT)[_ -]?LOGIN|SESSION|CSRF|DMP_AVAILABLE_USER|未登录|登录(?:已)?(?:失效|过期)/i.test(reason)) return fail('AUTH_EXPIRED');
        if (response.status === 403 || /PERMISSION|权限|未授权|无权访问/i.test(reason)) return fail('PERMISSION_DENIED');
        const after = localFailure(); if (after) return fail(after);
        if (!response.ok || body?.info?.ok !== true || !body.data || !Object.hasOwn(body.data,'result')) return fail('PAGE_READ_FAILED');
        const model = body.data.result;
        if (!matches(model) || (model?.contextParams && (Object.keys(model.contextParams).length !== Object.keys(contextParams).length || Object.entries(contextParams).some(([key,value]) => String(model.contextParams[key]) !== String(value)))) ||
            (model?.moduleInstanceId != null && String(model.moduleInstanceId) !== moduleId)) return fail('IDENTITY_MISMATCH');
        return {model};
      }
      const directory = await portrait('/api/dmp/insight/targets',{contextParams}); if (directory.failure) return directory;
      const audiences = [[input.target,directory.model?.targets],...(input.comparison ? [[input.comparison,directory.model?.compareTargets]] : [])];
      const reports = [];
      for (const [index,[name,options]] of audiences.entries()) {
        const selected = Array.isArray(options) ? options.filter(option => option.displayName === name) : [];
        if (selected.length !== 1 || !selected[0].selectTagOptionSetDTO) return fail('REPORT_FILTER_INVALID');
        const descriptor = selected[0].selectTagOptionSetDTO;
        const coverage = await portrait('/api/dmp/v2/analysis/coverage',{selectTagOptionSetDTO:descriptor},false); if (coverage.failure) return coverage;
        const tags = [];
        for (const tagId of input.tag_ids) {
          const chart = await portrait('/api/dmp/insight/tag/chart',{selectTagOptionSetDTO:descriptor,needUnknown:!input.exclude_unknown,tagId},true,index === 1); if (chart.failure) return chart;
          if (chart.model?.tagId != null && String(chart.model.tagId) !== tagId) return fail('IDENTITY_MISMATCH');
          tags.push({tag_id:tagId,distribution:chart.model});
        }
        reports.push({audience:name,coverage:coverage.model,tags});
      }
      result = {model:{view:input.view,audiences:reports}};
    }
    if (result.failure) return result;
    if (!matches(result.scope) || !matches(result.model) || !matches(result.model?.result) || !matches(result.model?.list)) return fail('IDENTITY_MISMATCH');
    return {order_id: input.order_id, display_order_id: eventId, media, query:input, report: result.model};
  `;
}

export async function readStarNativeReport(page: PageProbe, identity: PageIdentity, kind: StarNativeKind, args: StarNativeArgs) {
  const body = starNativeReportBody(kind,args);
  const result = await evaluateUntilVerification(page,
    starNativeReadScript({page: 1, pageSize: 20}, identity, body), 'main', 650_000);
  if (result && typeof result === 'object' && 'failure' in result) {
    throw new CdpPageError((result as {failure: ConstructorParameters<typeof CdpPageError>[0]}).failure);
  }
  return starNativeResult.parse(result);
}

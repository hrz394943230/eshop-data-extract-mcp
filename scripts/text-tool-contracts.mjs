import { z } from 'zod';
import { dmpAssetFlowDiagnoseText, dmpAssetFlowOverviewText } from '../dist/dmp/api/insight-raw.js';
import { dmpInsightStandaloneTextSchemas } from '../dist/tools/dmp-insight-raw.js';

// These schemas describe the JSON inside MCP text content. They do not change the MCP response format.
const text = z.string();
const number = z.number();
const count = z.int().nonnegative();
const flag = z.boolean();
const strings = z.array(text);
const scalar = z.union([text, number]);
const optionalScalar = scalar.nullish();
const jsonObject = z.looseObject({});
const dates = z.looseObject({ minDate: scalar.nullish(), maxDate: scalar.nullish() });

function fields(names, schema) {
  return Object.fromEntries(names.split(' ').map(name => [name, schema]));
}

const login = z.looseObject({
  success: flag, accountId: text, message: text,
  platforms: z.array(z.looseObject({ platformId: text, success: flag, accountId: text, message: text, code: text.optional() })),
});
const sessionStatus = z.looseObject({
  platform: text, status: z.enum(['VALID', 'NOT_FOUND', 'EXPIRED']),
  accountId: text.optional(), updatedAt: text.optional(), action: text.optional(), code: text.optional(),
});

const productStatus = z.enum(['available', 'unavailable', 'partial', 'rate_limited']);
const productDetail = z.strictObject({
  ...fields('item_id title subtitle price category_id sku_text seller_id detail_url', text),
  favcount: count, comment_count: count, images: strings, desc_images: strings,
  properties: z.array(z.strictObject({ name: text, value: text })),
  skus: z.array(z.strictObject({
    ...fields('sku_id name price image', text), quantity: number,
    options: z.array(z.strictObject({ name: text, value: text, image: text.nullable() })),
  })),
  category_name: text.nullable(), sales_text: text.nullable(),
  shop: z.strictObject({ id: text.nullable(), name: text.nullable() }).nullable(),
  videos: z.array(z.strictObject({ url: text, cover_url: text.nullable() })),
  source_status: z.strictObject(fields('images description sku videos', productStatus)),
});

const wxtMetrics = fields('spend roi gmv clicks impressions ctr cvr cpc cart_count order_count', number);
const wxtScene = z.enum(['onesite', 'search', 'display']);
const wxtPlan = z.looseObject({
  ...fields('scene campaign_id campaign_name item_id product plan group', text), ...wxtMetrics,
});
const wxtMeta = z.looseObject({
  source: z.literal('wxt'), storeName: text, accountId: text,
  filters: z.looseObject({ scenes: strings, startDate: text, endDate: text }),
  fetchedAt: text, toolVersion: text,
  errors: z.array(z.looseObject({ scene: text, error: text, code: text.optional() })),
});

function reportList(row = jsonObject) {
  return z.looseObject({ list: z.array(row).nullable() }).nullable();
}

const reportOrError = z.union([reportList(), z.looseObject({ error: text, code: text.optional() })]);
const reportRowsOrError = row => z.union([z.array(row), reportOrError]);
const itemCard = z.looseObject({ id: scalar, name: text, cateId: optionalScalar }).nullable();
const labels = z.looseObject({
  labelList: z.array(z.looseObject({ id: optionalScalar, name: text.nullish(), score: optionalScalar })).nullable(),
}).nullable();
const benchmarks = reportList(z.looseObject({ benchmarkId: optionalScalar, id: optionalScalar, value: optionalScalar }));
const latestDate = z.union([scalar, z.looseObject({ latestDate: scalar }), z.looseObject({ maxDate: scalar })]).nullable();
const assetOverview = reportList(z.looseObject({ laminationKey: text.nullish(), laminationName: text.nullish(), uv: optionalScalar }));
const reportTable = z.looseObject({
  colNames: strings, rowNames: strings, data: z.array(z.json()),
  stat_days: number.optional(),
}).nullable();
const channelContribution = z.looseObject({
  TABLE: z.looseObject({ columns: z.array(jsonObject), rows: z.array(jsonObject), values: z.array(z.array(z.json())) }),
}).nullable();

export const textOutputSchemas = {
  alimama_login: login,
  tb_login: login.extend({ status: z.literal('waiting_for_verification').optional() }),
  merchant_platform_login: login,
  check_cookie_status: z.array(sessionStatus),
  tb_search: z.strictObject({
    items: z.array(z.strictObject({ ...fields('item_id title price sales shop_name location pic_url', text), is_tmall: flag })),
    totalResults: count, currentPage: number, hasMore: flag,
  }),
  tb_item_detail: productDetail,
  tb_item_reviews: z.strictObject({
    reviews: z.array(z.strictObject({
      ...fields('rate_id content date user_nick sku append_content', text), photos: strings,
      append_photos: strings, days_after_confirm: number,
    })),
    ...fields('total current_page max_page fetched_count', count), total_fuzzy: text, max_page_known: flag,
    stop_reason: z.enum(['limit', 'end', 'empty_page', 'out_of_range', 'page_error', 'repeated_page']),
  }),
  tb_item_qa: z.strictObject({
    questions: z.array(z.strictObject({
      ...fields('question_id question question_date', text), answer_count: count,
      answers: z.array(z.strictObject(fields('answer_id content user_nick user_logo sku publish_time', text))),
      answer_coverage: z.enum(['preview', 'complete', 'partial', 'unavailable']), answer_next_page: count.nullable(),
    })),
    total: count, fetched_count: count, has_next: flag,
    stop_reason: z.enum(['limit', 'end', 'empty_page', 'page_error', 'repeated_page', 'time_limit']),
  }),
  get_wxt_overview: z.strictObject({
    meta: wxtMeta.extend({ byScene: z.record(text, z.looseObject({ fetchedAt: text, empty: flag.optional() })) }),
    scenes: z.record(text, z.looseObject({ scene_name: text, ...wxtMetrics })),
  }),
  get_wxt_plans: z.strictObject({
    meta: wxtMeta.extend({
      byScene: z.record(text, z.looseObject({ totalCount: count, fetchedCount: count })),
      columns: z.array(z.looseObject({ name: text, type: text, desc: text })), loadSnippet: text,
    }),
    rows: z.array(wxtPlan),
  }),
  wxt_get_account: z.strictObject({ account_id: text, account_name: text, member_id: text.nullable() }),
  wxt_list_campaign_page: z.looseObject({
    tab_id: text, account_id: text, member_id: text.nullable(), scene: wxtScene,
    start_date: text, end_date: text, mode: z.enum(['realtime', 'settled']), attribution_window_days: count,
    attribution_model: text, statuses: strings, offset: count, total_count: count.nullable(), next_offset: count.nullable(),
    rows: z.array(wxtPlan.extend({
      online_status: number.nullable(), metrics: z.looseObject(fields(Object.keys(wxtMetrics).join(' '), number.nullable())),
      adgroups: z.array(z.looseObject(fields('id name material_id material_name', text.nullable()))),
    })),
  }),
  dmp_boom_list_shop_categories: z.array(z.looseObject({ cate1Id: scalar, cate1Name: text })).nullable(),
  dmp_boom_list_shop_items: z.looseObject({
    list: z.array(itemCard), pager: z.looseObject({ total: count, page: count.optional(), currentPage: count.optional() }),
  }),
  dmp_boom_get_item_info: itemCard,
  dmp_boom_get_item_labels: labels,
  dmp_boom_get_latest_date: latestDate,
  dmp_boom_list_success_items: z.looseObject({
    list: z.array(z.looseObject({ itemId: optionalScalar, itemTitle: text.nullish() })),
    pager: z.looseObject({ total: count, currentPage: count.optional() }),
  }),
  dmp_boom_compare_key_metrics: z.looseObject({ my: z.record(text, scalar.nullable()), comp: z.record(text, scalar.nullable()) }),
  dmp_boom_compare_promo_scene: reportTable,
  dmp_boom_compare_crowd: reportTable,
  dmp_boom_get_promo_scene_detail: reportTable,
  dmp_insight_get_benchmark_list: benchmarks,
  dmp_insight_get_asset_overview: assetOverview,
  dmp_insight_get_grow_diagnose: z.looseObject({ tips: text.nullable() }).nullable(),
  dmp_insight_get_strategy_diagnose: z.looseObject({
    result: z.array(z.looseObject({ deliverId: optionalScalar, moduleId: optionalScalar, strategyCenterId: optionalScalar })).nullable(),
  }).nullable(),
  dmp_insight_get_asset_flow_analysis: z.looseObject({
    ...fields('competeDiagnose flowOverview benchmarkFlowOverview inflowTransferChannel benchmarkInflowTransferChannel deepenTransferChannel benchmarkDeepenTransferChannel outflowTransferChannel benchmarkOutflowTransferChannel transferChannel benchmarkTransferChannel peerInflow peerOutflow', reportOrError),
    channelContribution: z.union([channelContribution, z.looseObject({ error: text, code: text.optional() })]),
  }),
  dmp_insight_get_asset_flow_diagnose: dmpAssetFlowDiagnoseText,
  dmp_insight_get_asset_flow_overview: dmpAssetFlowOverviewText,
  dmp_insight_get_context: z.looseObject({
    endDate: text, benchmarkId: scalar, itemInfo: itemCard, benchmarkList: benchmarks, assetOverview,
  }),
  dmp_insight_get_item_info: itemCard,
  dmp_insight_get_labels: labels,
  dmp_insight_get_traffic_analysis: z.looseObject({
    indicators: reportRowsOrError(z.looseObject({ key: text, name: text, valueType: optionalScalar })),
    trend: reportOrError,
    channel: reportRowsOrError(z.looseObject({ channelName: text, indicators: z.array(jsonObject).nullish() })),
  }),
  dmp_insight_get_channel_analysis: z.looseObject({
    ...fields('distribution distributionAd distributionBrandAd', reportOrError),
    memberValueDiff: reportRowsOrError(z.looseObject({ product: text })),
  }),
  dmp_insight_get_crowd_analysis: z.looseObject({
    ...fields('portraitLatestDay featureLatestDay', latestDate),
    ...fields('portraitChannels compareChannels coverage feature', reportOrError),
    crowd: z.union([z.looseObject({ selectTagOptionSet: jsonObject }), reportOrError]),
  }),
  dmp_insight_get_keyword_analysis: z.looseObject({
    dateRange: dates.nullable(), ...fields('deliveredKeywords undeliveredKeywords deliveredItems', reportOrError),
    overview: z.union([z.looseObject({ wordCnt: scalar }), z.looseObject({ charge: scalar }), reportOrError]),
  }),
  ...dmpInsightStandaloneTextSchemas,
  dmp_insight_list_peer_transfers: z.looseObject({
    item_id: text, direction: z.enum(['inflow', 'outflow']), benchmark_id: scalar, end_date: text,
    period: count, page: count, page_size: count, next_page: count.nullable(),
    rows: z.array(z.looseObject({
      ...fields('item_id subject_id title shop_name', text.nullable()), transfer_value: scalar.nullable(), rank: number.nullable(),
    })),
  }),
};

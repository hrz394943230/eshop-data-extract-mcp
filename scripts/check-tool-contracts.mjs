import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { z } from 'zod';
import { merchantPlatformIds, merchantPlatforms } from '../dist/cdp/merchant-platforms.js';
import { textOutputSchemas } from './text-tool-contracts.mjs';
import { projectOutput } from '../dist/business-server.js';
import { starNativeInputs } from '../dist/cdp/taobao-star-native.js';

const root = new URL('../', import.meta.url);
const removedCurrentPageTools = new Set(JSON.parse(await readFile(new URL('scripts/removed-current-page-tools.json', root), 'utf8')));
const consolidatedTools = new Set(['get_wxt_overview', 'get_wxt_plans', 'wxt_compare_scene_summary', 'dmp_boom_get_item_info', 'dmp_boom_get_item_labels', 'dmp_insight_get_new_product_profile', 'dmp_insight_get_traffic_trend', 'dmp_insight_get_channel_analysis']);
const restoredDatabankTools = ['taobao_databank_get_consumer_assets', 'taobao_databank_get_consumer_asset_trend', 'taobao_databank_list_category_assets', 'taobao_databank_get_category_asset_detail', 'taobao_databank_get_category_consumer_overlap', 'taobao_databank_get_opportunity_audiences', 'taobao_databank_list_industry_rankings', 'taobao_databank_get_journey_trend', 'taobao_databank_get_asset_flow_cohorts', 'taobao_databank_get_asset_flow_transitions', 'taobao_databank_list_campaign_crowds', 'taobao_databank_get_marketing_crowd_availability', 'taobao_databank_get_campaign_crowd_source', 'taobao_databank_list_campaign_calendar', 'taobao_databank_list_commodity_report_items', 'taobao_databank_get_item_set_rules'];
const restoredStarTools = ['taobao_star_get_order_effect', 'taobao_star_list_order_effect_details', 'taobao_star_list_order_content_links', 'taobao_star_list_order_feed_products', 'taobao_star_list_order_talents', 'taobao_star_list_order_creator_info', 'taobao_star_list_order_search_words', 'taobao_star_list_order_top_items', 'taobao_star_get_order_conversion', 'taobao_star_get_order_goods_conversion', 'taobao_star_list_order_shop_top_items', 'taobao_star_get_order_crowd_funnel', 'taobao_star_get_order_crowd_search', 'taobao_star_get_order_crowd_portrait'];
const contracts = [
  [new RegExp(`^(?:${restoredDatabankTools.join('|')})$`), 'databank-native.md'],
  [new RegExp(`^(?:${restoredStarTools.join('|')})$`), 'taobao-star-native.md'],
  [/^(?:login|check_login_status|tb_search|xhs_read_current_note(?:_comments)?)$/, 'cdp-first-batch.md'],
  [/^tb_/, 'taobao-consumer.md'],
  [/^(?:get_)?wxt_/, 'wxt.md'],
  [/^dmp_/, 'dmp-cdp.md'],
  [/^jd_jzt_(?:get_(?:account_context|spend_overview)|read_kuaiche_(?:account|plan|unit|creative|keyword|crowd|product_targeting|traffic_package|store)_report)$/, 'merchant-current-report.md'],
  [/^jd_jzt_list_kuaiche_attributed_orders$/, 'merchant-current-report.md'],
  [/^jd_jzt_(?:get_store_promotion_(?:overview|trend)|list_store_promotion_details)$/, 'merchant-current-report.md'],
  [/^jd_jzt_(?:list_consumption_records|get_consumption_record_detail)$/, 'merchant-current-report.md'],
  [/^jd_jzt_(?:read_swa_(?:account|single|new_product|whole_shop)_report|list_swa_attributed_orders)$/, 'merchant-current-report.md'],
  [/^jd_jzt_(?:read_offsite_account_report|list_offsite_attributed_orders)$/, 'merchant-current-report.md'],
  [/^jd_shangzhi_(?:get_(?:account_context|(?:traffic|trade|promotion)_(?:overview|trend)|source_trend|source_detail_context)|list_(?:source_channels|traffic_sources|source_detail|source_products|promotions))$/, 'merchant-current-report.md'],
  [/^jd_shop_(?:get_account_context|read_current_products|read_current_orders)$/, 'merchant-current-report.md'],
  [/^douyin_shop_list_(?:sku_inventory|after_sales)$/, 'merchant-current-report.md'],
  [/^pdd_ads_(?:get_account_context|get_goods_promotion_overview|list_goods_promotion_units|get_goods_promotion_detail|list_daily_account_flows|list_monthly_account_bills)$/, 'merchant-current-report.md'],
  [/^pdd_ads_(?:get_live_promotion_(?:overview|settings|performance|diagnosis)|list_live_promotions|list_live_promotion_(?:units|sessions|detail_sessions|operation_logs))$/, 'merchant-current-report.md'],
  [/^pdd_shop_(?:get_account_context|read_current_orders|query_orders|read_current_order_receipt|read_current_after_sales|read_current_after_sale_detail|read_current_products|read_current_product_skus|read_current_customer_service|read_current_traffic)$/, 'merchant-current-report.md'],
  [/^taobao_star_(?:list_orders|read_current_order_effect|list_current_order_effect_details|list_current_order_content_links|list_current_order_feed_products|list_current_order_talents|list_current_order_creator_info|list_current_order_search_words|list_current_order_top_items|read_current_order_conversion|read_current_order_goods_conversion|read_current_order_crowd_funnel|read_current_order_crowd_search|read_current_order_crowd_portrait)$/, 'merchant-current-report.md'],
  [/^sycm_|^douyin_compass_|^douyin_shop_(?:get|list)_customer_service_|^douyin_qianchuan_(?:list_(?:roi2_)?material|list_roi2_(?:products|product_|live_|current_live_sessions)|get_roi2_(?:live_|product_detail_)|get_promotion_|list_promotion_)|^xhs_lingxi_(?:get_(?:search_context|related_search_words|demand_attributes)|list_search_words)$|^xhs_pgy_(?:get_(?:keyword_heat|note_interactions)|list_notes)$|^merchant_(?:platform|group)_login$|_read_current_report$|^taobao_databank_|^taobao_affiliate_merchant_read_current_(?:account_detail|settled_orders|refund_orders)$/, 'merchant-current-report.md'],
];
const structuredTools = new Set([
  'xhs_read_current_note', 'xhs_read_current_note_comments',
  'xhs_lingxi_get_search_context', 'xhs_lingxi_get_related_search_words', 'xhs_lingxi_list_search_words', 'xhs_lingxi_get_demand_attributes',
  'xhs_pgy_get_keyword_heat', 'xhs_pgy_list_notes', 'xhs_pgy_get_note_interactions',
  'jd_jzt_get_account_context', 'jd_jzt_get_spend_overview', 'jd_jzt_list_consumption_records', 'jd_jzt_get_consumption_record_detail',
  'jd_jzt_read_kuaiche_account_report', 'jd_jzt_read_kuaiche_plan_report', 'jd_jzt_read_kuaiche_unit_report',
  'jd_jzt_read_kuaiche_creative_report', 'jd_jzt_read_kuaiche_keyword_report',
  'jd_jzt_read_kuaiche_crowd_report', 'jd_jzt_read_kuaiche_product_targeting_report', 'jd_jzt_read_kuaiche_traffic_package_report',
  'jd_jzt_read_kuaiche_store_report',
  'jd_jzt_list_kuaiche_attributed_orders',
  'jd_jzt_get_store_promotion_overview', 'jd_jzt_get_store_promotion_trend', 'jd_jzt_list_store_promotion_details',
  'jd_jzt_read_swa_account_report', 'jd_jzt_read_swa_single_report', 'jd_jzt_read_swa_new_product_report',
  'jd_jzt_read_swa_whole_shop_report', 'jd_jzt_list_swa_attributed_orders',
  'jd_jzt_read_offsite_account_report', 'jd_jzt_list_offsite_attributed_orders',
  'jd_shangzhi_get_account_context', 'jd_shangzhi_get_traffic_overview', 'jd_shangzhi_get_traffic_trend',
  'jd_shangzhi_list_source_channels', 'jd_shangzhi_list_traffic_sources', 'jd_shangzhi_get_source_trend',
  'jd_shangzhi_get_source_detail_context', 'jd_shangzhi_list_source_detail', 'jd_shangzhi_list_source_products',
  'jd_shangzhi_list_promotions', 'jd_shangzhi_get_promotion_overview', 'jd_shangzhi_get_promotion_trend',
  'jd_shangzhi_get_trade_overview', 'jd_shangzhi_get_trade_trend',
  'jd_shop_get_account_context', 'jd_shop_read_current_products', 'jd_shop_read_current_orders',
  'pdd_ads_get_account_context', 'pdd_ads_get_goods_promotion_overview', 'pdd_ads_list_goods_promotion_units',
  'pdd_ads_get_goods_promotion_detail', 'pdd_ads_list_daily_account_flows', 'pdd_ads_list_monthly_account_bills',
  'pdd_ads_get_live_promotion_overview', 'pdd_ads_list_live_promotion_units', 'pdd_ads_list_live_promotion_sessions', 'pdd_ads_list_live_promotions',
  'pdd_ads_get_live_promotion_settings',
  'pdd_ads_get_live_promotion_performance',
  'pdd_ads_list_live_promotion_detail_sessions',
  'pdd_ads_get_live_promotion_diagnosis',
  'pdd_ads_list_live_promotion_operation_logs',
  'pdd_shop_get_account_context', 'pdd_shop_read_current_orders', 'pdd_shop_read_current_after_sales',
  'pdd_shop_read_current_order_receipt', 'pdd_shop_read_current_after_sale_detail',
  'pdd_shop_read_current_products', 'pdd_shop_read_current_product_skus', 'pdd_shop_read_current_customer_service', 'pdd_shop_read_current_traffic',
  'douyin_compass_list_activities', 'douyin_compass_get_activity_overview', 'douyin_compass_read_current_product_ranking',
  'douyin_compass_get_shop_transactions', 'douyin_compass_get_product_traffic', 'douyin_compass_get_product_traffic_trend',
  'douyin_compass_get_product_traffic_source_funnel', 'douyin_compass_list_product_traffic_sources',
  'douyin_compass_get_product_traffic_loss', 'douyin_compass_list_product_traffic_loss_categories', 'douyin_compass_list_product_traffic_loss_products',
  'douyin_compass_list_product_traffic_conversion_filters', 'douyin_compass_list_product_traffic_conversions',
  'douyin_compass_list_products',
  'douyin_compass_get_product_details', 'douyin_compass_get_product_core_metrics', 'douyin_compass_list_product_sales_breakdown',
  'douyin_compass_get_product_sku_trend',
  'douyin_compass_list_current_live_rooms', 'douyin_compass_get_recent_live_room',
  'douyin_compass_list_live_authors', 'douyin_compass_get_live_overview_metrics', 'douyin_compass_get_live_overview_trend',
  'douyin_compass_list_live_room_reports', 'douyin_compass_get_live_account_distribution',
  'douyin_compass_list_short_videos',
  'douyin_shop_get_customer_service_overview', 'douyin_shop_get_customer_service_daily', 'douyin_shop_get_customer_service_hourly',
  'douyin_shop_list_customer_service_groups', 'douyin_shop_get_customer_service_staff_performance', 'douyin_shop_get_customer_service_group_performance',
  'douyin_shop_get_customer_service_performance_overview',
  'douyin_shop_list_sku_inventory',
  'douyin_shop_list_after_sales',
  'douyin_qianchuan_list_materials', 'douyin_qianchuan_list_material_related_plans', 'douyin_qianchuan_list_roi2_materials',
  'douyin_qianchuan_list_roi2_material_related_plans', 'douyin_qianchuan_list_roi2_material_related_products',
  'douyin_qianchuan_get_promotion_account_effect', 'douyin_qianchuan_list_promotion_product_plans',
  'douyin_qianchuan_list_promotion_product_plan_effects',
  'douyin_qianchuan_list_roi2_products', 'douyin_qianchuan_get_roi2_product_detail_overview',
  'douyin_qianchuan_list_roi2_product_anchors', 'douyin_qianchuan_list_roi2_product_detail_breakdown',
  'douyin_qianchuan_list_roi2_live_anchors', 'douyin_qianchuan_list_roi2_live_sessions',
  'douyin_qianchuan_list_roi2_current_live_sessions',
  'douyin_qianchuan_get_roi2_live_core', 'douyin_qianchuan_get_roi2_live_core_trend',
  'douyin_qianchuan_get_roi2_live_funnel',
  'tb_search_current_page', 'wxt_list_marketing_scenes', 'wxt_get_scene_summary', 'wxt_compare_scene_summary',
  'wxt_get_campaign_detail', 'wxt_get_campaign_adgroups', 'wxt_list_operation_logs', 'wxt_get_crowd_bindings', 'wxt_list_creative_page',
  'wxt_list_keyword_page', 'wxt_list_crowd_report_page', 'wxt_list_adgroup_report_page', 'wxt_get_adgroup_detail',
  'wxt_list_negative_keywords', 'wxt_get_keyword_hourly_report',
  'wxt_list_campaign_trend_topics', 'wxt_list_campaign_trend_keywords',
  'wxt_list_potential_keywords', 'wxt_list_custom_creative_materials', 'wxt_get_personalized_creative_summary',
  'wxt_get_creative_material_content', 'wxt_get_creative_material_interest_words',
  'wxt_list_campaign_group_report_page',
  'dmp_insight_compare_asset_flow', 'dmp_insight_compare_asset_transfer_channels',
  'dmp_insight_get_new_product_profile', 'dmp_insight_get_traffic_chart', 'dmp_insight_get_related_audience', 'dmp_get_shop_overview',
  'dmp_get_new_product_monitor_overview', 'dmp_list_new_product_monitor_categories', 'dmp_list_new_product_growth_insights',
  'dmp_get_new_product_growth_trend',
  'dmp_list_shop_channel_audience_categories', 'dmp_get_shop_channel_audience_overview',
  'dmp_list_shop_channel_audience_distribution', 'dmp_get_shop_channel_audience_funnel',
  'dmp_list_shop_leaf_categories',
  'dmp_get_leaf_category_overview', 'dmp_get_leaf_category_growth_stages', 'dmp_get_leaf_category_price_band_trend',
  'dmp_get_leaf_category_channel_analysis',
  'dmp_list_leaf_category_audience_filters', 'dmp_get_leaf_category_audience_profile',
  'dmp_compare_leaf_category_audience_profile',
  'dmp_get_market_report_context', 'dmp_get_market_opportunity_overview', 'dmp_list_market_rankings',
  'dmp_get_market_item_growth', 'dmp_get_market_crowd_growth',
  'dmp_list_market_track_opportunities', 'dmp_list_market_crowd_opportunities',
  'dmp_get_market_track_opportunity_detail', 'dmp_get_market_crowd_opportunity_detail',
  'dmp_list_market_track_opportunity_ranks', 'dmp_list_market_crowd_opportunity_ranks',
  'dmp_list_shop_spus', 'dmp_list_benchmark_pools', 'dmp_get_spu_asset_flow_context', 'dmp_get_spu_asset_flow_overview',
  'dmp_get_spu_asset_transfer_channels', 'dmp_list_spu_peer_asset_transfers',
  'dmp_get_spu_asset_distribution', 'dmp_list_spu_items',
  'dmp_get_spu_asset_trend', 'dmp_get_spu_active_touchpoints',
  'dmp_get_spu_audience_profile', 'dmp_compare_spu_audience_profiles',
  'dmp_get_spu_audience_opportunity',
  'sycm_read_current_shop_overview', 'sycm_read_current_traffic_sources', 'sycm_read_current_product_ranking',
  'sycm_get_shop_daily_trend', 'sycm_get_shop_realtime_overview', 'sycm_get_shop_period_overview',
  'sycm_get_shop_traffic_sources', 'sycm_get_shop_product_ranking',
  'sycm_list_market_categories', 'sycm_get_market_category_overview',
  'sycm_get_shop_daily_core_metrics', 'sycm_get_shop_promotion_overview', 'sycm_list_shop_traffic_search_words',
  'sycm_get_product_overview', 'sycm_get_product_daily_trend', 'sycm_list_product_skus', 'sycm_get_product_traffic_sources',
  'sycm_list_market_item_rankings', 'sycm_list_market_shop_rankings', 'sycm_list_market_search_words', 'sycm_list_market_price_segments',
  'sycm_list_market_price_bands', 'sycm_list_market_price_band_items', 'sycm_list_market_category_attributes',
  'sycm_list_market_attribute_values', 'sycm_list_market_attribute_value_items',
  'sycm_list_monitored_market_shops', 'sycm_list_monitored_shop_performance', 'sycm_compare_monitored_shop_metrics',
  'sycm_compare_monitored_shop_daily_trend', 'sycm_list_monitored_shop_top_items', 'sycm_get_monitored_shop_activity',
  'sycm_list_competitor_loss_items', 'sycm_get_competitor_loss_targets',
  'sycm_get_shop_profile', 'sycm_get_shop_daily_peer_benchmarks', 'sycm_get_shop_peer_daily_trend',
  'taobao_affiliate_merchant_read_current_account_detail', 'taobao_affiliate_merchant_read_current_settled_orders',
  'taobao_affiliate_merchant_read_current_refund_orders',
  'taobao_databank_list_brands', 'taobao_databank_read_current_consumer_assets', 'taobao_databank_read_current_consumer_asset_trend',
  'taobao_databank_read_current_consumer_value_kline',
  'taobao_databank_read_current_category_assets', 'taobao_databank_read_current_category_asset_detail',
  'taobao_databank_read_current_category_asset_volumes', 'taobao_databank_read_current_category_consumer_overlap',
  'taobao_databank_read_current_opportunity_audiences', 'taobao_databank_read_current_industry_ranking',
  'taobao_databank_read_current_value_forecast_context', 'taobao_databank_read_current_journey_trend',
  'taobao_databank_read_current_asset_flow_cohorts', 'taobao_databank_read_current_asset_flow_transitions',
  'taobao_databank_read_current_campaign_crowds',
  'taobao_databank_read_current_marketing_crowd_insight',
  'taobao_databank_read_current_campaign_crowd_source',
  'taobao_databank_read_current_live_video_report',
  'taobao_databank_read_current_campaign_calendar',
  'taobao_databank_read_current_campaign_report',
  'taobao_databank_list_purchased_member_reports', 'taobao_databank_read_current_purchased_member_report',
  'taobao_databank_list_current_video_content_reports', 'taobao_databank_read_current_video_content_report',
  'taobao_databank_list_current_live_content_reports', 'taobao_databank_read_current_live_content_report',
  'taobao_databank_list_commodity_analysis_reports', 'taobao_databank_read_current_commodity_analysis_report',
  'taobao_databank_list_current_commodity_report_items',
  'taobao_databank_list_item_sets', 'taobao_databank_read_current_item_set_rules',
  'taobao_databank_read_current_score_balance', 'taobao_databank_list_current_score_income',
  'taobao_databank_read_current_tag_expiration',
  'taobao_star_list_orders', 'taobao_star_read_current_order_effect', 'taobao_star_list_current_order_effect_details',
  'taobao_star_list_current_order_content_links',
  'taobao_star_list_current_order_feed_products',
  'taobao_star_list_current_order_talents',
  'taobao_star_list_current_order_creator_info',
  'taobao_star_list_current_order_search_words',
  'taobao_star_list_current_order_top_items',
  'taobao_star_read_current_order_conversion',
  'taobao_star_read_current_order_goods_conversion',
  'taobao_star_read_current_order_crowd_funnel',
  'taobao_star_read_current_order_crowd_search',
  'taobao_star_read_current_order_crowd_portrait',
  ...merchantPlatformIds.filter(platform => merchantPlatforms[platform].reportTitles.length).map(platform => `${platform}_read_current_report`),
]);
// These implementations are retained for acceptance but must not be publicly registered.
const hiddenTool = /^(?:jd_|pdd_|xhs_)/;
for (const name of structuredTools) if (hiddenTool.test(name) || removedCurrentPageTools.has(name) || consolidatedTools.has(name)) structuredTools.delete(name);
for (const name of [...restoredDatabankTools, ...restoredStarTools, 'wxt_list_campaign_page']) structuredTools.add(name);
const sessionTools = ['login', 'check_login_status'];
// Report tool names from the CDP migration baseline (0cbc3e5).
// Authentication names were deliberately replaced by login/check_login_status.
const legacyTools = [
  'run_python_on_data',
  'tb_search', 'tb_item_detail', 'tb_item_reviews', 'tb_item_qa',
  'get_wxt_overview', 'get_wxt_plans',
  'dmp_boom_list_shop_categories', 'dmp_boom_list_shop_items', 'dmp_boom_get_item_info',
  'dmp_boom_get_item_labels', 'dmp_boom_get_latest_date', 'dmp_boom_list_success_items',
  'dmp_boom_compare_key_metrics', 'dmp_boom_compare_promo_scene', 'dmp_boom_compare_crowd', 'dmp_boom_get_promo_scene_detail',
  'dmp_insight_get_benchmark_list', 'dmp_insight_get_asset_overview', 'dmp_insight_get_grow_diagnose',
  'dmp_insight_get_strategy_diagnose', 'dmp_insight_get_asset_flow_analysis', 'dmp_insight_get_context',
  'dmp_insight_get_item_info', 'dmp_insight_get_labels', 'dmp_insight_get_traffic_analysis',
  'dmp_insight_get_channel_analysis', 'dmp_insight_get_crowd_analysis', 'dmp_insight_get_keyword_analysis',
];

async function listTools() {
  const client = new Client({ name: 'eshop-tool-contract-check', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('dist/index.js', root))],
      cwd: fileURLToPath(root),
      stderr: 'inherit',
    }));
    const tools = new Map();
    const cursors = new Set();
    let cursor;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      for (const tool of page.tools) {
        if (tools.has(tool.name)) throw new Error(`Duplicate MCP tool: ${tool.name}`);
        tools.set(tool.name, tool);
      }
      cursor = page.nextCursor;
      if (cursor) {
        if (cursors.has(cursor)) throw new Error('MCP tool listing returned a repeated cursor');
        cursors.add(cursor);
      }
    } while (cursor);
    return [...tools.values()].sort((left, right) => left.name.localeCompare(right.name));
  } finally {
    await client.close();
  }
}

function checkObjectSchema(schema, label, issues) {
  if (schema?.type !== 'object') {
    issues.push(`${label} must be an object schema`);
    return;
  }
  for (const field of schema.required ?? []) {
    if (!Object.hasOwn(schema.properties ?? {}, field)) issues.push(`${label} requires undeclared field ${field}`);
  }
}

function checkBrowserHandles(schema, label, issues) {
  if (!schema || typeof schema !== 'object') return;
  for (const name of Object.keys(schema.properties ?? {})) {
    if (/^(?:tab_ids?|tabId|targetId|target_id|browser_id|browserId|window_id|windowId|cdp_port|cdp_endpoint|browser_port)$/.test(name)) issues.push(`${label} exposes browser handle ${name}`);
  }
  for (const child of Object.values(schema)) {
    if (Array.isArray(child)) child.forEach(value => checkBrowserHandles(value, label, issues));
    else checkBrowserHandles(child, label, issues);
  }
}

const requiredFieldExamples = {
  date: '2026-10-02', year: 2026, cycle: 'ONCE',
  dimension: 'content', owner_type: 'all', days: 30, media: ['red_book'], target: '种草人群', tag_ids: ['gender'],
  attribute_ids: ['8'], category_codes: ['101'], channel_id: 'offsite-video',
  code: 'print("sample")', comp_item_id: '456', end_date: '2026-10-02',
  keyword: '帆布包', note_id: '672db98a1234aa110022bb33', parent_channel_id: 'outside',
  record_id: '202610020001', shop_name: '示例店', shop_names: ['示例店'],
  source_path: ['2'], start_date: '2026-10-01', value_ids: '71',
};

function minimalRequest(schema, name) {
  const request = Object.fromEntries((schema.required ?? []).map(field => {
    const property = schema.properties?.[field];
    const value = requiredFieldExamples[field] ?? property?.enum?.[0] ?? (field.endsWith('_id') ? '123' : undefined);
    return [field, value];
  }));
  // The default portrait view has conditional fields validated by Zod superRefine.
  if (name === 'taobao_star_get_order_crowd_portrait') Object.assign(request, { days: 30, media: ['red_book'] });
  return request;
}

function documentedNames(markdown) {
  return new Set(markdown.match(/\blogin\b|[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g) ?? []);
}

function readDocumentExamples(markdown, names) {
  const examples = [];
  for (const section of markdown.split(/(?=^#{2,6}\s)/m)) {
    const sectionNames = documentedNames(section);
    const blocks = section.matchAll(/```json\s*\n([\s\S]*?)\n```/g);
    for (const [, source] of [...blocks, ...section.matchAll(/`(\{[^\r\n]*?\})`/g)]) {
      let value;
      try { value = JSON.parse(source); } catch { continue; }
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const keyed = Object.entries(value).filter(([name, sample]) => names.has(name) && sample && typeof sample === 'object');
      if (keyed.length) examples.push(...keyed.map(([name, value]) => ({ name, value })));
      else examples.push({ sectionNames, value });
    }
  }
  return examples;
}

const [tools, docs] = await Promise.all([
  listTools(),
  Promise.all([...new Set(contracts.map(([, filename]) => filename))].map(async filename => {
    const document = `docs/tool-contracts/${filename}`;
    const markdown = await readFile(new URL(document, root), 'utf8');
    return [filename, markdown];
  })).then(entries => new Map(entries)),
]);

const issues = [];
if (!tools.length) issues.push('MCP tool registry is empty');
const registeredNames = new Set(tools.map(tool => tool.name));
for (const removed of [...removedCurrentPageTools, ...consolidatedTools, 'browser_list_tabs', 'browser_read_page', 'alimama_login', 'tb_login', 'merchant_platform_login', 'merchant_group_login', 'check_cookie_status']) {
  if (registeredNames.has(removed)) issues.push(`Removed tool is still registered: ${removed}`);
}
for (const tool of tools) {
  if (hiddenTool.test(tool.name)) issues.push(`Unverified platform tool exposed: ${tool.name}`);
}
for (const name of sessionTools) {
  const schema = tools.find(tool => tool.name === name)?.inputSchema;
  for (const id of ['jd', 'pdd', 'xiaohongshu', 'jd_shop', 'pdd_shop', 'xhs_pgy']) {
    if (JSON.stringify(schema).includes(JSON.stringify(id))) issues.push(`${name} exposes ${id}`);
  }
}
const validator = new AjvJsonSchemaValidator();
const emptyExampleStatuses = new Set(['empty', 'unavailable', 'unrecognized', 'permission_denied', 'not_found', 'unsupported', 'not_listed']);
const documents = new Map([...docs].map(([filename, markdown]) => [filename, {
  names: documentedNames(markdown),
  examples: readDocumentExamples(markdown, registeredNames),
}]));
const wxtTextTools = ['wxt_get_account'];
const dmpTextTools = [
  'dmp_insight_get_asset_flow_diagnose', 'dmp_insight_get_asset_flow_overview', 'dmp_insight_get_asset_transfer_channels',
  'dmp_insight_get_asset_channel_contribution', 'dmp_insight_get_traffic_indicators', 'dmp_insight_get_traffic_trend',
  'dmp_insight_get_traffic_channels', 'dmp_insight_get_channel_distribution', 'dmp_insight_get_member_value_difference',
  'dmp_insight_get_audience_report', 'dmp_insight_get_keyword_overview', 'dmp_insight_get_keyword_report_page',
  'dmp_insight_list_peer_transfers', 'dmp_insight_list_promoted_items',
];
for (const name of new Set([...structuredTools, ...sessionTools, ...legacyTools, ...wxtTextTools, ...dmpTextTools])) {
  if (!consolidatedTools.has(name) && !registeredNames.has(name)) issues.push(`${name} is missing from the MCP registry`);
}
const catalog = tools.map(tool => {
  const { name, inputSchema, outputSchema } = tool;
  checkObjectSchema(inputSchema, `${name} input`, issues);
  checkBrowserHandles(inputSchema, `${name} input`, issues);
  checkBrowserHandles(outputSchema, `${name} output`, issues);
  const request = minimalRequest(inputSchema, name);
  const starKind = name.replace(/^taobao_star_(?:get|list)_order_/, '');
  if (Object.hasOwn(starNativeInputs, starKind) && !starNativeInputs[starKind].safeParse(request).success) {
    issues.push(`${name} minimum input fails its runtime business validation`);
  }
  const checked = validator.getValidator(inputSchema)(request);
  if (!checked.valid) issues.push(`${name} has no valid minimum input example: ${checked.errorMessage}`);
  if (outputSchema) checkObjectSchema(outputSchema, `${name} output`, issues);
  else if (structuredTools.has(name) || name.endsWith('_read_current_report')) {
    issues.push(`${name} must register a structured output schema`);
  }
  const filename = contracts.find(([pattern]) => pattern.test(name))?.[1];
  const documentation = filename ? `docs/tool-contracts/${filename}` : null;
  const document = documents.get(filename);
  if (documentation && !document.names.has(name)) issues.push(`${name} is missing from ${documentation}`);
  if (!documentation && name !== 'run_python_on_data') issues.push(`${name} has no assigned contract document`);
  const namedExamples = document?.examples.filter(example => example.name === name) ?? [];
  const textOutput = Object.hasOwn(textOutputSchemas, name) ? textOutputSchemas[name] : undefined;
  const textOutputSchema = textOutput && !outputSchema ? z.toJSONSchema(projectOutput(textOutput)) : undefined;
  checkBrowserHandles(textOutputSchema, `${name} JSON text output`, issues);
  if (outputSchema && document) {
    const validate = validator.getValidator(outputSchema);
    const reportPlatform = name.match(/^(.*)_read_current_report$/)?.[1];
    const candidates = namedExamples.length ? namedExamples : document.examples.filter(example => example.sectionNames?.has(name));
    if (!candidates.some(({ value }) => !emptyExampleStatuses.has(value.status) &&
      (!reportPlatform || value.platform === reportPlatform) && validate(value).valid)) {
      issues.push(`${name} has no successful output example in ${documentation} accepted by its registered schema`);
    }
  } else if (document) {
    if (!textOutput || !namedExamples.length) issues.push(`${name} needs a JSON text output schema and a named example in ${documentation}`);
    if (textOutputSchema) {
      const validate = validator.getValidator(textOutputSchema);
      for (const { value } of namedExamples) {
        const sample = validate(value);
        if (!sample.valid) issues.push(`${name} JSON text example does not match its contract: ${sample.errorMessage}`);
      }
    }
  }
  return { name, documentation, minimalRequest: request, inputSchema, outputSchema: outputSchema ?? null,
    ...(textOutputSchema && { textOutputSchema, outputExample: namedExamples[0]?.value }) };
});

if (issues.length) {
  for (const issue of issues) process.stderr.write(`${issue}\n`);
  process.exitCode = 1;
} else if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(catalog, null, 2)}\n`);
} else {
  const documented = catalog.filter(tool => tool.documentation).length;
  const structured = catalog.filter(tool => tool.outputSchema).length;
  const text = catalog.filter(tool => tool.outputExample !== undefined).length;
  process.stdout.write(`${catalog.length} registered tools and validated minimum requests, ${documented} mapped to extraction contracts, ` +
    `${structured} structured and ${text} JSON text output schemas with validated examples.\n`);
}

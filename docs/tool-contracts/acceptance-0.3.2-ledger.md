# 0.3.2 淘系 176 工具验收台账

> 账号：高权限商家账号（脱敏）；独立买家账号（脱敏）
>
> 证据目录：`/tmp/eshop-accept/results-local`（每个工具取最近一次真实 MCP 调用）
>
> 生成时间：2026-12-10；判定口径见 [acceptance-0.3.2-change-list.md](acceptance-0.3.2-change-list.md#5-判定状态定义逐工具记录用)。

## 1. 汇总

| 状态 | 数量 |
|---|---:|
| `VERIFIED_DATA` | 99 |
| `VERIFIED_EMPTY` | 12 |
| `PERMISSION_DENIED` | 21 |
| `RISK_BLOCKED` | 17 |
| `NOT_RUN` | 27 |
| `FAILED` | 0 |
| **合计** | **176** |

公共工具已计入上表：`login`、`check_login_status` 用真实账号验证，计入 `VERIFIED_DATA`；`run_python_on_data` 因未配置 `E2B_API_KEY` 记 `NOT_RUN`。

## 买家端 `tb_*`（4）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `tb_item_detail` | `VERIFIED_DATA` | `tb-detail-transition-1.json` | 真实数据复测通过 |
| `tb_item_qa` | `VERIFIED_DATA` | `tb-qa-cleanup-1.json` | 真实数据复测通过 |
| `tb_item_reviews` | `VERIFIED_DATA` | `tb-reviews-cleanup-1.json` | 真实数据复测通过 |
| `tb_search` | `VERIFIED_DATA` | `tb5-search-p2.json` | 买家真实登录；`灯具` 第 1 页 2.33s / 第 2 页 2.04s，各 10 条且商品不同，无滑块 |

## 生意参谋 `sycm_*`（34）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `sycm_compare_monitored_shop_daily_trend` | `VERIFIED_DATA` | `hp-sycm-31.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_compare_monitored_shop_metrics` | `VERIFIED_DATA` | `hp-sycm-30.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_get_competitor_loss_targets` | `RISK_BLOCKED` | `hp-sycm-15.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2503ms 返回 |
| `sycm_get_market_category_overview` | `RISK_BLOCKED` | `hp-sycm-16.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2158ms 返回 |
| `sycm_get_monitored_shop_activity` | `VERIFIED_DATA` | `hp-sycm-33.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_get_product_daily_trend` | `RISK_BLOCKED` | `hp-sycm-18.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2235ms 返回 |
| `sycm_get_product_overview` | `RISK_BLOCKED` | `hp-sycm-17.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1965ms 返回 |
| `sycm_get_product_traffic_sources` | `RISK_BLOCKED` | `hp-sycm-20.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2223ms 返回 |
| `sycm_get_shop_daily_core_metrics` | `RISK_BLOCKED` | `hp-sycm-07.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1838ms 返回 |
| `sycm_get_shop_daily_peer_benchmarks` | `RISK_BLOCKED` | `hp-sycm-11.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1702ms 返回 |
| `sycm_get_shop_daily_trend` | `RISK_BLOCKED` | `sycm-retest-daily-trend-2.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2530ms 返回 |
| `sycm_get_shop_peer_daily_trend` | `RISK_BLOCKED` | `hp-sycm-12.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1496ms 返回 |
| `sycm_get_shop_period_overview` | `RISK_BLOCKED` | `hp-sycm-03.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2809ms 返回 |
| `sycm_get_shop_product_ranking` | `RISK_BLOCKED` | `hp-sycm-05.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1690ms 返回 |
| `sycm_get_shop_profile` | `VERIFIED_DATA` | `hp-sycm-10.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_get_shop_promotion_overview` | `RISK_BLOCKED` | `hp-sycm-08.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2317ms 返回 |
| `sycm_get_shop_realtime_overview` | `VERIFIED_DATA` | `sycm-realtime-after-deny-1.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_get_shop_traffic_sources` | `VERIFIED_DATA` | `hp-sycm-04.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_competitor_loss_items` | `VERIFIED_DATA` | `hp-sycm-34.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_attribute_value_items` | `VERIFIED_DATA` | `sycm-35-market-attr-items-b.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_attribute_values` | `VERIFIED_DATA` | `hp-sycm-28.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_categories` | `VERIFIED_DATA` | `hp-sycm-06.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_category_attributes` | `VERIFIED_DATA` | `hp-sycm-27.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_item_rankings` | `RISK_BLOCKED` | `hp-sycm-21.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），3144ms 返回 |
| `sycm_list_market_price_band_items` | `RISK_BLOCKED` | `hp-sycm-26.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2219ms 返回 |
| `sycm_list_market_price_bands` | `VERIFIED_DATA` | `hp-sycm-25.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_price_segments` | `RISK_BLOCKED` | `hp-sycm-24b.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2335ms 返回 |
| `sycm_list_market_search_words` | `VERIFIED_DATA` | `hp-sycm-23.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_market_shop_rankings` | `RISK_BLOCKED` | `hp-sycm-22.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），2891ms 返回 |
| `sycm_list_monitored_market_shops` | `VERIFIED_DATA` | `hp-sycm-13.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_monitored_shop_performance` | `VERIFIED_DATA` | `hp-sycm-14.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_monitored_shop_top_items` | `VERIFIED_DATA` | `hp-sycm-32.json` | 真实店铺数据，字段/日期/账号归属符合契约 |
| `sycm_list_product_skus` | `RISK_BLOCKED` | `hp-sycm-19.json` | 平台风控 deny（`PLATFORM_RISK_CONTROL`），1869ms 返回 |
| `sycm_list_shop_traffic_search_words` | `VERIFIED_DATA` | `hp-sycm-09.json` | 真实店铺数据，字段/日期/账号归属符合契约 |

## 万相台 `wxt_*`（23）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `wxt_get_account` | `VERIFIED_DATA` | `hp-wxt-acc-2.json` | 真实计划/素材数据复测通过 |
| `wxt_get_adgroup_detail` | `VERIFIED_DATA` | `hp4-wxt-adgroup-detail-s-1.json` | 真实计划/素材数据复测通过 |
| `wxt_get_campaign_adgroups` | `VERIFIED_DATA` | `hp-wxt-adgroups-2.json` | 真实计划/素材数据复测通过 |
| `wxt_get_campaign_detail` | `VERIFIED_DATA` | `hp3-wxt-detail-s-1.json` | 真实计划/素材数据复测通过 |
| `wxt_get_creative_material_content` | `VERIFIED_EMPTY` | `hp5-wxt-material-content-s-2.json` | 真实素材 ID 无内容数据 |
| `wxt_get_creative_material_interest_words` | `VERIFIED_EMPTY` | `hp5-wxt-material-words-s-2.json` | 真实素材 ID 无兴趣词数据 |
| `wxt_get_crowd_bindings` | `VERIFIED_DATA` | `hp2-wxt-crowd-1.json` | 真实计划/素材数据复测通过 |
| `wxt_get_keyword_hourly_report` | `VERIFIED_EMPTY` | `hp4-wxt-keyword-hourly-s-1.json` | 该计划关键词无分时报表数据 |
| `wxt_get_personalized_creative_summary` | `VERIFIED_EMPTY` | `hp5-wxt-personalized-display-1.json` | 平台明确返回 `not_supported`（个性化创意摘要） |
| `wxt_get_scene_summary` | `VERIFIED_DATA` | `hp-wxt-scene-summary-2.json` | 真实计划/素材数据复测通过 |
| `wxt_list_adgroup_report_page` | `VERIFIED_DATA` | `hp3-wxt-adgroup-report-s-1.json` | 真实计划/素材数据复测通过 |
| `wxt_list_campaign_group_report_page` | `VERIFIED_DATA` | `hp2-wxt-campaign-groups-1.json` | 真实计划/素材数据复测通过 |
| `wxt_list_campaign_page` | `VERIFIED_DATA` | `hp5-wxt-display-campaigns-1.json` | 真实计划/素材数据复测通过 |
| `wxt_list_campaign_trend_keywords` | `VERIFIED_EMPTY` | `hp3-wxt-trendkw-s-1.json` | 该计划无趋势关键词 |
| `wxt_list_campaign_trend_topics` | `VERIFIED_EMPTY` | `hp3-wxt-topics-s-1.json` | 该计划无趋势话题 |
| `wxt_list_creative_page` | `VERIFIED_DATA` | `hp3-wxt-creative-s-1.json` | 真实计划/素材数据复测通过 |
| `wxt_list_crowd_report_page` | `VERIFIED_EMPTY` | `hp3-wxt-crowd-report-s-1.json` | 该计划无人群报表数据 |
| `wxt_list_custom_creative_materials` | `VERIFIED_DATA` | `hp5-wxt-custom-materials-s-2.json` | 真实计划/素材数据复测通过 |
| `wxt_list_keyword_page` | `VERIFIED_DATA` | `hp3-wxt-keywords-s-1.json` | 真实计划/素材数据复测通过 |
| `wxt_list_marketing_scenes` | `VERIFIED_DATA` | `hp-wxt-scenes-2.json` | 真实计划/素材数据复测通过 |
| `wxt_list_negative_keywords` | `VERIFIED_EMPTY` | `hp3-wxt-negative-s-1.json` | 该计划无否定词 |
| `wxt_list_operation_logs` | `VERIFIED_EMPTY` | `hp3-wxt-logs-s-1.json` | 该计划无操作日志 |
| `wxt_list_potential_keywords` | `VERIFIED_DATA` | `hp3-wxt-potential-s-1.json` | 真实计划/素材数据复测通过 |

## 达摩盘 `dmp_*`（77）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `dmp_boom_compare_crowd` | `VERIFIED_DATA` | `hp-dmp-70.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_compare_key_metrics` | `PERMISSION_DENIED` | `hp-dmp-68.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `dmp_boom_compare_promo_scene` | `VERIFIED_DATA` | `hp-dmp-69.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_get_latest_date` | `VERIFIED_DATA` | `hp-dmp-21.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_get_promo_scene_detail` | `VERIFIED_DATA` | `hp-dmp-71.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_list_shop_categories` | `VERIFIED_DATA` | `dmp-boom-categories-projection.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_list_shop_items` | `VERIFIED_DATA` | `dmp-boom-items-projection.json` | 真实店铺数据复测，字段已投影 |
| `dmp_boom_list_success_items` | `VERIFIED_DATA` | `hp-dmp-67.json` | 真实店铺数据复测，字段已投影 |
| `dmp_compare_leaf_category_audience_profile` | `VERIFIED_DATA` | `hp-dmp-27.json` | 真实店铺数据复测，字段已投影 |
| `dmp_compare_spu_audience_profiles` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_leaf_category_audience_profile` | `VERIFIED_DATA` | `hp-dmp-26.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_leaf_category_channel_analysis` | `VERIFIED_DATA` | `hp-dmp-25.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_leaf_category_growth_stages` | `VERIFIED_DATA` | `hp-dmp-23.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_leaf_category_overview` | `VERIFIED_DATA` | `hp-dmp-22.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_leaf_category_price_band_trend` | `VERIFIED_DATA` | `hp-dmp-24.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_crowd_growth` | `VERIFIED_DATA` | `hp-dmp-14.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_crowd_opportunity_detail` | `VERIFIED_DATA` | `hp-dmp-30.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_item_growth` | `VERIFIED_DATA` | `hp-dmp-13.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_opportunity_overview` | `VERIFIED_DATA` | `hp-dmp-12.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_report_context` | `VERIFIED_DATA` | `hp-dmp-11.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_market_track_opportunity_detail` | `VERIFIED_DATA` | `hp-dmp-28.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_new_product_growth_trend` | `VERIFIED_DATA` | `hp-dmp-05.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_new_product_monitor_overview` | `VERIFIED_DATA` | `hp-dmp-02.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_shop_channel_audience_funnel` | `VERIFIED_DATA` | `hp-dmp-34.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_shop_channel_audience_overview` | `VERIFIED_DATA` | `hp-dmp-07.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_shop_overview` | `VERIFIED_DATA` | `hp-dmp-01.json` | 真实店铺数据复测，字段已投影 |
| `dmp_get_spu_active_touchpoints` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_asset_distribution` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_asset_flow_context` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_asset_flow_overview` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_asset_transfer_channels` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_asset_trend` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_audience_opportunity` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_get_spu_audience_profile` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_insight_compare_asset_flow` | `VERIFIED_DATA` | `hp-dmp-43.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_compare_asset_transfer_channels` | `VERIFIED_DATA` | `hp-dmp-47.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_channel_contribution` | `VERIFIED_DATA` | `hp-dmp-48.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_flow_analysis` | `VERIFIED_DATA` | `hp-dmp-39.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_flow_diagnose` | `VERIFIED_DATA` | `hp-dmp-41.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_flow_overview` | `VERIFIED_DATA` | `hp-dmp-42b.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_overview` | `VERIFIED_DATA` | `hp-dmp-36.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_asset_transfer_channels` | `VERIFIED_DATA` | `hp-dmp-46.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_audience_report` | `VERIFIED_DATA` | `dmp-e03.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_benchmark_list` | `VERIFIED_DATA` | `hp-dmp-35.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_channel_distribution` | `VERIFIED_DATA` | `hp-dmp-55.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_context` | `VERIFIED_DATA` | `hp-dmp-40.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_crowd_analysis` | `VERIFIED_DATA` | `hp-dmp-57.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_grow_diagnose` | `VERIFIED_DATA` | `hp-dmp-37.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_item_info` | `VERIFIED_DATA` | `hp-dmp-49.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_keyword_analysis` | `VERIFIED_DATA` | `hp-dmp-61.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_keyword_overview` | `VERIFIED_DATA` | `hp-dmp-62.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_keyword_report_page` | `VERIFIED_DATA` | `hp-dmp-64.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_labels` | `VERIFIED_DATA` | `hp-dmp-50.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_member_value_difference` | `VERIFIED_DATA` | `hp-dmp-56.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_related_audience` | `VERIFIED_DATA` | `hp-dmp-60.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_strategy_diagnose` | `VERIFIED_DATA` | `hp-dmp-38.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_traffic_analysis` | `VERIFIED_DATA` | `hp-dmp-51.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_traffic_channels` | `VERIFIED_DATA` | `hp-dmp-54.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_traffic_chart` | `VERIFIED_DATA` | `hp-dmp-53.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_get_traffic_indicators` | `VERIFIED_DATA` | `hp-dmp-52b.json` | 真实店铺数据复测，字段已投影 |
| `dmp_insight_list_peer_transfers` | `VERIFIED_EMPTY` | `hp-dmp-65.json` | 接口成功、`rows=[]`，无竞品流入/流出记录 |
| `dmp_insight_list_promoted_items` | `VERIFIED_DATA` | `hp-dmp-66.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_benchmark_pools` | `VERIFIED_DATA` | `hp-dmp-33.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_leaf_category_audience_filters` | `VERIFIED_DATA` | `hp-dmp-10.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_market_crowd_opportunities` | `VERIFIED_DATA` | `hp-dmp-16.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_market_crowd_opportunity_ranks` | `VERIFIED_DATA` | `hp-dmp-31.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_market_rankings` | `VERIFIED_DATA` | `hp-dmp-17.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_market_track_opportunities` | `VERIFIED_DATA` | `hp-dmp-15.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_market_track_opportunity_ranks` | `VERIFIED_DATA` | `hp-dmp-29.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_new_product_growth_insights` | `VERIFIED_EMPTY` | `hp-dmp-04.json` | 接口成功、`status=empty`，无新品成长洞察 |
| `dmp_list_new_product_monitor_categories` | `VERIFIED_DATA` | `hp-dmp-03.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_shop_channel_audience_categories` | `VERIFIED_DATA` | `hp-dmp-06.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_shop_channel_audience_distribution` | `VERIFIED_DATA` | `hp-dmp-32.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_shop_leaf_categories` | `VERIFIED_DATA` | `hp-dmp-09.json` | 真实店铺数据复测，字段已投影 |
| `dmp_list_shop_spus` | `VERIFIED_EMPTY` | `hp-dmp-spus-1.json` | 接口成功、`total_count=0`，店铺无 SPU 资产 |
| `dmp_list_spu_items` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |
| `dmp_list_spu_peer_asset_transfers` | `NOT_RUN` | — | 店铺无 SPU 数据，缺少前置 SPU ID，未执行 |

## 数据银行 `taobao_databank_*`（20）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `taobao_databank_get_asset_flow_cohorts` | `PERMISSION_DENIED` | `db-13-flow-cohorts.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_asset_flow_transitions` | `PERMISSION_DENIED` | `db-14-flow-transitions.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_campaign_crowd_source` | `PERMISSION_DENIED` | `db-17-crowd-source.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_category_asset_detail` | `PERMISSION_DENIED` | `db-08-category-detail.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_category_consumer_overlap` | `PERMISSION_DENIED` | `db-09-category-overlap.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_consumer_asset_trend` | `PERMISSION_DENIED` | `db-06-asset-trend.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_consumer_assets` | `PERMISSION_DENIED` | `db-05-consumer-assets.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_item_set_rules` | `PERMISSION_DENIED` | `db-20-item-set-rules.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_journey_trend` | `PERMISSION_DENIED` | `db-12-journey.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_marketing_crowd_availability` | `PERMISSION_DENIED` | `db-16-crowd-availability.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_get_opportunity_audiences` | `PERMISSION_DENIED` | `db-10-opportunity.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_brands` | `PERMISSION_DENIED` | `db-01-list-brands.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_campaign_calendar` | `PERMISSION_DENIED` | `db-18-campaign-calendar.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_campaign_crowds` | `PERMISSION_DENIED` | `db-15-campaign-crowds.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_category_assets` | `PERMISSION_DENIED` | `db-07-category-assets.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_commodity_analysis_reports` | `PERMISSION_DENIED` | `db-03-commodity-reports.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_commodity_report_items` | `PERMISSION_DENIED` | `db-19-report-items.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_industry_rankings` | `PERMISSION_DENIED` | `db-11-industry-rankings.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_item_sets` | `PERMISSION_DENIED` | `db-04-item-sets.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |
| `taobao_databank_list_purchased_member_reports` | `PERMISSION_DENIED` | `db-02-purchased-reports.json` | 账号无该报表权限，工具正确传播 `PERMISSION_DENIED`；按约定放行 |

## 淘宝星河 `taobao_star_*`（15）

| 工具 | 状态 | 证据 | 说明 |
|---|---|---|---|
| `taobao_star_get_order_conversion` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_get_order_crowd_funnel` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_get_order_crowd_portrait` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_get_order_crowd_search` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_get_order_effect` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_get_order_goods_conversion` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_content_links` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_creator_info` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_effect_details` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_feed_products` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_search_words` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_shop_top_items` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_talents` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_order_top_items` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |
| `taobao_star_list_orders` | `NOT_RUN` | — | 当前账号无星河角色（`NOT_FOUND`），未执行 |

## 2. 不计入通过的项

- `RISK_BLOCKED`（17）：平台对账号/环境下发 `rgv587_flag=sm` deny，工具在 1–3s 内正确返回 `PLATFORM_RISK_CONTROL`；未绕过验证。
- `NOT_RUN`（27）：星河 15 个（无角色）、DMP 11 个（店铺无 SPU，缺前置 ID）、`run_python_on_data` 1 个（无 key）。
- `PERMISSION_DENIED`（21）：数据银行 20 个 + DMP 1 个；按用户约定视为通过，但工具必须正确传播状态。

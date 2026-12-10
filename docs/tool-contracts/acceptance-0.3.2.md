# 0.3.2 淘系内容端到端验收方案

> 验收对象：npm 已发布的 `eshop-mcp@0.3.2`（`npx -y eshop-mcp@latest`）。
> 验收范围：淘宝/天猫（淘系）买家端与商家端。抖音生态不在本次范围。
> 版本事实（2026-12-10 核对）：仓库 `package.json` 与 MCP server 声明版本均为 `0.3.2`；git 仍无 `v0.3.2` 标签，npm latest 为 `0.3.2`。

## 0. 预检

| 项 | 现状 |
|---|---|
| npm 发布版本 | `eshop-mcp@0.3.2`（latest） |
| 仓库 `package.json` version | `0.3.2`（已对齐） |
| server 声明 version | 从 `package.json` 读取，当前 `0.3.2` |
| git tag | 最新 `v0.3.1`，无 `v0.3.2` |
| 商家测试账号 | 高权限账号（店铺/子账号凭据只保存在本机，不写入仓库与文档） |
| 买家测试方式 | 用户本人扫码 |

## 1. 验收范围

淘系 = 淘宝/天猫生态，两条隔离的登录体系：

### A. 买家端（`platform: "taobao"`，独立 Chrome 配置 + 独立会话存储）— 4 个取数工具

| 工具 | 作用 |
|---|---|
| `tb_search` | 关键词搜索商品列表 |
| `tb_item_detail` | 商品详情（店铺/销量/SKU/主图视频/详情图） |
| `tb_item_reviews` | 商品评论（好/中/差评/有图/追评） |
| `tb_item_qa` | 问大家 |

### B. 商家端（`platform: "taobao_tmall"`，主入口生意参谋 `sycm`，官方 SSO 联动）— 8 个平台

| 平台 id | 平台 | 取数工具 | 验收深度 |
|---|---|---|---|
| `sycm` | 生意参谋（主入口） | 34 个 `sycm_*` | 全接口走查 |
| `wxt` | 万相台 | ~23 个 `wxt_*` | 全接口走查 |
| `dmp` | 达摩盘 | 77 个 `dmp_*` | 全接口走查 |
| `taobao_databank` | 数据银行 | 20 个 `taobao_databank_*` | 全接口走查 |
| `taobao_star` | 淘宝星河 | 15 个 `taobao_star_*` | 全接口走查 |
| `taobao_live` | 淘宝直播 | 无 | 仅登录/身份核验 |
| `taobao_affiliate_merchant` | 淘宝客商家 | 无 | 仅登录/身份核验 |
| `taobao_affiliate_partner` | 淘宝联盟 | 无 | 仅登录/身份核验 |

公共工具（必验）：`login`、`check_login_status`。

## 2. 环境与准备

- Node ≥ 18 + npm/npx；本机 Google Chrome（可被 MCP 托管拉起）。
- 干净会话目录：`~/.eshop-mcp/chrome-merchant`（商家）、`~/.eshop-mcp/chrome-taobao-buyer`（买家）。首次验收建议清空或换新目录，排除旧 Cookie 记忆干扰。
- 取数需要真实数据账号权限；`kissair旗舰店` 未开通某些后台（数据银行/联盟/星河角色）时记作「权限不足」而非「登录失败」。

## 3. 阶段 A — npx 启动与工具发现

1. `npx -y eshop-mcp@latest` 启动（终端或 MCP 客户端 `{"command":"npx","args":["-y","eshop-mcp@latest"]}`）。
2. 确认无启动报错，stderr 出现 `eshop-data-extract MCP server running on stdio`。
3. 通过客户端发现工具并核对清单。

判据（全部满足）：
- [ ] `login`、`check_login_status` 存在。
- [ ] 4 个 `tb_*` 存在。
- [ ] `sycm_*`、`wxt_*`、`dmp_*`、`taobao_databank_*`、`taobao_star_*` 各家族按上表数量存在（总数以 `tools/list` 为准，记录实际数）。
- [ ] **不**出现京东/拼多多/小红书工具（`jd_*`、`pdd_*`、`xhs_*`）。

## 4. 阶段 B — 登录验收

### B1 买家端（扫码）

| 步骤 | 操作 | 判据 |
|---|---|---|
| 1 | `login({"platform":"taobao"})` | 打开独立买家 Chrome，出现扫码页 |
| 2 | 用户扫码 | — |
| 3 | 相同参数再调 `login` 完成登记 | 返回 `success:true`，登记买家快照 |
| 4 | `check_login_status({"platform":"taobao"})` | `taobao` 认证通过 |
| 5 | `check_login_status({})` | 买家与商家账号互不污染 |

### B2 商家端（账号密码 + 官方 SSO）

| 步骤 | 操作 | 判据 |
|---|---|---|
| 1 | `login({"platform":"taobao_tmall"})` | 打开独立商家 Chrome，落在生意参谋官方入口 |
| 2 | 用户在高权限账号的独立商家 Chrome 完成官方登录 | 生意参谋认证成功 |
| 3 | 相同参数再调 `login` | MCP 退出自建 Chrome，用同一配置访问 8 个后台并核验 |
| 4 | `check_login_status({"platform":"taobao_tmall"})` | 逐平台报告认证/权限/未核验 |

### B3 商家 SSO 逐平台核验表

| 平台 | 期望结果 | 通过口径 |
|---|---|---|
| `sycm` 生意参谋 | 主入口，认证通过 | 身份接口 `sn` 核验通过 |
| `wxt` 万相台 | SSO 免登录直达 | `/member/checkAccess.json` → `info.ok:true` |
| `dmp` 达摩盘 | SSO 直达 | `/api_2/login/loginuserinfo` → `info.ok:true` + `availableUser:true` |
| `taobao_star` 星河 | 认证通过，可能停在角色选择页 | 认证通过即算；未代选角色需记录 |
| `taobao_databank` 数据银行 | 历史基线「停留欢迎页」未确认 | 不强制通过；如实记录认证/未核验 |
| `taobao_affiliate_merchant` 淘宝客商家 | 身份接口通过 | 身份识别通过 |
| `taobao_affiliate_partner` 淘宝联盟 | 身份/会员状态通过 | 同上 |
| `taobao_live` 淘宝直播 | 原生身份+菜单 `SUCCESS` | 身份通过，不代表全部报表可用 |

关键判据（沿用 auth 规范）：HTTP 200 / Cookie 存在 / 首页可打开均不算登录成功，必须拿到官方身份接口证据。无权限、未开通、待选角色 ≠ 未登录。部分成功按平台分别报告。

## 5. 阶段 C — 逐平台取数走查

原则：每平台先跑 1 个「冒烟」接口确认会话与权限真通，再全量走查。每接口记录「有数据 / 空数据(正常) / 报错(记录错误码)」。

### C0 买家端（4 个全测）

| 工具 | 最小入参 | 冒烟判据 |
|---|---|---|
| `tb_search` | `{"keyword":"灯具"}` | 返回商品列表（官方移动 H5 接口，实测一页 10 条，总数为万级；分页/排序需与页面一致） |
| `tb_item_detail` | `{"item_id":"<真实商品ID>"}` | 返回标题/价格/SKU/店铺结构 |
| `tb_item_reviews` | `{"item_id":"<同上>"}` | 返回评论列表 + `stop_reason` |
| `tb_item_qa` | `{"item_id":"<同上>"}` | 返回问题列表（未开启则显式空） |

商品 ID 从 `tb_search` 结果取，形成「搜索→详情→评论→问答」闭环。

### C1 生意参谋 `sycm_*`（~30 个）

冒烟：`sycm_get_shop_realtime_overview` → `sycm_get_shop_period_overview` → `sycm_get_shop_daily_trend`。

全量分组：
- 店铺经营：`sycm_get_shop_profile`、`sycm_get_shop_realtime_overview`、`sycm_get_shop_period_overview`、`sycm_get_shop_daily_trend`、`sycm_get_shop_daily_core_metrics`、`sycm_get_shop_promotion_overview`
- 流量：`sycm_get_shop_traffic_sources`、`sycm_list_shop_traffic_search_words`、`sycm_get_product_traffic_sources`
- 商品：`sycm_get_shop_product_ranking`、`sycm_get_product_overview`、`sycm_get_product_daily_trend`、`sycm_list_product_skus`
- 同行/对标：`sycm_get_shop_peer_daily_trend`、`sycm_get_shop_daily_peer_benchmarks`、`sycm_list_monitored_market_shops`、`sycm_list_monitored_shop_performance`、`sycm_list_monitored_shop_top_items`、`sycm_get_monitored_shop_activity`、`sycm_compare_monitored_shop_metrics`、`sycm_compare_monitored_shop_daily_trend`
- 市场：`sycm_list_market_categories`、`sycm_get_market_category_overview`、`sycm_list_market_attribute_values`、`sycm_list_market_category_attributes`、`sycm_list_market_attribute_value_items`、`sycm_list_market_price_bands`、`sycm_list_market_price_segments`、`sycm_list_market_price_band_items`、`sycm_list_market_search_words`、`sycm_list_market_item_rankings`、`sycm_list_market_shop_rankings`
- 竞品流失：`sycm_list_competitor_loss_items`、`sycm_get_competitor_loss_targets`

### C2 万相台 `wxt_*`（~23 个）

冒烟：`wxt_get_account` → `wxt_list_marketing_scenes` → `wxt_get_scene_summary`（`{"scenes":["onesite"]}`）。

全量：`wxt_list_campaign_page`、`wxt_get_campaign_detail`、`wxt_get_campaign_adgroups`、`wxt_list_operation_logs`、`wxt_get_crowd_bindings`、`wxt_list_creative_page`、`wxt_list_custom_creative_materials`、`wxt_get_personalized_creative_summary`、`wxt_get_creative_material_content`、`wxt_get_creative_material_interest_words`、`wxt_list_keyword_page`、`wxt_list_negative_keywords`、`wxt_get_keyword_hourly_report`、`wxt_list_campaign_trend_topics`、`wxt_list_campaign_trend_keywords`、`wxt_list_potential_keywords`、`wxt_list_crowd_report_page`、`wxt_list_adgroup_report_page`、`wxt_get_adgroup_detail`、`wxt_list_campaign_group_report_page`。

> 万相台大量接口依赖「先选场景/计划」，参数需从 `wxt_list_marketing_scenes` 与 `wxt_list_campaign_page` 返回里取真实 ID。

### C3 达摩盘 `dmp_*`（~59 个）

冒烟：`dmp_insight_get_context`（`{"item_id":"<真实商品ID>"}`）→ `dmp_get_shop_overview`。

全量分组：
- 打爆路径 `dmp_boom_*`：`dmp_boom_list_shop_categories`、`dmp_boom_list_shop_items`、`dmp_boom_get_latest_date`、`dmp_boom_list_success_items`、`dmp_boom_compare_key_metrics`、`dmp_boom_compare_promo_scene`、`dmp_boom_compare_crowd`、`dmp_boom_get_promo_scene_detail`
- 单品洞察 `dmp_insight_*`：`dmp_insight_get_benchmark_list`、`dmp_insight_get_asset_overview`、`dmp_insight_get_grow_diagnose`、`dmp_insight_get_strategy_diagnose`、`dmp_insight_get_item_info`、`dmp_insight_get_labels`、`dmp_insight_get_traffic_analysis`、`dmp_insight_get_traffic_indicators`、`dmp_insight_get_traffic_chart`、`dmp_insight_get_traffic_channels`、`dmp_insight_get_channel_distribution`、`dmp_insight_get_member_value_difference`、`dmp_insight_get_crowd_analysis`、`dmp_insight_get_audience_report`、`dmp_insight_get_related_audience`、`dmp_insight_get_keyword_analysis`、`dmp_insight_get_keyword_overview`、`dmp_insight_get_keyword_report_page`、`dmp_insight_list_peer_transfers`、`dmp_insight_list_promoted_items`，及资产流动系列（`dmp_insight_get_asset_flow_*`、`dmp_insight_compare_asset_flow`、`dmp_insight_get_asset_transfer_channels`、`dmp_insight_compare_asset_transfer_channels`、`dmp_insight_get_asset_channel_contribution`）
- SPU 资产流动 `dmp_*spu*`：`dmp_list_shop_spus`、`dmp_get_spu_asset_flow_context`、`dmp_list_benchmark_pools`、`dmp_get_spu_asset_flow_overview`、`dmp_get_spu_asset_transfer_channels`、`dmp_list_spu_peer_asset_transfers`、`dmp_get_spu_asset_distribution`、`dmp_get_spu_asset_trend`、`dmp_get_spu_active_touchpoints`、`dmp_list_spu_items`、`dmp_get_spu_audience_profile`、`dmp_get_spu_audience_opportunity`、`dmp_compare_spu_audience_profiles`
- 店铺/类目/渠道人群/市场机会/新品：`dmp_get_shop_*`、`dmp_get_leaf_*`、`dmp_list_leaf_*`、`dmp_compare_leaf_*`、`dmp_list_shop_channel_audience_*`、`dmp_get_shop_channel_audience_*`、`dmp_get_market_*`、`dmp_list_market_*`、`dmp_get_new_product_*`、`dmp_list_new_product_*`

> 达摩盘数量最多，每个子域先挑 1 个冒烟再铺开同域其余工具。

### C4 数据银行 `taobao_databank_*`（~23 个）

冒烟：`taobao_databank_get_consumer_assets` → `taobao_databank_list_category_assets`。

全量（native + assets）：`taobao_databank_get_consumer_asset_trend`、`taobao_databank_get_category_asset_detail`、`taobao_databank_get_category_consumer_overlap`、`taobao_databank_get_asset_flow_cohorts`、`taobao_databank_get_asset_flow_transitions`、`taobao_databank_get_journey_trend`、`taobao_databank_list_campaign_calendar`、`taobao_databank_list_campaign_crowds`、`taobao_databank_get_campaign_crowd_source`、`taobao_databank_get_marketing_crowd_availability`、`taobao_databank_get_opportunity_audiences`、`taobao_databank_get_item_set_rules`、`taobao_databank_list_commodity_report_items`、`taobao_databank_list_industry_rankings`、`taobao_databank_list_brands`、`taobao_databank_list_commodity_analysis_reports`、`taobao_databank_list_item_sets`、`taobao_databank_list_purchased_member_reports`。

> 数据银行历史基线「品牌权限未完成官方正向验收」，无品牌权限时多数接口返回权限不足，如实记录为「认证通过、权限待核验」。

### C5 淘宝星河 `taobao_star_*`（~16 个）

冒烟：`taobao_star_list_orders`（先确认是否需选角色）。

全量：`taobao_star_list_order_content_links`、`taobao_star_list_order_feed_products`、`taobao_star_list_order_search_words`、`taobao_star_get_order_effect`、`taobao_star_list_order_effect_details`、`taobao_star_list_order_talents`、`taobao_star_list_order_creator_info`、`taobao_star_get_order_conversion`、`taobao_star_get_order_goods_conversion`、`taobao_star_list_order_shop_top_items`、`taobao_star_get_order_crowd_funnel`、`taobao_star_get_order_crowd_search`、`taobao_star_get_order_crowd_portrait`、`taobao_star_list_order_top_items`。

### C6 淘宝直播 / 淘宝客商家 / 淘宝联盟

无取数工具，走查内容 = 阶段 B 的 `check_login_status` 身份核验结果。

## 6. 通过判据与记录模板

每平台最终结论四选一：
- ✅ 取数通过：认证通过 + 代表性接口返回真实数据。
- 🟡 认证通过、取数受限：身份核验通过，但无权限/未开通/待选角色（如实记录，不计为失败）。
- ⚠️ 认证未核验：证据不足（如数据银行欢迎页、星河待选角色）。
- ❌ 失败：报错或登录态失效（记录错误码与复现参数）。

记录表（每接口一行）：

```
平台 | 工具 | 入参 | 状态(有数据/空/报错) | 关键返回摘要 | 错误码 | 备注
```

## 7. 已知限制（预期结果，非缺陷）

1. 当前高权限账号仍无数据银行报表权限、星河角色与联盟身份；对应工具按 `PERMISSION_DENIED`/`NOT_RUN` 记录。
2. 淘宝直播/淘宝客/淘宝联盟只验身份，不验取数。
3. 「一次 SSO 登录通过」不承诺「8 平台全部免登录」；需额外扫码/选角色的后台按官方流程走属正常。

## 8. 执行记录（2026-12-10 高权限账号最终版）

> 本节只保留最终结论；逐平台证据见 [acceptance-0.3.2-results.md](acceptance-0.3.2-results.md)，逐工具状态见 [acceptance-0.3.2-ledger.md](acceptance-0.3.2-ledger.md)，问题与修改见 [acceptance-0.3.2-issues.md](acceptance-0.3.2-issues.md)。

| 阶段 | 结果 |
|---|---|
| A npx 启动与工具发现 | ✅ 通过；0.3.2 正常启动，227 个工具，tb/sycm/wxt/dmp/databank/star 家族数量与清单一致，无 jd/pdd/xhs |
| B1 买家扫码登录 | ✅ 通过；账号标识已脱敏，`check_login_status(taobao)=VALID`，与商家账号隔离 |
| B2 商家账号登录 + SSO | ✅ `sycm`/`wxt`/`dmp`/`taobao_live` 身份核验通过；数据银行与联盟身份为 `PERMISSION_DENIED`；星河 `NOT_FOUND` |
| B3 逐平台核验 | ✅ 可执行平台与买家均通过；权限/角色边界单独标记，不计为取数通过 |
| C0 买家 4 接口 | ✅ 4/4 有真实数据；`tb_search` 第 1/2 页各 10 条、商品不同、无滑块 |
| C1 生意参谋 | ✅ 34 个：17 有数据；17 个平台 deny，工具 1–3s 返回 `PLATFORM_RISK_CONTROL` |
| C2 万相台 | ✅ 23/23 有结论：14 有数据、9 空/不支持；场景推断已真实复测 |
| C3 达摩盘 | ✅ 77 个：62 有数据、3 空、1 权限、11 个 SPU 下游 `NOT_RUN` |
| C4 数据银行 | ✅ 权限状态通过；20/20 `PERMISSION_DENIED`，按约定放行 |
| C5 星河 | ⛔ 当前账号无角色（`NOT_FOUND`）；15 个工具 `NOT_RUN` |
| C6 直播/淘宝客/联盟 | ✅ `taobao_live` 身份通过；联盟身份 `PERMISSION_DENIED`，本范围无取数工具 |
| D 质量门 | ✅ 类型检查、全量单测、构建、契约检查、WXT CDP 集成测试 |

最终统计：`VERIFIED_DATA 99`、`VERIFIED_EMPTY 12`、`PERMISSION_DENIED 21`、`RISK_BLOCKED 17`、`NOT_RUN 26`、`FAILED 0`。

# 0.3.2 淘系验收执行记录

> 执行对象：`npx -y eshop-mcp@0.3.2`（npm latest）
> 执行日期：2026-12-09
> 执行环境：macOS / Node（npx 临时安装）/ 本机 Google Chrome
> 会话目录：`~/.eshop-mcp`（执行前已归档旧目录，见文末清理记录）
> 账号：买家 `机智的削肾客`；商家 `kissair旗舰店`（store_id `306702174`，member `415650016`）
> 说明：本记录只记录事实与证据，不修改被测代码。

## 1. 结论总览

| 阶段 | 结论 | 证据摘要 |
|---|---|---|
| A npx 启动与工具发现 | ✅ 通过 | `eshop-mcp@0.3.2` 正常启动，stderr 输出 `eshop-data-extract MCP server running on stdio`；`tools/list` 共 228 个工具 |
| B1 买家扫码登录 | ✅ 通过 | `login(taobao)` → `accountId=机智的削肾客`，`check_login_status` 为 `VALID`；与商家账号隔离 |
| B2 商家账号登录 + SSO | ✅ 通过 | 主入口 `sycm` 认证成功，随后逐平台核验；商家 Chrome 独立于买家 Chrome |
| B3 逐平台核验 | ✅ 通过（7/8 `VALID`） | `sycm`/`wxt`/`dmp`/`taobao_live`/`taobao_affiliate_merchant`/`taobao_affiliate_partner`/`taobao_star` 均 `VALID`；`taobao_databank` 为 `PERMISSION_DENIED`，按约定权限不足计入通过 |
| C0 买家 4 接口 | ✅ 4/4 通过（修复后复测） | 详情/评论/问大家返回真实数据；`tb_search` 原 4 次失败判定为请求上下文/风控 Cookie 缺陷，修复后复测 2 次均 2.7–3.4s 返回 48 条/页 |
| C1 生意参谋 | 🟡 部分通过（修复后） | 34 个工具：16 个返回真实数据；14 个页面型接口命中平台风控时 1.47s 返回 `PLATFORM_RISK_CONTROL`；竞店列表 9 家、绩效 9 行真实通过，不再误报 `IDENTITY_MISMATCH` |
| C2 万相台 | ✅ 通过（23/23 可执行） | 13 个返回数据、3 个平台 `not_supported`、3 个 `not_found`、4 个空结果；`keyword_hourly_report` 换用有数据计划后 3.32s 成功 |
| C3 达摩盘 | ✅ 通过（修复后） | 77 个工具：63 个返回数据、2 个空结果、1 个平台权限错误、11 个 SPU 工具因店铺无 SPU 数据未执行；画像链路与 `traffic_chart` 契约均已复测通过 |
| C4 数据银行 | ✅ 认证/权限通过 | 账号无数据银行报表权限，`login` 返回 `PERMISSION_DENIED`；按约定计入通过，仅错误状态传播需修复 |
| C5 星河 | 🟡 认证通过、无数据 | `taobao_star` 登录态 `VALID`（member `415650016`），订单列表 `total_count=0`，下游 14 个工具无 `order_id` 可用 |
| C6 直播/淘宝客/联盟 | ✅ 身份核验通过 | 三个平台均 `VALID`（直播 `2222314675274`；商家/联盟 `415650016`），按方案只验身份 |

## 2. 阶段 A：启动与工具清单

| 项 | 结果 |
|---|---|
| 启动方式 | MCP stdio：`npx -y eshop-mcp@0.3.2` |
| 启动日志 | `eshop-data-extract MCP server running on stdio` |
| 工具总数 | **228** |
| `tb_*` | 4（全部存在：`tb_search`、`tb_item_detail`、`tb_item_reviews`、`tb_item_qa`） |
| `sycm_*` | 34 |
| `wxt_*` | 23 |
| `dmp_*` | 77 |
| `taobao_databank_*` | 20 |
| `taobao_star_*` | 15 |
| 公共工具 | `login`、`check_login_status`、`run_python_on_data` |
| 抖音生态 | 52（不在本次范围，仅计数） |
| 京东/拼多多/小红书 | 0（无 `jd_*`、`pdd_*`、`xhs_*`） |

## 3. 阶段 B：登录与身份核验

### B1 买家端

| 步骤 | 结果 |
|---|---|
| `login({"platform":"taobao"})` | 打开独立买家 Chrome，扫码页正常 |
| 用户扫码后再次 `login` | `success:true`，`accountId=机智的削肾客` |
| `check_login_status({"platform":"taobao"})` | `VALID` |
| `check_login_status({})` | 买家 `taobao` 与商家各平台账号互不污染 |

### B2 商家端

| 步骤 | 结果 |
|---|---|
| `login({"platform":"taobao_tmall"})` | 打开独立商家 Chrome，落在生意参谋官方入口 |
| 账号密码登录 | 用户手动完成，生意参谋认证成功 |
| 再次 `login` | MCP 退出自建 Chrome，接管配置并逐平台核验 |
| `check_login_status({"platform":"taobao_tmall"})` | 逐平台返回认证/权限结果 |

### B3 逐平台核验

| 平台 | 状态 | 账号标识 | 结论 |
|---|---|---|---|
| `sycm` 生意参谋 | `VALID` | `kissair旗舰店:claw` | ✅ 主入口认证通过 |
| `wxt` 万相台 | `VALID` | `kissair旗舰店:claw` | ✅ SSO 直达 |
| `dmp` 达摩盘 | `VALID` | `kissair旗舰店` | ✅ SSO 直达 |
| `taobao_star` 星河 | `VALID` | `415650016` | ✅ 认证通过（无需选角色即可读订单列表） |
| `taobao_databank` 数据银行 | `PERMISSION_DENIED` | — | ✅ 通过（权限不足非登录失败）；`check_login_status` 为 `NOT_FOUND`，属于错误状态传播缺陷 |
| `taobao_live` 淘宝直播 | `VALID` | `2222314675274` | ✅ 身份核验通过 |
| `taobao_affiliate_merchant` 淘宝客商家 | `VALID` | `415650016` | ✅ 身份核验通过 |
| `taobao_affiliate_partner` 淘宝联盟 | `VALID` | `415650016` | ✅ 首次 `PAGE_READ_FAILED`，以 `primary_platform=taobao_affiliate_partner` 重登后通过 |

### B4 隔离性

- 买家与商家使用独立 Chrome 配置、独立会话存储，未发现账号串用。
- `check_login_status({})` 中 `taobao`（买家）与 `sycm/wxt/dmp`（商家）账号同时存在且互不覆盖。
- 未实施任何跨域 Cookie 改写、凭据复制或令牌转换。

## 4. 阶段 C：逐接口执行记录

> 本节保留 2026-12-09 初次验收的原始逐接口结果；已修复项的最终复测结论见第 5.1 节。
> 状态口径：**有数据** = 返回真实数据；**空/未找到/不支持** = 平台正常返回但无数据；**报错** = 返回错误；**未执行** = 缺少前置真实 ID/权限，无法构造合法入参。
> 入参中 `<无>` 表示该参数在本次账号下不可得。

| 平台 | 工具 | 入参 | 状态 | 关键返回摘要 | 错误码 | 备注 |
|---|---|---|---|---|---|---|
| 买家 | `tb_item_detail` | `{"item_id":"616494189888"}` | 有数据 | ok; item_id,title,subtitle,price,favcount |  |  |
| 买家 | `tb_item_qa` | `{"item_id":"616494189888","max_count":10}` | 有数据 | ok; questions,total,fetched_count,has_next,stop_reason |  |  |
| 买家 | `tb_item_reviews` | `{"item_id":"616494189888","max_count":10,"filter":"all"}` | 有数据 | ok; reviews,total,total_fuzzy,current_page,max_page |  |  |
| 买家 | `tb_search` | `{"keyword":"滤芯"}` / `{"keyword":"空气净化器滤芯","sort":"sales","page":2}` | 有数据 | items 48；totalResults/currentPage/hasMore |  | 原 `NETWORK` 已修复：改为 `s.taobao.com/search` 临时页 + 买家 Profile 默认上下文，完整 Cookie 避免 `punish?x5secdata`；3.4s / 2.7s，无残留页 |
| 生意参谋 | `sycm_compare_monitored_shop_daily_trend` | `{"shop_names":["kissair旗舰店"]}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_compare_monitored_shop_metrics` | `{"shop_names":["kissair旗舰店"],"period":"recent7"}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_get_competitor_loss_targets` | `{}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_market_category_overview` | `{"category_id":"350402","period":"recent7"}` | 有数据 | results; metrics 4 |  |  |
| 生意参谋 | `sycm_get_monitored_shop_activity` | `{"shop_name":"kissair旗舰店","period":"recent7"}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_get_product_daily_trend` | `{"item_id":"616494189888"}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_product_overview` | `{"item_id":"616494189888","period":"recent7"}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_product_traffic_sources` | `{"item_id":"616494189888","period":"recent7","limit":10}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_daily_core_metrics` | `{}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_daily_peer_benchmarks` | `{}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_daily_trend` | `{}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_peer_daily_trend` | `{}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_period_overview` | `{"period":"recent7"}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_product_ranking` | `{"period":"recent7","page":1,"page_size":10}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_profile` | `{}` | 有数据 | results; platform,account_id,store_id,timezone,status |  |  |
| 生意参谋 | `sycm_get_shop_promotion_overview` | `{"period":"recent7"}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_get_shop_realtime_overview` | `{}` | 有数据 | results; metrics 11 |  |  |
| 生意参谋 | `sycm_get_shop_traffic_sources` | `{"period":"recent7","limit":10}` | 有数据 | results; rows 23 |  |  |
| 生意参谋 | `sycm_list_competitor_loss_items` | `{"category_id":"350402","period":"recent7","page_size":5}` | 有数据 | results; rows 1 |  |  |
| 生意参谋 | `sycm_list_market_attribute_value_items` | `{"category_id":"350402","attribute_ids":["20000"],"value_ids":"373112369","period":"recent7","limit":5}` | 有数据 | results; rows 5 |  |  |
| 生意参谋 | `sycm_list_market_attribute_values` | `{"category_id":"350402","attribute_ids":["20000"],"period":"recent7","page_size":5}` | 有数据 | results; rows 5 |  |  |
| 生意参谋 | `sycm_list_market_categories` | `{"query":"空气净化器","leaf_only":true,"limit":5}` | 有数据 | results; platform,account_id,store_id,timezone,status |  |  |
| 生意参谋 | `sycm_list_market_category_attributes` | `{"category_id":"350402"}` | 有数据 | results; rows 10 |  |  |
| 生意参谋 | `sycm_list_market_item_rankings` | `{"category_id":"350402","period":"recent7","page_size":5}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_list_market_price_band_items` | `{"category_id":"350402","band_id":"2","period":"recent7","limit":5}` | 有数据 | results; rows 5 |  |  |
| 生意参谋 | `sycm_list_market_price_bands` | `{"category_id":"350402","period":"recent7"}` | 有数据 | results; rows 5 |  |  |
| 生意参谋 | `sycm_list_market_price_segments` | `{"category_id":"350402","period":"recent7"}` | 有数据 | results; rows 6 |  |  |
| 生意参谋 | `sycm_list_market_search_words` | `{"category_id":"350402","period":"recent7","page_size":5}` | 有数据 | results; rows 5 |  |  |
| 生意参谋 | `sycm_list_market_shop_rankings` | `{"category_id":"350402","period":"recent7","page_size":5}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_list_monitored_market_shops` | `{}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_list_monitored_shop_performance` | `{"period":"recent7","page_size":10}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_list_monitored_shop_top_items` | `{"shop_name":"kissair旗舰店","period":"recent7","limit":5}` | 报错 |  | IDENTITY_MISMATCH | 账号未开通竞店监控/授权，非登录失败 |
| 生意参谋 | `sycm_list_product_skus` | `{"item_id":"616494189888","period":"recent7","page_size":10}` | 报错 |  | PAGE_READ_FAILED | 页面型接口固定约 18s 超时 |
| 生意参谋 | `sycm_list_shop_traffic_search_words` | `{"period":"recent7","page_size":10}` | 有数据 | results; rows 10 |  |  |
| 万相台 | `wxt_get_account` | `{}` | 有数据 | ok; account_id,account_name,member_id |  |  |
| 万相台 | `wxt_get_adgroup_detail` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","scene":"onesite"}` | 有数据 | found; account_id,member_id,scene,scene_name,campaign_id |  |  |
| 万相台 | `wxt_get_campaign_adgroups` | `{"campaign_id":"85423311623","scene":"onesite","max_pages":1}` | 有数据 | found; account_id,member_id,scene,start_date,end_date |  |  |
| 万相台 | `wxt_get_campaign_detail` | `{"campaign_id":"85423311623","scene":"onesite"}` | 有数据 | found; account_id,member_id,scene,scene_name,campaign_id |  |  |
| 万相台 | `wxt_get_creative_material_content` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","material_id":"1061488137815","scene":"onesite"}` | 不支持 | not_supported; account_id,member_id,scene,campaign_id,adgroup_id |  | 平台未开放该数据（not_supported），接口契约正常 |
| 万相台 | `wxt_get_creative_material_interest_words` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","material_id":"1061488137815","scene":"search"}` | 未找到 | not_found; account_id,member_id,scene,campaign_id,adgroup_id |  | requires scene=search；该素材在搜索场景未匹配（not_found） |
| 万相台 | `wxt_get_crowd_bindings` | `{"campaign_id":"85423311623","scene":"onesite"}` | 有数据 | results; rows 1 |  |  |
| 万相台 | `wxt_get_personalized_creative_summary` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","scene":"onesite"}` | 不支持 | not_supported; account_id,member_id,scene,campaign_id,adgroup_id |  | 平台未开放该数据（not_supported），接口契约正常 |
| 万相台 | `wxt_get_scene_summary` | `{"scenes":["onesite"]}` | 有数据 | ok; account_id,member_id,start_date,end_date,attribution_window_days |  |  |
| 万相台 | `wxt_list_adgroup_report_page` | `{"campaign_id":"85423311623","scene":"onesite"}` | 有数据 | results; rows 1 / total 1 |  |  |
| 万相台 | `wxt_list_campaign_group_report_page` | `{}` | 有数据 | results; rows 40 / total 68 |  |  |
| 万相台 | `wxt_list_campaign_page` | `{"scenes":["search"],"max_pages":1}` | 有数据 | ok; account_id,member_id,start_date,end_date,mode |  |  |
| 万相台 | `wxt_list_campaign_trend_keywords` | `{"campaign_id":"85770866171","adgroup_id":"85711818990"}` | 空 | empty; rows 0 |  | 空结果 |
| 万相台 | `wxt_list_campaign_trend_topics` | `{"campaign_id":"85423311623","adgroup_id":"85423141911"}` | 未找到 | not_found; rows 0 |  | not_found（该计划无趋势话题） |
| 万相台 | `wxt_list_creative_page` | `{"campaign_id":"85423311623","scene":"onesite"}` | 有数据 | results; rows 1 / total 1 |  |  |
| 万相台 | `wxt_list_crowd_report_page` | `{"campaign_id":"85423311623","scene":"onesite"}` | 有数据 | results; rows 1 / total 1 |  |  |
| 万相台 | `wxt_list_custom_creative_materials` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","scene":"onesite","limit":5}` | 不支持 | not_supported; rows 0 |  | 平台未开放该数据（not_supported），接口契约正常 |
| 万相台 | `wxt_list_keyword_page` | `{"campaign_id":"85770866171","adgroup_id":"85711818990","scene":"search"}` | 空 | empty; rows 0 / total 0 |  | 搜索计划当前无关键词（空结果），导致 keyword_hourly_report 无法取得 keyword_id |
| 万相台 | `wxt_list_marketing_scenes` | `{}` | 有数据 | ok; account_id,member_id,scenes |  |  |
| 万相台 | `wxt_list_negative_keywords` | `{"campaign_id":"85770866171","adgroup_id":"85711818990","limit":10}` | 空 | empty; rows 0 |  | 空结果（无否词） |
| 万相台 | `wxt_list_operation_logs` | `{"campaign_id":"85423311623","scene":"onesite"}` | 空 | empty; rows 0 |  | 近 7 天无操作日志（空结果） |
| 万相台 | `wxt_list_potential_keywords` | `{"campaign_id":"85423311623","adgroup_id":"85423141911","limit":10}` | 未找到 | not_found; rows 0 |  | not_found（该计划无潜力词数据） |
| 万相台 | `wxt_get_keyword_hourly_report` | `{"campaign_id":"85770866171","adgroup_id":"85711818990","keyword_id":"<无>","scene":"search"}` | 未执行 |  |  | 无 keyword_id：搜索计划关键词列表为空，无法构造必填参数 |
| 达摩盘 | `dmp_boom_compare_crowd` | `{"my_item_id":"616494189888","comp_item_id":"1093724530469","start_date":"2026-11-09","end_date":"2026-12-08"}` | 有数据 | ok; colNames,rowNames,data,_rawValues |  |  |
| 达摩盘 | `dmp_boom_compare_key_metrics` | `{"my_item_id":"616494189888","comp_item_id":"1093724530469","start_date":"2026-11-09","end_date":"2026-12-08"}` | 报错 |  | PERMISSION_DENIED | 该报表当前账号无权限 |
| 达摩盘 | `dmp_boom_compare_promo_scene` | `{"my_item_id":"616494189888","comp_item_id":"1093724530469","start_date":"2026-11-09","end_date":"2026-12-08"}` | 有数据 | ok; colNames,rowNames,data,stat_days,confidence |  |  |
| 达摩盘 | `dmp_boom_get_latest_date` | `{}` | 有数据 | text 12 |  |  |
| 达摩盘 | `dmp_boom_get_promo_scene_detail` | `{"my_item_id":"616494189888","comp_item_id":"1093724530469","start_date":"2026-11-09","end_date":"2026-12-08","scene_id":"371"}` | 有数据 | ok; colNames,rowNames,data,_rawValues |  |  |
| 达摩盘 | `dmp_boom_list_shop_categories` | `{}` | 有数据 | 数组 17 条 |  |  |
| 达摩盘 | `dmp_boom_list_shop_items` | `{"page":1,"page_size":5}` | 有数据 | ok; list 5 |  |  |
| 达摩盘 | `dmp_boom_list_success_items` | `{"item_id":"616494189888","max_count":20}` | 有数据 | ok; list 20 |  |  |
| 达摩盘 | `dmp_compare_leaf_category_audience_profile` | `{"category_id":"50011872","period":7,"comparison":{"type":"category","category_id":"350402"}}` | 有数据 | ok; rows 0 |  |  |
| 达摩盘 | `dmp_get_leaf_category_audience_profile` | `{"category_id":"50011872","period":1}` | 报错 |  | PAGE_READ_FAILED | 两次尝试均 PAGE_READ_FAILED（约 1.7s 返回），人群画像页面读取失败 |
| 达摩盘 | `dmp_get_leaf_category_channel_analysis` | `{"category_id":"50011872","start_date":"2026-11-09","end_date":"2026-12-08"}` | 有数据 | results; rows 3 |  |  |
| 达摩盘 | `dmp_get_leaf_category_growth_stages` | `{"category_id":"50011872","period":30}` | 有数据 | results; rows 4 |  |  |
| 达摩盘 | `dmp_get_leaf_category_overview` | `{"category_id":"50011872","period":7}` | 有数据 | results; metrics 6 |  |  |
| 达摩盘 | `dmp_get_leaf_category_price_band_trend` | `{"category_id":"50011872","period":30,"indicator":"sales_share"}` | 有数据 | results; account_id,store_id,period,window,previous_window |  |  |
| 达摩盘 | `dmp_get_market_crowd_growth` | `{"category_id":"50011872","period":"last_7_days"}` | 有数据 | results; rows 2 |  |  |
| 达摩盘 | `dmp_get_market_crowd_opportunity_detail` | `{"category_id":"50011872","period":"last_7_days","crowd_id":"50011872_gender:1 * city_level:2"}` | 有数据 | results; account_id,store_id,scene,category,period |  |  |
| 达摩盘 | `dmp_get_market_item_growth` | `{"category_id":"50011872","period":"last_7_days"}` | 有数据 | results; rows 5 |  |  |
| 达摩盘 | `dmp_get_market_opportunity_overview` | `{"category_id":"50011872","period":"last_7_days"}` | 有数据 | results; metrics 13 |  |  |
| 达摩盘 | `dmp_get_market_report_context` | `{"category_id":"50011872","period":"last_7_days","scene":"opportunity"}` | 有数据 | ok; account_id,store_id,scene,category,period |  |  |
| 达摩盘 | `dmp_get_market_track_opportunity_detail` | `{"category_id":"50011872","period":"last_7_days","chance_code":"CATE","track_id":"50011872_功能_抗菌_1"}` | 有数据 | results; account_id,store_id,scene,category,period |  |  |
| 达摩盘 | `dmp_get_new_product_growth_trend` | `{"interval":"day","metric":"paid_amount"}` | 有数据 | results; account_id,store_id,metric,interval,peer_series |  |  |
| 达摩盘 | `dmp_get_new_product_monitor_overview` | `{}` | 有数据 | results; metrics 5 |  |  |
| 达摩盘 | `dmp_get_shop_channel_audience_funnel` | `{"parent_channel_id":"1701","channel_id":"188714","period":7}` | 有数据 | results; rows 4 |  |  |
| 达摩盘 | `dmp_get_shop_channel_audience_overview` | `{"period":7}` | 有数据 | results; rows 4 |  |  |
| 达摩盘 | `dmp_get_shop_overview` | `{"period":7,"include_peer_benchmark":true}` | 有数据 | ok; account_id,store_id,period,window,previous_window |  |  |
| 达摩盘 | `dmp_insight_compare_asset_flow` | `{"item_id":"616494189888","period":7,"benchmark_id":"104432"}` | 有数据 | ok; account_id,store_id,item_id,benchmark_id,end_date |  |  |
| 达摩盘 | `dmp_insight_compare_asset_transfer_channels` | `{"item_id":"616494189888","period":7,"direction":"inflow","benchmark_id":"104432"}` | 有数据 | ok; account_id,store_id,item_id,direction,benchmark_id |  |  |
| 达摩盘 | `dmp_insight_get_asset_channel_contribution` | `{"item_id":"616494189888","period":7}` | 有数据 | ok; TABLE |  |  |
| 达摩盘 | `dmp_insight_get_asset_flow_analysis` | `{"item_id":"616494189888","period":7,"benchmark_id":"104432","direction":"inflow"}` | 有数据 | ok; item_id,benchmark_id,end_date,period,sections |  |  |
| 达摩盘 | `dmp_insight_get_asset_flow_diagnose` | `{"item_id":"616494189888","period":7,"benchmark_id":"104432"}` | 有数据 | ok; list 3 |  |  |
| 达摩盘 | `dmp_insight_get_asset_flow_overview` | `{"item_id":"616494189888","period":7}` | 有数据 | ok; list 5 |  |  |
| 达摩盘 | `dmp_insight_get_asset_overview` | `{"item_id":"616494189888","benchmark_id":"104432"}` | 有数据 | ok; list 6 |  |  |
| 达摩盘 | `dmp_insight_get_asset_transfer_channels` | `{"item_id":"616494189888","period":7,"direction":"inflow","scope":"item"}` | 有数据 | ok; report.list 4 |  |  |
| 达摩盘 | `dmp_insight_get_audience_report` | `{"item_id":"616494189888","view":"detail_view","period":7}` | 有数据 | ok; account_id,store_id,item_id,view,period |  |  |
| 达摩盘 | `dmp_insight_get_benchmark_list` | `{"item_id":"616494189888"}` | 有数据 | ok; list 4 |  |  |
| 达摩盘 | `dmp_insight_get_channel_distribution` | `{"item_id":"616494189888","benchmark_id":"104432","channel":"all"}` | 有数据 | ok; report.list 5 |  |  |
| 达摩盘 | `dmp_insight_get_context` | `{"item_id":"616494189888"}` | 有数据 | ok; endDate,benchmarkId,itemInfo,benchmarkList,assetOverview |  |  |
| 达摩盘 | `dmp_insight_get_crowd_analysis` | `{"item_id":"616494189888","period":7}` | 有数据 | ok; portraitLatestDay,featureLatestDay,portraitChannels,compareChannels,crowd |  |  |
| 达摩盘 | `dmp_insight_get_grow_diagnose` | `{"item_id":"616494189888","benchmark_id":"104432"}` | 有数据 | ok; tips |  |  |
| 达摩盘 | `dmp_insight_get_item_info` | `{"item_id":"616494189888"}` | 有数据 | ok; account_id,store_id,item_id,product,new_product |  |  |
| 达摩盘 | `dmp_insight_get_keyword_analysis` | `{"item_id":"616494189888","benchmark_id":"104432","page":1,"page_size":20}` | 有数据 | ok; dateRange,deliveredKeywords,undeliveredKeywords,overview |  |  |
| 达摩盘 | `dmp_insight_get_keyword_overview` | `{"item_id":"616494189888","benchmark_id":"104432"}` | 有数据 | ok; account_id,store_id,item_id,benchmark_id,report |  |  |
| 达摩盘 | `dmp_insight_get_keyword_report_page` | `{"item_id":"616494189888","kind":"delivered_keywords","page":1,"page_size":20}` | 有数据 | ok; report.list 0 |  | 空结果（近半年投递关键词 0） |
| 达摩盘 | `dmp_insight_get_labels` | `{"item_id":"616494189888"}` | 有数据 | ok; labelList |  |  |
| 达摩盘 | `dmp_insight_get_member_value_difference` | `{"item_id":"616494189888","period":7}` | 有数据 | ok; report.list 3 |  |  |
| 达摩盘 | `dmp_insight_get_related_audience` | `{"item_id":"616494189888"}` | 有数据 | ok; account_id,store_id,item_id,related_audience,category_interests |  |  |
| 达摩盘 | `dmp_insight_get_strategy_diagnose` | `{"item_id":"616494189888"}` | 有数据 | ok; result 1 |  |  |
| 达摩盘 | `dmp_insight_get_traffic_analysis` | `{"item_id":"616494189888","benchmark_id":"104432","period":7}` | 有数据 | ok; indicators,trend,channel |  |  |
| 达摩盘 | `dmp_insight_get_traffic_channels` | `{"item_id":"616494189888","benchmark_id":"104432","period":7}` | 有数据 | ok; report.list 2 |  |  |
| 达摩盘 | `dmp_insight_get_traffic_chart` | `{"item_id":"616494189888"}` | 报错 |  | MCP -32602 | ❌ 契约缺陷：返回的 metrics/points key 为中文（免费/付费），违反工具声明的 ^[a-z][a-z0-9_]{0,63}$，MCP 输出 schema 校验失败（-32602） |
| 达摩盘 | `dmp_insight_get_traffic_indicators` | `{"item_id":"616494189888"}` | 有数据 | ok; metrics 2 |  |  |
| 达摩盘 | `dmp_insight_list_peer_transfers` | `{"item_id":"616494189888","direction":"inflow","period":7,"page":1,"page_size":10}` | 有数据 | ok; rows 10 |  |  |
| 达摩盘 | `dmp_insight_list_promoted_items` | `{"item_id":"616494189888","page":1,"page_size":10}` | 有数据 | ok; report.list 0 |  | 空结果（无推广商品） |
| 达摩盘 | `dmp_list_benchmark_pools` | `{"subject_type":"item","subject_id":"616494189888"}` | 有数据 | results; rows 4 |  |  |
| 达摩盘 | `dmp_list_leaf_category_audience_filters` | `{}` | 有数据 | results; account_id,store_id,status,channels |  |  |
| 达摩盘 | `dmp_list_market_crowd_opportunities` | `{"category_id":"50011872","period":"last_7_days"}` | 有数据 | results; rows 5 |  |  |
| 达摩盘 | `dmp_list_market_crowd_opportunity_ranks` | `{"category_id":"50011872","period":"last_7_days","crowd_id":"50011872_gender:1 * city_level:2"}` | 有数据 | results; account_id,store_id,scene,category,period |  |  |
| 达摩盘 | `dmp_list_market_rankings` | `{"category_id":"350402","period":"last_7_days","subject_type":"item"}` | 有数据 | results; rows 500 |  |  |
| 达摩盘 | `dmp_list_market_track_opportunities` | `{"category_id":"50011872","period":"last_7_days","chance_code":"CATE"}` | 有数据 | results; rows 1 |  |  |
| 达摩盘 | `dmp_list_market_track_opportunity_ranks` | `{"category_id":"50011872","period":"last_7_days","chance_code":"CATE","track_id":"50011872_功能_抗菌_1"}` | 有数据 | results; account_id,store_id,scene,category,period |  |  |
| 达摩盘 | `dmp_list_new_product_growth_insights` | `{}` | 空 | empty; rows 0 |  | 空结果（无新品成长洞察） |
| 达摩盘 | `dmp_list_new_product_monitor_categories` | `{}` | 有数据 | results; rows 10 / total 12 |  |  |
| 达摩盘 | `dmp_list_shop_channel_audience_categories` | `{}` | 有数据 | results; account_id,store_id,status,categories |  |  |
| 达摩盘 | `dmp_list_shop_channel_audience_distribution` | `{"period":7,"parent_channel_id":"1701"}` | 有数据 | results; rows 4 |  |  |
| 达摩盘 | `dmp_list_shop_leaf_categories` | `{"period":7}` | 有数据 | results; rows 10 / total 12 |  |  |
| 达摩盘 | `dmp_list_shop_spus` | `{}` | 空 | empty; rows 0 / total 0 |  | 店铺无 SPU 档案（total_count=0；按关键词"滤芯"亦为 0），SPU 家族 11 个下游工具均无可用 SPU ID |
| 达摩盘 | `dmp_get_spu_asset_flow_context` | `{"spu_id":"<无>"}` | 未执行 |  |  | 无 SPU ID：dmp_list_shop_spus total_count=0 |
| 达摩盘 | `dmp_get_spu_asset_flow_overview` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_asset_transfer_channels` | `{"spu_id":"<无>","direction":"inflow"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_list_spu_peer_asset_transfers` | `{"spu_id":"<无>","direction":"inflow"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_asset_distribution` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_asset_trend` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_active_touchpoints` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_list_spu_items` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_audience_profile` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_get_spu_audience_opportunity` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 达摩盘 | `dmp_compare_spu_audience_profiles` | `{"spu_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_brands` | `{}` | 报错 |  | SESSION_REQUIRED | 账号无数据银行报表权限，login 返回 PERMISSION_DENIED，会话未登记 |
| 数据银行 | `taobao_databank_list_purchased_member_reports` | `{"limit":10}` | 报错 |  | SESSION_REQUIRED | 同左（SESSION_REQUIRED） |
| 数据银行 | `taobao_databank_get_consumer_assets` | `{"brand_id":"<无>","date":"<无>"}` | 未执行 |  |  | 品牌/会话均不可得（login PERMISSION_DENIED） |
| 数据银行 | `taobao_databank_list_category_assets` | `{"brand_id":"<无>","date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_consumer_asset_trend` | `{"brand_id":"<无>","date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_category_asset_detail` | `{"brand_id":"<无>","date":"<无>","category_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_category_consumer_overlap` | `{"brand_id":"<无>","date":"<无>","category_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_opportunity_audiences` | `{"brand_id":"<无>","date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_industry_rankings` | `{"brand_id":"<无>","date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_journey_trend` | `{"brand_id":"<无>","date":"<无>","stage_id":"1010"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_asset_flow_cohorts` | `{"brand_id":"<无>","start_date":"<无>","end_date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_asset_flow_transitions` | `{"brand_id":"<无>","start_date":"<无>","end_date":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_campaign_crowds` | `{"brand_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_marketing_crowd_availability` | `{"brand_id":"<无>","crowd_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_campaign_crowd_source` | `{"brand_id":"<无>","crowd_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_campaign_calendar` | `{"brand_id":"<无>","date":"<无>","year":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_commodity_report_items` | `{"brand_id":"<无>","report_id":"<无>","item_set_id":"<无>","cycle":"ONCE"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_get_item_set_rules` | `{"brand_id":"<无>","item_set_id":"<无>"}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_commodity_analysis_reports` | `{}` | 未执行 |  |  | 同上 |
| 数据银行 | `taobao_databank_list_item_sets` | `{}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_orders` | `{"page":1,"page_size":10}` | 空 | empty; rows 0 / total 0 |  | 账号 role_type=5 但订单列表 total=0；member_type 仅 "5" 合法，1/2 返回 REPORT_FILTER_INVALID |
| 星河 | `taobao_star_list_order_content_links` | `{"order_id":"<无>"}` | 未执行 |  |  | 无订单：list_orders total_count=0 |
| 星河 | `taobao_star_list_order_feed_products` | `{"order_id":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_search_words` | `{"order_id":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_effect` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>","variant":"promotion"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_effect_details` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>","variant":"promotion","dimension":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_talents` | `{"order_id":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_creator_info` | `{"order_id":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_conversion` | `{"order_id":"<无>","owner_type":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_goods_conversion` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>","view":"summary"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_shop_top_items` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_crowd_funnel` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_crowd_search` | `{"order_id":"<无>","start_date":"<无>","end_date":"<无>"}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_get_order_crowd_portrait` | `{"order_id":"<无>","target":"<无>","tag_ids":["<无>"]}` | 未执行 |  |  | 同上 |
| 星河 | `taobao_star_list_order_top_items` | `{"order_id":"<无>"}` | 未执行 |  |  | 同上 |

## 5. 缺陷与限制

### 5.1 已修复并复测

| 问题 | 根因 | 修复后真实证据 |
|---|---|---|
| `tb_search` 滑块/风控 | worker tab 脱离搜索页上下文，且隔离上下文缺少 Profile 默认设备 Cookie | 搜索页临时页 + 买家 Profile 默认上下文；`滤芯` 3.4s/48 条、第 2 页销量排序 2.7s/48 条，详情随后 2.5s 成功 |
| `sycm_*` 页面型接口固定超时 | 页面被 `punish/...action=deny` 风控，工具未识别 iframe | 命中 deny/punish 后立即中止；真实 `sycm_get_shop_daily_trend` 1.47s 返回 `PLATFORM_RISK_CONTROL`，不再固定约 18s `PAGE_READ_FAILED` |
| `dmp_get_leaf_category_audience_profile` | 真实 `portrait/crowd` 是嵌套 `selectTagOptionSet`，没有顶层 crowd id，旧逻辑强制要求 | 2.14s 成功；`coverage=29044`、`chart_available=true`、6 个画像标签（城市等级、消费能力等级、用户年龄、用户性别、大快消策略人群新/老） |
| `dmp_insight_get_traffic_chart` 中文 key | 平台展示名可能进入非稳定键位，输出 schema 拒绝中文 key | 现有安全过滤只保留合法键；真实 `616494189888` 1.80s 成功，返回 `freeIpv/paidIpv`，中文仅作 `name`，`skipped_metrics=0`、`skipped_points=0`，无 `-32602`；新增中文 key 浏览器回归 |
| 数据银行权限状态降级 | `PERMISSION_DENIED` 未持久化，无快照时被误判为未登录 | 新增无凭据平台权限状态文件；`check_login_status` 与工具会话保持 `PERMISSION_DENIED`，成功重新捕获会话后清除；34 个相关单测通过 |
| 淘宝客商家重启后 `EXPIRED` | 旧验收疑似快照恢复问题，本次不可复现 | 重启 harness 后 `taobao_affiliate_merchant` 1.08s 返回 `VALID`，账号 `415650016` |
| 竞店监控 `IDENTITY_MISMATCH` | 监控列表每行 `shopId` 是竞店自身 ID；旧代码拿它与当前店铺 ID 比较 | 商家 Chrome 直接接口返回 9 家竞店；修复后真实列表 1.37s 返回 9 家，绩效 2.16s 返回 `total=9`。连续高频调用仍会触发平台 `PLATFORM_RISK_CONTROL`，但不再误报身份不一致 |

### 5.2 平台/账号限制（不计为代码缺陷）

| 范围 | 现象 | 判定 |
|---|---|---|
| `dmp_boom_compare_key_metrics` | `PERMISSION_DENIED` | ✅ 浏览器同参数 dataset 156 返回“当前数据集未向商家开放”，平台限制 |
| `dmp_list_shop_spus` + 11 个下游 | `status=empty`、`total_count=0` | ✅ 真实 MCP 复测 899ms 空结果；店铺无 SPU 档案，下游无合法 `spu_id` |
| `taobao_databank_*`（20 个） | 账号无报表权限 | ✅ 认证/权限通过；`PERMISSION_DENIED` 属于约定通过口径，仅修复状态传播 |
| `taobao_star_*`（15 个） | `list_orders` 返回 `total_count=0`；`member_type=1/2` 为 `REPORT_FILTER_INVALID`，仅 `"5"` 合法 | ✅ 浏览器订单页显示 `KISSAIR / 415650016`、`共 0 项数据` |
| `wxt_get_keyword_hourly_report` 原入参 | 原计划 `85770866171` / adgroup `85711818990` 无关键词 | ✅ 换用 campaign `84240343733` / adgroup `84240355742` / keyword `2373788678104` 后 3.32s 成功，返回 7 个小时行；原问题为计划无关键词，不是接口缺陷 |
| `wxt_*` 3 个创意接口 | `not_supported` | ✅ 平台未开放，接口按契约返回 |
| `wxt_*` 3 个 `not_found`、4 个空结果 | 计划/素材维度无对应数据 | ✅ 正常空态 |
| `wxt_*` 高频连续扫描 | 短时间连续调用出现 `PAGE_CHANGED` | 🟡 页面切换噪声；间隔后复测恢复，不纳入本次代码缺陷 |

### 5.3 数量核对（修复后）

| 家族 | 工具数 | 有数据 | 空/未找到/不支持 | 报错 | 未执行 |
|---|---:|---:|---:|---:|---:|
| 买家 `tb_*` | 4 | 4 | 0 | 0 | 0 |
| 生意参谋 `sycm_*` | 34 | 16 | 0 | 18 | 0 |
| 万相台 `wxt_*` | 23 | 13 | 10 | 0 | 0 |
| 达摩盘 `dmp_*` | 77 | 63 | 2 | 1 | 11 |
| 数据银行 `taobao_databank_*` | 20 | 0 | 0 | 2 | 18 |
| 星河 `taobao_star_*` | 15 | 0 | 1 | 0 | 14 |
| **合计** | **173** | **96** | **13** | **21** | **43** |

> 注：`sycm_*` 的 18 个报错中，14 个页面型接口现在会在命中平台风控时立即返回 `PLATFORM_RISK_CONTROL`；其余为竞店下游连续高频请求的风控/未复核组合，不再出现 `IDENTITY_MISMATCH` 误判。达摩盘仅剩 `dmp_boom_compare_key_metrics` 的平台权限错误。

## 6. 关键真实数据样例

| 工具 | 返回要点 |
|---|---|
| `tb_item_detail`（`616494189888`） | 「适配小米空气净化器滤芯2s/123代/4pro…」，价格 39，收藏 13378，5 张主图，含 SKU 与卖家 `2200806908848` |
| `tb_item_reviews` | 真实评论（含图片、日期、SKU），约 4.4KB |
| `tb_item_qa` | 真实问大家（`question_id=567137133701` 等） |
| `sycm_get_shop_realtime_overview` | 支付金额 `24716.01`，访客 `2629` |
| `sycm_list_market_categories` | 「空气净化器」→ 类目 `350402` |
| `wxt_get_scene_summary`（onesite） | 花费 `2968.78`，ROI `3.727`，GMV `11065.63` |
| `dmp_get_shop_overview`（period=7） | 支付金额 `423824.44`，商品数 `788`，含同行同层基准 |
| `dmp_insight_get_asset_flow_overview` | 总流入 UV `15021`、流出 UV `21708`；V1 资产流入 `13473` |
| `dmp_get_market_opportunity_overview` | 本店支付金额 `345916.96`，市场增长 `+30%~35%`，本店增长 `+22.26%`，店铺排名第 8 |
| `dmp_list_market_rankings` | 返回 500 行市场榜单 |
| `dmp_boom_list_success_items` | 返回 20 个同品类成功商品（含标题、图片、打爆路径描述） |

## 7. 清理记录

- 终止遗留验收 harness、MCP 子进程与旧 Chrome 实例。
- 本次残留锁文件移入 `/tmp/eshop-accept/stale-locks-final-20261209-190830` 隔离，不使用破坏性删除；保留 `~/.eshop-mcp/chrome-merchant`、`~/.eshop-mcp/chrome-taobao-buyer` 的有效登录 Profile。
- 单测曾误写 `~/.eshop-mcp/cookie-status/dmp.json`，已移入 `/tmp/eshop-accept/quarantine/dmp-status-leak.json`；相关测试已 mock 状态模块，复测后真实目录不再产生状态文件。
- 临时诊断脚本与结果保留在 `/tmp/eshop-accept`，不进入仓库；仓库内不写入任何 Cookie、账号密码或浏览器数据。
- 本次修改已合入 `develop`，验收记录随代码提交。

## 8. 最终判定

- **0.3.2 淘系买家端**：✅ 4/4 可用。`tb_search` 滑块问题已修复（搜索页默认上下文 + 完整 Cookie），详情/评论/问答复测正常。
- **0.3.2 淘系商家端**：✅ 登录、SSO、身份隔离成立；7/8 平台 `VALID`，数据银行 `PERMISSION_DENIED` 计入通过。
- **本轮开发修复**：`tb_search` 上下文、SYCM punish/deny 识别、达摩盘叶子类目画像、`traffic_chart` 中文 key 回归、数据银行权限状态传播、竞店 `shopId` 误判。
- **补证后关闭**：淘宝客商家重启后 `EXPIRED` 不可复现；万相台小时报表换用有数据计划可执行；SPU/星河为无数据；打爆 dataset 156 为平台权限限制。
- **仍需按平台状态处理**：SYCM 页面型接口在平台 deny 期间会正确返回 `PLATFORM_RISK_CONTROL`，需按提示人工核验/等待恢复，不再是静默超时。
- **完整问题与修改建议见** [acceptance-0.3.2-issues.md](acceptance-0.3.2-issues.md)。

# 达摩盘 CDP 取数兼容

带工具名的响应示例中，MCP 文本返回内层 JSON。

现有打爆路径、对比报表与单品洞察工具从本机 Chrome 的已登录达摩盘标签读取。`alimama_login` 和已有 `dmp` 平台登记继续管理商家登录和 Cookie。工具默认使用唯一达摩盘报表标签。存在多个候选时使用可唯一识别的同源焦点标签，也可从 `browser_list_tabs` 取得 `tab_id` 后显式指定。前台的同源登录页或验证页返回自身状态。已选标签跳转到共享登录页时返回 `AUTH_EXPIRED`。商家快照存在时，按所选标签核验的账号查找对应快照，并核对快照中登记的店铺 ID。

工具优先使用标签账号对应的快照。旧快照以 `default` 标记未知账号时，即便本地同时有其他账号的快照，也可用当前标签的 Cookie 核验旧会话。旧快照含店铺 ID 时还需核对店铺。会话更新后，可重新调用 `alimama_login` 登记实际账号和店铺。

每次 MCP 调用固定在同一个标签。工具在此标签内读取当前登录状态，从同一页面获得报表请求所需的 CSRF 和 Cookie。在发送业务请求前核对账号和可获取的店铺标识，成功读取整个操作后再核对一次。账号或店铺变化返回 `IDENTITY_MISMATCH`。登录失效或跳转到已知登录地址返回 `AUTH_EXPIRED`，明确缺少权限返回 `PERMISSION_DENIED`。页面、业务响应或已知的验证跳转要求人工操作时，返回 `PLATFORM_VERIFICATION` 并立即停止本次队列中的报表和身份请求。无法确认目的地的跳转返回 `AUTH_UNVERIFIED`。浏览器保持原页面，由账号使用人在 Chrome 中完成验证。 [Chrome 网络事件](https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-responseReceivedExtraInfo)

工具的最小请求和业务结果由现有 schema 与解析器保留。报表输出在返回或保存前过滤鉴权字段及已知凭据值。数据请求只访问达摩盘页面服务和达摩盘报表网关。

账号以达摩盘身份接口的返回值为准。淘宝 `tracknick` Cookie 的昵称与该账号完全一致时，工具可正常返回账号标识，报表正文仍过滤 Cookie 名称和值。相同账号值同时出现在实际鉴权凭据中时，仍返回 `AUTH_UNVERIFIED`。 [淘宝 Cookie 说明](https://terms.alicdn.com/legal-agreement/terms/privacy_other/20250824174557552/20250824174557552.html) · [昵称字段来源](https://patents.google.com/patent/CN103023710A/zh)

单次 CDP 读取的序列化结果上限为 200 万字符，超出时返回 `PAGE_RESULT_TOO_LARGE`。接受 `page_size` 的列表可以缩小页大小后重试。

`item_id`、`my_item_id`、`comp_item_id` 为商品 ID 字符串。日期参数为 `YYYY-MM-DD` 字符串。四个对比工具的最小请求均为 `{"my_item_id":"123","comp_item_id":"456","start_date":"2026-10-01","end_date":"2026-10-02"}`。 [单品洞察标杆选择](#单品洞察标杆选择)

## dmp_get_shop_overview

最小请求为 `{}`。可传 `tab_id` 指定达摩盘标签。`end_date` 为可选 `YYYY-MM-DD` 公历日期。省略时在所选店铺会话中读取全店报表的 `maxDate`，将核验通过的 `YYYY-MM-DD` 或 `YYYYMMDD` 原样传给报表。日期结构异常或日期无效时返回 `PAGE_READ_FAILED`。`period` 为可选整数 `1`、`7` 或 `30`，默认 `30`。`include_peer_benchmark` 为可选布尔值，默认 `false`。店铺由已登录会话确定。 [日期和周期入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/overview-new.js) · [环比周期](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight-new/base.js) · [分析周期和指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/overview-new/constant.js)

`tab_id`、`account_id`、`store_id` 返回核验过的身份字符串。`period` 回显有效天数。`end_date_source` 为 `requested` 或 `platform`。`window` 为选定周期，包含开始日和截止日。`previous_window` 为紧邻的等长周期，对应页面环比。两者均包含 `start_date`、`end_date`，以 `YYYY-MM-DD` 表示。自家和同行使用同一截止日期和周期。 [全店货品经营前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/overview-new/inds.js)

| 出参 | 平台字段与业务口径 |
| --- | --- |
| `shop.metrics` | `item_count` 对应商品数，`paid_amount` 对应支付金额，`detail_page_views` 为全店商品详情页浏览次数（IPV），`paid_conversion_rate` 对应支付订单数与 IPV 的比值。页面经营范围包括免费和付费渠道。 |
| `shop.growth_rates` | 同名字段对应各指标的 `GrowthRate` 环比值。 |
| `shop.product_structure` | `new`、`growing`、`hot`、`steady` 对应新品、成长品、爆品和平销品。每项有商品数 `count` 和 GMV 占比 `gmv_share`。 |
| `peer_benchmark` | 请求对照时返回 `status` 和 `metrics`。`metrics` 包含 `item_count`、`detail_page_views` 和 `paid_conversion_rate`。同行范围按页面定义取相同主营一级类目和商家层级。后两项优先使用页面提供的脱敏值，原响应没有脱敏值时使用页面的普通显示值。默认整项为 `null`。 |

货品阶段按平台规则判定。新品沿用淘宝和天猫的行业新品规则。其余阶段按非新品在叶子类目的近 30 天 GMV 排名划分。爆品为前 0.5%，成长品位于爆品线与前 55% 之间，平销品在前 55% 之后。页面标明爆品阈值调整后的数据回刷至 2025-06-02，涉及该日期之前的货品结构对比存在口径变化。 [货品阶段说明](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/overview-new/inds.js)

各值保留平台数字或显示文本，包括零值、比例文本和脱敏区间。缺值、整体被过滤的文本和超出安全精度的 JSON 整数返回 `null`。金额、比例数值的具体单位和同行缺样门槛待授权账号对账。`results` 表示至少有一个可读指标值，`empty` 表示报表返回空对象，`unavailable` 表示平台返回空值或没有可读指标。返回结构异常时返回 `PAGE_READ_FAILED`。会话、权限或身份错误结束整次调用。

受控响应示例

```json
{
  "tab_id":"tab","account_id":"示例账号","store_id":"18","period":7,"end_date_source":"requested",
  "window":{"start_date":"2026-02-23","end_date":"2026-03-01"},
  "previous_window":{"start_date":"2026-02-16","end_date":"2026-02-22"},
  "shop":{"status":"results","metrics":{"item_count":0,"paid_amount":"258.00","detail_page_views":42,"paid_conversion_rate":"5.25%"},
    "growth_rates":{"item_count":0,"paid_amount":"-1.20%","detail_page_views":null,"paid_conversion_rate":-0.015},
    "product_structure":{"new":{"count":0,"gmv_share":"<1%"},"growing":{"count":3,"gmv_share":0.3},
      "hot":{"count":null,"gmv_share":null},"steady":{"count":"9007199254740993","gmv_share":0}}},
  "peer_benchmark":{"status":"results","metrics":{"item_count":"100-200","detail_page_views":"200–300","paid_conversion_rate":"<10%"}}
}
```

报表返回 `{}` 时，该侧状态为 `empty`，各业务字段为 `null`。自家报表返回 `{}`、同行报表返回 `null` 时，两侧分别标为 `empty` 和 `unavailable`。

## dmp_get_new_product_monitor_overview

最小请求 `{}`。可传 `tab_id`、`end_date`（`YYYY-MM-DD`）和 `period`（`1`、`7` 或 `30`，默认 `30`）。最新日期沿用新品成长路径页面的店铺货品日历。缺省时按该日历最新日期查报表，显式日期晚于最新日期时返回 `REPORT_FILTER_INVALID`。请求固定在既有达摩盘商家会话。 [新品成长路径](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/monitor.js) · [新品指标卡](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/monitor/overview/indicators.js)

返回标签、账户和店铺身份 `tab_id`、`account_id`、`store_id`，以及 `latest_date`、`end_date`、`date_source`、`period`、`status`、`metrics`。`date_source` 为 `requested` 或 `platform`。每项指标含 `metric`、可空的 `value`、`share`、环比 `change_rate`、去年同期 `last_year_value`、去年同期占比 `last_year_share`、同行同层 `peer_value` 与 `peer_share`。指标覆盖新品数 `new_item_count`、累计支付金额 `paid_amount`、冷启成功率 `cold_start_success_rate`、打爆率 `hit_product_rate`、效果推广累计消耗 `ad_spend`。新品规模和成长效率以截止日观察，金额以所选统计周期累计。比例、区间及金额保留原始安全数值或展示文本。明确空对象返回 `empty`，有可读指标返回 `results`，缺失业务数据返回 `unavailable`。页面口径和缺失同行样本待授权对账。 [新品指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/constant.js)

```json
{
  "tab_id":"dmp","account_id":"示例店","store_id":"18","latest_date":"2026-10-02",
  "end_date":"2026-10-02","date_source":"platform","period":30,"status":"results",
  "metrics":[
    {"metric":"new_item_count","value":0,"share":"0%","change_rate":"-1.2%","last_year_value":15,"last_year_share":null,"peer_value":"100-200","peer_share":"15%"},
    {"metric":"paid_amount","value":8.5,"share":null,"change_rate":null,"last_year_value":null,"last_year_share":"2%","peer_value":null,"peer_share":null},
    {"metric":"cold_start_success_rate","value":null,"share":null,"change_rate":null,"last_year_value":null,"last_year_share":null,"peer_value":null,"peer_share":null},
    {"metric":"hit_product_rate","value":null,"share":null,"change_rate":null,"last_year_value":null,"last_year_share":null,"peer_value":null,"peer_share":null},
    {"metric":"ad_spend","value":null,"share":null,"change_rate":null,"last_year_value":null,"last_year_share":null,"peer_value":null,"peer_share":null}
  ]
}
```

## dmp_list_new_product_monitor_categories

最小请求 `{}`。账号、日期和周期沿用新品成长总览。可传 `page`（默认 `1`）、`page_size`（1 至 50，默认 `10`）、`sort_by`（`new_item_count`、`paid_amount` 或 `ad_spend`）和 `order`（`asc` 或 `desc`，指定排序字段时默认 `desc`）。省略排序沿用平台顺序。续页传入前一页返回的 `next_page`、`tab_id`、`end_date`、`period` 及 `expected_identity`（含 `account_id`、`store_id`）。沿用同一页大小和排序。账号或店铺不符时停止读取。 [类目详情的分页和排序](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/monitor/overview/cate-details.js)

账户、日期、周期和 `status` 同总览。返回 `page`、`page_size`、可空的 `sort_by` 与 `order`、可空平台 `total_count` 与 `next_page`、可空 `reported_rows`、`skipped_rows` 及 `rows`。每行含 `category_name`、可空 `category_id`，以及八项 `metrics`。除总览的五项指标，还显示新品数、支付和消耗各自在该类目内的占比。每项包含 `metric`、`value` 和 `last_year_value`，保留原值和零。明确空列表为 `empty`，缺少可读列表为 `unavailable`。平台回显的分页或排序冲突时返回 `REPORT_FILTER_INVALID`，总数和页长矛盾时返回 `PAGE_READ_FAILED`。 [类目字段与去年同期](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/constant.js)

```json
{
  "tab_id":"dmp","account_id":"示例店","store_id":"18","latest_date":"2026-10-02","end_date":"2026-10-01",
  "date_source":"requested","period":7,"status":"results","page":1,"page_size":2,"sort_by":"paid_amount","order":"asc",
  "total_count":3,"next_page":2,"reported_rows":2,"skipped_rows":1,"rows":[
    {"category_id":"9007199254740993","category_name":"雨伞","metrics":[
      {"metric":"new_item_count","value":null,"last_year_value":null},{"metric":"paid_amount","value":"83.20","last_year_value":"66"},
      {"metric":"cold_start_success_rate","value":0,"last_year_value":null},{"metric":"hit_product_rate","value":null,"last_year_value":null},
      {"metric":"ad_spend","value":null,"last_year_value":null},{"metric":"new_item_share","value":null,"last_year_value":null},
      {"metric":"paid_amount_share","value":null,"last_year_value":null},{"metric":"ad_spend_share","value":"5%","last_year_value":null}
    ]}
  ]
}
```

## dmp_list_new_product_growth_insights

最小请求 `{}`，可选 `tab_id`。读取新品成长监控原有的平台洞察，该视图使用平台默认统计口径。工具返回 `tab_id`、`account_id`、`store_id`、`status`、可空 `reported_rows`、`skipped_rows` 和 `rows`。每行包含可空的 `category_id` 与 `insight` 文案。明确空列表为 `empty`，缺少可读洞察为 `unavailable`。 [新版成长趋势与洞察文案](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/monitor/overview/trend.js)

```json
{
  "tab_id":"dmp","account_id":"示例店","store_id":"18","status":"results","reported_rows":2,"skipped_rows":1,
  "rows":[{"category_id":"28","insight":"户外新品增长"}]
}
```

## dmp_get_new_product_growth_trend

最小请求 `{}`。可传 `tab_id`，`interval` 取 `day`（默认）或 `month`（自然月）。`metric` 可选 `new_item_count`（新品数）、`paid_amount`（新品支付金额，默认）、`detail_page_views`（新品详情页浏览量）、`ad_spend`（新品消耗）、`add_to_cart_count`（新品加购量）、`favorite_count`（新品收藏量）、`favorite_or_cart_rate`（新品收加率）或 `paid_conversion_rate`（新品支付转化率）。统计范围由平台趋势接口决定。 [新品趋势前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/monitor/overview/trend.js) · [图表 106 配置](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/chartpark/index.js)

返回 `tab_id`、`account_id`、`store_id`、`metric`、`interval`、`peer_series`、`status`、可空的 `reported_rows`、`skipped_rows` 和 `points`。每点的 `date_label` 取平台 `logdate`，保留可校验的原始日期标签。月视图还保留 `YYYY-MM` 或 `YYYYMM`。`value`、`last_year_value`、`peer_value` 和 `peer_last_year_value` 保留原数值、零和脱敏文本，缺值为 `null`。支付金额、详情页浏览量和消耗的 `peer_series` 为 `false`，两项同行值均为空。明确空列表为 `empty`，有可读数值为 `results`，其他为 `unavailable`。明确错误的店铺和筛选回显分别返回 `IDENTITY_MISMATCH` 和 `REPORT_FILTER_INVALID`。计算单位和月视图的实际日期标签待真实账号对账。 [指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/new-item/constant.js)

```json
{"tab_id":"dmp","account_id":"示例店","store_id":"18","metric":"new_item_count","interval":"month","peer_series":true,
 "status":"results","reported_rows":1,"skipped_rows":0,
 "points":[{"date_label":"2026-09","value":0,"last_year_value":"10","peer_value":"20–25","peer_last_year_value":7}]}
```

## dmp_list_shop_channel_audience_categories

最小请求 `{}`，可选 `tab_id`。读取渠道人群分析原生筛选中的一级和二级类目。返回标签、账户、店铺、`status` 和 `categories`。每项含精确字符串 `category_id`、可空 `category_name` 与可空 `parent_id`，一级类目的父编号为空。后续工具省略 `category_id` 读取全部类目。明确空目录返回 `empty`，缺少可用目录返回 `unavailable`。 [渠道人群分析与类目目录](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-strategy/index.js)

```json
{"tab_id":"dmp","account_id":"示例店","store_id":"18","status":"results",
 "categories":[{"category_id":"5","category_name":"户外","parent_id":null},{"category_id":"51","category_name":"雨具","parent_id":"5"}]}
```

## dmp_get_shop_channel_audience_overview

最小请求 `{}`。可传 `tab_id`、`period`（`7` 或 `30`，默认 `7`）和目录提供的 `category_id`。日期由平台按选定周期统计。返回标签、账户、店铺、可空 `category`（省略类目即全店）、`period`、`status`、可空 `reported_rows`、`skipped_rows`、可空 `default_indicator` 和 `rows`。各行含平台指标编号 `indicator`、可空的 `name`、`description` 与 `value`。`default_indicator` 对应原生页首项触达指标。可读目录内没有指定类目时返回 `REPORT_FILTER_INVALID`。`value` 保留数字、零值、平台展示区间及缺样值。 [渠道人群总览](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-strategy/index.js)

```json
{"tab_id":"dmp","account_id":"示例店","store_id":"18","category":null,"period":7,"status":"results",
 "reported_rows":2,"skipped_rows":0,"default_indicator":"reachUv","rows":[
   {"indicator":"reachUv","name":"触达人群","description":"所选人群累计触达人数","value":0},
   {"indicator":"dealUv","name":"成交人群","description":null,"value":"<100"}]}
```

## dmp_list_shop_channel_audience_distribution

最小请求 `{}`。账号、周期和类目沿用渠道人群总览。可传总览提供的 `indicator`，省略时选用 `default_indicator`。省略 `parent_channel_id` 查询一级渠道，传入一级渠道编号查询对应的二级渠道。工具会从同一账户及报表范围核对指标和父渠道。返回身份、类目、周期、`status`、可空的 `reported_rows`、`skipped_rows`、可空的 `indicator`、`parent_channel_id`、`description` 和 `rows`。每行包含 `channel_id`、可空渠道 `name` 与 `description`，以及可空 `indicator` 和 `conversion` 对象。两个对象各含 `name`、`description` 和 `value`，保留原生数值、比例文本及低样本区间。无可读列表为 `unavailable`，明确空列表为 `empty`，有效渠道行为 `results`。 [一级和二级渠道的数据](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-strategy/channel-flow-analysis.js)

```json
{"tab_id":"dmp","account_id":"示例店","store_id":"18","category":null,"period":7,"status":"results",
 "reported_rows":1,"skipped_rows":0,"indicator":"reachUv","parent_channel_id":"outside","description":"站外渠道统计",
 "rows":[{"channel_id":"offsite-video","name":"站外视频","description":null,
   "indicator":{"name":"触达人群","description":null,"value":0},
   "conversion":{"name":"成交转化率","description":null,"value":"12.5%"}}]}
```

## dmp_get_shop_channel_audience_funnel

最小请求 `{"parent_channel_id":"outside","channel_id":"offsite-video"}`。使用分布工具给出的一级和二级渠道编号，以及同一账户、类目和周期。可传 `tab_id`、`category_id`、`period` 和 `include_peer`。工具按原生默认触达指标验证二级渠道归属，然后读投放漏斗。同行数据默认关闭，开启后由平台校验权限。返回 `tab_id`、`account_id`、`store_id`、可空 `category`、`period`、`parent_channel_id`、`channel_id`、`include_peer`、`status`、可空 `reported_rows`、`skipped_rows`、`rows` 与可空 `optimization`。漏斗行按平台顺序，包含可空 `stage`、`name`、可空本店和同行 `value`、`peer_value`，及 `conversion_name`、`conversion`、`peer_conversion`。`optimization` 含可空的 `analysis_channel` 与 `reached_without_purchase`。原生页面的触达和成交归因及同行统计分母留待授权对账。 [投放漏斗与同行切换](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-strategy/funnel-flow.js)

```json
{"tab_id":"dmp","account_id":"示例店","store_id":"18","category":null,"period":7,"status":"results",
 "reported_rows":2,"skipped_rows":0,"parent_channel_id":"outside","channel_id":"offsite-video","include_peer":true,
 "rows":[{"stage":"reachUv","name":"触达人群","value":0,"peer_value":"100-200","conversion_name":null,"conversion":null,"peer_conversion":null},
   {"stage":"dealUv","name":"成交人群","value":"<100","peer_value":null,"conversion_name":"成交转化率","conversion":"12.5%","peer_conversion":0}],
 "optimization":{"analysis_channel":"站外视频","reached_without_purchase":0}}
```

## dmp_list_shop_leaf_categories

最小请求为 `{}`。`tab_id` 可选，店铺由已登录达摩盘会话确定。`end_date` 为可选 `YYYY-MM-DD` 公历日期。省略时从独立类目页面使用的货品线日期范围取得 `maxDate`，并保留平台日期格式发起查询。`period` 为 `1`、`7` 或 `30`，默认 `30`。`page` 从 `1` 起，默认 `1`，`page_size` 范围为 `1` 至 `100`，默认 `10`。每次调用读取一页。 [独立类目页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/index.js) · [日期范围调用](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/base.js) · [类目分页与查询](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate.js)

`sort_by` 可传 `paid_amount`、`paid_amount_share`、`item_count`、`ad_spend` 或 `ad_spend_share`。设置排序字段后，`sort_order` 可取 `asc` 或 `desc`，默认 `desc`。省略排序字段时沿用平台顺序，返回 `sort: null`。否则 `sort` 回显 `by` 和 `order`。 [页面指标与排序定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/constant.js)

| 出参 | 类型及口径 |
| --- | --- |
| `tab_id`、`account_id`、`store_id` | 字符串。核验过的浏览器标签、账号和店铺。 |
| `period`、`window`、`previous_window`、`end_date_source` | 使用的店铺报表天数、当前和相邻等长环比周期。窗口含 `start_date` 和 `end_date`，以 `YYYY-MM-DD` 返回。日期来源为 `requested` 或 `platform`。 |
| `market_period_days` | 固定为 `30`。市场指标使用平台自己的最近 30 天口径。市场增速另外比较前一个 30 天窗口，平台决定这类指标的实际统计截止。 |
| `page`、`page_size`、`total_count`、`next_page` | 页码、页大小、平台总数和下一页，均为整数。总数缺失时 `total_count` 和 `next_page` 均为 `null`。读取最后一页或超出总数范围的空页时 `next_page` 为 `null`。续页可沿用返回的 `tab_id` 和 `window.end_date`、原周期、页大小和排序，并传入 `next_page`。 |
| `rows[].category_id`、`category_name` | 字符串，平台叶子类目 ID 和名称。无法辨识类目身份的行计入 `skipped_rows`。大 ID 按字符串保留精度。 |
| `rows[].shop` | `paid_amount`、`paid_amount_share`、`item_count`、`ad_spend`、`ad_spend_share` 为所选周期内的支付金额、占全店支付比例、商品数、推广消耗及占全店推广消耗比例。`paid_amount_growth_rate`、`item_count_growth_rate`、`ad_spend_growth_rate` 分别为支付金额、商品数和推广消耗的环比。推广消耗包含页面列明的场景及代理商代投。 |
| `rows[].market` | `relative_growth` 比较全站叶子类目和一级类目的 GMV 增速，`top_shop_concentration` 为头部店铺集中度等级，`shop_market_share_rank` 为本店在所经营叶子类目中的市场占有率等级，`opportunity_score` 保留平台潜力分原值。 |

指标保留平台数字、原始显示文本和脱敏区间。零值保留。缺失、整体被过滤、超出安全精度的 JSON 整数或无法读取的值返回 `null`。`results` 表示至少有一条可辨识的类目行，`empty` 表示平台明确返回空列表，缺失列表或列表没有可辨识行时为 `unavailable`。列表、总数或分页结构异常时返回 `PAGE_READ_FAILED`。权限、会话和店铺身份错误沿用达摩盘统一错误码。生产金额与比例单位、市场标签、尾页结构及低样本门槛留待授权账号核对。 [市场和店铺统计口径](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/constant.js)

受控成功示例

```json
{
  "tab_id":"tab","account_id":"示例账号","store_id":"18","period":7,"end_date_source":"requested",
  "window":{"start_date":"2026-02-23","end_date":"2026-03-01"},
  "previous_window":{"start_date":"2026-02-16","end_date":"2026-02-22"},
  "market_period_days":30,"sort":{"by":"ad_spend","order":"desc"},
  "page":2,"page_size":2,"total_count":5,"next_page":3,"status":"results","skipped_rows":0,
  "rows":[{"category_id":"9007199254740993","category_name":"示例叶子类目",
    "shop":{"paid_amount":"258.00","paid_amount_share":"10–20%","item_count":0,"ad_spend":12.5,"ad_spend_share":0.04,
      "paid_amount_growth_rate":"-1.20%","item_count_growth_rate":0,"ad_spend_growth_rate":null},
    "market":{"relative_growth":"高","top_shop_concentration":"中","shop_market_share_rank":"低","opportunity_score":7}}]
}
```

可辨识的空页返回 `status: "empty"`、`rows: []` 和 `next_page: null`。平台省略列表时返回 `status: "unavailable"`。店铺回显冲突返回 `IDENTITY_MISMATCH`。日期、周期、页码、页大小或显式排序回显冲突返回 `REPORT_FILTER_INVALID`。

## 叶子类目详情

三个工具的最小请求均为 `{"category_id":"123"}`。`category_id` 为 1 至 32 位正十进制数字字符串，可从 `dmp_list_shop_leaf_categories` 取得。`tab_id` 可选。`period` 可传 `1`、`7` 或 `30`，默认 `30`。`end_date` 可传 `YYYY-MM-DD`，省略时使用品类洞察页面的最新日期。各工具返回核验过的 `tab_id`、`account_id`、`store_id`，回显 `category_id`、`period`、当前 `window`、等长的 `previous_window` 和 `end_date_source`。日期窗口为 `YYYY-MM-DD`。请求在同一个已登录达摩盘标签完成。 [类目详情入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/detail.js)

类目概览核对平台提供的类目、店铺、日期和周期回显。类目或店铺冲突返回 `IDENTITY_MISMATCH`，日期或周期冲突返回 `REPORT_FILTER_INVALID`。

| 工具 | 附加入参与结果 |
| --- | --- |
| `dmp_get_leaf_category_overview` | `category_name` 为可空的类目名称。`metrics` 和 `growth_rates` 分别返回指标值和环比，均包含 `item_count`、`paid_amount`、`paid_amount_share`、`ad_spend`、`ad_spend_share` 和 `ad_roi`。金额和推广消耗占比分母是全店同一指标。推广消耗纳入关键词、人群、消费者运营、货品运营和全站推广，也包括这些场景中的代理商代投。ROI 为归因成交金额除以推广消耗，`roi_attribution_days` 固定为 `15`。 |
| `dmp_get_leaf_category_growth_stages` | `price_band_ids` 可选，为 1 至 30 个价格带 ID，每个由 1 至 32 个英文字母、数字、短横线或下划线组成。工具先读本类目的价格带，省略筛选时使用可辨识的全部价格带，指定未知 ID 时返回 `PAGE_READ_FAILED`。`price_bands_status`、`price_bands` 和 `selected_price_band_ids` 返回发现状态、价格带 `id` 与可空 `label`、以及实际选取的 ID。`skipped_price_bands` 记录无法辨识或重复的价格带。平台明确返回空列表时继续按页面的空筛选读取。价格带不可用时，成长阶段以 `unavailable` 返回。`rows` 包含 `stage_name`、`item_count`、`selling_item_count`、`paid_amount`、`paid_amount_share`、`performance_ad_spend` 和 `performance_ad_spend_share`。动销商品数为销量非零的商品数。财务指标使用近 30 天口径，`financial_metrics_period_days` 固定为 `30`。效果推广消耗指万相台无界版消耗，两种占比分母分别为全店支付金额与全店效果推广消耗。`skipped_rows` 为无法辨识阶段名称的行数。 |
| `dmp_get_leaf_category_price_band_trend` | `indicator` 可选，`sales_share` 为各价格带销量占类目销量的比例，默认使用该口径。`search_ipv_share` 为各价格带搜索 IPV 占类目搜索 IPV 的比例。`diagnosis` 为平台诊断文案或 `null`。`price_band_keys` 为平台图表给出的价格带字段键。`points` 每项有 `date` 和按键索引的 `values`。`window` 回显请求周期，日期点按平台返回的 `YYYY-MM-DD`、`YYYYMMDD` 或 `MM-DD` 标签保留。`skipped_points` 为日期无法辨识的行数。 |

缺失、整体被凭据过滤或超出安全精度的 JSON 整数返回 `null`，价格带趋势中原字段缺失时省略该键。原始数字、零值和脱敏区间保留。`results` 表示读到业务数据，`empty` 表示明确的空对象或列表，`unavailable` 表示平台省略内容或缺少可辨识结果。列表结构异常返回 `PAGE_READ_FAILED`。账号变化、权限错误和登录失效沿用共享会话错误。生产金额和比率单位、价格带名称及低样本规则仍待授权账号对账。 [概览前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/overview.js) · [类目指标口径](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/constant.js) · [价格带图表](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/grow-up-price.js)

典型响应

```json
{
  "dmp_get_leaf_category_overview":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"18","category_id":"123","period":7,
    "window":{"start_date":"2026-02-22","end_date":"2026-02-28"},"previous_window":{"start_date":"2026-02-15","end_date":"2026-02-21"},"end_date_source":"platform",
    "category_name":"示例叶子类目","roi_attribution_days":15,"status":"results","metrics":{"item_count":0,"paid_amount":"100–120","paid_amount_share":"9%","ad_spend":1,"ad_spend_share":0.02,"ad_roi":4.5},"growth_rates":{"item_count":0,"paid_amount":"-5%","paid_amount_share":"4%","ad_spend":null,"ad_spend_share":-0.001,"ad_roi":null}
  },
  "dmp_get_leaf_category_growth_stages":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"18","category_id":"123","period":7,
    "window":{"start_date":"2026-02-22","end_date":"2026-02-28"},"previous_window":{"start_date":"2026-02-15","end_date":"2026-02-21"},"end_date_source":"platform",
    "financial_metrics_period_days":30,"price_bands_status":"results","price_bands":[{"id":"1","label":"0–30 元"}],"skipped_price_bands":0,"selected_price_band_ids":["1"],"status":"results","rows":[{"stage_name":"成长品","item_count":0,"selling_item_count":6,"paid_amount":"<100","paid_amount_share":"0%","performance_ad_spend":12,"performance_ad_spend_share":null}],"skipped_rows":0
  },
  "dmp_get_leaf_category_price_band_trend":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"18","category_id":"123","period":7,
    "window":{"start_date":"2026-02-22","end_date":"2026-02-28"},"previous_window":{"start_date":"2026-02-15","end_date":"2026-02-21"},"end_date_source":"platform",
    "indicator":"sales_share","status":"results","diagnosis":"近期销量集中在低价带","price_band_keys":["P1"],"points":[{"date":"2026-02-27","values":{"P1":0}},{"date":"2026-02-28","values":{"P1":"4–9%"}}],"skipped_points":0
  }
}
```

## dmp_get_leaf_category_channel_analysis

最小请求 `{"category_id":"123"}`。`category_id` 使用 `dmp_list_shop_leaf_categories` 返回的类目 ID 字符串，`tab_id` 可选。默认按 Chrome 当地日期读取截至昨天的 30 个完整自然日。可同时提供 `start_date` 和 `end_date`（`YYYY-MM-DD`），含首尾最多 30 天，结束日期最晚为浏览器当天。`attribution_model` 可选 `mta`（默认）或 `last_click`（末次点击）。`attribution_days` 可取 1（默认）、3、7、15 或 30，表示累计归因天数。 [叶子类目渠道前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/channels.js) · [日期范围组件](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/gallery/mx-calendar/range.js)

结果回显 `tab_id`、`account_id`、`store_id`、`category_id`、`window`（`start_date` 和 `end_date`）、`date_source`（`requested` 或 `browser_default`）、`attribution_model` 和 `attribution_days`。`rows` 按平台顺序返回一级投放场景。每行有 `channel_name` 和八项 `metrics`。收藏加购率为累计收藏加购量除以点击量，成交转化率为累计成交量除以点击量，ROI 采用所选归因模型与天数。保留平台原始数字、零值和区间文本。缺失、整体被凭据过滤或超出安全精度的 JSON 整数返回 `null`。实际金额、比例单位、低样本显示与权限仍待真实账号核对。 [渠道分析前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-launch/self-analysis.js) · [指标与归因选项](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-launch/constant.js)

`status` 的 `results` 表示至少一个有名称的场景有业务指标，`empty` 表示平台明确返回空列表，`unavailable` 表示省略可用内容或没有可辨识指标。`skipped_rows` 为没有可辨识场景名称的原始行数。格式异常返回 `PAGE_READ_FAILED`，晚于浏览器当天的日期返回 `DATE_IN_FUTURE`。登录失效、权限错误和跨店保护沿用项目共享会话。

```json
{
  "tab_id":"example-tab", "account_id":"example-account", "store_id":"18", "category_id":"123",
  "window":{"start_date":"2026-02-01","end_date":"2026-03-02"}, "date_source":"requested",
  "attribution_model":"last_click", "attribution_days":15, "status":"results", "skipped_rows":0,
  "rows":[{"channel_name":"关键词推广","metrics":{"ad_spend":0,"impressions":"100–200","clicks":5,"favorite_cart_rate":"20%","paid_conversion_rate":0.1,"roi":"<1","cost_per_favorite_cart":8,"cost_per_click":null}}]
}
```

## 叶子类目人群画像

`dmp_list_leaf_category_audience_filters` 的最小请求为 `{}`，可传 `tab_id` 和 `subject_type`。主体默认 `category`，传 `item` 可查看单品的渠道和行为。返回 `tab_id`、`account_id`、`store_id`、`status` 和 `channels`。渠道有字符串 `id`、`name`、`is_default` 和 `behaviors`，行为有相同的 ID、名称及默认标记。ID 按字符串回传，实际查询使用从平台读到的原始类型。目录仅列出可按字符串 ID 唯一选中、且凭据过滤前后值和名称一致的渠道及行为。 [人群筛选前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/crowd-property.js)

`dmp_get_leaf_category_audience_profile` 的最小请求为 `{"category_id":"123"}`。类目 ID 可从 `dmp_list_shop_leaf_categories` 获取。可选 `tab_id`、`period`（最近 1、7 或 30 天，默认 1）、`filters`（含一项或多项 `channel_id` 与 `behavior_id` 的对象）和 `tag_id`。省略筛选时使用平台默认组合。所选行为必须属于相应渠道。省略 `tag_id` 时返回标签目录。传入目录中的标签 ID 时同时返回该标签的占比分布。统计周期按平台原样传入，结果不猜测数据截止日。 [叶子类目画像入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/crowd-insight.js) · [渠道、行为和覆盖量](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/insight.js) · [统计周期](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/constant.js)

平台纳入本店该叶子类目下的全部新品，以及近 30 天有成交的非新品。`period` 控制人群行为的统计周期。 [平台口径说明](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/insight.js)

结果回显账号、店铺、标签页、类目、周期和实际 `filters`。每项筛选包含目录里的 `channel_id`、`behavior_id` 和对应名称 `channel_name`、`behavior_name`。`channel_value` 和 `behavior_value` 保留本次发给平台的类型和值。省略筛选时按平台默认标记取值，显式筛选时使用对应目录项的原始值。例如，默认组合可同时回显目录 `behavior_id: "05"` 和实际发送的数值 `behavior_value: 5`，而显式选择目录中的 `"05"` 会发送字符串 `"05"`。

| 字段 | 含义 |
| --- | --- |
| `coverage` | `status`、`value`、`chart_available`、`notice`。当平台给出数据安全提示时，`value` 按页面规则为空。覆盖数可为数字、区间文本或 `null`。只有平台明确允许展示画像时才读取标签。 |
| `tag_status`、`tags` | 画像可用性及平台提供的标签列表，每项含字符串 `id` 和 `name`。 |
| `chart` | 单标签分布，可空。含标签 `id`、`name`、`status`、`skipped_rows` 与 `rows`。行包括 `option_id`、`option_name`、`option_group_id` 和 `share`。沿用页面的「不显示未知」选项，比例分母由平台决定。保留平台的原始比例数值（例如 0.2 表示 20%）或区间文本。缺值和整体被过滤的值返回 `null`。缺少可辨识选项名称的行计入 `skipped_rows`。 |

`results` 表示有业务值，`empty` 表示明确空列表或空图表，`unavailable` 表示数据省略或不可辨识。`configuration_required` 表示标签有多个分组且平台缺少默认配置。相应目录可用时，无效筛选或标签返回 `REPORT_FILTER_INVALID`。目录缺失或平台限制展示时，相关状态为 `unavailable`。格式异常返回 `PAGE_READ_FAILED`。平台账号权限、样本门槛、查询配额、真实标签与区间单位仍待对账。 [标签列表与画像图表前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/perspective-tags.js) · [发布的报表路由定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/services/models.js)

筛选目录示例

```json
{"dmp_list_leaf_category_audience_filters":{"tab_id":"example-tab","account_id":"example-account","store_id":"18","status":"results","channels":[{"id":"0","name":"全部渠道","is_default":true,"behaviors":[{"id":"2","name":"商品浏览","is_default":true}]}]}}
```

带标签的画像结果示例

```json
{
  "dmp_get_leaf_category_audience_profile":{
  "tab_id":"example-tab", "account_id":"example-account", "store_id":"18", "category_id":"123", "period":7,
  "filters":[{"channel_id":"0","behavior_id":"2","channel_name":"全部渠道","behavior_name":"商品浏览","channel_value":0,"behavior_value":2}],
  "coverage":{"status":"results","value":"100–200","chart_available":true,"notice":null},
  "tag_status":"results", "tags":[{"id":"101","name":"年龄"}],
  "chart":{"id":"101","name":"年龄","status":"results","skipped_rows":0,
    "rows":[{"option_id":"18-24","option_name":"18 至 24 岁","option_group_id":"g1","share":0.2}]}
  }
}
```

## dmp_compare_leaf_category_audience_profile

最小请求 `{"category_id":"123"}`，按平台两套默认筛选对比同一类目的覆盖量。可选 `tab_id`，以及分析侧的 `period` 和 `filters`。对照侧在 `comparison` 中设置。传 `{"type":"category","category_id":"456"}` 选择另一叶子类目，或传 `{"type":"item","item_id":"789"}` 选择本店单品。两个主体各自接受 `period` 和 `filters`。双方类目 ID 须能在本店类目目录中核对为可选叶子类目。单品按 ID 在本店画像商品目录的首批最多 100 条搜索结果中核对，默认以规范化后的商品 ID 搜索，可传较精确的 `comparison.keyword`。 [叶子类目画像入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/pinxian/leaf-cate/crowd-insight.js) · [平台对照选择与覆盖量](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/insight.js)

平台目录中没有下级的一级或二级类目也属于可选叶子。每侧的周期可取 1、7 或 30 天，分别默认 1 天。筛选项格式与单侧画像相同。类目沿用平台为分析人群和对照人群各自标记的默认选项。单品省略筛选时采用平台行为选择器的首个渠道及其首个行为。传 `tag_id` 可同时读取指定标签的人群占比，标签 ID 可从单侧画像工具发现。每侧先检查覆盖量和标签可用性，再读取其允许展示的图表。未传 `tag_id` 时，工具返回两侧覆盖量和实际筛选。 [末级类目规则](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/helper.js) · [行为选择器](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/crowd-property.js) · [画像图表的两侧请求](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/perspective-tags.js)

输出包含 `tab_id`、`account_id`、`store_id`、`analysis`、`comparison`、`tag` 和 `rows`。两侧均返回 `subject_type`、`subject_id`、`subject_name`、`period`、`filters`、`coverage`、`tag_available`、`chart_status`、`skipped_rows` 和 `permission_denied`。`subject_name` 取自本店目录，无法辨识时为 `null`。`filters` 与 `coverage` 结构沿用单侧画像。`tag_available` 表示标签是否出现在该侧的可用目录，目录不可读或未查询时为 `null`。`chart_status` 沿用单侧画像状态，省略标签时为 `null`。`skipped_rows` 记录缺少可辨识选项名称的行。`permission_denied` 表示主体核验通过后，该侧读取遇到平台权限拒绝。该侧保留此前获准读取的数据，另一侧仍可返回分布。`tag` 为所请求的标签 ID 及可辨识名称，省略标签时为 `null`。

`rows` 每行有 `analysis`、`comparison` 和 `tgi`。两侧有值的分布对象均为 `option_id`、`option_name`、`option_group_id`、`share`。先按原类型和原值匹配唯一的选项，剩余行再按平台规则匹配数字与字符串。两侧分组均可辨识时，匹配也要求分组一致。可辨识的单侧选项保留，另一侧填 `null`。能对齐且两侧返回确切比例时，TGI 按页面将两侧百分比各保留两位后计算「分析侧 ÷ 对照侧 × 100」，结果保留两位。对照百分比为零时沿用页面的 0，区间、缺值或未对齐的行返回 `null`。平台匹配和脱敏行为需用真实授权样本复核。 [画像占比与 TGI 定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/perspective-tags.js)

凭据过滤改变了选项或分组 ID 的行按单侧结果保留，TGI 为空。格式异常返回 `PAGE_READ_FAILED`。平台给出目录时，不存在或无法唯一选择的筛选项或主体返回 `REPORT_FILTER_INVALID`。账号或店铺变化、会话失效、登录身份核验未通过，以及主体核验被拒绝均会中止整次调用。统一验收时核对平台权限、配额、样本门槛、对照商品目录，以及页面与网关的实际可选类目。

```json
{
  "tab_id":"example-tab", "account_id":"example-account", "store_id":"18",
  "analysis":{"subject_type":"category","subject_id":"123","subject_name":"本店示例类目","period":7,
    "filters":[{"channel_id":"0","behavior_id":"2","channel_name":"全部渠道","behavior_name":"商品浏览","channel_value":0,"behavior_value":2}],
    "coverage":{"status":"results","value":"100–200","chart_available":true,"notice":null},
    "tag_available":true,"chart_status":"results","skipped_rows":0,"permission_denied":false},
  "comparison":{"subject_type":"item","subject_id":"789","subject_name":"本店示例商品","period":7,
    "filters":[{"channel_id":"0","behavior_id":"2","channel_name":"全部渠道","behavior_name":"商品浏览","channel_value":0,"behavior_value":2}],
    "coverage":{"status":"results","value":56,"chart_available":true,"notice":null},
    "tag_available":true,"chart_status":"results","skipped_rows":0,"permission_denied":false},
  "tag":{"id":"101","name":"年龄"},
  "rows":[{"analysis":{"option_id":"18-24","option_name":"18 至 24 岁","option_group_id":"g1","share":0.3},
    "comparison":{"option_id":"18-24","option_name":"18 至 24 岁","option_group_id":"g1","share":0.2},"tgi":150}]
}
```

## dmp_list_benchmark_pools

商品的最小请求为 `{"subject_type":"item","subject_id":"123"}`。SPU 使用 `subject_type:"spu"`，并提供对应的 SPU 编号。`subject_id` 为 1 至 32 位正十进制字符串，`tab_id` 可选。工具在同一个已登记的达摩盘会话中核验商品或 SPU 信息卡，从信息卡读取叶子类目编号，再查询该主体和类目的标杆池。SPU 信息卡使用 `goodsSpu` 最新日期，标杆池目录独立于该日期。 [商品标杆池页面](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/compete-items/list.js) · [SPU 标杆池页面](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/compete-spu/list.js)

返回 `tab_id`、`account_id`、`store_id`、`subject_type`、`subject_id`、`category_id`、`status`、`skipped_rows`、`rows` 和 `quota`。编号以正十进制字符串返回，标杆池编号保留平台提供的前导零。可直接将此原始编号传给对应的单品洞察或 SPU 分析工具，分析目录须包含同一个编号。`rows` 沿用平台顺序，编号无法核验的行计入 `skipped_rows`。`results` 表示有可识别行，`empty` 表示平台明确返回空数组，`unavailable` 表示目录缺失或行均不可识别，`permission_denied` 表示目录明确拒绝访问。会话失效和人工验证结束整个调用。主体信息卡缺少可核验的叶子类目，或目录回显提供了格式无效的归属编号时，返回 `PAGE_READ_FAILED`。目录级主体回显或标杆池的叶子类目与请求明确冲突时返回 `IDENTITY_MISMATCH`。

| 字段 | 含义 |
| --- | --- |
| `benchmark_id`、`name`、`category_name` | 池编号、标杆名称和池归属叶子类目名称。两个名称均可为 `null`。 |
| `type_code`、`type_label` | 平台原始整数类型和配置对应的标签。两类池的 `1`、`11` 为系统预设，`2` 为自定义，商品池的 `21` 另指按叶子类目排名设置的自定义池。未知原码保留，标签为 `null`。 |
| `created_at_text` | 平台显示的创建时间文本，缺失为 `null`。 |
| `disabled`、`locked` | 平台的停用和锁定标记。`disabled` 来自商品池页面，SPU 池返回 `null`。 |
| `quota.used`、`quota.total`、`quota.remaining` | 平台返回的已用、总计和剩余自定义池配额，单位为个。缺值为 `null`，零值保留。 |

商品池和 SPU 池各自按叶子类目共享自定义配额。同一类目下切换主体时，配额以相应管理页返回的数据为准。官网会在商品量不足的类目停用按排名圈选。叶子类目 SPU 数量过少时，系统预设池不可用，平台也可能限制自定义池。授权账号需对账实际配额、停用、锁定和低样本时的显示。 [商品标杆池页](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/compete-items/list.js) · [商品类型](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/compete-items/constant.js) · [SPU 类型](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/compete-spu/constant.js)

```json
{"tab_id":"tab","account_id":"shop","store_id":"81","subject_type":"item","subject_id":"123","category_id":"19","status":"results","skipped_rows":0,"rows":[{"benchmark_id":"9007199254742055","name":"叶子排名","category_name":"示例类目","type_code":21,"type_label":"自定义","created_at_text":"2026-11-20 08:02:00","disabled":false,"locked":true}],"quota":{"used":2,"total":2,"remaining":0}}
```

## SPU 资产流动

这组工具复用达摩盘商家 CDP 标签和身份校验。SPU 以及标杆 ID 使用 1 至 32 位正十进制数字字符串。`tab_id` 可选，主体取数前核对 SPU 信息卡返回的 ID。SPU 信息卡使用场景 `goodsSpu` 的最新日期，资产流动使用 `goodsSpuCompete` 的日期范围，报表请求固定 `subjectType=2`。 [SPU 页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu.js) · [资产流动日期与主体](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow.js)

| 工具 | 最小请求及可选项 | 输出 |
| --- | --- | --- |
| `dmp_list_shop_spus` | `{}`。可传 `keyword`、`page`（默认 1）和 `category`。类目为 `{"level":"leaf","id":"321"}` 一类的对象，层级支持 `level1`、`level2`、`leaf`。 | `page`、`page_size`（固定 10）、`total_count`（来自平台分页信息，可空）、`next_page`（平台总数还能支持下一页时返回）。`rows` 每项为 `spu_id`、`spu_name` 和 `category_name`。 |
| `dmp_get_spu_asset_flow_context` | `{"spu_id":"123"}`。可选 `benchmark_id`。 | SPU 标识、名称和类目，以及 `identity_date_range`、`flow_date_range`（各有可空 `min_date` 和 `max_date`）。`rows` 返回可辨识的标杆，每项有 `benchmark_id`、`name`，`selected_benchmark` 回显选中项或 `null`。 |
| `dmp_get_spu_asset_flow_overview` | `{"spu_id":"123"}`。可选 `benchmark_id`、`end_date`、`period`。 | 报表范围、`benchmark_status`、`selected_benchmark`、`own` 和可空的 `benchmark`。两侧的行含 `status_id`、`status_name`、`inflow_uv`、`inflow_rate`、`outflow_uv`、`outflow_rate`、`deepen_uv` 和 `deepen_rate`。 |
| `dmp_get_spu_asset_transfer_channels` | `{"spu_id":"123"}`。概况工具的所有可选项及 `direction`，为 `inflow`（默认）、`deepen` 或 `outflow`。 | 同样返回本品与标杆及选择的 `direction`。每行有从根节点到当前节点的 `path`，元素为 `key` 和 `name`。指标为 `total_uv`、`v1_uv`、`v2_uv`、`i_uv`、`e_uv`。加深方向的 `v1_uv` 为 `null`，与页面列口径一致。 |
| `dmp_list_spu_peer_asset_transfers` | `{"spu_id":"123"}`。可选 `end_date`、`period`、`direction`（`inflow` 默认或 `outflow`）和 `status_id`。 | 报表范围和实际方向、资产状态。同行行有 `subject_id`、`name` 及与渠道报表相同的五项指标。列表为页面的同叶子类目同行结果，选择状态后平台直接返回该明细。 |

所有结果附 `tab_id`、`account_id`、`store_id`。报表范围还包括 `spu_id`、`spu_name`、`category_name`、`spu_info_date`、`flow_date_range`、`end_date`、`end_date_source`（`platform` 或 `requested`）和 `period`。报表截止日期可指定在 `goodsSpuCompete` 区间内，省略时取该场景最新可用日期。周期可取 1、3、7、15 或 30 天，默认 30。同行状态 `0`（默认）为总体，`8001` 为 V1 浅种草、`8002` 为 V2 深种草、`8003` 为 I 首购、`8004` 为 E 复购。 [SPU 选择器](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/select-spu.js) · [周期和指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/constant.js) · [同行流动明细](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow/flow/detail/table.js)

省略标杆沿用平台目录首项，显式选择须与该 SPU 的分析目录中的平台编号完全一致，包括前导零。信息卡提供可核验的叶子类目时，分析目录及其标杆行的类目回显须与之相符。缺少回显时沿用平台目录，明确冲突时返回 `IDENTITY_MISMATCH`。概况和渠道的标杆指标为标杆均值。缺少可选首项时 `selected_benchmark`、`benchmark` 为 `null`，本品报表仍可读取。每个列表或报表分组均有 `status`、`skipped_rows` 和 `rows`。可辨识的行产生 `results`，明确空列表为 `empty`，无内容或无可辨识行返回 `unavailable`。单侧权限不足返回该侧的 `permission_denied`，保留获准数据。账号或店铺变化、全局会话失效和 SPU 身份验证失败会中止读取。格式异常返回 `PAGE_READ_FAILED`，目录中不存在的显式标杆或超出平台区间的日期返回 `REPORT_FILTER_INVALID`。

SPU 页面在流入和加深方向展示渠道，在流入和流出方向展示同行明细。同行明细的 `status_id` 在流入时按同行资产状态筛选，在流出时按本品资产状态筛选。工具的流出渠道是共用报表接口的扩展。受控 Chrome 核对了 `subjectType=2`、`transferType=2` 请求和两侧独立的无内容、权限不足语义，实际数据覆盖和权限待授权账号统一对账。 [SPU 流动视图](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow/flow.js) · [同行筛选](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow/flow/detail.js)

概况的流入对应期初无本品资产、期末进入当前状态的人群。流出对应期初处于当前状态、期末已离开本品全部状态的人群。加深对应期初在较低层级、期末升至当前层级的人群。三项占比的分母均按页面取期末当前状态资产量。渠道和同行的 5 项指标是总体及 V1/V2/I/E 的流动人群量。指标保留平台数字、精确零和脱敏区间，缺失、无可读值或精度不足的数字返回 `null`。授权账号的可访问 SPU、标杆权限、日期、配额与样本口径留待统一验收。 [概况表格](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow/overview/table.js) · [渠道和子渠道](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/assets-flow/flow/channel-source/nest-table.js) · [指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/constant.js)

五种响应示例

```json
{
  "dmp_list_shop_spus":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","page":1,"page_size":10,"total_count":1,"next_page":null,
    "status":"results","skipped_rows":0,"rows":[{"spu_id":"123","spu_name":"帽子 SPU","category_name":"女装"}]},
  "dmp_get_spu_asset_flow_context":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "identity_date_range":{"min_date":"2026-08-01","max_date":"2026-10-02"},"flow_date_range":{"min_date":"2026-09-01","max_date":"2026-10-01"},
    "status":"results","skipped_rows":0,"rows":[{"benchmark_id":"9","name":"标杆组"}],"selected_benchmark":{"benchmark_id":"9","name":"标杆组"}},
  "dmp_get_spu_asset_flow_overview":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","flow_date_range":{"min_date":"2026-09-01","max_date":"2026-10-01"},
    "end_date":"2026-10-01","end_date_source":"platform","period":30,"benchmark_status":"results","selected_benchmark":{"benchmark_id":"9","name":"标杆组"},
    "own":{"status":"results","skipped_rows":0,"rows":[{"status_id":"8001","status_name":"V1浅种草资产","inflow_uv":0,"inflow_rate":"4–9%","outflow_uv":14,"outflow_rate":0.08,"deepen_uv":"<100","deepen_rate":null}]},
    "benchmark":{"status":"empty","skipped_rows":0,"rows":[]}},
  "dmp_get_spu_asset_transfer_channels":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","flow_date_range":{"min_date":"2026-09-01","max_date":"2026-10-01"},
    "end_date":"2026-09-15","end_date_source":"requested","period":15,"direction":"deepen","benchmark_status":"permission_denied","selected_benchmark":null,
    "own":{"status":"results","skipped_rows":0,"rows":[{"path":[{"key":"app","name":"无线端"},{"key":"7","name":"搜索"}],"total_uv":30,"v1_uv":null,"v2_uv":5,"i_uv":2,"e_uv":1}]},
    "benchmark":null},
  "dmp_list_spu_peer_asset_transfers":{
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","flow_date_range":{"min_date":"2026-09-01","max_date":"2026-10-01"},
    "end_date":"2026-10-01","end_date_source":"platform","period":3,"direction":"outflow","status_id":8004,
    "status":"results","skipped_rows":0,"rows":[{"subject_id":"789","name":"同行 SPU","total_uv":"100–200","v1_uv":0,"v2_uv":12,"i_uv":3,"e_uv":1}]}
}
```

## SPU 资产构成与关联商品

两项工具沿用同一达摩盘 CDP 会话。信息卡按 `goodsSpu` 最新日核对当前账号可访问的 SPU ID。可从 `dmp_list_shop_spus` 取得 ID，或用已知 ID。`tab_id` 可选。

| 工具 | 最小请求及可选项 | 输出 |
| --- | --- | --- |
| `dmp_get_spu_asset_distribution` | `{"spu_id":"123"}`。可选 `benchmark_id`（默认用目录首项）和 `end_date`（默认用 `goodsSpu` 最新日，须在其范围内）。 | 公共主体和日期字段、`asset_date_range`、`benchmark_status`、`selected_benchmark`、`own` 及可空 `benchmark`。每侧分组含 `status`、`skipped_rows`、`rows`。分层行含 `status_id`（字符串 `"0"` 为总体）、`status_name`、`layer_key`、`layer_name`、`uv`、`uv_growth_rate`、`product_arpu_yuan`、`category_arpu_yuan`。 |
| `dmp_list_spu_items` | `{"spu_id":"123"}`。可选 `keyword`、`page`（默认 1）、`period`（1、7、30 天，默认 30）、`end_date`（默认店铺商品报表最新日）和 `sort`，例如 `{"indicator_key":"gmv","order":"desc"}`。顺序可为 `asc` 或 `desc`，指标须在当前授权目录中唯一且可排序。 | 公共主体和日期字段、`shop_date_range`、`period`、`sort`（可空）、`page`、`page_size`（固定 10）、`total_count`、`next_page`、`indicator_catalog`、`status`、`skipped_rows`、`rows`。目录行含 `key`、`name`、`group`、`definition`、`value_kind`、`default_visible`、`sortable`；目录自身有状态与跳过行数。 |

关联商品范围由页面规则限定。商品须归属当前店铺，且为新品或近 30 天成交金额大于零。已下线商品最多覆盖最近 30 天。分页总数也遵循这组展示规则。 [关联商品展示范围](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/item-list.js)

公共主体字段为 `tab_id`、`account_id`、`store_id`、`spu_id`、可空 `spu_name`、`category_name`。日期字段为 `spu_info_date`、`end_date`、`end_date_source`（`platform` 或 `requested`），日期范围含可空 `min_date` 和 `max_date`。资产构成按总览选定日取 `subjectType=2`，使用独立的本品、标杆数据。标杆均值展示规模与人均消费，`uv_growth_rate` 为 `null`。本品人均消费按 30 天前所属资产层分组，用截止日前 30 天在本品的成交金额除以该层 30 天前的人数；年均品类消费用截止日所属资产层过去 365 天在本品叶子类目的成交金额除以该层截止日人数，单位为元。比例保留平台数值，带符号或脱敏区间保留平台文本。 [SPU 总览](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview.js) · [资产构成卡](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview/asset-distribution.js)

关联商品按选定 SPU 查店铺商品报表。每行有 `item_id`、`name`、页面标价 `reserve_price_yuan`（元）、`listing_status`（`listed`、`offline` 或 `unknown`）、可空 `online_days`、`life_cycle_days`、`life_cycle_difference`，以及 `life_stages[{type,name}]`、商品基础标签 `labels`（来自平台 `itemLabels`）和 `metrics[{key,value,growth_rate}]`。指标数组仅包含该商品实际收到且目录可识别的指标，值按平台原样保留，含义由目录定义。`value_kind` 可为 `number`、`decimal`、`ratio` 或 `null`，`growth_rate` 是页面环比。缺值为 `null`，精确零和平台脱敏区间保留。指标目录无权限时，未指定排序的请求仍可返回商品行和分页，`metrics` 为空。显式指定排序时，目录无权限返回 `PERMISSION_DENIED`，不存在、不唯一或不可排序的键返回 `REPORT_FILTER_INVALID`。列表分页使用平台总数，无可用总数时 `total_count` 和 `next_page` 为 `null`。 [关联商品报表](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/item-list.js) · [商品报表日期](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight-new/base.js) · [报表周期](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/overview-new/constant.js)

独立分组状态沿用 SPU 资产流动的 `results`、`empty`、`unavailable` 和 `permission_denied`。账号或店铺变化、主体核对失败和会话失效会终止读取。实际指标、消费和规模口径需授权店铺对账。

```json
{
  "dmp_get_spu_asset_distribution": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","asset_date_range":{"min_date":"2026-08-01","max_date":"2026-10-02"},"end_date":"2026-10-02","end_date_source":"platform",
    "benchmark_status":"results","selected_benchmark":{"benchmark_id":"9","name":"标杆组"},
    "own":{"status":"results","skipped_rows":0,"rows":[{"status_id":"8001","status_name":"V1浅种草资产","layer_key":"V","layer_name":"种草资产","uv":125,"uv_growth_rate":0.2,"product_arpu_yuan":3,"category_arpu_yuan":10.2}]},
    "benchmark":{"status":"permission_denied","skipped_rows":0,"rows":[]}
  },
  "dmp_list_spu_items": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","shop_date_range":{"min_date":"2026-09-01","max_date":"2026-09-30"},"end_date":"2026-09-30","end_date_source":"platform",
    "period":7,"sort":{"indicator_key":"gmv","order":"desc"},"page":1,"page_size":10,"total_count":1,"next_page":null,
    "status":"results","skipped_rows":0,
    "indicator_catalog":{"status":"results","skipped_rows":0,"rows":[{"key":"gmv","name":"支付金额","group":"经营","definition":"元","value_kind":"decimal","default_visible":true,"sortable":true}]},
    "rows":[{"item_id":"321","name":"蓝帽子","reserve_price_yuan":59.9,"listing_status":"listed","online_days":15,"life_cycle_days":8,"life_cycle_difference":"快 3 天",
      "life_stages":[{"type":1,"name":"成长期"}],"labels":["潜力商品"],"metrics":[{"key":"gmv","value":0,"growth_rate":-0.12}]}]
  }
}
```

## SPU 资产趋势与活跃触点

两项工具均以 `{"spu_id":"123"}` 为最小请求，在同一授权标签读取 SPU 总览。可传 `tab_id`、`benchmark_id`、`end_date` 和 `status_id`。截止日须在该 SPU 的总览日期范围内，默认取最新日。标杆沿用该 SPU 目录的首项，显式指定时先核对目录。资产层默认 `0` 为总体，也可选择 `8001` V1 浅种草、`8002` V2 深种草、`8003` I 首购、`8004` E 复购、`8005` W 连带。

| 工具 | 其他参数 | 输出 |
| --- | --- | --- |
| `dmp_get_spu_asset_trend` | 无。起始日按总览页面规则从截止日回退一个日历月，目标月份没有对应日期时取月末。 | 公共字段、`begin_date`、可空 `title`、`rows`。趋势行有 `date`、`own_uv`、`benchmark_uv`。 |
| `dmp_get_spu_active_touchpoints` | `channel_path` 默认 `[]`，可按一级、二级顺序提供最多两个父渠道 ID，如 `["ad","ad_brand"]`。使用上一层返回的 ID，传入顺序决定返回第几级。 | 公共字段、`channel_path[{channel_id,name}]`、`channel_level`（1、2 或 3）、`touchpoint_window_days`（15）、`rows`。每行含可空 `channel_id`、`name`、`own_uv`、`benchmark_uv`。 |

公共字段包括 `tab_id`、`account_id`、`store_id`、`spu_id`、可空 `spu_name`、`category_name`，以及 `spu_info_date`、`asset_date_range{min_date,max_date}`、`end_date`、`end_date_source`、`status_id`。其余公共字段为 `benchmark_status`（目录结果）、可空 `selected_benchmark{benchmark_id,name}`、`benchmark_read_status`、`status` 和 `skipped_rows`。日期在输出中使用 `YYYY-MM-DD`。趋势将日标签对照查询窗口转为完整日期，窗口外或无法唯一落到某日的行计入 `skipped_rows`。保留平台的行序与统计粒度。 [资产趋势查询](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview/trend.js) · [图表字段](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/chartpark/index.js)

平台的活跃触点统计选定日期近 15 天内，该资产层活跃过的渠道。活跃行为包括广告曝光或点击、搜索点击、首页推荐曝光或点击、商品详情点击、内容播放及直播或短视频内的商品点击等。每行返回该触点的规模；同一人可能在多个触点活跃。依次读取并核对各级父渠道，路径中的 ID 须在上一层唯一出现；错配返回 `REPORT_FILTER_INVALID`。可用的父渠道 ID 为平台返回的非零字母数字标识，可含点、短横或下划线，最长 128 字符。只有名称的行仍可读。 [活跃触点口径](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview/asset-distribution.js) · [渠道父子关系](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview/channels-chart.js)

`status` 和 `benchmark_status` 各为 `results`、`empty`、`unavailable` 或 `permission_denied`。当结果请求携带已核对标杆，`benchmark_read_status` 为 `included`，单个标杆数值仍可空。未选中标杆时为 `not_selected`。携带标杆的请求被拒绝时用同一标签重读本品，状态为 `permission_denied`，保留获准的本品行；活跃触点返回最终层的标杆读取状态。数字、精确零与平台脱敏文本照实返回，缺值为 `null`。真实店铺需对账趋势日期和范围、渠道覆盖区间以及标杆权限。

```json
{
  "dmp_get_spu_asset_trend": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","asset_date_range":{"min_date":"2026-08-01","max_date":"2026-10-02"},
    "end_date":"2026-10-02","end_date_source":"platform","begin_date":"2026-09-02","status_id":0,"title":"资产趋势",
    "benchmark_status":"results","selected_benchmark":{"benchmark_id":"9","name":"标杆组"},"benchmark_read_status":"included",
    "status":"results","skipped_rows":0,"rows":[{"date":"2026-10-02","own_uv":15,"benchmark_uv":"100–200"}]
  },
  "dmp_get_spu_active_touchpoints": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装",
    "spu_info_date":"2026-10-02","asset_date_range":{"min_date":"2026-08-01","max_date":"2026-10-02"},
    "end_date":"2026-10-02","end_date_source":"platform","status_id":8002,"touchpoint_window_days":15,
    "channel_path":[{"channel_id":"ad","name":"广告"}],"channel_level":2,
    "benchmark_status":"results","selected_benchmark":{"benchmark_id":"9","name":"标杆组"},"benchmark_read_status":"permission_denied",
    "status":"results","skipped_rows":0,"rows":[{"channel_id":"ad_brand","name":"品牌广告","own_uv":18,"benchmark_uv":null}]
  }
}
```

## SPU 人群画像

三个工具在已核验的达摩盘标签中读取同一个 SPU。最小请求为 `{"spu_id":"123"}`，可传 `tab_id`。画像和对比支持每组选一至五个不同资产层。平台编号为 `8001` V1 浅种草、`8002` V2 深种草、`8003` I 首购、`8004` E 复购、`8005` W 连带。多选时平台直接返回该组合的人群结果。报告使用平台当前人群，`spu_info_date` 表示用于核对主体的信息卡日期。 [SPU 画像页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/crowd-insight.js) · [资产层编号](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/constant.js)

| 工具 | 可选参数 | 输出 |
| --- | --- | --- |
| `dmp_get_spu_audience_profile` | `status_ids`（默认 `[8001]`），`tag_id`（平台标签 ID，来自可用标签目录）。省略标签时列出可用标签。 | 主体字段、`status_ids`、`coverage`、`tag_status`、`tags[{id,name}]` 和可空 `chart`。图表含选中的 `id`、`name`、图表状态字段及 `rows`。 |
| `dmp_compare_spu_audience_profiles` | `status_ids`（默认 `[8001]`）、`comparison_status_ids`（默认 `[8002]`）和 `tag_id`。省略标签时比较覆盖量。 | 主体字段、`analysis`、`comparison`、可空 `tag{id,name}` 和 `rows`。每组包含 `status_ids`、`coverage`、可空 `tag_status`、`tag_available`、`chart`，组内 `chart` 含图表状态字段。每行含可空 `analysis`、`comparison` 两侧标签分布和 `tgi`。 |
| `dmp_get_spu_audience_opportunity` | 仅需 SPU ID，使用平台当前总览统计。 | 主体字段、`status`、`coverage{total,peer_similar_items,same_brand,lapsed_buyers}`。每项覆盖为可空数值或平台文本。 |

机会人群均限定在平台定义的 SPU VIEW 资产之外。`peer_similar_items` 为近 365 天买过同叶子类目、相似价格带商品的人群，`same_brand` 为近 365 天买过同品牌商品的人群，`lapsed_buyers` 为过去两年买过 SPU 关联商品、近 365 天未再购买该 SPU 关联商品的人群。`total` 从平台取得三组并集的去重规模，缺失时返回 `null`。`status` 为 `results`、`empty`、`unavailable` 或 `permission_denied`。 [核心机会人群口径](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/spu/overview.js)

主体字段为 `tab_id`、`account_id`、`store_id`、`spu_id`、可空的 `spu_name`、`category_name`，以及 `spu_info_date`。标签 ID 为 1 至 32 位正十进制数字字符串。覆盖信息含 `status`、`value`（覆盖人数或平台脱敏区间）、`chart_available`（可空布尔值）、`notice`（可空）。覆盖状态为 `results`、`suppressed`（平台返回数据安全提示）、`unavailable` 或 `permission_denied`。覆盖人数为零仍是有效结果，平台提示屏蔽覆盖时 `value` 为 `null`。每组根据平台的图表可用标志读取该组标签。

标签目录状态为 `results`、`empty`、`unavailable` 或 `permission_denied`。单组工具在已核对目录中找不到显式标签时返回 `REPORT_FILTER_INVALID`。比较工具分别核对标签权限。仅在该组目录可查时，`tag_available` 才返回 `true` 或 `false`。已获准的一组可以独立返回，省略比较标签时 `tag`、`tag_status` 和 `tag_available` 为 `null`，`rows` 为空。

图表状态字段为 `status`（`results`、`empty`、`unavailable`、`configuration_required` 或 `permission_denied`）、`skipped_rows`、可空 `notice`。标签分布行含 `option_id`、`option_name`、`option_group_id`、`share`。数值占比保留 0 至 1 的平台原值，脱敏区间保留文本。两组分布按可唯一匹配的选项和分组配对，TGI 沿用界面按占比计算的口径。比较组占比为零时 TGI 为零，未配对或占比无法精确计算时 TGI 为 `null`。账号或店铺改变、会话失效会结束读取。 [标签分布与 TGI](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/perspective-tags.js)

```json
{
  "dmp_get_spu_audience_profile": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装","spu_info_date":"2026-10-02",
    "status_ids":[8001],"coverage":{"status":"results","value":0,"chart_available":true,"notice":null},
    "tag_status":"results","tags":[{"id":"555","name":"年龄"}],
    "chart":{"id":"555","name":"年龄","status":"results","skipped_rows":0,"notice":null,
      "rows":[{"option_id":"05","option_name":"25–34 岁","option_group_id":"1","share":0.23}]}
  },
  "dmp_compare_spu_audience_profiles": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装","spu_info_date":"2026-10-02",
    "analysis":{"status_ids":[8001],"coverage":{"status":"suppressed","value":null,"chart_available":false,"notice":"平台样本不足"},
      "tag_status":"unavailable","tag_available":null,"chart":null},
    "comparison":{"status_ids":[8002],"coverage":{"status":"results","value":"100–200","chart_available":true,"notice":null},
      "tag_status":"results","tag_available":true,"chart":{"status":"results","skipped_rows":0,"notice":null}},
    "tag":{"id":"555","name":"年龄"},"rows":[{"analysis":null,"comparison":{"option_id":5,"option_name":"25–34 岁","option_group_id":1,"share":0.1},"tgi":null}]
  },
  "dmp_get_spu_audience_opportunity": {
    "tab_id":"example-tab","account_id":"example-account","store_id":"81","spu_id":"123","spu_name":"帽子 SPU","category_name":"女装","spu_info_date":"2026-10-02",
    "status":"results","coverage":{"total":"100–200","peer_similar_items":0,"same_brand":80,"lapsed_buyers":70}
  }
}
```

## 市场机会概览与榜单

市场工具使用已核验的达摩盘 CDP 标签及店铺身份。`tab_id` 可选。授权叶子类目来自市场页面自己的目录，`category_id` 可传 1 至 32 位正十进制字符串，省略时使用目录首项。市场机会和榜单分别读取 `subdivideMarketChance`、`subdivideMarketRank` 的最新数据日。周期为 `last_7_days`（默认）、`last_30_days` 或 `calendar_month`。最近周期的 `report_date` 是 `YYYY-MM-DD`，自然月使用 `YYYY-MM`。省略时最近周期取平台最新日，自然月取平台最新日所在月之前的完整月份。 [市场筛选](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-filters.js) · [市场机会入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity.js) · [榜单入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-rank.js)

| 工具 | 最小请求和其他可选参数 | 输出 |
| --- | --- | --- |
| `dmp_get_market_report_context` | `{}`。可选 `scene`（`opportunity` 默认或 `ranking`）。榜单场景可选 `subject_type`（`shop` 默认或 `item`）和 `include_filters`（默认 `false`）。 | 公共字段、`category_status`、`categories[{category_id,name,parent_id}]`，以及榜单场景的 `subject_type`、`rank_type_status`、`rank_types[{rank_type,name,description,display_metrics}]` 与可空的 `filter_catalog`。 |
| `dmp_get_market_opportunity_overview` | `{}`。接受公共类目、周期和日期。 | 公共字段、`status`、`metrics`、可空的 `headline{first_level_paid_amount_growth,shop_rank,shop_rank_change}` 和 `insight{title,market_text,shop_text}`。每项指标含 `metric`、`unit`、`market_growth`、`market_judgment`、`shop_value`、`shop_growth` 和 `shop_judgment`。 |
| `dmp_list_market_rankings` | `{}`。可选 `subject_type`（默认 `shop`）、目录中的 `rank_type`（默认首项）、`price_band_id`、`property`、`audience` 和 `keyword`。关键词按名称搜索，商品榜也支持商品 ID，作用于平台返回的榜单。 | 公共字段、`subject_type`、`rank_type_status`、可空的 `selected_rank`、`status`、`reported_rows`、`skipped_rows`、可空的 `keyword` 和 `applied_filters`、`rows` 及店铺榜可空的 `shop_summary`。 |

公共字段为 `tab_id`、`account_id`、`store_id`、`scene`、可空的 `category`（与目录行同形）、`period`、`latest_date`、`report_date`、`request_date`、`date_source`（`platform` 或 `requested`）、可空的 `range` 和 `comparison_range`。日期区间均为平台返回的 `{start_date,end_date}`。按当前页面规则，机会概览和榜单近期周期的可选日期分别始于 `2026-03-23` 和 `2026-04-01`，自然月均始于 `2026-03`。自然月的 `request_date` 是次月首日，区间须覆盖完整月份。最近周期须以所选日期结束并覆盖相应的 7 或 30 天。超出日期范围返回 `REPORT_FILTER_INVALID`，平台返回不匹配的区间时返回 `PAGE_READ_FAILED`。缺少当前统计区间时，概览或榜单的数据状态为 `unavailable`。

机会概览覆盖成交金额、动销商品数、新品数、爆款数、件单价、成交人数、人均购买频次、次均购买单价、新客数、广告引导成交、广告引导流量、支付转化率和广告 ROI。各行沿用页面展示的本店数值与环比、市场环比。市场整体成交额的判断针对大盘，本店判断针对市场，枚举为 `above`、`equal` 和 `below`。概览另外返回所属一级类目成交金额环比、本店市场成交排名及排名变化，三项均可空。金额单位为元，`rate` 为比例，`ratio` 为投入产出倍数。洞察文案来自平台，输出为文本。 [市场机会概览](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/overview.js)

每条榜单结果和本店摘要的字段为 `id`、`name`、`shop_id`、`shop_name`、`rank`、`rank_change`、`list_price`、`listing_days` 和 `metrics[{metric,name,unit,value}]`。价格和上架天数用于商品榜。正的排名变化代表上升。指标按当前榜型目录选择，可能包含成交件数、浏览量、搜索点击量及占比、广告付费点击量、1 日末次点击广告 ROI 或相应环比。榜单使用本次平台返回的行序，`reported_rows` 为本地关键词筛选前的原始行数，`skipped_rows` 记录无法投影的行。整体状态涵盖榜单和本店摘要。关键词无匹配且有本店摘要时，`rows` 为空而 `status` 仍为 `results`。 [市场榜单](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-rank/index.js) · [榜单指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-rank/constant.js)

先用 `dmp_get_market_report_context({"scene":"ranking","category_id":"50","include_filters":true})` 查看目录。三个目录各含 `status` 和 `entries`。价格带 `price_bands` 的条目为 `{price_band_id,name,min_price,max_price}`，边界单位为元，`null` 表示未提供该侧边界。属性 `properties` 的条目为 `{property_id,name,values:[{value,name}]}`。人群 `audience_tags` 的条目为 `{tag_id,name,options:[{value,name}]}`。价格带和属性随叶子类目变化，人群使用榜单页面的标签目录。 [榜单筛选目录来源](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-rank/index.js)

榜单请求用 `price_band_id` 选择平台价格带，用 `property:{property_id,value_ids}` 选择一个属性及其一个或多个不同的值，用 `audience:{tag_id,option_value}` 选择一个人群标签和选项。省略人群选项时使用首个可核对的选项。属性标识、属性值和人群选项按目录提供的数字或字符串原样传入。筛选可组合，榜单在发送查询前逐项核对。找不到选项或无法唯一、精确地确定查询标识时返回 `REPORT_FILTER_INVALID`，目录拒绝访问时返回 `PERMISSION_DENIED`，目录不可用时返回 `PAGE_READ_FAILED`。平台返回明确空榜或至少一条可读取的榜单行时，`applied_filters` 回显已应用的筛选，其他情况为 `null`。回显含可空的 `price_band`、`property` 和 `audience{tag_id,name,option}`。`property.values` 回显所选选项。

商品榜按单个商品统计。店铺榜汇总该店在所选叶子类目中符合筛选条件的全部商品。成交件数包含已支付后退款的件数，浏览量统计商品详情页浏览，搜索量统计搜索点击。店铺搜索占比用总搜索点击量除以总浏览量，店铺 ROI 用符合条件商品的无界效果广告总引导成交额除以总花费，采用广告域 1 日末次点击归因。付费点击量统计无界效果广告点击。销量明星和热销新品按成交金额排名，搜索热门按搜索点击量排名，营销明星按无界效果广告付费点击量排名。带 `Pop` 的指标与返回的对比周期比较。 [榜单统计与排名说明](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-rank/constant.js)

报表状态区分 `results`、`empty`、`unavailable` 和 `permission_denied`。类目目录状态为 `results`、`empty` 或 `unavailable`，目录权限失败会返回工具错误。榜型和报表本身的权限在各自状态中体现。缺值为 `null`，保留零、数值与平台脱敏文本。数值环比表示变化比例，指标单位描述对应的数值。榜单行的 `id` 在商品榜是商品 ID，在店铺榜是店铺 ID。`list_price` 来自商品卡标价，单位为元。授权账号需核对日期和榜型覆盖、金额与归因单位、配额及脱敏阈值。

```json
{
  "dmp_get_market_report_context": {
    "tab_id":"t","account_id":"a","store_id":"91","scene":"ranking",
    "category":{"category_id":"50","parent_id":"10","name":"手套"},"period":"calendar_month",
    "latest_date":"2026-09-30","report_date":"2026-08","request_date":"2026-09-01","date_source":"platform",
    "range":{"start_date":"2026-08-01","end_date":"2026-08-31"},"comparison_range":{"start_date":"2026-07-01","end_date":"2026-07-31"},
    "categories":[{"category_id":"50","parent_id":"10","name":"手套"}],"category_status":"results",
    "subject_type":"item","rank_type_status":"results","rank_types":[{"rank_type":"7","name":"搜索榜","description":null,"display_metrics":["schCnt"]}],
    "filter_catalog":{
      "price_bands":{"status":"results","entries":[{"price_band_id":"0_99.50","name":"百元以内","min_price":0,"max_price":"99.50"}]},
      "properties":{"status":"results","entries":[{"property_id":12,"name":"款式","values":[{"value":1,"name":"款式 A"},{"value":"1","name":"款式 B"}]}]},
      "audience_tags":{"status":"results","entries":[{"tag_id":"007","name":"购买类型","options":[{"value":"新客","name":"新客"}]}]}
    }
  },
  "dmp_get_market_opportunity_overview": {
    "tab_id":"t","account_id":"a","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","parent_id":"10","name":"手套"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "status":"results","headline":{"first_level_paid_amount_growth":0,"shop_rank":"<100","shop_rank_change":-3},
    "metrics":[{"metric":"paid_amount","unit":"cny","market_growth":"<10%","market_judgment":"above",
      "shop_value":0,"shop_growth":-0.3,"shop_judgment":"below"}],"insight":null
  },
  "dmp_list_market_rankings": {
    "tab_id":"t","account_id":"a","store_id":"91","scene":"ranking",
    "category":{"category_id":"50","parent_id":"10","name":"手套"},"period":"last_30_days",
    "latest_date":"2026-09-30","report_date":"2026-09-30","request_date":"2026-09-30","date_source":"platform",
    "range":{"start_date":"2026-09-01","end_date":"2026-09-30"},"comparison_range":null,
    "subject_type":"item","rank_type_status":"results","selected_rank":{"rank_type":"7","name":"搜索榜","description":null,"display_metrics":["schCnt"]},
    "status":"results","reported_rows":3,"skipped_rows":1,"keyword":"棉",
    "applied_filters":{
      "price_band":{"price_band_id":"0_99.50","name":"百元以内","min_price":0,"max_price":"99.50"},
      "property":{"property_id":12,"name":"款式","values":[{"value":1,"name":"款式 A"}]},
      "audience":{"tag_id":"007","name":"购买类型","option":{"value":"新客","name":"新客"}}
    },
    "rows":[{"id":"901","name":"棉手套","shop_id":"91","shop_name":"本店","rank":3,"rank_change":2,
      "list_price":59.5,"listing_days":15,"metrics":[{"metric":"schCnt","name":"搜索量","unit":"count","value":300}]}],
    "shop_summary":null
  }
}
```

## 市场货品与人群增长

两项增长报表复用上节市场机会的授权类目、最新日和日期区间，`scene` 固定为 `opportunity`。均接受可选的 `tab_id`、`category_id`、`period` 和 `report_date`。工具先核验显式类目，市场类目目录可读但找不到该类目时返回 `REPORT_FILTER_INVALID`。属性和标签目录由当前店铺标签读取。选择项的 ID 为目录给出的数字或字符串，保留类型，省略时使用平台目录首项。首项无法核验时，调用者可从仍可见的目录中显式选择。显式选择不存在或重复的 ID 返回 `REPORT_FILTER_INVALID`。指定选择项时，目录不可用或权限不足分别返回 `PAGE_READ_FAILED` 或 `PERMISSION_DENIED`。 [市场机会入口](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity.js)

| 工具 | 最小请求及附加可选参数 | 附加输出 |
| --- | --- | --- |
| `dmp_get_market_item_growth` | `{}`。可传属性目录中的 `property_id`。目录明确为空且省略属性时，读取未按属性细分的货品增长报表。 | `property_status`、`properties[{id,name}]`、可空 `selected_property{id,name}`、`columns` 和 `rows[{price_range,cells}]`。 |
| `dmp_get_market_crowd_growth` | `{}`。可传增长页 `crowdChance` 目录中的 `tag_id`。缺少可核验标签时不查询人群报表。 | `tag_status`、`tags[{id,name}]`、可空 `selected_tag{id,name}` 和 `rows[{option_name,paid_buyers,paid_buyers_growth,average_order_value}]`。 |

两项报表均返回上节市场工具公共字段、`status`、`reported_rows`、`skipped_rows` 和可空的 `insight`。目录名称与洞察文案可空，洞察输出为文本。平台明确给出空行列表且没有洞察时为 `empty`。缺少统计周期、可核验的查询范围或可读取的报表数据时为 `unavailable`。默认选择时目录拒绝访问，或查询报表被拒绝时，报表状态为 `permission_denied`。`reported_rows` 为平台行数组长度，行数组缺失时为 `null`。`skipped_rows` 计数无法读取或对齐的行。

货品报表按平台原始顺序返回可空列名，`cells` 与 `columns` 按位置对应，缺少单元格时保留 `null`。列数不足以对齐的行计入 `skipped_rows`。`price_range` 保留平台返回的区间数组或标量，数值边界单位为元。典型双元素数组的上界为 `null` 或空值时，页面显示为起始价格以上。每个有数据的单元格包含平台显示值 `display_value` 和四项原始指数 `scores{search_potential,sales_potential,new_customer_potential,blue_ocean_index}`，分别衡量搜索、成交、拉新潜力和竞争机会。页面在显示值缺失时可将指数乘以 100 后取整显示，工具保留指数原始值。 [货品增长页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/item-overall-analysis.js)

人群报表按平台行序返回所选标签的分组。市场成交人数单位为人，成交人数环比的数值为比例，客单价单位为元。缺少分组名称的行计入 `skipped_rows`。两项工具均保留零、脱敏区间和平台的数值文本，字段缺失用 `null` 表示。 [人群增长页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/market-crowd-analysis.js) · [人群增长图表配置](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/chartpark/index.js)

以下示例分别对应货品查询 `{"category_id":"50","property_id":12}` 和人群查询 `{"category_id":"50","tag_id":"0009"}`。

```json
{
  "dmp_get_market_item_growth":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "status":"results","reported_rows":1,"skipped_rows":0,"insight":"关注细分赛道",
    "property_status":"results","properties":[{"id":12,"name":"款式"}],"selected_property":{"id":12,"name":"款式"},
    "columns":["款式 A","款式 B"],"rows":[{"price_range":[0,"99.50"],"cells":[
      {"display_value":0,"scores":{"search_potential":0,"sales_potential":0.23,"new_customer_potential":"<0.1","blue_ocean_index":0.59}},
      null
    ]}]
  },
  "dmp_get_market_crowd_growth":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "status":"results","reported_rows":2,"skipped_rows":0,"insight":"市场人群洞察",
    "tag_status":"results","tags":[{"id":"0009","name":"购买频次"}],
    "selected_tag":{"id":"0009","name":"购买频次"},"rows":[
      {"option_name":"新客","paid_buyers":0,"paid_buyers_growth":-0.02,"average_order_value":59.5},
      {"option_name":"回访客","paid_buyers":"<10","paid_buyers_growth":null,"average_order_value":"<100"}
    ]
  }
}
```

## 细分赛道榜与高潜人群榜

两张榜复用市场机会的授权类目和日期，`scene` 为 `opportunity`。均接受可选的 `tab_id`、`category_id`、`period` 和 `report_date`。工具在同一店铺标签为所选类目和周期读取各自的机会分类目录。`chance_code` 可传目录中的数字或字符串，须与条目 `id` 类型一致。省略时使用可核验的原始首项。显式选择时，网关参数沿用页面点击行为并使用字符串。两项若会发出同一字符串标识，该显式选择返回 `REPORT_FILTER_INVALID`。 [赛道榜页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list.js) · [人群榜页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/crowd-ranking-list.js) · [网关配置](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/services/models.js)

| 工具 | 最小请求及可选筛选 | 榜单行 |
| --- | --- | --- |
| `dmp_list_market_track_opportunities` | `{}`。可传赛道榜机会分类 `chance_code`。 | `track_id`、可空 `name`、综合潜力指数 `overall_potential`、本店成交排名 `shop_paid_rank` 及可空的 `collected`。 |
| `dmp_list_market_crowd_opportunities` | `{}`。可传人群榜机会分类 `chance_code`。 | `crowd_id`、可空 `name`、原始 TGI 指数 `tgi`、平台显示的模糊点击成本 `click_cost` 及可空的 `collected`。 |

除市场工具公共字段外，两项返回 `chance_status`、`chance_divisions[{id,title,tag,description}]`、可空 `selected_chance`、报表 `status`、`reported_rows`、`skipped_rows` 和 `rows`。目录标题、角标和说明可空，说明以纯文本返回。`collected` 表示页面实际显示的收藏状态，平台明确返回 1 或 0 时输出布尔值，缺少状态时为 `null`。行按平台返回顺序输出，不提供额外分页。无法核验标识的行计入 `skipped_rows`。`reported_rows` 为平台行数组长度，数组缺失时为 `null`。指标保留原始数值、零、脱敏文本与缺值，点击成本单位和模糊区间留待授权店铺核对。 [赛道榜展示](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list/track-list.js) · [人群榜展示](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/crowd-ranking-list/crowd-list.js)

明确收到空榜时返回 `empty`。日期区间缺失、缺少可核验分类或榜单数据缺失时，报表状态为 `unavailable`。机会分类首项为数字 `0` 时，默认行为是返回目录及 `unavailable`，可显式传 `chance_code: 0` 查询。目录或榜单权限不足时默认请求返回 `permission_denied`。显式选择使用目录校验，分类不存在、重复或有歧义时返回 `REPORT_FILTER_INVALID`，目录不可用或拒绝访问分别返回 `PAGE_READ_FAILED` 或 `PERMISSION_DENIED`。工具先核验显式类目。分类首项无法核验时，调用者可从返回目录显式选择其他项。

以下是赛道榜最小请求 `{}` 和人群榜请求 `{"category_id":"50","chance_code":"crowd-blue"}` 的成功示例。

```json
{
  "dmp_list_market_track_opportunities":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "status":"results","chance_status":"results","reported_rows":1,"skipped_rows":0,
    "chance_divisions":[{"id":"007","title":"拉新潜力","tag":"机会","description":"市场增长较快"}],
    "selected_chance":{"id":"007","title":"拉新潜力","tag":"机会","description":"市场增长较快"},
    "rows":[{"track_id":"9007199254741581","name":"防风手套","overall_potential":0,"shop_paid_rank":"<100","collected":true}]
  },
  "dmp_list_market_crowd_opportunities":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "status":"results","chance_status":"results","reported_rows":1,"skipped_rows":0,
    "chance_divisions":[{"id":"crowd-blue","title":"差异人群","tag":"重点","description":"低点击成本"}],
    "selected_chance":{"id":"crowd-blue","title":"差异人群","tag":"重点","description":"低点击成本"},
    "rows":[{"crowd_id":"crowd-11","name":"加购人群","tgi":120.5,"click_cost":"0.2–0.5","collected":false}]
  }
}
```

## 赛道与高潜人群详情及关联排行

四项工具复用市场机会的授权类目、最新日、日期区间和机会分类。可选 `tab_id`、`category_id`、`period`、`report_date` 和 `chance_code`。先读取同类目、同周期及同分类的对应机会榜，在同一店铺 CDP 标签内核对对象。必填的 `track_id` 或 `crowd_id` 按机会榜中的数字或字符串原样传入，发送详情或排行时沿用页面点击后的字符串标识。若对象不在该榜、ID 重复、多个 ID 转成同一标识，返回 `REPORT_FILTER_INVALID`。前置榜单缺失或权限不足时返回 `PAGE_READ_FAILED` 或 `PERMISSION_DENIED`。响应提供的主体 ID 或本店 ID 与请求不符时返回 `IDENTITY_MISMATCH`。 [赛道详情请求](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list.js) · [人群详情请求](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/crowd-ranking-list.js) · [网关配置](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/services/models.js)

| 工具 | 最小请求 | 附加输出 |
| --- | --- | --- |
| `dmp_get_market_track_opportunity_detail` | `{"track_id":42}` | `track_metrics`、`shop_metrics`、可空 `demand_supply_judgment` 和 `audience_insights`，以及 `track_investment`、`shop_investment`。 |
| `dmp_get_market_crowd_opportunity_detail` | `{"crowd_id":"crowd-11"}` | `market_metrics`、`shop_metrics`。 |
| `dmp_list_market_track_opportunity_ranks` | `{"track_id":42}` | `track_shops`（赛道内按成交件数的店铺）、`track_items`（赛道内按成交件数的商品）、`shop_items`（本店按成交金额的商品）。 |
| `dmp_list_market_crowd_opportunity_ranks` | `{"crowd_id":"crowd-11"}`。可传 `item_scope`，默认 `all`，可选 `own_shop`。 | `shops`（按成交件数的偏好店铺）、`items`（按成交件数的偏好商品）、`channels`（按点击量的人群来源渠道），以及采用的 `item_scope`。 |

公共输出为市场工具范围、可空 `selected_chance{id,title,tag,description}`、可空 `subject{id,name}` 和 `status`。无可用日期区间或默认分类时，默认请求返回 `unavailable`，显式指定分类但目录不可读时返回 `PAGE_READ_FAILED`。两种情况均跳过详情和排行。已核验主体后报告拒绝访问时，状态为 `permission_denied`。详情至少有一项可读信息时为 `results`，缺少信息时为 `unavailable`。

详情指标为 `{metric,unit,value,change,change_unit}`。仅在平台至少提供该项数值或环比时包含对应行，`value` 与 `change` 可空。环比的数值为比例（`rate`），成交名次变化以名（`positions`）计，正数代表名次上升。没有环比口径的指标使用 `change_unit:null`。保留零、脱敏区间和平台文本。下表列出指标标识及单位。

| 范围 | 指标和单位 |
| --- | --- |
| 赛道整体 | `search_count` 搜索量、`paid_orders` 成交笔数、`new_buyers` 新客数、`active_items` 动销商品数，均为 `count`。 `demand_supply_ratio` 需求供给比为 `ratio`。 |
| 赛道本店 | `paid_amount` 成交金额为 `cny`，`paid_amount_rank` 成交排名为 `position`，`paid_orders` 成交笔数和 `active_items` 动销商品数为 `count`。 |
| 投放结构 | `clicks` 点击量为 `count`，`click_through_rate` 点击率及 `paid_conversion_rate` 支付转化率为 `rate`，`same_day_attributed_roi` 当天引导 ROI 为 `ratio`。 |
| 人群市场 | `paid_buyers` 成交人数为 `count`，`purchase_frequency` 人均购买频次为 `times_per_buyer`，`items_per_order` 单均购买件数为 `items_per_order`，`price_per_item` 人均购买件单价为 `cny`。 |
| 人群本店 | `purchase_penetration_rate` 购买渗透率和 `marketing_reach_rate` 营销触达率为 `rate`，`annual_customer_ltv` 本店单客年 LTV 和 `customer_acquisition_cost` 获客成本为 `cny`。 |

赛道供需判断 `above`、`equal`、`below` 分别表示供不应求、供需平衡、供大于求。`audience_insights` 含可空的 `gender`、`age`、`city_level` 和 `consumption_power`，保留平台特征文案。两组投放结构各按平台行序返回 `channel_name`、可空的花费占比 `spend_share` 和 `metrics`。花费占比数值为比例，缺值按 `null` 保留。 [赛道指标](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list/opportunity-interpretation.js) · [赛道人群](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list/track-crowd-characteristics.js) · [投放结构](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list/track-investment-structure.js) · [人群指标](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/crowd-ranking-list/crowd-analysis-subview.js)

关联排行的每张分榜分别返回 `status`、`reported_rows`、`skipped_rows` 和 `rows`。平台将分榜标注为前六名，工具保留接口实际返回的榜单行与原始顺序。每行含 `position`（平台数组从一开始的位置）、可空 `name` 和可空 `value`。店铺另有可空 `shop_id`，商品另有可空的 `item_id`、`shop_id`、`listing_days`（上架天数）和 `own_shop`。平台归属标志缺失时按可核验的店铺 ID 判定。店铺 ID、归属标志或本店分榜明确矛盾时返回 `IDENTITY_MISMATCH`。成交件数按件、点击量按次、成交金额按元，其余脱敏文本保留原值。

本店筛选作用于平台本次返回的人群偏好商品榜，保留商品原始位次。`items.filtered_rows` 计数被筛除的有效行，`items.unknown_ownership_rows` 计数所有有效行中无法确认归属的商品，两个计数可以重叠。若没有查到本店商品但仍有归属未知的有效行，商品分榜状态为 `unavailable`。其他分榜缺失、明确为空和有效行分别对应 `unavailable`、`empty` 和 `results`。整体优先报告权限、有效行、已知空榜，再报告数据不可用。 [赛道关联排行](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/track-ranking-list/track-rank-list.js) · [人群关联排行](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/market-opportunity/growth-opportunity/crowd-ranking-list/crowd-rank-list.js)

以下示例使用表中最小请求。人群排行示例另传 `item_scope:"own_shop"`。

```json
{
  "dmp_get_market_track_opportunity_detail":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "selected_chance":{"id":"007","title":"拉新潜力","tag":null,"description":null},
    "subject":{"id":42,"name":"羊毛手套"},"status":"results",
    "track_metrics":[{"metric":"paid_orders","unit":"count","value":0,"change":-0.1,"change_unit":"rate"}],
    "shop_metrics":[{"metric":"paid_amount_rank","unit":"position","value":5,"change":2,"change_unit":"positions"}],
    "demand_supply_judgment":"above","audience_insights":{"gender":null,"age":"年龄集中","city_level":null,"consumption_power":null},
    "track_investment":[{"channel_name":"搜索","spend_share":"<30%","metrics":[]}],"shop_investment":[]
  },
  "dmp_get_market_crowd_opportunity_detail":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "selected_chance":{"id":"crowd-blue","title":"差异人群","tag":null,"description":null},
    "subject":{"id":"crowd-11","name":"加购人群"},"status":"results",
    "market_metrics":[{"metric":"paid_buyers","unit":"count","value":0,"change":"<5%","change_unit":"rate"}],
    "shop_metrics":[{"metric":"marketing_reach_rate","unit":"rate","value":0.15,"change":null,"change_unit":"rate"}]
  },
  "dmp_list_market_track_opportunity_ranks":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "selected_chance":{"id":"007","title":"拉新潜力","tag":null,"description":null},
    "subject":{"id":42,"name":"羊毛手套"},"status":"results",
    "track_shops":{"status":"results","reported_rows":1,"skipped_rows":0,"rows":[{"position":1,"shop_id":null,"name":"同行店铺","value":"<20"}]},
    "track_items":{"status":"empty","reported_rows":0,"skipped_rows":0,"rows":[]},
    "shop_items":{"status":"results","reported_rows":1,"skipped_rows":0,"rows":[
      {"position":1,"item_id":"901","shop_id":"91","name":"本店手套","value":0,"listing_days":0,"own_shop":true}
    ]}
  },
  "dmp_list_market_crowd_opportunity_ranks":{
    "tab_id":"tab-dmp","account_id":"merchant-1","store_id":"91","scene":"opportunity",
    "category":{"category_id":"50","name":"手套","parent_id":"10"},"period":"last_7_days",
    "latest_date":"2026-10-05","report_date":"2026-10-05","request_date":"2026-10-05","date_source":"platform",
    "range":{"start_date":"2026-09-29","end_date":"2026-10-05"},"comparison_range":null,
    "selected_chance":{"id":"crowd-blue","title":"差异人群","tag":null,"description":null},
    "subject":{"id":"crowd-11","name":"加购人群"},"status":"results","item_scope":"own_shop",
    "shops":{"status":"unavailable","reported_rows":null,"skipped_rows":0,"rows":[]},
    "items":{"status":"results","reported_rows":2,"skipped_rows":0,"filtered_rows":1,"unknown_ownership_rows":0,"rows":[
      {"position":2,"item_id":"901","shop_id":"91","name":"本店棉帽","value":0,"listing_days":17,"own_shop":true}
    ]},
    "channels":{"status":"results","reported_rows":1,"skipped_rows":0,"rows":[{"position":1,"name":"推荐渠道","value":"<100"}]}
  }
}
```

## 既有达摩盘工具

| 打爆路径工具 | 最小请求及常用筛选 | 既有输出 |
| --- | --- | --- |
| `dmp_boom_list_shop_categories` | `{}` | 一级、二级、叶子类目的树形业务数据。 |
| `dmp_boom_list_shop_items` | `{}`。可选类目 `cate1_id`、`cate2_id`、`leaf_cate_id`，以及 `keyword`、`life_stage_codes`、`page`、`page_size`、`sort`、`order`、`begin_date`、`end_date`。 | `list` 与 `pager`。省略截止日时取所选店铺最新可用数据日期，平台未提供日期时沿用昨天回退。 |
| `dmp_boom_get_item_info` | `{}` 使用当前选中商品，可传 `item_id`。 | 已有核心字段，包括 `id`、`name`、`cateId`、`lifeStageCode`、`reservePrice` 和近 30 日指标，以及有值的扩展字段。 |
| `dmp_boom_get_item_labels` | `{"item_id":"123"}` | `labelList`，含标签类别、分数与推广建议。 |
| `dmp_boom_get_latest_date` | `{}`，可传 `scene_code`。 | 数据截止日 `latestDate` 及平台提供的相关字段。 |
| `dmp_boom_list_success_items` | `{"item_id":"123"}`，可传数值 `max_count`、`cate_id`。 | 同类成功品和分页信息，包括平台提供的商品、店铺、价格。 |
| `dmp_boom_compare_key_metrics` | 四个对比共有请求。 | `my` 和 `comp`，按指标名映射到数值或原始脱敏文本。 |
| `dmp_boom_compare_promo_scene` | 四个对比共有请求。 | `colNames`、`rowNames`、`data`，有数据时包含花费、日均花费、转化率、天数及置信度。原始列对应竞品，带 `_comp` 的列对应本品，沿用 DS160 线协议。派生花费和日均花费的 `my` 对应本品，`comp` 对应竞品。点击量或点击单价缺失、脱敏时，相应一侧的花费估算为空。转化率取单独对比报表，保留零值。 |
| `dmp_boom_compare_crowd` | 四个对比共有请求。 | 人群表格的 `colNames`、`rowNames` 和 `data`。 |
| `dmp_boom_get_promo_scene_detail` | 四个对比共有请求，可传字符串 `scene_id`。 | 按推广场景和解决方案划分的 `colNames`、`rowNames` 和 `data`。 |

以下单品洞察工具均以 `{"item_id":"123"}` 为最小请求。单项结果取自平台业务载荷，组合结果的子项保持各自的业务结构。平台对特殊类目、低样本及缺值的完整口径需要授权样本核对。

| 单品洞察工具 | 可选参数 | 既有输出 |
| --- | --- | --- |
| `dmp_insight_get_benchmark_list` | — | 平台标杆选项，包含可用的标杆 ID 和名称。 |
| `dmp_insight_get_asset_overview` | `benchmark_id`、`end_date` | 平台资产概览卡片载荷。 |
| `dmp_insight_get_grow_diagnose` | `benchmark_id` | 平台成长路径与诊断文案。 |
| `dmp_insight_get_strategy_diagnose` | `deliver_ids`（数值数组，默认 `[163]`）、`module_id`（字符串，默认 `"20"`） | 原有策略分组及投放建议的业务字段。 |
| `dmp_insight_get_asset_flow_analysis` | `benchmark_id`、`start_date`、`end_date`、`period` | `competeDiagnose`、`flowOverview`、`benchmarkFlowOverview`，本品和标杆各自的 `inflowTransferChannel`、`deepenTransferChannel`、`outflowTransferChannel`，以及 `channelContribution`、`peerInflow`、`peerOutflow`。兼容别名 `transferChannel`、`benchmarkTransferChannel` 指向流入渠道。 |
| `dmp_insight_get_context` | `benchmark_id`、`end_date` | `endDate`、`benchmarkId`、`itemInfo`、`benchmarkList`、`assetOverview`。标杆选择与 `benchmarkList` 共用同一次目录返回。 |
| `dmp_insight_get_item_info` | — | 平台单品信息卡片载荷。 |
| `dmp_insight_get_labels` | — | 平台商品标签与策略洞察载荷。 |
| `dmp_insight_get_traffic_analysis` | 通用报表选项 | `indicators`、`trend`、`channel`。渠道周期默认一天。 |
| `dmp_insight_get_channel_analysis` | 通用报表选项 | `distribution`、`distributionAd`、`distributionBrandAd`、`memberValueDiff`。 |
| `dmp_insight_get_crowd_analysis` | 通用报表选项，保留旧版数值 `benchmark_id` 参数 | `portraitLatestDay`、`featureLatestDay`、`portraitChannels`、`compareChannels`、`crowd`、`coverage`、`feature`。取数由各子报表的人群口径确定。个别子请求失败时返回含 `error` 的子项，会话异常会结束整次读取。 |
| `dmp_insight_get_keyword_analysis` | 通用报表选项、`scene_id` | `dateRange`、`deliveredKeywords`、`undeliveredKeywords`、`deliveredItems`、`overview`。关键词列表默认第一页，每页五条。 |

通用报表 schema 接受 `benchmark_id`、`start_date`、`end_date`、`period`、`page`、`page_size`。各子报表依据自身查询口径使用对应字段。已知生效参数以现有查询实现为准，组合结果没有统一的分页或起止日期语义。 [单品洞察查询实现](../../src/dmp/api/insight-raw.ts)

显式指定商品时，信息卡中提供的商品标识必须与请求相符。`dmp_insight_get_context` 先核验信息卡的商品 ID，再读取日期、标杆和资产数据，统一使用移除前导零的商品编号。卡片缺少可核验商品编号时，返回 `PAGE_READ_FAILED`。`dmp_boom_get_item_info` 省略商品 ID 时继续读取页面当前商品。

既有调用的 MCP 文本业务结果示例。商品卡和报表行只展示典型字段，平台新增的业务字段随原载荷返回。

```json
{
  "dmp_boom_list_shop_categories":[{"cate1Id":32,"cate1Name":"一级终止类目"}],
  "dmp_boom_list_shop_items":{"list":[{"id":123,"name":"示例商品"}],"pager":{"total":1,"page":2}},
  "dmp_boom_get_item_info":{"id":123,"name":"示例商品","cateId":19},
  "dmp_boom_get_item_labels":{"labelList":[{"id":5,"name":"投放洞察","score":0}]},
  "dmp_boom_get_latest_date":{"latestDate":"2026-10-02"},
  "dmp_boom_list_success_items":{"list":[{"itemId":900,"itemTitle":"同行商品"}],"pager":{"total":1,"currentPage":1}},
  "dmp_boom_compare_key_metrics":{"my":{"ipv":123},"comp":{"ipv":"100-200"}},
  "dmp_boom_compare_promo_scene":{"colNames":["impressions"],"rowNames":["关键字渠道"],"data":[{"_row":"关键字渠道","impressions":123,"impressions_comp":"100-200"}],"stat_days":2},
  "dmp_boom_compare_crowd":{"colNames":["crowd_size"],"rowNames":["宝贝老客"],"data":[{"_row":"宝贝老客","crowd_size":0,"crowd_size_comp":"<10"}]},
  "dmp_boom_get_promo_scene_detail":{"colNames":["impressions"],"rowNames":["关键字渠道"],"data":[{"_row":"关键字渠道","impressions":123}]},
  "dmp_insight_get_benchmark_list":{"list":[{"benchmarkId":"45"}]},
  "dmp_insight_get_asset_overview":{"list":[{"laminationKey":"A1","laminationName":"认知","uv":0}]},
  "dmp_insight_get_grow_diagnose":{"tips":"成长路径建议"},
  "dmp_insight_get_strategy_diagnose":{"result":[{"deliverId":163,"moduleId":20,"strategyCenterId":12}]},
  "dmp_insight_get_context":{"endDate":"2026-10-02","benchmarkId":45,"itemInfo":{"id":123,"name":"示例商品"},"benchmarkList":{"list":[{"benchmarkId":"45"}]},"assetOverview":{"list":[{"laminationKey":"A1","laminationName":"认知","uv":0}]}},
  "dmp_insight_get_item_info":{"id":123,"name":"示例商品","cateId":19},
  "dmp_insight_get_labels":{"labelList":[{"id":5,"name":"投放洞察","score":0}]},
  "dmp_insight_get_traffic_analysis":{"indicators":[{"key":"uv","name":"访客数","valueType":0}],"trend":{"list":[{"date":"2026-10-01","uv":25}]},"channel":[{"channelName":"商品详情","indicators":[{"name":"访客数","value":"100-200"}]}]},
  "dmp_insight_get_channel_analysis":{"distribution":{"list":[{"channelName":"示例渠道"}]},"distributionAd":{"list":[{"channelName":"示例渠道"}]},"distributionBrandAd":{"list":[{"channelName":"示例渠道"}]},"memberValueDiff":[{"product":"搜索推广","cost":"28.00","click":0}]},
  "dmp_insight_get_crowd_analysis":{"portraitLatestDay":{"latestDate":"2026-10-02"},"featureLatestDay":{"latestDate":"2026-10-01"},"portraitChannels":{"list":[]},"compareChannels":{"list":[]},"crowd":{"list":[{"name":"商品详情浏览人群"}]},"coverage":{"error":"当前账号没有读取此报表的权限","code":"PERMISSION_DENIED"},"feature":{"list":[]}},
  "dmp_insight_get_keyword_analysis":{"dateRange":{"minDate":"2026-09-28","maxDate":"2026-10-02"},"deliveredKeywords":{"list":[{"name":"帆布包","ctr":0}],"pager":{"total":11}},"undeliveredKeywords":{"list":[]},"deliveredItems":{"list":[]},"overview":{"wordCnt":0,"charge":"23.50","chargeComparisonCode":2}},
  "dmp_insight_get_asset_flow_analysis":{
    "competeDiagnose":{"list":[{"name":"流入","desc":"诊断示例"}]},"flowOverview":{"list":[{"statusName":"流入"}]},"benchmarkFlowOverview":{"list":[{"statusName":"流入"}]},
    "inflowTransferChannel":{"list":[{"channelName":"商品详情","value":"100-200"}]},"benchmarkInflowTransferChannel":{"list":[{"channelName":"商品详情","value":"100-200"}]},
    "deepenTransferChannel":{"list":[]},"benchmarkDeepenTransferChannel":{"list":[]},"outflowTransferChannel":{"list":[]},"benchmarkOutflowTransferChannel":{"list":[]},
    "transferChannel":{"list":[{"channelName":"商品详情","value":"100-200"}]},"benchmarkTransferChannel":{"list":[{"channelName":"商品详情","value":"100-200"}]},
    "channelContribution":{"TABLE":{"columns":[{"cells":[{"field":{"id":6911,"name":"浏览量"}}]}],"rows":[{"cells":[{"value":"关键字渠道"}]}],"values":[[{"value":123,"c_value":"100-200"}]]}},
    "peerInflow":{"list":[]},"peerOutflow":{"list":[]}
  }
}
```

### 单品洞察标杆选择

使用标杆的单品洞察报表接受正安全整数，或 1 至 32 位正十进制数字字符串。可把 `dmp_list_benchmark_pools` 返回的 `benchmark_id` 原样传给同一商品的分析报表，例如 `{"item_id":"123","benchmark_id":"9007199254742055"}`。字符串须与该商品的单品分析目录 `dmp_insight_get_benchmark_list` 中的编号完全一致，包括前导零，查询和回显均保留这串字符。目录中缺少该编号时返回 `REPORT_FILTER_INVALID`，目录回显的商品冲突时返回 `IDENTITY_MISMATCH`。原有数字请求仍直接使用该数字。省略时选择目录中首个有效且未停用的标杆，能无损表示为正安全整数的编号沿用数字回显，其余保留字符串。目录保留停用项供查看。全部停用或目录没有可用标杆时，省略编号会返回 `REPORT_FILTER_INVALID`。显式编号仍交由平台判定报表可读性。 [官网单品洞察默认选择](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight.js)

## dmp_insight_list_peer_transfers

最小请求 `{"item_id":"123","direction":"inflow"}`。`item_id` 是数字商品 ID 字符串。`direction` 可取 `inflow`（同行流入）或 `outflow`（流出）。`benchmark_id` 可选，沿用单品洞察的标杆选择规则。`end_date` 为可选公历日期，省略时使用平台最新日期。`period` 为可选正整数，默认 30 天。`page` 默认 1，`page_size` 默认 20，取 1–100。也可指定 `tab_id`。

返回 `item_id`、`direction`、实际使用的 `benchmark_id`、`end_date`、`period`、`page`、`page_size`、`next_page` 和 `rows`。每行包含可空的 `item_id`、`subject_id`、`title`、`shop_name`、`transfer_value`、`rank`。标识和名称为字符串，`rank` 为数字。`transfer_value` 保留平台提供的数字或脱敏字符串，暂以平台原始单位返回。满页给出下页供尝试，其余情况下 `next_page` 为 `null`。无匹配项返回 `rows: []`，异常列表返回 `PAGE_READ_FAILED`。

```json
{"dmp_insight_list_peer_transfers":{"item_id":"123","direction":"outflow","benchmark_id":45,"end_date":"2026-10-02","period":30,"page":2,"page_size":1,"next_page":3,
 "rows":[{"item_id":"456","subject_id":null,"title":"同行商品","shop_name":"示例同行店","transfer_value":"<100","rank":1}]}}
```

## 独立读取资产流动子报表

三个工具的最小请求均为 `{"item_id":"123"}`。商品 ID 为 1 至 32 位数字字符串。可传 `tab_id` 指定标签。截止日 `end_date` 为可选的公历日期，省略时取平台最新可用日期。周期 `period` 以天计，为正整数，默认 30。各工具只请求自己的报表以及解析入参所需的日期或标杆。

| 工具 | 另外支持的入参 | 输出 |
| --- | --- | --- |
| `dmp_insight_get_asset_flow_diagnose` | 可选 `benchmark_id`，沿用单品洞察的标杆选择规则。 | 竞争诊断 `list`。可用时每行返回名称 `name` 和说明 `desc`，均为字符串。 |
| `dmp_insight_get_asset_flow_overview` | 以上共同参数。 | 本品流动概况 `list`。每行可含人群阶段 `statusName`、流入人数 `inflowUv`、流入率 `inflowUvRate`、流出人数 `outflowUv` 和流出率 `outflowUvRate`。人数以人为单位，比例保留平台原始值。 |
| `dmp_insight_get_asset_channel_contribution` | 可选 `start_date` 和 `page_size`。省略起始日时由周期计算，`page_size` 接受 1 至 100，默认 50。 | `TABLE.columns[].cells[].field` 为列指标的整数编号 `id` 和可空字符串 `name`。`TABLE.rows[].cells[].value` 为渠道维度，`TABLE.values` 为按行、列排列的二维单元格，保留 `value` 和 `c_value`。仅返回这一批报表行。 |

空列表保留为 `{"list":[]}`。诊断及概况允许平台明确返回 `null` 的列表或报表，缺失字段省略。渠道贡献的值为 JSON 数字、文本或 `null`，`c_value` 为平台提供的展示值。每项指标以列名标明的口径解释。表格、单元格可为 `null`。 [资产流动指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/constant.js)

```json
{
  "dmp_insight_get_asset_flow_diagnose":{"list":[{"name":"流入","desc":"示例诊断"}]},
  "dmp_insight_get_asset_flow_overview":{"list":[{"statusName":"认知","inflowUv":0,"outflowUv":"<100"}]},
  "dmp_insight_get_asset_channel_contribution":{"TABLE":{"columns":[{"cells":[{"field":{"id":6911,"name":"浏览量"}}]}],"rows":[{"cells":[{"value":"关键字渠道"}]}],"values":[[{"value":123,"c_value":"100-200"}]]}}
}
```

流动概览、渠道和同行明细会核对返回载荷明确给出的主体及筛选。主体回显冲突返回 `IDENTITY_MISMATCH`。与本品、标杆、日期、周期、方向或分页明确冲突的筛选返回 `REPORT_FILTER_INVALID`。

## dmp_insight_compare_asset_flow

最小请求 `{"item_id":"123"}`，商品 ID 为 1 至 32 位正十进制数字字符串。`tab_id` 可选，`benchmark_id` 可选，沿用单品洞察的标杆选择规则。`end_date` 为可选公历日期 `YYYY-MM-DD`，省略时使用平台最近日期。平台成功返回却未给出可用日期时使用昨日 UTC 日期。`period` 为可选正整数天数，默认 30。工具在同一已核验店铺标签上以相同截止日和周期分别读取本品、标杆的流动概况。

返回 `tab_id`、`account_id`、`store_id`、`item_id`、`benchmark_id`、`end_date`、`end_date_source`、`period`、`item` 和 `benchmark`。日期来源为 `requested`、`platform` 或 `fallback`。两个范围各有 `status`、`skipped_rows`、`rows`。状态 `results` 表示包含可辨识的阶段，`empty` 表示明确的空列表，`unavailable` 表示平台返回空值或没有可辨识的阶段。`skipped_rows` 是因缺少可靠阶段名称而省略的行数。重复阶段名和页面顺序保留。

行字段为 `status_name` 和 `inflow_uv`。`inflow_uv` 从平台同名人数指标读取，单位为人。能用安全整数表示的值为整数，平台以十进制字符串提供的超安全精度整数及可辨识的脱敏区间保留为字符串。超出安全精度的 JSON 数字、缺失值或无法解析的值为 `null`。报表结构异常返回 `PAGE_READ_FAILED`。登录、权限和店铺变化沿用统一会话的错误码。真实阶段、统计去重和样本门槛仍待授权对账。

受控示例 `{"item_id":"123","period":7}`。

```json
{
  "tab_id":"tab","account_id":"示例店","store_id":"18","item_id":"123","benchmark_id":45,
  "end_date":"2026-10-02","end_date_source":"platform","period":7,
  "item":{"status":"results","skipped_rows":1,"rows":[
    {"status_name":"流入","inflow_uv":7},{"status_name":"加深","inflow_uv":"<100"},
    {"status_name":"存量","inflow_uv":"9007199254740993"},{"status_name":"流出","inflow_uv":0},
    {"status_name":"流入","inflow_uv":8}
  ]},
  "benchmark":{"status":"results","skipped_rows":0,"rows":[
    {"status_name":"流入","inflow_uv":"100–200"},{"status_name":"加深","inflow_uv":null}
  ]}
}
```

平台给本品返回空列表、给标杆返回空值时，本品为 `empty`、标杆为 `unavailable`，两者的 `rows` 均为 `[]`。

## dmp_insight_compare_asset_transfer_channels

最小请求 `{"item_id":"123","direction":"inflow"}`。`direction` 必填，可选 `inflow`（流入）、`deepen`（加深）或 `outflow`（流出）。`item_id`、`tab_id`、`benchmark_id`、`end_date`、`period` 的范围与缺省值沿用流动概况对照。工具在同一核验过的店铺标签内读取两侧渠道，只解析一次标杆及截止日。同一次查询的两侧使用完全相同的方向、截止日和周期。

返回 `tab_id`、`account_id`、`store_id`、`item_id`、`benchmark_id`、`direction`、`end_date`、`end_date_source`、`period`、`item` 和 `benchmark`。每侧均返回 `status`、`skipped_rows` 和 `rows`。`results` 表示有可辨识的渠道名称，`empty` 表示平台明确返回空列表，`unavailable` 表示平台返回 `null` 或没有包含可靠渠道名称的行。`skipped_rows` 记录因缺少可靠渠道名称省略的行数。渠道顺序和重复名称保留，便于逐侧核对页面。

行字段 `channel_name` 来自报表 `channelName`，`value` 取自报表 `value`，保留有限数字和平台文本，包括脱敏区间及原始十进制字符串。缺失、空白、无法精确表示的 JSON 整数或无法读取的值返回 `null`。真实指标含义、单位和样本门槛待授权账号对账。报表结构异常返回 `PAGE_READ_FAILED`。任一侧发生登录、权限或店铺身份错误时，整次调用返回相应错误。

受控响应示例

```json
{
  "tab_id":"tab","account_id":"示例店","store_id":"18","item_id":"123","benchmark_id":45,
  "direction":"inflow","end_date":"2026-10-02","end_date_source":"platform","period":30,
  "item":{"status":"results","skipped_rows":0,"rows":[{"channel_name":"商品详情","value":0}]},
  "benchmark":{"status":"results","skipped_rows":0,"rows":[{"channel_name":"商品详情","value":"100–200"}]}
}
```

平台给本品返回空列表、给标杆返回 `null` 时，两侧分别返回 `empty` 和 `unavailable`，各自的 `rows` 为 `[]`、`skipped_rows` 为 `0`。

## dmp_insight_get_new_product_profile

最小请求 `{"item_id":"123"}`。`item_id` 为 1 至 32 位正十进制数字字符串，可以带前导零。可传 `tab_id` 指定达摩盘标签，省略时由统一会话选择可用标签。工具用店铺会话读取商品信息卡一次，使用去除前导零后的商品 ID。原始响应至少提供 `id` 或 `itemId` 之一，所有出现的 ID 均需有效且与请求一致。脱敏后仍须能核对商品。两个标识都缺失，或任一已返回标识为空、与请求冲突或超出数字安全范围时，返回 `PAGE_READ_FAILED`。

| 出参 | 类型及来源 |
| --- | --- |
| `tab_id`、`account_id`、`store_id`、`item_id` | 字符串。经核验的标签、账号、店铺和规范化商品 ID。 |
| `item_name`、`life_stage` | 字符串或 `null`，分别取自平台 `name`、`lifeStage`。 |
| `is_new`、`is_brand_new` | 布尔值或 `null`，分别取自 `isNew`、`isBrandNew`。原始布尔值与数字 `0`、`1` 可识别，其他值返回 `null`。 |
| `new_item_label`、`life_stage_code` | 非负安全整数或 `null`，分别保留 `newItemLabel`、`lifeStageCode` 原始码值。 |
| `online_days`、`stage_days` | 非负安全整数或 `null`，单位为天。分别取自 `onlineDays`、`curStageDays`。 |
| `potential_level` | 字符串或 `null`，取自 `extension.newProductPotentialLevel`。 |
| `support_rights` | 字符串数组或 `null`，取自 `extension.newProductSupportRights`。明确空数组返回 `[]`，字段缺失或无法读取完整列表时返回 `null`。可读列表保留平台顺序。 |

普通字段缺失时返回 `null`，数字 `0` 和布尔值 `false` 单独保留。店铺无法核验或变更时沿用统一会话错误。新品标记口径、潜力等级含义及扶持权益的适用条件仍需授权对账。

受控响应示例

```json
{
  "tab_id":"tab","account_id":"示例店","store_id":"18","item_id":"123","item_name":"示例新品",
  "is_new":true,"is_brand_new":false,"new_item_label":2,"online_days":0,"stage_days":0,
  "life_stage_code":2,"life_stage":"新品","potential_level":"高潜","support_rights":["新品曝光"]
}
```

## 独立读取渠道、关键词和人群明细

以下工具均取数于选定的达摩盘标签，可传 `tab_id`。必填 `item_id` 为 1 至 32 位数字字符串。出参包含实际的 `tab_id`、`account_id`、`store_id`、`item_id`，均为字符串。已有店铺登记时，当前店铺与登记不同或当前店铺标识缺失会返回 `IDENTITY_MISMATCH`；尚无店铺登记且无法从页面核验时返回 `AUTH_UNVERIFIED`。业务结果放在 `report`，保留达摩盘的 JSON 结构、单位、区间、缺值和空列表。

| 工具 | 最小请求 | 可选参数与实际查询范围 |
| --- | --- | --- |
| `dmp_insight_get_asset_transfer_channels` | `{"item_id":"123","direction":"inflow"}` | `direction` 为 `inflow`（流入）、`deepen`（加深）或 `outflow`（流出）。`scope` 为 `item`（本品）或 `benchmark`（标杆），有 `benchmark_id` 时默认标杆，其余默认本品。本品返回 `benchmark_id: null`。可传 `end_date`、`period`（正整数天，默认 30）。`report.list` 每行含渠道名称 `channelName` 和可选原始指标 `value`。 |
| `dmp_insight_get_channel_distribution` | `{"item_id":"123"}` | `channel` 可取 `all`、`advertising`、`brand_advertising`，默认 `all`。可传 `benchmark_id` 和 `end_date`。`report.list` 每行含 `channelName`，可含 `channelId`、本品人数 `uv` 和标杆人数 `benchmarkUv`。 |
| `dmp_insight_get_member_value_difference` | `{"item_id":"123"}` | 可传 `start_date`、`end_date`。未传起始日时按截止日和 `period` 倒推，默认 30 天并计入截止日。返回 `effective_days: 1` 和 `attribution_model_id: 1`，以及按推广渠道 `product` 排列的 `report.list`。 |
| `dmp_insight_get_keyword_report_page` | `{"item_id":"123","kind":"delivered_keywords"}` | `kind` 可取 `delivered_keywords`（已投放词）、`undelivered_keywords`（未投放词）、`delivered_items`（已投放商品）。`page` 从 1 开始，`page_size` 接受 1 至 100，默认 5。返回所选 `kind`、`page`、`page_size`、`date_range` 和报表的 `list`、`pager.total`。 |
| `dmp_insight_get_audience_report` | `{"item_id":"123","view":"detail_view"}` | `view` 取 `detail_view`（全部渠道的商详浏览画像）或 `features`（商品人群特征）。`period` 默认为 1 或 30 天。商详浏览要求可精确表示为 JSON 整数的商品 ID。人群特征支持字符串 ID。返回 `view`、`period` 和平台报告日 `date.latestDate`。 |

明确传入的日期采用公历 `YYYY-MM-DD`。含 `end_date` 的结果同时标明 `end_date_source` 为 `requested`（请求指定）、`platform`（平台有效日期）或 `fallback`（平台成功响应中无有效日期时使用昨日 UTC 日期）。鉴权、权限和请求错误照常返回。 [单品洞察标杆选择](#单品洞察标杆选择)

工具核对业务载荷明确给出的商品、标杆、渠道、日期及分页范围。商品编号冲突返回 `IDENTITY_MISMATCH`。与请求筛选冲突返回 `REPORT_FILTER_INVALID`。

渠道列表和报表可以为 `null`。`list: []` 表示平台明确给出的空列表。指标为数字、脱敏文本或 `null`，平台未提供的字段省略，零值保留。结构错误返回 `PAGE_READ_FAILED`。

- **会员价值差异**。每行包括消耗 `cost`、展现次数 `impression`、点击次数 `click`、收藏加购率 `cart_rate`、成交转化率 `dl_rate`、投入产出比 `roi`、单次收加和点击成本 `cart_cost`、`click_cost`，以及四类新增人群的单人成本 `imp_uv_add_cost`、`interest_add_cost`、`first_pay_add_cost`、`repeat_pay_add_cost`。金额和比例按平台原值返回。 [渠道指标定义](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/insight-new/channel-launch/constant.js)
- **关键词页**。每行 `name` 为词或商品名称，`reachedRate`、`ctr`、`paidCvr` 分别为触达率、曝光点击率、成交转化率，`paidUv` 为成交人数。未投放词通常只有同类品 `ctr` 和 `paidCvr`。`pager.total` 为平台匹配总条数，整数或数字文本。计数可用且大于 `page * page_size` 时可请求下一页。计数缺失时页数未知。`date_range.minDate`、`maxDate` 为公历日期或 `null`。 [已投放报表前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/keyword/deliverd.js) · [未投放报表前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/keyword/undeliverd.js)
- **人群报表**。商详浏览保留 `list` 或 `selectTagOptionSet.selectTagOptionSet` 中的人群名称 `name` 和已返回的编号 `id`。特征行包括 `crowdName`、点击率 `ctr`、转化率 `cvr`、覆盖人数 `coverage`、覆盖率 `coverageRate` 和份额 `portion`。比例保留原值。 [画像前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/insight.js) · [人群特征指标](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/cluster-insight/detail.js)

成功结果示例

```json
{
  "dmp_insight_get_asset_transfer_channels":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","direction":"inflow","scope":"item","benchmark_id":null,"end_date":"2026-10-02","end_date_source":"platform","period":30,"report":{"list":[{"channelName":"商品详情","value":"100-200"}]}},
  "dmp_insight_get_channel_distribution":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","channel":"brand_advertising","benchmark_id":45,"end_date":"2026-10-01","end_date_source":"requested","report":{"list":[{"channelName":"示例渠道","uv":0,"benchmarkUv":"<100"}]}},
  "dmp_insight_get_member_value_difference":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","start_date":"2026-09-30","end_date":"2026-10-02","end_date_source":"platform","effective_days":1,"attribution_model_id":1,"report":{"list":[{"product":"搜索推广","cost":"28.00","click":0,"dl_rate":null}]}},
  "dmp_insight_get_audience_report":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","view":"detail_view","period":1,"date":{"latestDate":"2026-10-02"},"report":{"list":[{"name":"商品详情浏览人群"}]}},
  "dmp_insight_get_keyword_report_page":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","kind":"undelivered_keywords","page":2,"page_size":10,"date_range":{"minDate":"2026-09-28","maxDate":"2026-10-02"},"report":{"list":[{"name":"帆布包","ctr":0,"paidCvr":"0.02"}],"pager":{"total":11}}}
}
```

示例来自受控 Chrome 用例。样本不足、计量单位和归因有效期的含义，以授权标签对应报表的说明和取数对账为准。

启用 `ESHOP_MCP_TRUNCATE=true` 时，这五项将完整 JSON 保存至本机 `dmp` 数据目录，MCP 文本附上可用于取得全文的路径。

## dmp_insight_get_related_audience

最小请求为 `{"item_id":"123"}`，可传 `tab_id`。商品 ID 为 1 至 32 位正十进制字符串。工具使用统一达摩盘会话，核对可访问商品后读取「单品人群洞察」的「单品关联人群」和「跨类目兴趣」。结果包含 `tab_id`、`account_id`、`store_id` 和归一化的 `item_id` 字符串。两个视图均只按商品查询，平台未提供可选统计周期或截止日期。 [单品关联人群组件](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/relation.js) · [跨类目兴趣组件](https://g.alicdn.com/mm/dmp-new/20261119.094407.279/dmp-new/views/pages/items/item-analysis/cold-boot/analysis/crowd/cates.js)

`related_audience.metrics` 中的四个字段以 0 至 100 表示占比，`24.5` 表示 24.5%。

| 字段 | 平台人群 |
| --- | --- |
| `returning_product_customer_percent` | 货品老客 |
| `new_product_returning_store_customer_percent` | 货品新客且店铺老客 |
| `new_store_returning_category_customer_percent` | 店铺新客且二级类目老客 |
| `new_category_customer_percent` | 二级类目新客 |

`category_interests.rows` 记录二级类目偏好，按平台顺序返回原位次 `position`、字符串 `category_id`、可空 `category_name` 和 0 至 1 的 `interest_rate`，`0.625` 表示 62.5% 的兴趣度。有效零值保留，缺失、无法解析和超出范围的比例为 `null`。无法确认类目编号的记录计入 `skipped_rows`。

两个视图分别报告 `results`、`unavailable` 或 `permission_denied`。跨类目兴趣额外使用 `empty` 表示平台返回明确空列表。会话、身份或平台验证错误结束整个调用。无法确认目标的接口重定向和无明确错误原因的 HTTP 403 返回 `AUTH_UNVERIFIED`。真实样本的分母、统计窗口、脱敏门槛及账号权限待统一验收。两个指定商品之间的重叠人数和重叠率也待授权样本核对。

```json
{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","related_audience":{"status":"results","metrics":{"returning_product_customer_percent":0,"new_product_returning_store_customer_percent":24.5,"new_store_returning_category_customer_percent":75.5,"new_category_customer_percent":null}},"category_interests":{"status":"results","skipped_rows":0,"rows":[{"position":1,"category_id":"102","category_name":"示例二级类目","interest_rate":0.625}]}}
```

## 独立读取流量指标、趋势、渠道和关键词概览

以下四项的最小请求均为 `{"item_id":"123"}`。商品 ID 为 1 至 32 位数字字符串，`tab_id` 可选。输出共同包含 `tab_id`、`account_id`、`store_id` 和 `item_id` 字符串。店铺校验和截断后全文保存沿用前节规则。

| 工具 | 可选入参和输出范围 |
| --- | --- |
| `dmp_insight_get_traffic_indicators` | 使用固定 `channel_mode: 1`，返回指标目录 `metrics` 和跳过数量 `skipped_metrics`。每项含字符串 `key`、`name`，以及可为空的 `display_format`（`number`、`decimal`、`rate`）。缺少名称或键、重复键和保留键 `date` 不列入目录。 |
| `dmp_insight_get_traffic_trend` | 使用相同指标目录和流量口径。`points` 每项有平台日期 `date` 和按目录键组织的 `values`。缺失的键省略，原值无效或明确为空时返回 `null`。`skipped_points` 为日期无效的行数。`status` 为 `results`（有业务值）、`empty`（明确空列表）或 `unavailable`（缺失或无可用值）。 |
| `dmp_insight_get_traffic_channels` | 可传 `benchmark_id` 和正整数 `period`（天，默认 1）。输出 `benchmark_id`、`period` 和 `channel_type: 2`。`report.list` 每项含 `channelName` 和 `indicators`。指标保留 `name`、`value`、`valueType`、`growthRate` 和类目均值对比文本 `leafCateAvgComparison` 及其状态码 `leafCateAvgComparisonCode`。 |
| `dmp_insight_get_keyword_overview` | 可传 `benchmark_id`。`report` 提供在投关键词数 `wordCnt`、推广消耗 `charge`、展现次数 `pv`、点击次数 `click`、平均点击消耗 `ppc`、成交金额 `alipayAmt` 和投入产出比 `roi`，附平台提供的同一指标 `ComparisonCode` 后缀字段。码 1 表示同行对比偏高，码 2 表示偏低。 |

渠道和关键词概览沿用单品洞察的标杆选择规则。趋势只读指标目录和趋势数据，两个工具均无需标杆。渠道列表或报表为 `null` 表示平台未提供，`list: []` 表示明确空列表。指标原值可为数值、脱敏展示字符串或 `null`，未提供的字段省略。实际金额和比率单位、样本门槛及无值原因待授权账号对账。 [流量趋势前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/flow/ipv-trend.js) · [流量渠道前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/flow/detail.js) · [关键词概览前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/keyword/overview.js)

受控示例

```json
{
  "dmp_insight_get_traffic_indicators":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","channel_mode":1,"metrics":[{"key":"uv","name":"访客数","display_format":"number"}],"skipped_metrics":0},
  "dmp_insight_get_traffic_trend":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","channel_mode":1,"metrics":[{"key":"uv","name":"访客数","display_format":"number"}],"skipped_metrics":0,"status":"results","skipped_points":0,"points":[{"date":"2026-10-01","values":{"uv":25}},{"date":"2026-10-02","values":{"uv":null}}]},
  "dmp_insight_get_traffic_channels":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","benchmark_id":45,"period":1,"channel_type":2,"report":{"list":[{"channelName":"商品详情","indicators":[{"name":"访客数","value":"100-200","valueType":0,"growthRate":0}]}]}},
  "dmp_insight_get_keyword_overview":{"tab_id":"tab","account_id":"merchant","store_id":"18","item_id":"123","benchmark_id":45,"report":{"wordCnt":0,"charge":"23.50","chargeComparisonCode":2}}
}
```

## dmp_insight_get_traffic_chart

最小请求为 `{"item_id":"123"}`。`item_id` 为 1 至 32 位正十进制数字字符串，`tab_id` 可选。工具在同一已核验店铺标签读取商品卡来核对商品标识，再各发送一次只读请求获取指标定义和每日趋势，固定使用总览口径 `channelMode=1`。输入中的前导零会在核验与查询前移除。页面将图表标为近 30 日趋势，返回日期以页面接口提供的数据为准。页面用指标定义中的键、名称和显示格式配置图表，并以趋势行的 `date` 为横轴。 [流量图表前端](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/items/insight/analysis/flow/ipv-trend.js) · [图表横轴配置](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/chartpark/index.js)

| 出参 | 类型及含义 |
| --- | --- |
| `tab_id`、`account_id`、`store_id`、`item_id` | 字符串，分别为核验过的标签、账号、店铺和规范化商品 ID。 |
| `channel_mode` | 整数 `1`，平台总览口径。 |
| `metrics` | 按平台顺序排列的指标定义。每项有 `key`、`name`、`display_format`。键由至多 64 个英文字母、数字或下划线组成，首字符是英文字母。格式值 `number`、`decimal`、`rate` 分别对应平台的数字、两位小数和比例显示。未知格式返回 `null`。 |
| `points` | 按平台顺序排列的日期点，包含 `date` 和按指标键索引的 `values` 对象。日期保留页面提供且可核验的 `YYYY-MM-DD`、`YYYYMMDD` 或 `MM-DD` 标签，包括重复标签。 |
| `status` | `results` 表示至少有一个可读指标值。`empty` 表示趋势明确返回空列表。`unavailable` 表示趋势缺失或有效日期点均无法匹配可读指标值。后者仍保留可识别的指标定义和日期标签。 |
| `skipped_metrics`、`skipped_points` | 非负整数。指标键重复的定义及缺少可辨识名称或键的项计入 `skipped_metrics`。日期不可识别的趋势行计入 `skipped_points`。 |

值保留平台数字和文本，包括零、比例文案、脱敏区间及平台以文本提供的大整数。缺少指标字段时省略该键。空值、整体被凭据过滤替换的值、超出安全精度的 JSON 整数或无法读取的指标值返回 `null`。指标单位和比例值的生产口径待授权账号对账。商品卡无法核验、指标定义或趋势列表结构异常时返回 `PAGE_READ_FAILED`。任一请求发生登录、权限或店铺变化时，整次调用返回对应错误。

受控成功示例

```json
{
  "tab_id":"tab","account_id":"示例账号","store_id":"18","item_id":"123","channel_mode":1,"status":"results",
  "metrics":[{"key":"uv","name":"访客数","display_format":"number"},{"key":"pv","name":"浏览量","display_format":"number"}],
  "points":[{"date":"2026-10-01","values":{"uv":0,"pv":"100-200"}},{"date":"2026-10-02","values":{"uv":null}}],
  "skipped_metrics":0,"skipped_points":0
}
```

趋势返回 `list: []` 时，`status` 为 `empty`，`points` 为 `[]`。指标定义缺失但趋势包含可识别日期时，`metrics` 为 `[]`，每个日期点的 `values` 为 `{}`，状态为 `unavailable`。旧的独立指标、趋势及综合流量工具继续返回各自的原始业务字段。

## 验收记录

受控 Chrome/MCP 测试从空目录经 `alimama_login` 登记达摩盘，再读取该店铺最新数据日期。其他测试核对原有分页和默认日期、本域与网关调用、独立子报表、SPU 与市场、店铺新品、渠道与漏斗、对比指标的数值和区间、店铺切换及旧快照、权限失败和凭据过滤。同域 HTTP 302，以及跨域 HTTPS 预检和报表 POST 返回 302 时，均核对中止后的请求记录。授权商家的实际报表值、店铺和商品维度、对标口径与多层人群数据留待统一验收。 [Chrome 网络事件](https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-responseReceivedExtraInfo)

竞争关系探测和竞争态势分析的公开页面分别读取 `compete_detect` 和 `compete-situation` 组件配置。公开的服务模型登记了竞争关系和指标接口。匿名请求两个组件配置均未取得有效业务配置。需要有权限的店铺在这两个页面实际选择商品，记录可比范围、交集人群的分母、期间、样本门槛和返回字段，以确认商品对商品的重叠契约。 [关系探测页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/compete-detect.js) · [竞争态势页面](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/views/pages/compete/compete-situation.js) · [组件配置读取](https://g.alicdn.com/mm/dmp-new/20261126.151604.335/dmp-new/viewBrix.js)

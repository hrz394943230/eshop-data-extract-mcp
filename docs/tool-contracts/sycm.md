# 生意参谋工具契约

生意参谋包含 38 个只读 MCP 工具。使用已登录的生意参谋 Chrome 标签调用 `login`，传 `{"platform":"taobao_tmall","primary_platform":"sycm","platforms":["sycm"]}`，有多个标签时切到目标标签页，无法确定目标时关闭多余的同平台标签后重试。本地会话管理器登记当前账号、店铺和报表路径 Cookie。页面已登录时，登录昵称与淘宝 MTop 会话一致，店铺编号与生意参谋页眉的当前店铺一致。

同一会话中，淘宝浏览器 Cookie `tfstk` 和生意参谋同站 Cookie `JSESSIONID` 的值可在校验与查询之间轮换。读取商品榜单时平台还可能首次发放 `/cc/item/view` 的专用 Cookie。会话仍核对 Cookie 域、路径和其他值，并检查报表返回是否含凭据。已登记的其他凭据变化时重新核对登录。遇到平台验证时由账号使用人在 Chrome 中完成。 [生意参谋网页客户端](https://g.alicdn.com/dt/sycm-micro-v2/2.0.214/index.js)

可以在选定的账号和店铺登录后运行真实 Chrome 验收。默认连接 `9222`。当浏览器使用其他端口时设置 `CDP_PORT`，同时打开多个生意参谋标签时设置 `SYCM_UAT_TAB_ID`。脚本只打印用例状态、错误码和计数。

```sh
node --import tsx scripts/sycm-live-uat.mjs
```

## 生意参谋当前经营看板

`sycm_read_current_shop_overview` 从已登记的生意参谋标签读取当前可见的指标卡。最小请求为 `{}`。可传 `tab_id` 和 `view`，其中 `realtime` 选择「实时概况」，`overview` 选择「整体看板」或「经营概况」，`transactions` 选择「交易分析 → 交易概况 → 交易总览」。同一选择匹配多张打开的看板时返回 `REPORT_REQUIRED`。指标和空态取自当前看板标题所属区域。存在后续标题时，统计周期为 `null`。实际后台的页面标记和口径待授权账号确认。 [生意参谋产品说明](https://developer.alibaba.com/docs/doc.htm?articleId=103513&docType=1&treeId=47) · [整体看板与交易总览取数说明](https://tjj.beijing.gov.cn/zwgkai/tjzd_31386/cgdczd/2025nb2026db/jctjbbzd_2025/qt_2025/202603/P020260316607468010384.pdf#page=81)

输出含 `tab_id`、`account_id`、可空的 `store_id`、`view` 和 `report_title`。选中标签或看板声明店铺时，声明须与当前登记店铺一致。页面给出的统计周期、统计时间或数据日期可归属于当前指标卡时填入 `period_text`。可确定绝对日期时返回 `start_date`、`end_date`，显示「今日」或「近 7 天」时保留周期文字且日期为 `null`。

| `metrics[].metric` | 页面指标 | 单位 |
| --- | --- | --- |
| `paid_amount` | 支付金额 | `CNY` |
| `visitor_count` | 访客数 | `people` |
| `page_views` | 浏览量 | `views` |
| `paid_orders` | 支付订单数 | `orders` |
| `paid_buyers` | 支付买家数 | `people` |
| `payment_conversion_rate` | 支付转化率 | `ratio` |
| `paid_per_buyer` | 客单价 | `CNY` |
| `successful_refund_amount` | 成功退款金额，仅经营看板 | `CNY` |

每条指标附 `unit`、`display`（页面显示文本）和 `value`（可确认为数值时）。示例 `{"metric":"payment_conversion_rate","unit":"ratio","display":"3.20%","value":0.032}`。「1.2 万」和「--」保留显示文字并使用 `value: null`。缺少、无法唯一匹配、显示单位不符或命中凭据过滤的指标省略。看板明确显示暂无数据时返回 `status: "empty"`、`metrics: []`。无法识别时返回 `status: "unrecognized"`。识别到指标时返回 `status: "results"`。

请求 `{"view":"transactions"}` 可取得当前交易总览。经营看板的零退款示例为 `{"metric":"successful_refund_amount","unit":"CNY","display":"￥0.00","value":0}`。

```json
{
  "tab_id":"tab","account_id":"店铺账号","store_id":"42","view":"transactions","report_title":"交易总览",
  "status":"results","period_text":"2026-10-08 至 2026-10-14","start_date":"2026-10-08","end_date":"2026-10-14",
  "metrics":[{"metric":"paid_amount","unit":"CNY","display":"￥736.20","value":736.2}]
}
```

### 生意参谋店铺资料

`sycm_get_shop_profile` 的最小请求为 `{}`，可传 `tab_id`。返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone: "Asia/Shanghai"`、`status`、`shop_type`、`main_category_id` 和 `main_category_name`。`shop_type` 仅在工作台明确标记淘宝或天猫时返回 `taobao` 或 `tmall`。主营类目为平台返回的一级类目，ID 保留十进制字符串。字段缺失或无法确认时返回 `null`。有可信字段时为 `results`，有已登记字段但均无法确认时为 `unrecognized`，都未提供时为 `empty`。 [工作台店铺类型与主营类目请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L132)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "status":"results","shop_type":"tmall","main_category_id":"901","main_category_name":"家纺"
}
```

### 生意参谋店铺历史日趋势

`sycm_get_shop_daily_trend` 在已登记的生意参谋标签中查询当前店铺历史经营趋势。最小请求为 `{}`。`tab_id` 可指定 Chrome 标签。`end_date` 取北京时间自然日 `YYYY-MM-DD`，默认是生意参谋可用日期目录的 `flow_monitor_overview.updateDay`。截止日超过最新可用日时返回 `REPORT_FILTER_INVALID`。查询使用工作台的日期目录和店铺日趋势，只在当前生意参谋网页中发送固定 GET。登录、请求路径的 Cookie、账号及店铺沿用商家会话。人工验证、登录失效和读取中换店会立即停止。授权店铺需核对当前数据版本的可用日期和日趋势覆盖。 [生意参谋字段说明](https://developer.alibaba.com/docs/doc.htm?articleId=120314&docType=1&treeId=336) · [已公开实现中的工作台请求与数据形状](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L125)

工作台页眉需提供可核对的当前店铺。日趋势查询在日期目录与趋势请求之间再次核验 Cookie。两个主动查询要求 Chrome 能从 `JSON.parse` 取得原始数值，浏览器无法提供时返回 `PAGE_READ_FAILED`。

返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone: "Asia/Shanghai"`、`status`、`latest_available_date`、`requested_end_date` 和平台实返 `start_date`、`end_date`。`rows` 保持平台原顺序，每行 `date` 为明确归属的统计自然日，最多 30 行。序列缺值返回 `null`。零值为 `"0"` 等原始数值写法，金额和比例用保留原精度的字符串。数量是非负整数，也以字符串保留。日期轴与指标序列长度不匹配，或日期轴与请求截止日不符时，返回 `PAGE_READ_FAILED`。明确空日期轴返回 `status: "empty"`、空 `rows` 和两个 `null` 日期边界。

金额为人民币元，包括 `paid_amount`（支付金额）、`paid_per_buyer`（客单价）、`net_paid_amount`（净支付金额）、`successful_refund_amount`（按完结时间统计的退款金额）和 `returning_buyer_paid_amount`（老买家支付金额）。人数包括 `visitor_count`、`paid_buyers`、`cart_people`，`page_views` 为浏览次数，`paid_items` 为支付件数，`payment_conversion_rate` 为平台小数比例。各行是独立日值，访客数、买家数和转化率按平台分日返回。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "status":"results","latest_available_date":"2026-11-30","requested_end_date":"2026-11-30",
  "start_date":"2026-11-30","end_date":"2026-11-30",
  "rows":[{"date":"2026-11-30","paid_amount":"736.20","paid_buyers":"5","payment_conversion_rate":"0.025",
    "paid_per_buyer":"147.24","visitor_count":"200","page_views":"600","paid_items":"8","cart_people":"19",
    "net_paid_amount":null,"successful_refund_amount":"0","returning_buyer_paid_amount":null}]
}
```

### 生意参谋实时经营总览

`sycm_get_shop_realtime_overview` 从当前已登记的生意参谋店铺会话主动读取工作台实时总览。最小请求为 `{}`，可用 `tab_id` 指定标签。固定请求实时总览的 `today`，记录查询时的北京时间自然日 `date`。平台若同时提供统计日，其值需与当天一致。查询期间跨日、切店、登录失效或要求人工验证时返回标准错误。 [公开实现的实时请求及指标](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L239) · [阿里巴巴实时数据说明](https://developer.alibaba.com/docs/doc.htm?articleId=103513&docType=1&treeId=47)

输出含 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`date`、`status` 和 `metrics`。`paid_amount` 和 `net_paid_amount` 为人民币元，`paid_buyers`、`visitor_count`、`cart_people` 和 `shop_customers` 为人数，`page_views` 为浏览次数，`paid_items` 为件数，`paid_suborders` 为支付子订单数。`payment_conversion_rate` 和 `paid_amount_refund_rate` 为平台小数比例。按字段保留数值原精度，返回字符串或 `null`。`results` 表示有一项或更多可确认的指标，`empty` 表示实时响应明确提供当天对象且已登记指标均缺失，`unrecognized` 表示平台有对应字段，但这些值均无法确认或需过滤。空值不折算为零。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "date":"2026-11-30","status":"results","metrics":{"paid_amount":"12.30","paid_buyers":"1",
    "payment_conversion_rate":"0.025","paid_items":"2","paid_suborders":"2","visitor_count":"40",
    "page_views":null,"cart_people":null,"net_paid_amount":"12.30","paid_amount_refund_rate":"0","shop_customers":null}
}
```

### 生意参谋按周期经营概况

`sycm_get_shop_period_overview` 查询当前已登记店铺的流量和交易汇总。最小请求为 `{}`。可传 `tab_id`、北京时间自然日 `end_date`（`YYYY-MM-DD`）及 `period`。`day`、`recent7`（默认）和 `recent30` 分别覆盖含截止日的 1、7 和 30 个自然日。截止日默认为工作台最新可用日。超过该日返回 `REPORT_FILTER_INVALID`。汇总值由平台按整个所选周期返回。 [工作台流量与交易请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L125) · [阿里巴巴字段说明](https://developer.alibaba.com/docs/doc.htm?articleId=120314&docType=1&treeId=336)

返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone: "Asia/Shanghai"`、`period`、`latest_available_date`、`start_date`、`end_date` 和 `status`。`traffic` 与 `trade` 各有 `status` 和 `metrics`。所有指标返回数值字符串或 `null`，金额和比例保留平台精度。例 `{"end_date":"2026-11-30","period":"recent7"}` 的 `start_date` 为 `2026-11-24`。

| 数据组 | 单位 | 指标 |
| --- | --- | --- |
| `traffic` | 人民币元 | `paid_amount`、`paid_per_buyer`、`paid_per_visitor` |
| `traffic` | 人数 | `visitor_count`、`product_visitors`、`new_visitors`、`returning_visitors`、`paid_buyers`、`new_paid_buyers`、`returning_paid_buyers`、`cart_people`、`product_collectors`、`shop_followers` |
| `traffic` | 次数或人均次数 | `page_views`、`average_page_views` |
| `traffic` | 秒 | `average_stay_seconds` |
| `traffic` | 小数比例 | `payment_conversion_rate`、`bounce_rate` |
| `trade` | 人民币元 | `order_amount` |
| `trade` | 人数 | `order_buyers` |
| `trade` | 小数比例 | `order_conversion_rate`、`order_to_payment_rate` |

数据组 `results` 至少有一项可确认的指标，`empty` 表示已成功读取且已登记字段均缺失，`unrecognized` 表示有对应字段但值均无法确认，`permission_denied` 表示工作台明确拒绝该数据组的权限且指标均为 `null`。两个组都为空时顶层返回 `empty`，都无法识别时返回 `unrecognized`。任一组无权限或无法识别时，其他可读取结果随 `partial` 一并返回。两个组都明确拒绝时返回 `PERMISSION_DENIED`。人工验证、登录失效、会话变更或平台回传周期不符时停止查询并返回标准错误。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","status":"results",
  "traffic":{"status":"results","metrics":{"paid_amount":"100.05","paid_buyers":"2","payment_conversion_rate":"0.01",
    "paid_per_buyer":"50.025","visitor_count":"200","page_views":"250","product_visitors":null,"paid_per_visitor":null,
    "new_visitors":null,"returning_visitors":null,"bounce_rate":null,"average_stay_seconds":null,"average_page_views":"1.25",
    "cart_people":"0","product_collectors":null,"shop_followers":null,"new_paid_buyers":null,"returning_paid_buyers":null}},
  "trade":{"status":"results","metrics":{"order_amount":"116.55","order_buyers":"2","order_conversion_rate":"0.01",
    "order_to_payment_rate":"0.95"}}
}
```

### 生意参谋店铺流量来源

`sycm_get_shop_traffic_sources` 查询当前店铺按访客数降序的主要流量来源。最小请求为 `{}`。支持同一工作台的 `tab_id`、`end_date`、`period`，默认截止日和自然日窗口同按周期经营概况。可传 `limit`，范围为 1 至 100 个一级来源，默认 20。数据包含工作台返回的子来源时，最多读到第 4 层，合计最多保留 200 行。 [工作台流量来源请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L251)

返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`limit`、`status`、`truncated` 和 `rows`。`rows[].parent_index` 指向返回数组中父来源的零基下标，一级来源为 `null`。`source` 是来源名称，`source_id` 为平台来源标识或 `null`。平台明确返回空列表时为 `empty`。平台提供了行但无法确认来源时为 `unrecognized`。有行被省略或超出读取上限时 `truncated` 为 `true`。

`metrics` 内包括 `visitor_count`、`cart_people`、`paid_buyers`（人数）、`page_views`（次数）、`collected_items`、`paid_items`（件数）、`paid_amount`（人民币元）及 `payment_conversion_rate`（小数比例）。所有值都是保留精度的字符串或 `null`，零值保留为 `"0"` 等数值写法。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "limit":20,"status":"results","truncated":false,"rows":[{"source_id":"search","source":"手淘搜索","parent_index":null,
    "metrics":{"visitor_count":"200","page_views":null,"cart_people":null,"paid_buyers":"1",
    "payment_conversion_rate":"0.005","paid_amount":null,"collected_items":null,"paid_items":null}}]
}
```

### 生意参谋店铺商品排行

`sycm_get_shop_product_ranking` 查询当前店铺指定周期的商品表现。最小请求为 `{}`。支持 `tab_id`、`end_date`、`period`，默认截止日与自然日窗口同按周期经营概况。`page` 默认 1，支持 1 至 1000。`page_size` 默认 20，支持 1 至 100。`sort_by` 支持 `paid_amount`（默认）、`product_visitors`、`paid_items`、`payment_conversion_rate`、`cart_items` 和 `product_collectors`，平台按降序返回。 [工作台商品排行请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L286)

返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`page`、`page_size`、`sort_by`、`status`、`total`、`has_next`、`truncated` 和 `rows`。`total` 根据平台本次返回的商品总数填入整数十进制字符串，缺失时 `total` 和 `has_next` 为 `null`。`position` 是根据页码、每页大小和原始行序计算的位置，`item_id` 保留平台十进制 ID，`item_name` 可空。空页为 `empty`，有供应行但均缺少可用商品 ID 时为 `unrecognized`，省略其中的行时 `truncated` 为 `true`。接口声明店铺或筛选范围不符时返回标准错误。

| 单位 | `rows[].metrics` |
| --- | --- |
| 人民币元 | `paid_amount`、`order_amount`、`successful_refund_amount`、`paid_per_buyer`、`paid_per_visitor` |
| 人数 | `paid_buyers`、`product_visitors`、`search_visitors`、`search_paid_buyers`、`product_collectors`、`order_buyers` |
| 小数比例 | `payment_conversion_rate`、`search_payment_conversion_rate`、`bounce_rate` |
| 件数、浏览次数、秒 | `paid_items`、`cart_items`、`product_views`、`average_stay_seconds` |

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "page":2,"page_size":2,"sort_by":"product_visitors","status":"results","total":"3","has_next":false,"truncated":false,
  "rows":[{"item_id":"9007199254740995","item_name":"示例商品","position":3,"metrics":{"paid_amount":"36.50",
    "paid_items":"2","paid_buyers":"1","payment_conversion_rate":null,"product_visitors":"12","product_views":"19",
    "search_visitors":null,"search_paid_buyers":null,"search_payment_conversion_rate":null,"cart_items":"0",
    "product_collectors":null,"order_amount":null,"order_buyers":null,"successful_refund_amount":null,
    "paid_per_buyer":null,"paid_per_visitor":null,"bounce_rate":null,"average_stay_seconds":null}}]
}
```

### 生意参谋店铺单日核心指标

`sycm_get_shop_daily_core_metrics` 的最小请求为 `{}`。可传 `tab_id` 和北京时间自然日 `end_date`（`YYYY-MM-DD`），默认工作台最新可用日。输出含 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period: "day"`、`latest_available_date`、`start_date`、`end_date`、`status` 和 `metrics`。开始日和截止日相同。`metrics` 取当前店铺数据，按字段返回保留精度的字符串或 `null`。`results` 表示至少一项指标有效，`empty` 表示登记字段没有值，`unrecognized` 表示平台提供字段但值均无法确认。 [单日工作台字段与请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L173)

| 单位 | 指标 |
| --- | --- |
| 人民币元 | `paid_amount`、`paid_per_buyer`、`net_paid_amount`、`successful_refund_amount`（按退款完结日）、`refund_amount_by_payment_date`（按支付日）、`returning_buyer_paid_amount`、`repeat_purchase_amount`、`sitewide_promotion_spend`、`affiliate_commission` |
| 人数 | `visitor_count`、`paid_buyers`、`repeat_buyers`、`cart_people`、`shop_customers` |
| 小数比例 | `payment_conversion_rate`、`successful_refund_rate`、`paid_amount_refund_rate`、`order_refund_rate`、`consultation_rate`、`wangwang_positive_rating_rate`、`pickup_within_24h_rate` |
| 次、件、支付子订单、天、小时 | `page_views`、`paid_items`、`cart_items`、`paid_suborders`、`refund_processing_days`、`delivery_hours` |

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"day","latest_available_date":"2026-11-30","start_date":"2026-11-30","end_date":"2026-11-30","status":"results",
  "metrics":{"visitor_count":"23","page_views":null,"paid_amount":null,"paid_buyers":null,"payment_conversion_rate":null,
    "paid_per_buyer":null,"paid_items":null,"paid_suborders":null,"net_paid_amount":"-1.50","successful_refund_amount":"18.40",
    "refund_amount_by_payment_date":"9.90","successful_refund_rate":null,"paid_amount_refund_rate":null,"order_refund_rate":null,
    "returning_buyer_paid_amount":null,"repeat_purchase_amount":null,"repeat_buyers":null,"consultation_rate":null,"cart_people":null,
    "cart_items":"0","shop_customers":null,"sitewide_promotion_spend":null,"affiliate_commission":null,
    "wangwang_positive_rating_rate":null,"refund_processing_days":"0.5","delivery_hours":null,"pickup_within_24h_rate":null}
}
```

### 生意参谋店铺同行基准

`sycm_get_shop_daily_peer_benchmarks` 的最小请求为 `{}`，可传 `tab_id` 和北京时间 `end_date`，默认工作台最近可用自然日且 `period` 固定为 `day`。返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`status`、`self`（本店）、`peer_mean`（同行均值）和 `peer_high`（平台同行优秀值）。各组含 `paid_amount`、`paid_per_buyer`（人民币元）、`paid_buyers`、`visitor_count`、`cart_people`（人数）、`page_views`（次数）、`payment_conversion_rate`、`successful_refund_rate`、`consultation_rate`（小数比例）。同行人数和次数可能是小数。所有数值保留精度，缺失的指标为 `null`。有可用指标时为 `results`，有已登记字段但均无法确认时为 `unrecognized`，空指标为 `empty`。 [工作台同行指标和比较组](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L177)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"day","latest_available_date":"2026-11-30","start_date":"2026-11-29","end_date":"2026-11-29","status":"results",
  "self":{"paid_amount":"27.05","paid_buyers":null,"visitor_count":"11","payment_conversion_rate":null,"paid_per_buyer":null,
    "page_views":null,"cart_people":null,"successful_refund_rate":null,"consultation_rate":null},
  "peer_mean":{"paid_amount":"35.0","paid_buyers":null,"visitor_count":"12.50","payment_conversion_rate":null,"paid_per_buyer":null,
    "page_views":null,"cart_people":null,"successful_refund_rate":"0.02","consultation_rate":null},
  "peer_high":{"paid_amount":"301.56","paid_buyers":null,"visitor_count":"78.1","payment_conversion_rate":null,"paid_per_buyer":null,
    "page_views":null,"cart_people":null,"successful_refund_rate":null,"consultation_rate":null}
}
```

`sycm_get_shop_peer_daily_trend` 的最小请求为 `{}`，可传 `tab_id`、`end_date`。返回与历史日趋势相同的身份和实际窗口字段，`status` 取 `results`、`empty` 或 `unrecognized`，`rows` 最多 30 自然日。每行包含北京时间 `date` 和 `self`、`peer_mean`、`peer_high`。三个组各有 `paid_amount`（人民币元）、`paid_buyers` 和 `visitor_count`（人数）。本店使用其日期轴，同行如声明日期须完全对齐。空日期轴时返回 `empty` 和空行，已给日期但指标都不可用返回 `unrecognized`。 [同行基准日趋势结构](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L212)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "latest_available_date":"2026-11-30","requested_end_date":"2026-11-30","start_date":"2026-11-30","end_date":"2026-11-30",
  "status":"results","rows":[{"date":"2026-11-30","self":{"paid_amount":"0","paid_buyers":null,"visitor_count":"0"},
    "peer_mean":{"paid_amount":null,"paid_buyers":null,"visitor_count":"1.2"},"peer_high":{"paid_amount":null,"paid_buyers":null,"visitor_count":"10"}}]
}
```

### 生意参谋店铺推广概况

`sycm_get_shop_promotion_overview` 的最小请求为 `{}`。支持 `tab_id`、`end_date` 和 `period`，默认截止日和日期窗口同按周期经营概况。返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`status`、`metrics`，指标状态同单日核心指标。`promotion_spend` 和 `advertising_attributed_paid_amount` 为人民币元，`promotion_clicks` 为点击次数，`promotion_roi` 为工作台返回的总 ROI 倍数。均返回数值字符串或 `null`。配置缺少权限时返回 `PERMISSION_DENIED`。 [工作台推广请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L193)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","status":"results",
  "metrics":{"promotion_spend":"4.99","promotion_clicks":"0","promotion_roi":"3.15","advertising_attributed_paid_amount":"15.72"}
}
```

### 生意参谋店铺引流搜索词

`sycm_list_shop_traffic_search_words` 的最小请求为 `{}`。支持 `tab_id`、`end_date`、`period`，周期默认同按周期经营概况。`page`（1 至 1000，默认 1）、`page_size`（1 至 100，默认 20）控制分页。`sort_by` 可选 `visitor_count`（默认）、`paid_buyers`、`cart_people` 或 `product_collectors`，由平台降序返回。 [店铺引流搜索词接口](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L406)

返回同商品排行的身份、周期和分页字段，`rows[]` 由 `keyword` 和 `metrics` 组成。`total` 为商品排行同样规则的十进制总条数字符串，缺失时 `total` 和 `has_next` 为 `null`。平台返回空页时为 `empty`，有行但全部关键词无法确认时为 `unrecognized`，有行省略时 `truncated` 为 `true`。`metrics` 中 `visitor_count`、`cart_people`、`product_collectors` 和 `paid_buyers` 是人数，`paid_amount`、`paid_per_buyer` 和 `paid_per_visitor` 是人民币元，`payment_conversion_rate` 是小数比例。值为字符串或 `null`。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "page":1,"page_size":20,"sort_by":"visitor_count","status":"results","total":"1","has_next":false,"truncated":false,
  "rows":[{"keyword":"家用抱枕","metrics":{"visitor_count":"8","cart_people":"0","product_collectors":null,
    "paid_buyers":null,"paid_amount":"15.05","payment_conversion_rate":null,"paid_per_buyer":null,"paid_per_visitor":null}}]
}
```

### 生意参谋单商品分析

以下工具的最小请求均为 `{"item_id":"9007199254740997"}`。`item_id` 接受 1 至 32 位正整数 ID 字符串。每次先在当前已登记店铺的商品列表中按 ID 查询，确认存在完全相同的商品 ID 后读取详情。列表无法确认归属时返回 `PERMISSION_DENIED`。详情、趋势、SKU 或流量来源声明的商品或店铺与请求冲突时返回 `IDENTITY_MISMATCH`。可传 `tab_id` 和北京时间 `end_date`，默认工作台最新可用日。 [单商品的四类工作台请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/sycm.mjs#L333)

均返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`item_id`、`period`、`latest_available_date`、`start_date`、`end_date` 及 `status`。`results` 表示至少有一项可用指标或一条可确认的行，`empty` 表示没有可用字段或为空列表，`unrecognized` 表示有候选字段或行但无法确认。指标保留平台精度，返回字符串或 `null`。

#### 商品经营概况

`sycm_get_product_overview` 可传 `period` 选择 `day`、`recent7`（默认）或 `recent30`。`metrics` 包括以下字段。

| 单位 | 指标 |
| --- | --- |
| 人民币元 | `paid_amount`、`order_amount`、`returning_buyer_paid_amount`、`successful_refund_amount`、`paid_per_visitor`、`promotion_spend` |
| 人数 | `paid_buyers`、`product_visitors`、`cart_people`、`order_buyers`、`product_collectors`、`new_paid_buyers`、`returning_paid_buyers` |
| 件数或浏览次数 | `paid_items`、`order_items`、`cart_items`、`product_views` |
| 小数比例 | `payment_conversion_rate`、`order_conversion_rate`、`visit_to_cart_rate`、`visit_to_collection_rate`、`bounce_rate`、`consultation_payment_conversion_rate`、`silent_payment_conversion_rate` |
| 秒、倍数、分数 | `average_stay_seconds`、`direct_promotion_roi`、`description_score` |

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "item_id":"9007199254740997","period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","status":"results",
  "metrics":{"paid_amount":"7.40","paid_items":null,"paid_buyers":null,"product_visitors":null,"payment_conversion_rate":null,
    "cart_people":null,"product_views":null,"order_amount":null,"order_buyers":null,"order_items":"3","order_conversion_rate":null,
    "cart_items":"0","visit_to_cart_rate":"0.125","product_collectors":null,"visit_to_collection_rate":"0.007","new_paid_buyers":null,
    "returning_paid_buyers":null,"returning_buyer_paid_amount":null,"successful_refund_amount":null,"paid_per_visitor":null,"bounce_rate":null,
    "average_stay_seconds":null,"promotion_spend":null,"direct_promotion_roi":null,"consultation_payment_conversion_rate":null,
    "silent_payment_conversion_rate":null,"description_score":null}
}
```

#### 商品历史日趋势

`sycm_get_product_daily_trend` 固定 `period: "recent30"`，查询含截止日的最近 30 个北京时间自然日。`rows` 最多 30 行。`date_alignment: "explicit"` 表示平台提供有效日期轴，否则为 `sequence`，此时 `rows[].date` 为 `null` 并保留平台顺序。`position` 从 1 开始。平台日期越界、无序或与序列长度不一致时返回 `PAGE_READ_FAILED`。`metrics` 为 `paid_amount`（人民币元）、`paid_items`（件数）、`paid_buyers`、`product_visitors`、`cart_people`（人数）及 `payment_conversion_rate`（小数比例）。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "item_id":"9007199254740997","period":"recent30","latest_available_date":"2026-11-30","start_date":"2026-11-01","end_date":"2026-11-30",
  "status":"results","date_alignment":"sequence","rows":[{"date":null,"position":1,
    "metrics":{"paid_amount":"14.50","paid_items":null,"paid_buyers":null,"product_visitors":"10","payment_conversion_rate":null,"cart_people":null}}]
}
```

#### 商品 SKU 表现

`sycm_list_product_skus` 支持 `period`（默认 `recent7`）、`page`（1 至 1000，默认 1）和 `page_size`（1 至 100，默认 20）。按支付金额降序。返回 `page`、`page_size`、`total`、`has_next`、`truncated`、`rows`。`total` 为可信的平台总数，使用十进制字符串，未提供时为 `null`，此时 `has_next` 也为 `null`。`rows[]` 提供 `sku_id`（十进制字符串）、可空的 `sku_name`，以及 `paid_amount`（人民币元）、`paid_items` 和 `cart_items`（件数）、`paid_buyers`（人数）。有行省略时 `truncated` 为 `true`。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "item_id":"9007199254740997","period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "status":"results","page":1,"page_size":20,"total":"1","has_next":false,"truncated":false,
  "rows":[{"sku_id":"9007199254740995","sku_name":"大小：小","metrics":{"paid_amount":"5.00","paid_items":null,"paid_buyers":null,"cart_items":"0"}}]
}
```

#### 商品流量来源

`sycm_get_product_traffic_sources` 支持 `period` 和 `limit`，默认近 7 天、20 个一级来源，限制和子来源结构同店铺流量来源。输出沿用店铺流量来源的 `limit`、`truncated` 和所有 `rows` 字段，并增加 `item_id`。查询商品来源视图的全部人群。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "item_id":"9007199254740997","period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "status":"results","limit":20,"truncated":false,"rows":[{"source_id":"rec","source":"宝贝推荐","parent_index":null,
    "metrics":{"visitor_count":"0","page_views":null,"cart_people":null,"paid_buyers":"3","payment_conversion_rate":null,
    "paid_amount":null,"collected_items":null,"paid_items":null}}]
}
```

### 生意参谋市场普惠版类目

`sycm_list_market_categories` 列出当前登记店铺可查看的市场类目。最小请求为 `{}`。可传 `tab_id`、`query`（按类目路径或十进制类目 ID 搜索）、`leaf_only`（默认 `false`）和 `limit`（1 至 100，默认 50）。输出含 `platform`、`tab_id`、`account_id`、`store_id`、`timezone: "Asia/Shanghai"`、`status`、`total`、`truncated` 和 `categories`。`total` 是通过筛选的已识别类目数，`truncated` 表示存在省略的行或达到返回上限。`categories[].category_id` 和 `parent_category_id` 为十进制字符串，一级类目父 ID 为 `null`。`level` 取 `first`、`second`、`deeper`。`path` 依次列出当前响应中能确认的祖先名称和本类目名称，最多 12 层。 [市场普惠版授权类目请求和响应](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L15)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "status":"results","total":1,"truncated":false,
  "categories":[{"category_id":"901","parent_category_id":"500","name":"家纺","level":"second","leaf":true,"path":["家用","家纺"]}]
}
```

### 生意参谋市场普惠版类目大盘

`sycm_get_market_category_overview` 的最小请求为 `{"category_id":"901"}`，使用 `sycm_list_market_categories` 返回的二级或更细类目 ID。可传 `tab_id`、`period` 和北京时间 `end_date`，统计期默认同按周期经营。每次查询都会核对当前店铺的类目授权。目录中没有的类目返回 `PERMISSION_DENIED`，一级类目返回 `REPORT_FILTER_INVALID`。类目或周期回传与请求冲突时返回 `PAGE_READ_FAILED`。 [市场类目大盘请求和响应](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L147)

返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`category_id`、`category_name`、`market_version: "free"`、`status` 和 `metrics`。指标有 `paid_buyers`（支付买家数）、`payment_amount_share`（支付金额占比）、`payment_amount_growth_rate`（支付金额增速）和 `supply_demand_ratio`（供需比）。按市场普惠版保留区间、阈值、百分号及 `万` 等单位字符，缺失为 `null`。至少一项有值时为 `results`，明确无可用字段时为 `empty`，有对应字段但值均无法确认时为 `unrecognized`。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","status":"results",
  "metrics":{"paid_buyers":"7500 ~ 1万","payment_amount_share":"10% ~ 15%","payment_amount_growth_rate":"-5% ~ 0%","supply_demand_ratio":"0"}
}
```

### 生意参谋市场商品与店铺排行

`sycm_list_market_item_rankings` 和 `sycm_list_market_shop_rankings` 的最小请求均为 `{"category_id":"901"}`。可传 `tab_id`、`period` 和 `end_date`，默认生意参谋最新可用的近 7 天。`page` 为 1 至 1000（默认 1），`page_size` 为 1 至 100（默认 20）。商品排行的 `rank_by` 可选 `paid_buyers`（交易总量，默认）、`growth`（交易增速）、`visitors`（流量）、`cart_and_collection`（加购收藏）、`new_items`（新品流量）。店铺排行支持 `paid_buyers` 与 `growth`。可选 `price_segment_id` 为当前类目和周期的价格段 ID。每次验证类目权限，指定价格段时核对当期价格段目录，价格段不可用时返回 `REPORT_FILTER_INVALID`。 [市场榜单与价格段接口](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L97)

两个排行均返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`period`、`latest_available_date`、`start_date`、`end_date`、`category_id`、`category_name`、`market_version: "free"`、`rank_by`、可空的 `price_segment_id`、`page`、`page_size`、`has_next`、`total`、`status`、`truncated` 和 `rows`。总数明确时以十进制字符串返回，决定 `has_next`，否则两者为 `null`。完全无行时为 `empty`，有行但均无法确认对象时为 `unrecognized`，至少一行可用时为 `results`。省略行时 `truncated` 为 `true`。

两种排行都有 `rank`（名次）、`rank_change`（平台排名变化）、`shop_name`、`is_tmall`、`paid_buyers` 和 `visitors`（人数）。商品榜另有十进制 `item_id`、`item_name`、`search_visitors`、`cart_people`、`collectors`（人数）、`is_current_shop_item`。店铺榜另有 `sale_items`（在售商品数）和 `is_current_shop`。指标按平台原样保留区间或十进制字符串，缺失为 `null`。后两个归属标记和 `is_tmall` 只在平台明确提供布尔值时有值。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","rank_by":"visitors","price_segment_id":"0",
  "page":2,"page_size":1,"total":"3","has_next":true,"status":"results","truncated":false,
  "rows":[{"rank":"3","rank_change":"-2","shop_name":"市场店铺","is_tmall":true,"paid_buyers":null,"visitors":"7500 ~ 1万",
    "item_id":"9007199254740995","item_name":"榜单商品","search_visitors":"100 ~ 200","cart_people":null,"collectors":null,"is_current_shop_item":false}]
}
```

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","rank_by":"growth","price_segment_id":null,
  "page":1,"page_size":20,"total":null,"has_next":null,"status":"results","truncated":false,
  "rows":[{"rank":"1","rank_change":null,"shop_name":"案例商店","is_tmall":false,"paid_buyers":null,"visitors":null,
    "sale_items":"5 ~ 10","is_current_shop":true}]
}
```

### 生意参谋市场搜索词排行

`sycm_list_market_search_words` 的最小请求为 `{"category_id":"901"}`。日期、店铺权限和分页约定同市场排行。`rank_type` 可选 `hot`（热搜，默认）或 `soar`（飙升），`word_type` 可选 `search`（搜索词，默认）或 `core`（核心词）。`query` 可选，去掉首尾空格后 1 至 120 字，作为工作台搜索过滤词。输出与市场排行共用类目、日期、状态、分页和省略标记，筛选字段为 `rank_type`、`word_type`。`rows[]` 含 `keyword`、`rank`（名次）、`popularity`（搜索热度）、`click_rate`（点击率）、`payment_rate`（支付转化率）和 `rise`（搜索热度变化）。指标按市场普惠版保留区间、百分号或指数文本，缺失为 `null`。 [市场关键词排行接口](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L127)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","rank_type":"soar","word_type":"core",
  "page":1,"page_size":20,"total":"1","has_next":false,"status":"results","truncated":false,
  "rows":[{"keyword":"抱枕简约","rank":"1","popularity":"1500 ~ 2000","click_rate":"20% ~ 25%","payment_rate":"0","rise":"90% ~ 95%"}]
}
```

### 生意参谋市场排行价格段目录

`sycm_list_market_price_segments` 的最小请求为 `{"category_id":"901"}`。接受 `tab_id`、`end_date` 和 `period`，日期和类目权限约定同市场排行。返回市场版别、类目、身份、日期、`status`、`truncated` 和 `rows`，最多 200 行。`rows[].price_segment_id` 为十进制字符串，`label` 为人民币区间显示文字。两个市场排行可使用返回的 ID 作为 `price_segment_id`。 [市场排行价格段来源](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L122)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","status":"results","truncated":false,
  "rows":[{"price_segment_id":"0","label":"0 ~ 30 元"}]
}
```

### 生意参谋市场类目洞察价格带

`sycm_list_market_price_bands` 的最小请求为 `{"category_id":"901"}`。可传 `tab_id`、`period` 和 `end_date`，日期及授权同市场排行。返回市场普惠版身份、类目和日期、`status`、`truncated` 与最多 200 个 `rows`。`band_id` 为十进制字符串，`label` 为平台价格区间文字，`paid_buyers` 为支付买家人数的原始区间或 `null`。`quadrant` 分别取 `high_growth_high_sales`、`high_growth_low_sales`、`low_growth_high_sales`、`low_growth_low_sales`，对应增长快或慢、成交多或少。价格带按 ID 数值升序。 [价格带分组与工作台请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L189)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","status":"results","truncated":false,
  "rows":[{"band_id":"120","label":"120 元起","quadrant":"high_growth_high_sales","paid_buyers":"7500 ~ 1万"}]
}
```

`sycm_list_market_price_band_items` 的最小请求为 `{"category_id":"901","band_id":"120"}`。日期同价格带，可传 `limit`（1 至 50，默认 20）。工具核对当前类目当期价格带目录，无法确认的 `band_id` 返回 `REPORT_FILTER_INVALID`。输出增加 `band_id`、`limit`，按工作台成交订单数降序保留最多指定行。热销行含十进制 `item_id`、可空的 `item_name` 和 `is_tmall`、`payment_orders`（支付订单数）、`unit_paid_price`（支付件单价，人民币元）及 `paid_amount`（人民币元）。指标保持工作台的数值或区间文字，缺失为 `null`。实际接口有数据但行不可确认时为 `unrecognized`，有行省略时 `truncated` 为 `true`。 [价格带热销商品请求和指标](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L222)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","status":"results","truncated":false,"band_id":"120","limit":20,
  "rows":[{"item_id":"9007199254740995","item_name":"区间热销商品","is_tmall":true,"payment_orders":"100 ~ 200","unit_paid_price":"120.05","paid_amount":null}]
}
```

### 生意参谋市场类目属性分析

`sycm_list_market_category_attributes` 的最小请求为 `{"category_id":"901"}`，可传 `tab_id`。目录属于当前授权类目。返回 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`category_id`、`category_name`、`market_version: "free"`、`status`、`truncated` 及最多 200 个 `rows`。每行含十进制 `attribute_id` 和属性 `name`。 [工作台属性目录](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L245)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "category_id":"901","category_name":"家纺","market_version":"free","status":"results","truncated":false,
  "rows":[{"attribute_id":"8","name":"颜色"},{"attribute_id":"9","name":"尺寸"}]
}
```

`sycm_list_market_attribute_values` 的最小请求为 `{"category_id":"901","attribute_ids":["8"]}`。`attribute_ids` 接受一项或两项不同的目录属性 ID，保持输入顺序，可传市场排行同样的日期和分页参数。返回类目、身份和日期、`attribute_ids`、`page`、`page_size`、`total`、`has_next`、`truncated`、`status` 和 `rows`。`rows[]` 包含属性组合名称 `label`、可空的工作台组合键 `value_ids`、`paid_buyers`（支付买家数）、`payment_amount_share`（支付金额占比）、`payment_amount_growth_rate`（支付金额增速）、`active_item_growth_rate`（动销商品增速）。区间或指标文本原样返回，缺失为 `null`。 [属性值分析接口及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L263)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","attribute_ids":["8","9"],
  "page":2,"page_size":1,"total":"3","has_next":true,"status":"results","truncated":false,
  "rows":[{"label":"蓝色 / 小号","value_ids":"71,81","paid_buyers":"100 ~ 200","payment_amount_share":"20% ~ 25%",
    "payment_amount_growth_rate":"-5% ~ 0%","active_item_growth_rate":"0"}]
}
```

`sycm_list_market_attribute_value_items` 的最小请求为 `{"category_id":"901","attribute_ids":["8"],"value_ids":"71"}`。使用属性分析返回的 `value_ids`，保留原顺序和分隔符。可传 `tab_id`、`period`、`end_date`、`limit`（1 至 50，默认 20）、`value_page`（1 至 1000，默认 1）和 `value_page_size`（1 至 100，默认 20）。若组合来自属性分析的其他页，传入对应页码和每页大小。工具重新核对类目、属性和组合，无法唯一确认时返回 `REPORT_FILTER_INVALID`。输出同价格带热销商品，选择字段为 `attribute_ids` 和 `value_ids`。 [属性组合热销商品接口](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L283)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","attribute_ids":["8","9"],"value_ids":"71,81",
  "status":"results","truncated":false,"limit":20,"rows":[{"item_id":"9007199254740997","item_name":"深蓝样品","is_tmall":null,
    "payment_orders":null,"unit_paid_price":"0","paid_amount":"75 ~ 80"}]
}
```

### 生意参谋竞店监控目录与表现

`sycm_list_monitored_market_shops` 的最小请求为 `{}`，可传 `tab_id`。输出含 `platform`、`tab_id`、`account_id`、`store_id`、`timezone`、`market_version: "free"`、`status`、`truncated` 和最多 200 个 `rows`。每行含 `shop_name` 和平台明确给出的 `is_tmall`（布尔值或 `null`）。使用这里返回的完整店名选择竞店。同名无法唯一匹配时返回 `REPORT_FILTER_INVALID`，目录中没有店名时返回 `PERMISSION_DENIED`。竞店的查询标识留在内部。 [竞店目录及查询行为](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L19)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "market_version":"free","status":"results","truncated":false,"rows":[{"shop_name":"竞店示例甲","is_tmall":true}]
}
```

`sycm_list_monitored_shop_performance` 的最小请求为 `{}`。可传 `tab_id`、`period`、`end_date`、`page`、`page_size`，按市场排行的日期和分页约定。返回身份、日期、市场版本、`status`、`truncated`、`page`、`page_size`、`total`、`has_next` 和 `rows`。每行含 `shop_name`、`is_tmall`、支付买家指数 `paid_buyer_index`、其周期变化 `paid_buyer_index_change`、访客指数 `visitor_index`、其周期变化 `visitor_index_change` 和最多 20 个 `tags`。指数和涨跌按平台文本返回，缺失为 `null`。 [竞店监控报表请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/market.mjs#L165)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","market_version":"free",
  "page":1,"page_size":20,"total":"1","has_next":false,"status":"results","truncated":false,
  "rows":[{"shop_name":"竞店示例甲","is_tmall":true,"paid_buyer_index":"100 ~ 220","paid_buyer_index_change":"-5% ~ 0%",
    "visitor_index":"0","visitor_index_change":"0","tags":["重点观察"]}]
}
```

### 生意参谋已监控竞店对比

`sycm_compare_monitored_shop_metrics` 的最小请求为 `{"shop_names":["竞店示例甲"]}`。支持一至两家不同的完整店名，`tab_id`、`period` 和 `end_date` 同市场排行。返回当前身份、日期、市场版本、`status`、`self` 和与输入顺序一致的 `rivals`。每家竞店含 `shop_name` 和 `metrics`。指标包括 `visitor_count`、`paid_buyers`、`cart_people`、`collectors`（人数）及 `payment_conversion_rate`。本店为精确数值字符串，转化率使用小数比例。竞店保留平台提供的数值、区间和百分号。缺失为 `null`。 [竞店指标、走势和授权目录](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L19)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","market_version":"free","status":"results",
  "self":{"visitor_count":"30","paid_buyers":null,"payment_conversion_rate":"0.0500","cart_people":null,"collectors":null},
  "rivals":[{"shop_name":"竞店示例甲","metrics":{"visitor_count":"1000 ~ 2000","paid_buyers":null,"payment_conversion_rate":"1% ~ 5%","cart_people":"0","collectors":null}}]
}
```

`sycm_compare_monitored_shop_daily_trend` 的最小请求同竞店指标对比，固定返回 `period: "recent30"`。可传 `tab_id`、`end_date`、`metric`。`metric` 支持以上五项指标，默认 `visitor_count`。`rows[]` 含 `date`（北京时间自然日）、本店 `self` 和 `rivals[]`（`shop_name`、`value`）。最多 30 行。平台日期轴或序列长度不一致时返回 `PAGE_READ_FAILED`。 [平台日期序列与指标请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L69)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent30","latest_available_date":"2026-11-30","start_date":"2026-11-01","end_date":"2026-11-30",
  "market_version":"free","status":"results","metric":"visitor_count",
  "rows":[{"date":"2026-11-30","self":"0","rivals":[{"shop_name":"竞店示例甲","value":"5 ~ 10"}]}]
}
```

### 生意参谋竞店热门商品和经营动态

`sycm_list_monitored_shop_top_items` 的最小请求为 `{"shop_name":"竞店示例甲"}`。可传 `tab_id`、`period`、`end_date`、`sort_by`（`paid_buyers` 默认或 `visitor_count`）、`limit`（1 至 50，默认 20）。返回身份、日期、市场版本、`shop_name`、`sort_by`、`limit`、`status`、`truncated` 和 `rows`。每行包括十进制 `item_id`、可空 `item_name`、所选指标 `value` 以及平台对比变化 `change`。两个指标以原始数值或区间字符串保存。 [竞店热销商品与动态请求](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L87)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","market_version":"free",
  "shop_name":"竞店示例甲","sort_by":"visitor_count","limit":20,"status":"results","truncated":false,
  "rows":[{"item_id":"9007199254740995","item_name":"竞店样品","value":"100 ~ 200","change":"0"}]
}
```

`sycm_get_monitored_shop_activity` 的最小请求同竞店热门商品，支持 `tab_id`、`period`、`end_date`。返回身份、日期、市场版本、`shop_name`、`status` 和 `activity`。`activity` 为最多 500 字的纯文字摘要或 `null`。平台未提供摘要时为 `empty`，有摘要但无法按纯文字确认时为 `unrecognized`。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30","market_version":"free",
  "shop_name":"竞店示例甲","status":"results","activity":"近期新增热销商品"
}
```

### 生意参谋竞品流失与去向

`sycm_list_competitor_loss_items` 的最小请求为 `{"category_id":"901"}`。日期、类目授权、分页和状态约定同市场排行，按平台流失支付金额降序。`rows[]` 含本店 `item_id`、`item_name`、`lost_paid_amount`（人民币元）、`lost_buyers`、`lost_collectors`、`lost_cart_people`（人数）、`loss_rate`（平台比例文本）、`destination_items`（商品数）、`destination_shops`（店铺数）。未提供或无法确认的指标为 `null`。市场普惠版提供区间时保留显示文本。 [店铺竞品流失请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L159)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"recent7","latest_available_date":"2026-11-30","start_date":"2026-11-24","end_date":"2026-11-30",
  "category_id":"901","category_name":"家纺","market_version":"free","page":1,"page_size":20,"total":"1","has_next":false,
  "status":"results","truncated":false,"rows":[{"item_id":"9007199254740997","item_name":"本店商品","lost_paid_amount":"12.05",
    "lost_buyers":"0","loss_rate":"1% ~ 5%","lost_collectors":"2","lost_cart_people":"0","destination_items":"1","destination_shops":"2"}]
}
```

`sycm_get_competitor_loss_targets` 的最小请求为 `{}`。可用 `tab_id` 指定已登记标签，用 `end_date` 指定北京时间统计日。输出固定 `period: "day"`、身份、日期、市场版本、`main_category`（主营类目或 `null`）、`status`、`truncated`、`items`、`shops`。两组各最多 5 条。`items[]` 含商品 `item_id`、`item_name`、`loss_index`，`shops[]` 含 `shop_name`、`is_tmall`、`loss_index`。`loss_index` 为平台相对指数文本或 `null`。 [流失去向请求及字段](https://github.com/mrsxs/taobao-seller-mcp/blob/90f6d9d1cca63783ac1017d895034676b9a43082/lib/rival.mjs#L184)

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","timezone":"Asia/Shanghai",
  "period":"day","latest_available_date":"2026-11-30","start_date":"2026-11-30","end_date":"2026-11-30","market_version":"free",
  "main_category":"家纺","status":"results","truncated":false,
  "items":[{"item_id":"9007199254740997","item_name":"流失去向商品","loss_index":"0"}],
  "shops":[{"shop_name":"竞店示例甲","is_tmall":true,"loss_index":"99.01"}]
}
```

## 生意参谋当前流量来源和商品排行

`sycm_read_current_report` 可读已打开的市场等语义表格。例如，打开「价格带」后传 `{"report_title":"价格带"}`，返回当前可见的数值区间和象限。

「市场店铺排行」和「竞店监控」的数据行按榜单店铺读取。工具仍会校验报表区域或明确的报表归属标记中声明的当前店铺。

```json
{
  "platform":"sycm","tab_id":"tab","account_id":"店铺账号","store_id":"42","report_title":"价格带",
  "status":"results","columns":["价格带","支付买家数","象限"],"rows":[["120 元起","7500 ~ 1万","增长快、成交多"]],
  "truncated":false,"pagination":null
}
```

`sycm_read_current_traffic_sources` 和 `sycm_read_current_product_ranking` 的最小请求均为 `{}`。已登记生意参谋会话后调用。两个工具都接受可选字符串 `tab_id` 和整数 `max_rows`（1 至 200，默认 50）。工具检查当前页最多 200 个非空候选行，`max_rows` 限制筛选后返回的行数。页码和日期取自页面，调用前可在 Chrome 中切换筛选项。流量来源工具支持可选 `report_title`，取 `流量来源`、`店铺来源` 或 `商品来源`，用来消歧同时可见的不同报表。商品排行工具直接匹配 `商品排行`。仍有多个同名报表时返回 `REPORT_REQUIRED`。

两个工具返回 `tab_id`、`account_id`、`store_id` 字符串和可空 `report_title`。`status` 取 `results`、`empty` 或 `unrecognized`。当前报表区域的统计周期可唯一核对时填入 `period_text`，页面有明确日期时填入 `start_date` 和 `end_date`（`YYYY-MM-DD`）。「近 7 天」等相对周期只保留文字。周期无法归属或可见值冲突时，周期和日期均为 `null`。`pagination` 沿用当前报表的页码和下一页状态。读到行上限、过长单元格、跳过读取层未登记列或省略无法确认身份的行时 `truncated` 为 `true`。专用输出只保留本节定义的指标。

流量来源工具另外返回 `scope` 和 `item_id`。明确的店铺来源和商品来源标题分别返回 `store` 和 `item`，通用标题返回 `null`。商品标识从同一区域可核对的 `商品ID` 或 `商品 ID` 读取，保留十进制字符串，无可靠标记时为 `null`。`rows[].row_type` 为 `source` 或 `total`。`source` 为可见来源名，汇总行使用 `null`。汇总数值取自页面汇总行。

商品排行的行提供 `rank`、`item_id` 和 `item_name`。`rank` 为可确认的页面正整数，缺少排名时为 `null`。`item_id` 保留可见的数字字符串，`item_name` 为可见商品名称。两者至少有一项才保留商品行。身份不足或仅显示合计的行不计入商品排行。

| `rows[]` 指标 | 页面指标 | 单位 |
| --- | --- | --- |
| `visitor_count` | 访客数 | 人 |
| `page_views` | 浏览量 | 次 |
| `product_views` | 商品浏览量 | 次 |
| `paid_amount` | 支付金额 | 人民币元 |
| `paid_buyers` | 支付买家数 | 人 |
| `payment_conversion_rate` | 支付转化率 | 小数比例 |
| `paid_items` | 支付件数，仅商品排行 | 件 |
| `cart_people` | 商品加购人数或加购人数，仅商品排行 | 人 |

能精确解析的值用数字，包括 `0`。直接显示为万或亿的近似数保留为字符串，例如 `"1.2万人"`。缺失、`--` 和无法确认单位或格式的值为 `null`。支付转化率只解析可见百分比，输出数字或 `null`。阿里巴巴文档可用于核对访客数、商品浏览量、加购人数和支付相关指标的业务定义。页面布局和指标聚合口径仍待授权样本核对。[淘宝开放平台生意参谋指标说明](https://open.alitrip.com/docs/doc.htm?articleId=120314&docType=1&treeId=336) · [阿里巴巴商品分析说明](https://developer.alibaba.com/docs/doc.htm?articleId=103513&docType=1&treeId=47)

流量来源受控请求 `{"report_title":"店铺来源","max_rows":1}`。

```json
{
  "tab_id":"tab","account_id":"示例账号","store_id":"shop-42","report_title":"店铺来源",
  "scope":"store","item_id":null,"status":"results","period_text":"2026-10-01 至 2026-10-07",
  "start_date":"2026-10-01","end_date":"2026-10-07","pagination":{"page":3,"has_next":true},"truncated":true,
  "rows":[{"row_type":"source","source":"搜索","visitor_count":1234,"page_views":2345,"product_views":200,
    "paid_amount":2510.25,"paid_buyers":40,"payment_conversion_rate":0.032}]
}
```

商品排行受控请求 `{"max_rows":1}`。

```json
{
  "tab_id":"tab","account_id":"示例账号","store_id":"shop-42","report_title":"商品排行",
  "status":"results","period_text":"近 7 天","start_date":null,"end_date":null,
  "pagination":{"page":2,"has_next":false},"truncated":true,
  "rows":[{"rank":5,"item_id":"9007199254740993","item_name":"商品甲","visitor_count":42,
    "page_views":null,"product_views":null,"paid_amount":120,"paid_buyers":null,
    "payment_conversion_rate":null,"paid_items":3,"cart_people":11}]
}
```

识别到明确的空报表时返回 `status: "empty"`、`rows: []`。未登记会话、店铺与快照不匹配和报表选择有歧义分别用 `SESSION_REQUIRED`、`IDENTITY_MISMATCH` 和 `REPORT_REQUIRED` 报错。

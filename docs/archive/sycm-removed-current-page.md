# 已移除的当前页工具（历史契约）

以下工具已按用户要求移除，不属于当前 MCP 工具清单。保留字段说明仅供历史迁移参考。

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

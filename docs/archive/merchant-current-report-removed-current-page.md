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

## 通用当前页报表（已移除）

```json
{"tab_id":"浏览器标签 ID","report_title":"流量来源","max_rows":50}
```

| 后台 | 工具 | 页面来源 |
|---|---|---|
| 生意参谋 | `sycm_read_current_report` | `sycm.taobao.com` |
| 抖音电商罗盘 | `douyin_compass_read_current_report` | `compass.jinritemai.com` |
| 抖店 | `douyin_shop_read_current_report` | `fxg.jinritemai.com`、飞鸽店铺数据及客服数据页 `im.jinritemai.com` |
| 巨量千川 | `douyin_qianchuan_read_current_report` | `qianchuan.jinritemai.com` |
| 京东商智 | `jd_shangzhi_read_current_report` | `jdsz.jd.com` 新版商智已支持的页面 |
| 京准通 | `jd_jzt_read_current_report` | `jzt.jd.com` 首页及本页列出的已支持报表入口 |
| 京东商家工作台 | `jd_shop_read_current_report` | `shop.jd.com` |
| 拼多多商家后台 | `pdd_shop_read_current_report` | `mms.pinduoduo.com` |
| 拼多多推广中心 | `pdd_ads_read_current_report` | `yingxiao.pinduoduo.com` 已支持的直管推广报表入口 |
| 小红书蒲公英 | `xhs_pgy_read_current_report` | `pgy.xiaohongshu.com` |
| 小红书灵犀 | `xhs_lingxi_read_current_report` | [idea.xiaohongshu.com](https://idea.xiaohongshu.com/) |
| 天猫品牌数据引擎 | `taobao_databank_read_current_report` | `databank.tmall.com` |
| 淘宝直播中控台 | `taobao_live_read_current_report` | [直播数据页](https://liveplatform.taobao.com/restful/index/live/data/) |
| 淘宝联盟商家中心 | `taobao_affiliate_merchant_read_current_report` | `ad.alimama.com` |
| 淘宝联盟生态伙伴 | `taobao_affiliate_partner_read_current_report` | `pub.alimama.com` |

登录参数按上表选择体系和子平台；报表工具的 `tab_id` 参数保持不变。

报表工具的最小请求为 `{}`。当前页面有多张支持的表格时，传入报告标题 `report_title` 精确选择。可选的 `max_rows` 默认 50，接受 1 至 200。日期、店铺及其他筛选取自页面当前状态，在浏览器中调整后重新调用。

| 出参 | 含义 |
|---|---|
| `platform`、`tab_id` | 本次读取的平台和标签 |
| `account_id`、`store_id` | 页面中已确认的账号标识及店铺标识，页面无店铺标识时 `store_id` 为 `null` |
| `report_title` | 识别到的页面报表标题，未识别时为 `null` |
| `status` | `results` 有可读数据，`empty` 是可识别的空表或空数据状态，`unrecognized` 表示当前视图尚无法识别 |
| `columns`、`rows` | 支持的可见指标列和当前已加载的行。金额、百分比、日期、千位分隔符保留页面文本，空单元格保留空字符串 |
| `truncated` | 达到行列上限，略过未登记的列或未对齐的行，或裁剪过长单元格时为 `true` |
| `pagination` | 当前表格所属区域的分页导航通过 `aria-controls` 指向当前表格时，返回当前页 `page`（整数）和是否可到下一页 `has_next`（布尔值）。不可核对、信号冲突或页码命中已知凭据时，相关字段为 `null`。全部未知时整个对象为 `null`。 |
| `period_text`、`start_date`、`end_date` | 可选字段，三项随可确认的统计周期一起返回。`period_text` 保留可识别的周期文字，或由成对的起止日期组合。绝对日期为 `YYYY-MM-DD` 字符串，只有相对周期文字时两个日期均为 `null`。日期缺失、冲突、脱敏或无法归属到当前报表时，省略这三项。 |

读取范围为当前主内容区域内已登记业务标题和指标列的语义表格，最多 30 列。生意参谋支持「流量来源」「店铺来源」「商品来源」「实时来源分析」「流量概况」「商品排行」「经营概况」「整体看板」「交易总览」「SKU销售详情」「市场商品排行」「市场店铺排行」「搜索词排行」「竞店监控」「竞品流失」「价格带」「属性分析」。有多个标题匹配时，可传实际 `report_title` 消歧。生意参谋只采用当前打开且完成加载的报表，会核对表格明确声明的店铺。复杂或未知表格结构返回 `unrecognized`。超过 240 字符的单元格用空字符串表示，并将 `truncated` 标为 `true`。已加载行随页面分页和虚拟滚动范围变化。工具读取当前分页状态，切换下一页后再次调用可读取新页面。逐平台业务指标、时间窗及完整分页以各报表独立契约为准。

周期从同一报表区的可见成对标签与值中读取，支持「统计周期」「统计时间」「数据日期」「日期范围」，或一起显示的「开始日期」「结束日期」。页面用 `aria-controls` 明示归属时，目标需唯一指向当前表或其所在报表区。只读取标签和值本身的内容。识别不到周期的页面仍按原有结构返回列与行。同一区有不同标题、多张表、重复或冲突的周期标签、只有单边的日期等情形均省略周期。日期行的日期是该行维度，周期独立取自报表区。

罗盘、抖店和千川的通用当前页工具同时核对报表的明确店铺归属。千川核对当前报表所属广告账号，广告账号绑定店铺时同时核对店铺。另一广告账号的报表会返回 `IDENTITY_MISMATCH`。当前表缺少足以核对的归属时返回 `unrecognized`，可使用各平台的专用报表工具。

飞鸽客服绩效页使用仅本人权限时，通用当前页工具返回 `PERMISSION_DENIED`。可通过 `douyin_shop_get_customer_service_staff_performance` 读取本人绩效，该工具会核对结果的客服身份。

```json
{
  "douyin_compass_read_current_report":{"platform":"douyin_compass","tab_id":"tab","account_id":"9007199254740993",
    "store_id":"9007199254740993","report_title":"经营概况","status":"results","columns":["日期","成交金额"],
    "rows":[["2026-11-26","¥0.00"]],"truncated":false,"pagination":null},
  "douyin_shop_read_current_report":{"platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007",
    "store_id":"7601299999999999995","report_title":"店铺数据","status":"results","columns":["日期","支付金额"],
    "rows":[["2026-11-26","¥0.00"]],"truncated":false,"pagination":null},
  "douyin_qianchuan_read_current_report":{"platform":"douyin_qianchuan","tab_id":"tab","account_id":"9007199254740993021",
    "store_id":"7601299999999999988","report_title":"素材分析","status":"results","columns":["素材名称","消耗"],
    "rows":[["试用素材","¥0.00"]],"truncated":false,"pagination":null}
}
```

三个京东后台的通用报表出参示例。京麦示例中的库存来自归属已核对的商品库存表。

商智核对当前报表明确声明的店铺及业务主体。京准通核对报表明确声明的所有者，并保留表内获授权的下级账号维度。归属冲突返回 `IDENTITY_MISMATCH`。已声明的归属无法核实时返回 `unrecognized`。支持原生身份核验的页面可以使用已核验的账号或业务主体。

旧版商智入口可在 Chrome 中打开新版对应报表后登记。新版身份核验覆盖流量概况、流量来源及其详情、交易概况和大促作战室。

京准通和京麦的只读接口在已识别的人工验证跳转处停止，返回 `PLATFORM_VERIFICATION`。网关明确拒绝访问或会话失效时，分别返回 `PERMISSION_DENIED` 或 `AUTH_EXPIRED`。

```json
{
  "jd_shangzhi_read_current_report":{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","store_id":"10001","report_title":"流量概况","status":"results","columns":["日期","访客数"],"rows":[["2026-11-28","7"]],"truncated":false,"pagination":null},
  "jd_jzt_read_current_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","store_id":null,"report_title":"投放报表","status":"results","columns":["计划名称","花费"],"rows":[["搜索计划","¥12.35"]],"truncated":false,"pagination":null},
  "jd_shop_read_current_report":{"platform":"jd_shop","tab_id":"tab","account_id":"jd_example","store_id":"10001","report_title":"商品库存","status":"results","columns":["SKU ID","可售库存"],"rows":[["10002","7"]],"truncated":false,"pagination":null}
}
```

读取时以所选标签的账号、店铺或品牌匹配本机登记快照，并核对当前报表 URL 生效的 Cookie。身份字段含有已知凭据时返回 `AUTH_UNVERIFIED`。生意参谋还需明确的当前店铺标识。会话变更后，在实际要读取的页面重新登记。多个账号分别登记。同一账号的登记快照记录最近一次选中的店铺或品牌和来源。

罗盘、飞鸽和千川在登记及读取时检查身份接口与报表主机的路径 Cookie。若同名 Cookie 在身份和报表路径携带不同值，返回 `IDENTITY_MISMATCH`。遇到页面验证提示、业务响应中的验证要求或可确认的验证重定向时，相关读取以 `PLATFORM_VERIFICATION` 停止。大响应出现验证要求时也会立即停止分段查询。请在 Chrome 中完成平台要求的人工验证后重试。

| 错误码 | 含义 |
|---|---|
| `SESSION_REQUIRED` | 需要登记该平台的已登录标签 |
| `AUTH_EXPIRED`、`AUTH_UNVERIFIED` | 登录失效，或工具无法在页面核验登录会话和账号 |
| `IDENTITY_MISMATCH` | 页面账号、店铺或品牌与登记的会话不一致 |
| `PERMISSION_DENIED`、`PLATFORM_VERIFICATION` | 当前报表权限不足，或需在浏览器内完成人工验证 |
| `REPORT_REQUIRED` | 有多个匹配的报表，需要更明确的标题或切换到单表页面 |
| `TAB_REQUIRED`、`TAB_NOT_FOUND`、`PAGE_UNSUPPORTED` | 需选择正确且仍打开的后台标签 |
| `PLATFORM_RISK_CONTROL` | 平台明确以当前环境风险拒绝读取；停止本次操作，在官网查看提示并等待平台恢复，不假定存在验证码。罗盘 `10001010A` 使用此状态。 |
| `CDP_UNAVAILABLE`、`PAGE_CHANGED`、`PAGE_READ_FAILED`、`PAGE_RESULT_TOO_LARGE` | Chrome 连接或读页失败 |

## 统一商家登录

> 已移除的当前页入口：`sycm_read_current_report`、`douyin_compass_read_current_report`、`douyin_shop_read_current_report`、`douyin_qianchuan_read_current_report`、`taobao_databank_read_current_report`、`taobao_live_read_current_report`、`taobao_affiliate_merchant_read_current_report`、`taobao_affiliate_partner_read_current_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

平台接入与后续修改必须遵守[官方 SSO 认证规范](../authentication.md)。真实浏览器互通结果及当前适配器待办见其中的实测基线；以下状态枚举描述现有公开契约。

`login` 按登录体系建立各后台会话，参数和结果见[统一入口契约](cdp-first-batch.md#login)。

| platform | 子平台 | 默认主入口 | 方式 |
|---|---|---|---|
| taobao_tmall | sycm、wxt、dmp、taobao_databank、taobao_live、taobao_affiliate_merchant、taobao_affiliate_partner、taobao_star | sycm | 官方 SSO 联动并逐平台核验 |
| douyin | douyin_shop、douyin_compass、douyin_qianchuan | douyin_shop | 官方 SSO 联动并逐平台核验 |
| taobao | taobao | taobao | 独立买家配置与存储 |

```json
{"platform":"taobao_tmall","primary_platform":"wxt","platforms":["wxt","dmp","sycm"]}
```

内部记住扫码标签，人工操作后用相同参数重试；不接受 `tab_id`、`tab_ids`。标签有歧义时关闭多余的同平台标签后重试。各后台身份独立，不要求相同店铺；已成功后台可继续使用。关联访问结束后按各平台身份复核并更新快照，不复制或改写跨域凭据。免扫码范围仍取决于官方 SSO 与账号授权。

在项目管理的 Chrome 中登录目标后台，切到目标报表页面并保持在前台；报表工具可传入 `tab_id`，登录工具无法确定目标时关闭多余的同平台标签后重试。

生意参谋、天猫品牌数据引擎、淘宝直播中控台和淘宝联盟两类后台用页面内的淘宝会话检查核对当前账号。抖音罗盘活动大屏、商品榜单、经营首页和商品流量分析用平台会话接口核对当前店铺。飞鸽店铺数据及客服数据页用抖店飞鸽会话核对客服账号及店铺。千川素材分析使用广告账户会话核对当前广告账户及已绑定抖店。小红书蒲公英和灵犀用各自页面的会话接口核对当前账号及相应报表权限。拼多多商家后台和推广中心分别用各自的官网会话核对操作者及当前店铺。未核验身份时返回 `AUTH_UNVERIFIED`。

```json
{"platform":"taobao_tmall","primary_platform":"sycm","platforms":["sycm"]}
```

将以上请求交给 `login`。登录工具从内部选择的标签识别当前账号并登记项目共用的本机会话文件。群组内各平台和各后台分别登记。会话就绪后，调用对应的报表工具。

“读取当前页”入口已移除。登录后请使用下文仍保留的专用业务工具；旧通用报表契约仅保留于历史归档。

## 抖音罗盘当前商品榜单

> 已移除的当前页入口：`douyin_compass_read_current_product_ranking`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

支持官网旧版 Ecom 与新版 Aurora 表格、筛选和分页组件。`item_name` 是商品名：当明确可见的商品名称纯文本叶节点仅由 CSS 单行省略号截断时，取该字段的完整原文并检查凭据脱敏；隐藏节点或其他裁剪不使用此方式。金额、比例、区间等指标仍只读取完整可见文案。新版行业类目选择框仅在可见纯文本叶节点自身横向省略、文字高度完整且祖先未额外裁剪时，核对原生 `title` 与文本一致后回显完整类目；其他筛选字段不使用此回退。

打开经营版「商品排行」或「商品榜单」页面，用 `login` 传入 `{"platform":"douyin","primary_platform":"douyin_compass","platforms":["douyin_compass"]}` 和页面的 `tab_id`。工具沿用活动大屏使用的店铺校验及 Cookie 快照。登记同时核对两类报表的固定页面和接口路径。`shop_id` 是观看榜单的店铺，行内 `shop_name` 是上榜商品的来源。 [商品排行](https://compass.jinritemai.com/shop/chance/product-rank) · [商品榜单](https://compass.jinritemai.com/shop/chance/rank-product) · [官方页面路由](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/shop_market/static/js/main.4a2e8063.js)

`douyin_compass_read_current_product_ranking` 的最小请求为 `{}`，可传 `tab_id` 指定已登记标签。活动大屏和商品榜单可以同时打开，省略 `tab_id` 时各工具会选择支持本报表的标签。支持九种榜单。先在页面选择筛选和排序，翻页或加载更多后再次调用。工具读取页面上已加载的表格或实时播报卡片。 [官方榜单表格和筛选组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/shop_market/static/js/1244.bc8014f2.js)

| 出参 | 含义 |
|---|---|
| `platform`、`tab_id`、`shop_id` | 本次读取的平台、标签和已核验的店铺 ID。 |
| `status` | `results` 有可读商品，`empty` 是可确认的空表，`unrecognized` 是未加载或无法确定页面结构及榜单时的结果。 |
| `board`、`mode` | `board` 可为 `total`、`search`、`live`、`product_card`、`creator`、`short_video`、`real_time_hot_products`（实时爆品挖掘榜）、`post_refund_purchase`（退后购买榜）或 `peer_low_refund`（同行低退榜）。表格显示「排名」或实时播报时，`mode` 为 `ranking`。表格显示「序号」时为 `search_results`。不明确时对应字段为 `null`。 |
| `period_text`、`start_date`、`end_date` | 日期组件可确认的周期文字和日期。绝对日期格式为 `YYYY-MM-DD`，只给出相对周期时两个日期均为 `null`。 |
| `filters` | `industry_category`、`brand_type`、`product_carrier`、`price_band` 分别是页面已选择的行业类目、品牌类型、商品载体及价格带标签。各筛选无选择或无法确认时为 `null`。自定义价格带的已提交边界无法从榜单控件核对，`price_band` 为 `null`。 |
| `sort` | 由表头声明的业务指标 `column` 和方向 `direction`，缺少明确方向时为 `null`。 |
| `pagination` | `page` 为当前分页控件显示的正整数。`total` 为明确的整数总条数，`10000+` 等非精确总数为 `null`。`has_next` 取下一页控件可用状态。页面未显示确认当前页的控件时，整个字段为 `null`。 |
| `rows` | 保持页面展示顺序。每行有 `item_name`、`item_id`、`rank`、`price_band`、`shop_name` 和 `metrics`。仅在页面表格行键可确认时返回十进制字符串 `item_id`。无法确认名次或当前为搜索结果时，`rank` 为 `null`。价格带或来源店铺缺失时为 `null`。 |
| `rows[].metrics` | 已识别业务列的 `label` 和 `display`，包括支付金额、点击、成交件数、退款率、流失人数和各载体的业务指标。实时卡片可提供播报时间、上榜动态、上榜内容和上榜达人。沿用平台显示的区间、单位、脱敏或占位文本，显示不可读的列从当前行省略。 |
| `skipped_rows`、`truncated` | 已检查的行中，商品不可读、行结构不一致或两处名次冲突的行数。页面最多读取 200 行，超过上限时 `truncated` 为 `true`。 |

页面正在加载时返回 `unrecognized`，两次读取之间可见内容发生变化时返回 `PAGE_CHANGED`。读取前后分别核对商家会话。权限拒绝或需要人工验证时使用项目统一错误码。实时播报没有固定统计期和分页控件，相关字段为 `null`。搜索词和自定义价格带的提交值需用授权页确认是否与已加载结果稳定对应。 [官方榜单页面组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/shop_market/static/js/1244.bc8014f2.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993",
  "status":"results","board":"total","mode":"ranking","period_text":"2026/11/01-2026/11/07",
  "start_date":"2026-11-01","end_date":"2026-11-07",
  "filters":{"industry_category":"家居 / 家居用品","brand_type":"知名品牌","product_carrier":null,"price_band":"50-100元"},
  "sort":{"column":"用户支付金额","direction":"descending"},"pagination":{"page":2,"total":22,"has_next":true},
  "rows":[{"rank":11,"item_id":"9007199254740995","item_name":"样本商品","price_band":"50-100元",
    "shop_name":"样本店铺","metrics":[{"label":"用户支付金额","display":"¥1万~2万"}]}],
  "skipped_rows":0,"truncated":false
}
```

搜索榜空态示例。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993",
  "status":"empty","board":"search","mode":null,"period_text":"2026/11/01-2026/11/07",
  "start_date":"2026-11-01","end_date":"2026-11-07",
  "filters":{"industry_category":"家居 / 家居用品","brand_type":"不限","product_carrier":"短视频","price_band":"不限"},
  "sort":null,"pagination":null,"rows":[],"skipped_rows":0,"truncated":false
}
```

### 消费者资产日趋势

> 已移除的当前页入口：`taobao_databank_read_current_consumer_asset_trend`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_consumer_asset_trend` 在「消费者资产分析」页读取已渲染日趋势图的整个数据序列。选日由浏览器页面完成。即使日期控件已更新，输出仍以图表各点自带的 `thedate` 为准。日趋势和预测指标的 60 天移动平均线取自该图表。周 K 或月 K 覆盖日图时返回 `unrecognized`，可在页面切回「每天趋势」后读取。浏览器会话继续校验账号、品牌和生效的 Cookie。 [资产趋势前端实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

结果包含固定 `platform` 和字符串 `tab_id`、`account_id`、`brand_id`。 `status` 为 `results`（有可读日期）、`empty`（当前图表的数据序列为空）或 `unrecognized`（图表暂不可读或结构变化）。 `points` 按日期升序，`start_date` 和 `end_date` 对应返回序列的首末日。空序列的日期边界均为 `null`。缺失的日期保持缺失。重复或无效日期返回 `PAGE_READ_FAILED`，超过 4096 点返回 `PAGE_RESULT_TOO_LARGE`。

| 每日出参 | 含义及单位 |
|---|---|
| `date` | 图表点的统计日，格式为 `YYYY-MM-DD` |
| `consumer_assets` | 消费者资产人数，非负安全整数 |
| `predicted_consumer_value` | 消费者价值预测，保留平台原始数值，同名卡片以元展示 |
| `asset_benchmark_rate` | 消费者资产对标指标的原始比例，`0.035` 对应图表中的 3.5% |
| `week_over_week_growth_rate` | 消费者资产增长率（较上周同期）的原始比例，支持负数 |
| `unpurchased_to_purchased_ratio` | 未购与已购人数比，倍数 |
| `weekly_relationship_deepening_rate` | 关系周加深率的原始比例 |
| `predicted_value_moving_average_60_days` | 消费者价值预测图例下的 60 天移动平均线原值 |

各指标为数值或 `null`。平台未提供、脱敏、占位或无法识别的指标为 `null`。工具保留零值和平台已给出的浮点精度。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","start_date":"2026-11-14","end_date":"2026-11-14",
  "points":[{"date":"2026-11-14","consumer_assets":0,"predicted_consumer_value":2.55,
    "asset_benchmark_rate":0.035,"week_over_week_growth_rate":-0.05,"unpurchased_to_purchased_ratio":3.5,
    "weekly_relationship_deepening_rate":0.003,"predicted_value_moving_average_60_days":0}]
}
```

授权账号统一验收应核对图表布局、切换日期前后的日期范围、当前品牌、图例单位、早期数据缺口和 60 天平均线口径。受控 Chrome 样本覆盖切换日期时旧图的实际统计日、空序列、重复日期、指标脱敏和品牌隔离。

### 消费者价值预测周 K 和月 K

> 已移除的当前页入口：`taobao_databank_read_current_consumer_value_kline`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_consumer_value_kline` 读取「消费者资产分析」中「消费者价值预测」图的周 K 或月 K。在浏览器切到相应图表后调用。工具在已登记标签通过官网同源只读请求核对选中的日期和周期，返回与该响应一致、仍显示在图表上的数据。模式或日期在读取时改变、旧图表和响应不一致、加载或图表报错时返回 `unrecognized`。 [周 K 和月 K 前端实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

结果包含固定 `platform` 和字符串 `tab_id`、`account_id`、`brand_id`。 `granularity` 为 `week`、`month` 或 `null`。可核对的序列返回 `status: "results"`，周期已确认而没有图表点时返回 `empty`，图表不可读时返回 `unrecognized` 且 `granularity` 为 `null`。顶层 `start_date` 和 `end_date` 取各点覆盖期的最早起日和最晚止日。 `points` 按 `chart_date` 升序。空序列的日期边界为 `null`。

| 每个图表点 | 含义 |
|---|---|
| `chart_date` | 轴上标注日期，取平台 `thedate` |
| `start_date`、`end_date` | 平台给出的周期起止日，允许部分周或月，日期均为 `YYYY-MM-DD` |
| `opening_value`、`closing_value` | 周期首日和末日的消费者价值预测 |
| `low_value`、`high_value` | 周期内的最低和最高预测值 |
| `predicted_value_moving_average_60_days` | 图表同点的 60 天移动平均线 |

预测值保留平台非负原始数值和零值，缺失、占位或脱敏为 `null`。无效日期、逆序周期或重复轴标签返回 `PAGE_READ_FAILED`。图表源序列超过 4096 行返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "granularity":"week","status":"results","start_date":"2026-11-04","end_date":"2026-11-08",
  "points":[{"chart_date":"2026-11-09","start_date":"2026-11-04","end_date":"2026-11-08",
    "opening_value":0,"closing_value":4,"low_value":0,"high_value":5,"predicted_value_moving_average_60_days":0}]
}
```

受控 Chrome 核对了周 K、月 K、模式与日期切换、同源响应核对、周期边界、指标脱敏、空序列和商家身份隔离。授权账号验收应核对周期起止日、部分周期、预测值单位、平台展示精度和移动平均线口径。

### 二级类目消费者资产

> 已移除的当前页入口：`taobao_databank_read_current_category_assets`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_category_assets` 读取「消费者资产分析」中的「各二级类目消费者资产详情」。在浏览器选择统计日，输入类目关键词后提交搜索。工具以浏览器记录的该统计日最近一次官网类目查询作为核对候选，缺少记录时默认核对全量查询。也可通过 `category_search` 指定本次核对用的有效 Unicode 搜索词，最多 240 字符，空字符串表示全量。工具在已登记标签通过同源只读请求逐行核对类目、完整路径和显示文本，再按表格顺序返回结果，包括「查看更多」可展开的行。还可传 `tab_id`、整数 `page`（1 至 4096，默认 1）和整数 `page_size`（1 至 200，默认 50）。 [二级类目报表前端实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

返回固定 `platform` 和字符串 `tab_id`、`account_id`、`brand_id`，以及本次 `page` 和 `page_size`。`report_date` 为已核对的 `YYYY-MM-DD` 日期，`verified_category_search` 记录本次同源核对请求使用、且查询结果与已加载表格一致的搜索词，空字符串表示核对了全量类目。 `total_count` 为当前结果在浏览器中已加载的行数，`has_more` 表示工具是否还有下一页。 `results` 有行，`empty` 表示已核对的请求页为空，`unrecognized` 涵盖加载、筛选与数据不同步或无法识别的表格。在 `unrecognized` 时，日期、核对用搜索词、总数和续页状态均为 `null`，`rows` 为空。

| 每行出参 | 含义 |
|---|---|
| `category_id` | 二级类目编号，十进制字符串 |
| `category_path` | 平台给出的完整类目路径 |
| `consumer_assets` | 平台展示的消费者资产人数，数值按页面规则取整，带万或亿的缩写保留原文 |
| `week_over_week_growth_rate` | 较上周同期增长率，返回带符号比例，`-0.05` 表示下降 5% |
| `unpurchased_to_purchased_ratio` | 未购与已购人数比，沿用页面数值的两位小数精度 |
| `weekly_relationship_deepening_rate` | 关系周加深率，返回比例 |

每行字段缺失、占位或脱敏时返回 `null`。平台显示为占位符的零值沿用缺值语义，明确展示的 0% 保留为零。表格已展示的两个百分比指标以页面精度转换。类目消费者价值预测在平台页面显示「敬请期待」。无效或重复类目编号返回 `PAGE_READ_FAILED`，超过 4096 行返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18","verified_category_search":"雨伞","page":1,"page_size":50,
  "total_count":1,"has_more":false,
  "rows":[{"category_id":"9007199254740999","category_path":"家居 -> 雨伞","consumer_assets":2345,
    "week_over_week_growth_rate":-0.05,"unpurchased_to_purchased_ratio":3.57,"weekly_relationship_deepening_rate":0.0045}]
}
```

授权账号验收应核对品牌权限、统计日、类目完整路径、搜索后顺序、已加载总数和显示精度，并记录无权限或无结果的页面状态。

### 二级类目资产详情与对标

> 已移除的当前页入口：`taobao_databank_read_current_category_asset_detail`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_category_asset_detail` 读取资产表中当前展开的一个类目。先在浏览器展开「详情」，再选择要取数的趋势指标。工具可传 `tab_id` 和可选的十进制字符串 `category_id`。传入的编号须与展开行一致。读取在已登记标签核对所属类目、页面统计日、当前指标，以及同源响应中的概况与所选趋势。 [类目详情请求](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js) · [图表和对标定义](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/2876.js)

结果包含固定 `platform`、字符串 `tab_id`、`account_id`、`brand_id` 和可空的 `category_id`、`category_path`、`report_date`。 `benchmark_scope` 为 `same_industry_top5_average`，对应官网标注的「同行业 TOP5 品牌平均」。 `overview` 的每项包含 `metric`、`own_value`、`benchmark_value`。可见的概况指标为消费者周增长率 `week_over_week_growth_rate`、潜客与顾客比 `unpurchased_to_purchased_ratio`、关系周加深率 `weekly_relationship_deepening_rate`。页面的消费者价值预测概况显示「敬请期待」。

`trend` 包含当前 `metric`、自有品牌与对标的图例状态 `own_visible` 和 `benchmark_visible`、点序列的 `start_date`、`end_date` 和按统计日升序的 `points`。每点包含 `date`、`own_value`、`benchmark_value`。趋势另支持页面选中的消费者价值预测 `predicted_consumer_value`。该指标有自有品牌数据时只展示自有序列，双方均为占位时图表为空。普通趋势在双方均有值时，从两侧首次出现有效值的较早位置开始读取。有任一侧全为占位时保留完整日期窗口。日期为 `YYYY-MM-DD`。比率以小数表示，潜客顾客比为倍数，价值预测保留页面取整后的数值。图例关闭的序列，以及缺失、占位和脱敏值均为 `null`。

`results` 表示有可核对的概况项或趋势点，`empty` 表示已核对的详情为空。 `unrecognized` 涵盖类目尚未展开、页面加载中、当前指标、日期或图例状态发生变化，以及图表与同源数据无法核对，返回 `overview: []` 和 `trend: null`。已核对的趋势点出现重复日期或无效日历日期时返回 `PAGE_READ_FAILED`，超过 4096 个源条目返回 `PAGE_RESULT_TOO_LARGE`。会话失效和权限不足分别返回 `AUTH_EXPIRED` 和 `PERMISSION_DENIED`。平台 JSON 返回 `errCode: 302` 且未说明原因时返回 `AUTH_UNVERIFIED`，HTTP 重定向返回 `unrecognized`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18","category_id":"9007199254740999","category_path":"家居 -> 雨伞",
  "benchmark_scope":"same_industry_top5_average",
  "overview":[{"metric":"week_over_week_growth_rate","own_value":-0.05,"benchmark_value":0.03},
    {"metric":"unpurchased_to_purchased_ratio","own_value":3.57,"benchmark_value":4.85},
    {"metric":"weekly_relationship_deepening_rate","own_value":null,"benchmark_value":0.0045}],
  "trend":{"metric":"weekly_relationship_deepening_rate","own_visible":true,"benchmark_visible":true,"start_date":"2026-11-18",
    "end_date":"2026-11-18","points":[{"date":"2026-11-18","own_value":null,"benchmark_value":0.0045}]}
}
```

统一验收需核对展开类目与日期、对标口径、趋势指标与图例切换、预测可见性和缺值表现。

### 二级类目资产规模和活跃消费者重合度

> 已移除的当前页入口：`taobao_databank_read_current_category_asset_volumes`、`taobao_databank_read_current_category_consumer_overlap`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_category_asset_volumes` 读取「各二级类目消费者资产」矩形图，返回当前品牌各二级类目已加载的资产规模。 `taobao_databank_read_current_category_consumer_overlap` 读取右侧图表，返回各类目与当前所选二级类目的活跃消费者重合度。分子为两类目重合的消费者人数，分母为所选类目的活跃消费者人数。两项都在已登记浏览器标签内核对页面的 `thedate` 和各自的固定同源只读响应。重合度选择取自右侧报表，通过唯一类目名称和同日资产矩形图核对编号。 [官方前端与指标说明](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

两项最小输入均为 `{}`。可指定 `tab_id`、整数 `page`（1 至 4096，默认 1）和整数 `page_size`（1 至 200，默认 50）。重合度还可传 `category_id`，值须为匹配当前选择的十进制字符串。先在浏览器点矩形切换类目，工具按图表顺序分页。

返回 `platform`、`tab_id`、`account_id`、`brand_id`、已核对的 `report_date`（`YYYY-MM-DD`）、`page`、`page_size`、已加载的 `total_count` 和是否有下一页 `has_more`。资产规模每行返回十进制字符串 `category_id`、`category_path` 和 `consumer_assets`。人数按页面格式取整，含万或亿的数值保留显示文本。重合度返回 `selected_category_id`、`selected_category_path`，以及固定为 `selected_category_active_consumers` 的 `overlap_basis`。各行包含 `category_path` 和按页面两位百分数精度换算的比例 `overlap_rate`，如 `0.1567` 表示 15.67%。占位、越界的原始比例和脱敏字段为 `null`，已核对的零值保留。浏览器若无法读取 JSON 数字原文，无法区分精确边界与舍入值时返回 `null`。

`results` 表示当前分页有行，`empty` 表示已核对的图表、重合度或请求页为空。品牌只有一个二级类目且无重合数据时，返回该选中类目和空行。无类目时选中类目信息为 `null`。日期或选择切换、名称对应多个类目、图表与同源响应不一致及加载中返回 `unrecognized`，日期、总数、续页及选中类目为 `null`，`rows` 为空。超出 4096 个源条目返回 `PAGE_RESULT_TOO_LARGE`。平台明确报告的会话失效、权限不足或安全验证分别返回 `AUTH_EXPIRED`、`PERMISSION_DENIED` 或 `PLATFORM_VERIFICATION`。平台 JSON 错误码为 `302` 且未说明原因时返回 `AUTH_UNVERIFIED`。

资产规模响应示例

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18","page":1,"page_size":50,"total_count":2,"has_more":false,
  "rows":[{"category_id":"9007199254740999","category_path":"家居 -> 雨伞","consumer_assets":2345},
    {"category_id":"72","category_path":"办公 -> 文具","consumer_assets":0}]
}
```

重合度响应示例

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18","page":1,"page_size":50,"total_count":1,"has_more":false,
  "selected_category_id":"9007199254740999","selected_category_path":"家居 -> 雨伞",
  "overlap_basis":"selected_category_active_consumers",
  "rows":[{"category_path":"办公 -> 文具","overlap_rate":0.1567}]
}
```

授权账号验收应核对矩形图人数及单位、默认和手动选择的类目、重合度分母和精度、权限不足及单类目空态。

### 品牌增长机会发现

> 已移除的当前页入口：`taobao_databank_read_current_opportunity_audiences`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_opportunity_audiences` 读取消费者资产分析中「品牌增长机会发现」。最小入参为 `{}`，可传 `tab_id`。在浏览器选定统计日后调用。工具沿用 `login`，以当前标签的品牌和统计日同源核对卡片与报表响应。相应请求为 `GET /api/paasapi`，查询路径固定为 `/api/v1/brand/chance/customer`，`ds` 为页面选中的日期。商家快照包含该路径的 Cookie。旧快照若缺少该路径独有的 Cookie，会要求重新登记当前标签。 [官方卡片与报表实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

出参包含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`report_date`（`YYYY-MM-DD`）和 `groups`。每组包含 `group`、`count_state`、`consumer_count` 和 `segments`。人数以人计，按网页显示精度返回，单位缩写及高潜人群的 `100,000,000+` 保留显示形式。

| `group` | 细分 `segment` |
|---|---|
| 高潜机会人群 `high_potential` | 无细分 |
| 内容机会人群 `content` | `content_engagement_30_days` 近30天有过种草行为，`content_purchase_365_days` 近1年有过种草成交行为 |
| 品牌流失的购买与忠诚人群 `lapsed_purchase_loyalty` | `industry_purchase_365_days` 近1年在行业内有过购买，`industry_active_unpurchased_30_days` 近30天在行业内活跃未购 |

组别 `count_state` 为 `available`、`below_threshold`、`calculating` 或 `unavailable`。网页显示「人数不足2000」时返回 `below_threshold`，本组和对应细分人数均为 `null`。每个细分返回 `segment`、轮播百分数转换的 `share` 和对应悬浮提示的 `consumer_count`。细分比例采用页面精度，`0.1567` 表示 15.67%。只有组人数可读且能核对该轮播项原生提示时才返回该细分人数。占位、无法核对的提示和脱敏值为 `null`。工具无须触发轮播、悬浮或人群应用操作。

有可读指标或明确小样本状态时，`status` 为 `results`。报表已核对但所有指标均在计算或不可用时为 `empty`，仍保留三组状态。日期变化、页面加载、隐藏卡片或数据不一致时为 `unrecognized`，日期和人群分别返回 `null` 与 `[]`。平台明确会话失效、权限错误或安全验证时，返回对应会话错误码。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18",
  "groups":[
    {"group":"high_potential","count_state":"available","consumer_count":"100,000,000+","segments":[]},
    {"group":"content","count_state":"below_threshold","consumer_count":null,"segments":[
      {"segment":"content_engagement_30_days","consumer_count":null,"share":0},
      {"segment":"content_purchase_365_days","consumer_count":null,"share":0.1567}]},
    {"group":"lapsed_purchase_loyalty","count_state":"available","consumer_count":3457,"segments":[
      {"segment":"industry_purchase_365_days","consumer_count":null,"share":null},
      {"segment":"industry_active_unpurchased_30_days","consumer_count":2260,"share":0.6539}]}
  ]
}
```

统一验收应对照三组人数、轮播比例、各提示的人数、统计日、计算中与小样本状态，并检查品牌授权和该请求路径的会话。

### 消费者资产行业排名

> 已移除的当前页入口：`taobao_databank_read_current_industry_ranking`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_industry_ranking` 分页读取「消费者资产」卡片里的行业排名轮播。先在浏览器选择统计日。最小输入为 `{}`，可传 `tab_id`、整数 `page`（1 至 4096，默认 1）和整数 `page_size`（1 至 200，默认 50）。工具在已登记标签通过 `POST /api/paasapi` 只读查询 `/ranking/clv/brand/industry`，用当前日期的 `ds` 核对原生轮播的行业、名次和顺序。查询使用页面已有的 CSRF 凭据，凭据不会出现在出参中。 [官方卡片和报表请求](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js) · [官方浏览器请求实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/vendors.js)

出参包含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、核对过的 `report_date`（`YYYY-MM-DD`）、`page`、`page_size`、已加载的 `total_count` 和 `has_more`。行字段如下。

| 字段 | 含义 |
|---|---|
| `industry_name` | 核对过的行业名。轮播截断文本时优先核对同一项的悬浮提示。提示无法核对时保留原截断文案。 |
| `industry_name_complete` | 能否确认返回的是完整行业名。行业名被脱敏或缺失时为 `false`。 |
| `rank` | 可精确表示的正整数名次。 |
| `rank_display` | 页面显示的名次文本，如 `3` 或 `20+`。平台占位或脱敏后为 `null`。 |

`results` 表示当前页有行，`empty` 表示已核对的轮播或当前分页为空。切换统计日、页面加载或同源数据无法和轮播对应时返回 `unrecognized`，日期、总数和续页状态为 `null`，`rows` 为空。直接授权失败按报表状态返回会话或权限错误码。页面 CSRF 凭据缺失或读取期间发生变化时返回 `AUTH_UNVERIFIED`。源数据超过 4096 条时返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","report_date":"2026-11-18","page":1,"page_size":50,"total_count":2,"has_more":false,
  "rows":[
    {"industry_name":"办公与学习用品及商务印刷行业","industry_name_complete":true,"rank":3,"rank_display":"3"},
    {"industry_name":"家清","industry_name_complete":true,"rank":null,"rank_display":"20+"}
  ]
}
```

统一验收需核对品牌、统计日、单行业和多行业轮播、截断行业的完整提示、名次精度及空态。

### 消费者资产价值预测弹窗

> 已移除的当前页入口：`taobao_databank_read_current_value_forecast_context`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_value_forecast_context` 读取已打开的「消费者资产价值预测」弹窗。最小入参为 `{}`，也支持 `tab_id`、整数 `page`（1 至 4096，默认 1）和整数 `page_size`（1 至 200，默认 50）。工具在已登记标签核对弹窗自身的时间、选中行业和内嵌报表 21842 的筛选。行业目录通过 `POST /api/paasapi` 只读查询 `/ranking/clv/dim/query`。有可识别的可见提示时，再用当前日期和行业查询 `/ranking/clv/data/query`。两个请求使用页面已有的商家会话和 CSRF 凭据。 [官方弹窗、筛选和内嵌报表实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

出参包含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、弹窗所选的 `report_date`、`page`、`page_size`、`total_count` 和 `has_more`。`selected_industry` 与 `industries` 每项包含可空的十进制字符串 `industry_id` 和 `name`。行业目录在弹窗已加载的选项与同源响应一致时按原顺序分页。`report_frame_status` 取 `initializing` 或 `bridge_ready`，表示页面报表组件的通信初始化状态。内嵌报表的预测数值和图表字段仍待授权样本确认。

`warnings.items` 可包含 `consumer_assets_down`（消费者资产数量较前日下降）和 `predicted_asset_value_down`（消费者资产预测价值较前日下降）。`warnings.status` 为 `verified` 时，显示中的提示与所选日期和行业的响应一致。页面没有显示提示时为 `not_shown`。无法核对或提示数据访问受限时，分别返回 `unrecognized` 或 `permission_denied`。查询提示期间关闭提示、提示内容变化或提示请求超时，仍会保留已核对的行业目录。

分页有行时返回 `results`，可核对的请求页为空时返回 `empty`。关闭弹窗、筛选变化、行业选中项无法核对或内嵌报表的品牌日期不符时返回 `unrecognized`，日期、总数、续页、所选行业、报表状态和提示为 `null`，行业数组为空。明确的会话失效、身份不明和平台验证返回相应错误码。目录访问受限返回 `PERMISSION_DENIED`，目录超过 4096 项返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740101",
  "status":"results","report_date":"2026-11-18","page":1,"page_size":50,"total_count":1,"has_more":false,
  "selected_industry":{"industry_id":"9007199254740123","name":"办公用品"},
  "industries":[{"industry_id":"9007199254740123","name":"办公用品"}],
  "report_frame_status":"bridge_ready",
  "warnings":{"status":"verified","items":["consumer_assets_down","predicted_asset_value_down"]}
}
```

统一验收应核对默认日期、保持日期时单独切换行业、单独切换日期、行业目录与权限、提示关闭和更新，以及内嵌报表 21842 实际展示的图表和数值定义。

### 链路分析标准 AIPL 消费者变化趋势

> 已移除的当前页入口：`taobao_databank_read_current_journey_trend`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_journey_trend` 读取链路分析 `#/fullLinkDistribution` 中标准 AIPL 的「消费者变化趋势」。在已登记的品牌标签打开报表并选定日期、二级品类和阶段。最小入参为 `{}`，也可用 `tab_id` 指定标签。工具用当前筛选在同一标签向 `/api/ecapi` 发起固定只读 `GET` 请求，报表路径为 `/datatable/fulllink/trend`，并和当前图表逐点核对。页面切换到 AIPL+ 时返回 `unrecognized`。 [官方链路分析和趋势图实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3212.js)

结果含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、页面选中日期 `report_date`、当前 `category`、`stage`、数据点最早及最晚日期 `start_date`、`end_date` 和 `points`。品类包含可空的 `id`（字符串）及 `name`。全部品类的 `id` 为 `null`。`stage` 取 `awareness`（认知）、`interest`（兴趣）、`purchase`（购买）或 `loyalty`（忠诚）。日期使用 `YYYY-MM-DD`。

每点包含 `date`、平台可用标记 `available`、`consumer_count`（消费者总量）、`added_consumer_count`（当天新增）、`decreased_consumer_count`（当天减少）及 `active_purchase_consumer_count`（活跃购买消费者）。四项均为整数人数，减少人数保留来源符号。缺值或不可用点返回 `null`。活跃购买消费者仅在购买阶段有值。工具也核对图例默认关闭的序列。数据点按图表顺序保留。报表上限为 4096 点，超出返回 `PAGE_RESULT_TOO_LARGE`。

有核对通过的数据点时返回 `results`。图表显示暂无数据且成功响应的数据为空数组或 `null` 时返回 `empty`，已核对的筛选保留，起止日期为 `null`。页面加载中、筛选变化、已绘制图表与来源数据不一致或未识别到标准 AIPL 时返回 `unrecognized`，报表日期、品类、阶段及起止日期均为 `null`，数据点为空。会话失效返回 `AUTH_EXPIRED`，权限不足返回 `PERMISSION_DENIED`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740111",
  "status":"results","report_date":"2026-11-21","category":{"id":null,"name":"全部"},"stage":"purchase",
  "start_date":"2026-11-21","end_date":"2026-11-21","points":[
    {"date":"2026-11-21","available":true,"consumer_count":100,"added_consumer_count":0,
      "decreased_consumer_count":2,"active_purchase_consumer_count":70}
  ]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740111",
  "status":"empty","report_date":"2026-11-21","category":{"id":null,"name":"全部"},"stage":"purchase",
  "start_date":null,"end_date":null,"points":[]
}
```

统一验收应覆盖全部品类和指定品类、四个人群阶段、日趋势实际覆盖范围、减少人数的符号，以及平台按样本限制指标时的表现。当前页面的互动触点和 AIPL+ 报表由 BI 内嵌组件呈现，图表字段等待授权样本核对。

### 资产流转期初和期末人群规模

> 已移除的当前页入口：`taobao_databank_read_current_asset_flow_cohorts`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_asset_flow_cohorts` 读取已登记品牌标签的资产流转页 `#/linkflow`。先在浏览器选择起止日期和二级类目。最小入参为 `{}`，也可提供 `tab_id`。工具复用当前商家会话，通过同源 `GET /api/ecapi` 查询报表明细 `/databank/crowdFullLink/detail`。起止日期与页面控件和报表日期核对，二级类目与当前选项核对。 [官方资产流转页面及明细请求](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/4674.js)

结果包含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`start_date`、`end_date`、`category` 和 `cohorts`。日期为 `YYYY-MM-DD`。`category` 包含 `id` 和 `name`，全部类目的 `id` 为 `null`。`cohorts` 每项含 `stage`、`initial_consumer_count` 和 `final_consumer_count`。阶段按认知 `awareness`、兴趣 `interest`、购买 `purchase`、忠诚 `loyalty` 的顺序返回。每项人数为可空的非负整数。

期初人数来自明细 `cat=0` 的 `cnt`，与当前实际显示的报表卡片核对。期末人数来自 `cat=1` 的 `cnt`，与当前报表已加载的期末明细核对。缺值、平台占位符或阶段一侧缺失时，相应人数为 `null`。平台明确返回的零值保留为 `0`。两侧都缺少某个阶段时省略该阶段。数值型计数按原始 JSON 数字文本校验精度，浏览器无法提供原始文本时，相应人数为 `null`。

读到一个或多个阶段时返回 `results`。明细与当前报表均为空时返回 `empty`，保留日期和类目。重试蒙层遮挡卡片、当前布局无法核对、正在切换筛选或明细与已加载数据不符时返回 `unrecognized`，起止日期和类目为 `null`，阶段数组为空。会话失效返回 `AUTH_EXPIRED`，明确的权限错误返回 `PERMISSION_DENIED`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740131",
  "status":"results","start_date":"2026-11-03","end_date":"2026-11-21",
  "category":{"id":null,"name":"全部"},"cohorts":[
    {"stage":"awareness","initial_consumer_count":1000,"final_consumer_count":1200},
    {"stage":"interest","initial_consumer_count":0,"final_consumer_count":15},
    {"stage":"purchase","initial_consumer_count":48,"final_consumer_count":null},
    {"stage":"loyalty","initial_consumer_count":null,"final_consumer_count":null}
  ]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740131",
  "status":"empty","start_date":"2026-11-03","end_date":"2026-11-21",
  "category":{"id":null,"name":"全部"},"cohorts":[]
}
```

授权账号验收应覆盖不同二级类目、日期区间、四阶段的期初和期末定义，以及平台显示占位符时的明细值。流转人数、流转率和流转原因由独立报表提供。

### 资产流转卡片人数和流转率

> 已移除的当前页入口：`taobao_databank_read_current_asset_flow_transitions`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_asset_flow_transitions` 读取资产流转页 `#/linkflow` 当前已显示的流转卡片。先在浏览器选择日期区间、二级类目和显示方式。最小入参为 `{}`，也可提供 `tab_id`。工具用已登记的当前标签和同源只读人群明细核对所选日期、类目，使用期初人群核对流转来源、期末人群核对流转去向。工具读取当前页面的计算结果，展开由浏览器页面操作。 [官方流转报表和卡片实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/4674.js)

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`selected_start_date`、`selected_end_date`、`selected_category`、`data_period_status`、`display_mode`、`calculating_stages` 及 `transitions`。所选日期为 `YYYY-MM-DD`，类目包含可空的 `id` 和 `name`，全部类目的 `id` 为 `null`。可见流转结果的 `data_period_status` 为 `unverified`。平台计算结果可能在切换筛选后晚到，当前流转与环比指标的实际统计期和类目需授权样本核对。无可见结果时 `data_period_status` 为 `null`。

`display_mode` 为 `compact`（收起）或 `expanded`（展开）。收起时每阶段最多一条流转。展开时保留当前阶段各去向的原生行顺序，并读取流失行。阶段为 `awareness`、`interest`、`purchase`、`loyalty`，流失去向为 `loss`。

每条流转含 `from_stage`、`to_stage`、`consumer_count`（非负整数人数）、`transfer_rate` 和 `comparison_transfer_rate`（当前流转率及页面标记的环比流转率）。官网定义的环比区间为前一个等长区间，两个区间共用边界日。比例取 0 至 1，页面 `12.5%` 记为 `0.125`。占位符、超出范围的比例和无法核对到相同去向的环比值为 `null`。页面明确显示的零值保留为 `0`。

所有卡片已出结果时为 `results`，部分卡片仍显示计算中时为 `partial`。四个阶段都显示计算中时为 `calculating`，`transitions` 为空。`calculating_stages` 列出显示计算中的阶段。筛选变化、重试蒙层遮挡或页面结果无法核对时为 `unrecognized`，日期、类目、显示方式为空，两个数组为空。明确的登录及权限异常使用项目标准错误码。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740131",
  "status":"partial","selected_start_date":"2026-11-03","selected_end_date":"2026-11-21",
  "selected_category":{"id":"9007199254740231","name":"办公用品"},"data_period_status":"unverified","display_mode":"compact",
  "calculating_stages":["interest","purchase","loyalty"],"transitions":[
    {"from_stage":"awareness","to_stage":"interest","consumer_count":1200,"transfer_rate":0.125,
      "comparison_transfer_rate":0.101}
  ]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740131",
  "status":"calculating","selected_start_date":"2026-11-03","selected_end_date":"2026-11-21",
  "selected_category":{"id":"9007199254740231","name":"办公用品"},"data_period_status":null,"display_mode":"compact",
  "calculating_stages":["awareness","interest","purchase","loyalty"],"transitions":[]
}
```

统一验收时核对实际收起与展开范围、各阶段去向、忠诚回退购买、流失及环比的业务口径，并保留计算中和数据受限的样本。内嵌的流转原因分析另行验收。

### 营销活动沉淀人群列表

> 已移除的当前页入口：`taobao_databank_read_current_campaign_crowds`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_campaign_crowds` 读取已登记品牌的活动人群页 `#/campaignDeposit`，也支持「人群列表」`#/customAnalysis` 中已打开的活动人群选项卡。最小请求为 `{}`，也可提供 `tab_id`。在浏览器中提交搜索或翻页。工具读取已提交的关键词和当前页，并在当前标签用固定同源 `GET /api/ecapi` 查询 `/crowd/marketing/list` 核对页面、总数、顺序及各行业务字段。 [官方活动人群页面及请求](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3613.js) · [官方人群列表选项卡](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/5932.js)

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`verified_keyword`、`page`、`page_size`、`total_count`、`has_more` 和 `rows`。`verified_keyword` 为空字符串时表示全量搜索。`page` 从 1 起，`page_size` 为平台固定的 10，`total_count` 为当前已提交搜索的总数。`has_more` 表示还有下一页。含 `&`、`+` 或 `#` 的关键词在页面列表与工具查询结果不一致时返回 `unrecognized`。

每行含 `crowd_id`、`crowd_name`、`activity_type`、`calculation_status`、`platform_status_code`、`covered_consumer_count`、`created_date`。活动类型为营销平台 `marketing_platform`、直播 `live` 或短视频 `short_video`。计算状态为 `calculating`（计算中，平台码 0）、`ready`（计算完成，2 或 5）、`failed`（失败，1）或 `insufficient_sample`（人数不足，1）。覆盖人数单位为人，按页面显示精度读取。占位符、未知字段或经过脱敏的值为 `null`。创建日期按浏览器本地日期读取 `YYYY-MM-DD`。

直播或短视频行有可用的「查看报告」，并且来源的首份成功报告与页面数据一致时，返回 `live_video_report`，包含精确字符串 `report_id` 和可空的 `created_date`。其余行省略该字段。报告日期独立于人群的创建日期。

可核对且有行时为 `results`，空表与空响应相符时为 `empty`。加载中、当前筛选变化或页面与来源数据不符时为 `unrecognized`，`verified_keyword`、`page`、`total_count`、`has_more` 为 `null`，行数组为空。明确的会话失效返回 `AUTH_EXPIRED`。HTTP 403、只读分组或白名单业务码返回 `PERMISSION_DENIED`，包括加载失败后清空列表的场景。 [官方客户端错误映射](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/main.js)

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740141",
  "status":"results","verified_keyword":"直播","page":1,"page_size":10,"total_count":1,"has_more":false,
  "rows":[{"crowd_id":"9007199254740242","crowd_name":"直播人群","activity_type":"live",
    "calculation_status":"calculating","platform_status_code":0,"covered_consumer_count":null,"created_date":null}]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740141",
  "status":"empty","verified_keyword":"无匹配","page":1,"page_size":10,"total_count":0,"has_more":false,"rows":[]
}
```

统一验收需核对活动类型、平台状态、隐藏人数和零值、跨页行为，以及不同品牌或账号的列表权限。

### 营销沉淀人群透视

> 已移除的当前页入口：`taobao_databank_read_current_marketing_crowd_insight`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_marketing_crowd_insight` 读取已登记品牌打开的 `#/marketingInsight/:crowdId` 页面。最小请求为 `{}`，也可用 `tab_id` 指定标签。工具先通过 `GET /api/paasapi` 的 `/api/v1/crowd/touchCheck` 确认当前人群的 `REPORT` 权限，再核对活动日期、各组人数与截止日，以及当前人群的可分析人数阈值。对应请求路径分别为 `/api/ecapi` 的 `/crowd/marketing/activityDate`、`/api/paasapi` 的 `/crowd/marketing/report/customer/get` 和 `/api/smartapi` 的 `/v1/smart/api/crowd/count/limit`。请求都沿用已登记标签的商家会话。 [官方页面及报表请求](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3487.js)

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`crowd_id`、`displayed_crowd_name`、`activity_start_date`、`activity_end_date`、`selected_cohort` 和 `cohorts`。`displayed_crowd_name` 来自页面标题。活动起止日期为 `YYYY-MM-DD`，各组数据日期独立记录。

`cohorts` 依页面顺序列出 `all_consumers`（活动覆盖的全部消费者）、`new_consumers`（活动覆盖中排除活动前一天的品牌活跃 AIPL 消费者）和 `retained_consumers`（活动覆盖与活动前一天品牌活跃 AIPL 消费者的交集）。每组包括整数 `covered_consumer_count`（人）、`latest_data_date`（`YYYY-MM-DD`）及布尔型 `available_for_analysis`（该组页面标签可选）。新增和留存人群的可选状态按平台返回的 `ANALYSIS` 人数阈值核对。明确的零人数保留为 `0`，缺值或无法核对精度时为 `null`。数值型人数按原始 JSON 数字文本确认，浏览器缺少此能力时该人数为 `null`。

页面和接口数据匹配后为 `results`。加载未完成、筛选变化、数据或当前品牌无法核对时为 `unrecognized`，人群、日期和选中类型等字段为 `null`，数组为空。明确的会话失效和权限不足返回项目标准错误。官网因触点权限拒绝挂载报表时，工具可在权限弹窗关闭后继续核对该人群的拒绝状态，确认后返回 `PERMISSION_DENIED`。内嵌图表指标列入授权账号验收。 [官方触点权限控件](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/9397.js)

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740142",
  "status":"results","crowd_id":"9007199254740242","displayed_crowd_name":"双十一直播活动",
  "activity_start_date":"2026-11-01","activity_end_date":"2026-11-11","selected_cohort":"all_consumers",
  "cohorts":[
    {"cohort":"all_consumers","covered_consumer_count":5600,"latest_data_date":"2026-11-22","available_for_analysis":true},
    {"cohort":"new_consumers","covered_consumer_count":2050,"latest_data_date":"2026-11-21","available_for_analysis":true},
    {"cohort":"retained_consumers","covered_consumer_count":0,"latest_data_date":null,"available_for_analysis":false}
  ]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740142",
  "status":"unrecognized","crowd_id":null,"displayed_crowd_name":null,"activity_start_date":null,
  "activity_end_date":null,"selected_cohort":null,"cohorts":[]
}
```

统一验收需核对活动起止日期、三类人群数据截止日、低样本选项、品牌权限和同一品牌下不同活动的归属。

### 活动人群来源详情

> 已移除的当前页入口：`taobao_databank_read_current_campaign_crowd_source`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_campaign_crowd_source` 读取数据银行营销活动沉淀人群列表中，已打开的直播、短视频或营销平台「详情」。最小请求为 `{}`，可选 `tab_id` 用于显式指定标签，省略时自动选择页面。工具核对品牌、`#/fetchCrowd` 当前人群、类型和表单，通过已登记的商家会话对 `/api/paasapi` 发出固定 GET，请求路径为 `/api/v1/marketing`。 [官方详情页面及读取方式](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/9397.js)

结果包含 `platform`、`tab_id`、`account_id`、`brand_id` 和 `status`。`crowd_id`、`crowd_name` 对应当前人群，`activity_type` 为 `live`、`short_video` 或 `marketing_platform`。直播和短视频的 `selection_start_date` 和 `selection_end_date` 是保存的圈选开始日和结束日，格式为 `YYYY-MM-DD`。直播两条规则的日期和场次编号须一致。`source_scope` 为 `selected` 时，`source_ids` 按页面顺序返回直播场次或短视频编号，分别最多 10 项和 50 项。范围为 `all` 时，`source_ids` 为空数组。编号保留为字符串，需屏蔽的名称或编号字段为 `null`。

营销平台结果通过 `marketing_rules` 按页面顺序返回规则，当前活动支持核对最多 100 条。可选 `rule_offset` 从 0 开始（0 至 100，默认 0），`rule_limit` 每次 1 至 20 条（默认 20）。`marketing_rule_page` 提供 `offset`、规则总数 `total` 和下一批的 `next_offset`。翻到末尾时 `next_offset` 为 `null`，起始偏移量达到或超过总数时规则数组为空。下一次调用使用同一页面及 `next_offset`。

每条规则有 `start_date`、`end_date` 和 `touchpoint_levels`。触点依次记录已保存的第一、第二级选择，每级是保持选择顺序的 `{id, name}` 数组，第二级最多 50 项。名称按页面触点目录核对，目录缺失或匹配不唯一时返回 `null`。日期和编号需屏蔽时为 `null`。营销平台的顶层日期和 `source_scope` 为 `null`，`source_ids` 为空。直播和短视频结果省略规则和规则分页字段。

当前页面和已保存配置匹配时返回 `results`。新建页、加载中或页面与接口配置不一致时返回 `unrecognized`，身份字段仍可用，来源与日期字段为 `null`，`source_ids` 为空。已确认的权限不足和登录失效走项目标准错误。统一验收需核对实际直播和短视频编号、全选表示、营销平台触点目录和规则，以及各类圈选起止日。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740145",
  "status":"results","crowd_id":"9007199254740245","crowd_name":"直播来源测试","activity_type":"live",
  "selection_start_date":"2026-10-01","selection_end_date":"2026-10-07","source_scope":"selected",
  "source_ids":["9007199254740311","9007199254740312"]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740145",
  "status":"results","crowd_id":"9007199254740247","crowd_name":"双渠道活动","activity_type":"marketing_platform",
  "selection_start_date":null,"selection_end_date":null,"source_scope":null,"source_ids":[],
  "marketing_rule_page":{"offset":0,"total":2,"next_offset":null},
  "marketing_rules":[
    {"start_date":"2026-10-02","end_date":"2026-10-07","touchpoint_levels":[[{"id":"OWNED","name":"淘系触点"}],[{"id":"PAID","name":"付费广告"}]]},
    {"start_date":"2026-10-04","end_date":"2026-10-08","touchpoint_levels":[[{"id":"OFFLINE","name":"线下触点"}]]}
  ]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740145",
  "status":"unrecognized","crowd_id":null,"crowd_name":null,"activity_type":null,
  "selection_start_date":null,"selection_end_date":null,"source_scope":null,"source_ids":[]
}
```

### 直播和短视频报告

> 已移除的当前页入口：`taobao_databank_read_current_live_video_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在已登记的品牌标签打开活动人群列表里的「查看报告」。`taobao_databank_read_current_live_video_report` 的最小请求为 `{}`，可选 `tab_id`。工具核对 `#/liveAndVideoReport` 页头与已保存圈选配置，再用保存的人群名称在已授权列表里查找当前活动。查找最多检查 10 页，每页 10 行，按人群编号、类型、首份成功的报告编号及其创建时间核对归属。两个固定 GET 分别使用 `/api/paasapi` 的 `/api/v1/marketing` 与 `/api/ecapi` 的 `/crowd/marketing/list`。 [官方报告页](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/4501.js) · [官方活动人群入口](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3613.js)

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status` 和 `crowd_id`、`crowd_name`、`activity_type`、`report_id`、`report_created_date`、`selection_start_date`、`selection_end_date`、`source_scope`、`source_ids`。报告创建日按浏览器本地日期归一为 `YYYY-MM-DD`，无法归一时为 `null`。圈选起止日来自已保存配置。`source_scope` 为 `all` 时编号数组为空，为 `selected` 时按保存顺序提供直播场次或短视频编号。名称和编号需屏蔽时为 `null`。内嵌 BI 业务指标留待授权账号核对。

页面未准备好、在已检查页内找不到关联、首份成功记录变化或页面与来源错配时返回 `unrecognized`，保留会话身份，报告、活动及日期字段为 `null`，来源编号为空数组。明确的登录失效、权限不足和平台校验使用项目标准错误。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740148",
  "status":"results","crowd_id":"9007199254740248","crowd_name":"直播活动","activity_type":"live",
  "report_id":"9007199254740348","report_created_date":"2026-11-21",
  "selection_start_date":"2026-11-01","selection_end_date":"2026-11-09",
  "source_scope":"selected","source_ids":["9007199254740449","9007199254740448"]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740148",
  "status":"unrecognized","crowd_id":null,"crowd_name":null,"activity_type":null,"report_id":null,"report_created_date":null,
  "selection_start_date":null,"selection_end_date":null,"source_scope":null,"source_ids":[]
}
```

### 大促活动日历

> 已移除的当前页入口：`taobao_databank_read_current_campaign_calendar`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在已登记的品牌标签打开「大促复盘」的「全年活动日历」。`taobao_databank_read_current_campaign_calendar` 的最小请求为 `{}`。可传 `tab_id`、`offset`（0 至 4096，默认 0）和 `limit`（1 至 100，默认 50）。年份、关键词、活动类型和活动阶段使用浏览器当前筛选。工具先在已登记的同一标签以 `GET /api/paasapi` 查询 `/api/v1/dataready/range` 的类型 69，再按页面选中的年份及统计截止日 `ds` 查询 `/marketActivity/v1/report/activity/list`。 [官方日历及只读接口](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/464.js)

结果包含 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`year`、`available_date`、`keyword`、`activity_type_filter`、`selected_statuses`、`offset`、`total_count`、`next_offset` 和 `rows`。`available_date` 是平台的数据截止日。筛选类型为 `all`、`platform` 或 `custom`。阶段依页面图例顺序为 `upcoming`（未开始）、`preheating`（预热中）、`deposit`（定金期）、`active`（活动中）、`final_payment`（尾款期）和 `ended`（已结束）。`total_count` 为筛选后的活动数。`next_offset` 在还有下一批时可用于继续读取，否则为 `null`。

每行包含活动编号 `activity_id`、可打开的报告编号 `report_id`、日历名称 `activity_name`、活动类型 `activity_type`、活动阶段 `activity_status`、来源渠道 `activity_channel`、预热起止日 `preheat_start_date` 和 `preheat_end_date`、活动起止日 `activity_start_date` 和 `activity_end_date`，以及日历中该活动所在的 `calendar_months`。日期用 `YYYY-MM-DD` 表示。渠道适配淘宝、天猫、聚划算、淘抢购和自定义活动。跨月活动只返回一次，月份按日历放置结果保留。列表包含收起的分组，并以页面分组条数核对。行按活动结束日升序排列，同日保留来源顺序。缺失或需屏蔽的编号、日期、名称、渠道返回 `null`。

平台和页面核对通过后，有活动为 `results`，全年或当前筛选无活动为 `empty`。品牌未绑定授权店铺时返回 `unavailable`。页面变更、加载中或来源与页面错配时为 `unrecognized`。后两者保留会话身份和请求偏移量，年份、统计日、筛选及总数无法确认时为空。明确的会话、权限和平台校验错误遵循项目标准错误。同源列表响应超出 4096 个活动时返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740151",
  "status":"results","year":2026,"available_date":"2026-11-28","keyword":"大促","activity_type_filter":"platform",
  "selected_statuses":["active","ended"],"offset":0,"total_count":1,"next_offset":null,
  "rows":[{"activity_id":"9007199254740351","report_id":"9007199254740451","activity_name":"天猫大促",
    "activity_type":"platform","activity_status":"active","activity_channel":"tmall","preheat_start_date":"2026-10-31",
    "preheat_end_date":"2026-11-01","activity_start_date":"2026-11-02","activity_end_date":"2026-11-05","calendar_months":[10,11]}]
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740151",
  "status":"unavailable","year":null,"available_date":null,"keyword":null,"activity_type_filter":null,
  "selected_statuses":[],"offset":0,"total_count":null,"next_offset":null,"rows":[]
}
```

授权账号对账应覆盖当前及上一自然年、统计截止日、活动渠道与阶段、分组、预热和正式活动日期，以及品牌未绑定店铺时的行为。

### 大促活动报告

> 已移除的当前页入口：`taobao_databank_read_current_campaign_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在大促活动日历中打开有报告的活动。`taobao_databank_read_current_campaign_report` 的最小请求为 `{}`，可选 `tab_id` 指向已登记的品牌标签。工具核对 `#/marketingCalendarReport/:reportId` 中的报告编号、当前报告页头及筛选，在同一标签通过 `GET /api/paasapi` 的 `/api/v1/dataready/range`（类型 `68`）和 `/marketActivity/v1/report/get` 复核数据截止日与活动配置。 [官方报告页](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3144.js)

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`report_id`、`activity_id`、`activity_name` 和 `activity_status`。活动阶段用日历阶段枚举表示。报告创建日期 `report_created_date` 按浏览器本地日期归一。`available_date` 是报告数据截止日。`preheat_start_date`、`preheat_end_date`、`activity_start_date` 和 `activity_end_date` 分别对应预热或定金期、正式活动或尾款期的已配置日期。

`analysis_start_date`、`analysis_end_date` 是页面当前选择的分析区间。`analysis_stage` 为 `preheat`（预热或定金期）、`activity`（正式活动或尾款期）或 `review`（复盘期）。`target_crowd` 包含已配置的 `crowd_id`、`crowd_name` 和 `comparison_enabled`，未配置时为 `null`。所有日期均为 `YYYY-MM-DD`。缺失或需屏蔽的字段为 `null`。

核对通过时为 `results`。页面加载中、分析筛选变化或身份及来源不匹配时为 `unrecognized`，保留会话身份，报告字段为 `null`。明确的登录失效、权限不足及平台校验使用项目标准错误。内嵌 BI 指标留待真实品牌账号核对。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740157",
  "status":"results","report_id":"9007199254740457","activity_id":"9007199254740357","activity_name":"双十一复盘",
  "activity_status":"ended","report_created_date":"2026-10-30","available_date":"2026-11-28",
  "preheat_start_date":"2026-10-31","preheat_end_date":"2026-11-02","activity_start_date":"2026-11-03","activity_end_date":"2026-11-11",
  "analysis_start_date":"2026-11-03","analysis_end_date":"2026-11-08","analysis_stage":"activity",
  "target_crowd":{"crowd_id":"9007199254740557","crowd_name":"忠诚消费者","comparison_enabled":true}
}
```

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740157",
  "status":"unrecognized","report_id":null,"activity_id":null,"activity_name":null,"activity_status":null,
  "report_created_date":null,"available_date":null,"preheat_start_date":null,"preheat_end_date":null,
  "activity_start_date":null,"activity_end_date":null,"analysis_start_date":null,"analysis_end_date":null,
  "analysis_stage":null,"target_crowd":null
}
```

### 短视频和图文自定义报告

> 已移除的当前页入口：`taobao_databank_list_current_video_content_reports`、`taobao_databank_read_current_video_content_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

用有内容分析权限的品牌账号登记数据银行标签，进入「内容分析」的「自定义报告」。两个工具的最小请求均为 `{}`，可用 `tab_id` 指定标签。目录跟随页面已提交的搜索及当前页。详情跟随页面打开的报告及已提交的内容筛选。 [官方内容分析页面](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/9314.js)

`taobao_databank_list_current_video_content_reports` 复用当前商家会话和页面 CSRF，通过 `/api/paasapi` 提交 `/duplo/v1/report/list/page/58` 的只读查询，核对目录、报告状态、日期和页码。返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、已提交的 `keyword`、`page`、固定 `page_size` `10`、`total_count`、`has_more` 和 `rows`。每条记录含 `report_id`、`report_name`、`analysis_start_date`、`analysis_end_date`、按浏览器本地日期归一的 `created_date`、`report_status` 和 `can_view`。状态取值为 `CREATING`（计算中）、`UPDATING`（更新中）、`SUCCESS`（计算完成）、`FAILED`（计算失败）、`UNPROCESS`（未处理）、`TRACKING_STOPPED`（停止追踪）和 `DELETED`（已删除）。网页开放查看操作时 `can_view` 为 `true`。

目录查询成功且为空时 `status` 为 `empty`，确认结果时为 `results`。平台未给出完整分析时段时，目录行的两个分析日期均为 `null`。页面、搜索、分页或结果无法核对时为 `unrecognized`，`rows` 为空数组，`keyword`、`page`、`total_count` 和 `has_more` 为 `null`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80519",
  "status":"results","keyword":"品牌短视频","page":2,"page_size":10,"total_count":11,"has_more":false,
  "rows":[{"report_id":"9007199254740991","report_name":"品牌短视频复盘","created_date":"2026-11-29",
    "analysis_start_date":"2026-11-15","analysis_end_date":"2026-11-27","report_status":"SUCCESS","can_view":true}]
}
```

`taobao_databank_read_current_video_content_report` 通过 `GET /api/paasapi` 的 `/duplo/v1/report/get/58` 读取当前报告，以页头和已提交的内嵌报表筛选核对编号、品牌、名称和日期。返回相同的会话身份字段、`status` 和 `report`。`report` 包含 `report_id`、`report_name`、`analysis_start_date`、`analysis_end_date`、`created_date`、`content_account_id`、`content_category` 和 `content_form`。选择全部账号时 `content_account_id` 为 `null`。内容分类可为 `all`（全部）、`seller`（商家自制）、`busi_coop`（达人合作）、`ugc`（买家内容）或 `else`（其他）。内容形式可为 `all`（短视频和图文）、`video`（短视频）或 `article`（图文）。日期为 `YYYY-MM-DD`，缺失和屏蔽字段为 `null`。报告上下文无法核对时为 `unrecognized`，`report` 为 `null`。明确的登录失效、权限不足及平台校验使用项目标准错误。实际 BI 指标需要授权品牌账号验收。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80519",
  "status":"results","report":{"report_id":"9007199254740991","report_name":"品牌短视频复盘",
    "analysis_start_date":"2026-11-15","analysis_end_date":"2026-11-27","created_date":"2026-11-29",
    "content_account_id":"63629","content_category":"seller","content_form":"video"}
}
```

### 直播自定义报告

> 已移除的当前页入口：`taobao_databank_list_current_live_content_reports`、`taobao_databank_read_current_live_content_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

用有直播分析权限的品牌账号登记数据银行标签。在「直播分析」中打开「自定义报告」或选中一份报告。两项工具的最小请求均为 `{}`，可传 `tab_id` 指定标签。 [官方目录页面](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3870.js) · [官方详情页面](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6777.js)

`taobao_databank_list_current_live_content_reports` 通过 `POST /api/paasapi` 的 `/duplo/v1/report/list/page/55` 执行只读查询，复用当前商家会话和页面 CSRF。目录采用页面已提交的报告名称搜索，保留当前页和每页 10 条的分页。返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`keyword`、`page`、`page_size`、`total_count`、`has_more` 和 `rows`。每条记录含 `report_id`、`report_name`、`analysis_type`、`analysis_start_date`、`analysis_end_date`、`created_date`、`report_status` 和 `can_view`。`analysis_type` 为 `zhibo`（直播）、`1`（历史短视频类型）或 `null`（原生目录展示占位符）。报告状态与[短视频和图文自定义报告](#短视频和图文自定义报告)相同。平台开放查看操作时 `can_view` 为真的报告状态是 `SUCCESS`。

日期为 `YYYY-MM-DD`，创建时间按浏览器本地日期归一。报告编号以字符串返回。目录的分析时段不完整时，两个分析日期均为 `null`。查询确认无数据时为 `empty`。页面或授权结果无法对应时为 `unrecognized`，`rows` 为空数组，`keyword`、`page`、`total_count` 和 `has_more` 为 `null`。凭据过滤也可能将已识别结果中的编号、名称、日期、`keyword` 或 `total_count` 置为 `null`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80521",
  "status":"results","keyword":"店播","page":2,"page_size":10,"total_count":11,"has_more":false,
  "rows":[{"report_id":"79519","report_name":"店播复盘","analysis_type":"zhibo",
    "analysis_start_date":"2026-11-15","analysis_end_date":"2026-11-27","created_date":"2026-11-28",
    "report_status":"SUCCESS","can_view":true}]
}
```

`taobao_databank_read_current_live_content_report` 通过 `GET /api/paasapi` 的 `/duplo/v1/report/get/55` 核对当前报告的编号、类型和完整分析时段。返回相同的会话身份字段、`status` 和 `report`。`report` 包含 `report_id`、`report_name`、`analysis_type`、`analysis_start_date`、`analysis_end_date`、`created_date`、`shop_id`、`publisher_id` 和 `v_task`。后面三项来自当前内嵌报告已提交的筛选。店铺和发布者编号均以字符串返回，发布者也可使用值 `vtask`。选择全部店铺或全部发布者时，对应编号为 `null`。`v_task` 是布尔值，表示 BI 是否使用 V 任务筛选。接口省略名称或创建时间时，对应字段返回 `null`。受凭据过滤的编号、名称和日期同样以 `null` 返回。详情的绑定无法核对时为 `unrecognized` 且 `report` 为 `null`。登录失效、权限不足及平台校验沿用项目标准错误。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80521",
  "status":"results","report":{"report_id":"79519","report_name":"店播复盘","analysis_type":"zhibo",
    "analysis_start_date":"2026-11-15","analysis_end_date":"2026-11-27","created_date":"2026-11-28",
    "shop_id":"9007199254740993","publisher_id":"vtask","v_task":true}
}
```

### 报告涵盖商品

> 已移除的当前页入口：`taobao_databank_list_current_commodity_report_items`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

打开有权限查看的商品集分析报告后，调用 `taobao_databank_list_current_commodity_report_items`。最小请求为 `{}`，可用 `tab_id` 选择已登记标签。按 `offset` 和 `limit` 取一批商品，默认从第 0 条开始取 50 条，每批可取 1 至 100 条。下一批的 `offset` 加上本批返回的条数。每次调用都读取当时的编号列表，跨批次比对 `report_id`、`item_set_id` 和 `snapshot_date`，其中任一变化时从第 0 条重新读取。

工具在已登记品牌会话中按报告名称查找授权目录的前 10 页，核对当前报告和商品集编号。通过 `GET /api/paasapi` 的 `/api/item/report/itemList` 读取涵盖商品编号，再用 `/api/dimension/listChildDimension` 读取本批的商品资料。追踪报告（`CYCLE`）使用最近产出日期，页面选中较早的单日时仍使用该日期。指定时段报告（`ONCE`）的 `snapshot_date` 为 `null`。商品按报告成员接口的顺序返回。 [官网商品报告与涵盖商品实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3251.js)

返回身份字段 `platform`、`tab_id`、`account_id`、`brand_id`，以及示例中的其余字段。`item_set_count` 是页头「涵盖商品」显示的集合内商品数，`total_count` 是本次报告涵盖商品的编号总数。`has_more` 表示同一快照下是否还有下一批。`details_available` 表示商品资料接口返回了该编号对应的记录。资料缺失时保留可公开的商品编号和链接，名称和图片为 `null`。图片链接只保留允许的阿里 CDN 资源地址和路径。受凭据过滤的字段为 `null`。

编号列表为空或偏移量超过末尾时为 `empty`，保留报告、商品集和快照范围。当前报告为单商品，或页面与授权报告无法核对时为 `unrecognized`，仅保留身份和分页入参，`rows` 为空，其余字段为 `null`。登录失效、权限不足和平台校验使用项目标准错误。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80524",
  "status":"results","report_id":"9007199254740997","item_set_id":"9007199254740999","item_set_name":"新品套组",
  "cycle":"CYCLE","snapshot_date":"2026-11-28","item_set_count":5,"total_count":4,"offset":1,"limit":1,"has_more":true,
  "rows":[{"item_id":"9007199254741055","item_name":"商品一","item_url":"https://item.taobao.com/item.htm?id=9007199254741055",
    "image_url":"https://img.alicdn.com/product.png","details_available":true}]
}
```

### 算力券余额和接收明细

> 已移除的当前页入口：`taobao_databank_read_current_score_balance`、`taobao_databank_list_current_score_income`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在已登记的品牌数据银行标签中切换到目标品牌和分组，打开「权益」页 `/#/equity`。两个工具的最小请求均为 `{}`，可用 `tab_id` 指定标签。应用使用现有商家会话及 `/api/paasapi` 的路径 Cookie，读取前核对页面与平台共享会话的分组标记，并在请求前后核对登录账号、品牌、分组和权限状态。成功响应共用 `platform`、`tab_id`、`account_id`、`brand_id`、数据基础标识 `base_id` 和当前分组标识 `department_id`。 [官网权益页组件](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/2620.js) · [官网会话实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/main.js)

`taobao_databank_read_current_score_balance` 查询 `/api/v1/score/detail`，返回当前分组的 `remaining_score`。额度是算力券数量，以保留原精度的十进制字符串返回，例如 `"0"` 或 `"0.00"`。凭据过滤命中的值返回 `null`。

```json
{"platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80526","base_id":"90261",
 "department_id":"102","remaining_score":"0.00"}
```

`taobao_databank_list_current_score_income` 查询 `/api/v1/score/scoreIncomeList`，以 `page` 指定页码，从 1 开始，默认第 1 页，每页 10 条。返回 `status`、`page`、`page_size`、`total_count`、`has_more` 及平台顺序的 `rows`。平台确认所请求页并返回空明细时，`status` 为 `empty`。若平台切换了页码，工具返回 `PAGE_READ_FAILED`。每条记录返回浏览器显示日期 `income_date` 和 `expiry_date`、到账额度 `credited_score`、剩余额度 `remaining_score`、到期未用额度 `unused_at_expiry`、平台来源 `source` 和记录状态 `record_status`。状态为 `active`、`expired` 或 `null`，到期未用额度仅对已过期记录有值。天合币兑换和现金购买可能返回 `source_account_name`，现金购买还可能返回服务市场订单号 `service_order_id`，平台扶持可能返回 `grant_plan_description`。缺失、不可识别或因凭据过滤而隐藏的可选值返回 `null`。若 Chrome 无法取得数字字面量的原文，明细相关的可选字段为 `null`，余额返回读取失败。

平台登录失效、权限不足、读取中切换身份或页面、人工验证均使用项目标准错误。出现人工验证时请在 Chrome 完成后重试。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80526","base_id":"90261","department_id":"102",
  "status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,
  "rows":[{"income_date":"2026-10-01","expiry_date":"2026-11-30","credited_score":"50.000",
    "remaining_score":"5","unused_at_expiry":"5","source":"平台扶持","record_status":"expired",
    "source_account_name":null,"service_order_id":null,"grant_plan_description":"活动发放"}]
}
```

### 到期标签管理

> 已移除的当前页入口：`taobao_databank_read_current_tag_expiration`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_databank_read_current_tag_expiration` 在已登记的品牌数据银行标签中读取「到期标签管理」`/#/expireTagManage`。最小请求为 `{}`。`tab_id` 可指定标签，`offset` 可指定两份列表各自的起点，从 0 开始且默认 0，上限为 9,007,199,254,740,891。`limit` 为每份列表的最大条数，取 1–100，默认 100。只查询 `GET /api/paasapi` 的 `/api/v1/package/expire/detail`、`/quota/resource/expire/tag/list` 和 `/quota/resource/expire/list`。每个请求前后核对当前品牌和分组。 [官网路由组件](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/5745.js)

输出包含 `platform`、`tab_id`、`account_id`、`brand_id`、`base_id`、`department_id`、`offset` 和 `limit`。数据基础标识 `base_id` 和分组标识 `department_id` 命中凭据过滤时为 `null`。`quota_status` 为 `listed`、`not_listed` 或 `permission_denied`。`expiring_quota_count` 是平台明确返回的即将到期的标签使用额度，零值为 `0`。无对应额度记录、无权限或命中凭据过滤时为 `null`。标签过期池的记录用于排定过期顺序。额度和过期池条目分别计量。

`subscribed_tags` 和 `expiration_pool` 各返回 `status`、`total_count`、`next_offset` 及 `rows`。两份列表各自保持平台顺序。每行包含 `tag_id` 和 `tag_name`，其中在用标签使用平台 `tagEname`，过期池使用其条目 `id`。缺失名称或命中凭据过滤的值为 `null`。空列表和超过末尾的请求返回 `empty`，总数仍在。平台明确拒绝单个来源的读取权限时，该来源标记 `permission_denied`，总数和续读偏移量均为 `null`。三个来源均无权读取时返回 `PERMISSION_DENIED`。登录过期、分组变更或人工验证会立即停止后续请求。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80526",
  "base_id":"90261","department_id":"102","offset":0,"limit":100,"quota_status":"listed","expiring_quota_count":0,
  "subscribed_tags":{"status":"results","total_count":1,"next_offset":null,"rows":[{"tag_id":"repeat_buy","tag_name":"复购"}]},
  "expiration_pool":{"status":"empty","total_count":0,"next_offset":null,"rows":[]}
}
```

### 当前订单推广效果

> 已移除的当前页入口：`taobao_star_read_current_order_effect`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

订单详情开放「推广效果」后，进入该标签并在页面选定统计日期和筛选条件，再调用 `taobao_star_read_current_order_effect`。最小请求为 `{}`，可传已登记的 `tab_id`。工具沿用淘宝星河会话，按详情地址中的内部订单编号核对当前订单、展示订单号和推广效果权限。读取前核对当前日期、筛选项和平台默认值。已加载的订单详情明确缺少推广效果权限时返回 `PERMISSION_DENIED`。有权限但页面尚未打开报表，或日期和筛选尚未就绪时返回 `unrecognized` 和 `report: null`。 [官网订单详情](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js)

普通推广（`promotion`）使用当前订单的项目、媒体和投放方式等报表范围，包含页面已提交的 `content_id`。投流产品沿用当前打开的「投放数据」（`feed_delivery`）或「效果数据」（`feed_effect`），按展示订单号读取，此时 `content_id` 为 `null`。两类报表读取各自的汇总和逐日趋势。下拉选项的搜索词用于核对选项列表，报表按已生效的选项取数。日期按平台页面的自然日发送，请求从开始日的 00:00:00 到结束日的 23:59:59。 [普通推广组件](https://g.alicdn.com/mm/union-star/0.7.11/6d1b7bdd.async.js) · [汇总和趋势组件](https://g.alicdn.com/mm/union-star/0.7.11/76246b69.async.js) · [投流产品组件](https://g.alicdn.com/mm/union-star/0.7.11/00042b43.async.js)

返回 `platform`、`tab_id`、操作人的 `account_id`、`asset_member_id`、`status` 和 `report`。报告包含两种订单编号、报表类型、媒体、内容编号、起止日期、更新时间和生效的 `filters`。只返回本期平台指标配置中已有的指标。每个 `metrics` 项包含键、名称、分组、平台显示类型、口径说明 `definition` 和汇总原值。口径说明来自平台指标提示，按纯文本返回。日趋势 `trend` 按日期排序，对应指标使用相同的键和单位。数值以十进制文本保留原来的精度，缺失或无法读取的值为 `null`。例如 `toPercentage100` 的 `"0.02150"` 对应页面显示的 2.15%。可确认报表范围但无可用数值时为 `empty`。切换订单、账户、报表标签或筛选时停止读取。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","variant":"promotion","media":"RED_BOOK",
    "content_id":"note-12","start_date":"2026-11-19","end_date":"2026-11-20","last_update_time":"2026-11-21 08:00:00",
    "filters":{"cpsType":"ordered"},
    "metrics":[{"key":"impressions","label":"曝光","group":"站内","display_type":"toInteger","definition":"在本期展示","value":"17"},
      {"key":"rate","label":"转化率","group":"站内","display_type":"toPercentage100","definition":null,"value":"0.02150"}],
    "trend":[{"date":"2026-11-19","values":{"impressions":"0","rate":null}},{"date":"2026-11-20","values":{"impressions":"17","rate":"0.02150"}}]
  }
}
```

### 当前推广效果明细

> 已移除的当前页入口：`taobao_star_list_current_order_effect_details`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在订单详情「推广效果」页选择「数据明细」下的平台维度，再调用 `taobao_star_list_current_order_effect_details`。最小请求为 `{}`，可传已登记的 `tab_id`、从 1 起的 `page` 和 `page_size`（10、20、30 或 50）。省略 `page` 时查询第一页，省略 `page_size` 时沿用明细表当前条数。查询复用现有淘宝星河会话。它核对订单和页面身份、推广效果权限、当前维度、已生效的明细筛选及排序。明细的日期和筛选来自当前明细表。 [普通推广明细](https://g.alicdn.com/mm/union-star/0.7.11/6d1b7bdd.async.js) · [投流产品明细](https://g.alicdn.com/mm/union-star/0.7.11/00042b43.async.js)

普通推广（`promotion`）沿用明细选择的具体时间，内容维度保留页面已提交的 `contentId`，知乎订单也支持页面选择的 `subEventId`。投流的「投放数据」（`feed_delivery`）和「效果数据」（`feed_effect`）按各自的明细日期查询整日。维度的编码和名称取当前授权订单可选的明细维度。明细列按平台返回的配置输出，保留名称、分组、显示类型和口径的纯文本。查询结果的数字保留十进制文本，布尔值保留原类型，链接只保留 HTTP 或 HTTPS 的地址和路径。投流明细中，平台在计划、单元、创意或事件名称旁展示编号时，结果将编号附在该行。 [订单明细接口](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js) · [投流配置、明细与显示字段](https://g.alicdn.com/mm/union-star/0.7.11/00042b43.async.js)

报告带回订单两种编号、维度、媒体、明细筛选、内容搜索、排序、起止时间、可读的更新时间和活动分页。`dimension.key` 始终为字符串，发给平台的 JSON 筛选范围保留原始维度类型。投流的原始维度值为数字零时，平台省略筛选控件和更新时间，工具返回 `filters: {}` 和 `last_update_time: null`。`sort.key` 是页面传给平台的排序键，可能与列键不同。列和行值遵循页面列的可见性。已确认无数据或页码在末页之后为 `empty`。页面没有可识别的明细视图，或维度、筛选仍未生效时为 `unrecognized`，`report` 为 `null`。查询期间页面范围发生变化或平台要求人工验证时停止。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","variant":"feed_effect","media":"RED_BOOK",
    "dimension":{"key":"creative","label":"素材"},"start_time":"2026-11-05 00:00:00","end_time":"2026-11-06 23:59:59",
    "last_update_time":"2026-11-21 08:00:00","filters":{"region":"east"},"content_search":null,"sort":null,
    "page":2,"page_size":10,"total_count":11,"has_more":false,
    "columns":[{"key":"creativeName","label":"素材","group":null,"display_type":null,"definition":null},
      {"key":"clicks","label":"点击","group":null,"display_type":"toInteger","definition":"有效点击，按日"}],
    "rows":[{"values":{"creativeName":"素材一","clicks":"0"},"identifiers":{"creativeId":"9007199254741237"}}]
  }
}
```

### 内容挂链及商品解析

> 已移除的当前页入口：`taobao_star_list_current_order_content_links`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_content_links` 读取普通推广订单的「解析明细」。在已登记的 `taobao_star` 标签中打开订单详情，在「推广效果」进入「内容挂链及商品解析」。入口由平台在对应流量类型下提供。工具核对当前已打开的抽屉、订单归属和推广效果权限，然后以订单展示编号查询该列表。官方说明列表显示可正常解析的挂链。 [官网界面](https://g.alicdn.com/mm/union-star/0.7.11/6d1b7bdd.async.js) · [官网请求](https://g.alicdn.com/mm/union-star/0.7.11/f33504b8.async.js)

返回体、分页或明细行声明的订单编号与当前订单冲突时，返回 `IDENTITY_MISMATCH`。

最小请求为 `{}`。可传 `tab_id` 选择已登记的星河标签，传 `page` 指定从 1 起的页码，传 `page_size` 指定 10、20、30 或 50 条。省略分页字段时使用抽屉的当前设置。抽屉列表独立于推广效果表的日期和筛选。

报告包括两个订单编号、媒体编码、页码、每页条数、总条数、是否还有后续页，以及页面显示字段对应的行。任务名称、内容编号、达人 PID、挂链和关联商品字段缺失时为 `null`。商品字段全部缺失或被过滤时，`product` 为 `null`。媒体编码与总条数如果被凭据过滤，也返回 `null`。长编号按字符串返回。商品价格为人民币元的十进制字符串，销量使用页面显示文本。安全的 HTTP(S) 链接保留业务查询参数，去掉片段。含可识别凭据的链接返回 `null`。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","media":"RED_BOOK",
    "page":3,"page_size":10,"total_count":21,"has_more":false,
    "rows":[{"task_name":"推广任务","content_id":"9007199254741239","creator_pid":"mm_111_222_333",
      "content_url":"https://s.click.taobao.com/t?e=example-route","product":{
        "item_id":"9007199254741241","title":"关联商品","url":"https://item.taobao.com/item.htm?id=9007199254741241",
        "image_url":"https://img.alicdn.com/item.png","price_yuan":"19.90","sales_text":"1.2万+"
      }}]
  }
}
```

已确认的空页返回 `status: "empty"` 和 `rows: []`。当前标签未打开可识别的抽屉时返回 `status: "unrecognized"` 和 `report: null`。平台回显页与请求不一致时返回 `PAGE_READ_FAILED`。读取期间关闭抽屉或切换分页时返回 `PAGE_CHANGED`。平台要求人工验证时停止读取。已有星河登记首次读取遇到 `AUTH_EXPIRED` 时，可在当前已登录标签通过原有 `login` 更新 Cookie 范围。

### 投流产品

> 已移除的当前页入口：`taobao_star_list_current_order_feed_products`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_feed_products` 读取淘宝星河订单详情当前「投流产品」标签。使用已登记的星河商家会话。工具核对标签中的内部订单编号、当前订单的投流产品权限和已选任务状态，按该订单分页查询。官网用独立的状态目录提供选项。 [官网标签与字段](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网请求实现](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可用 `tab_id` 指定已登记的标签，`page` 指定从 1 起的页码，`page_size` 指定 10、20、30 或 50 条。省略分页字段时使用当前页设置。任务状态沿用页面选择。已选项在返回中带原始编码和标签，编码可以是字符串或整数。平台状态目录未提供已选项且当前为无筛选时，`status_filter` 为 `null`。

每行返回产品名称、属性名称、状态、投流预算金额和目标交付金额。金额使用平台文本或原始十进制数字文本，保留零值和大数精度。两项金额的单位按授权页面对账。行字段缺失、显示为占位符或命中凭据过滤时为 `null`。媒体、总条数或状态编码命中凭据过滤时，对应的 `media`、`total_count` 或 `status_filter` 为 `null`。只有状态标签被过滤时保留编码，`status_filter.label` 为 `null`。已确认的空页返回 `empty` 和 `rows: []`。当前页面范围无法确认、状态目录发生变化或筛选尚未生效时，可返回 `unrecognized` 和 `report: null`。平台拒绝访问、返回其他订单或要求人工验证时停止读取。已有星河登记遇到新请求路径的 Cookie 范围变化时，可通过原有 `login` 更新登记。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","media":"RED_BOOK",
    "status_filter":{"value":"RUNNING","label":"进行中"},"page":3,"page_size":10,"total_count":21,"has_more":false,
    "rows":[{"name":"品牌投流","property_name":"内容推广","status_label":"进行中",
      "budget_amount_text":"9007199254740993.25","target_delivery_amount_text":"0"}]
  }
}
```

### 达人列表

> 已移除的当前页入口：`taobao_star_list_current_order_talents`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_talents` 读取淘宝星河订单当前「达人列表」的费用汇总和分页明细。沿用已登记的商家账号与 Cookie。工具按当前订单的达人子任务权限校验，传递完整的展示订单编号。品牌读取代理商发起的订单时沿用官网的发起方筛选。 [官网达人列表](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网费用与列表请求](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可传 `tab_id` 选择已登记的标签，`page` 从 1 起，`page_size` 接受 10、20 或 40。省略分页字段时沿用当前列表。工具使用页面已选的媒体任务状态和已提交的媒体订单 ID 搜索，输入框中的草稿由页面提交后生效。未按状态或订单 ID 筛选时，`status_filter` 或 `media_order_search` 分别为 `null`。状态编码保留字符串或整数，命中凭据过滤时隐藏编码和标签，只有标签命中时保留编码。

汇总金额以人民币分的整数文本返回。订单总金额是内容预算与平台服务费预算之和。服务费预算按十进制精度从元折算为分，半分取较大的整数分。汇总分项缺失时为 `null`，总金额只在两个组成项可读时计算。费用汇总覆盖当前订单。明细金额按页面单位返回人民币元的十进制文本，平台服务费对应逐达人实际服务费。行还包含媒体任务的长编号和名称、达人昵称、媒体、状态、平台是否提示取消服务费减免和安全的内容链接。缺失或被过滤的文本和金额为 `null`。Chrome 无法提供 JSON 数字原文时，数字型金额为 `null`，已由平台返回为文本的金额仍可读取。媒体编码或总条数命中凭据过滤时也为 `null`。空页仍可返回当前订单的费用汇总。读取中发生身份或筛选错配、权限撤回或人工验证时停止。 [官网金额格式组件](https://g.alicdn.com/mm/union-star/0.7.11/portal.js)

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","media":"RED_BOOK",
    "status_filter":{"value":0,"label":"待处理"},"media_order_search":"job+A&1",
    "page":3,"page_size":10,"total_count":21,"has_more":false,
    "fee_summary":{"order_total_fen":"9007199254864691","content_budget_fen":"9007199254741234",
      "occupied_budget_fen":"0","service_fee_budget_fen":"123457","settled_service_fee_fen":"1200"},
    "rows":[{"media_order_id":"9007199254741261","media_order_name":"品牌内容","nickname":"公开昵称","media_name":"小红书",
      "media_order_amount_yuan":"90071992547409.88","status_label":"待处理","platform_service_fee_yuan":"0",
      "service_fee_discount_disabled":true,"content_url":"https://example.com/note?id=7"}]
  }
}
```

已确认的空页返回 `empty` 和 `rows: []`。无法确认当前标签或状态选项时返回 `unrecognized` 和 `report: null`。已有星河登记遇到新请求路径的 Cookie 范围变化时，可通过原有 `login` 更新登记。

### 达人信息

> 已移除的当前页入口：`taobao_star_list_current_order_creator_info`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_creator_info` 读取星河订单「达人信息」页当前账号可见的达人表格。入口按该订单的达人信息权限识别，沿用已登记的星河商家会话。工具使用平台为当前角色及订单产品配置的列，并确认新读取的列仍与页面一致。已提交的达人昵称、达人 ID、达人状态、达人类型和页面当前已生效的其他筛选随请求提交。服务商输入多个英文逗号分隔的 ID 时，按平台请求拆分。 [官网达人信息组件](https://g.alicdn.com/mm/union-star/0.7.11/be5cbece.async.js) · [官网列表请求](https://g.alicdn.com/mm/union-star/0.7.11/2243c950.async.js)

最小请求为 `{}`。可传 `tab_id` 选择已登记的标签，`page` 为从 1 起的整数，上限为 180143985094819。省略 `page` 时读取当前页。每页固定 50 条。`total_count` 为筛选后的总条数，`has_more` 表示其后还有数据。`order_id` 和 `display_order_id` 分别为内部和展示订单编号。

`columns` 保留平台列的顺序、列名、可用分组、显示类型和指标说明。`rows` 以列编码为键。字符串保留接口数据口径，数字为十进制文本或原始科学计数法文本，避免长编号和高精度指标丢失。金额、比例等指标的显示口径依列说明和显示类型确定。布尔单元格保留 `true` 或 `false`。内容链接可为单条 URL 或 URL 数组。商品信息包含商品编号、名称和失效标记。结构化分布按标签返回标量列表。缺失、无法安全读取或命中凭据过滤的单元格为 `null` 或从链接、分布列表中移除。隐藏列、附件和审批链接从结果省略。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71001","asset_member_id":"9007199254741231","status":"results",
  "report":{
    "order_id":"9007199254741209","display_order_id":"9007199254741221","media":"RED_BOOK",
    "filters":{"nick":"已提交","koxStatusCode":0},"page":2,"page_size":50,"total_count":51,"has_more":false,
    "columns":[{"key":"koxId","label":"达人 ID","group":"达人","display_type":null,"definition":null},
      {"key":"koxNick","label":"达人昵称","group":"达人","display_type":null,"definition":null},
      {"key":"koxStatusDesc","label":"达人状态","group":null,"display_type":null,"definition":null},
      {"key":"contentLinks","label":"作品链接","group":null,"display_type":"urlList","definition":null}],
    "rows":[{"koxId":"9007199254741269","koxNick":"达人 Alice","koxStatusDesc":"待提交",
      "contentLinks":["https://example.com/notes?id=7"]}]
  }
}
```

已确认的空页返回 `empty`，保留筛选、列和分页，`rows` 为 `[]`。无法确认当前达人信息标签、列配置或状态时返回 `unrecognized` 和 `report: null`。权限、订单或页面范围变化，以及人工验证提示会停止读取。如果现有星河登记因新状态路径上的 Cookie 范围变化而失效，可通过原有 `login` 更新登记。

### 搜索词分析

> 已移除的当前页入口：`taobao_star_list_current_order_search_words`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_search_words` 读取已登记的星河订单「多维分析 → 搜索词分析」。工具核对当前订单、订单的多维分析权限和搜索词子页权限。小红书读取全部内容，提供「全部内容」选择器的其他媒体沿用当前选项。选择单条内容时，工具先核对其仍在该订单的可选目录。 [官网搜索词组件](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网数据请求](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可传 `tab_id` 选择已登记的标签。`order_id` 和 `display_order_id` 分别为内部和展示订单编号。`content_id` 为当前选中的内容编号，读取全部内容时为 `null`。页面及响应中的数字 `0` 表示全部内容，文本 `"0"` 按单条内容编号处理。`rows` 按平台顺序返回，`rank` 从 1 开始，前 3 行对应页面的「关键词top3」。`weight` 是词云权重的原始数字文本，保留零值、科学计数法和高精度。实际权重口径由平台决定。Chrome 无法提供 JSON 数字原文时，数字型权重为 `null`，平台返回的数字文本仍可读取。数字型订单、内容回显或选项无法精确核对时结束对应查询。缺失或命中凭据过滤的单元格也为 `null`。单次最多接收 5000 行，平台在此页一次返回词云数据。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
  "report":{
    "order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
    "content_id":"9007199254741607",
    "rows":[{"rank":1,"keyword":"冬季羽绒服","weight":"28.5"},{"rank":2,"keyword":"保暖外套","weight":"0"}]
  }
}
```

确认无搜索词时返回 `empty`，保留订单与内容范围，`rows` 为 `[]`。当前子页或已选内容无法确认，或所选内容编号在请求前命中凭据过滤时，返回 `unrecognized`，`report` 为 `null`。权限拒绝、读取时页面或内容变化、订单错配及人工验证会停止读取。如果新路径的 Cookie 范围发生变化，可通过原有 `login` 更新登记。

### TOP 商品分析

> 已移除的当前页入口：`taobao_star_list_current_order_top_items`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_list_current_order_top_items` 读取已登记的星河订单「多维分析 → TOP 商品分析」。工具通过当前订单的多维分析权限及 TOP 商品子页权限核对读取范围，并使用展示订单编号获取商品榜。 [官网商品表格](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网数据请求](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可传 `tab_id` 选择已登记的标签。返回内部订单编号、展示订单编号、媒体及当前商品榜。`rows` 按平台顺序返回，`rank` 从 1 开始，对应页面的成交排名。每行包含商品编号、名称、商品类型、商品链接和主图链接。商品类型按页面任务标记返回「任务商品」或「其他商品」，未提供标记时沿用页面的「其他商品」。数字型商品编号按原始值转成十进制文本。Chrome 无法提供数字原文时，对应商品编号为 `null`。数字型订单、活动、项目或内容回显无法精确核对时停止读取。缺失的商品编号、名称、链接及命中凭据过滤的字段也为 `null`。平台一次返回整榜，工具单次最多接收 5000 行。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
  "report":{
    "order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
    "rows":[{"rank":1,"item_id":"9007199254741857","item_title":"保暖羽绒服","item_type":"任务商品",
      "item_url":"https://item.taobao.com/item.htm?id=7","image_url":"https://img.alicdn.com/item.jpg"}]
  }
}
```

平台返回空榜时，工具返回 `empty` 和 `rows: []`，保留订单与媒体字段。当前 TOP 商品子页无法识别时返回 `unrecognized` 和 `report: null`。当前账号权限、订单或媒体错配、读取期间切换子页、人工验证均会停止读取。新请求路径上的 Cookie 范围变更时，可通过原有 `login` 更新登记。

### 转化分析

> 已移除的当前页入口：`taobao_star_read_current_order_conversion`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_read_current_order_conversion` 读取已登记的星河订单「多维分析 → 转化分析」中的人群画像维度数据。工具核对订单及转化子页的权限，沿用页面已选内容和人群，并核对当前表格与官网按媒体下发的列配置。小红书沿用页面的全部内容范围，其他媒体的单条内容需仍在当前订单的可选目录。 [官网转化分析组件](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网数据请求](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可传 `tab_id` 选择已登记的标签。`order_id` 和 `display_order_id` 分别为内部和展示订单编号，`media` 为订单媒体。`content_id` 为已选内容编号，全部内容为 `null`。`owner_type` 保留平台的人群选项值，可为字符串或整数，`owner_type_label` 为可读的人群名称。页面已提交空字符串时按平台原值查询。

`columns` 按页面顺序返回列编码、名称、分组、显示类型和口径说明，并保留配置中可读的显式显示单位、小数位数和格式。`rows` 以列编码为键，数值指标使用接口原始数字文本，布尔值原样保留。整数人群编码如果也作为行列显示，按十进制文本返回。`toPercentage100` 在页面把原值乘以 100 后显示为百分比，`toPercentage` 直接按百分比展示原值，`toDoublePercentage` 先将原值除以 100。缺失或命中凭据检查的值为 `null`。Chrome 无法提供 JSON 数字原文时，数字型数据单元格为 `null`。数字型范围或筛选值无法精确核对时停止对应查询。单次最多接收 5000 行。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
  "report":{
    "order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
    "content_id":"9007199254741607","owner_type":0,"owner_type_label":"全域人群",
    "columns":[{"key":"buyers","label":"成交人数","group":"成交","display_type":"toInteger","definition":"按人统计",
      "display_unit":"人","fraction_digits":0,"display_format":null},{"key":"rate","label":"转化率","group":"成交",
      "display_type":"toPercentage100","definition":null,"display_unit":null,"fraction_digits":2,"display_format":null}],
    "rows":[{"buyers":"9007199254741881","rate":"0.03125"}]
  }
}
```

平台返回空数组时，工具返回 `empty` 和 `rows: []`，保留当期范围与列配置。当前子页、选项或列配置无法核对，或请求前命中凭据过滤时，返回 `unrecognized` 和 `report: null`。权限不足、订单或范围错配、读取期间切换内容或人群，以及人工验证均会停止读取。新路径 Cookie 范围变化时，可通过原有 `login` 更新登记。

### 货品转化效率分析

> 已移除的当前页入口：`taobao_star_read_current_order_goods_conversion`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_read_current_order_goods_conversion` 读取已登记的淘宝星河订单「多维分析 → 货品转化效率分析」当前子页。最小请求为 `{}`，可传 `tab_id` 选择商家标签。请在页面上选择子页、日期、筛选项和页码。工具先核对当前订单及子页权限，再使用同一商家会话读取指标配置和数据。 [官网货品转化效率组件](https://g.alicdn.com/mm/union-star/0.7.11/15520a84.async.js)

| `view` | 当前子页 | 返回内容 |
| --- | --- | --- |
| `dailyTaskProductData` | 分天任务商品数据 | 任务商品按日趋势 `trend` 与当前页明细 `rows`，两份数据各有独立列配置 |
| `summaryTaskProductData` | 汇总任务商品数据 | 任务商品在所选日期内的汇总明细，`trend` 为 `null` |
| `summaryTopItemData` | 汇总全店成交 TOP 单品数据 | 官网全店成交 TOP 50 报表的当前页，`trend` 为 `null` |

`order_id` 和 `display_order_id` 分别是内部和展示订单编号。`start_date` 和 `end_date` 为页面已提交的绝对日期，未提交的日期为 `null`。`filters` 保留当前查询使用的其他筛选值，可能含数组。`page` 和 `page_size` 取当前分页器选中的页码和每页条数，`total` 和 `has_next` 描述此次查询的分页结果。`trend` 为同一查询范围的整段趋势，`date` 由官网日期字段规范为 `YYYY-MM-DD`。

`columns` 保留官网列的顺序、编码、名称、分组、显示类型、口径说明、单位、小数位和格式。`rows` 和 `trend.rows[].values` 以列编码为键。数据保留原始口径，JSON 数字按原文返回为字符串，布尔值原样保留。缺失值、命中凭据过滤的内容或 Chrome 无法提供数字原文的数据单元格为 `null`。示例展示分天趋势与明细可使用不同的列。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
  "report":{
    "order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
    "view":"dailyTaskProductData","start_date":"2026-07-01","end_date":"2026-07-07","filters":{},
    "page":2,"page_size":40,"total":41,"has_next":false,
    "columns":[{"key":"itemId","label":"商品编号","group":null,"display_type":null,"definition":null,
      "display_unit":null,"fraction_digits":null,"display_format":null}],
    "rows":[{"itemId":"9007199254741857"}],
    "trend":{"columns":[{"key":"sales","label":"成交金额","group":null,"display_type":"toMoneyYuan","definition":"订单成交",
      "display_unit":"元","fraction_digits":2,"display_format":null}],"rows":[{"date":"2026-07-01","values":{"sales":"0"}}]}
  }
}
```

当前页与趋势均为空时返回 `empty`，保留订单、筛选、分页和列配置。子页、筛选或列配置无法核对时返回 `unrecognized` 和 `report: null`。权限不足、订单或查询范围回显冲突、读取期间切换子页或筛选，以及人工验证均会停止读取。真实订单的统计口径和可用范围留待授权账号对账。

### 人群漏斗图和明细

> 已移除的当前页入口：`taobao_star_read_current_order_crowd_funnel`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_read_current_order_crowd_funnel` 读取已登记的星河订单「多维分析 → 人群分析 → 人群漏斗图」和下方数据明细。最小请求为 `{}`，可传 `tab_id` 选择商家标签。工具核对当前订单、人群分析子页权限及该订单的年框权限。 [官网人群分析组件](https://g.alicdn.com/mm/union-star/0.7.11/15520a84.async.js)

`filters` 保留漏斗区域已提交的筛选。按官网口径，漏斗筛选区间为单日时，图中给出截至该日的累计数据。`stages` 按官网配置顺序返回阶段编码、名称和指标口径，并提供 `count` 与 `conversion_rate_percent`。后者保留官网数值，`"0.125"` 对应图中的 `0.125%`。指标数值以接口原始数字文本返回，零值为 `"0"`，缺失或不可精确读取时为 `null`。

`detail` 使用下方数据明细自己的维度、起止时间、筛选、排序和分页。`dimension` 保留官网编码，`dimension_label` 来自当前订单可用的明细维度目录。`start_time` 和 `end_time` 保留官网提交的 `YYYY-MM-DD HH:mm:ss`，`page` 和 `page_size` 来自当前分页器，`total` 和 `has_next` 描述该次查询的分页结果。`sort` 的 `key` 是官网排序编码，未应用排序时为 `null`。`columns` 按官网顺序提供指标配置，`rows` 以列编码为键，保留数字原文及布尔值，过滤凭据、附件和不安全链接。官网维度目录为空时 `detail` 为 `null`。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
  "report":{
    "order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
    "filters":{"startTime":"2026-07-07","endTime":"2026-07-07"},
    "stages":[{"key":"buyer","label":"成交人群","group":null,"display_type":null,"definition":null,"display_unit":null,
      "fraction_digits":null,"display_format":null,"count":"0","conversion_rate_percent":"0.125"}],
    "detail":{
      "dimension":"crowdDay","dimension_label":"人群分天","start_time":"2026-07-01 00:00:00","end_time":"2026-07-10 00:00:00",
      "filters":{},"page":1,"page_size":20,"total":1,"has_next":false,"sort":null,
      "columns":[{"key":"buyers","label":"成交人数","group":null,"display_type":"toInteger","definition":"去重人数",
        "display_unit":"人","fraction_digits":0,"display_format":null}],"rows":[{"buyers":"0"}]
    }
  }
}
```

漏斗和明细均为空时返回 `empty`，保留当前范围和明细配置。当前子页、筛选或维度无法核对时返回 `unrecognized` 和 `report: null`。权限不足、范围回显冲突、读取期间切换筛选或子页，以及平台要求人工验证均会停止读取。用授权年框订单统一对账阶段人数、转化率和明细的独立筛选。

### 人群搜索词分析

> 已移除的当前页入口：`taobao_star_read_current_order_crowd_search`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_read_current_order_crowd_search` 读取已登记的星河订单「多维分析 → 人群分析 → 人群搜索词分析」中的词云和下方数据明细。最小请求为 `{}`，可传 `tab_id` 选择商家标签。工具核对当前订单、人群分析页权限和当前明细维度，并沿用官网识别的年框状态。 [官网星河人群分析组件](https://g.alicdn.com/mm/union-star/0.7.11/15520a84.async.js)

`filters` 来自词云区域。`words` 按官网接口顺序返回 `rank`、`keyword` 和 `search_pv`，前三行对应页面关键词 TOP 3。词云请求沿用官网第一页及每页 20 条的参数。`search_pv` 使用接口数字原文，零值为 `"0"`，缺失或无法精确读取时为 `null`。

`detail` 使用下方数据明细自己的维度、单日筛选、排序和当前分页。`start_time` 为官网提交的 `YYYY-MM-DD HH:mm:ss`，`end_time` 为 `null`。其余明细字段沿用上述人群漏斗的明细契约。维度目录为空时，`detail` 为 `null`。官网看板的有淘 UV 人群采用 1 天归因，进店与成交人群采用 15 天归因，搜索次数和人数采用 1 天归因。不同人群间的指标对比需先核对归因范围。

```json
{"platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
 "report":{"order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN",
 "filters":{"startTime":"2026-07-07"},"words":[{"rank":1,"keyword":"品牌搜索词","search_pv":"0"}],"detail":null}}
```

词云和明细均为空时返回 `empty`。当前子页、筛选或维度无法核对时返回 `unrecognized` 和 `report: null`。权限不足、范围回显冲突、读取中切换筛选和平台人工验证均会停止读取。

### 人群画像分析

> 已移除的当前页入口：`taobao_star_read_current_order_crowd_portrait`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_star_read_current_order_crowd_portrait` 读取星河订单「多维分析 → 人群分析 → 人群画像分析」或旧版「多维分析 → 人群分析」的达摩盘画像。最小请求为 `{}`，可传 `tab_id` 选择商家标签。工具使用已登记的星河会话核对订单和当前画像入口的权限，沿用页面原生达摩盘会话，重新核对当前可选人群并按当前人群查询聚合数据。 [官网订单详情](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网画像入口](https://g.alicdn.com/mm/union-star/0.7.11/15520a84.async.js) · [达摩盘对象与覆盖量组件](https://g.alicdn.com/mm/dmp-new/20230814.141828.851/dmp-new/views/pages/cross-bp/insight/index.js) · [达摩盘透视组件](https://g.alicdn.com/mm/dmp-new/20230814.141828.851/dmp-new/views/pages/cross-bp/insight/perspective.js)

`view` 标明当前入口。

| `view` | 页面范围 |
| --- | --- |
| `order_crowd` | `media_filters` 和 `lookback_days` 保留当前媒体与近 15、30 或 90 天的选择，`scene_type` 是官网为订单使用的画像场景。 |
| `legacy_event` | `start_date`、`end_date` 来自当前订单的投放日期，`portrait_media_type` 是达摩盘使用的媒体编码。官网按 `display_order_id` 查询该入口。 |

`target`、`comparison_target` 为分析和对比对象的显示名称，未配置对比对象时后者为 `null`。`coverage` 和 `comparison_coverage` 分别给出可用、因数据安全限制隐藏或暂不可用的覆盖量状态。`suppressed` 对应 `value: null`，可附页面提示。没有对比对象时 `comparison_coverage` 为 `null`。

画像对象、覆盖量和图表请求使用达摩盘网关。网关专用 Cookie 纳入星河现有的会话校验与结果脱敏，作用域变化时通过 `login` 更新登记。

`distributions` 按页面标签及图表排序返回 `tag_id`、`label`、方向、状态和分类数据。`rate`、`comparison_rate` 取平台返回的比例值，`tgi` 按官网的分类匹配和计算口径返回。`exclude_unknown` 与 `sort_by` 保留页面的未知分类开关和排序维度。页面完成加载且无可读结果时返回 `empty` 并保留范围和覆盖量状态。页面仍在加载或对象、图表状态无法核对时返回 `unrecognized`，读取中变更、权限不足和平台人工验证均会停止读取。平台要求人工验证时，会取消本次工具已发出且仍在途的原生画像请求。

```json
{"platform":"taobao_star","tab_id":"tab","account_id":"71301","asset_member_id":"9007199254741611","status":"results",
 "report":{"order_id":"9007199254741601","display_order_id":"9007199254741603","media":"DOUYIN","view":"order_crowd","media_filters":["bytedance"],
 "lookback_days":30,"scene_type":3,"target":"分析人群","comparison_target":"对比人群","exclude_unknown":true,"sort_by":"tgi",
 "coverage":{"status":"available","value":0,"note":null},"comparison_coverage":{"status":"suppressed","value":null,"note":"样本量不足"},
 "distributions":[{"tag_id":"37","label":"年龄","direction":"desc","status":"results",
 "rows":[{"bucket":"18–24岁","rate":0,"comparison_rate":0.25,"tgi":0}]}]}}
```

## 淘宝联盟生态伙伴效果报表

> 已移除的当前页入口：`taobao_affiliate_partner_read_current_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在项目管理的 Chrome 中打开淘宝联盟生态伙伴后台的「效果报表」，通过 `login` 以 `{"platform":"taobao_tmall","primary_platform":"taobao_affiliate_partner","platforms":["taobao_affiliate_partner"]}` 登记。`taobao_affiliate_partner_read_current_report` 的最小请求为 `{}`，可传 `tab_id`、`report_title` 和 `max_rows`。返回通用报表字段与当前可读的表格行。效果报表必须明确属于已登记账号。无法确认归属时为 `unrecognized`，与登记账号冲突时返回 `IDENTITY_MISMATCH`。后台 `/myunion.htm` 跳转到淘宝登录页时返回 `AUTH_EXPIRED`。实际子报表字段和统计周期待授权账号对账。 [淘宝联盟生态伙伴后台](https://pub.alimama.com/myunion.htm) · [联盟效果报表入口说明](https://open.thor.alimama.com/page_20220422_144912_432)

```json
{"platform":"taobao_affiliate_partner","tab_id":"tab","account_id":"生态伙伴账号","store_id":null,"report_title":"效果报表",
 "status":"results","columns":["日期","点击量","成交金额"],"rows":[["2026-10-02","0","￥128.00"]],"truncated":false,"pagination":null}
```

## 淘宝联盟商家中心账户明细

> 已移除的当前页入口：`taobao_affiliate_merchant_read_current_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

在已登记的淘宝联盟商家中心账户打开「账户明细」，调用 `taobao_affiliate_merchant_read_current_report`。最小明确请求为 `{"report_title":"账户明细"}`，也可传 `tab_id` 和 `max_rows`。表格按当前页读取「日期」「支出金额」「佣金支出」。两个金额列独立输出，保留页面显示的字符串，例如 `"￥0.00"`。统计周期和分页沿用上述输出。实际页面标题、列名、单位和统计归属待授权对账。官方说明将账户明细的支出金额按日结算。 [淘宝联盟账户明细说明](https://m.alimama.com/college_detail.htm?contentId=1174)

受控 Chrome 的单页响应示例

```json
{
  "platform":"taobao_affiliate_merchant","tab_id":"tab","account_id":"商家账户","store_id":"店铺",
  "report_title":"账户明细","status":"results","columns":["日期","支出金额","佣金支出"],
  "rows":[["2026-10-01","￥0.00","0元"]],"truncated":true,
  "pagination":{"page":1,"has_next":true},
  "period_text":"2026-10-01 至 2026-10-07","start_date":"2026-10-01","end_date":"2026-10-07"
}
```

页面明确显示暂无数据时，返回 `status: "empty"` 和 `rows: []`。能确认归属的周期仍随结果返回。

通用报表和下文的三个结构化结算明细共用报表归属校验。表格明确声明的账号或店铺与登记值冲突时，返回 `IDENTITY_MISMATCH`。

### 结构化日结算和结算订单

> 已移除的当前页入口：`taobao_affiliate_merchant_read_current_account_detail`、`taobao_affiliate_merchant_read_current_settled_orders`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_affiliate_merchant_read_current_account_detail` 读取「账户明细」，`taobao_affiliate_merchant_read_current_settled_orders` 读取「结算订单明细」。在商家中心打开对应报表，通过 `login` 以 `{"platform":"taobao_tmall","primary_platform":"taobao_affiliate_merchant","platforms":["taobao_affiliate_merchant"]}` 登记。两个工具的最小请求都是 `{}`。可传 `tab_id` 绑定已登记的标签，或传整数 `max_rows`（1 至 200，默认 50）限制本次返回的可识别行数。工具读取当前可见页，日期范围和页码在商家页面选择。阿里妈妈的公开示例展示了按日结算和按订单查看佣金。当前页面布局、列名与结算口径待授权账号核对。 [官方结算说明](https://m.alimama.com/college_detail.htm?contentId=1174) · [官方结算订单示例](https://img.alicdn.com/imgextra/i3/528241132/TB2gIeUaVXXXXakXpXXXXXXXXXX_!!528241132-2-matrixgapp.png)

结果包含固定 `platform`、字符串 `tab_id` 和 `account_id`，以及可空字符串 `store_id`、`report_title` 和 `period_text`。标题、加载状态和分页按同一报表归属核对。可归属的绝对周期提供 `start_date` 和 `end_date`，格式为 `YYYY-MM-DD`，未知时返回 `null`。`pagination` 按通用契约提供可空 `page` 和 `has_next`。`status` 可为 `results`、`empty` 或 `unrecognized`。`skipped_rows` 统计本次已读取但缺少可辨识字段或结算日超出明确报表周期的行。达到行数限制或页面存在未读取的列或行时，`truncated` 为 `true`。空态返回 `rows: []`。多个可见报表同时匹配时返回 `REPORT_REQUIRED`。

账户明细的行包含结算日 `settled_date`，以及可空的 `expense_fen`（支出金额）和 `commission_expense_fen`（佣金支出）。两个金额分别读取，可保留零和负数。订单明细的行包含结算日 `settled_date`、可空创建日 `order_created_date`、可空精确十进制文本 `order_id`（淘宝订单编号），以及可空的 `plan_name`、`item_name`。`trade_fen` 对应实际成交价格或金额，两列同时存在且值有冲突时返回 `null`。`commission_fen` 取佣金金额，`transaction_count` 取成交笔数，`commission_rate` 以小数表示页面佣金比例。日期仅接受页面完整的 `YYYY-MM-DD`。金额为安全整数分，无法精确换算到分、显示为近似值或缺失时为 `null`。同一订单号可对应多行，保持页面顺序。

日结算示例

```json
{
  "platform":"taobao_affiliate_merchant","tab_id":"tab","account_id":"商家账户","store_id":"店铺",
  "report_title":"账户明细","status":"results","period_text":"2026-10-01 至 2026-10-07",
  "start_date":"2026-10-01","end_date":"2026-10-07","skipped_rows":0,"truncated":false,
  "pagination":{"page":1,"has_next":true},
  "rows":[{"settled_date":"2026-10-01","expense_fen":123450,"commission_expense_fen":0}]
}
```

结算订单示例

```json
{
  "platform":"taobao_affiliate_merchant","tab_id":"tab","account_id":"商家账户","store_id":"店铺",
  "report_title":"结算订单明细","status":"results","period_text":"2026-10-01 至 2026-10-07",
  "start_date":"2026-10-01","end_date":"2026-10-07","skipped_rows":0,"truncated":true,
  "pagination":{"page":3,"has_next":false},
  "rows":[{"settled_date":"2026-10-04","order_created_date":"2026-09-24","order_id":"9007199254741001",
    "plan_name":"通用","item_name":"雨伞","trade_fen":2683,"commission_fen":52,
    "transaction_count":1,"commission_rate":0.0201}]
}
```

### 结构化维权退款订单

> 已移除的当前页入口：`taobao_affiliate_merchant_read_current_refund_orders`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

`taobao_affiliate_merchant_read_current_refund_orders` 读取商家中心的「维权退款订单明细」。最小请求 `{}`，可传 `tab_id` 和 `max_rows`（整数 1 至 200，默认 50）。沿用商家中心登录登记、当前页读取、报表归属、周期、分页、`skipped_rows`、`truncated` 和空态契约。外层报表区明确属于另一个已知联盟报表时，退款行及空态均视为无法识别。页面明确的绝对周期以结算日筛选返回行。 [官方维权退款说明](https://m.alimama.com/college_detail.htm?contentId=1174) · [官方历史报表示例](https://img.alicdn.com/imgextra/i2/528241132/TB2idSSaVXXXXbfXpXXXXXXXXXX_!!528241132-2-matrixgapp.png)

每行包含 `settled_date`（页面明确标为「结算时间」的完整日期 `YYYY-MM-DD`）、可空 `order_id`（淘宝订单编号，1 至 32 位正十进制字符串）、可空 `trade_fen`（成交金额）、可空 `returned_commission_fen`（退回佣金）和可空 `refund_status`（页面退款状态原文）。两个金额为整数分，保留零值和符号，缺失或无法精确换算到分时返回 `null`。订单编号可在多行重复，结果保留页面顺序。无法确认结算日，或订单号和两个金额同时缺失的行计入 `skipped_rows`。历史图可辨认订单号、金额和状态，日期列名称、筛选依据及佣金返还口径待授权账号核对。

```json
{
  "platform":"taobao_affiliate_merchant","tab_id":"tab","account_id":"商家账户","store_id":"店铺",
  "report_title":"维权退款订单明细","status":"results","period_text":"2026-10-01 至 2026-10-07",
  "start_date":"2026-10-01","end_date":"2026-10-07","skipped_rows":0,"truncated":false,
  "pagination":{"page":1,"has_next":false},
  "rows":[{"settled_date":"2026-10-05","order_id":"9007199254741001","trade_fen":109820,
    "returned_commission_fen":1081,"refund_status":"佣金已退"}]
}
```

## 淘宝直播中控台当前直播报表

> 已移除的当前页入口：`taobao_live_read_current_report`。这些入口及其旧示例不再可调用；本节其他业务接口仍保留。

使用已登录的淘宝直播中控台数据页 `/restful/index/live/data/`。将该标签切到前台后，通过 `login` 以 `{"platform":"taobao_tmall","primary_platform":"taobao_live","platforms":["taobao_live"]}` 登记。页面账号必须与页面内淘宝会话检查的认证账号一致。直播中控台和淘宝联盟各自登记。淘宝官方 HTTPS 登录页 `/member/login.jhtml` 的跳转目标为直播数据页时，返回 `AUTH_EXPIRED`。页面身份或会话不可核验时返回 `AUTH_UNVERIFIED`。

`taobao_live_read_current_report` 的最小请求为 `{}`，可传 `tab_id`、`report_title`、`max_rows`。当前适配范围是该数据页上可识别的「直播概览」表格。可见行、周期、分页、身份限制遵循通用契约。受控样本中读取商品名称、访客数和成交金额，实际页面版式、指标名、归因及账号权限待授权对账。 [淘宝直播数据页](https://liveplatform.taobao.com/restful/index/live/data/)

受控响应示例

```json
{
  "platform":"taobao_live","tab_id":"tab","account_id":"示例直播账号","store_id":"示例店铺",
  "report_title":"直播概览","status":"results","columns":["商品名称","访客数","成交金额"],
  "rows":[["直播商品","42","￥128.00"]],"truncated":true,"pagination":{"page":1,"has_next":false},
  "period_text":"2026-10-02","start_date":"2026-10-02","end_date":"2026-10-02"
}
```

可识别的空直播表返回 `status: "empty"`、`rows: []`。页面显示报表仍在加载、表格归属有歧义、布局无法解析，或可见数据行只含未识别指标时返回 `unrecognized`。表格明确声明的账号或店铺与登记值冲突时，返回 `IDENTITY_MISMATCH`。

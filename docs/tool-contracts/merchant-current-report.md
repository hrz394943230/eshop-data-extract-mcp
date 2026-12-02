# 多平台当前页报表

## 统一商家登录

平台接入与后续修改必须遵守[官方 SSO 认证规范](../authentication.md)。真实浏览器互通结果及当前适配器待办见其中的实测基线；以下状态枚举描述现有公开契约。

`merchant_group_login` 在同一个 Chrome 用户配置中打开官方入口，复用浏览器已有登录态与平台 SSO，分别核验并保存各后台会话。不会复制或改写跨域 Cookie，也不要求各后台账号或店铺相同。各平台的业务身份独立返回。平台要求首次授权、账号选择或安全验证时保留原标签，完成后重试。

```json
{"group":"douyin"}
```

抖音组包含 `douyin_shop`、`douyin_compass`、`douyin_qianchuan`，默认先登录抖店。淘宝天猫组使用 `group: "taobao_tmall"`，包含生意参谋 `sycm`、万相台 `wxt`、达摩盘 `dmp`、天猫品牌数据引擎 `taobao_databank`、淘宝直播 `taobao_live`、淘宝联盟商家 `taobao_affiliate_merchant` 与生态伙伴 `taobao_affiliate_partner`、淘宝星河 `taobao_star`。默认先登录生意参谋。`primary_platform` 可改为同组其他平台，例如 `wxt`；`platforms` 可只选择需要使用且有权限的后台。主登录平台始终包含在结果中。淘宝买家 `tb_login` 不参与联动。

第一次调用打开登录页并返回；用户扫码后，用同样参数再次调用即可继续建立关联平台会话。`tab_ids` 可回传上次输出或指定各平台现有标签，服务重启后也可继续；同一平台存在多个候选标签时需明确指定。页面必须属于同一普通浏览器环境，不采用自动化隔离上下文，也不自动选择其他账号。登录步骤不做跨平台账号或店铺匹配；只防止同一平台在一次核验期间切换身份。

```json
{"group":"taobao_tmall","primary_platform":"wxt","platforms":["wxt","dmp","sycm"]}
```

返回结构化 `group`、`success`、`status`、`message`、`platforms`、`pending_platforms`、`tab_ids`。所有所选平台通过核验时 `success: true`、`status: "ready"`；仅部分成功时为 `partial`，均未成功时为 `action_required`。`pending_platforms` 为主平台尚未就绪而还未尝试的后台。平台结果中的 `identity` 是各自已验证的账号与可用店铺/品牌信息；不会返回 Cookie、令牌或含凭据的跳转 URL。

```json
{"merchant_group_login":{"group":"douyin","success":true,"status":"ready","message":"所选平台均已就绪","platforms":[{"platform":"douyin_shop","tab_id":"shop-tab","status":"ready","identity":{"accountId":"101","storeId":"201"},"message":"会话已核验并登记"},{"platform":"douyin_compass","tab_id":"compass-tab","status":"ready","identity":{"accountId":"102","storeId":"202"},"message":"会话已核验并登记"},{"platform":"douyin_qianchuan","tab_id":"ads-tab","status":"ready","identity":{"accountId":"103"},"message":"会话已核验并登记"}],"pending_platforms":[],"tab_ids":{"douyin_shop":"shop-tab","douyin_compass":"compass-tab","douyin_qianchuan":"ads-tab"}}}
```

平台状态：`ready` 可用；`needs_login` 需要登录；`needs_verification` 需要人工验证；`permission_denied` 无权限；`needs_selection` 需要指定标签；`unverified` 当前页面身份无法核验，需完成账号选择或打开支持的后台页面；`error` 页面连接或读取失败。失败不阻止其他关联平台核验，也不会将未核验的平台标为成功。已有成功平台仍可单独使用。

关联页面访问结束后重新核验各成功平台，保存 SSO 可能更新的 Cookie。此工具负责会话建立，不会自动开户、购买服务、批准权限或保证所有账号永久免验证。真实跨平台免扫码能力依赖平台 SSO 和当前账号授权；自动化测试覆盖编排与会话登记，不代表已完成真实账号的一次扫码验收。

在项目管理的 Chrome 中登录目标后台，切到报表页面，再用 `browser_list_tabs` 查找对应的 `tab_id`。

生意参谋、天猫品牌数据引擎、淘宝直播中控台和淘宝联盟两类后台用页面内的淘宝会话检查核对当前账号。抖音罗盘活动大屏、商品榜单、经营首页和商品流量分析用平台会话接口核对当前店铺。飞鸽店铺数据及客服数据页用抖店飞鸽会话核对客服账号及店铺。千川素材分析使用广告账户会话核对当前广告账户及已绑定抖店。小红书蒲公英和灵犀用各自页面的会话接口核对当前账号及相应报表权限。拼多多商家后台和推广中心分别用各自的官网会话核对操作者及当前店铺。未核验身份时返回 `AUTH_UNVERIFIED`。

```json
{"platform":"sycm","tab_id":"浏览器标签 ID"}
```

将以上请求交给 `merchant_platform_login`。登录工具从指定标签识别当前账号并登记项目共用的本机会话文件。群组内各平台和各后台分别登记。会话就绪后，调用对应的报表工具。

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

登录工具的必填参数 `platform` 为对应工具名去掉 `_read_current_report` 后的部分。成功返回 `success`、`accountId`、`message` 和 `platforms`，浏览器凭据由本机 Cookie 管理器保存。两个入口均支持 `tab_id`，省略时使用唯一的候选页或当前聚焦页。

```json
{"merchant_platform_login":{"success":true,"accountId":"示例店","message":"已登记当前商家浏览器会话",
 "platforms":[{"platformId":"sycm","success":true,"accountId":"示例店","message":"就绪"}]}}
```

登录工具返回工具名下的内层 JSON。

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

## 验证范围

本地 Chrome 和 MCP 回归覆盖平台登记、当前表格、空表、跨平台拒绝、账号和店铺变更、过期会话重登拒绝、权限不足及人工验证。生意参谋和淘宝联盟商家中心覆盖完整的受控读取。上述后台仍需分别用授权账号验证实际页面的身份标识、报表布局和数据口径。天猫品牌数据引擎和淘宝联盟入口依据平台官网。 [天猫品牌数据引擎](https://databank.tmall.com/welcome) · [淘宝联盟](https://aff.alimama.com/)

## 小红书蒲公英内容广场

打开蒲公英「内容广场」，用 `merchant_platform_login` 登记 `{"platform":"xhs_pgy","tab_id":"浏览器标签 ID"}`。登记和取数各自通过工作台的请求客户端核对品牌或代理商账号及内容广场权限，沿用项目共用 Cookie 管理器。以下三个工具均可传 `tab_id`。共同返回 `platform`、`tab_id`、`account_id`、`brand_id`、`role` 和 `status`。`role` 为 `brand` 或 `agent`。`brand_id` 为当前品牌账号 ID，代理商当前账号无品牌归属时为 `null`。权限撤销返回 `PERMISSION_DENIED`，会话或账号改变时需在实际标签重新登记。 [蒲公英内容广场](https://pgy.xiaohongshu.com/microapp/creativity/inspire) · [官方内容广场组件](https://fe-static.xhscdn.com/formula-static/creativity-center/public/resource/js/index.947ee3f9.js)

`xhs_pgy_read_current_report` 的最小请求为 `{}`。支持 `tab_id`、`report_title` 和 `max_rows`。读取已加载的「笔记榜单」表格，返回通用报表字段和登记的 `brand_id`。工具核对报表的品牌归属。代理商未选品牌时，核对报表自身是否声明登记账号。归属无法确认时 `status` 为 `unrecognized`，明确冲突时返回 `IDENTITY_MISMATCH`。平台要求人工验证时返回 `PLATFORM_VERIFICATION`，用户在官网完成后可重新调用。

```json
{"platform":"xhs_pgy","tab_id":"tab","account_id":"900719925474099301","brand_id":"900719925474099301","store_id":null,"report_title":"笔记榜单","status":"results","columns":["笔记标题","点赞数"],"rows":[["保湿笔记","0"]],"truncated":false,"pagination":null}
```

### 蒲公英关键词热度

`xhs_pgy_get_keyword_heat` 的最小请求为 `{"keyword":"保湿"}`。`keyword` 为一个搜索词，`period_days` 可为 7、15、30、60 或 90，默认 90。结果回显 `keyword`、`period_days` 和 `timezone`。`totals` 返回搜索指数 `search_index`、关联曝光 `impressions`、阅读 `reads`、互动 `engagements`、笔记数 `notes`、作者数 `authors` 及点赞 `likes`、收藏 `favorites`、评论 `comments`、分享 `shares`、关注 `follows`。曝光、阅读和互动统计近 90 天发布且在所选周期内获得该词搜索曝光的笔记所产生的全站指标。`change_30d` 包含前六项的近 30 日平台变化值，汇总周期为 7 或 15 天时这些字段为 `null`。汇总周期和平台返回的日序列各自独立。 [平台全站数据抽屉](https://fe-static.xhscdn.com/formula-static/pgy-pc/public/resource/js/index~9.c5be5362.js)

`daily` 各项含平台统计日 `date` 和前六项指标。`available_date` 为日序列中最晚的统计日，日序列没有可核对日期时为 `null`。指标用文本保留零值、近似单位和长数字，缺值为 `null`。`daily_status` 为 `results`、`empty`、`unavailable` 或 `permission_denied`。有汇总数据时可单独返回汇总，并标明日序列状态。平台将关键词归入其他品牌商业隐私范围时返回 `PERMISSION_DENIED`。查询期间会话失效、关键词归属变化和账号错配直接返回相应错误。汇总和日序列均明确无值时，`status` 为 `empty`。

```json
{"platform":"xhs_pgy","tab_id":"tab","account_id":"900719925474099301","brand_id":"900719925474099301","role":"brand","status":"results","keyword":"保湿","period_days":90,"available_date":"2026-11-26","timezone":"Asia/Shanghai","totals":{"search_index":"0","impressions":"9007199254740993","reads":"0","engagements":"1.2万","notes":"7","authors":"3","likes":"1","favorites":"2","comments":"0","shares":"1","follows":"0"},"change_30d":{"search_index":"-1","impressions":"15.5","reads":"0","engagements":"1","notes":"2","authors":null},"daily_status":"results","daily":[{"date":"2026-11-26","search_index":"0","impressions":null,"reads":"17","engagements":null,"notes":null,"authors":null}]}
```

### 蒲公英笔记榜

`xhs_pgy_list_notes` 的最小请求为 `{}`。支持可选的 `keyword`、榜型 `board`、排序 `sort`、周期 `period`、类目 `category` 和从 1 开始的 `page`。榜型、排序和周期编码以当次 `boards`、`sorts` 和 `periods` 为准，各选项含 `code` 与 `label`。省略榜型、排序或周期时采用目录中首个可用选项。`category` 使用当前榜型的 `categories` 中返回的 `field` 和 `code`，`field` 支持 `noteContentCategory`、`spuIndustry` 和 `eCommerceIndustry`，用 `parent_code` 表示上级。榜型不支持的组合返回 `REPORT_FILTER_INVALID`。未查询某类目树或该目录权限受限时，其他可用筛选和榜单仍可读取。结果回显 `keyword`、`board`、`sort`、`period` 和 `category`。 [官方内容广场筛选和翻页](https://fe-static.xhscdn.com/formula-static/creativity-center/public/resource/js/index.947ee3f9.js)

`pagination` 包括 `page`、固定为 34 的 `page_size`、平台总数 `total`、本页覆盖情况 `coverage`、是否下一页 `has_next` 和可用于续页的 `next_page`。总数缺失时为 `null`，`coverage` 为 `unknown`。总数已知时，行数与该页应有条数一致为 `complete`，少于应有条数为 `partial`，超出则返回 `PAGE_READ_FAILED`。平台无法确认下一页时，`has_next` 为 `false`，`next_page` 为 `null`。`rows` 每行含 `rank`、`note_id`、`title`、`note_url`、`note_type`、`author_name`、`follower_count`、`metrics` 和 `masked_metrics`。`rank` 结合页码和返回顺序计算，`note_type` 为 `image`、`video` 或 `null`。缺少可核对信息时相应字段为 `null`。空榜返回 `status: "empty"` 和 `rows: []`。

```json
{"platform":"xhs_pgy","tab_id":"tab","account_id":"900719925474099301","brand_id":"900719925474099301","role":"brand","status":"results","keyword":"","board":"1","sort":"premium_engage_num","period":"30","category":null,"boards":[{"code":"1","label":"站内热门"}],"sorts":[{"code":"premium_engage_num","label":"高互动"}],"periods":[{"code":"30","label":"近30日"}],"categories":[{"field":"noteContentCategory","code":"skin#42","label":"面霜","parent_code":"skin"}],"pagination":{"page":1,"page_size":34,"total":35,"coverage":"partial","has_next":true,"next_page":2},"rows":[{"rank":1,"note_id":"672db98a1234aa110022bb33","title":"保湿笔记","note_url":"https://www.xiaohongshu.com/explore/672db98a1234aa110022bb33","note_type":"image","author_name":null,"follower_count":"9007199254740993","metrics":{"impressions":null,"reads":"0","likes":"1.2万","favorites":null,"comments":null,"shares":null,"follows":null},"masked_metrics":["comments"]}]}
```

### 蒲公英单篇笔记互动

`xhs_pgy_get_note_interactions` 的最小请求为 `{"note_id":"672db98a1234aa110022bb33"}`，可使用笔记榜返回的编号。返回 `note_id`、`title`、`note_url`、`metrics` 和 `masked_metrics`。榜单和单篇详情共用互动字段定义。`metrics` 含曝光 `impressions`、阅读 `reads`、点赞 `likes`、收藏 `favorites`、评论 `comments`、分享 `shares` 及关注 `follows`。指标用文本表示，保留零值，缺失或被平台遮蔽时为 `null`。`masked_metrics` 列出平台明确遮蔽的指标。没有可读指标时状态为 `empty`。`note_url` 只保留可核对的正式笔记地址。单篇笔记归属错配返回 `IDENTITY_MISMATCH`。 [平台笔记详情抽屉](https://fe-static.xhscdn.com/formula-static/pgy-pc/public/resource/js/index~3.833ec917.js)

```json
{"platform":"xhs_pgy","tab_id":"tab","account_id":"900719925474099301","brand_id":"900719925474099301","role":"brand","status":"results","note_id":"672db98a1234aa110022bb33","title":"保湿笔记","note_url":"https://www.xiaohongshu.com/explore/672db98a1234aa110022bb33","metrics":{"impressions":"9007199254740993","reads":"0","likes":"7","favorites":null,"comments":"2","shares":"3","follows":"0"},"masked_metrics":["favorites"]}
```

## 京准通首页账号和投放花费

在项目管理的 Chrome 中打开京准通首页并登录广告账号，再用 `merchant_platform_login` 传入 `{"platform":"jd_jzt"}` 登记，可用 `tab_id` 指定标签。工具核对登录信息和账户卡中的广告账号，再从账户卡读取所属主账号。在报表读取前后核对两个账号及会话。切换账号或所属主账号后，在对应标签重新登记。 [京准通首页](https://jzt.jd.com/home/) · [账号及花费字段](https://jzt.jd.com/home/assets/js/index-2090a7fd.js)

`jd_jzt_get_account_context` 的最小请求为 `{}`，可传 `tab_id` 选择已登记的首页、快车、全站营销或站外广告报表标签。返回 `platform`、`tab_id`、`account_id` 和 `master_account_id`。两个账号均为平台的账号标识字符串。

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master"}
```

`jd_jzt_get_spend_overview` 的最小请求为 `{}`。可以传 `tab_id`、`period` 或一对 `start_date` 与 `end_date`。`period` 默认 `today`，也可选 `yesterday`、`last_7_complete_days` 或 `last_15_complete_days`。两个多日预设都以昨天结束。自定义日期按北京时间，最早为当天往前 730 天，最长包含 92 个自然日。包含当天时请求截至查询时刻，此前的日期截至 `23:59:59`。`requested_through` 是带时区偏移的请求结束时间。 [首页日期控件与花费查询](https://jzt.jd.com/home/assets/js/MergeOverview-dddaddf4.js)

花费工具返回相同的账号字段以及 `start_date`、`end_date`、`requested_through`、`timezone`、`currency`、`status`、`total_spend` 和 `product_spend`。首页总花费采用平台原值。`product_spend` 包含快车 `kuaiche`、全站营销 `whole_site_marketing` 和站外广告 `offsite_ads`。金额单位为元，以十进制文本保留精度和零值，缺失时返回 `null`。任一金额可用时 `status` 为 `results`，均无可用金额时为 `empty`。财务记账以京准通账户中心的消费记录为准。 [首页花费口径](https://jzt.jd.com/home/assets/js/MergeOverview-dddaddf4.js)

以 JSON 数字返回的金额和长数字账号标识使用 Chrome 114 起提供的 JSON 原文读取能力保留精度。 [V8 发布说明](https://v8.dev/blog/holiday-season-2023#new-javascript-features) · [版本支持](https://github.com/mdn/browser-compat-data/blob/main/javascript/builtins/JSON.json)

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","start_date":"2026-11-30","end_date":"2026-11-30","requested_through":"2026-11-30T12:15:16+08:00","timezone":"Asia/Shanghai","currency":"CNY","status":"results","total_spend":"199.50","product_spend":{"kuaiche":"0","whole_site_marketing":"99.50","offsite_ads":null}}
```

### 京准通消费记录

在京准通「账户中心 → 财务记录 → 消费记录」选好产品线、资金类型、账号和日期，再用 `merchant_platform_login` 登记 `jd_jzt`。`jd_jzt_list_consumption_records` 的最小请求为 `{}`。可传 `tab_id` 选标签，`page` 接受 1 至 10000，`page_size` 接受 1 至 100，省略时沿用当前页。两个参数只影响本次读取。页面只允许翻阅前 10000 条记录。工具在同一已登记标签内使用当前页面的筛选和原生只读请求，检查归属、筛选回显、请求路径 Cookie 及读取期间的身份变化。 [京准通财务记录](https://jzt.jd.com/account/#/financialRecord) · [消费记录组件](https://jzt.jd.com/account/assets/js/consumeRecord-2d57833c.chunk.js) · [请求映射](https://jzt.jd.com/account/assets/js/common-5819e462.chunk.js)

本工具支持使用人民币结算的国内京准通标准页面，覆盖广告推广和消息营销。资金类型取当前页面允许选择的现金、红包或返佣返货金。起止日期以北京时间为准。交易日期适用于消费列表，记账时间由页面在商户现金或返佣返货金视图提供。商户汇总、全部可见投放账号和选定投放账号按页面原有范围查询。页面用特定钱包筛选时，工具保留钱包筛选并将 `summary` 返回 `null`，因为页面汇总接口的参数没有钱包范围。 [交易日期、记账时间与对账指引](https://helpcenter.jd.com/vender/issue/1000-47785.html)

| 字段 | 含义 |
| --- | --- |
| `platform`、`tab_id`、`account_id`、`master_account_id` | 京准通、所选标签、当前登录账号和所属主账号标识，均为字符串。 |
| `product_line`、`fund_type` | `advertising` 为广告推广，`messaging` 为消息营销。资金类型为 `cash`、`red_packet` 或 `commission`，分别对应现金、红包及返佣返货金。 |
| `account_scope`、`selected_account_ids`、`selected_wallet_ids` | `merchant` 为商户汇总，`all_visible_accounts` 为全部可见投放账号，`selected_accounts` 为界面筛选的一部分投放账号。两种显式选择以字符串数组返回。 |
| `start_date`、`end_date`、`date_basis`、`timezone`、`currency` | `YYYY-MM-DD` 日期区间。`transaction` 为交易日期，`booked` 为记账时间。时区为 `Asia/Shanghai`，币种为 `CNY`。 |
| `transaction_type_codes`、`invoice_type_code` | 页面选中的交易类型原码字符串数组，开票方式为原始整数或 `null`。 |
| `record_details_available` | 布尔值，表示当前非商户汇总视图有「查看详情」入口，可以继续用原始流水编号读该页详情。 |
| `page`、`page_size`、`total_rows`、`pageable_rows`、`has_next`、`status` | 核对列表分页回显。`total_rows` 保留平台总条数，`pageable_rows` 对应该页面可翻阅的条数，上限为 10000，`has_next` 按此范围计算。`results` 表示有可读流水，`empty` 表示当前页明确为空。 |
| `summary` | 平台按筛选统计的 `spend` 对应消费金额合计，`promotion_spend` 和 `brand_contract_spend` 对应推广费及品牌合约消费，`promotion_charge` 和 `promotion_refund` 对应推广费明细中的消费及返款金额。后四项在消息营销时为 `null`。汇总独立于当前分页，缺少可读金额时对应字段为 `null`。 |
| `rows` | 每行含 `record_id` 流水单号、`advertiser_name` 投放账户昵称、`advertiser_user_id` 投放账户 ID、`transaction_date` 交易日期、`booked_at_text` 平台记账时间原值，及 `transaction_type`、`spend`、`balance`、`payment_method`、`invoice_type`、`remark`、`wallet_id`、`wallet_name`。流水单号、账号 ID 和钱包 ID 为字符串。当前列隐藏、凭据脱敏或平台缺值时，对应可空字段为 `null`。广告推广的返佣返货金页含负支出时，对应分页显示备注。 |

金额以元为单位，返回十进制字符串，保留零值、负号和原始精度。记账余额是否展示取决于资金类型和账号范围。超出可翻页上限时返回 `REPORT_FILTER_INVALID`。筛选、分页回显或指定钱包后的行归属无法核对时返回 `PAGE_READ_FAILED`。报表账号或钱包与已选范围冲突时返回 `IDENTITY_MISMATCH`。平台要求人工验证时返回 `PLATFORM_VERIFICATION` 并停止。授权账号需核对账期、各资金的开票方式、主账号及子账号范围，以及零金额、退款冲销和缺少记账时间的实际表现。

受控结果示例使用请求 `{"page":2,"page_size":1}`。

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"test_account","master_account_id":"test_account","account_scope":"merchant","selected_account_ids":[],"selected_wallet_ids":[],"product_line":"advertising","fund_type":"cash","start_date":"2026-11-01","end_date":"2026-11-30","date_basis":"transaction","timezone":"Asia/Shanghai","currency":"CNY","transaction_type_codes":["111"],"invoice_type_code":0,"record_details_available":false,"page":2,"page_size":1,"total_rows":3,"pageable_rows":3,"has_next":true,"status":"results","summary":{"spend":"231.12","promotion_spend":"0","brand_contract_spend":"23.40","promotion_charge":"42.50","promotion_refund":"-2.38"},"rows":[{"record_id":"90071992547409931","advertiser_name":null,"advertiser_user_id":null,"transaction_date":"2026-11-29","booked_at_text":"2026-11-30 23:58:00","transaction_type":"快车扣费","spend":"0.1200","balance":"-123","payment_method":null,"invoice_type":"主账号开票","remark":null,"wallet_id":null,"wallet_name":null}]}
```

当前页确认为空时，返回 `status: "empty"` 和 `rows: []`，并保留平台给出的总条数、分页及可读的筛选合计。`has_next` 取平台分页覆盖，当前页为空时也可能存在后续页。

### 京准通消费流水详情

`jd_jzt_get_consumption_record_detail` 的最小请求为 `{"record_id":"90071992547409931"}`。`record_id` 取自同一财务页的消费记录，按字符串原样传入。`tab_id` 可选。`record_page` 和 `record_page_size` 指流水所在的外层列表分页，范围与消费记录工具相同，省略时沿用当前页面。按消费记录工具的分页参数取得流水后，可把同一组值传给详情工具。详情 `page` 为可选正整数，默认 1，每页 10 条。消息营销直接展示该流水的一条订单明细，只支持详情第 1 页。 [消费详情组件](https://jzt.jd.com/account/assets/js/consumeRecord-2d57833c.chunk.js) · [详情请求映射](https://jzt.jd.com/account/assets/js/main-941df5ee.js)

工具使用已登记的当前标签，沿用外层列表的产品线、账号、资金、交易日期和其他筛选。先核对该页有「查看详情」入口，再在实时返回的列表定位唯一流水。广告推广从这条流水取得投放账号、交易类型和北京时间交易日，复核登记的 Cookie、详情路径账号和页面筛选后，再读取当前资金类型的计费明细。消息营销保留原生详情直接展示的订单行。两个路径均保留流水、业务和订单编号的原始精度，金额以元返回十进制字符串。页面和筛选维持当前状态。

| 字段 | 含义 |
| --- | --- |
| 会话和筛选 | `platform`、`tab_id`、`account_id`、`master_account_id`、`product_line`、`fund_type`、`account_scope`、`selected_account_ids`、`selected_wallet_ids`、`start_date`、`end_date`、`date_basis`、`timezone`、`currency`、`transaction_type_codes`、`invoice_type_code` 沿用消费记录的字段和类型。 |
| `record_page`、`record_page_size` | 核验流水时使用的外层列表页码及页大小。 |
| `record` | 流水卡片含原始 `record_id`、投放账户昵称 `advertiser_name`、`transaction_type`、北京时间 `transaction_date`、`amount`、`payment_method`、详情标题为媒体账户的 `media_account`、`wallet_id` 和 `wallet_name`。除流水号和交易日期外均可为 `null`。 |
| `page`、`page_size`、`total_rows`、`has_next`、`status` | 详情分页，`page_size` 为 10。`empty` 表示选定详情页无记录，`results` 表示有明细。 |
| `rows` | 明细各有 `entry_id` 序号、`amount`、`reference_id`、`reference_type` 和 `remark`，缺值为 `null`。广告按页面优先展示单元 `ad_group`，否则展示计划 `campaign`。消息营销为 `message_order`。 |

商户汇总或当前页面无详情入口返回 `PERMISSION_DENIED`。外层页没有该流水号返回 `REPORT_FILTER_INVALID`，同号多行、无法核对来源字段或错误分页返回 `PAGE_READ_FAILED`。当前筛选变化时停止读取。平台要求人工验证时返回 `PLATFORM_VERIFICATION`。权限、详情分页缺值、退款行、业务及订单编号的实际生产格式由授权账号验收。

受控结果示例

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"advertiser","master_account_id":"merchant","product_line":"advertising","fund_type":"cash","account_scope":"all_visible_accounts","selected_account_ids":[],"selected_wallet_ids":[],"start_date":"2026-11-01","end_date":"2026-11-30","date_basis":"transaction","timezone":"Asia/Shanghai","currency":"CNY","transaction_type_codes":["111"],"invoice_type_code":0,"record_page":1,"record_page_size":10,"record":{"record_id":"90071992547409931","advertiser_name":"投放子账号","transaction_type":"快车扣费","transaction_date":"2026-11-29","amount":"0.1200","payment_method":"现金","media_account":null,"wallet_id":null,"wallet_name":null},"page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","rows":[{"entry_id":"90071992547409944","amount":"0.1200","reference_id":"90071992547409941","reference_type":"ad_group","remark":null}]}
```

空页保留已核验的 `record` 和分页，返回 `status: "empty"` 与 `rows: []`。

### 京准通快车账户报表

在京准通「报表中心 → 快车 → 账户报表」打开对应维度，登录并通过 `merchant_platform_login` 登记 `jd_jzt`。五个工具的最小请求均为 `{}`，可用 `tab_id` 指定标签。每次读取前后核对当前广告账号及其所属主账号，并沿用页面选中的账号范围、日期、归因、过滤、列配置和排序。 [报表中心](https://jzt.jd.com/report/index.html#/rtb/basic/account) · [快车报表路由](https://jzt.jd.com/report/assets/js/index-e6bd9af54a3604b53e0c.js) · [报表组件和请求](https://jzt.jd.com/report/assets/js/9706-e9bfbee108dc36ac99bc.js) · [报表接口映射](https://jzt.jd.com/report/assets/js/6777-0946cd018ad168aba705.js)

| 工具 | 当前平台页 | `dimension` |
|---|---|---|
| `jd_jzt_read_kuaiche_account_report` | 账户 | `account` |
| `jd_jzt_read_kuaiche_plan_report` | 推广计划 | `plan` |
| `jd_jzt_read_kuaiche_unit_report` | 推广单元 | `unit` |
| `jd_jzt_read_kuaiche_creative_report` | 创意 | `creative` |
| `jd_jzt_read_kuaiche_keyword_report` | 关键词 | `keyword` |

`page` 和 `page_size` 默认沿用当前页面，也可分别传入 1–1000000 和 1–100。工具按当前条件请求指定页，实际可读范围受平台报表的分页上限约束。`total_rows` 采用平台的分页总量，`has_next` 表示是否还有下一页。平台未提供总量时这两个字段为 `null`。无行时 `status` 为 `empty`，有行时为 `results`。`totals` 是平台汇总，关键词报表的智能匹配小计单独返回 `keyword_smart_total`，缺失时为 `null`。

所有报表返回账号字段、`dimension`、`product_line`、`start_date`、`end_date`、`timezone`、`currency`、`is_daily`、`selected_account_user_ids`、`attribution_window_days`、`attribution_caliber`、`gift_flag`、`order_status_category`、`filters`、`sort`，以及分页、汇总和 `rows`。`selected_account_user_ids` 是平台所选账户的用户编号，为空时使用平台页面默认范围。`attribution_caliber` 的 `0` 表示按点击，`1` 表示按下单。`gift_flag`、`order_status_category` 和 `filters` 保留平台的空字符串筛选值，单个值或数组中的数字编码以文本表示。`filters` 可包含计划、单元、创意及创意类型、营销场景、SKU、关键词匹配方式和词类等筛选。`sort` 为当前列及方向，未应用时为 `null`。

行字段包括平台日期标签 `date`，计划的 `plan_id` 与 `plan_name`，单元的 `unit_id` 与 `unit_name`，以及创意的 `creative_id` 与 `creative_name`。创意类型按平台原始编码返回 `creative_type`、`creative_type_experiment` 和 `ad_creative_type`。关键词返回原文 `keyword`、匹配方式编码 `keyword_match_type` 和词类编码 `keyword_word_type`。字段缺失时为 `null`。

每行的 `metrics`、非空 `totals` 和非空 `keyword_smart_total` 使用同一组指标字段。单元和创意在平台按定向方式拆分时，`metrics` 采用平台汇总，`delivery_metrics` 返回已提供的 `total`（汇总）、`audience`（人群）、`keyword`（关键词）和 `product`（商品），其他行的 `delivery_metrics` 为 `null`。金额以元、订单以平台订单行统计。指标保留平台原始数值，比例沿用接口原值，所有数值用十进制文本返回，保留长数字和零。页面未选或平台未返回的指标为 `null`。报表费用用于分析投放效果，财务记账以「我的账户」为准。 [京准通指标字段和费用口径](https://opendoc.jd.com/ads_api/jzt/api/word/report/metrics.html)

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","dimension":"plan","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"1","filters":{"campaignIds":["10001"]},"sort":"cost|desc","page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","totals":null,"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":"10001","plan_name":"搜索计划","unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"creative_type":null,"creative_type_experiment":null,"ad_creative_type":null,"keyword":null,"keyword_match_type":null,"keyword_word_type":null,"delivery_metrics":null,"metrics":{"impressions":"900","clicks":"12","cost":"9.30","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":"0","order_amount":"0","direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null}}]}
```

其他快车维度的空表响应保留各自的分组、日期和分页。

```json
{
  "jd_jzt_read_kuaiche_account_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","dimension":"account","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"1","filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]},
  "jd_jzt_read_kuaiche_unit_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","dimension":"unit","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"1","filters":{"campaignIds":["10001"]},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]},
  "jd_jzt_read_kuaiche_creative_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","dimension":"creative","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"1","filters":{"campaignIds":["10001"]},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]},
  "jd_jzt_read_kuaiche_keyword_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example_advertiser","master_account_id":"jd_example_master","dimension":"keyword","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"1","filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]}
}
```

受控 Chrome 读取的非空示例

```json
{
  "jd_jzt_read_kuaiche_account_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"account","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":[],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"filters":["clicks|gt|3","cost|lt|300"]},"sort":"cost|desc","page":1,"page_size":10,"total_rows":12,"has_next":true,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":null,"plan_name":null,"unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"creative_type":null,"creative_type_experiment":null,"ad_creative_type":null,"keyword":null,"keyword_match_type":null,"keyword_word_type":null,"metrics":{"impressions":"90071992547409931","clicks":"0","cost":"9007199254740990.12","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":"2","order_amount":"12300000","direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"delivery_metrics":null}]},
  "jd_jzt_read_kuaiche_creative_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"creative","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"creativeTypes":["2"],"filters":["clicks|gt|3","cost|lt|300"],"deliveryType":"0"},"sort":"cost|desc","page":2,"page_size":10,"total_rows":12,"has_next":false,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":"双十二快车","unit_id":null,"unit_name":null,"creative_id":"40","creative_name":"创意A","creative_type":"3","creative_type_experiment":"20","ad_creative_type":"11","keyword":null,"keyword_match_type":null,"keyword_word_type":null,"metrics":{"impressions":null,"clicks":"2","cost":"9007199254740992.55","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"delivery_metrics":{"total":{"impressions":null,"clicks":"2","cost":"9007199254740992.55","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"audience":{"impressions":null,"clicks":null,"cost":"0","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"product":{"impressions":null,"clicks":null,"cost":"9.005","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null}}}]},
  "jd_jzt_read_kuaiche_keyword_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"keyword","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"filters":["clicks|gt|3","cost|lt|300"],"targetingType":"1","wordTypes":["1","32"]},"sort":"cost|desc","page":2,"page_size":10,"total_rows":12,"has_next":false,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"keyword_smart_total":{"impressions":null,"clicks":null,"cost":"0","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"rows":[{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":"双十二快车","unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"creative_type":null,"creative_type_experiment":null,"ad_creative_type":null,"keyword":"面霜","keyword_match_type":"1","keyword_word_type":"32","metrics":{"impressions":"90071992547409931","clicks":"0","cost":"9007199254740990.12","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":"2","order_amount":"12300000","direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"delivery_metrics":null},{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":null,"unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"creative_type":null,"creative_type_experiment":null,"ad_creative_type":null,"keyword":"面霜","keyword_match_type":"1","keyword_word_type":"1","metrics":{"impressions":null,"clicks":null,"cost":"0","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"delivery_metrics":null}]},
  "jd_jzt_read_kuaiche_unit_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"unit","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"filters":["clicks|gt|3","cost|lt|300"],"deliveryType":"0"},"sort":"cost|desc","page":2,"page_size":10,"total_rows":12,"has_next":false,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":"双十二快车","unit_id":"20","unit_name":"单元A","creative_id":null,"creative_name":null,"creative_type":null,"creative_type_experiment":null,"ad_creative_type":null,"keyword":null,"keyword_match_type":null,"keyword_word_type":null,"metrics":{"impressions":null,"clicks":"2","cost":"9007199254740992.55","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"delivery_metrics":{"total":{"impressions":null,"clicks":"2","cost":"9007199254740992.55","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"audience":{"impressions":null,"clicks":null,"cost":"0","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null},"product":{"impressions":null,"clicks":null,"cost":"9.005","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null}}}]}
}
```

### 京准通快车人群、商品定向和流量包报表

在京准通「快车 → 账户报表」打开目标维度，通过 `merchant_platform_login` 登记 `jd_jzt`。三个工具的最小请求均为 `{}`。可传 `tab_id` 选择标签，可用 `page`（1–1000000）和 `page_size`（1–100）覆盖页面分页。三个维度支持 Vue 2 报表页面，平台切换到 Vue 3 时返回 `PAGE_UNSUPPORTED`。 [京准通页面路由](https://jzt.jd.com/report/assets/js/1509-06d9643355813466866e.js) · [快车组件和字段](https://jzt.jd.com/report/assets/js/9251-aad032ac5c69e92590e1.js) · [页面请求映射](https://jzt.jd.com/report/assets/js/4567-2559c7922cc2ce17d96e.js)

| 工具 | `dimension` | 页面筛选与专用行字段 |
|---|---|---|
| `jd_jzt_read_kuaiche_crowd_report` | `crowd` | 回显计划、单元和页面可用条件。每行返回 `crowd_id` 和 `crowd_name`。 |
| `jd_jzt_read_kuaiche_product_targeting_report` | `product_targeting` | `filters.matchingType` 为页面定向类型编码，空字符串表示全部。每行有 `targeting_type`、`sku_id`、`sku_name`、`category_id`、`category_name`、`brand_name`、`price_grade`、`target_shop_id` 和 `target_shop_name`，字段随定向类型及平台返回而变化。 |
| `jd_jzt_read_kuaiche_traffic_package_report` | `traffic_package` | `filters.packageIds` 返回选定流量包编号数组，空字符串表示全部。每行返回 `package_id` 和 `package_name`。 |

返回范围及数值口径沿用快车账户报表。顶层包括 `platform`、`tab_id`、`account_id`、`master_account_id`、`dimension`、`product_line`、`start_date`、`end_date`、`timezone`、`currency`、`is_daily`、`selected_account_user_ids`、`attribution_window_days`、`attribution_caliber`、`gift_flag`、`order_status_category`、`filters`、`sort`、`page`、`page_size`、`total_rows`、`has_next`、`status`、`totals`、`keyword_smart_total` 和 `rows`。三个维度的 `keyword_smart_total` 为 `null`。每行包括 `date`、`plan_id`、`plan_name`、`unit_id`、`unit_name`、`marketing_objective`、`metrics`、`delivery_metrics` 和表中对应的专用字段。编号和编码保留为文本，未返回的专用字段为 `null`。流量包范围由快车网页当前账号权限和可选资源位决定。 [商品定向的官方字段](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/common/delivery.html) · [快车流量包页面组件](https://jzt.jd.com/report/assets/js/rtb-posPackage-ad090ea106834301c1f2.js)

明细与汇总使用对应维度的同一指标结构。三个维度在基础指标外还有预售订单行和金额 `presale_order_line_count`、`presale_order_amount`，直接与间接加购 `direct_cart_count`、`indirect_cart_count`，加购率和成本 `cart_rate`、`average_cart_cost`，订单行成本 `average_order_line_cost`，以及首贷用户数和成本 `first_loan_user_count`、`average_first_loan_cost`。人群和流量包还包括 `valid_video_view_count`、`b_buy_concentration`、`b_buy_lead_count`、`b_buy_order_amount` 和 `b_buy_order_line_count`。流量包另有 `ad_visitor_count`、`new_ordering_customer_count`、`new_customer_order_line_count`、`new_customer_order_amount`、`new_customer_order_line_share`、`converted_user_count` 和 `average_converted_user_cost`。权限和所选列决定哪些指标可读。未选或平台未提供的值为 `null`，数值以十进制文本返回，金额以元表示，比例沿用平台原值。 [京准通指标口径](https://opendoc.jd.com/ads_api/jzt/api/word/report/metrics.html) · [页面指标组](https://jzt.jd.com/report/assets/js/9251-aad032ac5c69e92590e1.js)

```json
{
  "platform": "jd_jzt", "tab_id": "tab", "account_id": "jd_example", "master_account_id": "jd_example_master",
  "dimension": "traffic_package", "product_line": "kuaiche", "timezone": "Asia/Shanghai", "currency": "CNY",
  "start_date": "2026-11-23", "end_date": "2026-11-29", "is_daily": true, "selected_account_user_ids": ["10001"],
  "attribution_window_days": 15, "attribution_caliber": 0, "gift_flag": "0", "order_status_category": "1",
  "filters": {"packageIds": ["9584"]}, "sort": "cost|desc", "page": 1, "page_size": 10, "total_rows": 1,
  "has_next": false, "status": "results", "totals": null, "keyword_smart_total": null,
  "rows": [{
    "date": "2026-11-29", "plan_id": "10001", "plan_name": "快车计划", "unit_id": "10002", "unit_name": "推广单元",
    "marketing_objective": "拉新", "package_id": "9584", "package_name": "黄金展位", "delivery_metrics": null,
    "metrics": {
      "impressions": "900", "clicks": "12", "cost": "9.30", "click_rate": null, "average_click_cost": null,
      "cost_per_thousand_impressions": null, "order_line_count": "2", "order_amount": "68.90",
      "direct_order_line_count": null, "direct_order_amount": null, "indirect_order_line_count": null,
      "indirect_order_amount": null, "cart_count": null, "order_conversion_rate": null, "order_roi": null,
      "presale_order_line_count": "0", "presale_order_amount": "0", "direct_cart_count": null, "indirect_cart_count": null,
      "cart_rate": null, "average_cart_cost": null, "average_order_line_cost": null,
      "first_loan_user_count": null, "average_first_loan_cost": null, "valid_video_view_count": null,
      "b_buy_concentration": null, "b_buy_lead_count": null, "b_buy_order_amount": null, "b_buy_order_line_count": null,
      "ad_visitor_count": "10", "new_ordering_customer_count": "1", "new_customer_order_line_count": "1",
      "new_customer_order_amount": "35.50", "new_customer_order_line_share": null, "converted_user_count": null,
      "average_converted_user_cost": null
    }
  }]
}
```

人群和商品定向按各自视图返回空表时的出参。

```json
{
  "jd_jzt_read_kuaiche_crowd_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","dimension":"crowd","product_line":"kuaiche","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"selected_account_user_ids":["10001"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"0","order_status_category":"1","filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]},
  "jd_jzt_read_kuaiche_product_targeting_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","dimension":"product_targeting","product_line":"kuaiche","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"selected_account_user_ids":["10001"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"0","order_status_category":"1","filters":{"matchingType":""},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","totals":null,"keyword_smart_total":null,"rows":[]}
}
```

受控 Chrome 读取的非空示例

```json
{
  "jd_jzt_read_kuaiche_crowd_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"crowd","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"filters":["clicks|gt|3","cost|lt|300"]},"sort":"cost|desc","page":2,"page_size":10,"total_rows":12,"has_next":false,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null,"presale_order_line_count":null,"presale_order_amount":"9007199254740999.45","direct_cart_count":null,"indirect_cart_count":null,"average_order_line_cost":null,"cart_rate":null,"average_cart_cost":null,"first_loan_user_count":null,"average_first_loan_cost":null,"valid_video_view_count":"0","b_buy_concentration":null,"b_buy_lead_count":null,"b_buy_order_amount":"9007199254740991.99","b_buy_order_line_count":null},"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":"双十二快车","unit_id":"20","unit_name":"单元A","marketing_objective":"拉新","crowd_id":"900719925474099351","crowd_name":"复购人群","metrics":{"impressions":"90071992547409931","clicks":"0","cost":"9007199254740990.12","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":"2","order_amount":"12300000","direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null,"presale_order_line_count":null,"presale_order_amount":"9007199254740999.45","direct_cart_count":null,"indirect_cart_count":null,"average_order_line_cost":null,"cart_rate":null,"average_cart_cost":null,"first_loan_user_count":null,"average_first_loan_cost":null,"valid_video_view_count":"0","b_buy_concentration":null,"b_buy_lead_count":null,"b_buy_order_amount":"9007199254740991.99","b_buy_order_line_count":null},"delivery_metrics":null}]},
  "jd_jzt_read_kuaiche_product_targeting_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_kuaiche","master_account_id":"jd_fixture_kuaiche_master","dimension":"product_targeting","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":true,"selected_account_user_ids":["90071992547409931"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":["1","2"],"filters":{"campaignIds":["90071992547409931"],"filters":["clicks|gt|3","cost|lt|300"],"matchingType":"3"},"sort":"cost|desc","page":1,"page_size":10,"total_rows":12,"has_next":true,"status":"results","totals":{"impressions":null,"clicks":null,"cost":"123.40","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":null,"order_amount":null,"direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null,"presale_order_line_count":null,"presale_order_amount":"9007199254740999.45","direct_cart_count":"0","indirect_cart_count":null,"average_order_line_cost":"32.80","cart_rate":"0.1250","average_cart_cost":null,"first_loan_user_count":"3","average_first_loan_cost":null},"keyword_smart_total":null,"rows":[{"date":"2026-11-29","plan_id":"90071992547409931","plan_name":"双十二快车","unit_id":"20","unit_name":"单元A","marketing_objective":"拉新","targeting_type":"3","sku_id":null,"sku_name":null,"category_id":"101","category_name":"面部护理","brand_name":"示例品牌","price_grade":"100-200","target_shop_id":null,"target_shop_name":null,"metrics":{"impressions":"90071992547409931","clicks":"0","cost":"9007199254740990.12","click_rate":null,"average_click_cost":null,"cost_per_thousand_impressions":null,"order_line_count":"2","order_amount":"12300000","direct_order_line_count":null,"direct_order_amount":null,"indirect_order_line_count":null,"indirect_order_amount":null,"cart_count":null,"order_conversion_rate":null,"order_roi":null,"presale_order_line_count":null,"presale_order_amount":"9007199254740999.45","direct_cart_count":"0","indirect_cart_count":null,"average_order_line_cost":"32.80","cart_rate":"0.1250","average_cart_cost":null,"first_loan_user_count":"3","average_first_loan_cost":null},"delivery_metrics":null}]}
}
```

### 京准通快车门店报表

打开京准通「报表中心 → 快车 → 门店报表」，设置账号、日期、归因和门店筛选，再用 `merchant_platform_login` 登记 `jd_jzt`。`jd_jzt_read_kuaiche_store_report` 的最小请求为 `{}`。可用 `tab_id` 选择页面，`page`（1–1000000）和 `page_size`（1–100）覆盖当前分页，实际可读范围由页面报表决定。支持 Vue 2 页面，切换到 Vue 3 时返回 `PAGE_UNSUPPORTED`，出现人工验证时返回 `PLATFORM_VERIFICATION`。 [门店报表入口](https://jzt.jd.com/report/index.html#/rtb/store/shop) · [快车门店组件](https://jzt.jd.com/report/assets/js/rtb-store-12362c115be191f2dd18.js) · [京准通门店报表口径](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/common/store.html)

顶层沿用快车报表的账号、周期、归因、筛选、排序和分页字段，`dimension` 为 `store`。`filters.storeIds` 保存当前页面的单个门店编号，空数组表示页面默认门店范围。每行包含必有的 `store_id`，以及 `store_name`、`province_name`、`city_name`、`date`、`plan_id`、`plan_name`、`unit_id`、`unit_name`、`creative_id`、`creative_name` 和 `metrics`。同一门店可有多条推广明细。其余行字段缺失时为 `null`。页面提供门店明细，`totals`、`keyword_smart_total` 和 `delivery_metrics` 为 `null`。 [页面列、门店筛选及汇总设置](https://jzt.jd.com/report/assets/js/9251-aad032ac5c69e92590e1.js)

`metrics` 包括账户报表的基础及转化指标，以及 `presale_order_line_count`、`presale_order_amount`、`direct_cart_count`、`indirect_cart_count` 和 `average_order_line_cost`。只读取页面已选且平台返回的指标，其他值为 `null`。计数和金额使用十进制文本，比例沿用平台原值。 [指标定义](https://opendoc.jd.com/ads_api/jzt/api/word/report/metrics.html)

```json
{
  "platform": "jd_jzt", "tab_id": "tab", "account_id": "jd_example", "master_account_id": "jd_example_master",
  "dimension": "store", "product_line": "kuaiche", "timezone": "Asia/Shanghai", "currency": "CNY",
  "start_date": "2026-11-23", "end_date": "2026-11-29", "is_daily": false, "selected_account_user_ids": ["10001"],
  "attribution_window_days": 15, "attribution_caliber": 0, "gift_flag": "0", "order_status_category": "1",
  "filters": {"storeIds": ["900719925474099381"]}, "sort": "cost|desc", "page": 1, "page_size": 10, "total_rows": 1,
  "has_next": false, "status": "results", "totals": null, "keyword_smart_total": null,
  "rows": [{
    "store_id": "900719925474099381", "store_name": "示例门店", "province_name": "广东", "city_name": "深圳市", "date": null,
    "plan_id": "10001", "plan_name": "门店推广", "unit_id": "10002", "unit_name": "快车单元",
    "creative_id": "10003", "creative_name": "门店创意", "delivery_metrics": null,
    "metrics": {
      "impressions": "900", "clicks": "12", "cost": "9.30", "click_rate": null, "average_click_cost": null,
      "cost_per_thousand_impressions": null, "order_line_count": "2", "order_amount": "68.90",
      "direct_order_line_count": null, "direct_order_amount": null, "indirect_order_line_count": null,
      "indirect_order_amount": null, "cart_count": null, "order_conversion_rate": null, "order_roi": null,
      "presale_order_line_count": "0", "presale_order_amount": "0", "direct_cart_count": null,
      "indirect_cart_count": null, "average_order_line_cost": "4.65"
    }
  }]
}
```

### 京准通门店推广报表

打开京准通「快车 → 洞察 → 门店推广报表」或「门店 → 门店报表」，通过 `merchant_platform_login` 登记 `jd_jzt`。三个工具以调用时页面筛选控件的值发起只读查询，并回显实际查询条件，包括尚在筛选栏中编辑的日期、账户范围及地区。三个工具的最小请求均为 `{}`，可选 `tab_id`。明细可用 `page`（1–1000000）和 `page_size`（1–100）覆盖当前分页，实际范围由后台决定。适配 Vue 2 页面，页面启用 Vue 3 时返回 `PAGE_UNSUPPORTED`，出现人工验证时停止并提示在 Chrome 中处理。 [入口路由](https://jzt.jd.com/report/assets/js/1509-06d9643355813466866e.js) · [筛选、指标和请求的官方组件](https://jzt.jd.com/report/assets/js/storePromo-6144dc847c1c2620c43f.js)

| 工具 | 当前页读取方式 | 专用输出 |
|---|---|---|
| `jd_jzt_get_store_promotion_overview` | 按当前筛选查询汇总 | `status` 和 `metrics` |
| `jd_jzt_get_store_promotion_trend` | 单日按小时，多日按天 | `status`、`granularity`（`hour` 或 `day`）、`points`。每个点有 `bucket_start` 和 `metrics`。日期为 `YYYY-MM-DD`，小时点为北京时间 `YYYY-MM-DD HH:mm:ss`。平台空趋势返回空数组。 |
| `jd_jzt_list_store_promotion_details` | 沿用当前按天、按计划或按门店分组 | `status`、`group_by`（`day`、`campaign`、`store`）、`is_daily`、`sort`、`page`、`page_size`、`total_rows`、`has_next` 和 `rows`。按天视图的 `is_daily` 为真，其他视图沿用分日开关。平台未提供行数时 `total_rows` 和 `has_next` 为 `null`。 |

三者共享 `platform`、`tab_id`、`account_id`、`master_account_id`、`page_variant`（`kuaiche_insights` 或 `store_reports`）、`timezone`、`currency`、`start_date`、`end_date`、`account_range`、`campaign_types`、`payment_types`、`marketing_scenarios` 和 `location_filter`。账户范围为 `current_account` 或 `current_and_subaccounts`，跟随页面对当前操作者开放的选项。推广产品编码 129 为京准通，124 为秒送商家端。资金编码 1 为总部资金，2 为门店资金。营销场景编码 17 为门店运营，21 为商品运营，页面未开放该筛选时返回空数组。地点有三种形状，全部为 `{"type":"all"}`，按城市或门店为 `{"type":"cities","ids":[...]}` 或 `{"type":"stores","ids":[...]}`。城市和门店编号保留为文本。切换至城市或门店模式后需选择对应地点。

`REPORT_FILTER_INVALID` 表示当前筛选无法使用，例如推广产品、资金类别或已显示的营销场景全部取消勾选。每条明细提供 `click_date`、`campaign_id`、`campaign_name`、`campaign_type`、`payment_type`、`marketing_scenario`、`promotion_strategy`、`store_id`、`store_name`、`province`、`city`、`delivery_system` 和 `metrics`。投放系统为 `jd_jzt`、`jd_instant_retail` 或 `null`。`click_date` 为查询区间内的 `YYYY-MM-DD`，非分日明细可为 `null`。按计划分组须有计划编号，按门店分组须有门店编号。编号和编码以文本保留，其他缺失字段为 `null`。

汇总、趋势和明细的 `metrics` 包含 `cost`、`impressions`、`cost_per_thousand_impressions`、`store_visit_clicks`、`average_store_visit_cost`、`store_visit_rate`、`uplift_order_count`、`transaction_amount`、`original_transaction_amount`、`order_conversion_rate` 和 `order_roi`。条件订单列随页面权限返回。订单提升数按页面定义统计 1 天点击归因的有效成交订单，排除取消及全额退款订单。交易额包含实付和京东补贴，原价交易额还包含商家补贴。数字以十进制文本返回，金额以元表示，比例保留平台原值。缺失指标为 `null`，无结果时 `status` 为 `empty`。 [官方组件中的指标说明和权限列](https://jzt.jd.com/report/assets/js/storePromo-6144dc847c1c2620c43f.js)

```json
{
  "platform": "jd_jzt", "tab_id": "tab", "account_id": "jd_example", "master_account_id": "jd_example_master",
  "page_variant": "store_reports", "timezone": "Asia/Shanghai", "currency": "CNY",
  "start_date": "2026-11-23", "end_date": "2026-11-29", "account_range": "current_account",
  "campaign_types": [129, 124], "payment_types": [1, 2], "marketing_scenarios": [],
  "location_filter": {"type": "cities", "ids": ["440300"]}, "status": "results",
  "metrics": {
    "cost": "35.50", "impressions": "900", "cost_per_thousand_impressions": null,
    "store_visit_clicks": "12", "average_store_visit_cost": null, "store_visit_rate": null,
    "uplift_order_count": "0", "transaction_amount": "0", "original_transaction_amount": "0",
    "order_conversion_rate": null, "order_roi": null
  }
}
```

门店花费趋势和门店维度明细的空结果示例。

```json
{
  "jd_jzt_get_store_promotion_trend":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","page_variant":"store_reports","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-23","end_date":"2026-11-29","account_range":"current_account","campaign_types":[129,124],"payment_types":[1,2],"marketing_scenarios":[],"location_filter":{"type":"cities","ids":["440300"]},"status":"empty","granularity":"day","points":[]},
  "jd_jzt_list_store_promotion_details":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","page_variant":"store_reports","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-23","end_date":"2026-11-29","account_range":"current_account","campaign_types":[129,124],"payment_types":[1,2],"marketing_scenarios":[],"location_filter":{"type":"cities","ids":["440300"]},"status":"empty","group_by":"store","is_daily":false,"sort":null,"page":1,"page_size":10,"total_rows":0,"has_next":false,"rows":[]}
}
```

受控 Chrome 读取的非空示例

```json
{
  "jd_jzt_get_store_promotion_trend":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_store_promotion_fixture","master_account_id":"jd_store_promotion_master","page_variant":"kuaiche_insights","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-29","end_date":"2026-11-30","account_range":"current_account","campaign_types":[129,124],"payment_types":[1,2],"marketing_scenarios":[],"location_filter":{"type":"cities","ids":["440300"]},"granularity":"day","status":"results","points":[{"bucket_start":"2026-11-29","metrics":{"cost":null,"impressions":null,"cost_per_thousand_impressions":null,"store_visit_clicks":null,"average_store_visit_cost":null,"store_visit_rate":null,"uplift_order_count":null,"transaction_amount":null,"original_transaction_amount":null,"order_conversion_rate":null,"order_roi":null}}]},
  "jd_jzt_list_store_promotion_details":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_store_promotion_fixture","master_account_id":"jd_store_promotion_master","page_variant":"kuaiche_insights","timezone":"Asia/Shanghai","currency":"CNY","start_date":"2026-11-29","end_date":"2026-11-29","account_range":"current_account","campaign_types":[129,124],"payment_types":[1,2],"marketing_scenarios":[],"location_filter":{"type":"all"},"page":1,"page_size":10,"sort":"clickDate|desc","is_daily":true,"group_by":"day","total_rows":12,"has_next":true,"status":"results","rows":[{"click_date":"2026-11-29","campaign_id":null,"campaign_name":null,"campaign_type":"124","payment_type":null,"marketing_scenario":null,"promotion_strategy":null,"store_id":null,"store_name":null,"province":null,"city":null,"delivery_system":"jd_instant_retail","metrics":{"cost":"9007199254740990.12","impressions":"900719925474099393","cost_per_thousand_impressions":null,"store_visit_clicks":"0","average_store_visit_cost":null,"store_visit_rate":"0.00","uplift_order_count":null,"transaction_amount":null,"original_transaction_amount":null,"order_conversion_rate":null,"order_roi":null}}]}
}
```

### 京准通快车归因订单明细

打开京准通「报表中心 → 快车 → 订单明细报表」，设定广告账号、日期、归因及订单筛选，再通过 `merchant_platform_login` 登记 `jd_jzt`。`jd_jzt_list_kuaiche_attributed_orders` 的最小请求为 `{}`。可用 `tab_id` 指定标签，`page`（1–1000000）和 `page_size`（1–100）可覆盖当前页码和每页条数，实际范围由平台报表决定。当前支持 Vue 2 报表页面。平台切换到 Vue 3 报表时返回 `PAGE_UNSUPPORTED`，弹出人工验证时返回 `PLATFORM_VERIFICATION`，请在 Chrome 中完成验证。 [快车订单明细页面](https://jzt.jd.com/report/index.html#/rtb/order/index) · [订单明细组件](https://jzt.jd.com/report/assets/js/rtb-order-9a0bd66111c4bf321ba5.js) · [报表运行时配置](https://jzt.jd.com/report/assets/js/index-178876501cfec825d5e4.js) · [京准通归因订单口径](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/common/order.html)

返回标签、广告账号和主账号，以及 `product_line`、`start_date`、`end_date`、`timezone`、`currency`、`is_daily`、`selected_account_user_ids`、`attribution_window_days`、`attribution_caliber`、`gift_flag`、`order_status_category`、`filters`、`sort`、`page`、`page_size`、`total_rows`、`has_next`、`status`、`totals` 和 `rows`。账号、日期与归因沿用页面口径，`filters` 可包含订单类型 `orderType` 和状态 `orderStatuses`。平台提供分页总行数时同时计算 `has_next`，缺少总量时两者为 `null`。平台提供当前筛选下的 SKU 金额或数量汇总时返回 `totals`，两项都缺失时为 `null`。

每条记录是一条广告归因订单 SKU 行，同一订单号可以出现多次。订单号、SKU ID 和 UPC 保留原始数字文本，金额以元为单位，金额和数量以十进制文本保留精度及零值。点击和下单时间沿用北京时间。订单类型、状态、地区、门店和券字段依当前页面列配置及平台返回，缺失时为 `null`。

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","product_line":"kuaiche","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","is_daily":false,"selected_account_user_ids":["10001"],"attribution_window_days":15,"attribution_caliber":0,"gift_flag":"","order_status_category":"","filters":{"orderType":"1,3","orderStatuses":["2"]},"sort":null,"page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","totals":{"sku_amount":"35.50","sku_quantity":"1"},"rows":[{"order_id":"900719925474099331","ordered_sku_id":"10002","product_upc":null,"brand_name":null,"click_time":"2026-11-28 15:06:20","order_time":"2026-11-29 08:13:22","plan_id":"300","plan_name":"商品推广","unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"delivery_channel":null,"province":null,"city":null,"store_info":null,"order_type":"直接订单","order_type_code":"3","order_status":"已完成","order_status_code":"2","sku_amount":"35.50","sku_quantity":"1","coupon_flag":null,"coupon_amount":null}]}
```

### 京准通全站营销报表

打开京准通全站营销「账户报表」或「效果报表」，选好推广类型、日期和归因筛选，再用 `merchant_platform_login` 登记 `jd_jzt`。各工具的最小请求均为 `{}`，通过 `tab_id` 可固定标签。查询沿用全站营销页面的请求客户端和已登记商家会话，并核对广告账号和主账号。 [全站营销账户报表](https://jzt.jd.com/swa/index.html#/report/account) · [全站营销效果报表](https://jzt.jd.com/swa/index.html#/report/effect) · [官方账户及计划报表口径](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/own/swa.html)

| 工具 | 当前页面 | `report_type` | `campaign_type` |
|---|---|---|---|
| `jd_jzt_read_swa_account_report` | 账户报表 → 账户 | `account` | `null` |
| `jd_jzt_read_swa_single_report` | 账户报表 → 单品推广 | `single` | `101` |
| `jd_jzt_read_swa_new_product_report` | 账户报表 → 新品推广 | `new_product` | `117` |
| `jd_jzt_read_swa_whole_shop_report` | 账户报表 → 全店推广 | `whole_shop` | `118` |
| `jd_jzt_list_swa_attributed_orders` | 效果报表 → 当前单品、新品或全店推广 | 采用当前页 | 对应当前推广类型 |

可选的 `page` 和 `page_size` 分别接受 1–1000000 和 1–100，默认读取页面当前页。页码超出平台限制时由报表拒绝。工具返回账号和标签字段，以及 `product_line`、`report_type`、`campaign_type`、`start_date`、`end_date`、`timezone`、`currency`、`is_daily`、`attribution_window_days`、`attribution_caliber`、`filters`、`sort`、`page`、`page_size`、`total_rows`、`has_next`、`status` 和 `rows`。`filters` 只回显可识别的实际查询条件，例如 `platform`、`province`、`orderStatus`、`orderStatusCategory`、`giftFlag`、`sxuId`、`skuId`、`spuId` 或 `viewCountMetric`。筛选数字编码以文本表示，保留空字符串。`total_rows` 和 `has_next` 使用平台分页信息，平台缺少总量时为 `null`。无行时 `status` 为 `empty`。

账户及推广汇总的 `rows` 包含 `date`、`report_account`、`promotion_name`、`material_name`、`material_type`、`material_id`、`metrics`。`material_type` 为 `spu`、`sku` 或 `null`，全店推广按页面 SKU 字段读取。`metric_fields` 显示各指标使用的平台字段，保留页面实际采用的 V2 口径。`metrics` 包含花费、全站交易额和订单行数、投产比、订单成本、核心位置展点、新客、优惠券及直接订单指标。钱款以元、金额和计数以十进制文本表示，缺失字段为 `null`。

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","report_type":"single","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","campaign_type":101,"start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{"sxuId":"10001","giftFlag":""},"sort":"cost|desc","page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","metric_fields":{"cost":"cost","sitewide_order_line_count":"swaOrderCntV2"},"rows":[{"date":"2026-11-29","report_account":null,"promotion_name":"商品推广","material_name":"样品","material_type":"spu","material_id":"10001","metrics":{"cost":"12.35","sitewide_roi":null,"sitewide_transaction_amount":null,"sitewide_order_line_count":"0","sitewide_cost_per_order":null,"core_impressions":null,"core_clicks":null,"new_customers_180_days":null,"coupon_impressions":null,"coupon_clicks":null,"coupon_amount":null,"coupon_order_line_count":null,"direct_order_amount":null,"direct_order_line_count":null}}]}
```

全站营销另外三个报表的空结果示例。

```json
{
  "jd_jzt_read_swa_account_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","report_type":"account","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","campaign_type":null,"start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","metric_fields":{"cost":"cost","sitewide_order_line_count":"swaOrderCntV2"},"rows":[]},
  "jd_jzt_read_swa_new_product_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","report_type":"new_product","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","campaign_type":117,"start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","metric_fields":{"cost":"cost","sitewide_order_line_count":"swaOrderCntV2"},"rows":[]},
  "jd_jzt_read_swa_whole_shop_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","report_type":"whole_shop","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","campaign_type":118,"start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{},"sort":"cost|desc","page":1,"page_size":10,"total_rows":0,"has_next":false,"status":"empty","metric_fields":{"cost":"cost","sitewide_order_line_count":"swaOrderCntV2"},"rows":[]}
}
```

`jd_jzt_list_swa_attributed_orders` 返回效果报表的广告归因订单，范围由所选推广和归因设置决定。`rows` 以订单下的 SKU 行为单位，同一订单号可出现多行。字段包括 `order_id`、`ordered_sku_id`、`sku_amount`、`sku_quantity`、`promotion_name`、`promoted_spu_id`、`order_time`、`brand_name`、`order_status_code`、`preorder_code`、`subsidy_order_code` 和 `subsidy_amount`。金额以元表示，订单号和 SKU ID 保留完整数字，补贴字段随当前报表权限返回。全店订单和成交范围需通过商智或京麦交易页面核对。 [京准通官方归因订单文档](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/common/order.html)

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","report_type":"single","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","campaign_type":101,"start_date":"2026-11-23","end_date":"2026-11-29","is_daily":false,"attribution_window_days":15,"attribution_caliber":0,"filters":{"skuId":"10002","orderStatus":"1"},"sort":null,"page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","rows":[{"order_id":"900719925474099331","ordered_sku_id":"10002","sku_amount":"35.50","sku_quantity":"1","promotion_name":"商品推广","promoted_spu_id":"10001","order_time":"2026-11-29 08:13:22","brand_name":null,"order_status_code":"1","preorder_code":"0","subsidy_order_code":null,"subsidy_amount":null}]}
```

受控 Chrome 读取的非空示例

```json
{
  "jd_jzt_read_swa_account_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_swa","master_account_id":"jd_fixture_swa_master","report_type":"account","start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{"platform":"","province":"","orderStatusCategory":"1","giftFlag":""},"sort":"cost|desc","campaign_type":null,"page":1,"page_size":10,"total_rows":14,"has_next":true,"status":"results","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","metric_fields":{"cost":"cost","sitewide_transaction_amount":"swaOrderSumV2","sitewide_order_line_count":"swaOrderCntV2","direct_order_line_count":"swaDirectOrderCnt"},"rows":[{"date":"2026-11-29","report_account":"jd_fixture_swa","promotion_name":"推广一","material_name":"商品一","material_id":"900719925474099331","material_type":"spu","metrics":{"cost":"9007199254740990.12","sitewide_roi":null,"sitewide_transaction_amount":"12500000","sitewide_order_line_count":"0","sitewide_cost_per_order":null,"core_impressions":null,"core_clicks":null,"new_customers_180_days":null,"coupon_impressions":null,"coupon_clicks":null,"coupon_amount":null,"coupon_order_line_count":null,"direct_order_amount":null,"direct_order_line_count":"0"}}]},
  "jd_jzt_read_swa_new_product_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_swa","master_account_id":"jd_fixture_swa_master","report_type":"new_product","start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{"platform":"","province":"","orderStatusCategory":"1","giftFlag":"","sxuId":"900719925474099331"},"sort":"cost|desc","campaign_type":117,"page":2,"page_size":10,"total_rows":14,"has_next":false,"status":"results","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","metric_fields":{"cost":"cost","sitewide_transaction_amount":"swaOrderSumV2","sitewide_order_line_count":"swaOrderCntV2","direct_order_line_count":"swaDirectOrderCnt"},"rows":[{"date":"2026-11-29","report_account":"jd_fixture_swa","promotion_name":"推广一","material_name":"商品一","material_id":"900719925474099331","material_type":"sku","metrics":{"cost":"9007199254740990.12","sitewide_roi":null,"sitewide_transaction_amount":"12500000","sitewide_order_line_count":"0","sitewide_cost_per_order":null,"core_impressions":null,"core_clicks":null,"new_customers_180_days":null,"coupon_impressions":null,"coupon_clicks":null,"coupon_amount":null,"coupon_order_line_count":null,"direct_order_amount":null,"direct_order_line_count":"0"}}]},
  "jd_jzt_read_swa_whole_shop_report":{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_fixture_swa","master_account_id":"jd_fixture_swa_master","report_type":"whole_shop","start_date":"2026-11-23","end_date":"2026-11-29","is_daily":true,"attribution_window_days":15,"attribution_caliber":0,"filters":{"platform":"","province":"","orderStatusCategory":"1","giftFlag":"","sxuId":"900719925474099331"},"sort":"cost|desc","campaign_type":118,"page":2,"page_size":10,"total_rows":14,"has_next":false,"status":"results","product_line":"whole_site_marketing","currency":"CNY","timezone":"Asia/Shanghai","metric_fields":{"cost":"cost","sitewide_transaction_amount":"swaOrderSumV2","sitewide_order_line_count":"swaOrderCntV2","direct_order_line_count":"swaDirectOrderCnt"},"rows":[{"date":"2026-11-29","report_account":"jd_fixture_swa","promotion_name":"推广一","material_name":"商品一","material_id":"900719925474099331","material_type":"sku","metrics":{"cost":"9007199254740990.12","sitewide_roi":null,"sitewide_transaction_amount":"12500000","sitewide_order_line_count":"0","sitewide_cost_per_order":null,"core_impressions":null,"core_clicks":null,"new_customers_180_days":null,"coupon_impressions":null,"coupon_clicks":null,"coupon_amount":null,"coupon_order_line_count":null,"direct_order_amount":null,"direct_order_line_count":"0"}}]}
}
```

### 京准通站外广告报表

在京准通站外广告打开「数据报表 → 账户报表」或「效果报表」，选择媒体账户、时间和筛选，再用 `merchant_platform_login` 登记 `jd_jzt`。工具使用同一浏览器标签的现有商家会话，校验当前广告账号、所属主账号及媒体账户。最小请求为 `{}`，可传 `tab_id`、`page`（1–1000000）、`page_size`（1–100）。默认沿用页面分页，小时和对比报表采用页面规定的页数和条数。商品报表使用平台条数，通常为 10，工具可指定页码。 [站外广告账户报表](https://jzt.jd.com/zwgg/#/dataReport/account) · [站外广告效果报表](https://jzt.jd.com/zwgg/#/dataReport/effect)

两个工具均返回 `platform`、`tab_id`、`account_id`、`master_account_id`、`product_line`、`media_account_id`、`account_mode` 和 `delivery_system`。打开产品线主入口时 `media_account_id` 为 `null`，筛选器所选媒体账号保留在 `filters.jdMediaUserIds`。`account_mode` 与 `delivery_system` 为平台查询编码。`selected_account_user_ids` 列出页面已选择并核对过的广告账户用户编号。空数组表示沿用页面默认范围。另外返回日期 `start_date`、`end_date`、`timezone`、`currency`、`granularity`（0 合计，1 日，3 月，4 小时，旧版效果报表为 `null`），以及 `attribution_window_days`、`attribution_date_code`（0 点击，1 下单，其余保留页面编码）、`gift_flag`、`order_status_category`、`filters` 和 `sort`。`filters` 可包含媒体、计划、单元、创意、素材、组件、商品和事件筛选。筛选数字按文本回显，空字符串保留。

分页返回 `page`、`page_size`、`total_rows`、`has_next` 及 `status`。平台未提供条数或总量时，相应字段为 `null`。对比期共用查询的分页信息，`has_next` 为 `null`，显式页码是否可用以平台返回为准。未选对比期且平台只支持单页的小时报表返回 `false`。有明细行时 `status` 为 `results`，空表为 `empty`。金额单位为元，指标及长数字编号使用十进制文本，缺失指标为 `null`。

`jd_jzt_read_offsite_account_report` 按当前可见维度返回 `dimension`，包含账户 `account`、计划 `campaign`、单元 `unit`、创意 `creative`、素材 `material`、商品 `sku`、组件 `component`。`dimension_columns` 和 `metric_columns` 分别列出本次请求的平台维度和指标键。各行的 `dimensions` 保留可用的日期、账号、媒体及各维度的业务 ID 和名称。落地页及素材预览地址返回协议、域名和路径。`metrics` 和 `totals` 使用页面所选的平台指标键。对比期以 `comparison` 返回独立日期、行和汇总，未选对比期时为 `null`。`totals` 读取平台汇总，平台缺少汇总时为 `null`。 [官方账户报表指标及维度](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/own/zhanwaiAccount.html)

组件维度的 `component_content` 对应页面「组件内容」列。`elements` 每项返回 `type_code`、`subtype_code`、`text`、`image_url` 和 `video_url`，最多返回 30 项，超出时 `elements_truncated` 为 `true`。文案包括页面显示的活动描述、卖点及倒计时提示。`brand_preview` 通过 `text` 和 `image_url` 返回品牌形象标题和图片。全行无组件数据时 `component_content` 为 `null`。 [京准通组件预览](https://jzt.jd.com/zwgg/static/js/async/9721.4ca88aa5.js)

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","product_line":"offsite_ads","media_account_id":null,"account_mode":-1,"delivery_system":"12","start_date":"2026-11-23","end_date":"2026-11-29","granularity":1,"timezone":"Asia/Shanghai","currency":"CNY","selected_account_user_ids":[],"attribution_window_days":15,"attribution_date_code":0,"gift_flag":"0","order_status_category":"1","filters":{"campaignIds":["300"]},"sort":"cost|desc","page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","dimension":"campaign","metric_columns":["cost","totalOrderCnt"],"dimension_columns":["date","campaignId"],"totals":{"cost":"12.50","totalOrderCnt":"0"},"rows":[{"dimensions":{"date":"2026-11-29","campaignId":"300"},"metrics":{"cost":"12.50","totalOrderCnt":"0"}}],"comparison":null}
```

`jd_jzt_list_offsite_attributed_orders` 返回 `attribution_model`（广告 `advertising`、媒体 `media`、渠道 `channel`、渠道部门 `channel_department`）。`filter_version` 为 `current` 或 `legacy`。旧版筛选独立保留点击与下单起止日于 `legacy_date_filters`，此时通用的 `start_date` 和 `end_date` 对应点击区间。新版该字段为 `null`。各行记录归因订单号、SKU ID、金额及件数、点击与下单时间、媒体及媒体账号、计划、单元、创意、落地页地址、品牌、省市、品类、部门、订单类型、支付方式、订单状态、预售及订单来源。衍生创意编码、单品订单及优惠券字段随行返回。落地页地址保留协议、域名和路径。选了对比期时，`comparison` 单列对应日期与订单行，其他情况为 `null`。布尔标记用 `"true"` 和 `"false"` 表示。缺失行字段为 `null`，订单号为必有字段。同一订单的多个 SKU 各占一行。 [官方效果报表订单字段](https://opendoc.jd.com/ads_api/jzt/api/word/report/business/own/zhanwaiEffect.html)

```json
{"platform":"jd_jzt","tab_id":"tab","account_id":"jd_example","master_account_id":"jd_example_master","product_line":"offsite_ads","media_account_id":"200","account_mode":1,"delivery_system":"12","start_date":"2026-11-23","end_date":"2026-11-29","granularity":1,"timezone":"Asia/Shanghai","currency":"CNY","selected_account_user_ids":[],"attribution_window_days":15,"attribution_date_code":0,"gift_flag":"0","order_status_category":"1","filters":{"jdMediaUserIds":["200"]},"sort":null,"page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","attribution_model":"media","filter_version":"current","legacy_date_filters":null,"comparison":null,"rows":[{"order_id":"900719925474099331","ordered_sku_id":"10001","sku_amount":"12.50","sku_quantity":"1","coupon_amount":null,"click_time":null,"order_time":"2026-11-29 12:10:15","media_type":"1","media_name":"腾讯定向","media_account_id":"200","media_account_name":null,"campaign_id":"300","campaign_name":null,"unit_id":null,"unit_name":null,"creative_id":null,"creative_name":null,"landing_page_url":null,"province":null,"city":null,"report_date":null,"derived_video_code":null,"brand_id":null,"brand_name":null,"category":null,"first_department_id":null,"first_department_name":null,"second_department_id":null,"second_department_name":null,"third_department_id":null,"third_department_name":null,"order_type":null,"payment_type":null,"order_status":"1","presale_flag":null,"order_source":null,"single_sku_order_flag":null,"coupon_flag":null}]}
```

## 京东商智流量概况

在项目管理的 Chrome 中打开新版商智「流量概况」，选好身份和筛选，再用 `merchant_platform_login` 传入 `{"platform":"jd_shangzhi"}`。用 `tab_id` 可指定标签。三个工具沿用同一份商家会话，并交叉核对页面、身份接口及报表网关的角色和店铺范围。关联自营店时也会核对该店铺在账号的授权列表内。切换业务主体或关联店铺后重新登记。读取以 JSON 数字返回的指标和 ID 使用 Chrome 114 或更新版本的原文解析能力。 [新版商智流量概况](https://jdsz.jd.com/szweb/view/flow/flow-summary.html) · [官网流量报表实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/flow/flow-summary-f5e3b713.js)

`jd_shangzhi_get_account_context` 的最小请求为 `{}`。返回 `platform`、`tab_id`、`account_id`、`role`、`business_id` 和 `shop_id`。`role` 是页面身份原码，可为 `pop`、`zy`、`brand`、`supplier`、`agent` 或 `7fresh`。`business_id` 来自平台业务身份字段，`shop_id` 为直连店铺或供应商、品牌及代理商当前选择的已绑定店铺。平台未给出相应编号时返回 `null`。 [商智页面会话和身份实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/jdPkg-57e23ba4-a08e5a99.js)

如果商智页面已将身份编号舍入为超出 JavaScript 安全整数范围的数值，页面身份无法与网关原始编号核对，工具会返回身份校验错误。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"supplier","business_id":"supplier-01","shop_id":null}
```

`jd_shangzhi_get_traffic_overview` 和 `jd_shangzhi_get_traffic_trend` 的最小请求均为 `{}`，可用 `tab_id` 固定标签。在商智页面切换日期、渠道、品牌、类目、SKU 或其他业务筛选后调用。查询沿用当前页各自的日期和筛选请求。趋势使用官网「分段」模式，趋势开始日期可能早于汇总开始日期。响应除账号字段外共同返回 `date_type`、`start_label`、`end_label`、`compare_type`、`compare_start_label`、`compare_end_label`、`interval`、`realtime`、`timezone`、`filters` 和 `status`。日期和时间保留平台参数文本，实时区间可包含时分秒。没有对照日期或粒度标签时对应字段为 `null`。`filters` 回显实际查询使用的业务筛选键，可能包括 `channel`、`bsBusiness`、类目层级、`skuIds` 或 `spuIds`。数字筛选值用文本表示，数组保留全部所选值。 [商智流量报表日期和筛选实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/flow/flow-summary-f5e3b713.js)

读取过程中页面筛选变化时返回 `PAGE_CHANGED`。筛选值无法安全回显时返回 `REPORT_FILTER_INVALID`。

汇总返回 `totals`，趋势返回 `rows`，每行含 `time` 和 `metrics`。每个指标包含 `code`、`label`、`unit`、`value`、`compare_value` 和 `change_ratio`。响应覆盖当前主体和时间对照指标，请求沿用页面的同行对标开关。数值用文本表示，零值保留，缺失为 `null`。转化率和变化幅度为比率，`0.25` 表示 25%。店铺访客数、浏览量及停留时长适用于 POP。实时期间省略两个停留时长、两项曝光及加购金额。分渠道时，加购指标为 `null`。曝光适用于全部或 APP 渠道的按日查询，曝光对照也要求选中单日。时长以 `platform_duration` 保留官网原数值，时间单位待授权对账。`status` 可为 `results`、`empty` 或 `partial`。`partial` 表示官网返回部分模块错误，仍有可用指标。 [商智流量指标实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/flow/flow-summary-f5e3b713.js)

`transaction_orders` 统计成交订单的总子单量。在线付款按支付成功计入，货到付款按有效订单出库成功计入。当天取消排除，跨天取消保留原成交日的计数。`transaction_units` 统计成交商品件数。 [京东指标说明](https://op-jm.jd.com/article/articlePreview.action?detailId=3399) · [商智流量指标实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/flow/flow-summary-f5e3b713.js)

| 指标 | 返回字段 | 单位 |
|---|---|---|
| 店铺访客数、浏览量、平均停留时长 | `shop_visitors`、`shop_views`、`shop_average_stay` | 人、次、平台原单位 |
| 商品访客数、浏览量、人均浏览量、平均停留时长 | `product_visitors`、`product_views`、`product_views_per_visitor`、`product_average_stay` | 人、次、次／人、平台原单位 |
| 商品曝光次数、人数 | `product_impressions`、`product_exposed_people` | 次、人 |
| 加购客户数、转化率、金额 | `cart_customers`、`cart_conversion`、`cart_amount` | 人、比率、元 |
| 成交金额、客户数、商品件数、单量、转化率 | `transaction_amount`、`transaction_customers`、`transaction_units`、`transaction_orders`、`transaction_conversion` | 元、人、件、单、比率 |
| 客单价、UV 价值 | `transaction_amount_per_customer`、`visitor_value` | 元／人 |

供应商实时汇总示例。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"supplier","business_id":"supplier-01","shop_id":null,"date_type":"todayRealtime","start_label":"2026-11-28 00:00:00","end_label":"2026-11-28 10:00:00","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"HOUR","realtime":true,"timezone":"Asia/Shanghai","filters":{"channel":"all","bsBusiness":null,"bsBrand":null,"bsCate3":null},"status":"results","totals":[
  {"code":"product_visitors","label":"商品访客数","unit":"people","value":"30","compare_value":null,"change_ratio":null},
  {"code":"product_views","label":"商品浏览量","unit":"times","value":"82","compare_value":null,"change_ratio":null},
  {"code":"product_views_per_visitor","label":"商品人均浏览量","unit":"times_per_person","value":"2.73","compare_value":null,"change_ratio":null},
  {"code":"cart_customers","label":"加购客户数","unit":"people","value":"4","compare_value":null,"change_ratio":null},
  {"code":"cart_conversion","label":"加购转化率","unit":"ratio","value":"0.1333","compare_value":null,"change_ratio":null},
  {"code":"transaction_amount","label":"成交金额","unit":"CNY","value":"30.00","compare_value":null,"change_ratio":null},
  {"code":"transaction_customers","label":"成交客户数","unit":"people","value":"1","compare_value":null,"change_ratio":null},
  {"code":"transaction_units","label":"成交商品件数","unit":"items","value":"2","compare_value":null,"change_ratio":null},
  {"code":"transaction_orders","label":"成交单量","unit":"orders","value":"1","compare_value":null,"change_ratio":null},
  {"code":"transaction_conversion","label":"成交转化率","unit":"ratio","value":"0.0333","compare_value":null,"change_ratio":null},
  {"code":"transaction_amount_per_customer","label":"客单价","unit":"CNY_per_person","value":"30.00","compare_value":null,"change_ratio":null},
  {"code":"visitor_value","label":"UV价值","unit":"CNY_per_person","value":"1.00","compare_value":null,"change_ratio":null}
]}
```

趋势为空时的完整响应示例。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"supplier","business_id":"supplier-01","shop_id":null,"date_type":"day","start_label":"2026-11-22","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"all","bsBusiness":null,"bsBrand":null,"bsCate3":null},"status":"empty","rows":[]}
```

受控 Chrome 读取的非空示例

```json
{
  "jd_shangzhi_get_traffic_trend":{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_fixture_shangzhi","role":"pop","business_id":"pop-business","shop_id":"900719925474099312","date_type":"day","start_label":"2026-11-22","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"all","bsBrand":["42","demo-brand"],"bsCate3":["ab"],"visibleCriteria":["keep"]},"status":"results","rows":[{"time":"2026-11-27","metrics":[{"code":"shop_visitors","label":"店铺访客数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"shop_views","label":"店铺浏览量","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"shop_average_stay","label":"店铺平均停留时长","unit":"platform_duration","value":null,"compare_value":null,"change_ratio":null},{"code":"product_visitors","label":"商品访客数","unit":"people","value":"1","compare_value":null,"change_ratio":null},{"code":"product_views","label":"商品浏览量","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"product_views_per_visitor","label":"商品人均浏览量","unit":"times_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"product_average_stay","label":"商品平均停留时长","unit":"platform_duration","value":null,"compare_value":null,"change_ratio":null},{"code":"product_impressions","label":"商品曝光次数","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"product_exposed_people","label":"商品曝光人数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_customers","label":"加购客户数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_conversion","label":"加购转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_amount","label":"加购金额","unit":"CNY","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_amount","label":"成交金额","unit":"CNY","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_customers","label":"成交客户数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_units","label":"成交商品件数","unit":"items","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_orders","label":"成交单量","unit":"orders","value":"0","compare_value":null,"change_ratio":null},{"code":"transaction_conversion","label":"成交转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_amount_per_customer","label":"客单价","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"visitor_value","label":"UV价值","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null}]},{"time":"2026-11-28","metrics":[{"code":"shop_visitors","label":"店铺访客数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"shop_views","label":"店铺浏览量","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"shop_average_stay","label":"店铺平均停留时长","unit":"platform_duration","value":null,"compare_value":null,"change_ratio":null},{"code":"product_visitors","label":"商品访客数","unit":"people","value":"2","compare_value":null,"change_ratio":null},{"code":"product_views","label":"商品浏览量","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"product_views_per_visitor","label":"商品人均浏览量","unit":"times_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"product_average_stay","label":"商品平均停留时长","unit":"platform_duration","value":null,"compare_value":null,"change_ratio":null},{"code":"product_impressions","label":"商品曝光次数","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"product_exposed_people","label":"商品曝光人数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_customers","label":"加购客户数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_conversion","label":"加购转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"cart_amount","label":"加购金额","unit":"CNY","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_amount","label":"成交金额","unit":"CNY","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_customers","label":"成交客户数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_units","label":"成交商品件数","unit":"items","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_orders","label":"成交单量","unit":"orders","value":"4","compare_value":null,"change_ratio":null},{"code":"transaction_conversion","label":"成交转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"transaction_amount_per_customer","label":"客单价","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"visitor_value","label":"UV价值","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null}]}]}
}
```

## 京东商智流量来源

在项目管理的 Chrome 打开新版商智「流量来源」，选好日期和业务筛选，再用 `merchant_platform_login` 登记 `jd_shangzhi`。流量来源与流量概况共用商家会话。可传 `tab_id` 固定标签。身份字段、日期、过滤条件和结果状态沿用流量概况的定义。场域和素材来源按官网 APP 渠道及页面已生效的 SKU、品牌、类目等筛选查询。流量结构分析模块须已获授权，筛选尚未加载完毕时需等页面就绪。 [新版商智流量来源](https://jdsz.jd.com/szweb/view/view-source/view-flow.html) · [流量来源前端实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/view-source/view-flow-59a260fe.js)

官网 POP 实时来源报表停用 SKU 和 SPU 筛选。实时切换后如页面仍保留旧商品筛选，工具会返回 `REPORT_FILTER_INVALID`，待页面筛选同步后再读取。

`jd_shangzhi_list_source_channels` 的最小请求为 `{}`，返回当前账号的 `channels`。每项含 `path`、`name` 和 `has_children`。`path` 是从一级到当前层级的有序渠道编号，最多四级。查询下一层或趋势时使用完整路径。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","channels":[{"path":["2"],"name":"站内场域","has_children":true},{"path":["2","2008"],"name":"搜索","has_children":false}]}
```

`jd_shangzhi_list_traffic_sources` 的最小请求为 `{}`，默认 `view: "last_field"`，读取一级场域。传 `parent_path` 读取该场域的直接下一级。`view: "material"` 读取素材来源，素材路径只有一个编号。返回 `view`、`parent_path`、`page_size`、`limit_reached` 和 `rows`。每行包含渠道形状 `path`、`name`、`has_children` 以及 `metrics`。每次按官网表格取首批 100 行，以引入商详访客数降序请求。满 100 行时 `limit_reached` 为 `true`，用于判断当前查询可能还有数据。场域成交指标采用末次场域归因。

渠道目录里找不到对应路径时，表格中的 `has_children` 为 `null`。素材列表提供名称，素材趋势的 `name` 为 `null`。分组存在且全部指标为空时，表格保留分组行并返回 `status: "empty"`。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","view":"last_field","parent_path":[],"date_type":"day","start_label":"2026-11-28","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"app"},"status":"empty","page_size":100,"limit_reached":false,"rows":[]}
```

`jd_shangzhi_get_source_trend` 的最小请求为 `{"source_path":["2"]}`。默认场域来源及 `introduced_visitors`。查询素材时传 `view: "material"` 和素材列表给出的单元素 `source_path`。实时可选一个指标，离线可选一到两个。返回 `view`、`source_path`、`name` 和分段 `rows`，每行包含官网时间标签 `time` 与 `metrics`。趋势使用页面给趋势控件的日期，范围可能与表格不同。空结果为 `rows: []`。不支持的渠道路径或指标返回 `REPORT_FILTER_INVALID`。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","view":"last_field","source_path":["2"],"name":"站内场域","date_type":"day","start_label":"2026-11-22","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"app"},"status":"results","rows":[{"time":"2026-11-28","metrics":[{"code":"introduced_visitors","label":"引入商详访客数","unit":"people","value":"4","compare_value":null,"change_ratio":null}]}]}
```

`metrics` 的每项均含 `code`、`label`、`unit`、`value`、`compare_value`、`change_ratio`。金额以元表示，转化及占比使用比率。时间单位待授权实机核对。缺失的值为 `null`，零值保留为 `"0"`。实时报告使用官网实时可用指标范围。 [指标口径与实时目录](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/view-source/view-flow-59a260fe.js)

引入成交单量统计各来源引导的已支付且未取消子订单，按子订单号去重。引入商详访客数及浏览量按各来源引导访问商详的情况统计。 [归因口径](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/view-source/view-flow-59a260fe.js)

| 指标 | `code` |
|---|---|
| 引入商详访客数、访客数占比、引入商详浏览量 | `introduced_visitors`、`visitor_share`、`introduced_views` |
| 人均浏览量、商品平均停留时长、UV 价值、客单价 | `views_per_visitor`、`average_stay`、`visitor_value`、`amount_per_customer` |
| 引入成交客户数、金额、商品件数、单量 | `introduced_customers`、`introduced_amount`、`introduced_units`、`introduced_orders` |
| 访客成交转化率、浏览成交转化率 | `visitor_conversion`、`view_conversion` |

受控 Chrome 读取的非空示例

```json
{
  "jd_shangzhi_list_traffic_sources":{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_fixture_source","role":"pop","business_id":"jd-shop-scope","shop_id":"900719925474099719","date_type":"day","start_label":"2026-11-28","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"app","skuIds":["900719925474099123"]},"view":"material","parent_path":[],"status":"results","page_size":100,"limit_reached":false,"rows":[{"path":["mat-a"],"name":"短视频","has_children":false,"metrics":[{"code":"introduced_visitors","label":"引入商详访客数","unit":"people","value":"4","compare_value":null,"change_ratio":null},{"code":"visitor_share","label":"访客数占比","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"introduced_views","label":"引入商详浏览量","unit":"times","value":null,"compare_value":null,"change_ratio":null},{"code":"views_per_visitor","label":"人均浏览量","unit":"times_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"average_stay","label":"商品平均停留时长","unit":"platform_duration","value":null,"compare_value":null,"change_ratio":null},{"code":"visitor_value","label":"UV价值","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"amount_per_customer","label":"客单价","unit":"CNY_per_person","value":null,"compare_value":null,"change_ratio":null},{"code":"introduced_customers","label":"引入成交客户数","unit":"people","value":null,"compare_value":null,"change_ratio":null},{"code":"introduced_amount","label":"引入成交金额","unit":"CNY","value":null,"compare_value":null,"change_ratio":null},{"code":"introduced_units","label":"引入成交商品件数","unit":"items","value":null,"compare_value":null,"change_ratio":null},{"code":"introduced_orders","label":"引入成交单量","unit":"orders","value":null,"compare_value":null,"change_ratio":null},{"code":"visitor_conversion","label":"访客-成交转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null},{"code":"view_conversion","label":"浏览-成交转化率","unit":"ratio","value":null,"compare_value":null,"change_ratio":null}]}]}
}
```

### 京东商智来源明细和商品效果

在「流量来源」中打开渠道或素材详情页，保留当前日期和业务筛选，并使用 `merchant_platform_login` 登记 `jd_shangzhi`。三个工具均可用 `tab_id` 指定标签，沿用已登记账号、业务身份和店铺。 [商智来源详情页面](https://jdsz.jd.com/szweb/view/view-source/view-flow-detail.html) · [官网详情页实现](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/view-source/view-flow-detail-11c2ed8c.js)

`jd_shangzhi_get_source_detail_context` 的最小请求为 `{}`。返回商智账号字段及 `view`、`source_path`、`source_name`、`source_available`、`products_available`、`detail_dimension`、`recommendation_mode`、`product_group`。布尔值说明所选来源支持哪种报表。详情维度可为搜索词、页面、推广资源或推荐 SKU。推荐取值 `7-1` 为商品页，`7-2` 为 Mbox，`7-3` 为非商品页。未生效或不适用的维度、推荐场景和商品分组返回 `null`。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","view":"last_field","source_path":["2","2008"],"source_name":"搜索","source_available":true,"products_available":true,"detail_dimension":"jdr_sch_traffic_cha_detail_value_name","recommendation_mode":null,"product_group":"spu"}
```

`jd_shangzhi_list_source_detail` 和 `jd_shangzhi_list_source_products` 的最小请求均为 `{}`。来源明细采用当前渠道对应的维度和页面已提交的搜索。商品效果支持场域和素材来源，按页面的 SPU 或 SKU 分组，或传 `group_by: "spu"` 或 `"sku"` 指定分组。展开 SKU 时先在商品效果页面选中 SPU 分组并加载目标 SPU，再传 `{"spu_id":"10002"}`。日期、来源和业务筛选须与已加载列表一致。

两个列表共同返回账号字段、来源上下文、日期、筛选和 `status`。`group_field` 是实际分组字段，`parent_spu_id` 在展开 SKU 时返回父 SPU。`search_terms` 回显当前搜索，`sort` 回显页面可识别的指标和方向，官网默认排序时可为 `null`。每次请求沿用官网首批数据范围，`upstream_limit` 为 1000，SPU 展开为 100。`page` 可取 1 至 1000，默认 1。`page_size` 可取 1 至 100，默认 20。`matched_rows` 为首批数据中匹配搜索的行数，`has_next` 表示其余匹配行还可分页，`limit_reached` 表示数据达到官网本次请求上限。上游查询成功且匹配行没有有效指标时，`status` 为 `empty`。上游发生部分错误且仍有可用指标时为 `partial`。

每行返回 `key`、`name`、`sku_id`、`spu_id`、`product_url` 和 `metrics`。`sku_id`、`spu_id` 和 `product_url` 按页面可用字段返回，缺失时为 `null`。`metrics` 沿用流量来源的指标结构和精度。两张详情表省略访客数占比，搜索和推荐场域省略引入成交商品件数，实时结果省略人均浏览量和商品平均停留时长。`introduced_orders` 是归因子订单数量。 [来源明细指标目录](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/277-e971b9f2.js)

```json
{"jd_shangzhi_list_source_detail":{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","view":"last_field","source_path":["2","2008"],"source_name":"搜索","source_available":true,"products_available":true,"detail_dimension":"jdr_sch_traffic_cha_detail_value_name","recommendation_mode":null,"product_group":"spu","date_type":"day","start_label":"2026-11-28","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"app"},"status":"results","group_field":"jdr_sch_traffic_cha_detail_value_name","parent_spu_id":null,"upstream_limit":1000,"search_terms":[],"sort":null,"page":1,"page_size":20,"matched_rows":1,"has_next":false,"limit_reached":false,"rows":[{"key":"保湿面霜","name":null,"sku_id":null,"spu_id":null,"product_url":null,"metrics":[{"code":"introduced_visitors","label":"引入商详访客数","unit":"people","value":"5","compare_value":null,"change_ratio":null}]}]}}
```

```json
{"jd_shangzhi_list_source_products":{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":null,"shop_id":"10001","view":"last_field","source_path":["2","2008"],"source_name":"搜索","source_available":true,"products_available":true,"detail_dimension":"jdr_sch_traffic_cha_detail_value_name","recommendation_mode":null,"product_group":"spu","date_type":"day","start_label":"2026-11-28","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"app"},"status":"results","group_field":"sku_id","parent_spu_id":"10002","upstream_limit":100,"search_terms":[],"sort":null,"page":1,"page_size":20,"matched_rows":1,"has_next":false,"limit_reached":false,"rows":[{"key":"10003","name":"保湿面霜 50g","sku_id":"10003","spu_id":"10002","product_url":"https://item.jd.com/10003.html","metrics":[{"code":"introduced_visitors","label":"引入商详访客数","unit":"people","value":"5","compare_value":null,"change_ratio":null}]}]}}
```

无匹配 SKU 时返回同一范围，`status: "empty"`、`matched_rows: 0` 和 `rows: []`。

## 京东商智交易概况

在项目管理的 Chrome 中打开新版商智「交易概况」并用 `merchant_platform_login` 登记 `jd_shangzhi`。等待所选日期、筛选和指标在页面加载完成。`jd_shangzhi_get_trade_overview` 和 `jd_shangzhi_get_trade_trend` 的最小请求均为 `{}`，可选 `tab_id`。两个工具使用页面的各自日期范围和已提交的指标。 [商智交易概况页面](https://jdsz.jd.com/szweb/view/tradeAnalysis/tradeSummary.html) · [官网交易概况客户端](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/tradeAnalysis/tradeSummary-9998f9fe.js)

两者返回商智账号、角色、业务主体、店铺、报表日期和筛选，字段沿用商智流量概况的公共结构。汇总在 `totals` 返回选中的支持指标。趋势含 `trend_type`（`segment` 分时或 `aggregate` 累计）和 `rows`，每行含官网时间标签 `time` 及 `metrics`。每个指标含 `code`、`label`、`unit`、`value`、`compare_value`、`change_ratio`。数值为原始精度字符串，未返回的值为 `null`。支持成交金额、子单量、商品件数、成交客户数、转化率、客单价、商详或店铺访客数及退款子单量，以当前身份在页面可选指标为准。POP 的店铺成交转化率单独返回 `store_transaction_conversion`。权限、账号或日期范围变化时使用项目统一错误码。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"pop","business_id":"sample-business","shop_id":"10001","date_type":"day","start_label":"2026-11-28","end_label":"2026-11-28","compare_type":"previous","compare_start_label":"2026-11-27","compare_end_label":"2026-11-27","interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{"channel":"all"},"status":"results","totals":[{"code":"transaction_orders","label":"成交单量","unit":"orders","value":"4","compare_value":"3","change_ratio":null},{"code":"transaction_units","label":"成交商品件数","unit":"items","value":"7","compare_value":null,"change_ratio":null}]}
```

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"jd_example","role":"supplier","business_id":"supply-12","shop_id":null,"date_type":"day","start_label":"2026-11-22","end_label":"2026-11-28","compare_type":null,"compare_start_label":null,"compare_end_label":null,"interval":"DAY","realtime":false,"timezone":"Asia/Shanghai","filters":{},"status":"results","trend_type":"segment","rows":[{"time":"2026-11-28","metrics":[{"code":"transaction_amount","label":"成交金额","unit":"CNY","value":"158.50","compare_value":null,"change_ratio":null}]}]}
```

## 京东商智大促作战室

在项目管理的 Chrome 中打开新版商智大促作战室，用 `merchant_platform_login` 登记 `jd_shangzhi`。`jd_shangzhi_list_promotions` 的最小请求为 `{}`，可选 `tab_id`。工具使用该页面的商智会话和只读活动目录，核对当前身份、业务主体及店铺。 [商智作战室](https://jdsz.jd.com/szweb/view/market/promotion-screen.html) · [工作台原生活动目录](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/market/promotion-screen-b160c05a.js)

返回 `platform`、`tab_id`、`account_id`、`role`、`business_id`、`shop_id`、`status` 和 `activities`。`status` 可为 `results`、`empty` 或 `partial`。活动依平台顺序提供字符串 `promotion_id`、可空的 `name`、原生时间文本 `start_at_text`、`end_at_text`、可空的当前活动标记 `current`，以及 `ranges`。每个统计区间含 `code` 和可空的 `name`。缺少可选时间或名称时返回 `null`。历史活动的 `current` 可为 `false`。无可用活动时 `activities` 为空数组。权限不足、会话变化或人工验证时使用项目统一错误码。

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"sample-account","role":"pop","business_id":"sample-business",
  "shop_id":"900719925474099301","status":"results","activities":[{"promotion_id":"900719925474099362","name":"样本活动",
    "start_at_text":"2026-11-01 00:00:00","end_at_text":"2026-11-12 23:59:59","current":false,
    "ranges":[{"code":"totalCumulative","name":"活动累计"}]}]}
```

`jd_shangzhi_get_promotion_overview` 和 `jd_shangzhi_get_promotion_trend` 的最小请求也为 `{}`，可选 `tab_id`。在页面选择活动和统计区间后调用。两者返回账号字段、`promotion_id`、`range_code`、活动 `name`、区间 `range_name`、可空的区间起止文本、`timezone` 和 `status`。区间使用官网活动时钟和目录。按天累计在当前活动有效期间开放，起止文本为该活动时钟在北京时间对应的整天。当前活动中尚未开放的区间返回 `REPORT_FILTER_INVALID`。趋势返回 `time_granularity` 和 `rows`，按天累计以北京时间小时输出，其他区间保留原生标签。汇总返回 `totals`。每项指标含 `code`、`label`、`unit` 和可空的原始精度字符串 `value`。指标涵盖成交金额、件数、单量、客户数、转化率、访客数、浏览量和客单价。 [官网作战室指标组件](https://storage.360buyimg.com/sz-resource/szweb/20261124174153/static/js/5335-4f254c4c.js)

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"sample-account","role":"pop","business_id":"sample-business","shop_id":"10001","promotion_id":"900719925474099362","range_code":"totalCumulative","name":"样本活动","range_name":"活动累计","range_start_at_text":"2026-11-01 00:00:00","range_end_at_text":"2026-11-12 23:59:59","timezone":"Asia/Shanghai","status":"results","totals":[{"code":"transaction_amount","label":"成交金额","unit":"CNY","value":"158.50"},{"code":"transaction_orders","label":"成交单量","unit":"orders","value":"4"},{"code":"transaction_units","label":"成交商品件数","unit":"items","value":"7"}]}
```

```json
{"platform":"jd_shangzhi","tab_id":"tab","account_id":"sample-account","role":"pop","business_id":"sample-business","shop_id":"10001","promotion_id":"900719925474099362","range_code":"dailyCumulative","name":"样本活动","range_name":"按天累计","range_start_at_text":"2026-11-11 00:00:00","range_end_at_text":"2026-11-11 23:59:59","timezone":"Asia/Shanghai","status":"results","time_granularity":"hour","rows":[{"time":"2026-11-11 00:00","metrics":[{"code":"transaction_amount","label":"成交金额","unit":"CNY","value":"0"}]}]}
```

## 京麦会话、商品和订单

从已登录的京麦网页用 `merchant_platform_login` 登记 `jd_shop`。`jd_shop_get_account_context` 的最小请求为 `{}`，可传 `tab_id` 指定标签。返回 `platform`、`tab_id`、`account_id`、`business_id`、`business_type`、`business_field` 和 `store_id`。每次核验使用当前京麦页面加载的官方客户端实时读取业务主体，并核对工作台与账号服务的 Cookie 范围。页面声明操作账号时还会交叉核对。当前支持已核对的 `0.1.62` 与 `0.1.63` 客户端。页面所载入口和客户端版本无法对应时返回 `AUTH_UNVERIFIED`。平台确认会话失效时返回 `AUTH_EXPIRED`。`business_id`、整数 `business_type` 和字符串 `business_field` 分别对应当前业务主体、身份类型和经营领域代码。`store_id` 取自页面明确的当前店铺标识，无法确认时为 `null`。切换账号或业务主体后应重新登记。 [京麦现行客户端](https://storage.360buyimg.com/shop-pageframe/micro-app/pedestal/prod/0.1.63-master.d3999dd/assets/index-fOUJe5PJ.js) · [前一版客户端](https://storage.360buyimg.com/shop-pageframe/micro-app/pedestal/prod/0.1.62-master.3486376/assets/index-ZkJoijqQ.js)

京麦当前业务身份出参示例。

```json
{
  "jd_shop_get_account_context":{"platform":"jd_shop","tab_id":"tab","account_id":"jd-example","business_id":"900719925474099301","store_id":"16055093","business_type":1,"business_field":"pop"}
}
```

`jd_shop_read_current_products` 在京麦 `/jdm/` 顶层文档的商品列表读取当前已显示、含明确 SKU 编号的行。`jd_shop_read_current_orders` 在「订单管理 → 订单查询与跟踪」读取当前可识别订单表，支持订单号单列、以订单号标题分组的列表及当前订单页面的卡片列表。分组与卡片列表的观测行数按可见订单标题计算，卡片布局读取订单号，其他字段返回 `null`。两个工具最小请求均为 `{}`。`tab_id` 是可选字符串，`max_rows` 为 1–200 的可选整数，默认 50。旧订单入口经京麦客户端转接到 `/jdm/trade/orders/order-list`。 [京东官方页面示例](https://jmw.jd.com/pc/rpa/manual/develop/junior/browser_element.html) · [订单页面](https://shop.jd.com/jdm/trade/orders/order-list)

| 工具 | `rows` 字段与单位 |
|---|---|
| 商品 | `sku_id`、`spu_id` 为编号字符串，`product_code` 为页面单列显示的商品编码，`title` 为商品名称，`listing_status` 为页面销售状态。`total_stock`、`available_stock` 分别读取总库存和可用库存，以整数件计。 |
| 订单 | `order_id` 为订单编号字符串，`status` 为页面订单状态，`ordered_at` 为页面下单时间 `YYYY-MM-DD HH:mm[:ss]`，`paid_amount_fen` 为页面买家实付的人民币整数分。 |

商品和订单查询还返回 `platform`、`tab_id`、`account_id`、`business_id`、`store_id` 以及 `status`、`observed_rows`、`skipped_rows`、`truncated`、`pagination`。`results` 表示已返回可识别记录，`empty` 表示识别到当前表的明确空态，`unrecognized` 表示无法确认表、归属或记录。除主编号外，缺少或不可读的单行字段为 `null`，零值保留。`observed_rows` 为当前表可见记录行数，`skipped_rows` 包含由于行上限或主编号不可核对而省略的行。`pagination` 明确时包含当前 `page` 和是否有下一页的 `has_next`，各字段均可为 `null`。已识别的分页控件、隐藏记录或省略行会将 `truncated` 置为 `true`。业务主体冲突返回 `IDENTITY_MISMATCH`，权限范围变化返回 `PERMISSION_DENIED`，人工验证返回 `PLATFORM_VERIFICATION`。

`jd_shop_read_current_report` 支持通用的「经营概况」和「商品库存」，使用本页顶部说明的通用报表契约。商品、订单和通用报表都须确认表格或报表区域的归属。表格、归属区域、外层容器或记录出现已核验主体冲突时返回 `IDENTITY_MISMATCH`。页面声明的店铺或归属无法核对时返回 `unrecognized`。

```json
{"platform":"jd_shop","tab_id":"tab","account_id":"jd-example","business_id":"900719925474099301","store_id":"16055093","status":"results","observed_rows":1,"skipped_rows":0,"truncated":true,"pagination":{"page":2,"has_next":true},"rows":[{"sku_id":"900719925474099322","spu_id":"900719925474099312","product_code":"SHOP-SKU-A","title":"示例商品","listing_status":"在售","total_stock":1250,"available_stock":1201}]}
```

```json
{"platform":"jd_shop","tab_id":"tab","account_id":"jd-example","business_id":"900719925474099301","store_id":"16055093","status":"results","observed_rows":1,"skipped_rows":0,"truncated":false,"pagination":null,"rows":[{"order_id":"900719925474099344","status":"已完成","ordered_at":"2026-11-30 08:10:12","paid_amount_fen":10108}]}
```

## 拼多多商家后台会话与当前报表

在商家后台登录店铺并打开工作台页面，使用 `merchant_platform_login` 登记 `pdd_shop`。工具从同一个标签使用现有浏览器会话读取官网的操作者和店铺。两者的店铺编号须一致，页面上可确认的店铺标记也须匹配。登记、Cookie 状态和后续读取共用项目的商家会话管理。平台角色变化后需重新登记。 [商家后台](https://mms.pinduoduo.com/) · [官方登录客户端](https://mms-static.pddpic.com/login/static/js/index.4962c0b2.chunk.v20261014203114_88da236a.js)

`pdd_shop_get_account_context` 的最小请求为 `{}`，可传 `tab_id`。返回 `platform`、`tab_id`、操作者编号 `account_id`、店铺编号 `shop_id`、店铺名 `shop_name`、角色编码 `role_id` 和主账号标记 `is_mall_owner`。两个编号为字符串。缺失、格式不符或命中凭据脱敏的店铺名返回 `null`。未提供主账号标记时，`is_mall_owner` 为 `null`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","shop_name":"示例拼多多店","role_id":2,"is_mall_owner":false}
```

`pdd_shop_read_current_report` 的最小请求为 `{}`。在商家后台打开目标报表，可传 `tab_id` 指定标签。工具识别「经营概况」「经营总览」「流量来源」「流量数据」「商品库存」「库存管理」中的结构化表格。页面有多个匹配报表时可用 `report_title` 选择。`max_rows` 接受 1 至 200，默认 50。报表自身或所属区域的店铺编号须与已验证的会话匹配。工具读取已加载的可见行，保留可归属的统计周期和分页信息。无法识别该结构或确认报表归属时，`status` 为 `unrecognized`。报表店铺与会话发生冲突时返回 `IDENTITY_MISMATCH`。`store_id` 与商家上下文的 `shop_id` 使用同一店铺编号。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","store_id":"16055093","report_title":"流量来源","status":"results","columns":["来源","访客数"],"rows":[["平台搜索","0"]],"truncated":false,"pagination":null,"period_text":"2026-11-23 至 2026-11-29","start_date":"2026-11-23","end_date":"2026-11-29"}
```

`pdd_ads_read_current_report` 的最小请求为 `{}`，可传 `tab_id`、`report_title` 及 `max_rows`。在已登记的直管推广报表页读取可识别的「推广报表」表格。工具通过推广会话核验操作者，并用报表自身的店铺标识核对店铺。归属无法确认时，`status` 为 `unrecognized`。明确属于其他店铺的报表返回 `IDENTITY_MISMATCH`。返回已加载的可见行及能确认的分页。专用推广工具支持平台报表的日期、归因和分页。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","store_id":"15192002","report_title":"推广报表","status":"results","columns":["推广计划","花费"],"rows":[["示例商品推广","¥0.00"]],"truncated":false,"pagination":null}
```

### 拼多多商家后台当前订单

`pdd_shop_read_current_orders` 的最小请求为 `{}`。用已经登记的 `pdd_shop` 会话打开「发货管理 → 订单查询」。可指定 `tab_id` 和 `max_rows`（1–200，默认 50）。在 Chrome 选好筛选条件和页码后调用工具，即可读取已加载的订单。 [拼多多订单查询](https://mms.pinduoduo.com/orders/list)

结果含 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`displayed_filters`、`pagination`、`observed_orders`、`skipped_orders`、`truncated` 和 `rows`。`displayed_filters` 包含筛选控件当前显示的 `order_status`、`ordered_from`、`ordered_to`。页面上尚未提交的更改也会显示在这些控件中。能确认分页控件归属时，`pagination` 包含 `page` 和 `has_next`，无法读取的字段为 `null`。`observed_orders` 是当前页识别到的订单行数，包括未返回的行。`skipped_orders` 记录未返回的行数，包括订单号无法配对、超过 `max_rows` 或达到单次响应大小上限的情况。有订单或订单内商品未返回时，`truncated` 为 `true`。

每行包含字符串 `order_id`、可识别的 `order_status`、页面明确标注的下单时间 `ordered_at` 和成交时间 `transacted_at`，以及以整数分表示的 `goods_total_fen`（商品总价）和 `merchant_received_fen`（实收金额）。这两个金额按页面各自列的显示值读取。每个 `items` 元素含 `goods_id`、`title`、`sku` 和 `quantity`。无法确认的字段为 `null`。商品区缺失时 `items` 为空数组。`items` 覆盖页面已展开、可见的商品。超过 100 个可见商品时返回前 100 个，并将 `items_truncated` 设为 `true`。

`results` 表示读到了订单。`empty` 表示识别到当前列表的空态。列表自身的可见店铺标识须与登记会话一致。`unrecognized` 表示表格正在加载、结构无法识别或列表归属缺少证据。已有店铺标记与当前会话冲突时返回 `IDENTITY_MISMATCH`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","displayed_filters":{"order_status":"全部","ordered_from":"2026-11-23 00:00:00","ordered_to":"2026-11-30 23:59:59"},"pagination":{"page":2,"has_next":false},"observed_orders":1,"skipped_orders":0,"truncated":false,"rows":[{"order_id":"261129-123456789012345","order_status":"待发货","ordered_at":null,"transacted_at":"2026-11-29 15:00","goods_total_fen":0,"merchant_received_fen":1690,"items_truncated":false,"items":[{"goods_id":"9007199254740993","title":"示例商品","sku":"蓝色 / M","quantity":2}]}]}
```

### 拼多多当前订单金额与优惠

在已登记 `pdd_shop` 会话的「订单查询」打开一笔订单详情，调用 `pdd_shop_read_current_order_receipt`。最小请求为 `{}`。可用 `tab_id` 指定 Chrome 标签，或用 `order_id` 核对订单编号。编号为 6 位数字、连字符和 8–30 位数字组成的字符串。`max_discount_rows` 为 1–100 的整数，默认 50。工具读取当前页面已显示的字段和优惠行，核对详情地址、页面订单编号和店铺归属。 [公开的订单详情入口与页面规则](https://github.com/am-stars/pddshangjiahuotai/blob/316201afaaa54455035eb4ebfb2dca55a048a419/src/pdd/constants.ts#L149-L192)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status` 和 `detail`。`status` 为 `result` 时，`detail` 包含 `order_id`、`currency`（`CNY`）、`amounts`、`discounts` 和 `discounts_truncated`。`amounts` 逐项对应独立的页面标签，单位统一为整数分。字段缺失、重复或不可读时为 `null`，保留金额的零值和正负号。

| 字段 | 读取口径 |
|---|---|
| `goods_total_fen` | 商品总价 |
| `buyer_paid_fen` | 买家实付 |
| `merchant_received_fen` | 商家实收 |
| `estimated_merchant_received_fen` | 当前订单详情明确标出的预估实收 |
| `shipping_fee_fen` | 运费 |
| `discount_total_fen` | 页面显示的优惠合计 |
| `platform_discount_fen`、`merchant_discount_fen` | 平台优惠、商家优惠 |
| `platform_funded_discount_fen`、`merchant_funded_discount_fen` | 明确标出的平台出资或承担、商家出资或承担 |

`discounts` 每行包含 `name`、整数分 `amount_fen` 和 `funded_by`。承担方可为 `platform`、`merchant`、`joint` 或 `null`。无法识别明细表时，`discounts` 和 `discounts_truncated` 为 `null`。表格显示明确空态时，`discounts` 为 `[]`。有未返回行、隐藏行或所属分页控件时，`discounts_truncated` 为 `true`。

详情页结构、订单或店铺归属无法确认时，返回 `status: "unrecognized"` 和 `detail: null`。读到店铺冲突时返回 `IDENTITY_MISMATCH`，订单编号冲突或详情已切换时返回 `PAGE_CHANGED`，地址不符合详情页规则时返回 `PAGE_UNSUPPORTED`。平台要求人工验证时返回 `PLATFORM_VERIFICATION`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"result","detail":{"order_id":"261129-123456789012345","currency":"CNY","amounts":{"goods_total_fen":12030,"buyer_paid_fen":9250,"merchant_received_fen":9999,"estimated_merchant_received_fen":null,"shipping_fee_fen":0,"discount_total_fen":null,"platform_discount_fen":1000,"merchant_discount_fen":null,"platform_funded_discount_fen":800,"merchant_funded_discount_fen":0},"discounts":null,"discounts_truncated":null}}
```

### 拼多多售后工作台当前列表

`pdd_shop_read_current_after_sales` 读取「售后工作台」已加载的一页售后单。用 `merchant_platform_login` 登记 `pdd_shop` 会话，最小请求为 `{}`。`tab_id` 为可选的 Chrome 标签标识，`max_rows` 为可选的 1–200 整数，默认 50。工具在选中的标签读取列表，沿用页面当前筛选和页码。 [拼多多售后工作台](https://mms.pinduoduo.com/aftersales/aftersale_list) · [公开的列表控件和详情链接样本](https://github.com/am-stars/pddshangjiahuotai/blob/316201afaaa54455035eb4ebfb2dca55a048a419/tests/pdd/mms-sources.test.ts#L675-L715)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`displayed_filters`、`pagination`、`observed_rows`、`skipped_rows`、`truncated` 和 `rows`。`displayed_filters` 包含控件当前显示的 `after_sale_status`、`applied_from` 和 `applied_to`，其中时间为北京时间的页面文本。控件未显示、无法识别或不可读的字段为 `null`。表单中的草稿也可能出现在筛选控件中。识别到唯一属于列表的分页器时，`pagination` 给出 `page` 和 `has_next`，无法确认的值为 `null`。`observed_rows` 包含可见售后卡片，`skipped_rows` 包括标识冲突、重复记录、不可识别卡片和超过 `max_rows` 的行。有遗漏时 `truncated` 为 `true`。

每行含字符串 `after_sale_id`、`order_id`，以及平台显示的 `after_sale_type`、`after_sale_status`、北京时间 `applied_at` 和整数分 `refund_amount_fen`。退款金额取自售后卡片的退款金额字段，仅展示申请退款金额时为 `null`。财务实际到账金额由结算报表核对。类型、状态、时间或金额无法确认时为 `null`。同一订单可对应多笔售后单。工具从列表自身的店铺标识、列表内明确的「店铺编号」，或每张可见售后卡片的店铺标识核对归属。`results` 表示读到可验证的售后单，`empty` 表示识别到已验证归属的列表空态。加载中、结构变化、缺少列表归属证据或可见行均无法确认时，`status` 为 `unrecognized`。店铺归属与登记会话冲突时返回 `IDENTITY_MISMATCH`，遇到人工验证时返回 `PLATFORM_VERIFICATION`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","displayed_filters":{"after_sale_status":"退款成功","applied_from":"2026-11-20 00:00:00","applied_to":"2026-11-30 23:59:59"},"pagination":{"page":2,"has_next":false},"observed_rows":1,"skipped_rows":0,"truncated":false,"rows":[{"after_sale_id":"90071992547409930001","order_id":"261129-123456789012345","after_sale_type":"仅退款","after_sale_status":"退款成功","applied_at":"2026-11-28 09:08:07","refund_amount_fen":0}]}
```

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"empty","displayed_filters":{"after_sale_status":null,"applied_from":null,"applied_to":null},"pagination":null,"observed_rows":0,"skipped_rows":0,"truncated":false,"rows":[]}
```

### 拼多多当前售后详情

在已登记 `pdd_shop` 会话的「售后工作台」打开一笔售后详情，然后调用 `pdd_shop_read_current_after_sale_detail`。最小请求为 `{}`。可用 `tab_id` 指定 Chrome 标签，或用 `after_sale_id` 核对页面售后单号。该编号为 1–30 位、无前导零的数字字符串。工具支持详情地址带唯一的 `id`，以及平台可选的 `orderSn`。它核对详情页的店铺标记、已载入文档、详情地址和页面可确认的关联订单。 [公开的详情页结构样本](https://github.com/am-stars/pddshangjiahuotai/blob/316201afaaa54455035eb4ebfb2dca55a048a419/tests/pdd/mms-sources.test.ts#L818-L850)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status` 和 `detail`。`status` 为 `result` 时，`detail` 包含 `after_sale_id`、`order_id`、`after_sale_type`、`after_sale_status`、`applied_at`、`refunded_at`、`refund_reason`、`requested_refund_fen` 和 `refund_amount_fen`。`after_sale_status` 取自详情的当前状态标题。时间保留北京时区页面所示的分钟或秒。`refunded_at` 只对应页面明确标注的退款成功或完成时间。`refund_reason` 为可识别的申请原因类别。`requested_refund_fen` 对应「申请退款金额」，`refund_amount_fen` 对应「退款金额」或「退款」，两者均为人民币整数分。退款字段按页面标签各自返回，资金到账以结算报表为准。无法确认的字段为 `null`。

详情加载中、缺少可归属的店铺或记录证据时，返回 `status: "unrecognized"` 和 `detail: null`。店铺冲突返回 `IDENTITY_MISMATCH`，已显示的单号、地址或请求单号冲突返回 `PAGE_CHANGED`。平台要求人工验证时返回 `PLATFORM_VERIFICATION`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"result","detail":{"after_sale_id":"90071992547409930001","order_id":"261129-123456789012345","after_sale_type":"仅退款","after_sale_status":"退款成功","applied_at":"2026-11-28 09:08:07","refunded_at":"2026-11-29 12:31","refund_reason":"商品破损","requested_refund_fen":9000,"refund_amount_fen":8800}}
```

### 拼多多商品列表与 SKU 库存

在已登记 `pdd_shop` 会话的「商品管理 → 商品列表」调用 `pdd_shop_read_current_products`，最小请求为 `{}`。`tab_id` 可指定 Chrome 标签，`max_rows` 为 1–200 的整数，默认 50。工具读取已加载的商品列表页，核对列表和店铺的归属。每行包含字符串 `product_id`、商品 `title`、以整数分表示的 `price_min_fen`、`price_max_fen` 和 `promotion_price_fen`，以及页面「总库存」列的 `total_stock`。单一价格的上下限相同。活动价只读独立的「活动价」标签。`total_stock` 为件数。列表同时返回所属分页 `pagination` 和明确显示的商品总数 `total_products`。 [商品列表与分页样本](https://www.cnblogs.com/amnotgcs/p/19506871#商品列表)

在同一商品列表页打开目标商品的规格与库存面板，调用 `pdd_shop_read_current_product_skus`。最小请求为 `{"product_id":"83071992547409930001"}`，商品编号是 1–30 位、无前导零的数字字符串。`tab_id`、`max_rows` 同商品列表工具。SKU 表与店铺的归属可以由面板、表格自身确认，也可通过当前店铺已验证商品行及明确指向面板的展开关联确认。每行返回 `sku_id`、商家 `sku_code`、规格名称和值 `specifications`、件数 `stock` 和 `available_stock`、整数分 `group_price_fen` 和 `single_price_fen`。`stock` 优先使用「当前库存」列，也可读取展示为单个数字的普通「库存」列。`editable_fields` 用这四个字段名标记哪些值来自可编辑控件，其中可能包含草稿。 [商品列表的库存弹窗示例](https://jingyan.baidu.com/article/851fbc37e459497f1f15aba5.html)

SKU 结果附 `product_id`、`total_skus`、`pagination` 和 `coverage`。`visible` 表示覆盖已展开的可读 SKU。`complete` 需要页面明确显示全部 SKU 总数，已读的独立记录数与其相同，并能确认没有截断、隐藏行或剩余分页。无法确认表格归属和结构时 `coverage` 为 `null`。这两个工具均返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`observed_rows`、`skipped_rows`、`truncated` 和 `rows`。`results` 表示读到行，`empty` 表示确认了该表的空态，`unrecognized` 表示无法确认归属或结构。`skipped_rows` 记录可见数据行中由于标识、去重、脱敏或行上限未返回的数量。有遗漏时 `truncated` 为 `true`。无法确认的数值或文本为 `null`。出现平台人工验证时返回 `PLATFORM_VERIFICATION`。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","pagination":{"page":1,"has_next":true},"total_products":171,"observed_rows":1,"skipped_rows":0,"truncated":false,"rows":[{"product_id":"83071992547409930001","title":"示例商品","price_min_fen":10900,"price_max_fen":10900,"promotion_price_fen":6890,"total_stock":0}]}
```

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","product_id":"83071992547409930001","pagination":null,"total_skus":2,"coverage":"visible","observed_rows":1,"skipped_rows":0,"truncated":false,"rows":[{"sku_id":"88071992547409930001","sku_code":"A-XL","specifications":[{"name":"颜色","value":"蓝色"}],"stock":12,"available_stock":7,"group_price_fen":990,"single_price_fen":1100,"editable_fields":["group_price_fen"]}]}
```

### 拼多多客服服务数据

在已经登记 `pdd_shop` 的标签中打开「多多客服 → 客服数据 → 服务数据」，调用 `pdd_shop_read_current_customer_service`。最小请求为 `{}`。可用可选字符串 `tab_id` 指定标签。工具识别当前页的「实时数据」和「数据总览」，沿用页面选定的统计范围。 [客服数据页公开界面样本](https://k.sinaimg.cn/n/sinakd20210128ac/91/w1560h931/20210128/0d2c-kiksqxf3836412.png/w700d1q75cms.jpg)

结果包含 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`realtime` 和 `history`。两个数据区分别核对归属并读取可见指标，识别不到的区返回 `null`。至少一个区的归属和指标标签可确认时，`status` 为 `results`，对应值可以为空。两个区均不可识别时为 `unrecognized`。出现店铺冲突时返回 `IDENTITY_MISMATCH`，遇到人工验证时返回 `PLATFORM_VERIFICATION`。

| 数据区 | 字段 | 页面来源和单位 |
|---|---|---|
| `realtime` | `updated_at_text` | 实时区更新时间，保留页面日期表述和时分秒 |
| `realtime` | `reply_rate` | 实时区的 08–23 点三分钟回复率，0 到 1 的比例 |
| `realtime` | `awaiting_reply_people` | 当前待回复人数，整数人 |
| `history` | `period_text`、`start_date`、`end_date` | 数据总览显示的统计周期和明确起止日期，起止日期为 `YYYY-MM-DD` |
| `history` | `consulted_people`、`manual_reply_required_people`、`handled_people` | 咨询人数、需人工回复的咨询人数、人工接待人数，均为整数人 |
| `history` | `manual_reply_rate` | 数据总览的三分钟人工回复率，0 到 1 的比例 |
| `history` | `average_response_seconds` | 平均人工响应时长换算为整数秒 |

缺少标签、重复或无法读成对应单位的字段返回 `null`，明确的零值保留。工具读取当前可见的指标卡，覆盖范围随页面已显示的指标而定。

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","realtime":{"updated_at_text":"今天 08:22:10","reply_rate":null,"awaiting_reply_people":0},"history":{"period_text":"2026-11-23 至 2026-11-29","start_date":"2026-11-23","end_date":"2026-11-29","consulted_people":1261,"manual_reply_required_people":50,"handled_people":50,"manual_reply_rate":0.7021,"average_response_seconds":207}}
```

### 拼多多流量看板

在已经登记 `pdd_shop` 的标签中打开「数据中心 → 流量数据 → 流量看板」，调用 `pdd_shop_read_current_traffic`。最小请求为 `{}`，可传可选字符串 `tab_id` 指定标签。工具读取当前显示的实时区与历史区，保留两组数据各自的时间。 [运营者公开页面样本](https://q6.itc.cn/q_70/images01/20240511/27d405ee5e8649ca9d55ceb56f63e9cc.jpeg)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`realtime` 和 `history`。至少一个区的归属与指标标签可确认时为 `results`，两个区均无法确认时为 `unrecognized`。无法确认的区或字段为 `null`，明确的零值保留。店铺冲突返回 `IDENTITY_MISMATCH`，遇到人工验证返回 `PLATFORM_VERIFICATION`。

| 数据区 | 字段 | 页面来源和单位 |
|---|---|---|
| `realtime` | `updated_at_text` | 实时区更新时间，保留页面日期表述和时分秒 |
| 两个数据区 | `shop_visitors`、`shop_views`、`product_visitors`、`product_views` | 店铺与商品的访客数和浏览量，分别为整数人和整数次 |
| `history` | `period_text`、`start_date`、`end_date` | 当前统计周期及明确起止日期，起止日期采用 `YYYY-MM-DD` |
| `history` | `formed_buyers`、`formed_orders` | 成团买家数和成团订单数，分别为整数人和整数单 |
| `history` | `formed_amount_fen`、`payment_per_buyer_fen`、`formed_value_per_visitor_fen` | 成团金额、支付客单价和成团 UV 价值，均为人民币整数分 |
| `history` | `payment_conversion_rate` | 支付转化率，0 到 1 的比例 |

```json
{"platform":"pdd_shop","tab_id":"tab","account_id":"4100265","shop_id":"16055093","status":"results","realtime":{"shop_visitors":0,"shop_views":0,"product_visitors":0,"product_views":0,"updated_at_text":"2026-11-30 16:32:27"},"history":{"shop_visitors":120,"shop_views":170,"product_visitors":90,"product_views":130,"period_text":"2026-11-29","start_date":"2026-11-29","end_date":"2026-11-29","formed_buyers":3,"formed_orders":4,"formed_amount_fen":10080,"payment_conversion_rate":0.025,"payment_per_buyer_fen":3360,"formed_value_per_visitor_fen":84}}
```

## 拼多多商品推广概览与单元报表

打开拼多多推广中心的商品推广概览页。通过 `merchant_platform_login` 登记 `pdd_ads`，然后用以下工具读取同一店铺。每个工具的最小请求均为 `{}`，可传 `tab_id` 指定标签。返回 `platform`、`tab_id`、`account_id`、`shop_id` 和 `shop_name`。`account_id` 是平台返回的操作者编号，`shop_id` 是推广店铺编号。两个编号均使用字符串。当前契约覆盖商家直接管理的推广店铺。响应中的报表或明细若明确属于另一店铺，返回 `IDENTITY_MISMATCH`。 [商品推广概览](https://yingxiao.pinduoduo.com/goods/report/promotion/overView) · [官方客户端接口映射](https://static.pddpic.com/ad-static/mains/_next/static/chunks/apiDefinition-3f188c08d874a4b7.js)

`pdd_ads_get_account_context` 在商品推广概览、推广详情、直播推广概览和账户报表页返回已核对的账号和店铺字段。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店"}
```

两个报表工具默认使用页面所选日期，也可同时传入 `start_date`、`end_date`。日期按北京时间和平台给当前店铺配置的可选范围处理。平台未给范围时，沿用日期控件的默认范围，从今天往前 91 天至今天。共有字段为日期、`timezone`、`currency`、`status`、`report_updated_at`、`filters`、`totals` 和 `has_stable_cost_smart_ad`。更新标记保留平台时间文本或毫秒时间戳文本。汇总直接采用平台报表提供的值，缺少汇总时为 `null`。当 `has_stable_cost_smart_ad` 为 `true` 时，平台对混合包含全店托管商品的汇总或趋势限制部分指标，工具按页面的全店托管列配置返回数据。平台未提供该标记时为 `null`。需要使用的场景列配置尚未就绪时，有指标的报表返回 `PAGE_READ_FAILED`。

页面显示人工验证，或本次读取收到验证响应及验证跳转时，返回 `PLATFORM_VERIFICATION` 并停止本次取数。在官网完成验证后，如果工具返回 `AUTH_EXPIRED`，用 `merchant_platform_login` 重新登记当前商家会话后再查报表。

`pdd_ads_get_goods_promotion_overview` 返回交易和投放汇总 `totals`、分日 `daily`、分时 `hourly`、查询版本 `query_version` 及查询截止小时 `end_hour`。各时间行含 `date` 和 `metrics`，分时行另含 `hour`。工具以当前标签已加载的报表视图确定版本。新版 `range_data` 沿用推广场景、推广编号、出价方式、分组及删除状态。旧版 `range_report` 按当前推广场景查询。缺少分日或分时数据时返回空数组，平台未给出的时间点不补零，`24:00` 作为日界占位排除。无任何指标和明细时 `status` 为 `empty`。 [概览组件实现](https://static.pddpic.com/ad-static/mains/_next/static/chunks/300-c7ed2ca9be7d5ab8.js)

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"has_stable_cost_smart_ad":false,"query_version":"range_data","end_hour":23,"filters":{"scenes_mode":1,"promotion_ids":[],"bid_type":null,"group_id":null,"deleted":null},"totals":{"impressions":"1000","clicks":null,"click_rate":"4.50","spend":"123.45","roi":null,"order_count":"12","cost_per_click":null,"order_rate":null,"transaction_amount":null,"cost_per_thousand_impressions":null,"shop_favorites":null,"product_favorites":null,"cost_per_order":null,"inquiries":null,"shop_favorite_cost":null,"shop_favorite_rate":null,"non_fan_spend":null,"non_fan_clicks":null,"average_order_amount":null,"order_marketing_spend":null,"marketing_spend":null,"net_transaction_amount":null,"net_order_roi":null,"net_cost_per_order":null},"daily":[],"hourly":[]}
```

`pdd_ads_list_goods_promotion_units` 读取概览页的数据明细表。可传 `page`（1–1000000）和 `page_size`（1–100），默认沿用当前页码和条数。范围包括当前场景、推广编号、分组、删除状态、搜索、出价策略及排序。`page` 和 `page_size` 是实际请求的页码和条数，`total_rows` 使用平台返回的条数，`has_next` 根据三者计算。平台给出总条数且返回行数与该页应有行数不一致时，返回 `PAGE_READ_FAILED`。平台缺少总条数时 `total_rows` 和 `has_next` 为 `null`。每行含推广编号及名称、商品编号及名称、场景编码、删除状态和 `metrics`。推广编号为必有字段，缺少其他行字段时返回 `null`。各行按自身推广场景的指标列返回，`group_id` 为 `"0"` 表示未分组。按分组查询明细时，默认按页面规则排除已删除推广。明细为空时 `status` 为 `empty`。 [原生明细表和分页](https://static.pddpic.com/ad-static/mains/_next/static/chunks/2650-271416222ca4be1a.js)

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"has_stable_cost_smart_ad":false,"page":2,"page_size":10,"total_rows":11,"has_next":false,"totals":null,"filters":{"scenes_mode":1,"promotion_ids":[],"group_id":null,"deleted":false,"search":"商品","plan_strategy":5,"sort_code":27,"sort_direction":"desc"},"rows":[{"promotion_id":"900719925474099362","promotion_name":"新品投放","goods_id":"900719925474099363","goods_name":"推广商品","scenes_mode":1,"deleted":false,"metrics":{"impressions":null,"clicks":null,"click_rate":null,"spend":"10.50","roi":null,"order_count":"0","cost_per_click":null,"order_rate":null,"transaction_amount":null,"cost_per_thousand_impressions":null,"shop_favorites":null,"product_favorites":null,"cost_per_order":null,"inquiries":null,"shop_favorite_cost":null,"shop_favorite_rate":null,"non_fan_spend":null,"non_fan_clicks":null,"average_order_amount":null,"order_marketing_spend":null,"marketing_spend":null,"net_transaction_amount":null,"net_order_roi":null,"net_cost_per_order":null}}]}
```

指标按报表原值输出为数值字符串。金额以元为单位，点击率、成交转化率和店铺收藏率使用平台的百分数，投产比使用倍数，计数使用次数或成交笔数。缺失或平台未开放的指标为 `null`，零值保留为字符串。推广支出、推广交易额、净交易额及成本分别返回，汇总范围由平台决定。 [原生指标和格式](https://static.pddpic.com/ad-static/mains/_next/static/chunks/670-f69b01211f3b0b84.js)

### 单个推广详情

`pdd_ads_get_goods_promotion_detail` 的最小请求为 `{}`。先从推广列表打开单个商品推广详情，等推广信息加载完成。工具核对浏览器地址、已加载详情和登记的店铺。可指定 `tab_id`，也可成对指定 `start_date`、`end_date`，日期范围与推广概览相同。 [推广详情组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/9474-e6fa9047686ada8c.js)

详情沿用概览的账号、日期、指标和趋势字段，`query_version` 为 `range_report`，`filters.scenes_mode` 为页面当前场景 `1` 或 `3`。`promotion` 含 `promotion_id`、`promotion_name`、`goods_id`、`goods_name`、最低在售拼团价 `group_price`（元）和删除标记 `deleted`。工具优先读取已核对店铺与推广编号的新报表资料。缓存资料须带有匹配的店铺标识。字段缺失或归属无法确认时，资料字段为 `null`。指标按当前场景的详情列配置开放，配置未就绪时返回 `PAGE_READ_FAILED`。受全店托管或分时限制的指标为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-29","timezone":"Asia/Shanghai","currency":"CNY","status":"empty","report_updated_at":null,"has_stable_cost_smart_ad":false,"query_version":"range_report","end_hour":23,"filters":{"scenes_mode":3},"totals":null,"daily":[],"hourly":[],"promotion":{"promotion_id":"1730012345678","promotion_name":"新品投放","goods_id":"900719925474099363","goods_name":"推广商品","group_price":"23.80","deleted":false}}
```

受控 Chrome 读取的非空示例

```json
{
  "pdd_ads_get_goods_promotion_detail":{"platform":"pdd_ads","tab_id":"tab","shop_name":"示例推广店","report_updated_at":"2026-11-30 08:00:00","has_stable_cost_smart_ad":false,"query_version":"range_report","start_date":"2026-11-23","end_date":"2026-11-29","end_hour":23,"account_id":"4005512","shop_id":"15192002","timezone":"Asia/Shanghai","currency":"CNY","totals":{"impressions":null,"clicks":"8","click_rate":null,"spend":"9007199254740990.12","roi":null,"order_count":null,"cost_per_click":null,"order_rate":null,"transaction_amount":null,"cost_per_thousand_impressions":null,"shop_favorites":null,"product_favorites":null,"cost_per_order":null,"inquiries":null,"shop_favorite_cost":null,"shop_favorite_rate":null,"non_fan_spend":null,"non_fan_clicks":null,"average_order_amount":null,"order_marketing_spend":null,"marketing_spend":null,"net_transaction_amount":null,"net_order_roi":null,"net_cost_per_order":null},"filters":{"scenes_mode":3},"status":"results","daily":[{"date":"2026-11-23","metrics":{"impressions":null,"clicks":null,"click_rate":null,"spend":"0","roi":null,"order_count":null,"cost_per_click":null,"order_rate":null,"transaction_amount":null,"cost_per_thousand_impressions":null,"shop_favorites":null,"product_favorites":null,"cost_per_order":null,"inquiries":null,"shop_favorite_cost":null,"shop_favorite_rate":null,"non_fan_spend":null,"non_fan_clicks":null,"average_order_amount":null,"order_marketing_spend":null,"marketing_spend":null,"net_transaction_amount":null,"net_order_roi":null,"net_cost_per_order":null}}],"hourly":[{"date":"2026-11-29","hour":8,"metrics":{"impressions":null,"clicks":"2","click_rate":null,"spend":null,"roi":null,"order_count":null,"cost_per_click":null,"order_rate":null,"transaction_amount":null,"cost_per_thousand_impressions":null,"shop_favorites":null,"product_favorites":null,"cost_per_order":null,"inquiries":null,"shop_favorite_cost":null,"shop_favorite_rate":null,"non_fan_spend":null,"non_fan_clicks":null,"average_order_amount":null,"order_marketing_spend":null,"marketing_spend":null,"net_transaction_amount":null,"net_order_roi":null,"net_cost_per_order":null}}],"promotion":{"promotion_id":"1730012345678","promotion_name":null,"goods_id":null,"goods_name":null,"group_price":null,"deleted":null}}
}
```

## 拼多多直播推广报表

在推广中心打开「直播推广报表」，通过 `merchant_platform_login` 登记 `pdd_ads`。三个工具的最小请求均为 `{}`，可传 `tab_id`。默认沿用页面统计区间，可同时传入 `start_date` 和 `end_date`，日期按北京时间和平台可选区间校验。店铺编号来自当前登记并经平台核对的推广账户。 [直播推广概览](https://yingxiao.pinduoduo.com/live/report/liveBroadcast/overView) · [官网直播推广组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/live/report/liveBroadcast/overView-519552c64796b7b9.js)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`start_date`、`end_date`、`timezone`、`currency`、`status`、平台更新标记 `report_updated_at`、指标目录 `metric_columns` 和汇总 `totals`。指标目录来自对应报表的官网场景配置，含 `key`、`label`、`unit` 和 `hourly_available`。`hourly_available` 表示配置允许按小时统计，所选日期有无分时行取决于平台响应。数值按指标键返回，单位为 `CNY`、`percent`、`ratio` 或 `number`。金额以元计，百分比省略百分号，保留小数精度和零值。平台缺少指标或分时不可用时，该指标为 `null`。平台缺少汇总时 `totals` 为 `null`。

`pdd_ads_get_live_promotion_overview` 使用直播推广的店铺汇总接口，额外返回查询截止小时 `end_hour`、托管指标限制标记 `has_stable_cost_smart_ad`、`daily` 和 `hourly`。日行含 `date` 和 `metrics`，小时行还含 `hour`。平台对托管混合报表限制指标时，受限值为 `null`。概览无指标和明细时 `status` 为 `empty`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-30","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"metric_columns":[{"key":"spend","label":"花费","unit":"CNY","hourly_available":true}],"totals":{"spend":"23.01"},"end_hour":10,"has_stable_cost_smart_ad":false,"daily":[{"date":"2026-11-30","metrics":{"spend":"23.01"}}],"hourly":[{"date":"2026-11-30","hour":8,"metrics":{"spend":"0"}}]}
```

`pdd_ads_list_live_promotion_units` 读取「推广直播间」标签的顶层明细，可用 `page`（1–1000000）和 `page_size`（1–100）覆盖页面分页。`filters` 回显直播间搜索、分组、删除状态、排序编码和方向。清除搜索后 `filters.search` 为 `null`。每行提供推广编号与名称、直播间编号与名称、推广和计划的删除标记、出价策略、出价（元）、目标投产比及 `metrics`。平台缺少可选字段时为 `null`。同一推广编号可出现在多行，工具按平台行保留顺序。输出还含 `page`、`page_size`、`total_rows`、`has_next` 和 `rows`。总条数未知时，`total_rows` 和 `has_next` 为 `null`。平台提供了总数但返回行数与所请求分页范围不符时返回 `PAGE_READ_FAILED`。明细为空时，`status` 为 `empty`。 [官网直播推广明细组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/8250-544556c6b69b8b73.js)

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"metric_columns":[{"key":"spend","label":"花费","unit":"CNY","hourly_available":true}],"totals":{"spend":"23.01"},"page":2,"page_size":10,"total_rows":11,"has_next":false,"filters":{"search":"直播间","group_id":null,"deleted":true,"sort_code":27,"sort_direction":"desc"},"rows":[{"promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":null,"deleted":true,"plan_deleted":false,"plan_strategy":5,"bid":"4.00","target_roi":"2.50","metrics":{"spend":"0.00"}}]}
```

`pdd_ads_list_live_promotion_sessions` 读取直播推广概览中「直播场次」标签的本店顶层明细，沿用页面日期、筛选、排序和分页，支持与推广直播间相同的日期和分页覆盖。返回相同的分页和筛选字段，指标目录和汇总取自直播场次报表。每行提供推广和直播间的编号与名称、推广删除标记 `deleted`、计划删除标记 `plan_deleted`、报表行标识 `report_row_id`、场次标题 `session_title`、平台开始和结束时间 `started_at` 和 `ended_at`，以及 `metrics`。报表行标识沿用平台表格的行键。时间返回平台文本或时间戳字符串，缺少的时间和标题为 `null`。同一推广下的多个场次按平台行保留。 [官网直播场次组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/8250-544556c6b69b8b73.js)

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"metric_columns":[{"key":"spend","label":"花费","unit":"CNY","hourly_available":true}],"totals":{"spend":"23.01"},"page":1,"page_size":10,"total_rows":1,"has_next":false,"filters":{"search":null,"group_id":null,"deleted":null,"sort_code":null,"sort_direction":null},"rows":[{"promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","deleted":false,"plan_deleted":false,"report_row_id":"live-row-1","session_title":"早场","started_at":"2026-11-30T09:00:00+08:00","ended_at":"2026-11-30T10:00:00+08:00","metrics":{"spend":"23.01"}}]}
```

## 拼多多直播推广管理

`pdd_ads_list_live_promotions` 的最小请求为 `{}`。在推广中心打开「直播推广」管理页的「推广直播间」列表，通过 `merchant_platform_login` 登记 `pdd_ads`。可传 `tab_id`，可成对提供 `start_date`、`end_date`，也可覆盖 `page`（1–1000000）和 `page_size`（10、20 或 50）。默认沿用页面的日期和分页。工具使用登记的直管推广店铺、页面搜索、筛选和排序。 [直播推广管理页](https://yingxiao.pinduoduo.com/live/list) · [官网列表组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/live/list-6f6fd08541f8c382.js)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、北京时间日期范围、`timezone`、`currency`、平台更新标记 `report_updated_at` 和 `status`。分页字段为 `page`、`page_size`、`total_rows` 和 `has_next`。页内无记录时 `status` 为 `empty`。缺少平台总条数时 `total_rows` 和 `has_next` 为 `null`。若平台提供总条数但返回行数不符合所请求分页范围，返回 `PAGE_READ_FAILED`。

`filters` 回显已提交的搜索词 `search`、推广状态编码 `promotion_status_codes`、出价策略编码 `plan_strategy_codes`、排序编码 `sort_code` 和方向 `sort_direction`。各行提供推广编号和名称、直播间编号和名称、平台推广状态 `promotion_status_code`、操作状态 `operation_status_code`、出价策略 `plan_strategy`、预算和出价，以及期间 `metrics`。

`daily_budget_limit` 保留平台给出的预算日限额原值。官网用 1000000 元这一编码表示「不限」，此时 `daily_budget_unlimited` 为 `true`。未提供可读限额时，两者均为 `null`。`daily_spend` 是平台用于预算提示的当日花费。

`net_conversion_enabled` 表示是否启用净成交口径，未知时为 `null`。按官网的主出价规则，策略 `5` 返回目标投产比 `target_roi`，其余策略返回成交出价 `conversion_bid`。另一主出价字段为 `null`。可选的关注出价 `focus_bid` 和深度观看出价 `deep_watch_bid` 分别返回。金额以元计，投产比为倍数，保留平台精度和零值。缺少的出价为 `null`。 [官网出价口径组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/1947-3724e8cff17d2b35.js) · [官网预算格式组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/8465-35a5f28bf176a370.js)

`metric_columns` 给出直播推广管理列表的官网可选指标目录，含 `key`、`label` 和 `unit`。页面「自定义数据项」勾选项决定页面可见列。单位为 `CNY`、`percent`、`ratio` 或 `number`。行指标和汇总 `totals` 使用目录的指标键。缺少指标值时为 `null`，平台缺少汇总对象时 `totals` 为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-23","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","status":"results","report_updated_at":null,"metric_columns":[{"key":"spend","label":"花费","unit":"CNY"}],"totals":{"spend":"23.01"},"page":1,"page_size":20,"total_rows":1,"has_next":false,"filters":{"search":"示例直播","promotion_status_codes":[6],"plan_strategy_codes":[],"sort_code":null,"sort_direction":null},"rows":[{"promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","promotion_status_code":6,"operation_status_code":0,"plan_strategy":5,"daily_budget_limit":"100.00","daily_budget_unlimited":false,"daily_spend":"0.00","net_conversion_enabled":true,"conversion_bid":null,"target_roi":"2.50","focus_bid":"0.00","deep_watch_bid":null,"metrics":{"spend":"23.01"}}]}
```

### 拼多多直播推广详情配置

`pdd_ads_get_live_promotion_settings` 的最小请求为 `{}`，可传 `tab_id`。从直播推广管理的「推广直播间」列表打开要读取的推广，等「推广详情」抽屉加载完成。工具沿用已登记的直管店铺和会话，从当前抽屉确认推广编号。平台详情未回显店铺编号时，工具重新读取当前列表页确认该推广的归属。当前页找不到该推广时返回 `AUTH_UNVERIFIED`，编号、直播间或店铺与平台回显不一致时返回 `IDENTITY_MISMATCH`。 [官网推广详情抽屉](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/live/list-6f6fd08541f8c382.js)

结果含 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`timezone`、`currency` 和 `promotion`。推广配置沿用上文列表的推广编号、直播间、状态、预算、出价和净成交字段。另有推广计划编号与名称 `plan_id`、`plan_name`，以及平台创建时间 `created_at` 和用于识别历史继承的创建时间 `history_created_at`。时间沿用平台文本或时间戳字符串。两个时间均可读且不同时，`inherits_previous_data` 为 `true`。

`budget_changes_today` 和 `budget_changes_remaining_today` 分别是北京时间当天已用和剩余预算调整次数。`focus_bid_enabled` 和 `deep_watch_bid_enabled` 沿用官网抽屉的开关规则。平台返回可选目标列表时，有对应出价目标为 `true`，无对应目标为 `false`。`traffic_assist_enabled` 和 `traffic_assist_status_code` 分别是极速起量开关和平台状态编码。缺少或无法确认的可选值为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","timezone":"Asia/Shanghai","currency":"CNY","promotion":{"promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","promotion_status_code":1,"operation_status_code":1,"plan_strategy":6,"daily_budget_limit":"1000000.00","daily_budget_unlimited":true,"daily_spend":"0.00","net_conversion_enabled":false,"conversion_bid":"1.23","target_roi":null,"focus_bid":"0.00","deep_watch_bid":null,"plan_id":"1730012345678","plan_name":null,"created_at":"1796000000000","history_created_at":"1795900000000","inherits_previous_data":true,"budget_changes_today":0,"budget_changes_remaining_today":5,"focus_bid_enabled":true,"deep_watch_bid_enabled":false,"traffic_assist_enabled":false,"traffic_assist_status_code":1}}
```

### 拼多多单个直播推广效果

`pdd_ads_get_live_promotion_performance` 的最小请求为 `{}`。从直播推广管理列表打开单个推广的「推广详情」，等抽屉的效果区间加载完成。可传 `tab_id`，也可成对覆盖 `start_date`、`end_date`，使用北京时间的 `YYYY-MM-DD`。默认沿用抽屉当前日期。工具先按详情配置的规则核对推广和店铺归属，再查询效果。详情缺少直播间编号时，可沿用归属回查确认的列表编号校验各期效果。效果接口以数字接收推广编号，编号须能无损表示为 JavaScript 安全整数。 [官网抽屉效果组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/8196-a018bb2f4de79ab8.js)

结果含 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`promotion_id`、`promotion_name`、`room_id`、`room_title`、`timezone`、`currency`、`granularity`、`metric_columns`、`current` 和 `comparison`。当前期为 `current`。开启对比时，`comparison` 使用官网当前对比日期。覆盖日期时按官网规则取前一个等长周期，超出可选起始日时顺延到平台起始日附近，两期可能重叠。页面关闭对比时 `comparison` 为 `null`。

两期分别返回 `start_date`、`end_date`、`end_hour`、`report_updated_at`、`status`、`totals`、`daily` 与 `hourly`。对比按当前期的截止小时查询。当前期和开启的对比期均为距今天不超过 30 个日历日的单日时，`granularity` 为 `hourly`，小时行含 `date`、`hour` 和 `metrics`。其余情况为 `daily`，日行含 `date` 和 `metrics`。未使用的粒度数组为空。

指标目录使用官网推广详情抽屉的配置，每个指标含 `key`、`label`、`unit` 和 `hourly_available`。单位及数值精度沿用直播推广报表。平台未提供的指标、小时不可用的指标为 `null`。趋势数组由接口实际返回的行组成，官网日趋势会将缺日补零显示。缺少汇总对象时 `totals` 为 `null`。没有非空汇总值且没有趋势行时，该期 `status` 为 `empty`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","promotion_id":"1730012345678","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","timezone":"Asia/Shanghai","currency":"CNY","granularity":"hourly","metric_columns":[{"key":"spend","label":"花费","unit":"CNY","hourly_available":true}],"current":{"start_date":"2026-11-30","end_date":"2026-11-30","end_hour":10,"report_updated_at":"1796000000000","status":"results","totals":{"spend":"23.01"},"daily":[],"hourly":[{"date":"2026-11-30","hour":8,"metrics":{"spend":"0"}}]},"comparison":{"start_date":"2026-11-29","end_date":"2026-11-29","end_hour":10,"report_updated_at":null,"status":"empty","totals":null,"daily":[],"hourly":[]}}
```

### 拼多多单个推广的直播场次

`pdd_ads_list_live_promotion_detail_sessions` 的最小请求为 `{}`。在直播推广管理列表打开目标推广的详情抽屉，选择「直播场次」。工具沿用已登记的商家会话，从当前抽屉确认推广和店铺归属。可传 `tab_id`，也可成对覆盖 `start_date`、`end_date`，使用北京时间的 `YYYY-MM-DD`。默认使用抽屉日期。 [官网直播场次组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/live/list-6f6fd08541f8c382.js)

可选参数 `query_title` 是长度最多 1000 字符的场次标题搜索词，`page` 为 1–1000000。默认读取未筛选的第一页，按官网默认顺序返回，每页最多 50 条。结果回显 `query_title`、`page`、`page_size`、`total_rows` 和 `has_next`。平台未回显总数时，后两项均为 `null`。页面无场次时 `status` 为 `empty`，`rows` 为空数组。平台只返回汇总对象时，工具保留汇总并返回空场次列表，空汇总对象中的配置指标值为 `null`。

结果另含 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`promotion_id`、`promotion_name`、`room_id`、`room_title`、`start_date`、`end_date`、`timezone`、`currency`、`metric_columns`、`totals` 和 `rows`。每行的 `report_row_id` 使用平台表格的行键。场次标题为 `session_title`，`started_at` 与 `ended_at` 保留平台时间文本或时间戳字符串。场次状态 `status` 取 `not_started`、`live`、`ended` 或 `deleted`。前三项分别表示未开始、直播中与已结束。官网将标题和起止时间均为空的行展示为已删除。未识别的状态或缺失字段为 `null`。

`metric_columns` 提供官网为该场次报表配置的指标目录，包含页面当前隐藏的列。目录项含 `key`、`label` 和 `unit`，供读取行中的 `metrics` 和平台返回的筛选汇总 `totals`。指标单位沿用直播推广报表。数值保留原精度和零值，缺少值为 `null`。缺少汇总时 `totals` 为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","start_date":"2026-11-29","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","page":2,"page_size":50,"total_rows":51,"has_next":false,"query_title":"晚场","status":"results","metric_columns":[{"key":"spend","label":"花费","unit":"CNY"}],"totals":{"spend":"23.01"},"rows":[{"report_row_id":"900719925474099355","session_title":"周日晚场","started_at":"2026-11-29T20:00:00+08:00","ended_at":"2026-11-29T21:00:00+08:00","status":"ended","metrics":{"spend":"0.00"}}]}
```

### 拼多多直播推广诊断

`pdd_ads_get_live_promotion_diagnosis` 的最小请求为 `{}`，可传 `tab_id`。在直播推广管理列表打开目标推广的详情抽屉，选择「推广诊断」。工具沿用已登记的直管店铺和商家会话，从当前抽屉确认推广和店铺归属。`diagnosis_date` 为发起查询时的北京时间日期，各模块的 `updated_at` 表示对应数据的更新时间。 [官网推广诊断组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/live/list-6f6fd08541f8c382.js)

结果含 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`promotion_id`、`promotion_name`、`room_id`、`room_title`、`timezone`、`diagnosis_date`、`status` 和 `modules`。成功查询且平台没有诊断项时，`status` 为 `empty`，`modules` 为 `[]`。

`modules` 按平台顺序返回。出价、预算和曝光竞争力的 `module_code` 分别为 `1`、`2` 和 `3`，`module` 分别为 `bid`、`budget` 和 `impression`。未识别的模块保留平台编码，`module` 为 `null`。`level` 是平台等级。官网将 1–2 级标为 `bad`（较差），3–8 级标为 `normal`（一般），9 级起标为 `great`（优秀）。缺少有效等级时 `rating` 为 `unknown`（暂无）。`lower_than_peer_percent` 是该推广低于相似推广的百分比，使用省略百分号的小数字符串。暂无等级或预算竞争力为 10 级时，该比例为 `null`。`updated_at` 保留平台时间文本或时间戳字符串。

`suggestion_code` 保留平台建议编码。曝光诊断还可返回建议等级 `suggested_level`，以及平台估算的竞争力增幅百分比 `estimated_competitiveness_gain_percent`。预算或曝光模块出现余额类建议时，`balance_notice` 提供平台余额提示文字。缺少的字段为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","timezone":"Asia/Shanghai","diagnosis_date":"2026-11-30","status":"results","modules":[{"module_code":3,"module":"impression","level":3,"rating":"normal","lower_than_peer_percent":"0","updated_at":"2026-11-30T09:30:00+08:00","suggestion_code":2,"suggested_level":7,"estimated_competitiveness_gain_percent":"20.125","balance_notice":null}]}
```

### 拼多多直播推广操作记录

`pdd_ads_list_live_promotion_operation_logs` 的最小请求为 `{}`。在直播推广管理列表打开目标推广的详情抽屉，选择「操作记录」。工具沿用已登记的直管店铺和商家会话，从当前抽屉确认推广归属。 [官网操作记录组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/8196-a018bb2f4de79ab8.js)

可传 `tab_id`、`page`（1–1000000）、`page_size`（10、20、50、100、200 或 300），或同时传 `start_date` 和 `end_date`。缺省值来自当前操作记录面板。日期以北京时间计算，返回 `available_start_date` 表示平台允许的起始日。平台未提供起始日时，使用当天向前 30 个自然日。超出范围的查询返回相应日期错误。

结果包含 `platform`、`tab_id`、`account_id`、`shop_id`、`shop_name`、`promotion_id`、`promotion_name`、`room_id`、`room_title`、`timezone`、查询日期、`available_start_date`、`filters`、分页、`status` 和 `rows`。`filters.operator_type_code` 对应全部（0）、商家（1）和系统（3）。`filters.operation_type_code` 对应全部（0）、添加（1）、更新（2）和删除（3）。两项筛选均沿用当前页面。

分页包含 `page`、`page_size`、`total_rows`、`total_threshold`、`total_over_threshold`、`lookahead_available_pages` 和 `has_next`。平台返回精确计数时提供 `total_rows`，缺少可选分页值时返回 `null`。超过计数阈值时，提供 `total_threshold` 并按平台公布的可访问页逐步读取。此时阈值和后续可读页数必须同时有效，超出平台可访问页返回 `REPORT_FILTER_INVALID`，读取较远的页面也受单次调用时限约束。每行依平台顺序返回 `operated_at`（时间文本或时间戳字符串）、`operator_name`、`module_type_code`、`operation_type_code` 和 `content`。缺失值为 `null`。文本命中已登记的 Cookie 值或常见的凭据赋值格式时，该字段也为 `null`。有效空页返回 `status: "empty"` 和 `rows: []`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","promotion_id":"900719925474099362","promotion_name":"示例直播","room_id":"900719925474099363","room_title":"示例直播间","timezone":"Asia/Shanghai","start_date":"2026-11-18","end_date":"2026-11-20","available_start_date":"2026-11-07","filters":{"operator_type_code":3,"operation_type_code":2},"page":1,"page_size":20,"total_rows":1,"total_threshold":null,"total_over_threshold":false,"lookahead_available_pages":null,"has_next":false,"status":"results","rows":[{"operated_at":"2026-11-20T09:30:00+08:00","operator_name":"系统","module_type_code":15,"operation_type_code":2,"content":"日限额调整为 0 元"}]}
```

## 拼多多每日账户流水

`pdd_ads_list_daily_account_flows` 的最小请求为 `{}`。在推广中心打开「账户报表」的每日流水，选择日期和筛选条件。沿用 `merchant_platform_login` 登记的 `pdd_ads` 会话，可传 `tab_id`、`page`（1–1000000）和 `page_size`（1–100）。默认沿用页面分页。支持商家直接管理的店铺。 [账户报表](https://yingxiao.pinduoduo.com/account/report) · [每日流水组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/account/report-66689850ed078f64.js)

输出回显操作者、店铺、北京时间日期范围和 `filters`。筛选含平台流水类型 `flow_type`、资金类型 `fund_type`、金额上下限 `amount_min`、`amount_max` 以及时间排序 `sort_direction`。`flow_type` 为 `3` 时查询全部流水。`page`、`page_size`、`total_rows` 和 `has_next` 描述当前页、平台总条数和是否可续页。当前页无流水时 `status` 为 `empty`，`rows` 为 `[]`。

每笔流水返回平台交易 ID、原始时间文本或时间戳字符串、流水和资金类型、是否计入、交易金额、余额及摘要。不同流水类型可能共用交易 ID。交易金额以元计，采用页面交易方向，收入、收入不计入和退款回充为正，其余流水为负。金额保留小数精度和零值。`summary` 保留接口按查询条件返回的收入、支出、退款和退款回充金额及笔数，网页会按流水类型选择显示的分项。平台缺少字段时返回 `null`。会话过期或需人工验证时沿用商品推广报表的处理方式。

平台可能先展示当日收入流水，次日补余额。当日支出预计次日 11 点前更新。 [日账单说明](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/account/report-66689850ed078f64.js)

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","start_date":"2026-11-12","end_date":"2026-11-30","timezone":"Asia/Shanghai","currency":"CNY","status":"results","page":2,"page_size":10,"total_rows":11,"has_next":false,"filters":{"flow_type":2,"fund_type":1,"amount_min":"0.00","amount_max":"28.12","sort_direction":"asc"},"rows":[{"transaction_id":"900719925474099366","created_at":"1796000000000","flow_type":2,"fund_type":1,"included":true,"amount":"-23.01","balance":"0.00","description":"推广消耗"}],"summary":{"income_amount":null,"income_count":null,"spend_amount":"123.45","spend_count":11,"refund_amount":null,"refund_count":null,"refund_recharge_amount":"0.00","refund_recharge_count":0}}
```

## 拼多多推广账户月账单

`pdd_ads_list_monthly_account_bills` 的最小请求为 `{}`。在已登记 `pdd_ads` 的推广中心标签打开「账户报表」并切换到「月账单」。可传 `tab_id`、`page`（1–1000000）和 `page_size`（1–100），默认沿用页面分页。每次读取一页直管店铺的月账单。 [账户报表](https://yingxiao.pinduoduo.com/account/report) · [月账单组件](https://static.pddpic.com/ad-static/mains/_next/static/chunks/pages/account/report-66689850ed078f64.js)

返回操作者、店铺、`timezone`、`currency`、`status`、`page`、`page_size`、平台账单总条数 `total_rows` 和续页标记 `has_next`。当前页没有账单时，`status` 为 `empty`，`rows` 为 `[]`。平台返回行数与总条数和分页范围不符时，返回 `PAGE_READ_FAILED`。`rows` 保持平台顺序，每行的 `month` 为北京时间账期 `YYYY-MM`。`opening_balance` 是上月余额，`closing_balance` 是本月余额，`income` 与 `spend` 是本月收入和总支出。金额采用平台提供的人民币元文本，保留零值与小数精度。页面说明通常支持查询 2025 年 1 月及以后的月收入，工具保留接口实际给出的金额，缺失时为 `null`。`refund_marked` 沿用页面的已退款标记，页面注明月余额不含已退款金额。

`funds` 提供平台本月有可读字段的资金明细，按现金 `cash`、红包 `red_packet`、虚拟金 `token`、津贴 `brand_red_packet` 的顺序返回。每项含 `fund_type`、相同的余额和收支字段，以及 `expired_red_packet_amount`。红包 `spend` 为红包花费，过期红包金额单独列出。虚拟金支出使用平台值，含平台计入的已过期金额。工具保留月账单提供的总支出和余额。缺失金额为 `null`。

```json
{"platform":"pdd_ads","tab_id":"tab","account_id":"4005512","shop_id":"15192002","shop_name":"示例推广店","timezone":"Asia/Shanghai","currency":"CNY","status":"results","page":1,"page_size":20,"total_rows":1,"has_next":false,"rows":[{"month":"2026-10","opening_balance":"100.00","closing_balance":"100.80","income":"12.50","spend":"11.70","refund_marked":false,"funds":[{"fund_type":"cash","opening_balance":"96.80","closing_balance":"100.80","income":"12.50","spend":"8.50","expired_red_packet_amount":null},{"fund_type":"red_packet","opening_balance":"3.20","closing_balance":"0.00","income":"0.00","spend":"2.20","expired_red_packet_amount":"1.00"}]}]}
```

## 小红书灵犀搜索洞察

打开灵犀「搜索洞察」，用 `merchant_platform_login` 传入 `{"platform":"xhs_lingxi","tab_id":"浏览器标签 ID"}`。登记通过页面的请求客户端读取账号和选中的品牌，由项目共用 Cookie 管理器保存本机会话。四个搜索洞察工具在查询前后核对账号和所选品牌，并要求搜索洞察权限。上下游词和长尾词工具还要求对应报表的权限。切换账号或品牌后在对应标签重新登记。 [灵犀搜索洞察](https://idea.xiaohongshu.com/idea/creativity/searchInsight) · [官方报表组件](https://fe-static.xhscdn.com/formula-static/ads-idea/public/resource/js/async/89349.2bc86c70.js)

`xhs_lingxi_read_current_report` 的最小请求为 `{}`。支持 `tab_id`、`report_title` 和 `max_rows`。读取搜索洞察页已经加载的「关键词热度」表格，返回通用报表字段和可空的 `brand_id`。有品牌时核对报表的品牌归属，未选择品牌时核对报表声明的账号。归属无法确认时 `status` 为 `unrecognized`，明确冲突时返回 `IDENTITY_MISMATCH`。缺少搜索洞察权限时返回 `PERMISSION_DENIED`，平台要求人工验证时返回 `PLATFORM_VERIFICATION`。

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","store_id":null,"report_title":"关键词热度","status":"results","columns":["关键词","搜索热度"],"rows":[["保湿","0"]],"truncated":false,"pagination":null}
```

`xhs_lingxi_get_search_context` 的最小请求为 `{}`，可用 `tab_id` 指定已登记的搜索洞察标签。返回 `platform`、`tab_id`、`account_id`、`brand_id` 和 `status`。未提供品牌时 `brand_id` 为 `null`。有可选类目时 `status` 为 `results`，否则为 `empty`。`available_date` 为数据截止日，`earliest_daily_date` 为日粒度查询的最早可选日期，日期未提供时为 `null`。`max_day_window` 为平台的单次查询天数上限，日期仍须处于可选区间。`categories` 保留类目树顺序，每项含 `code`、`name`、`parent_code` 和 `selectable`。`sort_indexes`、`top_sizes` 返回可用排序和条数，各项包含 `code` 和 `name`。所有编码用字符串表示，名称缺失时为 `null`。

`xhs_lingxi_get_related_search_words` 的最小请求为 `{"category_codes":["101"]}`，可用 `tab_id` 指定标签。`category_codes` 接受 1 至 50 个不同的可选类目，一次最多跨三个一级行业，同一类目的祖先和后代不能同时选择。`keywords` 可传至多 20 个不同的单行关键词，要求关键词查询权限，并先通过平台校验。省略时按选定类目查询。`start_date` 与 `end_date` 使用 `YYYY-MM-DD`，成对传入且均计入窗口。默认取截至 `available_date` 的最近七个可选日，达到平台天数上限时缩短。`sort_index` 和 `top_size` 默认采用各自的首个可用选项，`brand_words_only` 默认 `false`。没有类目或关键词查询权限时返回 `PERMISSION_DENIED`，筛选或日粒度不符合目录或报告时间范围时返回 `REPORT_FILTER_INVALID`。

返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`available_date`、`start_date`、`end_date` 和 `timezone`。查询条件由 `category_codes`、`keywords`、`sort_index`、`top_size` 和 `brand_words_only` 回显。`upstream`、`downstream` 各包含 `rank`、`keyword`、`value_text` 和 `details`，其中 `rank` 是平台结果中的位置，`details` 的每项包含 `label` 和 `value_text`。指标文本保留零值、百分比和近似单位，缺值返回 `null`。有方向无数据时该方向为 `[]`，两侧均无数据时 `status` 为 `empty`。

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","status":"results","available_date":"2026-11-23","earliest_daily_date":"2026-08-25","max_day_window":15,"categories":[{"code":"beauty","name":"美妆个护","parent_code":null,"selectable":true},{"code":"101","name":"护肤","parent_code":"beauty","selectable":true}],"sort_indexes":[{"code":"searchNum","name":"搜索量"}],"top_sizes":[{"code":"10","name":"前10"}]}
```

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","status":"results","available_date":"2026-11-23","start_date":"2026-11-17","end_date":"2026-11-23","timezone":"Asia/Shanghai","category_codes":["101"],"keywords":["抗皱&面霜"],"sort_index":"searchNum","top_size":"10","brand_words_only":false,"upstream":[{"rank":1,"keyword":"补水 & 面霜","value_text":"0","details":[{"label":"增长率","value_text":"7.0%"}]}],"downstream":[{"rank":1,"keyword":"保湿","value_text":"1.2万","details":[]}]}
```

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","status":"empty","available_date":"2026-11-23","start_date":"2026-11-17","end_date":"2026-11-23","timezone":"Asia/Shanghai","category_codes":["101"],"keywords":[],"sort_index":"searchNum","top_size":"10","brand_words_only":false,"upstream":[],"downstream":[]}
```

### 灵犀长尾词与需求属性

`xhs_lingxi_list_search_words` 和 `xhs_lingxi_get_demand_attributes` 的最小请求均为 `{"category_codes":["101"]}`。类目从搜索洞察上下文选择。可选的 `tab_id`、`keywords`、`start_date` 和 `end_date` 使用与上下游词相同的规则。两个工具都会回显 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`available_date`、`start_date`、`end_date`、`timezone`、`category_codes` 和 `keywords`。数据截止日来自平台目录，日期按北京时间查询。 [官网搜索洞察组件](https://fe-static.xhscdn.com/formula-static/ads-idea/public/resource/js/async/89349.2bc86c70.js)

长尾词工具要求热门搜索词权限。`ranking` 默认 `popular`，可选 `rising` 读取飙升词。`structured` 默认 `false`，仅在后台开放结构化搜索词且所选类目来自同一支持行业时可设为 `true`。`top_size` 使用长尾词榜目录，优先采用平台预选条数。账号仅可读取普通热门词榜时，`top_sizes` 只提供固定的默认条数。`attribute_codes` 可传 1 至 50 个不同的可选属性编码，要求词榜属性筛选权限。省略时用平台预选的属性，预选「全部」时展开为可用的叶子属性。返回 `ranking`、`structured`、`top_size`、`top_sizes`、`attribute_codes`、`attributes` 和 `rows`。`top_sizes` 各项包含 `code` 和 `name`。`attributes` 各项还包含 `parent_code` 和 `selectable`。无属性筛选权限时，`attribute_codes` 与 `attributes` 均为 `[]`。每行包含按平台顺序计算的 `rank`、`keyword`、`value_text` 与 `details`。结构化榜可能包含属性组名称。`details` 各项含 `label` 和 `value_text`。工具携带所选条数发起一次查询，返回平台提供的榜单行。空榜为 `status: "empty"` 和 `rows: []`。

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","status":"results","available_date":"2026-11-23","start_date":"2026-11-17","end_date":"2026-11-23","timezone":"Asia/Shanghai","category_codes":["101"],"keywords":[],"ranking":"popular","structured":false,"top_size":"50","top_sizes":[{"code":"50","name":"前50"}],"attribute_codes":["201"],"attributes":[{"code":"201","name":"保湿","parent_code":null,"selectable":true}],"rows":[{"rank":1,"keyword":"敏感肌保湿面霜","value_text":"0","details":[{"label":"搜索量","value_text":"9007199254740993"}]}]}
```

需求属性工具默认读取 `sort_indexes` 中第一项指标和一级属性。`dimension_index` 使用上下文的指标编码。`attribute_level` 使用字符串 `"1"` 或 `"2"`。`attribute_code` 可用本次类目、指标和层级的占比行返回的编码，省略时读取全部属性。`compare_last_year` 默认 `false`，设为 `true` 时请求去年同期趋势。结果回显以上四项，未指定属性时 `attribute_code` 为 `null`。

`proportions` 含图表 `title` 和 `groups`，每组含可空 `label` 和 `rows`。每行提供属性的 `attribute_code`、`parent_attribute_code`、`label`、`value_text` 和 `details`。无平台编码、上级归属或指标值时返回 `null`。`trends` 含图表 `title` 和 `series`，每组序列含 `label`、`axis_name` 及 `points`。每点包括平台横轴文本 `axis_label`、`value_text` 和 `peak_flag`。原始零值、百分比、近似值和精度保留为文本。横轴、值或峰值标记缺失时为 `null`。两图均无数据时，`status` 为 `empty`。工作台会将小占比折叠到「其他属性」，这里保留平台报表返回的属性行。

```json
{"platform":"xhs_lingxi","tab_id":"tab","account_id":"7220000000000000919","brand_id":"8050000000000000123","status":"results","available_date":"2026-11-23","start_date":"2026-11-17","end_date":"2026-11-23","timezone":"Asia/Shanghai","category_codes":["101"],"keywords":[],"dimension_index":"searchNum","attribute_level":"1","attribute_code":null,"compare_last_year":false,"proportions":{"title":"搜索量占比","groups":[{"label":"功效","rows":[{"attribute_code":"201","parent_attribute_code":null,"label":"保湿","value_text":"65.2%","details":[{"label":"搜索量","value_text":"0"}]}]}]},"trends":{"title":"各属性词搜索趋势","series":[{"label":"保湿","axis_name":"本期","points":[{"axis_label":"2026-11-17","value_text":"0","peak_flag":false}]}]}}
```

## 抖音罗盘活动大屏

在项目管理的 Chrome 中打开经营版活动大屏，选择店铺，再调用 `merchant_platform_login`，传入 `{"platform":"douyin_compass","tab_id":"浏览器标签 ID"}`。登记时核对经营版账号接口返回的店铺 ID 与活动大屏的店铺 ID，再由项目共用 Cookie 管理器保存会话。登记结果中的 `accountId` 是罗盘活动大屏的店铺 ID。切换店铺或 Cookie 变更后，在所用标签重新登记。 [罗盘经营版活动大屏](https://compass.jinritemai.com/screen/activity) · [经营版账号组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/static/js/2935.7fc04d4c.js)

`douyin_compass_list_activities` 的最小请求为 `{}`，可传 `tab_id`。返回 `platform`、`tab_id`、`shop_id` 和 `activities`。目录保持平台顺序，每项包含 `activity_id`、`activity_name`、`start_at` 和 `end_at`。ID 为十进制字符串，时间为 UTC ISO 8601。不可用的名称或时间为 `null`。目录为空时返回 `[]`，超过 200 项时返回 `PAGE_RESULT_TOO_LARGE`。 [经营版公开活动目录](https://compass.jinritemai.com/compass_api/config_center/activity_list?scene_id=101)

```json
{"platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","activities":[
  {"activity_id":"11260831000090","activity_name":"示例活动","start_at":"2026-11-01T00:00:00.000Z","end_at":"2026-11-12T00:00:00.000Z"}]}
```

`douyin_compass_get_activity_overview` 的最小请求为 `{"activity_id":"11260831000090"}`，可传 `tab_id`。从活动目录选择 ID。工具读取该活动的当前阶段和所选店铺的累计指标。`phase` 可为 `not_started`、`ongoing`、`awaiting_data` 或 `ended`。活动尚未开始时，`status` 为 `not_started`，`metrics` 和 `updated_at` 均为 `null`。读取到任一指标时，`status` 为 `results`。指标缺失时对应字段为 `null`，可核对的零值保留。全部指标缺失时 `status` 为 `empty`，`metrics` 为 `null`。 [活动大屏报表及阶段处理](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/ecom/compass/screen/activities/pages/index/index.84574df7.js)

`paid_amount_fen` 为活动累计用户支付金额，单位为人民币分。进行中和等待数据时读取累计金额 `gmv`，结束后读取结算视图的累计金额 `pay_amt`。`exposed_users` 和 `paid_orders` 从页面独立指标组读取，分别为商品曝光人数和成交订单数。`updated_at` 由该报表的平台更新时间转换为 UTC ISO 8601，缺失时为 `null`。目录或概览遇到权限拒绝时返回 `PERMISSION_DENIED`，店铺或活动归属错配时返回 `IDENTITY_MISMATCH`。详情明确返回空值时，概览返回 `REPORT_FILTER_INVALID`。 [活动大屏的阶段和指标分组](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/ecom/compass/screen/activities/pages/index/index.84574df7.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993",
  "activity_id":"11260831000090","activity_name":"示例活动",
  "start_at":"2026-11-01T00:00:00.000Z","end_at":"2026-11-12T00:00:00.000Z",
  "phase":"ended","status":"results","updated_at":"2026-11-12T00:05:00.000Z",
  "metrics":{"paid_amount_fen":12345,"exposed_users":240,"paid_orders":10}
}
```

## 抖音罗盘当前商品榜单

支持官网旧版 Ecom 与新版 Aurora 表格、筛选和分页组件。`item_name` 是商品名：当明确可见的商品名称纯文本叶节点仅由 CSS 单行省略号截断时，取该字段的完整原文并检查凭据脱敏；隐藏节点或其他裁剪不使用此方式。金额、比例、区间等指标仍只读取完整可见文案。新版行业类目选择框仅在可见纯文本叶节点自身横向省略、文字高度完整且祖先未额外裁剪时，核对原生 `title` 与文本一致后回显完整类目；其他筛选字段不使用此回退。

打开经营版「商品排行」或「商品榜单」页面，用 `merchant_platform_login` 传入 `platform: "douyin_compass"` 和页面的 `tab_id`。工具沿用活动大屏使用的店铺校验及 Cookie 快照。登记同时核对两类报表的固定页面和接口路径。`shop_id` 是观看榜单的店铺，行内 `shop_name` 是上榜商品的来源。 [商品排行](https://compass.jinritemai.com/shop/chance/product-rank) · [商品榜单](https://compass.jinritemai.com/shop/chance/rank-product) · [官方页面路由](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/shop_market/static/js/main.4a2e8063.js)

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

## 抖音罗盘店铺成交与商品流量

店铺经营、商品、直播和短视频报表的固定只读 GET 复用当前官网页面的原生 `fetch`，由官网处理浏览器认证，不复制或构造签名。请求拦截器要求业务路径、方法与全部业务参数保持一致且键唯一，仅允许官网追加已观察到的认证参数名；未知附加参数、重复键及伪造无请求结果均拒绝。验证、登录、权限和环境风险响应在交付原生客户端前停止，避免其自动重试；普通用户页面请求不带工具标记且不属于工具调用链时不受影响。账号身份读取继续使用隔离环境，Cookie/主体校验保持一致。

金额指标按平台编码区分：`income_amt` 为成交金额，`pay_amt` 为用户支付金额；`refund_amt` 为成交退款金额（退款时间），`rfndsuc_amt` 为退款金额（退款时间）。金额保留 `currency_fen` 单位，展示人民币元时除以 100。2026-12-02 授权新版首页核对了这些字段的昨日金额；编码与数值保持不变，仅纠正无展示名时的标签回退，避免把不同口径误认为同一指标。

在项目管理的 Chrome 中打开罗盘经营首页或商品流量分析页，选择店铺，通过 `merchant_platform_login` 登记 `douyin_compass` 会话。工具与活动大屏和商品榜单共用店铺及 Cookie 快照，各自选择匹配的报表标签。新报表路径的 Cookie 与本机快照不一致时，在对应标签重新登记。 [罗盘经营首页](https://compass.jinritemai.com/shop) · [商品流量分析](https://compass.jinritemai.com/shop/commodity/traffic-analysis)

三个工具的最小请求是 `{}`。可传 `tab_id` 指定对应报表标签。`period` 可选 `last_day`、`last_7_days`、`last_30_days`，默认 `last_day`。也可成对提供 `start_date`、`end_date` 指定同一自然日或获该报表支持的自定义范围。明确日期使用 `YYYY-MM-DD`，与 `period` 二选一。统计日按北京时间计算。自定义范围的人数指标按平台规则逐日相加。各报表独立查询可用日期和周期，越界或平台未开放的周期返回 `REPORT_FILTER_INVALID`。 [经营首页周期配置](https://compass.jinritemai.com/compass_api/config_center/data_range_v2?data_type=homepage_core_data_qianchuan&path=%2Fshop) · [新版经营首页周期配置](https://compass.jinritemai.com/compass_api/config_center/data_range_v2?data_type=shop_transaction_overview_v3&path=%2Fshop) · [商品流量周期配置](https://compass.jinritemai.com/compass_api/config_center/data_range_v2?data_type=product_flow_analysis&path=%2Fshop%2Fcommodity%2Ftraffic-analysis)

| 工具 | 入参和指标 |
|---|---|
| `douyin_compass_get_shop_transactions` | 可选 `operate_type` 为 `all`、`self_operated` 或 `partner`，默认 `all`。读取普通经营概况中的成交、曝光点击、退款、补贴及预售指标。V2 从看板已选项和店铺指标分组中取支持的指标，V3 使用看板已选项。服务商专用指标配置留待对应页面核对。 |
| `douyin_compass_get_product_traffic` | 按店铺配置请求指标，返回商品流量分析在该周期实际提供的指标及其值，保留报表的指标名称和顺序。`trend_metrics` 给出平台为该周期提供的趋势指标目录，每项含 `code` 和 `label`。 |
| `douyin_compass_get_product_traffic_trend` | 可选 `metric_codes`，接受一到两个来自同一周期流量概览 `trend_metrics` 的 `code`，默认读取该目录的前两项。点位 `label` 沿用平台图表横轴。平台提供扩展刻度时，序列也保留这些点。 |

经营概况根据首页唯一可见的看板标记选择 V2 或 V3。调用时没有可见标记或同时出现两个，返回 `PAGE_READ_FAILED`。读取中途标记变化，返回 `PAGE_CHANGED`。经营概况、流量卡片、流量趋势、指标目录和日期配置均为只读。 [经营首页报表实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/shop_home/static/js/async/shop_home.2b4b57d6.js) · [商品流量页面实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/shop_product_flow_analysis.63c8088a.js)

共同出参含 `platform`、`tab_id`、`shop_id`、`status`、`start_date`、`end_date`、`latest_available_date`、`timezone` 和 `period_type`。`timezone` 为 `Asia/Shanghai`，`period_type` 为相对周期、`day` 或 `custom`。成交报表同时返回 `operate_type`。成交和流量概览的 `metrics` 每项含 `code`、`label`、`unit`、`value`、`value_text`。趋势返回 `series`，每项含 `code`、`label`、`points`，点含 `label`、`unit`、`value`、`value_text`。

`currency_fen` 为人民币分，`ratio` 是比例小数，例如 `0.04` 对应 4%，`number` 为罗盘数值单位，`text` 为平台文本，`time` 为平台时间单位。单位不明时为 `null`。可确认的零值保留为 `0`，脱敏区间等平台文本放在 `value_text`。无可读数据时，`status` 为 `empty` 且 `metrics` 或 `series` 为空数组。图表允许空点。页面会话变化、数据权限、人工验证和返回的店铺或日期不一致使用项目统一错误码。 [平台指标格式化实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/1618.895908a2.js)

```json
{"platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results","operate_type":"all",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","metrics":[{"code":"pay_amt","label":"用户支付金额","unit":"currency_fen","value":19900,"value_text":null}]}
```

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-20","end_date":"2026-11-26","latest_available_date":"2026-11-26",
  "timezone":"Asia/Shanghai","period_type":"last_7_days",
  "metrics":[{"code":"product_show_ucnt","label":"商品曝光人数","unit":"number","value":120,"value_text":null}],
  "trend_metrics":[{"code":"product_show_ucnt","label":"商品曝光人数"}]
}
```

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"empty",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26",
  "timezone":"Asia/Shanghai","period_type":"last_day","series":[]
}
```

受控 Chrome 读取的非空示例

```json
{
  "douyin_compass_get_product_traffic_trend":{"platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","period_type":"last_day","timezone":"Asia/Shanghai","status":"results","series":[{"code":"product_pay_ucnt","label":"商品成交人数","points":[{"label":"11/26","unit":"number","value":1,"value_text":null}]}]}
}
```

### 抖音罗盘商品流量来源

两个工具都在罗盘经营版商品流量分析页使用已登记的 `douyin_compass` 会话。最小请求都是 `{}`，共用商品流量报表的 `tab_id`、`period`、`start_date` 与 `end_date`。`source` 可选 `all`、`self_live`、`self_product_card`、`self_short_video` 或 `partner_creator`，默认为 `all`。自营商品卡可传 `split` 为 `promotion`（推广时间段，默认）或 `channel`（渠道），其余来源省略该字段。 [来源报表组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/890.32c5f5a0.js) · [只读接口定义](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/5498.0b8a1891.js)

共同出参沿用商品流量的 `platform`、`tab_id`、`shop_id`、`status`、`start_date`、`end_date`、`latest_available_date`、`timezone` 和 `period_type`，另返回实际 `source` 与 `split`。其他来源的 `split` 为 `null`。指标保持罗盘顺序，含 `code`、`label`、`unit`、`value` 与 `value_text`。显式零值和平台遮蔽文本保留，缺值语义沿用流量概览。

`douyin_compass_get_product_traffic_source_funnel` 返回 `stages` 与 `conversions`。各最多三项，取平台漏斗定义的阶段与对应转化指标，顺序与罗盘一致。分母取平台原始统计口径。缺少可用值时 `status` 为 `empty`。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","source":"all","split":null,
  "stages":[{"code":"product_show_ucnt","label":"商品曝光人数","unit":"number","value":130,"value_text":null}],
  "conversions":[{"code":"product_click_pay_ucnt_ratio","label":"点击成交转化率","unit":"ratio","value":0,"value_text":null}]
}
```

`douyin_compass_list_product_traffic_sources` 可用当前视图已配置的 `sort_metric` 排序，默认首项指标，`sort_direction` 默认 `descending`，也可传 `ascending`。自营直播、短视频和合作达人可传 `page`（从 1 开始，最大 10000），原生每页 5 项。全部及自营商品卡按返回渠道读取，省略 `page`。`sort` 返回实际指标和方向，无可用指标时为 `null`。`pagination` 仅用于可翻页来源，含 `page`、`page_size`、`total_rows` 和 `has_next`。平台缺少精确总数时 `total_rows` 为 `null`，空页 `has_next` 为 `false`，有行时为 `null`。

明细 `rows` 为平台可用行，至多 250 行。`channel_path` 按从父到子的顺序保留返回中的渠道标签，无渠道时为空数组。平台在自营商品卡首批返回的子渠道也列出。自营直播、短视频或合作达人行有 `entity` 时，包含可为空的 `id`、`title` 和 `time_text`。`time_text` 保留平台文字。每行 `metrics` 对应平台实际返回且当前视图已配置的指标。无可读行时返回 `status: "empty"` 和 `rows: []`。报表范围和页码回显变化返回 `PAGE_CHANGED`，店铺变化返回 `IDENTITY_MISMATCH`。平台要求验证时返回 `PLATFORM_VERIFICATION` 并停止请求。 [明细与渠道树](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/890.32c5f5a0.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","source":"self_short_video","split":null,
  "sort":{"metric":"product_show_ucnt","direction":"descending"},
  "pagination":{"page":1,"page_size":5,"total_rows":1,"has_next":false},
  "rows":[{"channel_path":[],"entity":{"id":"900719925474099301","title":"样本短视频","time_text":"2026-11-20 08:30"},
    "metrics":[{"code":"product_show_ucnt","label":"商品曝光人数","unit":"number","value":130,"value_text":null}]}]
}
```

### 抖音罗盘商品流量去向

工具沿用商品流量分析页的罗盘登录登记和周期校验。三个工具的最小请求均为 `{}`，可传同一组 `tab_id`、`period`、`start_date` 和 `end_date`。共同出参为 `platform`、`tab_id`、`shop_id`、`status`、`start_date`、`end_date`、`latest_available_date`、`timezone` 和 `period_type`。 [流量去向官方视图](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/4989.5db1130a.js) · [去向专用只读接口](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/5498.0b8a1891.js)

`douyin_compass_get_product_traffic_loss` 返回整体流失人数 `metric`、相对上周期的 `change_from_previous` 和平台指标说明 `hint`。`metric` 包含流量指标的 `code`、`label`、`unit`、`value` 与 `value_text`，对照值只有后三项。平台缺项时对应字段为 `null`。保留零值和负的环比，比例单位为小数。整体流失及上周期对照采用罗盘口径。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-20","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_7_days","metric":{"code":"flow_out_ucnt","label":"流失人数","unit":"number","value":0,"value_text":null},
  "change_from_previous":{"unit":"ratio","value":-0.04,"value_text":null},"hint":null
}
```

`douyin_compass_list_product_traffic_loss_categories` 返回可用于同一统计期商品去向查询的 `categories`。每项为十进制字符串 `id`、平台类目 `name` 和可为空的 `parent_id`，按平台父类目及子类目的先后顺序返回。无可用类目时返回 `status: "empty"`、`categories: []`。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","categories":[{"id":"10","name":"家居","parent_id":null},
    {"id":"900719925474099309","name":"家居用品","parent_id":"10"}]
}
```

`douyin_compass_list_product_traffic_loss_products` 可传同一周期目录中的 `category_ids`，接受 1 至 20 个不同类目，省略时返回全部类目。按流失人数 `sort_direction` 排序，可为 `descending`（默认）或 `ascending`。页码 `page` 从 1 开始，上限 10000，每页 5 行。返回请求类目、排序、`pagination` 和 `rows`。`pagination` 的字段及缺值规则与商品来源明细相同。

每行 `product` 是流量流失去向商品，`same_category_products` 为平台在该行展示的最多五个本店同类目在售商品。商品含可为空的 `id`、`title`、人民币分 `price_fen` 和可为空的 `price_text`。平台以区间或文本显示价格时放在 `price_text`。去向商品缺失时 `product` 为 `null`。`loss` 是按该商品统计的流失人数指标，缺失时为 `null`。无可读行时 `rows` 为空。店铺不匹配、日期或分页错配及平台人工验证使用通用错误码。 [流失去向商品和本店同类目商品](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/4989.5db1130a.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","category_ids":["900719925474099309"],"sort_direction":"ascending",
  "pagination":{"page":2,"page_size":5,"total_rows":6,"has_next":false},
  "rows":[{"product":{"id":"900719925474099320","title":"去向商品","price_fen":899,"price_text":null},
    "loss":{"code":"flow_out_ucnt","label":"流失人数","unit":"number","value":24,"value_text":null},
    "same_category_products":[{"id":"900719925474099322","title":"本店商品","price_fen":null,"price_text":"¥10~20"}]}]
}
```

### 抖音罗盘商品流量转化

在商品流量分析页共用已登记的罗盘商家会话和报表周期。两个工具均接受 `tab_id`、`period` 或成对的 `start_date`、`end_date`，返回 `platform`、`tab_id`、`shop_id`、`status`、`start_date`、`end_date`、`latest_available_date`、`timezone` 和 `period_type`。两者额外返回实际 `source` 与 `delivery_period`。 [转化组件及筛选](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/209.789b3b7b.js) · [原生只读请求](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/5498.0b8a1891.js)

`douyin_compass_list_product_traffic_conversion_filters` 查询当前转化视图可到达的对象，最小请求 `{"source":"self_product_card"}`。`source` 接受 `self_live`、`self_product_card`、`self_short_video` 或 `partner_creator`。直播、短视频、达人查询需要 1 至 80 字符的名称或 ID `keyword`。商品卡省略关键词，可选 `delivery_period` 为 `all` 或 `no_delivery`（非投放时段），默认 `all`。返回最多 200 个 `filters`。每项含当前报表的可复用编码 `id`、标签 `label` 和可为空的附加说明 `detail`。空结果时 `filters` 为 `[]`。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","source":"self_product_card","delivery_period":"all",
  "filters":[{"id":"channel:recommend","label":"猜你喜欢","detail":null}]
}
```

`douyin_compass_list_product_traffic_conversions` 的最小请求 `{}`，默认 `source: "all"`，也可选择上述分载体视图。自营商品卡可选 `delivery_period` 为 `all`、`no_delivery`、`all_delivery`（全域和乘方投放时段）或 `standard_delivery`（标准及品牌投放）。其余来源使用 `all`。可传同一来源及时段筛选目录返回的 `filter_id`。工具用同一已登记店铺和报表范围重新核对筛选项，再读取报表。全部来源与未提供下级筛选的商品卡投放时段省略 `filter_id`。

`page` 从 1 开始，上限 10000，原生每页五条。可用账号已配置指标编码 `sort_metric` 排序，默认降序；可同时传 `sort_direction` 选择 `ascending` 或 `descending`。返回实际 `filter_id`、`sort`、`pagination` 和 `rows`。无显式筛选或排序时对应字段为 `null`。`pagination` 的页码、总数及未知语义与商品流量来源相同。每行 `product` 含 `id`、`title`、人民币分 `price_fen` 及文本价 `price_text`，产品字段可能缺失为 `null`，`metrics` 含 `code`、`label`、`unit`、`value` 和 `value_text`。零值保留，遮蔽值保存在显示文字，无可读行时 `rows` 为空。平台若回显其他筛选、店铺、时间或页码，工具会拒绝返回结果。 [配置与列表实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/209.789b3b7b.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-26","end_date":"2026-11-26","latest_available_date":"2026-11-26","timezone":"Asia/Shanghai",
  "period_type":"last_day","source":"all","delivery_period":"all","filter_id":null,"sort":null,
  "pagination":{"page":1,"page_size":5,"total_rows":1,"has_next":false},
  "rows":[{"product":{"id":"900719925474099320","title":"样本商品","price_fen":899,"price_text":null},
    "metrics":[{"code":"product_click_ucnt","label":"商品点击人数","unit":"number","value":0,"value_text":null}]}]
}
```

## 抖音罗盘商品列表

打开罗盘经营版「商品 → 商品列表」，在项目管理的 Chrome 中用 `merchant_platform_login` 登记 `douyin_compass`。`douyin_compass_list_products` 最小请求为 `{}`。可用 `tab_id` 指定商品列表标签。周期默认 `last_7_days`，另支持日和近 30 日预设，或使用该报表日历配置允许的绝对日期范围。周期及最新产出日取商品列表自己的日期配置。 [商品列表](https://compass.jinritemai.com/shop/commodity/product-list) · [商品列表原生实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/shop_product_list.140646ec.js)

| 入参 | 取值和默认值 |
|---|---|
| `keyword` | 商品名或 ID，1 至 100 字符，省略时查询全部。 |
| `sale` | `all`（默认全店）、`self`（自营）或 `partner`（合作）。 |
| `content` | `all`（默认）、`live`、`short_video`、`product_card` 或 `graphic`。 |
| `terminal` | `all`（默认）、`douyin`、`douyin_lite`、`douyin_mall`、`hongguo`、`doubao` 或 `other`。选具体终端时使用 `content: "all"`。 |
| `page` | 正整数，默认 1，上限 10000，原生每页 10 条。 |
| `sort_metric`、`sort_direction` | 按当前店铺配置且适用于筛选条件的指标编码排序。默认使用成交金额指标，未配置时用首个可用指标。默认降序 `descending`，也可传 `ascending`。 |

共同身份和日期字段与商品流量报表一致。工具另返回筛选项 `keyword`、`sale`、`content`、`terminal`、实际 `sort`、`pagination` 和 `rows`。`rows` 逐项提供 `id`、`title`、`price_fen`、`price_text`、`seller_shop_id` 和 `metrics`，前五项均可空。`seller_shop_id` 是商品销售店铺。合作商品可属于其他店铺。自营结果有明确销售店铺且与登记店铺冲突时返回 `IDENTITY_MISMATCH`。指标取当前店铺配置和平台必选项，并排除不适用于所选终端、销售类型或内容载体的指标。金额分、比例小数、数字及脱敏展示按 `unit`、`value`、`value_text` 区分。无可读商品时返回 `empty`。 [原生指标配置与过滤](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/9463.501d4c78.js) · [指标配置接口定义](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/1618.895908a2.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-23","end_date":"2026-11-29","latest_available_date":"2026-11-29","timezone":"Asia/Shanghai",
  "period_type":"last_7_days","sale":"self","content":"all","terminal":"douyin_lite","keyword":"水杯",
  "sort":{"metric":"trans_amt","direction":"descending"},
  "pagination":{"page":2,"page_size":10,"total_rows":11,"has_next":false},
  "rows":[{"id":"900719925474099318","title":"样本水杯","price_fen":0,"price_text":null,"seller_shop_id":"9007199254740993",
    "metrics":[{"code":"trans_amt","label":"用户支付金额","unit":"currency_fen","value":6800,"value_text":null}]}]
}
```

## 抖音罗盘商品详情

打开对应商品的罗盘详情页，用 `merchant_platform_login` 登记 `douyin_compass`。各工具可提供 `tab_id` 和 `product_id`。省略商品 ID 时沿用当前详情标签的商品。提供时须与当前标签匹配。工具在读取前后核对商品和店铺，并检查报表响应中的商品回显。同标签切换商品时结束读取。商品资料、核心指标和销售明细的最小请求为 `{}`。 [商品详情页实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/shop_product_detail.5c0920ac.js) · [只读资料和指标请求](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/5498.0b8a1891.js)

`douyin_compass_get_product_details` 返回 `platform`、`tab_id`、`shop_id`、`product_id`、`status` 和 `product`。商品资料含标题 `title`、状态 `state`、类目 `category_path`、平台上架时间文本 `first_listed_at_text` 和安全的 HTTPS 封面 `cover_url`。状态可为 `on_sale`、`blocked`、`off_shelf`、`deleted` 或 `unknown`，缺失或未识别时为 `null`。类目按平台顺序保留，缺失时为 `[]`。缺项或无法安全返回的封面为 `null`。平台返回空资料时 `status` 为 `empty`、`product` 为 `null`。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","product_id":"900719925474099318",
  "status":"results","product":{"title":"样本水杯","state":"on_sale","category_path":["家居","餐具"],
    "first_listed_at_text":"2026-11-20 08:30","cover_url":null}
}
```

`douyin_compass_get_product_core_metrics` 可传 `period` 或成对的 `start_date`、`end_date`。相对周期默认 `last_7_days`，以商品详情自身产出日为准。`content`、`terminal` 同商品列表，默认 `all`，指定终端时用全部载体。可传 1 至 20 个不重复的 `metric_codes`，默认沿用店铺配置及平台必选指标。工具核对指标在当前终端、载体和周期可用后发出查询。

结果含身份、统计期、北京时间、商品 ID、载体、终端、`status` 和 `metrics`。每个指标含 `code`、`label`、`unit`、`value`、`value_text` 及可空的 `change_from_previous`、`peer_benchmark`。对照项各含单位和值及原始显示文本。环比和同行参考由平台提供，金额以人民币分表示，比例以小数表示。零值保留。无可读值时 `status` 为 `empty`。 [商品详情指标配置](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/merchandise/static/js/async/9463.501d4c78.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","product_id":"900719925474099318",
  "status":"results","start_date":"2026-11-24","end_date":"2026-11-30","latest_available_date":"2026-11-30",
  "timezone":"Asia/Shanghai","period_type":"last_7_days","content":"all","terminal":"all",
  "metrics":[{"code":"pay_cnt","label":"成交订单数","unit":"number","value":0,"value_text":null,
    "change_from_previous":{"unit":"ratio","value":-0.25,"value_text":null},"peer_benchmark":null}]
}
```

`douyin_compass_list_product_sales_breakdown` 读取 `group: "sku"`（默认）或 `"channel"`。`page` 默认为 1、上限 10000，`page_size` 可为 10（默认）、30 或 50。可传 1 至 20 个不重复的 `metric_codes`，省略时使用销售表的原生列。`sort_metric` 须属于所选指标，默认首个指标。`sort_direction` 默认 `descending`，也可传 `ascending`。SKU 模式支持商品详情周期与载体。渠道模式使用预设周期和 `content: "all"`。两种模式的 `terminal` 都为 `all`。

结果沿用商品详情范围字段，另有 `group`、实际 `sort`、`pagination` 和 `rows`。行返回原生 `id`、可空的 `name`、渠道类型数值 `channel_type`（SKU 时为 `null`）、`authors` 及 `metrics`。`authors` 存在时提供后台 `id` 和 `nickname`。指标的 `share` 保存平台给出的占比，缺失时为 `null`。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","product_id":"900719925474099318",
  "status":"results","start_date":"2026-11-24","end_date":"2026-11-30","latest_available_date":"2026-11-30",
  "timezone":"Asia/Shanghai","period_type":"last_7_days","content":"all","terminal":"all","group":"sku",
  "sort":{"metric":"pay_cnt","direction":"descending"},"pagination":{"page":1,"page_size":10,"total_rows":1,"has_next":false},
  "rows":[{"id":"900719925474099350","name":"蓝色","channel_type":null,"authors":[],
    "metrics":[{"code":"pay_cnt","label":"成交订单数","unit":"number","value":0,"value_text":null,
      "share":{"unit":"ratio","value":0,"value_text":null}}]}]
}
```

`douyin_compass_get_product_sku_trend` 的最小请求为 `{"sku_id":"900719925474099350"}`。`sku_id` 取自当前商品的 SKU 销售明细。日期和 `content` 沿用 SKU 销售明细。可选 `metric_codes` 接受一到两个不同的原生销售指标编码，默认取首项。结果包含同一报表范围、`sku_id`、`metric_codes` 和 `series`。每条序列有 `code`、`label` 和最多 366 个 `points`，每个点含平台原始横轴 `label`、`unit`、`value`、`value_text`。返回的 SKU 回显或读取期间的商品切换会触发范围检查。平台没有可用趋势时，`status` 为 `empty`，`series` 为空。

```json
{"platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","product_id":"900719925474099318",
  "sku_id":"900719925474099350","status":"results","start_date":"2026-11-24","end_date":"2026-11-30",
  "latest_available_date":"2026-11-30","timezone":"Asia/Shanghai","period_type":"last_7_days","content":"all","terminal":"all",
  "metric_codes":["pay_cnt"],"series":[{"code":"pay_cnt","label":"成交订单数",
    "points":[{"label":"11/29","unit":"number","value":0,"value_text":null}]}]}
```

## 抖音罗盘直播概览

在项目管理的 Chrome 打开「罗盘经营版 → 直播 → 直播概览」，用 `merchant_platform_login` 登记 `douyin_compass`。两个工具都可传 `tab_id`，最小请求均为 `{}`。共同返回 `platform`、`tab_id`、`shop_id`、`status`，`status` 为 `results` 或 `empty`。继续沿用商家 Cookie、店铺身份和人工验证检查。 [罗盘直播概览](https://compass.jinritemai.com/shop/live-overview) · [直播概览组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/async/shop_live_overview.7c8af95e.js)

`douyin_compass_list_current_live_rooms` 按罗盘显示范围读取七天内开播且仍在直播的自营场次及已授权合作场次。`page` 默认 1，上限 10000。`page_size` 可为 6、8（默认）或 10。结果包含 `pagination`、`rooms`。每个房间含 `id`、可为空的 `author`、UTC ISO 8601 `start_at` 与 `metrics`。`author` 内含可空的后台 `id`、展示 `display_id`、`nickname`。分页总数、是否有下一页和缺失语义沿用商品来源分页规则。 [正在直播卡片和原生页大小](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/1029.99a5186d.js)

`douyin_compass_get_recent_live_room` 读取平台的「近一场直播」，返回 `room`。房间字段除与在播相同的 `id`、`author`、`start_at` 和 `metrics` 外，还含标题 `title`、状态 `state`、UTC ISO 8601 `end_at` 和整数秒 `duration_seconds`。可确认的状态为 `not_started`、`live`、`ended`、`paused`，未识别状态与缺字段为 `null`。无最近场次时 `room` 为 `null`。

两种视图的指标最多三项，分别为 `pay_amt`（用户支付金额）、`watch_cnt`（观看次数）、`gpm`（千次观看用户支付金额）。每项含 `code`、`label`、`unit`、`value` 和 `value_text`。金额以分表示，零值保留，平台遮蔽区间等存于 `value_text`。当前场次时间戳由罗盘提供，工具只读取并格式化。校验店铺与分页，业务响应显式要求验证时立即中止。 [近场卡片与指标](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/9066.a1e79048.js) · [直播只读请求](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/5133.99c8a72f.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "pagination":{"page":1,"page_size":8,"total_rows":1,"has_next":false},
  "rooms":[{"id":"900719925474099301","author":{"id":"900719925474099302","display_id":"douyin-example","nickname":"样本主播"},
    "start_at":"2026-11-20T11:00:00.000Z","metrics":[{"code":"watch_cnt","label":"观看次数","unit":"number","value":200,"value_text":null}]}]
}
```

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "room":{"id":"900719925474099301","title":"样本直播","state":"ended","author":null,
    "start_at":"2026-11-20T11:00:00.000Z","end_at":"2026-11-20T12:00:00.000Z","duration_seconds":3600,
    "metrics":[{"code":"pay_amt","label":"用户支付金额","unit":"currency_fen","value":19900,"value_text":null}]}
}
```

### 抖音罗盘直播历史报表

以下工具均从已登记的罗盘直播概览页读取，最小请求都是 `{}`，可传 `tab_id`。账号筛选 `account_type` 可为 `all`（默认）、`self` 或 `partner`。日期工具接受 `period`（默认 `last_7_days`，另有 `last_day` 或 `last_30_days`）或一对北京时间的 `start_date`、`end_date`。核心数据和场次列表各取自己的产出日及允许的周期。可传目录中的 `author_id`，报表先在所选账号类型中确认该授权账号，缺省为所选类型的全部可见账号。 [直播概览原生报表](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/async/shop_live_overview.7c8af95e.js) · [账号选择与趋势实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/1774.582ffde8.js)

`douyin_compass_list_live_authors` 可用 `keyword` 搜索昵称或抖音号，允许 1 至 100 字符。返回 `platform`、`tab_id`、`shop_id`、实际 `account_type`、`keyword`、`status` 和 `authors`。每个账号含字符串形式的后台 `id`、可空的展示 `display_id`、`nickname` 及 `account_type`。平台未提供明确类型时，行内 `account_type` 为 `null`。目录为空时返回 `empty` 和空数组。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "account_type":"all","keyword":null,"authors":[{"id":"900719925474099302","display_id":"sample-author",
    "nickname":"样本主播","account_type":"self"}]
}
```

历史场次兼容原生 `cell_info.room_info.room` 与 `cell_info.room.room` 两种明确房间结构，均保留长 ID 精度、店铺和作者核对。两容器同时存在或非空行缺少可靠房间身份时返回 `PAGE_READ_FAILED`，不把无法解析的原始行误报为 `empty`。场次元数据缺少展示名时，仅按精确指标编码复用同一场景已核验且已清洗的已选指标标签，保留元数据顺序、原始单位和值；未知编码不加入，显式无效或脱敏标签不回填。

`douyin_compass_get_live_overview_metrics` 返回范围字段、`metrics` 与 `trend_metrics`。`metrics` 是核心指标的 `code`、`label`、`unit`、`value` 及 `value_text`。`trend_metrics` 含平台开放的 `code` 和 `label`。金额以分表示，比例用小数。值缺失为 `null`，明确的零值保留。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "account_type":"all","author_id":null,"start_date":"2026-11-16","end_date":"2026-11-22",
  "latest_available_date":"2026-11-22","timezone":"Asia/Shanghai","period_type":"last_7_days",
  "metrics":[{"code":"watch_cnt","label":"观看次数","unit":"number","value":0,"value_text":null}],
  "trend_metrics":[{"code":"watch_cnt","label":"观看次数"}]
}
```

`douyin_compass_get_live_overview_trend` 可传同一范围 `trend_metrics` 中的 `metric_code`，默认首项。返回实际 `metric_code` 和 `series`。每个系列含平台提供的 `code`、`label` 和最多 366 个 `points`，点有横轴原始 `label`、`unit`、`value` 及 `value_text`。平台提供的比较系列按各自原码及标签返回。无可用系列时返回空数组。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "account_type":"all","author_id":null,"start_date":"2026-11-16","end_date":"2026-11-22",
  "latest_available_date":"2026-11-22","timezone":"Asia/Shanghai","period_type":"last_7_days","metric_code":"watch_cnt",
  "series":[{"code":"watch_cnt","label":"本店观看次数","points":[{"label":"11/21","unit":"number","value":0,"value_text":null}]}]
}
```

`douyin_compass_get_live_account_distribution` 以全店为范围，接受与核心指标相同的日期参数，使用 `trend_metrics` 中的 `metric_code`（默认首项）。返回同一范围、实际 `metric`（`code` 和 `label`）及 `groups`。分组含 `account_type`（`self` 或 `partner`）、`unit`、`value`、`value_text` 和 `share`。优先保留平台占比（`share_source: "platform"`）。平台占比缺失、两组数值均明确且非负、单位一致且合计为正时，按两组总量计算（`"derived"`）。其他情况下占比和来源为 `null`。无可用指标时 `metric` 为 `null`，`groups` 为空。

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "account_type":"all","author_id":null,"start_date":"2026-11-16","end_date":"2026-11-22",
  "latest_available_date":"2026-11-22","timezone":"Asia/Shanghai","period_type":"last_7_days",
  "metric":{"code":"watch_cnt","label":"观看次数"},
  "groups":[{"account_type":"partner","unit":"number","value":30,"value_text":null,
    "share":{"unit":"ratio","value":0.3,"value_text":null},"share_source":"platform"},
    {"account_type":"self","unit":"number","value":70,"value_text":null,
    "share":{"unit":"ratio","value":0.7,"value_text":null},"share_source":"derived"}]
}
```

`douyin_compass_list_live_room_reports` 返回范围字段、`sort`、`pagination` 和 `rooms`。`page` 默认 1，上限 10000，每页 10 项。可指定配置中的 `sort_metric` 或 `live_start_ts`（开播时间），`sort_direction` 有 `ascending` 和 `descending`，显式排序默认降序。省略排序时 `sort` 为 `null`。场次字段与近场视图一致，指标由当前店铺配置和当前场次返回的列决定。报告 `status` 为 `empty` 时场次数组为空。 [账号、趋势和场次只读接口](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/5133.99c8a72f.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "account_type":"partner","author_id":"900719925474099302","start_date":"2026-11-15","end_date":"2026-11-21",
  "latest_available_date":"2026-11-21","timezone":"Asia/Shanghai","period_type":"last_7_days",
  "sort":null,"pagination":{"page":1,"page_size":10,"total_rows":1,"has_next":false},
  "rooms":[{"id":"900719925474099301","title":"历史场次","state":"ended","author":{"id":"900719925474099302",
    "display_id":"sample-author","nickname":null},"start_at":"2026-11-20T11:00:00.000Z","end_at":"2026-11-20T12:00:00.000Z",
    "duration_seconds":3600,"metrics":[{"code":"watch_cnt","label":"观看次数","unit":"number","value":0,"value_text":null}]}]
}
```

## 抖音罗盘短视频列表

打开罗盘自营或合作视频页面，在项目管理的 Chrome 中通过 `merchant_platform_login` 登记 `douyin_compass`。`douyin_compass_list_short_videos` 最小请求为 `{}`，默认自营。`tab_id` 可省略，下表列出其他筛选。历史统计期默认 `last_7_days`，可用 `last_day`、`last_30_days` 或本报表日历开放的明确日期区间。 [自营视频页面](https://compass.jinritemai.com/shop/video/self) · [合作视频页面](https://compass.jinritemai.com/shop/video/cooperate) · [列表及自营筛选](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/async/shop_video_self.486c8a51.js) · [合作报表组件](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/async/shop_video_cooperate.cd0a1876.js)

| 入参 | 取值和默认值 |
|---|---|
| `view` | `self`（默认自营）或 `partner`（合作），与所用标签对应。 |
| `publication` | `all`（不限，默认）、`published_in_period` 或 `published_before_period`。 |
| `cart` | `cart`（挂车，默认）或 `non_cart`（非挂车）。 |
| `ad_type` | `all`（默认）、`advertised`（投放）或 `unadvertised`（非投放）。 |
| `keyword` | 视频名称、ID 或商品名称，1 至 100 字符，省略时不限。 |
| `page` | 正整数，默认 1，上限 10000，每页 10 条。 |
| `sort_metric`、`sort_direction` | 按选中指标编码或发布时间 `publish_ts` 排序。默认保留平台排序。选择指标时默认降序 `descending`，可传 `ascending`。 |

返回 `platform`、`tab_id`、`shop_id`、`status`、`start_date`、`end_date`、`latest_available_date`、`timezone`、`period_type` 及五个实际筛选。`sort` 返回显式指标和方向，未指定时为 `null`。`pagination` 含 `page`、`page_size`、`total_rows` 和 `has_next`。逐行返回十进制视频 `id`、标题 `title`、UTC ISO 8601 `published_at`、作者 `author`、带货 `product_id` 和已配置 `metrics`。`author` 由可空的作者后台 `id`、展示 `display_id` 和 `nickname` 组成。仅确认视频 ID 的行可返回。无可读数据时 `status: "empty"` 且 `rows: []`。实为零的指标保留，模糊显示通过 `value_text` 返回。罗盘按日期窗、挂车和视频授权范围提供可见数据。 [短视频原生请求及分页](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/2279.a3c81341.js) · [报告周期视图](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/cmp/ecom/compass/content/static/js/async/168.3df6b9d5.js)

```json
{
  "platform":"douyin_compass","tab_id":"tab","shop_id":"9007199254740993","status":"results",
  "start_date":"2026-11-17","end_date":"2026-11-23","latest_available_date":"2026-11-23","timezone":"Asia/Shanghai",
  "period_type":"last_7_days","view":"self","publication":"all","cart":"cart","ad_type":"all","keyword":null,"sort":null,
  "pagination":{"page":1,"page_size":10,"total_rows":1,"has_next":false},
  "rows":[{"id":"900719925474099301","title":"样本短视频","published_at":"2026-11-20T11:00:00.000Z",
    "author":{"id":"900719925474099302","display_id":"sample-account","nickname":null},"product_id":"900719925474099330",
    "metrics":[{"code":"pay_amt","label":"用户支付金额","unit":"currency_fen","value":0,"value_text":null}]}]
}
```

## 抖店商品库存

在「商品 → 库存管理 → 商品库存管理」打开 `fxg.jinritemai.com/ffa/g/stock-manage/list`，用 `merchant_platform_login` 登记 `douyin_shop`。`douyin_shop_list_sku_inventory` 的最小入参为 `{}`。可传 `tab_id` 固定标签，传字符串 `product_id`、`sku_id` 按单个编号筛选。`page` 从 1 开始，`page_size` 可取 10 或 20，默认 20。查询采用抖店库存列表的初始商品创建时间排序，默认包含全部库存类型和商品状态。 [抖店库存操作手册](https://school.jinritemai.com/doudian/web/articlev0/aHdSiCdhurHj?from=wc_dydsxxzx_meum&from_school=1&should_full_screen=1&should_hide_bottom_nav=1) · [库存列表原生客户端](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/doudian/ffa-goods/async/stock-manage-list.a777414b.js)

返回 `platform`、`tab_id`、`account_id`、`shop_id` 和实际请求的筛选及页码。`account_id` 来自抖店页面当前操作者，`shop_id` 来自同次平台身份响应。`total_rows` 和 `has_next` 基于平台总数。总数与本页行数不一致时两项均为 `null`。平台省略总数且当前页无行时，`has_next` 为 `false`。`status` 为 `results` 或 `empty`。每行返回商品及 SKU 编号、`product_name`、`sku_name`，以及以件为单位的 `total_stock`（SKU 总库存）、`sellable_stock`（平台的可售数量）和 `reserved_stock`（平台的预留数量）。平台隐藏库存分布、标记口径不适用或未提供名称或库存时，对应字段为 `null`。在适用范围内保留零值和负数。列表按平台返回的 SKU 行输出。汇总与仓库拆分需用实际店铺对账。页面、身份请求和库存请求的 Cookie 范围须一致。抖店签发的请求令牌仅用于当前浏览器内的原生库存查询。发现平台要求验证时停止，等待人工完成。

```json
{"platform":"douyin_shop","tab_id":"tab","account_id":"20001","shop_id":"10001","product_id":null,"sku_id":null,"page":1,"page_size":20,"total_rows":1,"has_next":false,"status":"results","rows":[{"product_id":"900719925474099303","sku_id":"900719925474099304","product_name":"示例商品","sku_name":"红色/S","total_stock":120,"sellable_stock":0,"reserved_stock":120}]}
```

## 抖店售后工作台

在抖店「售后 → 售后工作台」打开 `/ffa/merchant-aftersale-workbench/aftersale/list`，用 `merchant_platform_login` 登记 `douyin_shop`。也可使用 `/ffa/maftersale/aftersale/list`。`douyin_shop_list_after_sales` 的最小入参是 `{}`。可传 `tab_id` 指定标签，或传一个字符串 `after_sale_id` 或 `order_id` 精确筛选售后单或主订单。可成对传入 `apply_start_date`、`apply_end_date`，按工作台开放的申请时间筛选北京时间的完整自然日。省略日期时由平台应用默认范围，工作台标注为最近六个月。查询按平台工作台默认的处理截止时间顺序分页，`page` 从 1 开始，`page_size` 可取 10、20、50 或 100，默认 10。 [抖店订单管理指南](https://school.jinritemai.com/doudian/web/articlev0/aHz4Rb6T2GLz?from=shop_dyh&from_school=1&hide_nav_bar=1&should_full_screen=1) · [售后工作台客户端](https://lf-ecom-gr-sourcecdn.bytegecko.com/obj/byte-gurd-source-gr/ecom/doudian-pigeon-desk/resource/ecommerce_maftersale_pc/resource/js/async/list_pc.83aaa302.js)

返回 `platform`、`tab_id`、`account_id`、`shop_id`、所用筛选、`timezone`、`page`、`page_size`、`total_rows`、`has_next`、`status` 和 `rows`。每行是一张售后单，含 `after_sale_id`、主订单号 `order_id`、原生 `after_sale_type_code` 和 `after_sale_status_code`、工作台展示的 `status_text`、含北京时间偏移的申请时间 `applied_at`、平台多次退款标记 `is_multi_refund` 和商品明细 `items`。类型、状态、时间和多次退款标记缺失时为 `null`。同一主订单可有多张售后单。总数和页内行数不一致时，`total_rows` 和 `has_next` 为 `null`。平台省略总数且当前页为空时，`has_next` 为 `false`。

`items` 中每个商品返回 `sku_order_id`、`product_id`、`requested_quantity` 和页面「售后退款」的整数分 `refund_amount_fen`。商品明细字段缺失时为 `null`。保留明示的零，工作台隐藏的换货退款金额使用 `null`。金额按商品列示。售后单保留平台原生状态，包括售后关闭和退款成功。实际到账与款项去向在授权账号验收时对账。页面、身份请求、配置请求和列表请求的 Cookie 范围须一致。当前筛选或店铺与平台响应冲突时停止，平台要求验证时等待人工完成。

```json
{"platform":"douyin_shop","tab_id":"tab","account_id":"20001","shop_id":"10001","after_sale_id":null,"order_id":null,"apply_start_date":null,"apply_end_date":null,"timezone":"Asia/Shanghai","page":1,"page_size":10,"total_rows":1,"has_next":false,"status":"results","rows":[{"after_sale_id":"900719925474099303","order_id":"900719925474099305","after_sale_type_code":2,"after_sale_status_code":"audit_refunded","status_text":"退款成功","applied_at":"2026-11-27T03:01:09+08:00","is_multi_refund":false,"items":[{"sku_order_id":"900719925474099306","product_id":"900719925474099307","requested_quantity":1,"refund_amount_fen":12345}]}]}
```

## 抖店飞鸽店铺客服数据

在项目管理的 Chrome 中登录抖店，进入飞鸽「数据 → 店铺数据」，用 `merchant_platform_login` 登记 `douyin_shop`。有多个抖店相关标签时传 `tab_id` 指定飞鸽数据页。飞鸽会话按 `CustomerServiceInfo.id` 识别客服账号、按 `ShopId` 识别当前店铺。工具在读取前后校验身份、项目的 Cookie 快照和店铺数据权限。飞鸽菜单明确授予店铺数据权限后，工具通过官网第一方网关执行固定查询。 [飞鸽店铺数据](https://im.jinritemai.com/pc_seller_v2/main/data/shopData/index) · [飞鸽客服系统使用说明](https://school.jinritemai.com/doudian/web/articlev0/103160)

三个工具的最小请求都是 `{}`。可选 `tab_id` 为当前飞鸽店铺数据页的浏览器标签 ID。`period` 可取 `today`、`yesterday`、`last_7_days`、`last_30_days`，默认最近七个完整日。也可成对提供 `start_date` 和 `end_date`，格式 `YYYY-MM-DD`，与 `period` 二选一。历史连续区间最多 30 天，按当前网页版日期选择器保留范围及 `2025-01-01` 下限校验。今天单独选取，未来日期返回 `DATE_IN_FUTURE`。成功与空结果都返回 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`start_date`、`end_date`、`mode` 和 `timezone`。时区为 `Asia/Shanghai`，`mode` 为 `today` 或 `historical`。 [飞鸽报表页面实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/im-sub/data/shopData.305ddfa0.js)

`douyin_shop_get_customer_service_overview` 返回 `groups`，按咨询接待 `consult_serve`、服务响应 `serve_response`、销售转化 `sale_convert` 组织。每组含 `group` 和 `indicators`，每个指标含 `code`、`label`、`unit`、`value`、`value_text`。`count` 为计数，`ratio` 为比例小数，`currency_yuan` 为人民币元，`seconds` 为秒。未知单位和缺失值为 `null`，平台的非数值展示状态保存在 `value_text`。`value` 保留零。 [飞鸽指标格式化实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/557.d0cebd82.js)

`douyin_shop_get_customer_service_daily` 返回官网该区间提供的 `rows`，每行含 `date` 和 `metrics`。指标含 `code`、`label`、平台的原始数字 `value` 及平台的显示值 `value_text`，例如 `94.00%` 或 `¥162.5`。金额及比例口径以平台显示值为准，空展示与 `-` 占位均返回 `null`。日期经校验后统一为 `YYYY-MM-DD`，不会补造缺日。网页版对已取得的日数据做本地分页，工具一次返回所选区间的全部每日行。例如可用 `{"period":"yesterday"}` 查询上一完整日。行或指标缺失时保留明确空状态，错误归属和区间返回项目统一错误码。 [飞鸽日表和本地分页](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/im-sub/data/shopData.305ddfa0.js)

```json
{
  "platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007","shop_id":"7601299999999999995",
  "start_date":"2026-11-27","end_date":"2026-11-28","mode":"historical","timezone":"Asia/Shanghai","status":"results",
  "groups":[{"group":"serve_response","indicators":[{"code":"reply_rate","label":"回复率","unit":"ratio","value":0.94,"value_text":null}]}]
}
```

```json
{
  "platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007","shop_id":"7601299999999999995",
  "start_date":"2026-11-28","end_date":"2026-11-28","mode":"historical","timezone":"Asia/Shanghai","status":"empty","rows":[]
}
```

```json
{"douyin_shop_get_customer_service_daily":{"platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007","shop_id":"7601299999999999995",
 "start_date":"2026-11-28","end_date":"2026-11-28","mode":"historical","timezone":"Asia/Shanghai","status":"results",
 "rows":[{"date":"2026-11-28","metrics":[{"code":"reply_rate","label":"回复率","value":0.94,"value_text":"94.00%"}]}]}}
```

### 飞鸽小时明细

`douyin_shop_get_customer_service_hourly` 的最小请求为 `{}`，可传 `{"period":"yesterday"}` 查询上一完整日。当天小时数据需店铺已开通相应功能，未开通时返回 `PERMISSION_DENIED`。返回共用的店铺报表字段，以及按时间升序排列的 `rows`。每行含规范化的北京时间 `time`，格式 `YYYY-MM-DD HH:00`，以及平台原始 `time_text` 和 `metrics`。单日查询可解析如 `1点-2点` 的小时标签。`metrics` 含 `code`、`label`、`value` 和 `value_text`。零值保留，空字段和占位为 `null`。缺失小时依照平台结果保留间隔。大结果可按日期分批读完，每批核对时间范围和平台明确返回的店铺 ID。商家会话在整个查询前后核验当前店铺。 [飞鸽小时表实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/im-sub/data/shopData.305ddfa0.js) · [飞鸽小时指标说明](https://school.jinritemai.com/doudian/web/article/aHdBzfrpmDNe)

```json
{
  "platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007","shop_id":"7601299999999999995",
  "start_date":"2026-11-28","end_date":"2026-11-28","mode":"historical","timezone":"Asia/Shanghai","status":"results",
  "rows":[{"time":"2026-11-28 08:00","time_text":"2026-11-28 08:00~09:00",
    "metrics":[{"code":"consult_count","label":"咨询接待人数","value":0,"value_text":"0"}]}]
}
```

### 飞鸽客服人员和分组

打开飞鸽「数据 → 客服数据」，通过 `merchant_platform_login` 登记 `douyin_shop`。三个工具的最小请求均为 `{}`，也可用 `tab_id` 指定客服数据标签。每个结果包含 `platform`、`tab_id`、`account_id`、`shop_id`、`status`、`access_scope` 和 `rows`。`access_scope` 为 `shop` 或 `self`，分别对应全店和仅本人权限。 [飞鸽客服数据页](https://im.jinritemai.com/pc_seller_v2/main/data/customerService/index) · [飞鸽绩效页面实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/im-sub/data/customerData.d51ac5a5.js)

较早的登记快照可能缺少客服绩效请求路径上的 Cookie。浏览器仍登录而工具返回 `AUTH_EXPIRED` 时，可在原浏览器会话重新调用 `merchant_platform_login` 登记。读取完成时再次核对账号、店铺和客服权限，权限变化返回 `PERMISSION_DENIED`。

`douyin_shop_list_customer_service_groups` 返回可见分组，每行含 `group_id` 和可空的 `name`。可将分组 ID 用于两种绩效查询。仅本人权限时调用平台的本人分组目录。

`douyin_shop_get_customer_service_staff_performance` 返回人员绩效，每行含 `kind`（`staff`）、`staff_id`、`nickname`、`rank`、`staff_status`、`account_status`、`online_days`、`online_duration_text`、`break_duration_text` 和 `metrics`。昵称、排名、状态和在线时长字段可空。`online_days` 的单位为天，两项时长保留平台显示值。仅本人权限时，工具自动将平台查询限定为当前客服昵称，并使用登记客服 ID 核对结果。指定其他昵称时返回 `PERMISSION_DENIED`。全店权限且未筛选昵称时，`shop_average` 和 `shop_total` 可以返回店铺汇总指标，店铺合计还需平台打开对应功能。

`douyin_shop_get_customer_service_group_performance` 须有全店权限。每行含 `kind`（`group`）、`group_id`、`rank`、`name`、`member_count`、`members` 和 `metrics`。组 ID、排名、名称和人数可空，`members` 保留平台返回的组内客服列表，各成员含可空的 `staff_id` 和 `nickname`。

两种绩效支持 `period` 或成对的 `start_date` 和 `end_date`，日期规则与店铺报表相同，默认北京时间当天。支持 `group_id`、`alert`（`below_target` 或 `meets_target`）、`page`（从 1 起）、`page_size`（默认 20，最多 100）和 `sort_by`（指标 `code`），指定指标后 `sort_order` 默认为 `desc`，也可用 `asc`。人员绩效还支持 `nickname`、`alert` 的 `not_served`（未接待），以及当天的 `staff_status`（`break`、`online`、`offline`）。例如人员可用 `{"staff_status":"online","page_size":10}`，分组可用 `{"period":"yesterday","page":1}`。指标排序代码可先从报表结果取得。 [飞鸽日期选择器](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/799.c6fdab76.js)

绩效结果另含 `start_date`、`end_date`、`mode`、`timezone`、`page`、`page_size`、`total_count`、`has_more`、`nickname`、`group_id`、`staff_status`、`alert`、`sort_by`、`sort_order`、`shop_total` 和 `shop_average`。未应用的筛选、排序及平台未返回的汇总为 `null`。两种绩效的 `metrics` 和可用汇总包含 `code`、`label`、可空的 `value`、`value_text` 和 `below_target`。平台显示值原样保留，例如 `94.00%`，可直接解析的数字填入 `value`，零保留，`--` 占位返回 `null`。

分组目录成功示例和人员绩效空页示例使用测试编号。

```json
{
  "platform": "douyin_shop", "tab_id": "feige-tab", "account_id": "101", "shop_id": "201",
  "access_scope": "shop", "status": "results", "rows": [{ "group_id": "301", "name": "夜班组" }]
}
```

```json
{
  "platform": "douyin_shop", "tab_id": "feige-tab", "account_id": "101", "shop_id": "201",
  "status": "empty", "access_scope": "self", "start_date": "2026-11-29", "end_date": "2026-11-29",
  "mode": "historical", "timezone": "Asia/Shanghai", "page": 1, "page_size": 20, "total_count": 0,
  "has_more": false, "nickname": "客服甲", "group_id": null, "staff_status": null, "alert": null,
  "sort_by": null, "sort_order": null, "shop_total": null, "shop_average": null, "rows": []
}
```

分组绩效成功响应结构示例。

```json
{
  "platform": "douyin_shop", "tab_id": "feige-tab", "account_id": "101", "shop_id": "201",
  "status": "results", "access_scope": "shop", "start_date": "2026-11-29", "end_date": "2026-11-29",
  "mode": "historical", "timezone": "Asia/Shanghai", "page": 1, "page_size": 20, "total_count": 1,
  "has_more": false, "nickname": null, "group_id": null, "staff_status": null, "alert": null,
  "sort_by": null, "sort_order": null, "shop_total": null, "shop_average": null,
  "rows": [{ "kind": "group", "group_id": "301", "rank": 1, "name": "夜班组", "member_count": 1,
    "members": [{ "staff_id": "101", "nickname": "客服甲" }],
    "metrics": [{ "code": "servConvCnt", "label": "接待会话数", "value": 0, "value_text": "0", "below_target": null }] }]
}
```

受控 Chrome 读取的非空示例

```json
{
  "douyin_shop_get_customer_service_staff_performance":{"platform":"douyin_shop","tab_id":"tab","account_id":"9007199254740993007","shop_id":"7601299999999999995","start_date":"2026-12-02","end_date":"2026-12-02","mode":"today","timezone":"Asia/Shanghai","access_scope":"self","status":"results","page":1,"page_size":20,"total_count":1,"has_more":false,"nickname":"客服 & 本人","group_id":null,"staff_status":null,"alert":null,"sort_by":null,"sort_order":null,"shop_total":null,"shop_average":null,"rows":[{"kind":"staff","staff_id":"9007199254740993007","nickname":"客服 & 本人","rank":1,"staff_status":"online","account_status":1,"online_days":null,"online_duration_text":null,"break_duration_text":null,"metrics":[{"code":"consult_count","label":"接待人数","value":0,"value_text":"0","below_target":null},{"code":"reply_rate","label":"回复率","value":null,"value_text":"94.00%","below_target":null},{"code":"wait_time","label":"响应时长","value":null,"value_text":null,"below_target":true},{"code":"sensitive","label":"内部值","value":null,"value_text":null,"below_target":null},{"code":"inChatNum","label":"会话中","value":7,"value_text":"7","below_target":null}]}]}
}
```

### 飞鸽客服绩效总览

`douyin_shop_get_customer_service_performance_overview` 读取飞鸽「数据 → 客服数据」绩效表上方的接待漏斗、平均在线和平均小休时长。须有全店客服数据权限，沿用已登记的 `douyin_shop` 会话。该权限在报表读取前后核对。仅本人权限的总览归属需在授权环境对账，当前返回 `PERMISSION_DENIED`。 [飞鸽绩效页面实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/im-sub/data/customerData.d51ac5a5.js)

最小请求为 `{}`，默认北京时间当天、按客服人员查看。`view` 可选 `staff` 或 `group`，两种视图均可传 `group_id` 选择目录中的分组。可传 `tab_id` 选择飞鸽客服数据页，也可用 `period` 或成对的 `start_date` 和 `end_date` 查询历史日期，日期规则与人员绩效相同。例如 `{"view":"group","period":"last_7_days"}` 读取最近七个完整日的分组总览。

输出含 `platform`、`tab_id`、`account_id`、`shop_id`、`access_scope`、`view`、`group_id`、`status`、`start_date`、`end_date`、`mode` 和 `timezone`。`funnel` 按平台顺序返回阶段，每项含 `code`、可空的 `label`、`value` 和 `value_text`。`average_online` 和 `average_break` 含同样的指标属性，另含 `unit` 及 `trend`，缺失的卡片为 `null`。`unit` 按平台口径提供，时长为 `seconds`。多日趋势每点含北京时间 `date`、`value` 和 `value_text`，保留平台提供的日期，单日趋势返回空数组。数字和零值保存在 `value`，可见的文本状态保存在 `value_text`。负数时长、占位及缺值返回 `null`。没有可读指标或趋势点时 `status` 为 `empty`。 [飞鸽指标单位实现](https://lf3-fe.ecombdstatic.com/obj/ecom-cdn-default/pigeon_data/static/js/557.d0cebd82.js)

```json
{
  "platform": "douyin_shop", "tab_id": "feige-tab", "account_id": "101", "shop_id": "201",
  "status": "results", "access_scope": "shop", "view": "group", "group_id": null,
  "start_date": "2026-11-23", "end_date": "2026-11-29", "mode": "historical", "timezone": "Asia/Shanghai",
  "funnel": [{ "code": "servConvCnt", "label": "接待会话数", "value": 9, "value_text": null }],
  "average_online": {
    "code": "staffOnlineAvgDuration", "label": "日均在线时长", "unit": "seconds", "value": 3600, "value_text": null,
    "trend": [{ "date": "2026-11-23", "value": 0, "value_text": null }]
  },
  "average_break": null
}
```

```json
{
  "platform": "douyin_shop", "tab_id": "feige-tab", "account_id": "101", "shop_id": "201",
  "status": "empty", "access_scope": "shop", "view": "staff", "group_id": null,
  "start_date": "2026-11-30", "end_date": "2026-11-30", "mode": "today", "timezone": "Asia/Shanghai",
  "funnel": [], "average_online": null, "average_break": null
}
```

## 巨量千川素材与关联计划

在项目管理的 Chrome 中打开千川「数据 → 素材分析」，选择广告账户，通过 `merchant_platform_login` 登记 `douyin_qianchuan`。工具在读取前后核对该页面的广告账户、已绑定店铺和本机 Cookie 快照。页面的 `aavid` 必须与官网会话返回的广告账户一致。广告账户、店铺、素材和计划 ID 均保留为正十进制字符串。账号未提供店铺归属时，`shop_id` 为 `null`，报表如明确回传店铺则必须与已核验的绑定关系一致。有多个标签时可传 `tab_id` 指定已登记的 `/data/material-analysis` 页面。 [千川素材分析](https://qianchuan.jinritemai.com/data/material-analysis) · [素材分析课程](https://school.oceanengine.com/premium/course/7336028836495363336)

两个工具都返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`start_date`、`end_date`、`latest_available_date`、`timezone` 和 `status`。日期使用北京时间。`period` 可选 `today`、`yesterday`、`last_7_days`、`last_30_days`。默认取以平台最新可用日结束的七个自然日。平台没有提供最新可用日时，该字段为 `null`，默认日期按官网行为以当天结束。今日数据可能有延迟。也可同时提供 `start_date` 和 `end_date`，格式 `YYYY-MM-DD`，与 `period` 二选一。明确日期最早可取当日往前 180 天，结束日期最晚为当日。 [素材分析页面实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.1622b669.js)

`douyin_qianchuan_list_materials` 的最小请求是 `{}`。`material_type` 可选 `video`、`image`、`title`、`carousel`，默认 `video`。可传 `keyword` 按素材名或 ID 搜索，长度为 1 至 100。`page` 自 1 起算，`page_size` 为 1 至 100，默认分别为 1 和 10。输出 `page`、`page_size`、平台 `total_count` 和 `has_more`。官网最多开放前 10000 条，超过时 `capped` 为 `true`。每条 `materials` 返回 `material_id`、标题 `title`、创建时间 `created_at_text`、宽高 `width_text` 和 `height_text`、时长 `duration_text`、标签 `tags_text`、关联计划数 `related_plan_count`、账户配置的 `metrics` 和额外 `dimensions`。维度项含 `code`、`label`、`value_text`。表的素材量与数据口径对应千川竞价计划及小店随心推订单。 [素材列表页面实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.1622b669.js)

`douyin_qianchuan_list_material_related_plans` 的最小请求为 `{"material_id":"7507152765735436341"}`。返回同一广告账户和素材的 `groups`，分别为 `live` 和 `product` 投放。每组含 `marketing_goal`、`total_count`、`plans` 和 `partial`。计划条目含 `plan_id`、`name` 和 `metrics`。关联计划弹窗由官网一次返回一组。该组返回行数少于官网总数时，`partial` 为 `true`。 [素材计划关联页面实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.1622b669.js)

指标含 `code`、`label`、`unit`、原始数字 `value` 和官网展示值 `value_text`。`unit` 可为 `billing`、`currency_fen`、`currency_yuan`、`percent` 或 `null`。计费字段的原始数字保留平台单位，金额或百分比的展示以 `value_text` 为准。明确零值保留为 `0`，空字段为 `null`。整行指标缺失时，工具仍返回素材或计划及其指标目录，指标值为 `null`。空列表时 `status` 为 `empty`。 [千川指标与响应实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.1622b669.js)

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993012","shop_id":"7601299999999999995",
  "start_date":"2026-11-22","end_date":"2026-11-28","latest_available_date":"2026-11-28","timezone":"Asia/Shanghai",
  "status":"empty","material_type":"video","page":1,"page_size":10,"total_count":0,"has_more":false,"capped":false,"materials":[]
}
```

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993012","shop_id":"7601299999999999995",
  "start_date":"2026-11-28","end_date":"2026-11-28","latest_available_date":"2026-11-28","timezone":"Asia/Shanghai",
  "status":"results","material_id":"7507152765735436341",
  "groups":[
    {"marketing_goal":"live","total_count":1,"partial":false,"plans":[{"plan_id":"7406240954379714513","name":"直播计划","metrics":[]}]},
    {"marketing_goal":"product","total_count":0,"partial":false,"plans":[]}
  ]
}
```

受控 Chrome 读取的非空示例

```json
{
  "douyin_qianchuan_list_materials":{"platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993012","shop_id":null,"start_date":"2026-11-25","end_date":"2026-12-01","latest_available_date":"2026-12-01","timezone":"Asia/Shanghai","status":"results","material_type":"video","page":1,"page_size":10,"total_count":10012,"has_more":true,"capped":true,"materials":[{"material_id":"7507152765735436341","title":"试用素材","created_at_text":"2026-11-29 08:00:00","width_text":null,"height_text":null,"duration_text":"12秒","tags_text":"试用标签","related_plan_count":2,"metrics":[{"code":"stat_cost","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"},{"code":"click_rate","label":"点击率","unit":"percent","value":0.03,"value_text":"3.00%"}],"dimensions":[{"code":"material_source","label":"素材来源","value_text":"本地上传"}]}]}
}
```

### 千川全域投放新版素材

`douyin_qianchuan_list_roi2_materials` 的最小请求是 `{}`。在项目管理的 Chrome 中打开「全域数据 → 素材分析」，通过 `merchant_platform_login` 登记 `douyin_qianchuan`。可用 `tab_id` 指定标签。`version` 默认 `v3`，商家仍使用旧版时传 `v2`。工具按所选版本读取对应标签，查询前后核对广告账户和已绑定店铺。若平台已把旧版迁移到新版，按浏览器所显示的版本选择入参。 [千川全域素材新版](https://qianchuan.jinritemai.com/dataV3/roi2-material-analysis) · [旧版素材页面](https://qianchuan.jinritemai.com/dataV2/roi2-material-analysis) · [新版素材报表实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/311.7167dcbe19.js) · [旧版报表及迁移配置](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.d3f8cd7f.js)

`material_type` 可选 `video`、`image`、`title`、`carousel`、`live_room`，默认 `video`。`marketing_goal` 可选 `live`、`product`。视频、标题和直播间默认 `live`，图片只支持 `product`。图文需要账号开放该类别，具备图文目标选择权限时默认 `live`，其余具有图文权限的账号只支持 `product`。直播间只支持 `live`。`keyword` 长度为 1 至 100，按素材名称或 ID 查询。直播间以及未开放目标选择的图文页不支持关键词。`page` 从 1 起算，`page_size` 为 1 至 100，分别默认 1 和 10。 [新版素材筛选实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/311.7167dcbe19.js)

`period` 可选 `yesterday`、`last_7_days` 或 `last_30_days`，默认七天。七天及三十天以各版本的最新可用日期结束。新版最晚为昨天，旧版仅在报告已产出当天数据时支持查询当天，截至查询时刻。也可同时传 `start_date` 和 `end_date`，与 `period` 二选一。使用北京时间，平台最新数据日之前包含该日在内最多 180 个自然日。未取得平台最新数据日时返回 `PAGE_READ_FAILED`。 [新版素材日期控件](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/311.7167dcbe19.js) · [旧版素材日期控件](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.d3f8cd7f.js)

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`start_date`、`end_date`、`latest_available_date`、`timezone`、`material_type`、`marketing_goal`、`status`、`page`、`page_size`、`total_count`、`has_more`、`sort_metric`、`summary_metrics` 和 `items`。`sort_metric` 优先返回全域消耗原码，其次为配置允许排序的第一个已选指标，缺失时为 `null`。`summary_metrics` 是平台回传的指标总计，平台未提供时为 `null`。`items` 逐行返回 `kind`、`material_id`、`anchor_display_id`、`title`、`created_at_text`、`duration_text`、`source_text`、`tags_text`、`related_plan_count`、`related_product_count` 和 `metrics`。`kind` 为 `material`、`live_room` 或 `aigc_dynamic`。直播间按列表层级返回，展示 ID 保留为文本。AIGC 动态创意保留行与直播间的 `material_id` 为 `null`。指标沿用上文的 `{code,label,unit,value,value_text}`，保留零和缺失。 [全域素材账户与指标模块](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/main.5226f75dd3.js) · [报表请求实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/487.13dadb7b94.js)

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993021","shop_id":"7601299999999999988",
  "start_date":"2026-11-22","end_date":"2026-11-28","latest_available_date":"2026-11-28","timezone":"Asia/Shanghai",
  "material_type":"video","marketing_goal":"live","status":"empty","page":1,"page_size":10,"total_count":0,
  "has_more":false,"sort_metric":"stat_cost_for_roi2","summary_metrics":null,"items":[]
}
```

受控 Chrome 读取的非空示例

```json
{
  "douyin_qianchuan_list_roi2_materials":{"platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993021","shop_id":"7601299999999999988","start_date":"2026-11-24","end_date":"2026-11-30","latest_available_date":"2026-11-30","timezone":"Asia/Shanghai","material_type":"live_room","marketing_goal":"live","page":1,"page_size":10,"total_count":8,"has_more":false,"status":"results","items":[{"kind":"live_room","material_id":null,"anchor_display_id":"douyin-demo","title":"示例直播间","created_at_text":null,"duration_text":null,"source_text":null,"tags_text":null,"related_plan_count":null,"related_product_count":3,"metrics":[{"code":"stat_cost_for_roi2","label":"全域消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"},{"code":"pay_amount","label":"成交金额","unit":"currency_yuan","value":null,"value_text":null}]}],"sort_metric":"stat_cost_for_roi2","summary_metrics":[{"code":"stat_cost_for_roi2","label":"全域消耗","unit":"currency_yuan","value":100,"value_text":"¥100.00"},{"code":"pay_amount","label":"成交金额","unit":"currency_yuan","value":null,"value_text":null}]}
}
```

#### 全域素材关联计划与商品

`douyin_qianchuan_list_roi2_material_related_plans` 和 `douyin_qianchuan_list_roi2_material_related_products` 共用对应全域素材页的商家会话。两者的最小请求均为 `{"material_id":"7507152765735436346"}`，默认查询新版视频素材的商品投放。输入 `material_id`、`material_type` 和 `marketing_goal` 可用素材列表结果中的原值。`tab_id`、`version`、日期和分页沿用对应版本的素材列表规则，页码从 1 起，默认每页 10 条。 [新版关联报表实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/311.7167dcbe19.js) · [关联维度实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/775.b578337978.js) · [旧版关联计划与商品](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ad/qc-pro-customize-report-fe/cn/index.d3f8cd7f.js)

| `material_type` | 关联计划 | 关联商品 |
|---|---|---|
| `video` | `product` | `product` |
| `image` | `product` | `product` |
| `title` | `product` | |
| `carousel` | `product`、`live` | `product`、`live` |

图文需要账号开放该类别，图文的 `live` 另需平台开放直播图文。账号缺少图文类别权限时返回 `PERMISSION_DENIED`，不受支持的素材与目标组合返回 `REPORT_FILTER_INVALID`。 [关联入口及权限实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/311.7167dcbe19.js)

两个工具均返回平台、标签、广告账户与绑定店铺、素材 ID 和类别、投放目标、日期范围与最新产出日、北京时间、`status`、`page`、`page_size`、`total_count`、`has_more`、`sort_metric` 和 `summary_metrics`。计划结果的 `plans` 包含 `plan_id`、`name` 和 `metrics`。商品结果的 `products` 包含 `product_id`、`name`、`image_url` 和 `metrics`。`product_id` 保留千川报表商品 ID，`image_url` 仅保留无查询参数和凭据的 HTTPS 缩略图地址。查询按 `sort_metric` 即 `stat_cost_for_roi2` 降序，需要账号所选指标包含全域消耗，否则返回 `PAGE_READ_FAILED`。`summary_metrics` 为平台直接提供的统计总计或 `null`。返回的素材、计划和商品 ID 均为正十进制字符串。 [报表请求实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/487.13dadb7b94.js)

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993021","shop_id":"7601299999999999988",
  "material_id":"7507152765735436346","material_type":"video","marketing_goal":"product",
  "start_date":"2026-11-22","end_date":"2026-11-28","latest_available_date":"2026-11-28","timezone":"Asia/Shanghai",
  "status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,"sort_metric":"stat_cost_for_roi2","summary_metrics":null,
  "plans":[{"plan_id":"7508393534668406899","name":"全域计划","metrics":[
    {"code":"stat_cost_for_roi2","label":"全域消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}
  ]}]
}
```

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993021","shop_id":"7601299999999999988",
  "material_id":"7507152765735436346","material_type":"video","marketing_goal":"product",
  "start_date":"2026-11-22","end_date":"2026-11-28","latest_available_date":"2026-11-28","timezone":"Asia/Shanghai",
  "status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,"sort_metric":"stat_cost_for_roi2","summary_metrics":null,
  "products":[{"product_id":"7601299999999999993","name":"样本商品","image_url":null,"metrics":[
    {"code":"stat_cost_for_roi2","label":"全域消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}]}]
}
```

### 千川乘方账户效果和商品推广计划

在项目管理的 Chrome 中打开新版「乘方数据」，选择广告账户并用 `merchant_platform_login` 登记 `douyin_qianchuan`。三个工具共用项目商家会话，查询前后核对广告账户、店铺和路径 Cookie。可用 `tab_id` 指定新版标签。 [千川新版乘方数据](https://qianchuan.jinritemai.com/dataV3/overall-promotion) · [账户报表页面实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/485.4d6b89ec4b.js)

`douyin_qianchuan_get_promotion_account_effect` 的最小请求为 `{"marketing_goal":"product"}`，读取「效果数据」的实绩指标。`marketing_goal` 接受 `product` 或 `live`。`granularity` 接受 `total`、`day` 或 `hour`，默认 `day`，分时最多 7 个自然日。账号开放数据期间选择时，`data_scope` 接受 `overall`（乘方期间）、`roi2`（全域期间）和 `all`（整体），默认 `overall`。未开放该权限时，省略参数或显式选 `all` 均查询账号整体数据。 [数据期间与报表实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/485.4d6b89ec4b.js)

两个工具均接受 `period` 或一对 `start_date` 与 `end_date`。周期可选 `today`、`yesterday`、`last_7_days`、`last_30_days`，默认七天。七天和三十天含当天。自定义日期使用北京时间，最早为当天往前 180 天，区间最多包含 180 个自然日。账户效果自动查询紧邻本期的上一等长区间，返回 `compare_start_date` 和 `compare_end_date`。`totals` 为官网指标总计，`points` 为分日或分时指标。每个指标包含 `code`、`label`、`unit`、`value`、`value_text` 和可空的 `comparison`，其中 `comparison` 的 `value`、`value_text`、`ratio`、`ratio_text` 分别保留平台上期值和变化率。`total` 模式的 `points` 为空数组。 [时间范围和对比字段](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/487.13dadb7b94.js)

`douyin_qianchuan_list_promotion_product_plans` 的最小请求为 `{}`，读取账户可用于乘方数据筛选的商品推广计划，`marketing_goal` 固定返回 `product`。可提供 `keyword`、千川商品 ID `product_id` 和抖音号后台 ID `anchor_id`。支持 `page` 和 `page_size`，默认第 1 页、每页 10 条，允许 1 至 100 条。返回 `page`、`page_size`、`total_count`、`has_more`、官网 `sort_metric` 及 `plans`，每行含 `plan_id`、`name` 和该排序指标 `metric`。商品、抖音号和计划 ID 均为正十进制字符串。 [商品计划目录和分页实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/485.4d6b89ec4b.js)

账户、店铺、标签、日期和 `status` 在两个工具中都返回。效果报表中 `points[].time` 的分日格式为 `YYYY-MM-DD`，分时格式为 `YYYY-MM-DD HH:00`。`total` 模式按总计是否有可用指标确定 `status`，计划目录按当前页是否有计划确定 `status`。金额保留原始数值及平台展示值，零值保留，缺失值返回 `null`。 [标准指标结构](#巨量千川素材与关联计划)

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993223","shop_id":"7601299999999999266",
  "marketing_goal":"product","data_scope":"overall","granularity":"total","timezone":"Asia/Shanghai",
  "start_date":"2026-11-26","end_date":"2026-11-28","compare_start_date":"2026-11-23","compare_end_date":"2026-11-25",
  "status":"results","totals":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00",
    "comparison":{"value":4,"value_text":"¥4.00","ratio":-1,"ratio_text":"-100%"}}],"points":[]
}
```

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993223","shop_id":"7601299999999999266",
  "marketing_goal":"product","start_date":"2026-11-26","end_date":"2026-11-28","timezone":"Asia/Shanghai",
  "status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,"sort_metric":"stat_cost_for_roi2",
  "plans":[{"plan_id":"7620286132042874993","name":"商品计划","metric":
    {"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}}]
}
```

#### 千川乘方商品推广计划效果明细

`douyin_qianchuan_list_promotion_product_plan_effects` 的最小请求是 `{}`。沿用乘方账户报表的标签、统计周期和数据期间，以及商品计划目录的关键词、商品、抖音号及分页参数。商品和抖音号均传入时使用商品明细模块，同时保留两项筛选。`granularity` 默认 `total`，也支持 `day` 和 `hour`。分时最多 7 个自然日。可用 `sort_metric` 指定账号所选且可排序的指标原码，默认降序。传入 `sort_order` 时需指定 `sort_metric`，可选 `asc` 或 `desc`。 [计划明细模块与下钻实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/485.4d6b89ec4b.js)

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`marketing_goal`、`data_scope`、`granularity`、`start_date`、`end_date`、`timezone`、`status`、`page`、`page_size`、`total_count`、`has_more`、`sort_metric`、`sort_order`、`totals` 和 `plans`。沿用平台默认顺序时，两个排序字段为 `null`。`totals` 只取平台提供的汇总指标。`plans` 每行含 `plan_id`、`name`、`delivery_type`、`metrics` 和 `days`。`delivery_type` 随账号的明细字段权限开放。日明细含 `date`（`YYYY-MM-DD`）、`metrics` 和 `hours`。小时明细含北京时间 `time`（`YYYY-MM-DD HH:00`）、平台 `time_text` 和 `metrics`。`status` 对应当前页有无计划。 [原生表格分页与子行](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/487.13dadb7b94.js)

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993223","shop_id":"7601299999999999266",
  "marketing_goal":"product","data_scope":"overall","granularity":"day","start_date":"2026-11-26","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,
  "sort_metric":null,"sort_order":null,"totals":null,"plans":[{
    "plan_id":"7620286132042874993","name":"效果计划","delivery_type":"全域投放",
    "metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}],
    "days":[{"date":"2026-11-27","metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}],"hours":[]}]
  }]
}
```

### 千川全域投放商品分析

在项目管理的 Chrome 中打开千川新版「商品分析」，选好广告账户，再用 `merchant_platform_login` 登记 `douyin_qianchuan`。`douyin_qianchuan_list_roi2_products` 的最小请求为 `{}`。默认使用商品报表最新产出日及此前六天，可选 `last_7_days`、`last_30_days`、`yesterday` 或一对 `start_date`、`end_date`。若查询包含已产出数据的当天，统计区间截至查询时刻。日期均为北京时间，限于截至产出日的 180 个自然日。 [新版商品分析](https://qianchuan.jinritemai.com/dataV3/roi2-product-analysis) · [商品报表前端实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/684.6d84924b60.js)

可传 `tab_id` 指定标签，`keyword` 使用官网商品搜索，`page` 从 1 开始，`page_size` 默认 20，范围为 1 至 100。`sort_metric` 只能使用当前账号所选且允许排序的指标。可同时指定 `sort_order` 为 `asc` 或 `desc`，默认降序。省略排序时优先用已选的全域消耗，其次用首个可排序的已选指标。没有适用指标时由平台决定顺序，两个排序字段均为 `null`。

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`marketing_goal`、`latest_available_date`、`start_date`、`end_date`、`timezone`、`page`、`page_size`、`total_count`、`has_more`、`sort_metric`、`sort_order`、`status`、`summary_metrics` 和 `products`。`status` 表示当前页是否有商品。每行包含十进制字符串 `product_id`、可空 `name` 和 `image_url`，以及当前账号的 `metrics`。汇总直接使用平台返回的 `summary_metrics`。无可读汇总时为 `null`。指标保留 `code`、`label`、`unit`、`value` 和 `value_text`。零值保留，缺失和占位显示为 `null`。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993811","shop_id":"7601299999999999866",
  "marketing_goal":"product","latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","page":1,"page_size":20,"total_count":1,"has_more":false,"status":"results",
  "sort_metric":"stat_cost_for_overall_roi2","sort_order":"desc","summary_metrics":null,"products":[{
    "product_id":"7601299999999999711","name":"示例商品","image_url":null,
    "metrics":[{"code":"stat_cost_for_overall_roi2","label":"全域消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}]
  }]
}
```

### 千川全域投放商品详情概览

`douyin_qianchuan_get_roi2_product_detail_overview` 的最小请求为 `{"product_id":"7601299999999999711"}`。使用商品分析列表返回的 `product_id` 和同一已登记千川广告账户。`tab_id`、`period` 和显式统计日期沿用商品列表的规则。`granularity` 可传 `total`、`day` 或 `hour`，默认 `day`。默认与统计区间之前相邻的等长区间对照。自定义对照时，`compare_start_date` 和 `compare_end_date` 成对传入。区间最长 180 个自然日，须完全早于统计期，起始日最早可选统计开始日前 360 天。 [商品详情前端实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/684.6d84924b60.js)

`material_type` 可传 `all`、`video`、`image` 或 `carousel`，默认 `all`，图文需要当前账户权限。`anchor_ids` 可传 1 至 100 个不重复的内部抖音号 ID，适用于全部、视频和图文。内部 ID 可通过 `douyin_qianchuan_list_roi2_product_anchors` 查找。全部素材按抖音号筛选时沿用官网口径排除商品卡。默认使用账号已选指标，也可用 `metric_codes` 指定 1 至 12 个不重复的可用指标原码。

结果返回平台、标签、广告账户、店铺、商品 ID、投放类型、素材类型、账号筛选、粒度、北京时间的产出日、统计期和对照期。`totals` 使用平台汇总，缺少可读汇总时为 `null`。`points` 按时间升序排列，汇总模式返回空数组。分日时间为 `YYYY-MM-DD`，分时为 `YYYY-MM-DD HH:mm`。趋势按平台配置的源字段读取，输出保留所选指标原码。仅有汇总的指标出现在 `totals`。响应过大时可分批读取不同指标，每批使用同一完整统计期和对照期。单指标仍超过读取上限时返回 `PAGE_RESULT_TOO_LARGE`，可缩短统计期后重试。

每项指标提供 `code`、`label`、`unit`、`value`、`value_text` 和可空的 `comparison`。对照对象含对照 `value`、`value_text`、变化比率 `ratio` 和平台显示 `ratio_text`，保留平台零值。当统计期和对照期均无可读值时，`status` 为 `empty`。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993811","shop_id":"7601299999999999866",
  "marketing_goal":"product","product_id":"7601299999999999711","material_type":"all","anchor_ids":[],"granularity":"day",
  "latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "compare_start_date":"2026-11-15","compare_end_date":"2026-11-21","timezone":"Asia/Shanghai","status":"results",
  "totals":null,"points":[{"time":"2026-11-28","metrics":[{
    "code":"stat_cost_for_overall_roi2","label":"全域消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00",
    "comparison":{"value":5,"value_text":"¥5.00","ratio":-1,"ratio_text":"-100%"}
  }]}]
}
```

### 千川商品分析带货抖音号

`douyin_qianchuan_list_roi2_product_anchors` 的最小请求为 `{}`。使用已登记的商品分析标签和广告账户，可选 `tab_id`、商品列表的日期参数、抖音号名称 `keyword`、`page` 和 `page_size`。页码从 1 开始，默认每页 10 条，可传 1 至 100。官网按 `stat_cost_for_roi2` 降序查找该广告账户在所选周期内的带货抖音号。 [带货抖音号筛选实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/684.6d84924b60.js)

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`marketing_goal`、统计日期、产出日、时区、页码、每页条数、`total_count`、`has_more`、`sort_metric`、`status` 和 `anchors`。每个账号含长数字字符串 `anchor_id`、可空 `display_id`、`name`、`avatar_url` 及数值授权类型数组 `auth_types`。在商品报表的 `anchor_ids` 中使用 `anchor_id`。`total_count` 和 `has_more` 采用官网分页口径。官网部分记录可能缺少可选的内部 ID，因此该页 `anchors` 数量可以少于分页条数。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993811","shop_id":"7601299999999999866",
  "marketing_goal":"product","latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,
  "sort_metric":"stat_cost_for_roi2","anchors":[{"anchor_id":"7601299999999999695","display_id":"demo-show",
    "name":"示例抖音号","avatar_url":null,"auth_types":[3]}]
}
```

### 千川商品全域投放分组明细

`douyin_qianchuan_list_roi2_product_detail_breakdown` 的最小请求为 `{"product_id":"7601299999999999721"}`。使用商品列表返回的商品 ID，与概览共用 `tab_id`、统计日期、`granularity`、素材类型和 `anchor_ids`。`group_by` 可传 `anchor`、`plan` 或 `material`。默认按抖音号分组，图片默认按计划分组。全部素材可按抖音号或计划查询，图片可按计划或素材查询，视频和有权限的图文可用三种分组。全部素材按抖音号分组，或按计划分组且指定抖音号时，沿用官网商品卡排除规则。 [商品详细数据实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/684.6d84924b60.js)

`page` 默认 1，`page_size` 默认 20，可传 1 至 100。默认以平台可用的 `stat_cost_for_roi2` 降序，缺少该指标时由平台决定顺序。`sort_field` 可指定账号可排序的指标原码，素材分组也支持 `material_create_time_v2`。`sort_order` 可传 `asc` 或 `desc`。工具按官网报表定义返回该分组的可用指标。超出单次读取容量时可拆分页，通过各分段的计数和汇总核对当前页。单条分组记录仍超过读取上限时返回 `PAGE_RESULT_TOO_LARGE`，可缩短统计期后重试。

结果含平台、标签、广告账户、店铺、商品 ID、投放类型、素材类型、内部抖音号筛选、统计日期、产出日、时区、`group_by`、`granularity`、`page`、`page_size`、`total_count`、`has_more`、`sort_field`、`sort_order`、`status`、可空平台 `summary_metrics` 和 `records`。每条记录含 `kind`、可空 `name`、`metrics`、`days`。抖音号记录另含可空的内部 `anchor_id`、`display_id` 和 `avatar_url`，计划记录含 `plan_id` 和可空的 `anchor_display_id`，素材记录含 `material_id`、可空的 `created_at_text` 和 `preview_url`。AIGC 动态素材的 `kind` 为 `aigc_dynamic`，`material_id` 为 `null`。视频和图文按计划分组时，同一计划可对应多个抖音展示号。需过滤抖音号时，可在目录中查找内部 ID。

`days` 含北京时间 `date`、`metrics` 及 `hours`。分时记录含规范化 `time`、平台显示 `time_text` 和 `metrics`。汇总模式的 `days` 为空，分日模式的 `hours` 为空。指标含 `code`、`label`、`unit`、`value` 和 `value_text`。零值保留，占位和缺失显示为 `null`。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993811","shop_id":"7601299999999999866",
  "marketing_goal":"product","product_id":"7601299999999999721","material_type":"video","anchor_ids":[],"group_by":"plan",
  "granularity":"hour","latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","status":"results","page":1,"page_size":20,"total_count":1,"has_more":false,
  "sort_field":"stat_cost_for_roi2","sort_order":"desc","summary_metrics":null,"records":[{
    "kind":"plan","plan_id":"7601299999999999795","name":"示例投放计划","anchor_display_id":"demo-show",
    "metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}],
    "days":[{"date":"2026-11-28","metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}],
      "hours":[{"time":"2026-11-28 23:00","time_text":"23:00~00:00",
        "metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}]}]}]
  }]
}
```

### 千川全域投放直播分析

在项目管理的 Chrome 中打开千川新版「直播分析」，选好广告账户，再用 `merchant_platform_login` 登记 `douyin_qianchuan`。两项工具共用登录和 Cookie，可用 `tab_id` 指定标签。两项均接受 `period`（默认 `last_7_days`，也可用 `today` 或 `yesterday`）或一对 `start_date` 和 `end_date`。默认以直播报表自己的最新产出日结束。平台未返回产出日时，默认以昨天为截止日，`latest_available_date` 为 `null`。也可按直播列表的日期规则，指定截至今天的最近 90 个自然日内的任一连续区间，单次最长 7 个自然日。日期均按北京时间计算。`page` 默认 1，`page_size` 默认 10，可传 1 至 100。 [新版直播分析](https://qianchuan.jinritemai.com/dataV3/roi2-live-analysis) · [账号选择和场次表格实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/611.6b9d68f51f.js)

`douyin_qianchuan_list_roi2_live_anchors` 的最小请求为 `{}`，可传 `keyword` 搜索官网抖音账号名称。平台按 `stat_cost_for_roi2` 降序返回。`anchors` 每行含内部 `anchor_id`、可空的展示号 `display_id`、可空 `name`、可空 `avatar_url` 和 `auth_types`（平台授权类型数值数组）。目录记录可作为场次查询的输入。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993551","shop_id":"7601299999999999551",
  "marketing_goal":"live","latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,
  "sort_metric":"stat_cost_for_roi2","anchors":[{"anchor_id":"7601299999999999695","display_id":"example-show","name":"示例主播",
    "avatar_url":null,"auth_types":[1]}]
}
```

`douyin_qianchuan_list_roi2_live_sessions` 的最小请求为 `{"anchor_id":"7601299999999999695"}`。使用目录的内部 ID 查询该抖音号的已结束场次。平台缺省按 `room_start_time` 降序排列。可用 `sort_metric` 指定 `room_start_time` 或账号已选且可排序的指标原码，同时可用 `sort_order` 指定 `asc` 或 `desc`。

两项都返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`marketing_goal`、`latest_available_date`、`start_date`、`end_date`、`timezone`、`status`、`page`、`page_size`、`total_count`、`has_more` 和 `sort_metric`。`status` 表示当前页有无记录。场次结果另含筛选用的 `anchor_id`、`sort_order`、可空的 `summary_metrics` 和 `sessions`。每场含字符串 `room_id`、可空 `name`、`anchor_display_id`、`started_at_text`、`ended_at_text`、`room_status_code`、`cover_url` 和 `metrics`。时间文本保留平台显示格式，场次可跨午夜。`summary_metrics` 取平台汇总。指标保留 `code`、`label`、`unit`、`value`、`value_text`，零值保留，缺失和占位值为 `null`。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993551","shop_id":"7601299999999999551",
  "marketing_goal":"live","latest_available_date":"2026-11-28","start_date":"2026-11-22","end_date":"2026-11-28",
  "timezone":"Asia/Shanghai","status":"results","page":1,"page_size":10,"total_count":1,"has_more":false,
  "anchor_id":"7601299999999999695","sort_metric":"room_start_time","sort_order":"desc","summary_metrics":null,
  "sessions":[{"room_id":"7501299999999999656","name":"示例场次","anchor_display_id":"example-show","started_at_text":"2026-11-27 23:55:00",
    "ended_at_text":"2026-11-28 00:45:00","room_status_code":"4","cover_url":null,
    "metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}]}]
}
```

#### 千川正在直播场次

`douyin_qianchuan_list_roi2_current_live_sessions` 的最小请求为 `{}`，可传 `tab_id` 指定已登记的新版直播分析标签。工具查询当前广告账户正在直播的场次，使用北京时间当天零点至查询时刻的窗口，按开播时间升序读取平台卡片的前 200 条。跨午夜仍在直播的场次可出现在结果中。 [千川正在直播卡片实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/611.6b9d68f51f.js)

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`marketing_goal`、`timezone`、`as_of`、`status`、`total_count`、`truncated` 和 `sessions`。`as_of` 是北京时间快照，格式为 `YYYY-MM-DD HH:mm:ss`。平台未提供总数时，`total_count` 为 `null`。返回满 200 条且平台未提供总数时，`truncated` 为 `null`。`sessions` 每行含字符串 `room_id` 和可空的 `name`、`anchor_display_id`、`started_at_text`、`cover_url`、`duration_minutes`。`anchor_display_id` 保留平台展示号。`started_at_text` 优先使用平台文案，仅有时间戳时转为北京时间。时长按快照时刻和可读开播时间计算，取整且最小为 1 分钟，开播时间不可读时为 `null`。`status` 表示有无正在直播的场次。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993611","shop_id":"7601299999999999511",
  "marketing_goal":"live","timezone":"Asia/Shanghai","as_of":"2026-11-28 09:15:00","status":"results",
  "total_count":1,"truncated":false,"sessions":[{"room_id":"7501299999999999731","name":"示例直播间",
    "anchor_display_id":"example-show","started_at_text":"2026-11-28 09:00:00","cover_url":null,"duration_minutes":15}]
}
```

#### 千川直播核心数据与趋势

`douyin_qianchuan_get_roi2_live_core` 和 `douyin_qianchuan_get_roi2_live_core_trend` 共用已登记的新版直播分析页。两项的最小请求都是 `{"anchor_id":"7601299999999999695"}`，其中 `anchor_id` 来自抖音号目录。可选 `tab_id`、`period`（`last_7_days` 或 `yesterday`）或一对 `start_date` 和 `end_date`。默认以直播报表最新产出日结束，平台无产出日时回退到昨天。显式日期须在截至该日的最近 90 个自然日内，单次最长 7 个自然日。默认使用当前广告账户已选指标，可传 `metric_codes` 指定 1 至 12 个不重复的账号可用指标原码，返回顺序与传入顺序一致。 [千川核心数据和趋势实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/611.6b9d68f51f.js)

两项都返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`anchor_id`、`marketing_goal`、`latest_available_date`、`start_date`、`end_date`、`timezone` 和 `status`。日期及趋势时间均使用北京时间。核心汇总额外返回 `compare_start_date`、`compare_end_date` 和 `totals`，对照区间是紧邻本期之前的等长区间，沿用平台 `room_type=roi2` 口径。指标包含 `code`、`label`、`unit`、`value`、`value_text` 和可空的 `comparison`。`comparison` 保留平台的上期 `value`、`value_text` 和变化率 `ratio`、`ratio_text`。有数值或可读指标时 `status` 为 `results`，无核心汇总时为 `empty` 且 `totals` 为 `null`。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993551","shop_id":"7601299999999999551",
  "marketing_goal":"live","anchor_id":"7601299999999999695","latest_available_date":"2026-11-28",
  "start_date":"2026-11-26","end_date":"2026-11-28","timezone":"Asia/Shanghai","status":"results",
  "compare_start_date":"2026-11-23","compare_end_date":"2026-11-25","totals":[{
    "code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00",
    "comparison":{"value":8,"value_text":"¥8.00","ratio":-1,"ratio_text":"-100%"}
  }]
}
```

趋势额外接受 `granularity`（默认 `day`，也可用 `hour` 或 `five_minute`）。输出的 `metric_mapping` 记录基础指标 `code` 及该粒度在千川中的 `source_code`。`points` 按时间升序，每点含 `time` 和 `metrics`。日期点使用 `YYYY-MM-DD`，小时和五分钟点使用 `YYYY-MM-DD HH:mm`。响应超过读取上限时，工具按日期及指标分段读取并合并。任何分段读取失败，整次查询返回错误。保留平台给出的零值，缺值和占位为 `null`。所有时间点均无可读指标时，`status` 为 `empty` 且 `points` 为空数组。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993551","shop_id":"7601299999999999551",
  "marketing_goal":"live","anchor_id":"7601299999999999695","latest_available_date":"2026-11-28",
  "start_date":"2026-11-26","end_date":"2026-11-28","timezone":"Asia/Shanghai","status":"results","granularity":"five_minute",
  "metric_mapping":[{"code":"stat_cost_for_roi2","source_code":"spend_5m"}],
  "points":[{"time":"2026-11-28 08:05","metrics":[{"code":"stat_cost_for_roi2","label":"消耗","unit":"currency_yuan","value":0,"value_text":"¥0.00"}]}]
}
```

#### 千川直播流量承接

`douyin_qianchuan_get_roi2_live_funnel` 的最小请求为 `{"anchor_id":"7601299999999999695"}`，使用直播账号目录返回的内部抖音号 ID。沿用已登记的新版直播分析页和核心数据的 `tab_id`、`period` 及自定义日期规则。漏斗阶段、顺序及连接关系取自千川漏斗模块的分组配置。有效配置中没有漏斗阶段时返回 `empty`。 [千川流量承接页面实现](https://lf3-ad-platform.byteadverts.com/obj/ad-platform/ecom/fe/qc_data/static/js/async/611.6b9d68f51f.js)

返回 `platform`、`tab_id`、`advertiser_id`、`shop_id`、`anchor_id`、`marketing_goal`、`latest_available_date`、`start_date`、`end_date`、`timezone`、`status`、`stats_source`、`stage_metrics` 和 `conversion_rates`。`stats_source` 标明统计指标来自平台首行（`row`）还是汇总（`totals`），无统计来源时为 `null`。`stage_metrics` 保留阶段顺序，每项含 `code`、`label`、`unit`、`value` 和 `value_text`。`conversion_rates` 只包含能连接到更后阶段的指标，额外给出 `from_code`、`to_code` 及 `value_source`。优先使用平台数值，标为 `platform`。缺少数值时，可用两个阶段的原始数字除得转化率，标为 `derived`，`value` 用小数表示。无法推算时保留平台可读文案并标为 `platform`，数值为 `null`。分母为零或阶段值缺失时，工具无法推算。实际零值保留，缺失和占位为 `null`。`status` 表示有无可读的阶段指标或转化率。

```json
{
  "platform":"douyin_qianchuan","tab_id":"tab","advertiser_id":"9007199254740993663","shop_id":"7601299999999999432",
  "marketing_goal":"live","anchor_id":"7601299999999999695","latest_available_date":"2026-11-28",
  "start_date":"2026-11-22","end_date":"2026-11-28","timezone":"Asia/Shanghai","status":"results","stats_source":"row",
  "stage_metrics":[{"code":"exposure","label":"曝光人数","unit":null,"value":100,"value_text":"100"},
    {"code":"viewers","label":"进房人数","unit":null,"value":40,"value_text":"40"}],
  "conversion_rates":[{"code":"view_rate","label":"进房转化率","unit":"percent","value":0.4,"value_text":"40.00%",
    "from_code":"exposure","to_code":"viewers","value_source":"derived"}]
}
```

## 天猫品牌数据银行

在项目管理的 Chrome 中打开数据银行，选择有权限的品牌，并用 `merchant_platform_login` 以 `platform: "taobao_databank"` 登记。登记时核对页面淘宝会话与后台账号，并在共用 Cookie 快照里保存当前品牌及生效的目录和资产请求 Cookie。切换品牌后，在该品牌页面重新登记。历史登记记录首次使用新工具时需要重新登记。各工具的最小请求按下文契约，可传 `tab_id` 指定标签。品牌 ID 由已登记会话提供。 [数据银行入口](https://databank.tmall.com/welcome)

`taobao_databank_read_current_report` 的最小请求为 `{}`，可传 `tab_id`、`report_title` 和 `max_rows`。读取标题为「消费者资产」的当前表格，返回通用报表字段，以及登记会话的 `brand_id`。报表本身须明确对应所选品牌，缺少归属证据返回 `unrecognized`，品牌冲突返回 `IDENTITY_MISMATCH`。消费者资产卡片使用下文专用工具读取。

```json
{"platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","store_id":null,"brand_id":"9007199254740995",
 "report_title":"消费者资产","status":"results","columns":["消费者人数"],"rows":[["2,345"]],"truncated":false,"pagination":null}
```

`taobao_databank_list_brands` 读取当前账号的品牌切换目录。顶层返回固定 `platform`、`tab_id`、`account_id` 和选中的 `brand_id`。数组 `brands` 保持页面目录顺序，每项包含十进制字符串 `brand_id`、可空字符串 `brand_name` 和可空整数 `status_code`。前端将状态码 1 显示为禁用，其他值保留平台原码。目录缺少所选品牌时返回 `IDENTITY_MISMATCH`，所选品牌已禁用时返回 `PERMISSION_DENIED`。切换品牌在浏览器中操作。 [公开前端的品牌目录实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/main.js)

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "brands":[{"brand_id":"9007199254740995","brand_name":"红伞","status_code":0},
    {"brand_id":"9007199254740997","brand_name":"蓝伞","status_code":1}]
}
```

`taobao_databank_read_current_consumer_assets` 在「消费者资产分析」页读取已渲染的五张卡片。返回相同的平台、标签、账号和品牌标识，以及 `consumer_assets`（总量）、`awareness`（认知）、`interest`（兴趣）、`purchase`（购买）、`loyalty`（忠诚）。精确人数返回非负安全整数，`万` 和 `亿` 等缩写保留显示文本，缺失、占位和无法辨认的值为 `null`。总量取平台总量卡。可空的 `selected_date` 以 `YYYY-MM-DD` 返回日期控件的选中值。切换日期时卡片可能稍后更新，卡片实际统计日需另行核对。 `status` 为 `results`（有可读卡片）、`empty`（卡片区域明确显示暂无数据）或 `unrecognized`（包括加载中或未知布局）。 [公开前端的资产卡片实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js) · [阿里巴巴 AIPL 指标说明](https://developer.alibaba.com/docs/doc.htm?articleId=109213&docType=1)

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"9007199254740995",
  "status":"results","selected_date":"2026-11-14","consumer_assets":2345,
  "awareness":0,"interest":"1.2万","purchase":null,"loyalty":null
}
```

受控 Chrome 已核对目录请求、品牌及路径 Cookie 归属、品牌切换中止、页面权限和登录过期、卡片零值、缩写与隐藏数据。原生权限限制页和已过期的分组返回 `PERMISSION_DENIED`。当此类标签处于前台且省略 `tab_id`，工具会返回该标签的权限状态。公开前端对无值卡片也会显示占位符，卡片均为占位符时返回 `unrecognized`。真实账号需核对可见品牌、禁用状态、登录会话信号、卡片数量与实际统计日，并记录无品牌权限和无数据时的页面表现。

### 消费者资产日趋势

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

`taobao_databank_read_current_opportunity_audiences` 读取消费者资产分析中「品牌增长机会发现」。最小入参为 `{}`，可传 `tab_id`。在浏览器选定统计日后调用。工具沿用 `merchant_platform_login`，以当前标签的品牌和统计日同源核对卡片与报表响应。相应请求为 `GET /api/paasapi`，查询路径固定为 `/api/v1/brand/chance/customer`，`ds` 为页面选中的日期。商家快照包含该路径的 Cookie。旧快照若缺少该路径独有的 Cookie，会要求重新登记当前标签。 [官方卡片与报表实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)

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

`taobao_databank_read_current_campaign_crowd_source` 读取数据银行营销活动沉淀人群列表中，已打开的直播、短视频或营销平台「详情」。最小请求为 `{}`，可选 `tab_id` 为 `browser_list_tabs` 返回的标签 ID。工具核对品牌、`#/fetchCrowd` 当前人群、类型和表单，通过已登记的商家会话对 `/api/paasapi` 发出固定 GET，请求路径为 `/api/v1/marketing`。 [官方详情页面及读取方式](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/9397.js)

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

### 已购会员应用报告

用有已购应用报告权限的品牌账号，在数据银行打开「粉丝会员分析」下的「已购应用报告」，沿用 `merchant_platform_login` 登记当前品牌标签。两项工具的最小请求均为 `{}`，可用 `tab_id` 指定标签。目录通过 `GET /api/paasapi` 的 `/customizeReport/getInnerPurchaseReport` 读取，参数为 `source=CUSTOM` 和 `menu=memberFans`。当前报告详情通过同一代理的 `/customizeReport/getReport` 读取，`reportId` 来自当前标签中已核对的报告。 [官方已购报告页面](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6142.js)

`taobao_databank_list_purchased_member_reports` 按目录原顺序分页。可选的 `offset` 范围为 `0` 到 `4096`，默认 `0`。可选的 `limit` 范围为 `1` 到 `100`，默认 `50`。返回会话字段 `platform`、`tab_id`、`account_id`、`brand_id`，以及 `status`、`current_report_id`、`offset`、`total_count`、`next_offset` 和 `rows`。每条记录含 `report_id` 和 `report_name`。源目录为空且页面显示空态时为 `empty`。页面不匹配时为 `unrecognized`，`rows` 为空数组，`current_report_id`、`total_count` 和 `next_offset` 为 `null`。超出目录末尾时保留 `results` 和源目录总数，`rows` 为空数组。源目录超过 `4096` 条时返回 `PAGE_RESULT_TOO_LARGE`。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80215",
  "status":"results","current_report_id":"70163","offset":0,"total_count":2,"next_offset":1,
  "rows":[{"report_id":"70163","report_name":"粉丝购买力报告"}]
}
```

`taobao_databank_read_current_purchased_member_report` 返回同样的会话字段、`status` 和 `report`。`report` 中的 `selected_date` 是页面当前统计日，需与已加载报告和日期控件一致。`available_dates` 是应用开放的可选统计日，保留源顺序。`renderer` 表示应用选择的展示方式，可为 `quick_bi_excel`、`quick_bi_dashboard` 或 `insight_engine`。`workbook_count` 为 Quick BI 应用的工作簿数量，在数据引擎应用中为 `null`。无可选统计日时，`selected_date` 为 `null`。平台凭据相关字段会被屏蔽。`unrecognized` 时 `report` 为 `null`。明确的登录失效、权限不足及平台校验使用项目标准错误。统计数据、表格列及指标口径需用有权阅读对应应用的品牌账号验收。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80215",
  "status":"results","report":{"report_id":"70163","report_name":"粉丝购买力报告",
    "selected_date":"2026-11-28","available_dates":["2026-11-28","2026-11-15"],
    "renderer":"quick_bi_excel","workbook_count":2}
}
```

### 短视频和图文自定义报告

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

### 自定义商品分析报告

用有自定义商品分析权限的品牌账号登记数据银行标签，进入「商品分析」下的「自助分析」。两个工具的最小请求均为 `{}`，可传 `tab_id` 指定标签。工具沿用已登记品牌会话和 `/api/paasapi` 的路径 Cookie，使用 `GET /api/paasapi` 的 `/api/item/report/list` 读取报告。 [官网页面、筛选及报告接口](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3251.js) · [官网列表及当前报告状态](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/4670.js)

`taobao_databank_list_commodity_analysis_reports` 在目录页按工具参数查询。`page` 从 1 开始，每页 10 条。可指定 `item_type`（`Item` 商品或 `ItemSet` 商品集）、`cycle`（`ONCE` 指定时段或 `CYCLE` 自动追踪）及 `report_status`（`SUCCESS`、`UPDATING`、`FAILED` 或 `TRACKING_STOPPED`）。`keyword` 最长 240 字符，搭配 `search_by` 指定搜索报告名称（`Report`，默认）、商品名称（`Item`）或商品编号（`ItemId`）。排序字段 `sort_by` 支持 `CREATE_TIME`（默认）或 `MODIFIED_TIME`，`sort_direction` 支持 `DESC`（默认）或 `ASC`。

目录返回身份字段 `platform`、`tab_id`、`account_id`、`brand_id`，以及 `status`、生效的页码和查询条件、`page_size`、`total_count`、`has_more` 与 `rows`。每条记录含报告编号和名称、商品或商品集的编号和名称、类型、周期、报告状态、配置的分析起止日期、创建日期、最近完成更新的日期及 `can_view`。日期用 `YYYY-MM-DD`，编号用字符串，`can_view` 为布尔值，状态为 `SUCCESS` 或 `TRACKING_STOPPED` 时可查看。缺失及受凭据过滤的字符串或日期为 `null`。报告仍在创建或待计算时，更新日期为 `null`。确认无数据或请求页超过末页时为 `empty`。页面或身份上下文无法对应时为 `unrecognized`，总数和后续分页状态为 `null`，记录为空。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80524",
  "status":"results","page":2,"page_size":10,"total_count":11,"has_more":false,
  "item_type":"ItemSet","cycle":"CYCLE","report_status":"TRACKING_STOPPED","keyword":"新品套组","search_by":"Item",
  "sort_by":"MODIFIED_TIME","sort_direction":"ASC",
  "rows":[{"report_id":"9007199254740997","report_name":"双11商品集复盘","item_type":"ItemSet",
    "item_id":"9007199254740999","item_name":"新品套组","cycle":"CYCLE","report_status":"TRACKING_STOPPED",
    "analysis_start_date":"2026-11-01","analysis_end_date":"2026-11-30","created_date":"2026-11-01",
    "updated_date":"2026-11-30","can_view":true}]
}
```

`taobao_databank_read_current_commodity_analysis_report` 读取页面已经打开的报告。工具用报告名检索授权列表的前 10 页，并要求编号和记录均与页面一致。返回相同的身份字段、`status` 和 `report`。`report` 含目录行的全部字段及以下当前分析条件。

- `analysis_mode` 为 `single_day`（单日）或 `cumulative`（累计）。`selected_start_date` 和 `selected_end_date` 是实际选中日期，单日模式的两个日期相同。自动追踪报告的累计范围取已产出日期的首日和末日。
- `includes_presale` 为布尔值，对应页头的预购行为口径。
- `crowd_type` 为 `all`、`custom` 或 `strategy`。选择所有消费者时，`crowd_id` 为 `null`。
- `industry_scope` 是页面发给分析报表的行业能力代码，可能为 `1`、`2`、`1,2` 或 `null`。

当前条件或授权记录无法核对时为 `unrecognized`，`report` 为 `null`。明确的登录失效、权限不足和平台校验使用项目标准错误。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80524",
  "status":"results","report":{"report_id":"9007199254740997","report_name":"双11商品集复盘",
    "item_type":"ItemSet","item_id":"9007199254740999","item_name":"新品套组","cycle":"CYCLE","report_status":"TRACKING_STOPPED",
    "analysis_start_date":"2026-11-01","analysis_end_date":"2026-11-30","created_date":"2026-11-01",
    "updated_date":"2026-11-30","can_view":true,"analysis_mode":"single_day","selected_start_date":"2026-11-18",
    "selected_end_date":"2026-11-18","includes_presale":true,"crowd_type":"strategy","crowd_id":"online","industry_scope":"1,2"}
}
```

### 报告涵盖商品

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

### 商品集管理

用有商品集管理权限的品牌账号登记数据银行标签，进入「商品分析」下的「商品集管理」。两个工具的最小请求均为 `{}`，可用 `tab_id` 指定标签。两项查询沿用项目商家会话和 `/api/paasapi` 的路径 Cookie。 [官方目录实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/3251.js) · [官方目录响应结构](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6965.js)

`taobao_databank_list_item_sets` 通过 `GET /api/paasapi` 的 `/api/item/list` 查询目录。`page` 从 1 开始，每页 10 条。`keyword` 为商品集名称搜索，去掉两端空白后提交，默认空字符串，输入上限 240 字符。工具使用工具入参查询并保留页面当前筛选。

目录返回 `platform`、`tab_id`、`account_id`、`brand_id`、`status`、`keyword`、`page`、`page_size`、`total_count`、`has_more` 与 `rows`。每条记录含字符串编号 `item_set_id`、名称 `item_set_name`、原生来源和状态代码 `source` 与 `item_set_status`、商品数量 `item_count` 及浏览器本地创建日期 `created_date`。一万及以下的可见数量返回整数，超过 10,000 的数量保留页面显示 `"10,000+"`。计算中（`CREATING`）或失败（`CREATE_FAILED`）时商品数量为 `null`。无数据或查询超过末页时为 `empty`。页面无法绑定时为 `unrecognized`，总数和续页状态为 `null`，记录为空。

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80526",
  "status":"results","keyword":"重点","page":1,"page_size":10,"total_count":1,"has_more":false,
  "rows":[{"item_set_id":"9007199254741099","item_set_name":"店铺重点商品集",
    "source":"CUSTOM","item_set_status":"CREATED","item_count":"10,000+","created_date":"2026-12-01"}]
}
```

`taobao_databank_read_current_item_set_rules` 用当前只读详情标签，通过 `GET /api/paasapi` 的 `/api/item/condition` 按当前编号读取已保存条件，并核对只读页的商品集名称。返回相同身份字段、`status`、`item_set_id`、`item_set_name` 和有序的 `rules`。最多返回官方编辑页支持的 30 条条件。

各条件包含与上一条的关系 `relation`、已选一级和二级条件键 `selection_lv1`、`selection_lv2`，以及与该条件类型对应的 `values` JSON 对象。首条关系为 `null`，常见关系为 `INTERSECT`（交）、`UNION`（并）、`DIFF`（差）。未选二级时为 `null`。条件键可为字符串或整数。具体参数由页面条件组件决定，数组及对象保留其结构，超过 JavaScript 安全整数范围的数字在 Chrome 提供精确原文时返回该原文字符串。凭据字段与值按项目规则过滤。空条件为 `rules: []`。页面或条件无法核对时为 `unrecognized`，编号与名称为 `null`，条件列表为空。明确的登录失效、权限不足和平台校验使用项目标准错误。 [官方只读详情实现](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/7568.js) · [官网条件组件](https://g.alicdn.com/base-tech-fe/ie-crowdpick-page/1.0.0/index.js)

```json
{
  "platform":"taobao_databank","tab_id":"tab","account_id":"品牌账号","brand_id":"80526",
  "status":"results","item_set_id":"9007199254741099","item_set_name":"店铺重点商品集",
  "rules":[
    {"relation":null,"selection_lv1":"SHOP","selection_lv2":"PRODUCT_ID",
      "values":{"itemList":["9007199254741123"]}},
    {"relation":"INTERSECT","selection_lv1":"CATEGORY","selection_lv2":27,
      "values":{"categoryList":[[101,"叶子类目"]]}}
  ]
}
```

### 算力券余额和接收明细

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

## 淘宝星河订单管理

在项目管理的 Chrome 登录已开通淘宝星河的账号，选择有订单权限的身份，并打开「订单管理」。使用 `merchant_platform_login` 以 `platform: "taobao_star"` 登记标签。工具核对所选标签已挂载的身份、平台用户信息和权限，各自确认操作人、资产账号和员工角色。订单读取前后核对同一身份和路径 Cookie。其他标签切换账号后，若此标签仍显示原账号订单，工具返回 `IDENTITY_MISMATCH`。登录失效、权限不足和需要人工验证时返回项目标准错误。 [星河账号范围](https://terms.alicdn.com/legal-agreement/terms/b_platform_service_agreement/20260203202028210/20260203202028210.html) · [官网会话客户端](https://g.alicdn.com/mm/union-star/0.7.11/portal.js)

`taobao_star_list_orders` 的最小请求为 `{}`。可用 `tab_id` 指定已登记的订单管理页，`page` 从 1 起，`page_size` 接受 10、20、30 或 50，默认为 20。`keyword` 去掉两端空白后最长 240 字符，默认按订单名称（`order_name`）搜索。指定 `search_by: "order_id"` 时填页面展示订单号的数字字符串。`order_status` 接受状态字典的编码。`member_type` 仅适用于品牌身份，接受投放方式字典的编码，默认沿用官网品牌投放值 `"5"`。工具先核对指定值在当前字典中可用，再发起订单查询。已挂载的订单管理页通过 `GET /api/one/order/list` 使用工具入参分页及筛选。 [订单页面、筛选与字段](https://g.alicdn.com/mm/union-star/0.7.11/caefc703.async.js) · [订单查询及字典接口](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

返回 `platform`、`tab_id`、操作人的 `account_id`、资产账号的 `asset_member_id` 和当前 `role_type`。页级结果包含生效的查询参数、`total_count`、`has_more` 及按平台顺序返回的 `rows`。当前页无订单时，`status` 为 `empty`，有订单时为 `results`。当前页条数和平台总数不符时返回 `PAGE_READ_FAILED`。

每行包含后端内部 `order_id` 和页面的 `display_order_id`，均为字符串。方案编号、名称及 BN 号仅在资产账号开放方案列时返回。代理商的编号和名称遵循品牌账户的代投列规则。投放起止时间保留页面时区使用的日期或日期时间。官网的无截止日标记返回 `null`。`budget_fen` 是订单预算，`service_fee_fen` 是平台服务费，`total_fen` 是页面合计，三项均为整数分。平台未提供服务费时服务费字段为 `null`，页面合计按零服务费计算。缺失、无法按契约读取或受凭据过滤的字段为 `null`。

```json
{
  "platform":"taobao_star","tab_id":"tab","account_id":"70001","asset_member_id":"9007199254741143","role_type":5,
  "status":"results","page":2,"page_size":20,"search_by":"order_name","keyword":"复购推广",
  "order_status":"2","member_type":"6","total_count":21,"has_more":false,
  "rows":[{"order_id":"9207199254741189","display_order_id":"9407199254741151","order_name":"复购推广",
    "project_id":"61003","project_name":"秋季项目","proposal_id":"61009","proposal_name":"内容方案","proposal_brief_number":"BN-61010","member_id":"61203",
    "member_name":null,"service_provider_name":"执行服务商","status_code":"2","status_label":"进行中","business_mode":"联合投放",
    "media":"站外媒体","resource_mode":"短视频","payment_type":"线上支付","delivery_start":"2026-11-01 08:30:00",
    "delivery_end":null,"budget_fen":13327,"service_fee_fen":0,"total_fen":13327}]
}
```

### 当前订单推广效果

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

已确认的空页返回 `status: "empty"` 和 `rows: []`。当前标签未打开可识别的抽屉时返回 `status: "unrecognized"` 和 `report: null`。平台回显页与请求不一致时返回 `PAGE_READ_FAILED`。读取期间关闭抽屉或切换分页时返回 `PAGE_CHANGED`。平台要求人工验证时停止读取。已有星河登记首次读取遇到 `AUTH_EXPIRED` 时，可在当前已登录标签通过原有 `merchant_platform_login` 更新 Cookie 范围。

### 投流产品

`taobao_star_list_current_order_feed_products` 读取淘宝星河订单详情当前「投流产品」标签。使用已登记的星河商家会话。工具核对标签中的内部订单编号、当前订单的投流产品权限和已选任务状态，按该订单分页查询。官网用独立的状态目录提供选项。 [官网标签与字段](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网请求实现](https://g.alicdn.com/mm/union-star/0.7.11/39473c9f.async.js)

最小请求为 `{}`。可用 `tab_id` 指定已登记的标签，`page` 指定从 1 起的页码，`page_size` 指定 10、20、30 或 50 条。省略分页字段时使用当前页设置。任务状态沿用页面选择。已选项在返回中带原始编码和标签，编码可以是字符串或整数。平台状态目录未提供已选项且当前为无筛选时，`status_filter` 为 `null`。

每行返回产品名称、属性名称、状态、投流预算金额和目标交付金额。金额使用平台文本或原始十进制数字文本，保留零值和大数精度。两项金额的单位按授权页面对账。行字段缺失、显示为占位符或命中凭据过滤时为 `null`。媒体、总条数或状态编码命中凭据过滤时，对应的 `media`、`total_count` 或 `status_filter` 为 `null`。只有状态标签被过滤时保留编码，`status_filter.label` 为 `null`。已确认的空页返回 `empty` 和 `rows: []`。当前页面范围无法确认、状态目录发生变化或筛选尚未生效时，可返回 `unrecognized` 和 `report: null`。平台拒绝访问、返回其他订单或要求人工验证时停止读取。已有星河登记遇到新请求路径的 Cookie 范围变化时，可通过原有 `merchant_platform_login` 更新登记。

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

已确认的空页返回 `empty` 和 `rows: []`。无法确认当前标签或状态选项时返回 `unrecognized` 和 `report: null`。已有星河登记遇到新请求路径的 Cookie 范围变化时，可通过原有 `merchant_platform_login` 更新登记。

### 达人信息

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

已确认的空页返回 `empty`，保留筛选、列和分页，`rows` 为 `[]`。无法确认当前达人信息标签、列配置或状态时返回 `unrecognized` 和 `report: null`。权限、订单或页面范围变化，以及人工验证提示会停止读取。如果现有星河登记因新状态路径上的 Cookie 范围变化而失效，可通过原有 `merchant_platform_login` 更新登记。

### 搜索词分析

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

确认无搜索词时返回 `empty`，保留订单与内容范围，`rows` 为 `[]`。当前子页或已选内容无法确认，或所选内容编号在请求前命中凭据过滤时，返回 `unrecognized`，`report` 为 `null`。权限拒绝、读取时页面或内容变化、订单错配及人工验证会停止读取。如果新路径的 Cookie 范围发生变化，可通过原有 `merchant_platform_login` 更新登记。

### TOP 商品分析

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

平台返回空榜时，工具返回 `empty` 和 `rows: []`，保留订单与媒体字段。当前 TOP 商品子页无法识别时返回 `unrecognized` 和 `report: null`。当前账号权限、订单或媒体错配、读取期间切换子页、人工验证均会停止读取。新请求路径上的 Cookie 范围变更时，可通过原有 `merchant_platform_login` 更新登记。

### 转化分析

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

平台返回空数组时，工具返回 `empty` 和 `rows: []`，保留当期范围与列配置。当前子页、选项或列配置无法核对，或请求前命中凭据过滤时，返回 `unrecognized` 和 `report: null`。权限不足、订单或范围错配、读取期间切换内容或人群，以及人工验证均会停止读取。新路径 Cookie 范围变化时，可通过原有 `merchant_platform_login` 更新登记。

### 货品转化效率分析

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

`taobao_star_read_current_order_crowd_portrait` 读取星河订单「多维分析 → 人群分析 → 人群画像分析」或旧版「多维分析 → 人群分析」的达摩盘画像。最小请求为 `{}`，可传 `tab_id` 选择商家标签。工具使用已登记的星河会话核对订单和当前画像入口的权限，沿用页面原生达摩盘会话，重新核对当前可选人群并按当前人群查询聚合数据。 [官网订单详情](https://g.alicdn.com/mm/union-star/0.7.11/8006f91c.async.js) · [官网画像入口](https://g.alicdn.com/mm/union-star/0.7.11/15520a84.async.js) · [达摩盘对象与覆盖量组件](https://g.alicdn.com/mm/dmp-new/20230814.141828.851/dmp-new/views/pages/cross-bp/insight/index.js) · [达摩盘透视组件](https://g.alicdn.com/mm/dmp-new/20230814.141828.851/dmp-new/views/pages/cross-bp/insight/perspective.js)

`view` 标明当前入口。

| `view` | 页面范围 |
| --- | --- |
| `order_crowd` | `media_filters` 和 `lookback_days` 保留当前媒体与近 15、30 或 90 天的选择，`scene_type` 是官网为订单使用的画像场景。 |
| `legacy_event` | `start_date`、`end_date` 来自当前订单的投放日期，`portrait_media_type` 是达摩盘使用的媒体编码。官网按 `display_order_id` 查询该入口。 |

`target`、`comparison_target` 为分析和对比对象的显示名称，未配置对比对象时后者为 `null`。`coverage` 和 `comparison_coverage` 分别给出可用、因数据安全限制隐藏或暂不可用的覆盖量状态。`suppressed` 对应 `value: null`，可附页面提示。没有对比对象时 `comparison_coverage` 为 `null`。

画像对象、覆盖量和图表请求使用达摩盘网关。网关专用 Cookie 纳入星河现有的会话校验与结果脱敏，作用域变化时通过 `merchant_platform_login` 更新登记。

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

在项目管理的 Chrome 中打开淘宝联盟生态伙伴后台的「效果报表」，通过 `merchant_platform_login` 以 `platform: "taobao_affiliate_partner"` 登记。`taobao_affiliate_partner_read_current_report` 的最小请求为 `{}`，可传 `tab_id`、`report_title` 和 `max_rows`。返回通用报表字段与当前可读的表格行。效果报表必须明确属于已登记账号。无法确认归属时为 `unrecognized`，与登记账号冲突时返回 `IDENTITY_MISMATCH`。后台 `/myunion.htm` 跳转到淘宝登录页时返回 `AUTH_EXPIRED`。实际子报表字段和统计周期待授权账号对账。 [淘宝联盟生态伙伴后台](https://pub.alimama.com/myunion.htm) · [联盟效果报表入口说明](https://open.thor.alimama.com/page_20220422_144912_432)

```json
{"platform":"taobao_affiliate_partner","tab_id":"tab","account_id":"生态伙伴账号","store_id":null,"report_title":"效果报表",
 "status":"results","columns":["日期","点击量","成交金额"],"rows":[["2026-10-02","0","￥128.00"]],"truncated":false,"pagination":null}
```

## 淘宝联盟商家中心账户明细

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

`taobao_affiliate_merchant_read_current_account_detail` 读取「账户明细」，`taobao_affiliate_merchant_read_current_settled_orders` 读取「结算订单明细」。在商家中心打开对应报表，通过 `merchant_platform_login` 以 `platform: "taobao_affiliate_merchant"` 登记。两个工具的最小请求都是 `{}`。可传 `tab_id` 绑定已登记的标签，或传整数 `max_rows`（1 至 200，默认 50）限制本次返回的可识别行数。工具读取当前可见页，日期范围和页码在商家页面选择。阿里妈妈的公开示例展示了按日结算和按订单查看佣金。当前页面布局、列名与结算口径待授权账号核对。 [官方结算说明](https://m.alimama.com/college_detail.htm?contentId=1174) · [官方结算订单示例](https://img.alicdn.com/imgextra/i3/528241132/TB2gIeUaVXXXXakXpXXXXXXXXXX_!!528241132-2-matrixgapp.png)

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

使用已登录的淘宝直播中控台数据页 `/restful/index/live/data/`。从 `browser_list_tabs` 选择该标签后，通过 `merchant_platform_login` 以 `platform: "taobao_live"` 登记。页面账号必须与页面内淘宝会话检查的认证账号一致。直播中控台和淘宝联盟各自登记。淘宝官方 HTTPS 登录页 `/member/login.jhtml` 的跳转目标为直播数据页时，返回 `AUTH_EXPIRED`。页面身份或会话不可核验时返回 `AUTH_UNVERIFIED`。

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

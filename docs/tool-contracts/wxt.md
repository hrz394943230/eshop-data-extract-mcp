# 万相台取数工具契约

带工具名的响应示例中，MCP 文本返回内层 JSON。

`get_wxt_overview` 和 `get_wxt_plans` 使用同一个万相台 Chrome 标签的登录会话读取一轮报表。使用项目已有的 `alimama_login` 和 `wxt` 平台登记。若本地已有登录快照，工具按所选标签核验的账号查找对应快照，并核对快照中登记的会员 ID。开始和结束读取时均核对页面账号及可获取的会员 ID。CSRF 从该标签的 URL 或同源资源请求提取，并在当前文档的隔离执行环境中监听后续同源请求；清空资源计时记录不会丢失凭据。文档导航后状态失效，账号变化或认证失效时清除旧凭据。每次请求仍核验当前账号，凭据仅用于当前标签的万相台请求。

传 `{}` 可读当前唯一的万相台报表标签。存在多个候选时默认选择可唯一确定的同源焦点标签，也可用 `browser_list_tabs` 获取 `tab_id` 后显式指定。前台的同源登录页或验证页返回自身状态。已选标签跳转到共享登录页时返回 `AUTH_EXPIRED`。其余原参数保持兼容。

| 共同入参 | 类型和口径 |
| --- | --- |
| `tab_id` | 可选字符串，1–128 字符。 |
| `scenes` | 可选字符串数组，默认 `onesite`、`search`、`display`。对应货品全站推广、关键词推广和人群推广。重复场景只读取一次，`meta.filters.scenes` 回显筛选列表。未知场景记入 `meta.errors`。 |
| `startDate` | 可选 `YYYY-MM-DD` 字符串，默认为服务本地时区的今天。 |
| `endDate` | 可选同格式字符串，默认为 `startDate`。结束日不得早于起始日。 |

两者返回 JSON 文本，包含 `meta.source`（固定 `wxt`）、`storeName`、`accountId`、`filters`、按场景索引的 `byScene`、本地 `fetchedAt`、`toolVersion` 及 `errors`。部分场景失败时保留已经读取的场景。`errors` 项含 `scene`、`error`，已分类的 CDP 错误还含 `code`。若所有场景以同一 CDP 错误失败，工具直接返回该错误。典型例为 `{"code":"PERMISSION_DENIED","error":"当前账号没有读取此报表的权限"}`。登录失效返回 `AUTH_EXPIRED`，账号或会员 ID 变化返回 `IDENTITY_MISMATCH`。

多个场景按输入顺序读取。页面、业务响应或同源验证跳转要求人工验证时，返回 `PLATFORM_VERIFICATION` 并立即停止后续报表和身份请求。同一响应同时声明权限错误和人工验证时优先返回人工验证。已识别的登录跳转返回 `AUTH_EXPIRED`，无法确认目的地的跳转返回 `AUTH_UNVERIFIED`。浏览器保持原页面，验证由账号使用人在 Chrome 中完成。 [Chrome 网络事件](https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-responseReceivedExtraInfo)

## get_wxt_overview

最小请求 `{}`。

读取场景汇总，沿用实时汇总、15 天效果归因和按效果发生时间的末次点击口径。工具按场景返回 `scenes` 对象。每项含 `scene_name` 和下列数字指标。`spend`、`gmv`、`cpc` 单位为元。`clicks`、`impressions`、`cart_count`、`order_count` 为次数。`ctr`、`cvr` 为小数比例，`roi` 为投产比。缺失指标保留兼容值 `0`。汇总优先取 `list` 首行，再取兼容字段 `result` 首行。接口明确返回空结果时，`meta.byScene[场景].empty` 为 `true`。

示例请求 `{"scenes":["onesite"],"startDate":"2026-10-01"}`。

```json
{
  "get_wxt_overview":{
    "meta":{"source":"wxt","storeName":"merchant-1","accountId":"merchant-1",
      "filters":{"scenes":["onesite"],"startDate":"2026-10-01","endDate":"2026-10-01"},
      "byScene":{"onesite":{"fetchedAt":"2026-10-02 08:00:00"}},"fetchedAt":"2026-10-02 08:00:00",
      "toolVersion":"0.2.0","errors":[]},
    "scenes":{"onesite":{"scene_name":"货品全站推广","spend":12.5,"roi":3.2,"gmv":40,"clicks":10,
      "impressions":250,"ctr":0.04,"cvr":0.2,"cpc":1.25,"cart_count":2,"order_count":2}}
  }
}
```

## get_wxt_plans

最小请求 `{}`。

读取计划明细，保留原场景、日期和实时归因口径。`statusList` 为可选字符串数组，支持 `start`、`pause`、`terminate` 和 `wait_pay`，省略或传空数组时使用 `['start']`。`itemIds` 为可选商品 ID 字符串数组，在计划页读完后按原始 ID 精确筛选，保留字符串前导零。

`rows` 每项返回 `scene`、`campaign_id`、`campaign_name`、`item_id`、`product`、`plan`、`group` 字符串及与概览同单位的数字指标。`item_id` 取计划的第一个单元素材 ID，平台缺失时为空字符串。计划名派生字段沿用当前项目的命名解析。`meta.byScene` 同时给出平台 `totalCount` 和过滤后 `fetchedCount`，`meta.columns` 描述数据列，`meta.loadSnippet` 保留原加载提示。每页 40 条，读到不足 40 条时停止。平台明确返回成功但没有行列表时按空页处理，并保留前面已读取的计划，即使该页仍报告更大的总数。`totalCount` 取最后一个非空页报告的数值，缺失时为 `0`。空计划返回 `rows: []`。较大输出沿用本地文件保存和截断提示。

示例请求 `{"scenes":["onesite"],"startDate":"2026-10-01","itemIds":["140"]}`。示例中 `columns` 只展示第一列，实际按 `rows` 的所有字段给出列名 `name`、类型 `type` 和中文说明 `desc`。

```json
{
  "get_wxt_plans":{
    "meta":{"source":"wxt","storeName":"merchant-1","accountId":"merchant-1",
      "filters":{"scenes":["onesite"],"startDate":"2026-10-01","endDate":"2026-10-01","statusList":["start"],"itemIds":["140"]},
      "byScene":{"onesite":{"totalCount":41,"fetchedCount":1}},
      "columns":[{"name":"scene","type":"string","desc":"场景标识: onesite/search/display"}],
      "loadSnippet":"df = pd.DataFrame(json.load(open('保存路径见 [TRUNCATED] 提示'))['rows'])",
      "fetchedAt":"2026-10-02 08:00:00","toolVersion":"0.2.0","errors":[]},
    "rows":[{"scene":"onesite","campaign_id":"41","campaign_name":"计划：雨伞 计划组：春季组","item_id":"140",
      "product":"雨伞","plan":"雨伞_春季组","group":"春季组","spend":8.25,"roi":0,"gmv":0,"clicks":0,
      "impressions":0,"ctr":0,"cvr":0,"cpc":0,"cart_count":0,"order_count":0}]
  }
}
```

## wxt_get_account

最小输入为 `{}`，也支持 `tab_id`。用于在读取报表前确认将使用哪个账号，返回 `account_id` 和 `account_name` 字符串，以及字符串或 `null` 的 `member_id`。后者来自页面校验响应的会员标识。账号信息不可验证时返回认证错误。

```json
{"wxt_get_account":{"account_id":"示例店:投放账户","account_name":"示例店","member_id":"18"}}
```

## wxt_list_marketing_scenes

最小请求 `{}`。可传 `tab_id` 选择已登录万相台标签。工具读取当前会话的 `b_onebp_main_step_one_scene` 配置，列出平台目录里的营销场景。返回字符串 `tab_id`、`account_id`、可空字符串 `member_id`，以及按目录顺序排列的 `scenes`。有效的空目录返回 `scenes: []`。目录结构异常返回 `PAGE_READ_FAILED`。已知的会员错配或读取中切换账户返回 `IDENTITY_MISMATCH`。目录回传会员 ID 而当前会话无法核验时返回 `AUTH_UNVERIFIED`。登录过期和权限不足分别返回 `AUTH_EXPIRED` 和 `PERMISSION_DENIED`。 [官方营销场景目录读取](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/entity-util.js) · [组件接口](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/view.js)

每项包含字符串 `biz_code`、可空字符串 `name`、可空报表别名 `scene` 和布尔值 `campaign_group_filter`。`scene` 可为 `onesite`、`search` 或 `display`，可直接用于接收 `scene` 的万相台工具。其他原码保留，别名为 `null`。同一原码重复时，按首次出现顺序保留，并优先使用首个可读名称。三个已支持的报表场景缺少目录名称时使用项目中的已知名称。`campaign_group_filter` 表示计划组页面会把该场景列为可选筛选项，`true` 时可用原码填写 `wxt_list_campaign_group_report_page` 的 `biz_codes`。目录包含短直联动时保留该场景，筛选标记为 `false`。具体工具和报表权限仍由平台按请求校验。 [计划组场景筛选](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaignGroup/list.js) · [官方场景常量](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/constant.js)

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18",
  "scenes":[
    {"biz_code":"onebpSearch","scene":"search","name":"关键词推广","campaign_group_filter":true},
    {"biz_code":"onebpUnion","scene":null,"name":"短直联动","campaign_group_filter":false}
  ]
}
```

## wxt_get_scene_summary

最小请求为 `{}`。可传 `tab_id`、`scene`、`startDate`、`endDate` 和 `mode`。场景默认为 `onesite`，可选 `search` 或 `display`。日期均省略时查询标签本地今天，只传一个日期时查该日。`mode` 可取 `realtime`（默认，包含实时口径）或 `settled`（请求结算口径）。两个模式均用 15 天归因窗口和 `last_click_by_effect_time` 模型，可按同一账户、场景和日期比较。显式回传的会员、场景、日期或归因必须与请求一致。

返回 `tab_id`、`account_id`、可空 `member_id`、`scene`、`scene_name`、`start_date`、`end_date`、`mode`、`attribution_window_days`、`attribution_model`、`status` 和 `metrics`。这些字段同时包含在 MCP 结构化结果中。`status` 为 `empty` 时，`metrics` 为 `null`。有平台汇总行时 `status` 为 `results`，各指标为数字或 `null`。缺失或无法解析的指标为 `null`，平台给出的零值为 `0`。金额、次数和比率沿用场景汇总单位。

受控示例请求 `{"scene":"onesite","startDate":"2026-10-01","endDate":"2026-10-02","mode":"settled"}`。

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"onesite","scene_name":"货品全站推广",
  "start_date":"2026-10-01","end_date":"2026-10-02","mode":"settled","status":"results",
  "attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "metrics":{"spend":8,"roi":null,"gmv":null,"clicks":null,"impressions":null,"ctr":0.01,"cvr":null,"cpc":null,"cart_count":null,"order_count":0}
}
```

## wxt_compare_scene_summary

最小请求为 `{}`。`tab_id`、`scene`、`startDate`、`endDate` 的类型、可选性、范围和缺省值沿用 `wxt_get_scene_summary`，工具自动读取实时与结算口径。两次读取使用同一已核验账户、标签、场景、日期、15 天归因窗口和按效果发生时间的末次点击模型。

共同字段为 `tab_id`、`account_id`、可空 `member_id`、`scene`、`scene_name`、`start_date`、`end_date`、`attribution_window_days`、`attribution_model`。`realtime` 和 `settled` 各自返回 `status` 和 `metrics`。明确空汇总的状态为 `empty`，且 `metrics` 为 `null`。单条汇总行至少有一项可读指标时返回 `results`。指标字段和单位沿用单口径场景汇总，单项缺值为 `null`，平台的零值保留。任一请求发生权限、登录或身份变化时，整次调用返回对应错误。响应缺少有效成功标记、汇总行无可读指标、汇总行或列表结构异常、兼容列表互相矛盾，或总数与汇总行数不同，均返回 `PAGE_READ_FAILED`。两种口径的生产差异及结算时效待授权对账。

受控示例请求 `{"scene":"onesite","startDate":"2026-10-01","endDate":"2026-10-02"}`。

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"onesite","scene_name":"货品全站推广",
  "start_date":"2026-10-01","end_date":"2026-10-02","attribution_window_days":15,
  "attribution_model":"last_click_by_effect_time",
  "realtime":{"status":"results","metrics":{"spend":12.5,"roi":null,"gmv":40,"clicks":null,"impressions":null,"ctr":0.04,"cvr":null,"cpc":null,"cart_count":null,"order_count":null}},
  "settled":{"status":"empty","metrics":null}
}
```

## wxt_list_campaign_page

最小输入为 `{}`。可选 `tab_id`、`startDate`、`endDate`，日期与场景汇总工具同样以标签本地日历为准。当天单日查询实时，其他日期查询结算。`statusList` 省略时使用 `['start']`，传空数组时查询全部状态。`scene` 为单个场景枚举，默认 `onesite`。`offset` 为非负整数，默认 `0`。工具一次读取最多 40 条计划。续页将 `next_offset` 传为 `offset`，同时使用上一页的 `tab_id`、`scene`、`start_date`、`end_date`、`mode` 和 `account_id` 与 `member_id`，分别填入 `tab_id`、`scene`、`startDate`、`endDate`、`expected_mode` 和 `expected_identity`，沿用原 `statusList`。分页内容与平台总数矛盾时返回 `PAGE_READ_FAILED`。

返回 `tab_id`、`account_id`、可空的 `member_id`、`scene`、`start_date`、`end_date`、`mode`、`attribution_window_days`、`attribution_model`、`statuses`、`offset`、可空数字 `total_count`、可空数字 `next_offset` 及 `rows`。行保留计划明细字段，另含可空平台整数状态 `online_status`、`adgroups` 和可空的十项 `metrics`。指标取起止日期、口径和归因相符的唯一报表行，缺失的单项指标为 `null`，旧的扁平字段沿用兼容零值。单元 `id`、`name`、`material_id`、`material_name` 为字符串或 `null`。缺少单元时为 `[]`，缺少平台总数时 `total_count` 为 `null`。明确末页或空页返回 `next_offset: null`。启用截断保存时，各页写入各自的本地文件。

示例为同一标签续查第 2 页。空结果的 `rows` 为 `[]`。

```json
{
  "wxt_list_campaign_page":{
    "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"onesite",
    "start_date":"2026-10-01","end_date":"2026-10-01","mode":"settled","attribution_window_days":15,
    "attribution_model":"last_click_by_effect_time",
    "statuses":["start"],"offset":40,"total_count":41,"next_offset":null,
    "rows":[{"scene":"onesite","campaign_id":"41","campaign_name":"计划：雨伞 计划组：春季组","item_id":"140",
      "product":"雨伞","plan":"雨伞_春季组","group":"春季组","spend":8.25,"roi":0,"gmv":0,"clicks":0,
      "impressions":0,"ctr":0,"cvr":0,"cpc":0,"cart_count":0,"order_count":0,"online_status":1,
      "metrics":{"spend":8.25,"roi":null,"gmv":null,"clicks":null,"impressions":null,"ctr":null,"cvr":null,
        "cpc":null,"cart_count":null,"order_count":null},
      "adgroups":[{"id":"901","name":"推广单元甲","material_id":"140","material_name":null}]}]
  }
}
```

## wxt_get_campaign_detail

最小请求 `{"campaign_id":"41"}`。`campaign_id` 为 1 至 32 位正十进制字符串，从 `wxt_list_campaign_page` 获取。输入前导零会规范化。可选 `scene` 为 `onesite`（默认）、`search` 或 `display`，需与计划所属营销场景一致。可选 `tab_id` 绑定现有登录标签。也可传 `expected_identity`，包含 `wxt_get_account` 返回的 `account_id` 和 `member_id`，后者支持 `null`。工具通过同一会话请求平台的 `campaign/get.json`，参数为平台场景和计划 ID。读取的是当前配置，无日期或分页参数。 [计划详情读取](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/index.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

返回字符串 `tab_id`、`account_id`、`scene`、`scene_name`、`campaign_id`，以及可空字符串 `member_id`。`status` 为 `found` 时，`campaign` 包含可空的计划名 `name`、计划组 ID `campaign_group_id`、开停状态 `online_status`、页面展示状态 `display_status` 和推广模式 `promotion_model`。`budget` 含预算方式 `mode`（`dmcType`）、预算周期代码 `period`（`budgetPeriod`）、基础日预算 `base_daily_yuan`（`dayBudget`）和周期总预算 `total_yuan`（`totalBudget`）。两个预算金额为元，保留平台可解析数值和零值。平台页面的每日预算总计还可能包含多目标预算和起量预算。`bidding` 包含出价类型 `type`（`bidType`）、新版出价类型 `type_v2`、新版目标 `target_v2`、优化目标 `optimize_target`、约束类型 `constraint_type` 及原值 `constraint_value`。除名称、ID 和预算金额外，代码和值保留平台字符串或数字，约束的单位随类型，缺失或不可解析的单项返回 `null`。 [预算及出价字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaign/list.js) · [状态字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaign/data.js)

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"onesite","scene_name":"货品全站推广",
  "campaign_id":"41","status":"found","campaign":{
    "name":"雨伞推广","campaign_group_id":"9","online_status":1,"display_status":"start","promotion_model":"daily",
    "budget":{"mode":"normal","period":"day","base_daily_yuan":150.5,"total_yuan":null},
    "bidding":{"type":"manual","type_v2":null,"target_v2":null,"optimize_target":"trade","constraint_type":null,"constraint_value":null}
  }
}
```

平台明确成功且返回 `campaign: null` 时，返回原上下文、`status: "not_found"` 和 `campaign: null`。缺少成功标记、计划对象异常或计划 ID 无法核验时返回 `PAGE_READ_FAILED`。明确回传其他场景、会员或计划 ID，或读取期间切换账号时返回 `IDENTITY_MISMATCH`。详情回传会员 ID 而会话无法核验该标识时返回 `AUTH_UNVERIFIED`。登录失效和权限不足分别返回 `AUTH_EXPIRED` 和 `PERMISSION_DENIED`。浏览器夹具已覆盖精确长 ID、零预算、归属错配、空配置、权限和敏感值过滤。真实账号仍需核对各场景的计划归属、预算模式和单位、出价代码及空配置响应。

## wxt_get_campaign_adgroups

最小请求 `{"campaign_id":"41"}`。`campaign_id` 是正的十进制 ID 字符串，可从 `wxt_list_campaign_page` 取得，前导零会规范化。使用同一个已登录万相台标签。可传 `tab_id`、`scene`、`startDate`、`endDate`、`statusList`、`offset`、`expected_identity`、`expected_mode` 和 `max_pages`。场景默认 `onesite`，接受 `search` 和 `display`。日期和模式沿用计划分页。状态默认全部，可从 `start`、`pause`、`terminate`、`wait_pay` 选择。偏移量从 0 开始，`max_pages` 取 1 至 10，默认 3 页，每页最多 40 个计划。

返回 `tab_id`、`account_id`、可空 `member_id`、`scene`、`start_date`、`end_date`、`mode`、去重后的 `statuses`、`campaign_id`、可空 `campaign_name`、`status`、`scan_start_offset`、`pages_read`、`next_offset` 和 `adgroups`。使用原计划筛选，查到目标即停止。`found` 表示已匹配该计划。平台省略单元列表或返回空值时，`adgroups` 为 `null`。明确返回空列表时为 `[]`。可辨识单元包含可空的 `id`、`name`、`material_id`、`material_name`。标识为十进制字符串，名称为页面接口返回的业务文本。

`partial` 表示到达本次页数上限。续查复用返回的 `tab_id`、`scene`、`campaign_id`，将 `start_date`、`end_date`、`mode`、`statuses`、`next_offset` 分别传给 `startDate`、`endDate`、`expected_mode`、`statusList`、`offset`。偏移量大于 0 时，必须显式传入 `tab_id`、`scene`、起止日期、`expected_mode` 和 `expected_identity`。`expected_identity` 接收上次返回的 `account_id` 和 `member_id`，包括 `member_id: null`。身份或口径不符时分别返回 `IDENTITY_MISMATCH` 或 `REPORT_FILTER_INVALID`。`not_found` 表示从本次 `scan_start_offset` 扫到末页仍无该计划。两种状态的 `campaign_name` 和 `adgroups` 均为 `null`。发现重复计划 ID、分页总数与当前行不一致或异常单元列表时返回 `PAGE_READ_FAILED`。

受控续查示例 `{"tab_id":"tab","scene":"onesite","campaign_id":"41","startDate":"2026-10-01","endDate":"2026-10-02","offset":40,"expected_mode":"settled","expected_identity":{"account_id":"示例店","member_id":"18"}}`。

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"onesite",
  "start_date":"2026-10-01","end_date":"2026-10-02","mode":"settled","statuses":[],
  "campaign_id":"41","campaign_name":"计划 41","status":"found",
  "scan_start_offset":40,"pages_read":1,"next_offset":null,
  "adgroups":[
    {"id":"901","name":"推广单元甲","material_id":"140","material_name":null},
    {"id":"902","name":"推广单元乙","material_id":null,"material_name":"示例素材"}
  ]
}
```

如果从第 0 个偏移开始且 `max_pages` 为 1，受控数据返回 `status: "partial"`、`pages_read: 1`、`next_offset: 40`。目前数据来源为计划页附带的单元和素材关系。单元指标和素材专用报表仍需授权样本。

## wxt_list_operation_logs

最小请求 `{}`。可传 `tab_id` 和 `scene`，沿用统一万相台会话，默认场景为 `onesite`。支持 `search`、`display`。可传 `startDate`、`endDate`，单位为标签本地日历日，格式 `YYYY-MM-DD`。省略两个日期查询本地今天，只给一个日期查询该日。窗口为闭区间，范围是含今天的最近 90 天。倒置或超出范围返回 `REPORT_FILTER_INVALID`。

可用一个正十进制 ID 字符串筛选计划 `campaign_id`、推广单元 `adgroup_id` 或关键词 `keyword_id`，长度为 1 至 32 位。首轮 `offset` 默认为 0，每页 40 行。续查沿用筛选，显式传入上页的 `next_offset`、`tab_id`、`scene`、解析后的 `startDate` 和 `endDate`，以及 `expected_identity` 中的 `account_id` 与 `member_id`。账户变化或明确回传的场景和实体错配返回 `IDENTITY_MISMATCH`。 [操作记录页面](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/account/operation/index.js) · [日志查询和字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/account/operation/op-table.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

结果包含标签、账户、可空会员 ID、场景及场景名称、日期、筛选、`offset`、`page_size`、`has_more`、`next_offset`、`status`、`reported_rows`、`skipped_rows` 和 `rows`。各行含可空的 `operation_time`（平台日期时间字符串或原始数字）、`operator_name`、`platform_name`、`entity_type`、`operation_type` 和 `content`（均为字符串）。上述日志字段经过会话凭据过滤，同时遮蔽文本中出现的同一行操作人 IP。明确返回 `isPageNext` 时转换为布尔值，`true` 对应 `offset + page_size`，`false` 对应空续页。平台省略翻页标志时，`has_more` 和 `next_offset` 为空。明确空列表为 `empty`，有可读行则为 `results`，未提供列表或各行均不可读时为 `unavailable`。可空的 `reported_rows` 表示源数组长度，`skipped_rows` 计数不可读行。

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","scene_name":"关键词推广",
  "start_date":"2026-11-28","end_date":"2026-11-28","offset":0,"page_size":40,"has_more":true,"next_offset":40,
  "filters":{"campaign_id":"9007199254740993","adgroup_id":null,"keyword_id":null},
  "status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"operation_time":"2026-11-28 09:35:00","operator_name":"店铺员工","platform_name":"万相台",
    "entity_type":"计划","operation_type":"修改预算","content":"预算更新"}]
}
```

## wxt_get_crowd_bindings

最小请求 `{"campaign_id":"41"}`。可传 `tab_id`、`scene` 和 `adgroup_id`。场景默认 `display`，支持 `onesite` 与 `search`。计划和单元 ID 为 1 至 32 位正十进制字符串。省略单元查计划级绑定，指定单元查该计划下单元的绑定。工具检查响应是否属于同一计划和单元，出现明确错配时返回 `IDENTITY_MISMATCH`。 [绑定查询页面](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/entity-util.js) · [人群展示](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/main/crowd/add-crowds.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

结果包含标签、账户、可空会员 ID、场景及场景名称、`campaign_id`、可空的 `adgroup_id`、`binding_level`（`campaign` 或 `adgroup`）、`status`、`reported_rows`、`skipped_rows` 和 `rows`。每条人群绑定含 `crowd_id` 字符串、可空的 `name` 与 `label_group_name`。可空的 `online_status` 和 `discount` 保留平台数字或原文，保留零值。绑定接口的状态字段与枚举、溢价单位待授权样本对账。明确返回空绑定数组为 `empty`，有可读行则为 `results`，未返回可核验的归属列表或有效人群行时为 `unavailable`。`reported_rows` 为平台绑定数组的长度，数组缺失时为空，`skipped_rows` 计数无法读取人群标识的行。两项工具沿用万相台会话失效及权限错误。 [人群列表状态展示](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/crowd/data.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"display","scene_name":"人群推广",
  "campaign_id":"41","adgroup_id":"901","binding_level":"adgroup","status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"crowd_id":"9007199254741201","name":"店铺高潜访客","label_group_name":"店铺人群","online_status":1,"discount":0}]
}
```

## wxt_list_creative_page

最小请求 `{"campaign_id":"41"}`。可传 `tab_id`、`scene` 和 `adgroup_id`。场景默认 `search`，可选 `display` 或 `onesite`，数据范围取决于商家权限和场景提供的创意报表。计划及推广单元 ID 接受 1 至 32 位正十进制字符串。省略 `adgroup_id` 时查询该计划下的创意，指定时校验计划和推广单元。可选 `startDate`、`endDate` 使用 `YYYY-MM-DD`，范围为闭区间，省略均取所选万相台 Chrome 标签当地的今天，只给一个日期就查该日。倒置和未来结束日返回 `REPORT_FILTER_INVALID`。

每页最多 40 条创意，首轮 `offset` 默认为 0。续查将上一页的 `next_offset` 传为 `offset`，并明确传上一页的 `scene`、`start_date` 对应 `startDate`、`end_date` 对应 `endDate` 和 `tab_id`。沿用计划和单元筛选，用上一页账户和会员 ID 填写 `expected_identity`，将上一页的 `mode` 作为 `expected_mode`。跨天时若口径已变化，返回 `REPORT_FILTER_INVALID`。账户、场景、返回计划或指定推广单元明确错配时返回 `IDENTITY_MISMATCH`。结果含标签、账户、可空会员 ID、场景和名称、计划及单元、日期、请求模式、请求归因口径、偏移量、页大小、可空 `total_count` 和 `next_offset`。满页且总数未达到末尾或平台未提供总数时提供续页。明确空列表或零总数为 `empty`，有可核验行时为 `results`，未提供列表且未确认零总数或所有行不可核验时为 `unavailable`。平台同时给出列表和总数时，列表长度必须与总数、偏移量和页大小一致，否则返回 `PAGE_READ_FAILED`。`reported_rows` 是原始列表长度，缺失时为空，`skipped_rows` 是不可核验行数。 [创意列表页面](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/list.js) · [通用列表请求](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/list.js)

创意、关键词、人群、推广单元、计划组分页及关键词质量分响应明确回传了会员 ID，而会话无法核验该标识时，工具返回 `AUTH_UNVERIFIED`。响应的分页信息或行均适用这一校验。

行包含创意、计划和可空推广单元 ID，可空名称以及可空的 `creative_type`、`online_status` 和 `audit_status`。`primary_material_id` 优先取页面使用的默认素材 ID，其次使用推广对象素材 ID。`promotion_material` 是可空的推广对象素材。`media_materials`、`title_materials` 是可空数组。`variant_materials` 按平台顺序保留各个创意组合的素材数组，未提供的数组为 `null`，明确空数组保留 `[]`。各素材包含可空 `material_id`、`name`、`origin_type`、`format` 和 `audit_status`。类型、格式与状态保留平台数字或字符串。标题素材还包含可空的 `content` 文案。 [创意字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/data.js) · [素材展示](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/creative/sucai-list.js)

`metrics` 为可空对象，包含 `spend`、`roi`、`gmv`、`clicks`、`impressions`、`ctr`、`cvr`、`cpc`、`cart_count` 和 `order_count`。金额和点击成本按现有万相台报表口径为元，转化率和点击率为小数，数量字段为非负整数。各项保留零值，缺失时为 `null`。所选万相台标签当地的当天单日请求实时口径，其他周期请求结算口径。统一请求 15 天归因窗口及按效果发生时间的末次点击模型。带时区的响应时间转换为同一标签的本地日历日。若回传指标无法唯一匹配起止日期，或回传的模式或归因参数与请求不一致，对应指标对象为空。生产商家场景、实际归因、金额与比例单位待对账。 [指标匹配](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/data.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","scene_name":"关键词推广",
  "campaign_id":"41","adgroup_id":"901","start_date":"2026-10-01","end_date":"2026-10-02",
  "mode":"settled","attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "offset":0,"page_size":40,"total_count":1,"next_offset":null,"status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"creative_id":"9007199254741153","campaign_id":"41","adgroup_id":"901","name":"首图版本",
    "creative_type":13,"online_status":1,"audit_status":"approved","primary_material_id":"9007199254741151",
    "promotion_material":{"material_id":"9007199254741159","name":"推广商品","origin_type":null,"format":null,"audit_status":null},
    "media_materials":[{"material_id":"9007199254741151","name":"实拍素材","origin_type":122,"format":12,"audit_status":"approved"}],
    "title_materials":[{"material_id":"52","name":"推广标题","origin_type":6,"format":null,"audit_status":null,"content":"防水轻便"}],"variant_materials":null,
    "metrics":{"spend":0,"roi":null,"gmv":null,"clicks":3,"impressions":12,"ctr":0.25,"cvr":null,
      "cpc":null,"cart_count":null,"order_count":0}}]
}
```

## wxt_list_custom_creative_materials

最小请求 `{"campaign_id":"41","adgroup_id":"901"}`。可传 `tab_id`、`expected_identity`、`scene`（默认 `search`，也支持 `display`、`onesite`）、`startDate`、`endDate`、`sort_by`（默认 `ctr`，也支持 `impressions`）和 `limit`（1 至 200，默认 100）。日期使用 `YYYY-MM-DD`，默认标签本地最近 15 个已结束的日历日，只给一个日期时查该日。工具先证明计划和单元归属，再用单元关联商品核对原生自定义创意页签可用性。报表沿用该页签的日期和实时包含条件。 [创意页签与默认日期](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/creative-insight.js) · [自定义素材报表](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/insight-custom-creative-analysis.js)

返回标签、商家账户、可空会员 ID、场景、计划、单元、起止日期、`sort_by`、`limit`、`status`、`reported_rows`、`skipped_rows`、`truncated` 和 `rows`。每行包含 `material_id`、可空整数 `impressions` 和可空小数比例 `ctr`。按选择的指标降序，缺值放在末尾。超过 `limit` 的可读行触发 `truncated`。无单元为 `not_found`，原生页签明确未开通为 `not_supported`，授权范围可读但返回空列表为 `empty`，数据或页签状态无法确认时为 `unavailable`。报表显式回传的商品标识必须和原生页签核验时选用的标识一致。

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "start_date":"2026-10-01","end_date":"2026-10-15","status":"results","sort_by":"ctr","limit":100,
  "reported_rows":1,"skipped_rows":0,"truncated":false,
  "rows":[{"material_id":"9007199254742001","impressions":16,"ctr":0.125}]
}
```

## wxt_get_personalized_creative_summary

最小请求 `{"campaign_id":"41","adgroup_id":"901"}`。可用场景、日期、账户、计划和单元沿用自定义素材报表。工具检查原生个性化创意页签开通状态，并使用该页所需的单元素材标识核对报表范围。返回相同的标签、账户、会员、场景、计划、单元和日期，以及 `status`、可空 `metrics`。指标含曝光 `impressions`、点击 `clicks`、点击率 `ctr`、新客曝光 `new_customer_impressions`、新客点击 `new_customer_clicks`、新客点击率 `new_customer_ctr`。数量为非负整数，点击率为 0 至 1 的比例，缺失为 `null`。缺少原生页所需的标识或全部指标不可用时为 `unavailable`。已明确没有单元或没有该页签时，分别为 `not_found` 和 `not_supported`。 [个性化创意汇总](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/insight-personalized-aigc-analysis.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "start_date":"2026-10-01","end_date":"2026-10-15","status":"results",
  "metrics":{"impressions":16,"clicks":2,"ctr":0.125,"new_customer_impressions":4,"new_customer_clicks":0,"new_customer_ctr":0}
}
```

## wxt_get_creative_material_content

最小请求 `{"campaign_id":"41","adgroup_id":"901","material_id":"9007199254742001"}`。账户、场景、日期和推广单元的入参沿用自定义素材报表。先检查页签和素材报表，在给定日期内确认素材属于该单元及关联商品，然后使用原生内容页所需的单元素材标识查询洞察。返回标签、账户、可空会员、场景、计划、单元、素材 ID、用于确认归属的起止日期，以及 `status`、可空 `summary` 和可空 `details`。每项说明包含可空的 `label`、`description`。`material_not_on_report` 表示可读素材列表没有目标，`empty` 表示平台明确返回空说明且无摘要，缺少原生内容页所需的标识时为 `unavailable`。 [自定义创意内容洞察](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/insight-custom-creative-analysis.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "material_id":"9007199254742001","start_date":"2026-10-01","end_date":"2026-10-15","status":"results",
  "summary":"图片展示伞具收纳尺寸","details":[{"label":"构图","description":"用近景显示折叠后的体积"}]
}
```

## wxt_get_creative_material_interest_words

最小请求 `{"campaign_id":"41","adgroup_id":"901","material_id":"9007199254742001"}`。固定关键词推广，沿用内容洞察的账户、素材归属、日期参数和状态。`start_date`、`end_date` 用于确认素材归属。兴趣词接口使用平台自身的统计窗口。返回可空的 `top` 和 `bottom`，保留平台两个分组内的顺序。每项包含搜索词聚类 `keyword` 和可空的小数比例 `ctr`。数组缺失时为 `null`，平台明确空数组时为 `[]`。两组均明确为空时 `status` 为 `empty`。 [搜索兴趣词聚类](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/creative/insight-custom-creative-analysis.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "material_id":"9007199254742001","start_date":"2026-10-01","end_date":"2026-10-15","status":"results",
  "top":[{"keyword":"小型折叠伞","ctr":0.125}],"bottom":[{"keyword":"长柄伞","ctr":0}]
}
```

## wxt_list_keyword_page

最小请求 `{"campaign_id":"41"}`。默认场景为 `search`，可选 `scene`、`tab_id`、`adgroup_id`、`startDate`、`endDate`。计划或单元 ID 通过现有计划工具获得。日期、归因、翻页、出参中的账户和范围字段、`status`、`reported_rows` 与 `skipped_rows` 沿用[创意分页契约](#wxt_list_creative_page)。指标以所选浏览器标签的本地日期核对。当天单日查询实时，其他日期查询结算。续页需要明确带回上一页的场景、起止日期、口径和账户标识，沿用计划或单元筛选。 [关键词列表和质量分查询](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/search/bidword-list.js) · [关键词行字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/bidword/data.js) · [查询模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

每行给出精确的 `keyword_id`、所属计划和可空单元、原始关键词 `word`、匹配方式 `match_scope`、投放 `status`、`bid_price`、`quality_score` 和 `metrics`。匹配方式和状态保留平台枚举。出价按页面口径为元，质量分和出价保留数字或原始字符串及零值，可空字段缺失时为 `null`。`metrics` 与创意页采用相同的十项指标结构，日期或明确回传的归因口径不匹配时为空。

质量分为当前值，按当前页的精确关键词 ID 从独立接口读取。有效分数范围为 0 至 10，缺失、占位符和超出范围的分数为空。`quality_score_status` 为 `results` 时所有可读行都有分数，`partial` 表示部分行有分数，`empty` 表示质量分查询成功且没有可用分数，`not_requested` 表示首页或续页没有可读关键词。独立接口超时或不可用时为 `unavailable`，缺少权限时为 `permission_denied`，关键词和效果列表仍可返回。超时会取消浏览器中的评分请求。独立查询期间登录失效或身份变化会返回会话错误。 [当前质量分取数逻辑](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/search/bidword-list.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","scene_name":"关键词推广",
  "campaign_id":"41","adgroup_id":null,"start_date":"2026-10-01","end_date":"2026-10-02",
  "mode":"settled","attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "offset":0,"page_size":40,"total_count":1,"next_offset":null,"status":"results","reported_rows":1,"skipped_rows":0,
  "quality_score_status":"results",
  "rows":[{"keyword_id":"9007199254742001","campaign_id":"41","adgroup_id":"901","word":"折叠雨伞",
    "match_scope":2,"status":"launch","bid_price":0,"quality_score":"8.5",
    "metrics":{"spend":0,"roi":null,"gmv":null,"clicks":8,"impressions":16,"ctr":0.5,"cvr":null,
      "cpc":null,"cart_count":null,"order_count":null}}]
}
```

## wxt_list_negative_keywords

最小请求 `{"campaign_id":"41"}`。读取关键词推广当前配置中的屏蔽词。`campaign_id` 和可选的 `adgroup_id` 为 1 至 32 位正十进制字符串，可从计划或单元列表取得。可传 `tab_id`、`expected_identity` 和 `limit`（1 至 200，默认 100）。传 `adgroup_id` 查询该推广单元的当前视图，省略时查询计划视图。工具先在同一万相台会话确认计划或推广单元，再读取屏蔽词列表。 [官方屏蔽词页面](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/bidword/pop-word-banish.js) · [官方接口模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

返回 `tab_id`、`account_id`、可空 `member_id`、固定 `scene: "search"`、`campaign_id`、可空 `adgroup_id`、`scope`、`limit`、`status`、可空 `reported_rows`、`truncated` 和 `rows`。`scope` 是查询层级 `campaign` 或 `adgroup`。`rows[]` 含屏蔽词 `word`、`match_scope`（`exact` 为精确词屏蔽，`contains` 为包含中心词时屏蔽）和可空的平台 `block_type`，常见代码 `BRAND`、`VALUE`、`MTA`、`OPPO` 分别对应品牌词、价值词、助攻词、机会词。`reported_rows` 为平台列表条数，行无法确认或超出 `limit` 时 `truncated` 为 `true`。查询主体不存在时为 `not_found`，明确空列表时为 `empty`，有记录但无可用规则时为 `unavailable`，有可读行时为 `results`。响应声明的店铺、场景、计划或单元不符时返回标准身份错误。

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":null,"scope":"campaign",
  "limit":100,"status":"results","reported_rows":2,"truncated":false,
  "rows":[{"word":"办公雨伞","match_scope":"exact","block_type":"BRAND"},
    {"word":"教学雨伞","match_scope":"contains","block_type":"VALUE"}]
}
```

## wxt_get_keyword_hourly_report

最小请求 `{"campaign_id":"41","adgroup_id":"901","keyword_id":"9007199254742001"}`。从 `wxt_list_keyword_page` 取得计划、单元和关键词 ID，可传 `tab_id` 和 `expected_identity`。关键词位于后续分页时传它所在页的 `keyword_page_offset`。工具先在同一商家会话读取该页，核对关键词与计划和单元的精确归属，随后查询标签本地今天的实时效果，请求 15 天效果时间末次点击归因。 [关键词实时抽屉](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/bidword/pop-bidword-realtime.js) · [查询模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

返回 `tab_id`、`account_id`、可空 `member_id`、固定 `scene: "search"`、`campaign_id`、`adgroup_id`、`keyword_id`、标签本地 `date`、固定 `mode: "realtime"`、`attribution_window_days`、`attribution_model`、`status` 和 `rows`。`results` 表示有平台明确返回的小时行，`empty` 表示平台返回空列表，`keyword_not_on_page` 表示可读页没有指定关键词，`unavailable` 表示缺少可靠的归属或小时列表。小时按 `hour`（0 至 23）升序排列，沿用同一十项 `metrics` 的单位和空值规则，保留零值和缺失小时。响应声明的范围、日期或归因口径错配时返回标准错误。

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search",
  "campaign_id":"41","adgroup_id":"901","keyword_id":"9007199254742001","date":"2026-10-02",
  "mode":"realtime","attribution_window_days":15,"attribution_model":"last_click_by_effect_time","status":"results",
  "rows":[{"hour":9,"metrics":{"spend":0,"roi":null,"gmv":null,"clicks":8,"impressions":16,"ctr":0.5,
    "cvr":null,"cpc":null,"cart_count":null,"order_count":null}}]
}
```

## wxt_list_campaign_trend_topics

最小请求 `{"campaign_id":"41"}`。固定关键词推广，可传 `adgroup_id` 将范围缩小到推广单元。可传 `tab_id`、`expected_identity`、`startDate` 和 `endDate`，只给一个日期时查该日，均省略时查标签当地今天。当日单日请求实时，其他日期请求结算。工具先在同一商家会话确认计划或单元归属，再按原生趋势主题的筛选条件请求 15 天效果时间末次点击归因。每页 10 项，续页传前一页的 `next_offset`，并显式提供相同的 `tab_id`、`startDate`、`endDate`、`expected_mode` 和 `expected_identity`，继续沿用原计划及单元筛选。 [趋势主题和趋势词功能](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaign/trend-report-drawer.js)

返回标签、账户与可空会员 ID、固定 `scene: "search"`、计划、可空单元、起止日期、模式和归因配置，以及 `offset`、`page_size`、可空的 `total_count` 与 `next_offset`、`status`、可空的 `reported_rows`、`skipped_rows`、`rows`。每行包含 `topic_name`、可空 `theme_tips` 和十项 `metrics`。有可读行时为 `results`，查询主体不存在时为 `not_found`，有明确空列表或计数为零时为 `empty`，缺少可用报表时为 `unavailable`。错配的会话或报表范围按标准错误返回。

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":null,
  "start_date":"2026-10-01","end_date":"2026-10-02","mode":"settled","attribution_window_days":15,
  "attribution_model":"last_click_by_effect_time","status":"results","reported_rows":1,"skipped_rows":0,
  "offset":0,"page_size":10,"total_count":1,"next_offset":null,
  "rows":[{"topic_name":"雨季便携","theme_tips":null,"metrics":{"spend":0,"roi":null,"gmv":8.5,"clicks":8,
    "impressions":16,"ctr":0.5,"cvr":null,"cpc":null,"cart_count":null,"order_count":null}}]
}
```

## wxt_list_campaign_trend_keywords

最小请求 `{"campaign_id":"41"}`。使用与趋势主题相同的范围、会话、归因、日期、口径、`status` 和计数语义。读取趋势词榜单的前十条，按平台成交金额降序请求。返回 `order_by`（`gmv_desc`）、`limit`（10）和 `rows`。每条趋势词保留平台榜单位置 `rank`（1 至 10）、`keyword`、可空 `theme_tips`、可空 `shielded` 和十项 `metrics`。`shielded` 表示平台是否明确标记该词已屏蔽，平台未提供状态时为 `null`。清洗丢弃的记录会计入 `skipped_rows`，其余行保留原名次。 [趋势词数据与状态展示](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaign/trend-report-drawer.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "start_date":"2026-10-01","end_date":"2026-10-02","mode":"settled","attribution_window_days":15,
  "attribution_model":"last_click_by_effect_time","status":"results","reported_rows":1,"skipped_rows":0,
  "order_by":"gmv_desc","limit":10,
  "rows":[{"rank":1,"keyword":"折叠雨伞","theme_tips":null,"shielded":false,"metrics":{"spend":0,"roi":null,
    "gmv":8.5,"clicks":8,"impressions":16,"ctr":0.5,"cvr":null,"cpc":null,"cart_count":null,"order_count":null}}]
}
```

## wxt_list_potential_keywords

最小请求 `{"campaign_id":"41","adgroup_id":"901"}`。固定关键词推广并先核对单元归属。可传 `tab_id`、`expected_identity`、`startDate`、`endDate`、`limit`（1 至 200，默认 100），以及 `include_potential_index`。起止日限定为所选标签本地最近已结束的 90 个自然日，默认最近 7 日，只传一个日期时查该日。当授权账号原生报表提供潜力指数时，可把 `include_potential_index` 设为 `true`，默认省略该指标请求。 [流量智选报表源码](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/bidword/pop-smart-report.js)

返回标签、账户、可空会员、场景、计划、单元、起止日期、`limit`、`status`、可空 `reported_rows`、`skipped_rows`、`truncated` 和 `rows`。每行含 `keyword`、可空的 `shielded` 与 `potential_index`，以及曝光、点击、点击率、转化率、花费、平均点击费、投产比、加购、商品收藏、店铺收藏和收藏加购量 `metrics`。比例为小数、金额为元、计数为次。无单元为 `not_found`，明确空列表为 `empty`，无可靠报表为 `unavailable`，有可读行时为 `results`。超过 `limit` 的可读行触发 `truncated`。平台榜单顺序保留，采用原生潜力词报表的统计口径。

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","campaign_id":"41","adgroup_id":"901",
  "start_date":"2026-10-01","end_date":"2026-10-07","limit":100,"status":"results",
  "reported_rows":1,"skipped_rows":0,"truncated":false,
  "rows":[{"keyword":"折叠雨伞","shielded":false,"potential_index":72,
    "metrics":{"spend":0,"roi":null,"clicks":8,"impressions":16,"ctr":0.5,"cvr":null,"cpc":null,
      "cart_count":0,"item_favorites":2,"shop_favorites":null,"favorites_and_carts":2}}]
}
```

## wxt_list_crowd_report_page

最小请求 `{"campaign_id":"41"}`。默认场景为 `display`，可选 `scene`、`tab_id`、`adgroup_id`、`startDate`、`endDate`。日期、归因、翻页、账户与范围字段、`status`、`reported_rows` 和 `skipped_rows` 沿用[创意分页契约](#wxt_list_creative_page)。工具读取推广人群列表中的效果指标，可用 `wxt_get_crowd_bindings` 补查计划或推广单元的配置关系。 [人群报表页](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/crowd/list.js) · [人群行字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/crowd/data.js) · [查询模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

每行给出 `crowd_id`、所属计划及可空单元、`name`、`label_group_name`、`online_status`、`bid_price`、`discount` 和 `metrics`。出价及溢价取已配置值，保留平台数字或原始字符串及零值。人群推广页的 `bid_price` 显示为元，关键词推广人群页的 `discount` 显示为百分数，例如原始数字 `25` 展示为 `25%`。其他场景、权限和实际列覆盖按授权页面对账。人群 ID 在行和嵌套人群信息中同时存在时，两个标识需要相符。场景、计划或指定推广单元明确错配返回 `IDENTITY_MISMATCH`。 [人群推广价格列](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/display/crowd-list.js) · [关键词推广溢价列](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/search/crowd-list.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"display","scene_name":"人群推广",
  "campaign_id":"41","adgroup_id":"901","start_date":"2026-10-02","end_date":"2026-10-02",
  "mode":"settled","attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "offset":0,"page_size":40,"total_count":1,"next_offset":null,"status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"crowd_id":"9007199254742013","campaign_id":"41","adgroup_id":"901","name":"高潜访客",
    "label_group_name":"店铺人群","online_status":1,"bid_price":"1.20","discount":0,
    "metrics":{"spend":0,"roi":null,"gmv":null,"clicks":8,"impressions":16,"ctr":0.5,"cvr":null,
      "cpc":null,"cart_count":null,"order_count":null}}]
}
```

## wxt_list_adgroup_report_page

最小请求 `{"campaign_id":"41"}`。默认场景为 `onesite`，也可传 `scene`、`tab_id`、`adgroup_id`、`startDate` 和 `endDate`。省略 `adgroup_id` 时查询该计划下的推广单元，指定后只查询目标单元。账号、日期、归因、续页及空态字段沿用[创意分页契约](#wxt_list_creative_page)。场景、会员、计划或指定单元明确错配时返回 `IDENTITY_MISMATCH`。无法确认单元标识的行计入 `skipped_rows`。 [推广单元列表](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/adgroup/list.js) · [范围及查询条件](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/list.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

行包含 `adgroup_id`、`campaign_id`、可空的单元名称 `name`、计划名称 `campaign_name`、展示状态 `display_status`、推广类型 `promotion_type`、`material_id`、`material_name` 和 `metrics`。无单元名称时沿用平台页面的素材标题回退方式。状态和推广类型保留平台数字或字符串。`metrics` 仅取与请求起止日和明确回传的口径相符的报表，十项指标沿用创意分页的命名和单位。`wxt_get_campaign_adgroups` 可用于补查计划自带的单元和素材关联。 [单元状态和效果字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/adgroup/data.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scene":"search","scene_name":"关键词推广",
  "campaign_id":"41","adgroup_id":null,"start_date":"2026-10-01","end_date":"2026-10-02",
  "mode":"settled","attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "offset":0,"page_size":40,"total_count":1,"next_offset":null,"status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"adgroup_id":"9007199254745201","campaign_id":"41","name":"秋季投放单元","campaign_name":"雨伞推广计划",
    "display_status":"start","promotion_type":"item","material_id":"9007199254746201","material_name":"折叠雨伞",
    "metrics":{"spend":0,"roi":null,"gmv":8.5,"clicks":3,"impressions":12,"ctr":0.25,"cvr":null,
      "cpc":null,"cart_count":0,"order_count":null}}]
}
```

## wxt_get_adgroup_detail

最小请求 `{"campaign_id":"41","adgroup_id":"901"}`。两个 ID 都是 1 至 32 位正十进制字符串，可从 `wxt_list_adgroup_report_page` 的行取得，前导零会规范化。可选 `scene` 为 `onesite`（默认）、`search` 或 `display`，应使用单元所属场景。可选 `tab_id` 绑定现有登录标签，`expected_identity` 可用上次返回的 `account_id` 和 `member_id` 核对同一账户，后者支持 `null`。工具在同一已核验的会话调用 `adgroup/get.json`，按场景、计划和单元读取当前配置。 [管理页的单元详情读取](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/index.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

返回字符串 `tab_id`、`account_id`、`scene`、`scene_name`、`campaign_id`、`adgroup_id` 和可空字符串 `member_id`。`status` 为 `found` 时，`adgroup.name` 为单元名称，缺少时使用素材标题或素材名称。`campaign_name` 为平台可见的计划名。`display_status` 和 `promotion_type` 保留平台字符串或整数。`material_id`、`material_name` 为素材 ID 和页面标题，缺值返回 `null`。`ocpc.enabled` 为可空布尔值，表示是否开启智能调价。`ocpc.ratio_percent` 为可空数字，单位为百分点，例如 `25` 对应页面上的 `25%`。保留平台回传的配置比例和零值，是否启用由 `enabled` 表示。 [单元名称与素材](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/adgroup/list.js) · [编辑状态及调价展示](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/adgroup/data.js)

```json
{
  "tab_id":"tab","account_id":"示例店","member_id":"18","scene":"onesite","scene_name":"货品全站推广",
  "campaign_id":"41","adgroup_id":"901","status":"found","adgroup":{
    "name":"示例单元","campaign_name":"雨伞推广","display_status":"start","promotion_type":1,
    "material_id":"140","material_name":"折叠伞","ocpc":{"enabled":true,"ratio_percent":25}
  }
}
```

平台明确成功且返回 `adgroup: null` 时，保留查询上下文，返回 `status: "not_found"` 和 `adgroup: null`。异常结构或缺少可核验的计划及单元身份时返回 `PAGE_READ_FAILED`。明确回传其他账户、场景、计划或单元，以及读取中切换账号时返回 `IDENTITY_MISMATCH`。详情回传会员 ID 而会话无法核验该标识时返回 `AUTH_UNVERIFIED`。登录失效和权限不足分别返回 `AUTH_EXPIRED` 和 `PERMISSION_DENIED`。授权账号还需核对接口回传的归属 ID、空响应、素材关系、投放状态及各场景的智能调价配置。

## wxt_list_campaign_group_report_page

最小请求 `{}`。默认使用当前账户目录中适用于计划组筛选的全部场景。可传 `scenes` 选择 `onesite`、`search`、`display` 中的一个或多个别名，也可用 `biz_codes` 选择目录中适用于计划组的场景原码，两种非空筛选二选一。两个筛选省略或为空时使用默认范围。工具在同一授权标签下读取商家场景配置，排除目录标签及平台明确禁用计划组的场景，再以 `universalBP` 请求报表并显式传入有效 `bizCodeList`。所选场景不适用于计划组筛选，或平台拒绝读取报表时，返回 `PERMISSION_DENIED`。目录确认没有适用场景时返回 `empty`，无法解析目录时返回 `PAGE_READ_FAILED`。可额外传 `campaign_group_id` 按 1 至 32 位正十进制 ID 查询，或者传 `name_like` 由平台匹配名称片段。ID 和名称片段二选一。 [计划组列表](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaignGroup/list.js) · [服务默认场景](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/service.js) · [授权场景解析](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/entity-util.js) · [场景常量](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/constant.js)

可用 `tab_id` 选择已登录标签。`startDate` 和 `endDate` 的默认值及实时、结算口径与[创意分页](#wxt_list_creative_page)一致。续页按 `next_offset` 传 `offset`，同时显式带回原来的 `scenes` 或 `biz_codes` 筛选、`tab_id`、`startDate`、`endDate`、`expected_identity`、`expected_mode` 和 `expected_biz_codes`，以及原来的计划组 ID 或名称筛选。默认范围的续页使用 `scenes: []`。`expected_identity` 使用上页的 `account_id` 和 `member_id`，`expected_mode` 使用上页的 `mode`，`expected_biz_codes` 使用上页返回的 `biz_codes`。有效场景集合与 `expected_biz_codes` 不一致时返回 `REPORT_FILTER_INVALID`。显式选择的场景失去访问权限时返回 `PERMISSION_DENIED`。每页最多 40 行。响应的账号、分页、日期、归因和空态字段沿用同一分页契约。明确返回其他会员、非所选场景或其他指定组 ID 时返回 `IDENTITY_MISMATCH`。不能核验标识或所选场景的行计入 `skipped_rows`。 [计划组页面日期条件](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaignGroup/index.js) · [范围及查询条件](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/common/list.js) · [请求模型](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/services/models.js)

顶层 `scenes`、`campaign_group_id`、`name_like` 回显所用筛选，`biz_codes` 是实际提交的营销场景列表。如果报表明确回传 `bizCodeList`，其场景集合必须与请求一致，空页也适用。`campaign_group_id` 和 `name_like` 可为 `null`。每行返回精确的 `campaign_group_id`、可空的 `name`、平台 `biz_code`、已识别的 `scene` 与 `scene_name`、置顶状态 `pinned` 和 `metrics`。场景代码超出本工具的筛选枚举时保留原码，`scene` 与 `scene_name` 为 `null`。`pinned` 未提供或不可识别时为 `null`。工具固定请求 15 天末次点击归因。计划组报表匹配请求日期、明确回传的口径及归属。附带的指标标记为组 ID 0，或在列表查询中带有其他组 ID 时，该指标行不参与匹配，缺少可核对的指标时返回 `metrics: null`。指定 ID 的查询仍拒绝回传其他组的指标。支持与创意分页相同的十项效果指标。 [名称与置顶字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaignGroup/name.js) · [计划组报表字段](https://g.alicdn.com/mm/onebp/20261128.102052.332/onebp/views/pages/manage/campaignGroup/data.js)

```json
{
  "tab_id":"tab-wxt","account_id":"merchant-1","member_id":"18","scenes":[],"biz_codes":["onebpSearch"],"campaign_group_id":null,"name_like":null,
  "start_date":"2026-10-01","end_date":"2026-10-02","mode":"settled",
  "attribution_window_days":15,"attribution_model":"last_click_by_effect_time",
  "offset":0,"page_size":40,"total_count":1,"next_offset":null,"status":"results","reported_rows":1,"skipped_rows":0,
  "rows":[{"campaign_group_id":"9007199254746001","name":"雨伞投放","biz_code":"onebpSearch","scene":"search",
    "scene_name":"关键词推广","pinned":true,
    "metrics":{"spend":0,"roi":null,"gmv":8.5,"clicks":3,"impressions":12,"ctr":0.25,"cvr":null,
      "cpc":null,"cart_count":0,"order_count":null}}]
}
```

## 验收记录

受控 Chrome 与 MCP stdio 用例从空目录执行 `alimama_login`，同时保留一个较早打开的万相台标签，核对新会话的账户、会员标识、Cookie 和页面稍后产生的 CSRF 均来自同一标签。静默刷新也使用明确的标签，再读取场景汇总。其他受控用例覆盖既有参数、场景和归因口径、两页计划及单元、金额和比率归一化、无数据、权限、登录失效及账号切换。

授权账号验收应核对操作日志时间和翻页、两级人群绑定范围与溢价、各场景的创意及素材关联和审核状态、关键词匹配方式和质量分，以及推广人群名称及计价字段。创意、关键词、人群、推广单元和计划组效果指标需分别对账当天与历史日期的归因窗口、金额及比率单位，再记录场景权限、计划和单元归属、空态和配额。

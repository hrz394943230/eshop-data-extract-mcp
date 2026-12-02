# CDP 首批工具契约

本批新增 `browser_list_tabs` 和 `browser_read_page` 两项。浏览器连接使用 `CDP_PORT` 指定的本机 Chrome。新工具的成功结果同时提供 MCP `structuredContent` 和等价的 JSON 文本。

`browser_read_page` 支持淘宝首页 `www.taobao.com/`、`www.taobao.com/index.php`、搜索 `s.taobao.com/search`、商品 `item.taobao.com/item.htm`，以及天猫首页 `www.tmall.com/`、商品 `detail.tmall.com/item.htm`。读取使用页面所在会话，要求该页的 MTop 会话检查能验证同一账号。用户须在调试 Chrome 的目标标签中登录。使用 `tb_login` 生成的隔离会话用于按 ID 等消费者操作。

`browser_list_tabs` 也能发现小红书笔记，以及万相台、达摩盘和[多平台当前页报表](merchant-current-report.md)的商家标签。小红书笔记和商家取数各有对应工具。

## browser_list_tabs

用于确认可以选择哪个标签。调用可省略 `arguments`，也可传入 `{}`。列出浏览器用户会话的候选标签。通过 DevTools 创建的隔离环境用于自动化工作，候选列表排除这些环境。淘宝、天猫、生意参谋和万相台的主文档标题需通过登录核验。其他商家报表和小红书笔记标签提供固定名称。

| 字段 | 类型 | 来源与用途 |
| --- | --- | --- |
| `tabs` | 对象数组，最多 50 项 | Chrome 已打开的支持页面。无候选时为空数组。 |
| `tabs[].tab_id` | 1–128 字符的字符串 | Chrome 页面目标标识。传给读取工具以消除歧义。有效期为该标签存续期间。 |
| `tabs[].title` | 最多 512 个 UTF-16 代码单元的字符串 | 已核验的主文档标题，或小红书笔记和其他商家报表的固定名称。需要核验主文档标题时，核验未通过或标签已变化返回 `""`。 |
| `tabs[].url` | 最多 512 字符的字符串 | 标签 URL 的协议、主机和路径。多平台报表标签仅返回协议和主机。查询参数与片段均省略。 |
| `truncated` | 布尔值 | 有超过 50 个候选时为 `true`。 |

成功 `{"tabs":[{"tab_id":"ABC123","title":"测试商品","url":"https://item.taobao.com/item.htm"}],"truncated":false}`。
空结果 `{"tabs":[],"truncated":false}`。

## browser_read_page

用于读取当前页面的某一种资源。最小请求为 `{"resource":"metadata"}`。

| 字段 | 类型 | 有效值、默认值和用途 |
| --- | --- | --- |
| `resource` | 必填枚举 | `metadata` 读标题和 URL，`body` 读可见正文，`selection` 读已选文本。 |
| `tab_id` | 可选，1–128 字符的字符串 | 省略时使用 Chrome 当前唯一可见且获焦的受支持标签。无法确定时，请传入列表返回的标识。 |

`result` 是一个对象，`result.resource` 回显所选资源，`result.tab_id` 返回本次固定的页面目标标识。

| 资源 | 其余输出字段 | 来源与缺失语义 |
| --- | --- | --- |
| `metadata` | `title`（字符串，最多 512 个 UTF-16 代码单元），`url`（字符串，最多 512 字符） | 主页面标题及 URL 的协议、主机和路径。标题缺失时为 `""`。 |
| `body` | `text`（字符串，最多 12,000 个 UTF-16 代码单元），`truncated`（布尔值） | 根据主文档中 DOM 文本节点的布局读取正文。只要节点有可见区域，就会提取该节点的文本。无正文时为 `""`。超长时返回开头并置 `truncated` 为 `true`。 |
| `selection` | `text`（字符串，最多 12,000 个 UTF-16 代码单元），`truncated`（布尔值） | 主文档当前选中文本。没有文本选区时为 `""`。超长时返回开头并置 `truncated` 为 `true`。 |

成功 `{"result":{"resource":"metadata","tab_id":"ABC123","title":"测试商品","url":"https://item.taobao.com/item.htm"}}`。
空选区 `{"result":{"resource":"selection","tab_id":"ABC123","text":"","truncated":false}}`。
部分结果形态 `{"result":{"resource":"body","tab_id":"ABC123","text":"……较长正文的前缀……","truncated":true}}`。

工具执行失败时设置 `isError: true`，文本载荷为 `{"code":"AUTH_EXPIRED","error":"浏览器登录已失效，请在对应页面重新登录"}` 这类 JSON 对象。客户端可按 `code` 判断处理方式。参数校验失败也设置 `isError: true`，由 MCP SDK 返回以 `Input validation error` 开头的文本。

| 状态 | 含义 |
| --- | --- |
| `CDP_UNAVAILABLE` | 无法连接本机调试 Chrome |
| `TAB_REQUIRED`、`TAB_NOT_FOUND` | 需要指定目标，或已指定的标签不存在 |
| `PAGE_UNSUPPORTED`、`PAGE_CHANGED` | 页面超出支持范围，或读取期间页面发生变化 |
| `AUTH_EXPIRED`、`AUTH_UNVERIFIED` | 已知登录失效，或无法确认有效身份 |
| `IDENTITY_MISMATCH` | 读前读后账号变动，或工作页的账号、店铺与来源不一致 |
| `PLATFORM_VERIFICATION` | 页面进入平台验证流程 |
| `PAGE_READ_FAILED`、`PAGE_RESULT_TOO_LARGE`、`WORK_PAGE_CLEANUP_FAILED` | 读取失败或超时、读取结果超过上限、内部工作页清理失败 |

## 小红书当前笔记

打开本机调试 Chrome 中的笔记。两项工具的最小请求均为 `{}`。可传 `tab_id` 选择 `browser_list_tabs` 中的「小红书笔记」，省略时优先选取唯一候选。有多个候选时使用当前唯一获焦的标签。支持小红书和 Rednote 的 `/explore/<笔记 ID>`、`/discovery/item/<笔记 ID>`，以及官网外链跳转后带唯一 `target_note_id` 的 `/explore`，该入口统一用 `/explore/<笔记 ID>` 标识。读取页面已展示的内容。发生登录或平台验证提示时，由浏览器用户完成相应流程。 [小红书笔记分享说明](https://school.xiaohongshu.com/helper/detail/993?jumpFrom=zhaoshang)

两项工具均返回 `platform`（`xiaohongshu`）、`tab_id`、`note_id` 和 `note_url`。笔记 ID 是 24 位十六进制字符串，URL 仅含公开的协议、主机和路径。工具核对当前 URL 和活动笔记组件，首屏未装载组件时核对文档地址及平台提供的笔记标记。笔记归属不一致时返回 `PAGE_CHANGED`，无法核对时返回 `PAGE_READ_FAILED`。

`xhs_read_current_note` 返回 `title`、`body`、`note_type`（`image` 或 `video`）、`author`、`published_at_text`、`image_urls`、`like_count_text`、`collect_count_text` 和 `comment_count_text`。`author` 含可空的 `name` 和 `user_id`。时间和互动数保留页面显示，例如 `编辑于 11-29`、`0`、`2万+`。缺失文字、类型及互动按钮占位文案对应 `null`。图片来自已显示的笔记首图及轮播，保留受支持 CDN 的路径，移除查询参数。没有可用链接时为空数组。`body_truncated` 和 `images_truncated` 标明正文超过 12,000 个 UTF-16 代码单元或候选图片超过 30 项。

`xhs_read_current_note_comments` 的 `max_comments` 默认为 30，可设为 1 至 100，计入评论和已展开的回复。`comments` 保留当前页面顺序，每条含 `comment_id`、可空的 `parent_comment_id`、`body`、`body_truncated`、`author`、`published_at_text` 和 `like_count_text`。`parent_comment_id` 指承载回复的一级评论。一级评论不处于可见范围时，可见回复仍可引用其已核对的编号。正文上限为 2,000 个 UTF-16 代码单元。`status` 可为 `results`、`empty`、`loading` 或 `login_required`。`login_required` 标明页面提示登录可见其余评论。`truncated` 表示已显示的评论超过本次上限。`has_more` 在页面明确有更多、需要登录或本次截断时为 `true`，页面明确到底或暂无评论时为 `false`，否则为 `null`。可在原标签继续滚动或展开回复后重读。

正文和评论读取当前已加载、可正常滚动浏览的文字。省略被折叠、由 CSS 裁切或隐藏的部分。滚动后新加载的评论可再次读取。浏览器以省略号替换文字且无法核对字符边界时，省略受影响的片段。裁切或隐藏可能遮住部分凭据时，将整个受影响的文本字段脱敏。当前页出现安全验证时，两项工具均返回 `PLATFORM_VERIFICATION`。仅以图片呈现且无文字的自定义表情省略。笔记发布时间字段保留页面上同一标签中的时间和属地文字。

笔记示例

```json
{
  "platform": "xiaohongshu", "tab_id": "tab", "note_id": "68d3aeff0000000011015a20",
  "note_url": "https://www.xiaohongshu.com/explore/68d3aeff0000000011015a20",
  "title": "测试笔记", "body": "图文正文", "body_truncated": false, "note_type": "image",
  "author": {"name": "作者", "user_id": null}, "published_at_text": "11-29", "image_urls": [],
  "images_truncated": false, "like_count_text": "0", "collect_count_text": null, "comment_count_text": "1"
}
```

评论空结果示例

```json
{
  "platform": "xiaohongshu", "tab_id": "tab", "note_id": "68d3aeff0000000011015a20",
  "note_url": "https://www.xiaohongshu.com/explore/68d3aeff0000000011015a20",
  "status": "empty", "login_required": false, "truncated": false, "has_more": false, "comments": []
}
```

部分评论示例

```json
{
  "platform": "xiaohongshu", "tab_id": "tab", "note_id": "68d3aeff0000000011015a20",
  "note_url": "https://www.xiaohongshu.com/explore/68d3aeff0000000011015a20",
  "status": "results", "login_required": true, "truncated": false, "has_more": true,
  "comments": [{"comment_id": "698dc05e000000000d00be91", "parent_comment_id": null, "body": "有帮助",
    "body_truncated": false, "author": {"name": "读者", "user_id": null}, "published_at_text": "昨天", "like_count_text": null}]
}
```

## 现有淘宝调用

旧淘宝工具的公开 MCP 名称、入参、文本返回与错误形态保持兼容。以下类型来自各工具 Zod 输入和现有业务类型。可选数值字段按现有 schema 接收有限数值，页码约定从 1 起。价格是平台展示的人民币价格文本，销量是平台展示文本。文本字段缺失通常为 `""`，列表缺失为 `[]`。示例使用示意数据。

旧商品工具默认返回完整 JSON 文本。启用 `ESHOP_MCP_TRUNCATE=true` 时，全量 JSON 保存至本机，MCP 文本会附保存路径，并在内容超限时返回截断预览。

| 工具及用途 | 最小请求及可选输入 |
| --- | --- |
| `tb_search`，按关键词取单页商品 | `{"keyword":"运动鞋"}`。关键词为必填字符串。`sort` 为可选枚举 `default`、`sales`、`price_asc`、`price_desc`（默认 `default`），`price_min`、`price_max` 为可选人民币数值，`page` 为可选数值（默认 1）。 |
| `tb_item_detail`，按 ID 取商品资料 | `{"item_id":"123"}`。当前页模式及新增字段见[消费者工具契约](taobao-consumer.md)。 |
| `tb_item_reviews`，读取评价和追评 | `{"item_id":"123"}`。ID 为必填字符串。`max_count` 为可选数值（默认 50，程序限在 0–100），`filter` 为可选枚举 `all`、`good`、`neutral`、`bad`、`with_pic`（默认 `all`），`page` 为可选起始页（默认 1）。 |
| `tb_item_qa`，读取问大家 | `{"item_id":"123"}`。ID 为必填字符串。`max_count` 为可选数值（默认 20，硬上限 50），`page` 为可选起始页（默认 1），`include_all_answers` 为可选布尔值（默认 `false`，返回接口给出的置顶回答）。 |
| `tb_login`，建立隔离的淘宝买家会话 | `{}`。默认重用独立买家 Chrome 配置。可传预期买家昵称 `expected_account_id`。首次从本机 Chrome 接入时传 `reuse_local_chrome: true` 和预期昵称。 |
| `alimama_login`，建立万相台、达摩盘商家登录会话 | `{}`。默认重用独立买家 Chrome 配置。可传预期买家昵称 `expected_account_id`。首次从本机 Chrome 接入时传 `reuse_local_chrome: true` 和预期昵称。此次复用同一个指定标签连接方法。 |

### tb_search

`items` 为搜索 MTop 解析出的对象数组，用于比较搜索结果。每项 `item_id`、`title`、`price`、`sales`、`shop_name`、`location`、`pic_url` 均为字符串，分别为商品标识、标题、价格文案、销量文案、店铺、发货地和主图 URL。`is_tmall` 为布尔值，由平台店铺类型映射得到。

`totalResults` 为平台报告的总条数（数值，缺失为 0），`currentPage` 为请求页码（数值），`hasMore` 为本页达到 44 条时的翻页提示（布尔值）。

示例按工具名标记。MCP 文本返回工具名下的内层 JSON。

```json
{"tb_search":{"items":[{"item_id":"123","title":"商品","price":"39.90","sales":"10+","shop_name":"示例店","location":"上海","is_tmall":false,"pic_url":""}],"totalResults":1,"currentPage":1,"hasMore":false}}
```

空页 `{"items":[],"totalResults":0,"currentPage":1,"hasMore":false}`。

### tb_item_detail

以下为首批按 ID 契约和示例。当前页模式、补充字段及来源状态见[消费者工具契约](taobao-consumer.md#tb_item_detail)。

`item_id`、`title`、`subtitle`、`price`、`category_id`、`sku_text`、`seller_id`、`detail_url` 为字符串。基础详情 MTop 提供商品标识、标题与副标题、展示价格、类目 ID、规格选择提示，描述接口提供卖家 ID。`detail_url` 由请求商品 ID 构造。`favcount` 和 `comment_count` 为收藏和评价条数（缺失为 0）。`images` 和 `desc_images` 分别是主图和从描述提取的详情图 URL 数组。`properties` 为描述接口的商品属性列表，每项 `name` 和 `value` 为字符串。`skus` 为商品 PC 详情的规格列表，每项含字符串 `sku_id`、`name`（规格组合）、`price` 和 `image`（规格图），以及数值 `quantity`（库存件数，缺失为 0）。

成功 `{"item_id":"123","title":"示例商品","subtitle":"","price":"39.9","favcount":0,"comment_count":2,"category_id":"888","sku_text":"","images":[],"seller_id":"","properties":[],"desc_images":[],"detail_url":"https://item.taobao.com/item.htm?id=123","skus":[]}`。
部分结果使用同一形态，描述或规格接口失败时相关列表为空。基础详情不可用时返回原有 `ITEM_NOT_FOUND` 或 `API_ERROR`。

### tb_item_reviews

以下为首批计数和字段示例。新版分页终止字段见[消费者工具契约](taobao-consumer.md#tb_item_reviews)。

`reviews` 为 PC 评价接口的评价数组。每项 `rate_id`、`content`、`date`、`user_nick`、`sku`、`append_content` 为字符串，分别表示评价 ID、正文、平台时间文案、昵称、所购规格和追评正文。`photos`、`append_photos` 为评价和追评图片 URL 数组。`days_after_confirm` 为收货后追评天数（数值，缺失为 0）。

`total`（数值）和 `total_fuzzy`（字符串）保留第 1 页的评价计数和模糊计数。`current_page`（数值）回显起始页，`max_page`（数值）为第 1 页报告或按计数推算的最大页，最小为 1。`fetched_count`（数值）表示此次实际条数。首个请求页成功后，后续页失败可能返回部分评价。

成功或部分结果 `{"reviews":[{"rate_id":"r1","content":"好评","date":"","user_nick":"","photos":[],"sku":"","append_content":"","append_photos":[],"days_after_confirm":0}],"total":2,"total_fuzzy":"2","current_page":1,"max_page":1,"fetched_count":1}`。
空页 `{"reviews":[],"total":0,"total_fuzzy":"0","current_page":1,"max_page":1,"fetched_count":0}`。

### tb_item_qa

以下为首批问题和回答示例。新版分页终止与回答覆盖字段见[消费者工具契约](taobao-consumer.md#tb_item_qa)。

`questions` 为问大家接口的问题数组。每项 `question_id`、`question`、`question_date` 为字符串，分别为问题 ID、正文和平台时间值。`answer_count` 为平台报告的回答条数（数值），`answers` 是已取得的回答数组。每条 `answer_id`、`content`、`user_nick`、`user_logo`、`sku` 和 `publish_time` 均为字符串，分别用于识别回答、阅读正文、辨认作者、定位头像 URL、了解已购规格和查看平台时间文案。

`total` 为平台报告的问题条数（数值），`fetched_count` 为本次实际条数（数值），`has_next` 为平台分页提示（布尔值）。全量回答获取失败时保留已取得的回答，可用 `answer_count` 与数组长度判断覆盖差异。

成功 `{"questions":[{"question_id":"q1","question":"尺码标准吗？","question_date":"","answers":[{"answer_id":"a1","content":"标准","user_nick":"","user_logo":"","sku":"","publish_time":""}],"answer_count":1}],"total":1,"fetched_count":1,"has_next":false}`。
空页 `{"questions":[],"total":0,"fetched_count":0,"has_next":false}`。

### tb_login 与 alimama_login

两项使用同一登录结果类型。`success` 为服务端登录结果（布尔值），`accountId` 为账号标识（字符串，失败时为空），`message` 为可读提示（字符串），`platforms` 为各平台登录检查的对象数组。平台对象额外包含 `platformId`（字符串，`taobao`、`wxt` 或 `dmp`）和同名、同类型的状态字段。工具顶层抛错时旧 MCP 包装可省略 `platforms`，同时设置 `isError: true`。

```json
{
  "tb_login":{"success":true,"accountId":"buyer","message":"淘宝登录成功","platforms":[{"platformId":"taobao","success":true,"accountId":"buyer","message":"就绪"}]},
  "alimama_login":{"success":true,"accountId":"seller","message":"登录成功","platforms":[{"platformId":"wxt","success":true,"accountId":"seller","message":"就绪"},{"platformId":"dmp","success":true,"accountId":"seller","message":"就绪"}]}
}
```

阿里妈妈登录标签跳转到已知验证页面，或在阿里妈妈及其已知 SSO 登录页显示人工验证对话框时，`alimama_login` 返回 `success: false`、`code: "PLATFORM_VERIFICATION"` 和空的 `platforms`，由用户在原 Chrome 页操作。

进入平台登记后，工具依次核验万相台与达摩盘。已开始的平台要求人工验证时，`alimama_login` 结束本次登录，返回 `PLATFORM_VERIFICATION`。`platforms` 保留已处理平台的状态，已登记的会话仍可使用。
失败示例 `{"success":false,"accountId":"","message":"CDP_UNAVAILABLE: 无法启动 Chrome，请手动启动带调试端口的 Chrome","platforms":[]}`。客户端可用 `success` 判断结果，`message` 供用户阅读。凭据由登录工具保存到本机。

## check_cookie_status

最小请求 `{}` 核对所有已配置平台。`platform` 可选，默认 `all`。也可传 `taobao`、`wxt`、`dmp`，或[商家报表平台标识](merchant-current-report.md)。工具使用项目现有的 Cookie 管理器非交互式核对会话。商家平台使用已打开的标签。万相台和达摩盘有多个候选标签时，以可唯一确定的焦点标签核对该账号的快照。前台的同源登录页或验证页返回自身状态。淘宝买家快照通过隔离工作页核验，核验后清理工作页。

文本载荷为 JSON 数组。每项返回 `platform` 和 `status`，后者为 `VALID`、`NOT_FOUND` 或 `EXPIRED`。已确认的会话返回 `accountId`、`updatedAt` 字符串。快照缺失时返回 `NOT_FOUND` 和 `action`，指明登录工具。失效或无法核验时返回 `EXPIRED` 和 `action`，已分类的 CDP 错误另带 `code`。淘宝、万相台和达摩盘能确认失效快照归属时，`EXPIRED` 也返回该快照的 `accountId` 和 `updatedAt`。万相台或达摩盘本次核验无法归属时省略这两个字段。如果本次核验对应的快照损坏，或平台快照均无法读取，返回 `EXPIRED` 和 `AUTH_UNVERIFIED`。

```json
{"check_cookie_status":[{"platform":"wxt","status":"VALID","accountId":"示例店","updatedAt":"2026-10-01T01:00:00.000Z"},{"platform":"dmp","status":"NOT_FOUND","action":"请调用 alimama_login 登录"}]}
```

## 验证状态

| 范围 | 状态与证据 |
| --- | --- |
| 两个页面工具 | 已通过本机 Chrome 和 MCP stdio 集成，使用受控的淘宝商品页响应核对注册、参数、身份状态、资源输出和空结果。淘宝及天猫真实账号页面待真机核对。 |
| 执行层 | 已通过真实 Chrome 的隔离会话、店铺不匹配、页面变化和任务标签清理验证。 |
| 既有淘宝工具 | 已登记现有代码契约并通过单测回归，登录账号取数对账待真机验证。 |
| 后续平台 | 各平台先核对授权页面和逐工具字段，再实现并登记联调证据。 |

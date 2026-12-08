# CDP 首批工具契约

> 当前版本仅对外开放淘宝／天猫前后台及抖音工具。京东、拼多多、小红书暂不注册到 MCP，登录与 Cookie／登录状态查询也不接受这些平台；相关实现和契约保留，待真实平台验证后再开放。

默认由 `login` 启动独立的本机 Chrome。使用对应平台的取数工具读取已登录页面。开发测试也可用 `CDP_PORT` 连接自行管理的 Chrome 实例。

## 小红书当前笔记

打开本机调试 Chrome 中的笔记。两项工具的最小请求均为 `{}`。可传 `tab_id` 指定笔记标签，省略时优先选取唯一候选。有多个候选时使用当前唯一获焦的标签。支持小红书和 Rednote 的 `/explore/<笔记 ID>`、`/discovery/item/<笔记 ID>`，以及官网外链跳转后带唯一 `target_note_id` 的 `/explore`，该入口统一用 `/explore/<笔记 ID>` 标识。读取页面已展示的内容。发生登录或平台验证提示时，由浏览器用户完成相应流程。 [小红书笔记分享说明](https://school.xiaohongshu.com/helper/detail/993?jumpFrom=zhaoshang)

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
| `login`，建立隔离的淘宝买家会话 | `{"platform":"taobao"}`。默认重用独立买家 Chrome 配置。首次从本机 Chrome 接入时可传 `reuse_local_chrome: true`，保留唯一已登录的淘宝首页；自动核验来源买家身份，导入独立买家配置后再次核对。 |
| `login`，建立万相台、达摩盘商家登录会话 | `{"platform":"taobao_tmall","primary_platform":"wxt","platforms":["wxt","dmp"]}`。使用商家 Chrome 会话完成官方 SSO 并分别登记万相台和达摩盘；不使用 `login` 的独立买家配置，也不接受其买家参数。遵守[官方 SSO 与会话隔离规范](../authentication.md)。 |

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

### login

统一登录工具只接受登录体系：`taobao_tmall`、`douyin`、`taobao`（独立买家）。不接受 `platform: "wxt"` 等子平台入口。`primary_platform` 指定主后台，`platforms` 限定子平台；主入口始终包含在登录结果中。省略子平台时覆盖该体系全部已开放后台。买家专用参数 `reuse_local_chrome` 只用于 `taobao`，启用时每次调用（含重试）自动核验唯一淘宝首页的当前买家身份，并在独立买家配置内再次确认同一身份；不再公开 `expected_account_id`。不公开 `tab_id` 或 `tab_ids`；服务内部记住标签以续接扫码，服务重启后重新发现已有页面，存在多个同平台标签时建立官方登录入口。

淘宝天猫和抖音复用现有官方 SSO 编排，逐平台返回 `ready`、`needs_login`、`needs_verification`、`permission_denied`、`needs_selection`、`unverified` 或 `error`。顶层 `status` 为 `ready`、`partial` 或 `action_required`，`pending_platforms` 表示尚未尝试的后台。京东、拼多多、小红书沿用已登录页面的逐平台登记，不承诺官方 SSO 互通。完整平台列表见[商家登录](merchant-current-report.md#统一商家登录)。

```json
{"login":{"platform":"taobao_tmall","success":true,"status":"ready","message":"所选平台均已就绪","platforms":[{"platform":"wxt","status":"ready","identity":{"accountId":"seller"},"message":"会话已核验并登记"}],"pending_platforms":[]}}
```

淘宝买家保持原有隔离登录结果结构，并增加 `platform: "taobao"`；人工验证时返回 `status: "waiting_for_verification"`，在原窗口完成验证后重试。

```json
{"login":{"platform":"taobao","success":true,"accountId":"buyer","message":"淘宝登录成功","platforms":[{"platformId":"taobao","success":true,"accountId":"buyer","message":"就绪"}]}}
```

旧公开工具 `alimama_login`、`tb_login`、`merchant_platform_login`、`merchant_group_login` 已移除；持久快照中的 `authSource` 保留历史值以兼容既有会话，不能用它判断当前公开工具名。

淘宝／天猫商家在默认管理模式下有可用会话时直接后台联动。首次登录在独立 Chrome 打开主后台，用户完成官网操作后，用相同参数再次调用 `login`。MCP 正常退出此次启动的独立 Chrome，然后使用同一商家配置完成后台联动。用户正常退出该实例时也会自动续接。请保持 MCP 服务运行。

## check_login_status

如果当前 MCP 进程曾通过默认管理模式发起淘宝商家登录，且状态请求涵盖最近一次联动的平台，结果附带 `last_taobao_merchant_login`。`pending` 表示续接尚未结束。人工登录流程会附带 `phase`，依次表示等待官网操作（`waiting_user_login`）、请求 Chrome 退出（`closing_browser`）、核验中（`verifying`）和本次续接结束（`finished`）。`started_at` 和 `updated_at` 记录本次人工流程启动及最近阶段更新的 UTC 时间。退出失败或超时时，阶段为 `exit_failed`，并返回 `code` 和 `action`，可以用相同参数重试。`platforms` 记录本次联动已访问的平台，`pending_platforms` 列出尚未访问的平台。当前会话是否可用以主结果的 `platforms` 为准。

最小请求 `{}` 检查全部已开放平台；`platform` 默认 `all`，也支持上述三个登录体系。`platforms` 可限定该体系的子平台。检查不增加默认主平台，例如 `{"platform":"taobao_tmall","platforms":["wxt","dmp"]}` 只检查这两项。使用现有会话核验器，不打开登录页或发起交互式登录；买家检查可能建立并清理隔离的核验工作页。

返回对象中的 `platforms` 是逐平台结果数组。`status` 为 `VALID`、`NOT_FOUND`、`EXPIRED`、`NEEDS_VERIFICATION`、`PERMISSION_DENIED`、`NEEDS_SELECTION`、`UNVERIFIED` 或 `ERROR`。仅明确认证失效返回 `EXPIRED`，权限不足和证据不足独立报告。已确认会话带 `accountId` 和 `updatedAt`；失败可带安全的 `code` 和 `action`。旧工具 `check_cookie_status` 已移除。

```json
{"check_login_status":{"platform":"taobao_tmall","platforms":[{"platform":"wxt","status":"VALID","accountId":"示例店","updatedAt":"2026-10-01T01:00:00.000Z"},{"platform":"dmp","status":"NOT_FOUND","action":"请调用 login 登录"}]}}
```

## 验证状态

| 范围 | 状态与证据 |
| --- | --- |
| 执行层 | 已通过真实 Chrome 的隔离会话、店铺不匹配、页面变化和任务标签清理验证。 |
| 既有淘宝工具 | 已登记现有代码契约并通过单测回归，登录账号取数对账待真机验证。 |
| 后续平台 | 各平台先核对授权页面和逐工具字段，再实现并登记联调证据。 |

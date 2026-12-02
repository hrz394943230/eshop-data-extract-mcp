# 淘宝／天猫消费者取数

本批扩展商品详情、评价与问答，新增当前搜索页采集。旧工具保留原输入和 JSON 文本输出。消费者共用的原始字段及输出设置见 [CDP 首批工具契约](cdp-first-batch.md)。下文列出本批变化和验收口径。

## tb_item_detail

按商品 ID 的最小请求为 `{"item_id":"123"}`。工具优先使用与本地买家快照对应的浏览器账号。已有同一商品页时读取该页，也可以在当前同账号页面的会话中创建临时商品页。无法选择同账号页面时，通过隔离买家工作页使用最新快照读取。读取已打开的商品页时传 `{}`，使用处于焦点的唯一受支持标签。也可传 `{"tab_id":"ABC123"}` 指定淘宝或天猫商品页。`item_id` 为可选字符串，`tab_id` 为可选的 1–128 字符标识。选择 ID 时只需提供 ID。标签标识由 `browser_list_tabs` 返回。页面方式在已登录标签中读取，并从该页地址推导唯一数字 ID。

| 新增字段 | 类型与来源 |
| --- | --- |
| `category_name` | 平台详情提供的类目名称，字符串或 `null`。既有 `category_id` 保留。 |
| `shop` | 店铺对象或 `null`。`id` 和 `name` 来自卖家详情中的店铺字段，均为字符串或 `null`。`seller_id` 仍表示卖家 ID。 |
| `sales_text` | 商品详情提供的售卖展示字段，字符串或 `null`。保留平台原值，用于与页面销量文案对账。 |
| `videos` | 商品主媒体中的视频数组。每条含字符串 `url` 和可空字符串 `cover_url`。桌面页已提供完整规格矩阵时，从当页商品状态及基础详情中读取媒体。 |
| `skus[].options` | 规格明细数组，每项含规格名 `name`、规格值 `value` 和可空图片地址 `image`。配合既有逐 SKU 价格文本 `price` 和库存件数 `quantity` 构成价格矩阵。已有页面值优先，同商品的 PC 接口可以补齐规格和价格。 |
| `source_status` | `images`、`description`、`sku`、`videos` 记录来源状态。`available` 表示平台提供相应字段，明确给出的空正文或空数组也属此状态。`unavailable` 表示缺失。`partial` 表示平台已给出数据，但有不可使用的媒体地址或缺价规格。CDP 补充接口限流时，相应缺失字段标为 `rate_limited`。页面已加载规格时优先使用页面状态。 |

页面模式使用被选页面的商品域与 ID，省略其他 URL 参数。每个详情来源都核对已提供的商品 ID，发现不同商品时返回 `IDENTITY_MISMATCH`。下架返回 `ITEM_NOT_FOUND`。主体接口限流返回 `RATE_LIMITED`，补充接口限流时保留已取得的商品数据。淘宝工具遇到平台人工验证时结束本次调用并返回 `PLATFORM_VERIFICATION`。请在 Chrome 中手动完成验证后重新调用。详情接口先在页面里选出所需字段，每份结果最多传回本机 200 万个 UTF-16 代码单元，超限返回 `PAGE_RESULT_TOO_LARGE`。媒体地址保留支持的淘宝媒体域和路径，省略查询参数和片段。

商品成功结果的新字段示例为 `{"category_name":"帆布包","shop":{"id":"77","name":"示例店"},"sales_text":"已售 100+","videos":[{"url":"https://cloud.video.taobao.com/demo.mp4","cover_url":null}],"source_status":{"images":"available","description":"available","sku":"available","videos":"available"}}`。部分结果例如 `videos: []` 搭配 `source_status.videos: "unavailable"`，用于区分平台未给数据与返回空的视频数组。

带工具名的示例中，MCP 文本返回内层结果。

```json
{"tb_item_detail":{"item_id":"123","title":"示例帆布包","subtitle":"","price":"19.90","favcount":0,"comment_count":2,
 "category_id":"888","sku_text":"选择颜色","images":["https://img.alicdn.com/main.jpg"],"seller_id":"7",
 "properties":[{"name":"材质","value":"帆布"}],"desc_images":["https://img.alicdn.com/detail.jpg"],
 "detail_url":"https://item.taobao.com/item.htm?id=123","skus":[{"sku_id":"101","name":"蓝色","price":"19.90","quantity":0,
 "image":"https://img.alicdn.com/blue.jpg","options":[{"name":"颜色","value":"蓝色","image":null}]}],
 "category_name":"箱包","shop":{"id":"77","name":"示例店"},"sales_text":"已售 100+","videos":[],
 "source_status":{"images":"available","description":"available","sku":"available","videos":"unavailable"}}}
```

## tb_search_current_page

传入 `{}` 读取当前搜索页，或传 `{"tab_id":"ABC123"}` 指定标签。`tab_id` 是可选的 1–128 字符浏览器标签标识。读取已登录的淘宝搜索页面中现有商品卡片，保持页面顺序。已加载的卡片自然反映页面当前的筛选与排序。

成功同时返回 MCP `structuredContent` 和等价 JSON 文本。

| 字段 | 类型、来源与缺失语义 |
| --- | --- |
| `query` | 已应用的搜索关键词，最多 200 字符。页面状态缺失时使用可识别的 URL 关键词，无法确定时为 `null`。 |
| `sort` | 优先读取页面已应用的排序，取 `default`、`sales`、`price_asc`、`price_desc` 或 `null`。 |
| `filters` | `price_min`、`price_max` 是页面已应用的人民币价格筛选字符串或 `null`。页面状态可用时，以该状态为准。 |
| `status` | `results` 表示已识别卡片，`empty` 表示有页面空结果提示，`unrecognized` 表示暂无可识别卡片或空结果信号。 |
| `items` | 最多 50 条已识别卡片，见下表。 |
| `truncated` | 已识别的卡片超过返回上限时为 `true`。 |

| 卡片字段 | 类型、来源与缺失语义 |
| --- | --- |
| `item_id`、`item_url` | 字符串或 `null`。从明文淘宝或天猫商品链接提取数字 ID 和标准地址。卡片只有追踪链接时，两项为 `null`。 |
| `title`、`price`、`sales_text`、`shop_name` | 分别为卡片标题、人民币展示价格、展示销量和店铺。均为字符串，缺失为 `null`。 |
| `image_url` | 卡片中可识别的商品图片地址或 `null`。只保留支持的媒体域及路径。 |
| `placement` | 广告身份。页面明确声明广告徽标或展示文字标识时为 `ad`，页面明确标识为自然结果时为 `organic`，状态无法确认时为 `unknown`。 |
| `ad_creative_url` | 已确认广告卡片上带有明确商品主图或广告素材标识的展示图地址。其他情况为 `null`。 |

示例结果 `{"query":"帆布包","sort":"price_asc","filters":{"price_min":"10","price_max":"40"},"status":"results","items":[{"item_id":"123","item_url":"https://item.taobao.com/item.htm?id=123","title":"帆布包","price":"19.90","sales_text":"已售 100+","shop_name":"示例店","image_url":"https://img.alicdn.com/demo.jpg","placement":"ad","ad_creative_url":"https://img.alicdn.com/demo.jpg"}],"truncated":false}`。

空结果仍返回查询和可识别筛选，`status` 为 `empty`，`items` 为空。脚本仍在加载或卡片未能识别时，`unrecognized` 表示需要核对实际页面结构和授权状态。工具读取当前快照。

## tb_item_reviews

最小请求仍为 `{"item_id":"123"}`。可选入参 `filter`、`max_count`、`page` 沿用首批契约。`photos` 和 `append_photos` 分别保留评价晒图与追评晒图，平台缺失为 `[]`。追评正文仍在 `append_content`。新增字符串枚举 `stop_reason`，表示达到条数 `limit`、达到末页 `end`、遇到空页 `empty_page`、起始页越界 `out_of_range`、后续页失败 `page_error` 或重复页 `repeated_page`。统计仍以第 1 页为准，同一非空评价 ID 只计一次。

`max_page_known` 为 `false` 时，平台未给出可用的精确页数，`max_page` 只表示已经确认有评价的最远页码，起码为 1。当前页返回满页时会继续尝试下一页。部分结果例如 `fetched_count: 20` 搭配 `stop_reason: "page_error"`。空结果用空数组和相应终止原因。

```json
{"tb_item_reviews":{"reviews":[{"rate_id":"r1","content":"好评","date":"2026-10-02","user_nick":"示例买家","photos":[],"sku":"蓝色",
 "append_content":"使用方便","append_photos":[],"days_after_confirm":3}],"total":1,"total_fuzzy":"1","current_page":1,
 "max_page":1,"max_page_known":true,"fetched_count":1,"stop_reason":"end"}}
```

## tb_item_qa

最小请求仍为 `{"item_id":"123"}`。设置 `include_all_answers: true` 才展开完整回答。`page` 和 `max_count` 按问题分批，`answer_page` 是可选的回答起始页，默认为 1。`total` 来自起始页，`has_next` 保留最后一次成功分页的提示。平台缺少该提示时，根据总数或满页情况尝试下一页。`stop_reason` 记录问题列表停止原因，取 `limit`、`end`、`empty_page`、`page_error`、`repeated_page` 或 `time_limit`。有问题 ID 的条目按 ID 去重。

`questions[].answer_coverage` 为 `preview`（置顶预览）、`complete`（已覆盖平台所报条数且所需分页已结束）、`partial`（保留已获得的回答）或 `unavailable`（缺少展开所需的目标或本地会话身份）。`answer_count` 缺失时保留置顶条数。每次调用最多展开每题 10 页，每页最多请求 20 条。达到时间预算、页数上限或遇到可重试失败时，`questions[].answer_next_page` 给出下一页。续读时沿用 `page` 和 `max_count`，以问题 ID 作为 `answer_question_id`，以返回的下一页作为 `answer_page`。各次结果可按问题和回答 ID 合并。`answer_next_page: null` 表示本次没有可续读页码。

按 ID 读取详情、评价和问答沿用项目的淘宝买家快照。一次问答的身份来自实际取数会话。切换买家账号后，新调用按最新的 `tb_login` 快照选择会话。

空结果 `{"questions":[],"total":0,"fetched_count":0,"has_next":false,"stop_reason":"empty_page"}`。部分结果可见于 `questions[0].answer_count: 22`、实际 `answers` 有 20 条、`answer_coverage: "partial"`。已完成全部两条回答时 `answers` 有两条，`answer_coverage` 为 `complete`。

```json
{"tb_item_qa":{"questions":[{"question_id":"q1","question":"尺码标准吗？","question_date":"2026-10-02",
 "answers":[{"answer_id":"a1","content":"标准","user_nick":"示例买家","user_logo":"","sku":"蓝色","publish_time":""}],
 "answer_count":1,"answer_coverage":"preview","answer_next_page":null}],"total":1,"fetched_count":1,"has_next":false,"stop_reason":"end"}}
```

## 验收状态

受控 Chrome 页面已验证 MCP 商品页详情和搜索流程、搜索空结果、广告标识未知及敏感 URL 参数过滤。单测覆盖来源不可用、问答部分结果和分页终止。

同一真实买家账号下，天猫样本的当前页与按 ID 结果在商品 ID、标题、价格、类目 ID、店铺、主图、20 张详情图和 12 个 SKU 上一致。另一个未打开的商品按 ID 返回 19 个 SKU，任务工作页已自动清理。又从销量排序结果抽查两件商品，分别返回 3 个和 20 个 SKU。已核对的真实商品页仍缺类目名称、商品页销量文案和主图视频样本。

淘宝「帆布包」当前页默认排序取得 22 条，均有主图。两条经平台广告徽标确认且仅含追踪链接的卡片均有创意图，输出省略了追踪链接。真实页面切换到销量排序并应用 15–40 元区间后，MCP 返回同样的排序和筛选，以及 47 条结果。既有关键词工具 `tb_search` 的第一页另实测返回 48 条，原字段和分页提示通过对账。

真实买家账号返回了 4 条评价，其中有晒图。全量问答实测 5 个问题共返回 27 条回答，耗时约 10 秒。4 个问题覆盖完整，另 1 个问题返回平台所报 9 条中的 8 条并标为 `partial`。受控样例覆盖追评图片、问答补页和主图视频。真实多页回答、追评图和主图视频仍缺代表性样本。


### 买家登录 `tb_login`

默认打开或重用独立的买家 Chrome 配置。可以传入 `expected_account_id` 指定买家昵称，账号一致后才登记为 `tb_login` 快照。

独立配置尚无买家会话时，可以传入 `reuse_local_chrome: true` 和 `expected_account_id`，从本机 Chrome 144+ 已授权连接的唯一淘宝首页接入。工具先核对源标签的买家身份，再把淘宝和天猫会话交给独立配置，并在该配置下重新核验账号后登记。

遇到淘宝验证时会返回 `success: false` 和 `status: "waiting_for_verification"`，保留原标签。用户在原标签完成验证后，以相同参数重试即可继续登记。

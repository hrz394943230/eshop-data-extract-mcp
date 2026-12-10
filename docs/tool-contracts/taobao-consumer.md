# 淘宝／天猫消费者取数

本批扩展商品详情、评价与问答。当前搜索页采集入口已移除，关键词搜索使用 `tb_search`。旧工具保留原输入和 JSON 文本输出。消费者共用的原始字段及输出设置见 [CDP 首批工具契约](cdp-first-batch.md)。下文列出本批变化和验收口径。

## tb_item_detail

最小请求为 `{"item_id":"123"}`。`item_id` 必填，接受 1–32 位数字字符串，不接受 `tab_id`。工具在隔离买家会话中依次请求主详情、描述和 PC 详情接口，不读取已打开商品页或页面缓存；无标签或存在多个商品标签时调用方式相同。

| 新增字段 | 类型与来源 |
| --- | --- |
| `category_name` | 平台详情提供的类目名称，字符串或 `null`。既有 `category_id` 保留。 |
| `shop` | 店铺对象或 `null`。`id` 和 `name` 来自卖家详情中的店铺字段，均为字符串或 `null`。`seller_id` 仍表示卖家 ID。 |
| `sales_text` | 商品详情提供的售卖展示字段，字符串或 `null`。保留平台原值，用于与页面销量文案对账。 |
| `videos` | 商品主媒体中的视频数组。每条含字符串 `url` 和可空字符串 `cover_url`。媒体来自详情接口的商品字段或 `componentsVO.headImageVO`。 |
| `skus[].options` | 规格明细数组，每项含规格名 `name`、规格值 `value` 和可空图片地址 `image`。配合既有逐 SKU 价格文本 `price` 和库存件数 `quantity` 构成价格矩阵。同商品的 PC 详情与主详情接口补齐规格和价格。 |
| `source_status` | `images`、`description`、`sku`、`videos` 记录来源状态。`available` 表示平台提供相应字段，明确给出的空正文或空数组也属此状态。`unavailable` 表示缺失。`partial` 表示平台已给出数据，但有不可使用的媒体地址或缺价规格。CDP 补充接口限流时，相应缺失字段标为 `rate_limited`。接口缺少字段时明确返回来源不可用。 |

商品链接由显式 `item_id` 构造，省略其他 URL 参数。每个详情来源都核对已提供的商品 ID，发现不同商品时返回 `IDENTITY_MISMATCH`。下架返回 `ITEM_NOT_FOUND`。主体接口限流返回 `RATE_LIMITED`，补充接口限流时保留已取得的商品数据。淘宝工具遇到平台人工验证时结束本次调用并返回 `PLATFORM_VERIFICATION`。请在 Chrome 中手动完成验证后重新调用。详情接口先在浏览器内从原生回包选出所需字段，每份结果最多传回本机 200 万个 UTF-16 代码单元，超限返回 `PAGE_RESULT_TOO_LARGE`。媒体地址保留支持的淘宝媒体域和路径，省略查询参数和片段。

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

按 ID 读取详情、评价和问答沿用项目的淘宝买家快照。一次问答的身份来自实际取数会话。切换买家账号后，新调用按最新的 `login` 快照选择会话。

空结果 `{"questions":[],"total":0,"fetched_count":0,"has_next":false,"stop_reason":"empty_page"}`。部分结果可见于 `questions[0].answer_count: 22`、实际 `answers` 有 20 条、`answer_coverage: "partial"`。已完成全部两条回答时 `answers` 有两条，`answer_coverage` 为 `complete`。

```json
{"tb_item_qa":{"questions":[{"question_id":"q1","question":"尺码标准吗？","question_date":"2026-10-02",
 "answers":[{"answer_id":"a1","content":"标准","user_nick":"示例买家","user_logo":"","sku":"蓝色","publish_time":""}],
 "answer_count":1,"answer_coverage":"preview","answer_next_page":null}],"total":1,"fetched_count":1,"has_next":false,"stop_reason":"end"}}
```

## 验收状态

当前接口迁移已通过独立买家 Chrome＋MCP 回归：无商品标签和存在重复商品标签时均可按显式 ID 取数；页面伪造数据不参与结果。主详情、描述与 PC 详情的商品归属、验证中止、补充接口限流保留部分结果，以及 SDK 挂起时的验证取消均已验证。单测另覆盖来源不可用、问答部分结果和分页终止。

当前官网 MCP 商品详情复验返回 12 个 SKU、5 张主图和店铺结构。关键词工具 `tb_search` 曾实测返回 48 条（PC 页面方案，已移除）；现改为官方移动 H5 mtop，实测一页 10 条、总数为万级，待有效买家登录复测字段与分页。已删除的当前页搜索及页面详情回退的历史结果不作为当前接口链路的验收证据。类目名称、销量文案和主图视频仍缺代表性官网样本。

真实买家账号返回了 4 条评价，其中有晒图。全量问答实测 5 个问题共返回 27 条回答，耗时约 10 秒。4 个问题覆盖完整，另 1 个问题返回平台所报 9 条中的 8 条并标为 `partial`。受控样例覆盖追评图片、问答补页和主图视频。真实多页回答、追评图和主图视频仍缺代表性样本。


### 买家登录 `login`

默认打开或重用独立的买家 Chrome 配置。工具从官方页面核验实际买家身份后登记快照，无需填写昵称。

独立配置尚无买家会话时，可以传入 `reuse_local_chrome: true`，从本机 Chrome 144+ 已授权连接的唯一淘宝首页接入。启用复用时每次调用（包括验证后的重试）都会重新核验唯一源标签的当前买家身份，并在该次调用中固定此身份，再把适用的淘宝和天猫会话交给独立配置，并在该配置下重新确认同一账号后登记。存在多个来源淘宝首页时不自动选择。

遇到淘宝验证时会返回 `success: false` 和 `status: "waiting_for_verification"`，保留原标签。用户在原标签完成验证后，以相同参数重试即可继续登记。

# 已移除的当前页工具（历史契约）

以下工具已按用户要求移除，不属于当前 MCP 工具清单。保留字段说明仅供历史迁移参考。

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

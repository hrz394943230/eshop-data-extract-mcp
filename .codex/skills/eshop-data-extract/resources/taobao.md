# 淘宝数据采集

使用消费者身份浏览器，通过 DOM 抓取从淘宝页面提取数据。优先使用配置目录 `~/.eshop-mcp/browser/taobao/`。

## 前置条件

已通过 login 完成淘宝消费者登录。导航到 `https://www.taobao.com` 时顶部导航栏显示用户昵称。

采集时使用当前环境可用的浏览器自动化工具和消费者配置目录 `~/.eshop-mcp/browser/taobao/`。如果当前工具无法指定配置目录，但用户明确要求使用该工具（如 Patchright），可以先打开淘宝首页或目标详情页验证当前浏览器是否已有消费者登录态；详情页顶部出现用户昵称且评价/问大家可访问时，可继续采集。只采集正常页面可见数据；遇到登录页、验证码、滑块、短信验证、异常访问提示或权限限制时停止并提示用户手动处理。

### Patchright / 浮层采集建议

淘宝 PC 详情页经常把完整评价和问大家放在左侧抽屉浮层中。使用 Patchright 时可按以下模式：

1. `browser_navigate` 到 `https://item.taobao.com/item.htm?id={item_id}`
2. 用 snapshot 检查顶部是否有用户昵称，且无验证码/登录页
3. 点击"查看全部评价"打开评价浮层，在浮层内部滚动容器滚动加载更多评论
4. 点击"查看全部问答"打开问大家浮层，逐个点击每个问题下的"查看全部回答"
5. DOM class 可作为动态前缀匹配线索：评论项通常含 `Comment--`，评论滚动容器通常含 `comments--`；问大家问题通常含 `qaItem--`，回答通常含 `answerItem--`
6. 每次点击展开或滚动后，重新获取 DOM/snapshot 再抽取，避免使用已失效的 ref

---

## 商品搜索

### 入参

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| keyword | 是 | - | 搜索关键词 |
| sort | 否 | default | 排序：`default`（综合）/ `sale`（销量）/ `price-asc`（价格升序）/ `price-desc`（价格降序） |
| price_min | 否 | - | 最低价格筛选 |
| price_max | 否 | - | 最高价格筛选 |
| max_count | 否 | 44 | 最大返回数量，上限 100 |

### 步骤

1. 导航到 `https://s.taobao.com/search?q={keyword}`
2. 等待商品列表容器加载完成
3. 如需排序，点击对应的排序标签（"销量" / "价格"）
4. 如需价格筛选，在价格区间输入框填入 price_min 和 price_max，点击"确定"
5. 从当前页面 DOM 提取商品数据
6. 如果已提取数量 < max_count 且有"下一页"按钮或可滚动加载更多：
   - 点击"下一页"或滚动到底部触发加载
   - 等待新内容渲染完成
   - 提取新商品数据
   - 重复直到达到 max_count 或无更多数据

### 提取字段

从每个商品卡片中提取：

| 字段 | 来源 | 示例 |
|------|------|------|
| item_id | 商品链接中的 id 参数 | `123456789` |
| title | 商品标题文本 | "2024新款..." |
| price | 价格数字 | `99.00` |
| sales_text | 销量文本 | `"100+人付款"` |
| shop_name | 店铺名称 | "XX旗舰店" |
| location | 发货地 | "浙江杭州" |
| main_image | 商品主图 src | `https://img.alicdn.com/...` |
| item_url | 商品详情链接 | `https://detail.taobao.com/item.htm?id=...` |

### 输出示例

```json
{
  "keyword": "蓝牙耳机",
  "items": [
    {
      "item_id": "123456789",
      "title": "蓝牙耳机无线...",
      "price": 99.00,
      "sales_text": "100+人付款",
      "shop_name": "XX旗舰店",
      "location": "广东深圳",
      "main_image": "https://img.alicdn.com/...",
      "item_url": "https://detail.taobao.com/item.htm?id=123456789"
    }
  ],
  "fetched_count": 44
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 登录态过期 | 出现"亲，请登录" | 停止，提示执行 login |
| 风控/验证码 | 出现验证码、滑块、短信验证、异常访问提示 | 停止，提示用户手动处理 |
| 搜索无结果 | 显示"没有找到相关宝贝" | 返回空结果 |
| 加载超时 | 10 秒内列表容器未出现 | 刷新页面重试一次 |

---

## 商品详情

### 入参

| 参数 | 必填 | 说明 |
|------|------|------|
| item_id | 是 | 商品 ID |

### 步骤

1. 导航到 `https://detail.taobao.com/item.htm?id={item_id}`
2. 等待详情页主体内容加载完成
3. 提取基本信息区域（标题、价格、SKU、属性）
4. 提取主图列表（图片轮播区所有 img）
5. 在详情描述区域中，提取所有图片 URL——包括 `src`、`data-src`、`data-lazyload-src` 等属性中可直接访问的图片地址
6. 提取商品属性列表

### 稳健提取策略

- `title` 优先从详情页右侧商品标题区域提取；如果 DOM selector 误命中"参数"等导航文本，回退到 `document.title`，去掉 `-淘宝网` 等站点后缀
- `shop_name` 只保留店铺名，清理评分、好评率、发货时效、客服响应等扩展文本
- `price` 优先提取当前促销价/到手价；只保留数字。若页面显示"起"，价格仍按最低展示价返回，并可保留原始文本到 `price_text`
- `sku_text` 从规格选项文本提取，过滤"千人加购"等营销角标
- `attributes` 优先从"参数信息"区域按键值对提取；不要把整段页面文本作为属性

### 提取字段

| 字段 | 示例 |
|------|------|
| title | "蓝牙耳机无线降噪..." |
| price | `99.00` |
| original_price | `199.00`（如有划线价） |
| price_text | `"￥2.01 起"`（如有） |
| main_images | `["https://img.alicdn.com/..."]` |
| sku_text | `["黑色", "白色", "标准版"]` |
| attributes | `{"品牌": "XX", "型号": "YY"}` |
| detail_images | `["https://img.alicdn.com/..."]` |
| shop_name | "XX旗舰店" |

### 输出示例

```json
{
  "item_id": "123456789",
  "title": "蓝牙耳机无线降噪...",
  "price": 99.00,
  "original_price": 199.00,
  "main_images": ["https://img.alicdn.com/..."],
  "sku_text": ["黑色", "白色"],
  "attributes": { "品牌": "XX", "型号": "YY" },
  "detail_images": ["https://img.alicdn.com/..."],
  "shop_name": "XX旗舰店"
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 商品不存在 | 显示"宝贝不存在"或"已下架" | 返回错误信息 |
| 登录态过期 | 跳转到登录页 | 停止，提示执行 login |
| 风控/验证码 | 出现验证码、滑块、短信验证、异常访问提示 | 停止，提示用户手动处理 |
| 页面加载异常 | 价格/标题区域未渲染 | 等待 5 秒后刷新重试 |

---

## 商品评论

### 入参

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| item_id | 是 | - | 商品 ID |
| filter | 否 | all | `all`/`good`/`mid`/`bad`/`image` |
| max_count | 否 | 50 | 最大返回数量，上限 100 |

### 步骤

1. 导航到商品详情页 `https://detail.taobao.com/item.htm?id={item_id}`
2. 滚动到页面中部评论区域，等待评论加载
3. 如有"查看全部评价"，点击后在评价浮层中提取；否则从页面内评论区提取
4. 如需筛选，点击对应标签（"全部评价"/"好评"/"中评"/"差评"/"有图"）
5. 从当前 DOM 提取评论数据
6. 如果已提取数量 < max_count 且有"下一页"或浮层可继续滚动：
   - 点击"下一页"，等待加载完成
   - 或滚动浮层内部评论容器到底部，等待追加渲染
   - 提取新评论数据
   - 重复直到达到 max_count 或无更多数据

### 浮层 DOM 线索

- "查看全部评价"通常会打开抽屉浮层
- 评论项容器 class 常含 `Comment--`
- 评论滚动容器 class 常含 `comments--` 且 `scrollHeight > clientHeight`
- 追评可能以内联文本出现，如 `"1天后追评：..."`，拆分到 `append_content`；无法确定追评日期时 `append_time: null`
- 图片应只保留评论内容区图片，过滤头像、图标、透明占位图等

### 提取字段

每条评论：

| 字段 | 示例 |
|------|------|
| content | "音质不错，续航..." |
| time | "2024-01-15" |
| images | `["https://img.alicdn.com/..."]` |
| sku | "黑色 标准版" |
| append_content | "用了一周..."（追评） |
| append_time | "2024-01-22" |
| user_name | "t***2" |

### 输出示例

```json
{
  "item_id": "123456789",
  "total": 500,
  "total_text": "500",
  "requested_count": 50,
  "reviews": [
    {
      "content": "音质不错，续航很长",
      "time": "2024-01-15",
      "images": ["https://img.alicdn.com/..."],
      "sku": "黑色 标准版",
      "append_content": "用了一周依然很好",
      "append_time": "2024-01-22"
    }
  ],
  "fetched_count": 50
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 商品不存在 | 显示"宝贝不存在" | 返回错误信息 |
| 登录态过期 | 跳转到登录页或出现"亲，请登录" | 停止，提示执行 login |
| 风控/验证码 | 出现验证码、滑块、短信验证、异常访问提示 | 停止，提示用户手动处理 |
| 无评论 | 显示"暂无评价" | 返回空评论列表 |
| 评论区未加载 | 滚动后未出现 | 等待 3 秒后重新滚动 |

---

## 问大家

### 入参

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| item_id | 是 | - | 商品 ID |
| max_count | 否 | 20 | 最大问题数量，上限 50 |

### 步骤

1. 导航到商品详情页 `https://detail.taobao.com/item.htm?id={item_id}`
2. 滚动到页面中下部，找到"问大家"区域
3. 如果区域不存在或显示"该商品暂未开启问大家"，返回空结果
4. 点击"查看全部"进入完整页面（如有该入口）
5. 如果点击后出现问大家浮层，在浮层中提取问题列表数据
6. 对每个问题，逐个点击"查看全部回答"展开回答列表；点击后该按钮通常变为"收起"，用它确认该问题已展开
7. 如果已提取数量 < max_count 且有更多问题：
   - 点击"下一页"或"加载更多"，等待加载
   - 或滚动问大家浮层内部容器到底部，等待追加渲染
   - 继续提取
   - 重复直到达到 max_count 或无更多数据

### 浮层 DOM 线索

- 问大家完整浮层 class 常含 `askAnswerInfoDrawer--`
- 问题项 class 常含 `qaItem--`
- 问题标题 class 常含 `questionTitle--`
- 回答项 class 常含 `answerItem--`
- 回答内容 class 常含 `answerContent--`
- 回答元信息 class 常含 `answerMeta--`
- 多个"查看全部回答"按钮的 ref 会随展开变化；每次展开后重新获取 snapshot/DOM，再继续下一个问题

### 提取字段

每个问题：

| 字段 | 示例 |
|------|------|
| question | "这款续航多久？" |
| time | "2024-01-10" |
| answers | 回答列表（见下） |

每个回答：

| 字段 | 示例 |
|------|------|
| content | "大概能用8小时" |
| time | "2024-01-11" |
| is_seller | `true/false` |
| likes | `12` |

### 输出示例

```json
{
  "item_id": "123456789",
  "total": 20,
  "requested_count": 20,
  "questions": [
    {
      "question": "这款续航多久？",
      "time": "2024-01-10",
      "answers": [
        { "content": "大概能用8小时", "time": "2024-01-11", "is_seller": false, "likes": 12 }
      ]
    }
  ],
  "fetched_count": 20
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 未开启问大家 | 页面无"问大家"区域 | 返回空结果并标注 |
| 商品不存在 | 显示"宝贝不存在" | 返回错误信息 |
| 登录态过期 | 跳转到登录页 | 停止，提示执行 login |
| 风控/验证码 | 出现验证码、滑块、短信验证、异常访问提示 | 停止，提示用户手动处理 |

## 字段标准化

- `price`、`original_price`、`likes`、`total`、`requested_count`、`fetched_count` 等数值字段转为 number；无法解析时返回 `null`，同时可保留 `total_text`、`price_text` 等原始文本字段
- 图片和 URL 补全协议，优先返回 `https://...`
- 列表字段无数据时返回空数组，如 `items: []`、`reviews: []`、`questions: []`
- 可选字段不存在时返回 `null`，不要省略字段
- 用户未要求摘要时返回完整 JSON；如果一次消息过长，按 `detail`、`reviews`、`qa` 分段继续输出完整数据，不要仅返回样例或 sample
- 不输出 cookie、token、localStorage、sessionStorage、完整 HTML 或页面源码

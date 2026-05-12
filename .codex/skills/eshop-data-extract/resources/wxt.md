# 万相台数据采集

使用商家身份浏览器，通过 UI 交互和网络请求拦截从万相台提取数据。浏览器 profile 由自动化 MCP 启动参数或运行环境管理，执行采集时只验证当前会话登录态，不在 skill 中切换 profile。

## 前置条件

- 已通过 login 完成万相台商家登录
- 能正常进入万相台首页，且账号有对应店铺/推广数据权限
- 如页面或请求中存在 csrfId，可记录用于排查会话变化；采集时不要主动构造 API 请求

## 数据获取策略

1. 在浏览器中导航到万相台页面
2. 操作 UI 触发数据请求（选择场景、设置日期范围、翻页等）
3. 通过浏览器的网络请求监控拦截 API 响应，获取结构化 JSON 数据

只处理由当前页面 UI 操作自然触发的请求响应。不要直接调用接口、复用 cookie 构造请求，或尝试绕过页面权限校验。

关键 API 端点：

- **报表概览**：`POST /report/query.json` — 场景汇总
- **计划明细**：`POST /campaign/horizontal/findPage.json` — 计划列表

## 场景配置

通过左侧导航切换场景：

| 场景标识 | UI 名称 | bizCode | 管理页路由 |
|---------|---------|---------|------------|
| onesite | 货品全站推广 | onebpSite | `#!/manage/onesite` |
| search | 关键词推广 | onebpSearch | `#!/manage/search` |
| display | 人群推广 | onebpDisplay | `#!/manage/display` |

万相台首页可能弹出消息中心、营销活动、创建计划等浮层。若点击左侧导航时被浮层拦截，先通过可见的关闭按钮、"立即关闭"或等待倒计时关闭浮层，再继续操作。不要点击创建、下单、优化、采纳等会改变投放状态的按钮。

## 字段业务含义

### 报表指标

| 字段 | 含义 |
|------|------|
| roi | 投产比（成交金额 / 花费） |
| charge | 花费（元） |
| click | 点击量 |
| adPv | 展现量 |
| ctr | 点击率 |
| cvr | 转化率 |
| ecpc | 平均点击花费（元） |
| cartInshopNum | 加购数 |
| alipayInshopAmt | 成交金额（元） |
| alipayInshopNum | 成交笔数 |

### 计划状态

| 状态 | UI 显示 | 说明 |
|------|---------|------|
| start | 正在推广 | 投放中 |
| pause | 暂停推广 | 手动暂停 |
| terminate | 结束推广 | 已终止 |
| wait_pay | 待付款 | 已创建未付款 |

计划接口中可能不直接返回上述字符串状态，而返回 `onlineStatus`、`campaignStatus` 等数字字段。无法确认数字枚举含义时，保留原始状态字段值，不要臆测为 `start` / `pause` 等字符串。

---

## 报表概览

### 入参

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| scene | 否 | onesite | 场景：`onesite` / `search` / `display` |
| start_date | 是 | - | 开始日期 YYYY-MM-DD |
| end_date | 是 | - | 结束日期 YYYY-MM-DD |

### 步骤

1. 导航到 `https://one.alimama.com`
2. 在左侧导航点击对应场景入口
3. 等待页面加载完成，进入报表视图
4. 开启网络请求监控，准备拦截 `/report/query.json` 的响应
5. 设置日期范围：点击日期选择器，输入 start_date 和 end_date
6. 确认日期范围，等待页面刷新数据
7. 从拦截到的 API 响应中提取报表数据
8. 如出现权限页、验证码、二次验证或风控提示，停止并提示用户手动处理

### 拦截响应格式

```json
{
  "data": {
    "list": [
      {
        "roi": "3.5",
        "charge": "1000.00",
        "click": "500",
        "adPv": "10000",
        "ctr": "0.05",
        "cvr": "0.02",
        "ecpc": "2.00",
        "cartInshopNum": "100",
        "alipayInshopAmt": "3500.00",
        "alipayInshopNum": "50"
      }
    ]
  }
}
```

### 输出示例

```json
{
  "scene": "onesite",
  "start_date": "2024-01-01",
  "end_date": "2024-01-31",
  "summary": {
    "roi": 3.5,
    "charge": 1000.00,
    "click": 500,
    "impressions": 10000,
    "ctr": 0.05,
    "cvr": 0.02,
    "cpc": 2.00,
    "cart_count": 100,
    "gmv": 3500.00,
    "order_count": 50
  }
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 登录态过期 | 跳转到登录页 | 停止，提示执行 login |
| 权限不足 | 页面提示无权限或无店铺 | 停止，返回权限错误 |
| 风控/验证码 | 出现验证码、短信验证、异常访问提示 | 停止，提示用户手动处理 |
| 会话变化 | API 返回登录/鉴权错误 | 重新导航首页，确认登录态 |
| 无数据 | 响应 list 为空 | 返回空结果，提示调整日期 |
| 请求未捕获 | 等待 10 秒未拦截到目标请求 | 刷新页面重试 |

---

## 计划明细

### 入参

| 参数 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| scene | 否 | onesite | 场景 |
| start_date | 否 | 今天 | 开始日期 YYYY-MM-DD |
| end_date | 否 | start_date | 结束日期 YYYY-MM-DD |
| status | 否 | ["start"] | 状态筛选；传空数组表示全部状态 |
| max_count | 否 | 100 | 最大返回数量，上限 500 |

### 步骤

1. 导航到 `https://one.alimama.com`
2. 验证已进入万相台首页或目标管理页；如跳转到登录页，停止并提示登录
3. 关闭遮挡页面的弹层（消息中心、营销活动、创建计划面板等）
4. 在左侧导航点击对应场景入口，或导航到场景管理页路由（如 `#!/manage/onesite`）
5. 等待计划列表视图渲染，页面通常显示计划表格和"共 N 项数据"
6. 开启网络请求监控，准备拦截 `/campaign/horizontal/findPage.json` 的响应
   - 如果工具只能列出请求但不能读取响应体，可在页面上下文中临时包装 `fetch` / `XMLHttpRequest`，只捕获当前页面自然触发的目标接口响应
   - 包装拦截器只用于读取响应，不主动构造接口请求，不读取或输出 cookie/token
7. 设置日期范围和状态筛选
8. 从拦截到的 API 响应中提取计划数据
9. 如果已获取数量 < max_count 且有更多数据：
   - 点击"下一页"
   - 等待新数据加载，拦截新的 API 响应
   - 提取并追加新数据
   - 重复直到达到 max_count 或无更多数据

分页通常为每页 40 条；默认 `max_count=100` 时至少需要获取 3 页（offset 0、40、80）才能返回 100 条。优先点击分页页码或"下一页"自然触发请求。

### 拦截响应格式

```json
{
  "data": {
    "list": [
      {
        "campaignId": "12345",
        "campaignName": "商品名_计划名",
        "onlineStatus": 1,
        "adgroupList": [
          {
            "material": {
              "materialId": "67890",
              "title": "商品标题"
            }
          }
        ],
        "reportInfoList": [
          { "roi": "3.5", "charge": "100.00", "click": "50" }
        ]
      }
    ],
    "count": 200
  }
}
```

真实响应为 `data.count + data.list`。指标通常在 `reportInfoList[0]`，部分计划没有 `reportInfoList` 或指标字段，此时对应标准化字段返回 `null`。兼容旧字段时可兜底读取 `rpt`，但不要依赖 `rpt` 一定存在。

### 输出示例

```json
{
  "scene": "onesite",
  "start_date": "2024-01-01",
  "end_date": "2024-01-31",
  "total_count": 200,
  "plans": [
    {
      "campaign_id": "12345",
      "campaign_name": "蓝牙耳机_推广计划1",
      "item_id": "67890",
      "status": 1,
      "spend": 100.00,
      "roi": 3.5,
      "gmv": 350.00,
      "clicks": 50,
      "impressions": 1000,
      "ctr": 0.05,
      "cvr": 0.02,
      "cpc": 2.00,
      "cart_count": 10,
      "order_count": 5
    }
  ],
  "fetched_count": 100
}
```

### 错误处理

| 场景 | 判断 | 处理 |
|------|------|------|
| 登录态过期 | 跳转到登录页 | 停止，提示执行 login |
| 权限不足 | 页面提示无权限或无店铺 | 停止，返回权限错误 |
| 风控/验证码 | 出现验证码、短信验证、异常访问提示 | 停止，提示用户手动处理 |
| 会话变化 | API 返回登录/鉴权错误 | 重新导航首页，确认登录态 |
| 无计划 | 响应 list 为空 | 返回空计划列表 |
| 翻页失败 | 点击下一页后无新请求 | 等待 3 秒后重试 |
| 请求未捕获 | 等待 10 秒未拦截到目标请求 | 刷新页面重试 |

## 字段标准化

- 金额、点击率、转化率、ROI、点击数、展现数等指标转为 number；解析失败返回 `null`
- 计划指标优先从 `reportInfoList[0]` 提取；缺失时可兜底读取 `rpt`；仍缺失则返回 `null`
- 商品 ID 优先从 `adgroupList[0].material.materialId` 提取；缺失时再读取计划级 `itemId` 或 `itemIdList[0]`
- 计划状态无法映射时保留接口原始值，如 `onlineStatus` 或 `campaignStatus`
- 计划列表没有数据时返回 `plans: []`、`fetched_count: 0`
- 不输出 csrfId、cookie、token 或完整请求头

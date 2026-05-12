---
name: eshop-data-extract
description: 电商数据采集技能包。通过浏览器自动化从淘宝（消费者视角）和万相台（商家视角）提取商品搜索、详情、评论、问大家、报表概览、计划明细等数据。当用户要求采集淘宝商品数据、拉取万相台报表、或执行电商数据分析前置采集时使用。
---

# 电商数据采集

通过浏览器自动化从淘宝和万相台提取数据。

## 浏览器环境

使用两种隔离的浏览器配置文件，分别对应不同身份：

| 身份 | 配置目录 | 登录目标 | 用途 |
|------|---------|---------|------|
| 消费者 | `~/.eshop-mcp/browser/taobao/` | login.taobao.com | 淘宝商品搜索、详情、评论、问大家 |
| 商家 | `~/.eshop-mcp/browser/alimama/` | one.alimama.com | 万相台报表和计划数据 |

启动浏览器时必须指定对应的 user data directory，以恢复和保持登录态。不要在同一个浏览器实例中混合使用两种身份。

使用当前运行环境可用的浏览器自动化工具执行导航、点击、输入、滚动、截图、网络监听等操作；不要假设或强制使用某一个具体浏览器实现。若浏览器工具无法复用指定配置目录，先停止并说明限制，不要改用未登录的临时配置目录继续采集。

## 登录态检查

执行任何采集前，先确认登录态是否有效：

- **消费者**：导航到 `https://www.taobao.com`，检查顶部导航栏是否显示用户昵称（而非"亲，请登录"）
- **商家**：导航到 `https://one.alimama.com`，检查是否能正常进入万相台首页而非跳转到登录页

如登录态失效，先执行登录流程（参见 `resources/login.md`）。

## 任务路由

根据用户需求选择对应流程：

| 任务 | 资源文件 | 身份 | 入参 |
|------|---------|------|------|
| 登录 | `resources/login.md` | 消费者/商家 | platform |
| 商品搜索 | `resources/taobao.md` → 搜索 | 消费者 | keyword, sort, price_min, price_max, max_count |
| 商品详情 | `resources/taobao.md` → 详情 | 消费者 | item_id |
| 商品评论 | `resources/taobao.md` → 评论 | 消费者 | item_id, filter, max_count |
| 问大家 | `resources/taobao.md` → 问大家 | 消费者 | item_id, max_count |
| 报表概览 | `resources/wxt.md` → 报表概览 | 商家 | scene, start_date, end_date |
| 计划明细 | `resources/wxt.md` → 计划明细 | 商家 | scene, start_date, end_date, status, max_count |

## 通用原则

- 所有采集操作通过浏览器自动化完成，不使用 API 直连
- 淘宝数据通过 DOM 抓取提取
- 万相台数据通过 UI 交互触发请求，拦截 API 响应获取
- 每个 skill 只返回数据，不负责持久化
- 只采集用户已登录账号有权访问的数据；遇到权限不足、风控、验证码或二次确认时停止并请求用户手动处理
- 不绕过登录、验证码、访问控制、频率限制或平台风控；不要批量高速刷新、并发打开大量页面或构造未由 UI 触发的请求
- 所有任务必须限制采集规模：遵守各资源文件中的 max_count 上限；未提供 max_count 时使用默认值

## 输出规范

- 返回 JSON 可序列化数据，不返回截图、HTML 原文或 cookie/token 等敏感凭据
- 金额、点击率、数量等可标准化字段转为 number；无法可靠解析时返回 `null`
- 列表字段没有数据时返回空数组，不省略字段
- 可选标量字段缺失时返回 `null`
- 保留平台原始文本字段时使用明确字段名，如 `sales_text`
- 错误结果使用 `{ "success": false, "error": { "code": "...", "message": "..." } }`

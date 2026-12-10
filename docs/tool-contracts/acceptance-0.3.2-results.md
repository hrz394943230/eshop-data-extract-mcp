# 0.3.2 淘系验收执行记录（高权限账号版）

> 验收对象：仓库 `develop`（`eshop-mcp@0.3.2`，HEAD `9cd4f78` + 本轮工作区修改）
> 执行日期：2026-12-10
> 执行环境：macOS / Node 24 / 本机 Google Chrome
> 商家账号：高权限商家账号（脱敏；凭据仅保存在本机）
> 买家账号：独立买家账号（脱敏；独立买家 Profile）
> 数据目录：`/tmp/eshop-accept/highperm-20261209`
> 证据目录：`/tmp/eshop-accept/results-local`
> 逐工具台账：[acceptance-0.3.2-ledger.md](acceptance-0.3.2-ledger.md)
> 原则：只记录真实账号、真实浏览器、真实接口证据；**未执行不等于通过**。

## 1. 结论总览

| 阶段 | 结论 | 证据摘要 |
|---|---|---|
| A 启动与工具发现 | ✅ 通过 | `eshop-data-extract MCP server running on stdio`；`tools/list` 227 个；`check:contracts` 227 工具 / 227 契约 / 188 structured + 39 JSON |
| B 登录与隔离 | ✅ 通过（按当前账号权限） | 商家 SSO 隔离 Profile；`sycm`/`wxt`/`dmp`/`taobao_live` 为 `VALID`；`taobao_databank` 为 `PERMISSION_DENIED`（按约定放行）；`taobao_star` 为 `NOT_FOUND`（无角色）；买家独立 Profile 为 `VALID` |
| C0 买家 4 工具 | ✅ 4/4 有数据 | 详情/评论/问大家返回真实商品数据；`tb_search` 移动 H5 mtop，第 1/2 页各 10 条且商品不同，无滑块 |
| C1 生意参谋 34 | ✅ 已执行，17 个风控阻断 | 17 个真实数据；17 个平台 `rgv587` deny，工具 1–3s 返回 `PLATFORM_RISK_CONTROL` |
| C2 万相台 23 | ✅ 23/23 有结论 | 14 个真实数据；9 个空结果或平台 `not_supported` |
| C3 达摩盘 77 | ✅ 已执行（11 个下游缺前置 ID） | 62 个真实数据；3 个空结果；1 个 `PERMISSION_DENIED`；11 个 SPU 下游 `NOT_RUN` |
| C4 数据银行 20 | ✅ 权限不足放行 | 20 个均 `PERMISSION_DENIED`，工具正确传播状态 |
| C5 淘宝星河 15 | ⛔ 未执行 | 当前账号 `NOT_FOUND`/无角色；15 个工具 `NOT_RUN` |
| D 质量门 | ✅ 通过 | `npx tsc --noEmit`、`npm test`（58 文件 / 500 测试）、`npm run build`、`npm run check:contracts`、WXT CDP 集成测试 3/3 |

### 1.1 175 工具状态

| 状态 | 数量 |
|---|---:|
| `VERIFIED_DATA` | 99（含公共 `login`、`check_login_status`） |
| `VERIFIED_EMPTY` | 12 |
| `PERMISSION_DENIED` | 21（数据银行 20 + DMP 1） |
| `RISK_BLOCKED` | 17（SYCM） |
| `NOT_RUN` | 26（星河 15 + DMP SPU 下游 11） |
| `FAILED` | 0 |

> `tools/list` 共 227 个；抖音生态 52 个不在本次范围，淘系范围 175 个（含 2 个公共工具）。

## 2. 登录与隔离

### 2.1 商家端

| 平台 | 状态 | 账号标识 | 结论 |
|---|---|---|---|
| `sycm` | `VALID` | 高权限商家账号（脱敏） | ✅ 主入口 |
| `wxt` | `VALID` | 高权限商家账号（脱敏） | ✅ 官方 SSO |
| `dmp` | `VALID` | 高权限商家账号（脱敏） | ✅ 官方 SSO |
| `taobao_live` | `VALID` | 账号标识已脱敏 | ✅ 身份有效 |
| `taobao_databank` | `PERMISSION_DENIED` | — | ✅ 无报表权限，按约定放行 |
| `taobao_affiliate_merchant` | `PERMISSION_DENIED` | — | 无该身份；本范围无取数工具 |
| `taobao_affiliate_partner` | `PERMISSION_DENIED` | — | 同上 |
| `taobao_star` | `NOT_FOUND` | — | 当前账号无星河角色，15 个工具 `NOT_RUN` |

### 2.2 买家端

| 步骤 | 结果 |
|---|---|
| `login({"platform":"taobao"})` | `success:true`，账号标识已脱敏 |
| `check_login_status({"platform":"taobao"})` | `VALID` |
| 与商家隔离 | 独立 Profile `chrome-taobao-buyer`；商家账号未用于买家搜索 |

## 3. 逐平台结果

### 3.1 买家端（4/4）

| 工具 | 结果 | 证据 |
|---|---|---|
| `tb_search` | ✅ `灯具` 第 1 页 2.33s、第 2 页 2.04s，各 10 条且商品 ID 不同；无滑块 | `tb5-search-p1.json`、`tb5-search-p2.json` |
| `tb_item_detail` | ✅ 真实商品字段 | `tb-detail-transition-1.json` |
| `tb_item_reviews` | ✅ 真实评论 | `tb-reviews-cleanup-1.json` |
| `tb_item_qa` | ✅ 真实问大家 | `tb-qa-cleanup-1.json` |

搜索实现与分页机制：

- 接口：`main.m.taobao.com` / `s.m.taobao.com/h5` 同款 `mtop.relationrecommend.WirelessRecommend.recommend` v2.0（appId `29859`），移动 UA，同源调用。
- 分页：平台翻页要求把上一页商品 ID 放入 `itemIds`、数量放入 `itemS`；仅递增 `page` 会重复第一页。本轮已按平台真实请求实现，并对前序页做 120s 进程内缓存，避免重复请求。
- 滑块：本轮搜索未出现滑块/验证页；平台对高频请求会短时冷却（超时而非滑块），验收按低频执行。

### 3.2 生意参谋（34：17 数据 + 17 风控）

- 17 个真实数据工具包含店铺概览、实时概览、流量来源、市场类目/属性/价格带、竞店监控列表等，字段、日期、账号归属与契约一致。
- 17 个工具被平台数据安全策略拒绝：
  - 响应 `rgv587_flag: "sm"`、`action=deny`；
  - 页面出现 `bixi.alicdn.com/punish/...action=deny` iframe；
  - 拒绝接口包括 `/portal/coreIndex/new/trend/v3.json`、`/cc/item/view/top.json`、`/flow/new/live/guide/trend/overview.json` 等；
  - 工具在 1–3s 内返回 `PLATFORM_RISK_CONTROL`，不再出现旧的 17–19s `PAGE_READ_FAILED`。
- 连续 3 次 `sycm_get_shop_daily_trend`：1091ms、2444ms、2494ms，均为风控响应。
- 2026-12-10 补充低频对照：同一高权限会话中，`sycm_get_shop_realtime_overview` 1716ms 返回真实数据；随后 `sycm_get_shop_daily_trend` 1388ms 被 `PLATFORM_RISK_CONTROL` 阻断。两者共用同一登录态，排除登录失效、权限不足和全平台不可用；平台未公开具体触发规则，不能推定唯一原因。
- 结论：这是平台账号/环境策略，不是工具超时缺陷；未绕过验证。

### 3.3 万相台（23：14 数据 + 9 空/不支持）

本轮修复：

- 未传 `scene` 时从计划推断场景（`campaignDetail` 跨场景探测），不再硬编码 `search/display`。
- 非搜索计划的搜索专属工具返回业务空结果，而不是 `not_found`。
- 4 个创意工具支持场景推断或返回 `not_supported`。

高权限账号真实样例：

- 搜索计划 `85634488496`、单元 `85522731295`；
- 展示计划 `85634500429`：spend `587.92`、ROI `2.51495`、GMV `1478.59`；
- 素材报表真实 ID：`207972361224`、`204549915602`、`207366497557`；
- 素材内容、兴趣词用真实素材 ID 复测均为空；个性化创意摘要为平台 `not_supported`。

### 3.4 达摩盘（77：62 数据 + 3 空 + 1 权限 + 11 未执行）

本轮修复：

- `traffic_chart` 驼峰键归一化；
- 商品列表/类目投影，去除 HTML 与无关平台字段；
- 用户画像嵌套树保留业务字段并过滤敏感键。

空结果：

- `dmp_list_new_product_growth_insights`：`status=empty`；
- `dmp_insight_list_peer_transfers`：`rows=[]`；
- `dmp_list_shop_spus`：`total_count=0`。

未执行：11 个 SPU 下游（`dmp_compare_spu_audience_profiles`、7 个 `dmp_get_spu_*`、`dmp_list_spu_items`、`dmp_list_spu_peer_asset_transfers`）——店铺无 SPU 数据，缺前置 ID。

权限：`dmp_boom_compare_key_metrics` 返回 `PERMISSION_DENIED`，按约定放行。

### 3.5 数据银行（20：全部权限不足）

20 个工具均返回 `PERMISSION_DENIED`，工具正确传播错误码；按用户约定计入通过。

### 3.6 淘宝星河（15：未执行）

当前账号 `check_login_status` 为 `NOT_FOUND`，无星河角色，`taobao_star_list_orders` 无法取得订单 ID；15 个工具全部记 `NOT_RUN`，不伪造通过。

## 4. 质量门

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | ✅ |
| `npm test` | ✅ 58 个测试文件 / 500 个测试 |
| `npm run build` | ✅ |
| `npm run check:contracts` | ✅ 227 工具 / 227 契约 / 188 structured + 39 JSON |
| `npx vitest run src/cookie/wxt-cdp.integration.test.ts` | ✅ 3/3（报表用例 154.2s，工作页用例 1.1s） |
| `git diff --check` | ✅（提交前复核） |

## 5. 不计入通过的项

- `RISK_BLOCKED` 17：SYCM 平台 deny，未绕过。
- `NOT_RUN` 26：星河 15、DMP SPU 下游 11。
- `PERMISSION_DENIED` 21：数据银行 20 + DMP 1；按约定放行，但状态必须正确传播。

## 6. 清理记录

- 已停止验收 harness/MCP 子进程，以及 4 个 MCP 托管的验收/测试 Chrome 实例；未影响用户普通 Chrome 或 Playwright MCP Chrome。
- 已将 4 个登录 Profile 的 `SingletonLock`/`SingletonSocket`/`SingletonCookie` 隔离至 `/tmp/eshop-accept/stale-locks-final-20261210-123231`。
- **保留**有效登录 Profile：`/tmp/eshop-accept/highperm-20261209/chrome-merchant`、`chrome-taobao-buyer`、`~/.eshop-mcp/chrome-merchant`、`~/.eshop-mcp/chrome-taobao-buyer`。
- 保留 `/tmp/eshop-accept/results-local` 验收证据；未删除登录 Profile 的 Cookie、Local State 或 Session Storage。
- 仓库、文档与日志不写入账号密码、Cookie、Token 或浏览器存储内容。

## 7. 最终判定

- 代码质量门全部通过；175 个淘系工具均有明确状态，不存在“未执行却记为通过”。
- 买家 4 个工具全部真实通过；搜索滑块问题在本轮低频复测中未复现，分页已按平台真实机制修复。
- 商家侧除平台风控（SYCM 17）与权限/角色限制（数据银行 20、部分联盟身份、星河 15）外，可执行工具均返回真实数据或经核验的空结果。
- `FAILED` 为 0；剩余 `RISK_BLOCKED`/`NOT_RUN`/`PERMISSION_DENIED` 均为平台或账号边界，未用绕过手段“转绿”。

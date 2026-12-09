# 0.3.2 验收问题与修改清单

> 验收对象：`eshop-mcp@0.3.2`
> 对照环境：同一批已登录 Cookie + 真实 Chrome 页面/接口
> 判定口径：按用户确认，**登录隔离通过；SSO 8 平台中 7 个 `VALID`；数据银行 `PERMISSION_DENIED` 属于通过**。
> 本清单只记录问题与修改建议，代码修改按优先级另行实施。

## 1. 结论口径修订

| 项 | 原记录 | 修订后 |
|---|---|---|
| B3 商家 SSO 逐平台核验 | ⚠️ 7/8 `VALID` | ✅ **通过**：7 个平台 `VALID`；`taobao_databank` 为 `PERMISSION_DENIED`，按约定计入通过 |
| C4 数据银行 | 🟡 认证受限 | ✅ **认证/权限通过**：账号无报表权限属于平台授权结果，不计失败；仅错误分类需修 |
| 买家与商家隔离 | 未发现串用 | ✅ 通过：独立 Chrome profile、独立 Cookie/会话存储 |

## 2. 问题总表

| ID | 严重度 | 模块 | 问题 | 浏览器对照 | 判定 | 建议修改 | 状态 |
|---|---|---|---|---|---|---|---|
| ISS-01 | P0 | `tb_search` | 搜索触发滑块/风控，工具最终报 `NETWORK`（`lib.mtop 请求超时: mtop.relationrecommend.WirelessRecommend.recommend`） | 买家 Chrome 打开 `https://s.taobao.com/search?q=滤芯`：标题正常、**98万+结果、42 个商品链接、无验证码**；页面自身调用同一 mtop 接口耗时 67–894ms | **代码缺陷/请求上下文错误**，实测有两层原因：①在 `www.taobao.com` worker tab 直接调搜索 mtop，脱离 `s.taobao.com` 搜索页上下文；②只把登录 Cookie 注入隔离上下文，缺少 Profile 默认上下文的 `x5sec` 等设备风控 Cookie，推荐接口直接返回 `_____tmd_____/punish?x5secdata=...` | 搜索改为在 `s.taobao.com/search` 页面上下文执行，并使用买家 Profile 默认上下文（完整 Cookie），临时页用完即关；页面内独立核验账号身份；识别 punish iframe 返回 `PLATFORM_RISK_CONTROL` | ✅ 已修复（2026-12-09 复测） |
| ISS-02 | P0 | `sycm_*` 页面型 14 个 | 固定约 18s 后 `PAGE_READ_FAILED` | 同一商家 Cookie 注入 Chrome 后：`/portal/home.htm` 显示 `kissair旗舰店`；`/flow/new/guide/trend/overview.json` 返回 `code:0`（uv/payAmt）；`/bda/tradinganaly/overview/get_summary.json` 返回 `payAmt=423843.44`；`/oneauth/api/commDateByLocation.json` 返回 `updateDay=2026-12-08`。MCP 请求期间页面出现 `bixi.alicdn.com/punish/...action=deny...` 风控 iframe | **代码缺陷 + 风控分类缺失**：不是无数据，是页面请求被平台 punish/deny，工具未识别 | 已增加 deny/punish 识别与请求中 iframe 变更监测，命中后立即中止并返回 `PLATFORM_RISK_CONTROL` | ✅ 已修复（1.47s 复测） |
| ISS-03 | P1 | `dmp_get_leaf_category_audience_profile` | 两次复测均约 1.7s `PAGE_READ_FAILED` | 浏览器同 Cookie 实测：`/portrait/channel?type=1` 返回 `ok:true`；`/portrait/crowd` 返回 `ok:true`；`/portrait/coverage` 返回 `coverage:29044, showChart:true` | **代码缺陷**：真实 `portrait/crowd` 返回嵌套 `selectTagOptionSet` 且没有顶层 crowd id；旧逻辑强制要求 crowd id | 嵌套结构时允许无 `crowdId` 继续读取 `tag/list`；补叶子类目画像回归 | ✅ 已修复（29044，6 标签） |
| ISS-04 | P1 | `dmp_insight_get_traffic_chart` | 首次返回 `-32602`，原因是 `metrics[].key` 出现中文 `免费/付费`，违反输出 schema `^[a-z][a-z0-9_]{0,63}$`；复测恢复正常 | 平台返回本身合法，中文仅为展示名 | **输出契约缺陷（间歇）**：展示名被误当稳定 key | 当前代码已按 schema 过滤非法 key，只保留合法稳定键；新增中文 key 浏览器回归 | ✅ 已核实（无 `-32602`） |
| ISS-05 | P1 | `taobao_databank_*` | `login` 返回 `PERMISSION_DENIED`，随后 `check_login_status` 为 `NOT_FOUND`，20 个工具返回 `SESSION_REQUIRED` | 按用户口径，账号无数据银行报表权限属于通过 | **权限状态传播缺陷（非登录失败）**：权限结果未持久化，状态被误报为未登录 | 持久化无凭据的 `PERMISSION_DENIED` 平台状态；`check_login_status` 与工具错误码保持 `PERMISSION_DENIED`；成功捕获会话后清除 | ✅ 已修复 |
| ISS-06 | P1 | `taobao_affiliate_merchant` | 首次验收 `VALID`；重启 harness 后 `check_login_status` 变为 `EXPIRED`（`AUTH_EXPIRED`） | 同一 Cookie 注入 Chrome：跳转 `portal/v2/dashboard.htm`，显示 `kissair旗舰店(415650016)`；`/cps/shopkeeper/loginMessage.json` 返回 `info.ok:true`、`shopKeeperId:415650016` | **会话恢复/状态判断缺陷候选**：Cookie 在浏览器有效，MCP 重启后判失效 | 重启后的新 harness 复测 | ✅ 已闭环（1.08s `VALID`，不可复现） |
| ISS-07 | P2 | `sycm_*` 竞店监控 6 个 | `IDENTITY_MISMATCH` | 商家 Chrome 直接请求监控竞店接口 HTTP 200、`code:0`、返回 9 家竞店；每行 `shopId` 是竞店自身 ID（示例 `115556725`），不是当前店铺 ID | **代码缺陷**：监控列表行被错误套用当前店铺 `shopId` 校验 | 监控列表行忽略竞店自身 `shopId`，保留 `storeId`、页面账号/店铺指纹及输出过滤；补真实字段回归 | ✅ 已修复（列表/绩效真实通过） |
| ISS-08 | P2 | `dmp_boom_compare_key_metrics` | `PERMISSION_DENIED` | 浏览器同参数请求 `dmp.advgateway.../dataset/report/query.json`（dataset 156）返回 `info.ok:false`、`message:"当前数据集未向商家开放"` | **平台/账号限制，通过** | 无需改业务逻辑；可在错误信息中保留平台原文，便于用户理解 | 已确认非缺陷 |
| ISS-09 | P2 | `dmp_list_shop_spus` + 11 个 SPU 下游 | `total_count=0`，下游无 `spu_id` 未执行 | 本地真实 MCP 复测：`status=empty, total_count=0, rows=[]`，899ms | **无数据，通过** | 无需修改；记录为“无 SPU 数据，下游不执行” | ✅ 已补证 |
| ISS-10 | P2 | `taobao_star_list_orders` + 14 个下游 | `total_count=0`，`member_type=1/2` 报 `REPORT_FILTER_INVALID` | 浏览器打开星河订单页：显示 `KISSAIR / ID:415650016`，`暂无查询数据`、`共 0 项数据` | **无数据，通过** | 无需修改；可补充 `member_type` 合法值文档 | 已确认非缺陷 |
| ISS-11 | P2 | `wxt_get_keyword_hourly_report` | 搜索计划 `85770866171` / adgroup `85711818990` 关键词列表为空，无 `keyword_id` 未执行 | 扫描 search campaign 找到可用组合：campaign `84240343733` / adgroup `84240355742` / keyword `2373788678104` | **原计划无关键词，非代码缺陷** | 按有数据计划复测小时报表 | ✅ 已补证（3.3s，7 个小时行） |
| ISS-12 | P3 | `sycm_*` 页面读取超时 | 14 个页面型接口统一约 18s 超时 | 同 ISS-02 | 与 ISS-02 合并处理；主要症状是未识别 punish/deny | 已随 ISS-02 让 deny 立即中止；阶段耗时诊断未新增 | ✅ 主症状已消除 |

## 3. 修改优先级

### P0（先修，直接影响可用性）
1. **ISS-01 `tb_search`**：✅ 已修复。改为 `s.taobao.com/search` 临时页 + 买家 Profile 默认上下文执行；复测 2 条搜索（含第 2 页/销量排序）均 2.7–3.4s 返回 48 条/页，随后详情接口正常，无残留标签页/锁。
2. **ISS-02 `sycm` 页面型接口**：✅ 已修复。识别 punish/deny 风控页并返回 `PLATFORM_RISK_CONTROL`；真实复测 1.47s 中止，不再固定约 18s `PAGE_READ_FAILED`。

### P1（契约/状态正确性）
3. **ISS-03 达摩盘画像链路**：✅ 已修复。真实接口覆盖量 `29044`，返回 6 个叶子类目画像标签。
4. **ISS-04 `traffic_chart` key 归一化**：✅ 已核实。真实返回 `freeIpv/paidIpv`，中文仅作 `name`，`skipped_metrics=0`。
5. **ISS-05 数据银行权限状态传播**：✅ 已修复。`PERMISSION_DENIED` 不再降级为 `SESSION_REQUIRED`。
6. **ISS-06 淘宝客商家重启后 EXPIRED**：✅ 重启后真实复测 `VALID`，不可复现。

### P2/P3（补证或文档）
7. 竞店监控：✅ 修复真实 `shopId` 误判；列表 9 家、绩效 9 行真实通过。SPU 与万相台关键词已补证为无数据/换计划可执行。星河/打爆/数据银行权限已确认非代码缺陷。
8. 补充各失败路径的错误码文档与回归用例。

## 4. 浏览器对照证据索引

| 模块 | 证据 |
|---|---|
| `tb_search` | 买家 Chrome `s.taobao.com/search?q=滤芯`：98万+结果、42 个商品链接、无验证码；页面 mtop 请求 67–894ms |
| `tb_search` 修复复测 | 同一 URL 三组 CDP 对照：默认上下文 ✅ 无 punish；注入旧 Cookie 的隔离上下文 ❌ mtop 返回 `_____tmd_____/punish?x5secdata=...`；headless + 默认上下文 ✅ 无 punish。工具复测：`滤芯` 3.4s/48 条、`空气净化器滤芯` 第 2 页销量排序 2.7s/48 条，`tb_item_detail` 紧随其后 2.5s 成功 |
| `sycm` | 商家 Chrome 注入 sycm Cookie：首页显示 `kissair旗舰店`；趋势/交易/日期接口 `code:0`；MCP 请求期间出现 `bixi.alicdn.com/punish/...action=deny` |
| `sycm` 修复复测 | 命中 deny/punish 后 1.47s 返回 `PLATFORM_RISK_CONTROL`；竞店监控接口 HTTP 200、9 家竞店，列表工具 1.37s/9 行、绩效工具 2.16s/`total=9` |
| `dmp` 画像 | 浏览器 `channel/crowd/coverage` 全部 `ok:true`，覆盖量 29044 |
| `dmp` 画像修复复测 | 2.14s，`coverage=29044`、`chart_available=true`、6 个标签；`traffic_chart` 1.80s，`freeIpv/paidIpv`，`skipped_metrics=0` |
| `dmp` 打爆对比 | 浏览器 dataset 156 返回“当前数据集未向商家开放” |
| `dmp` SPU | 真实 MCP `dmp_list_shop_spus` 899ms：`status=empty`、`total_count=0` |
| `taobao_star` | 浏览器订单页显示 `KISSAAIR / 415650016`、`共 0 项数据` |
| `taobao_affiliate_merchant` | 浏览器 dashboard 显示 `kissair旗舰店(415650016)`，`loginMessage.json` `ok:true` |
| 万相台小时报表 | campaign `84240343733` / adgroup `84240355742` / keyword `2373788678104`：3.32s，7 个小时行 |

## 5. 清理记录

- 停止验收 harness、MCP 子进程与独立 Chrome 实例。
- 残留锁文件以 `mv` 移入 `/tmp/eshop-accept/stale-locks-final-20261209-190830` 隔离；保留 `~/.eshop-mcp/chrome-merchant`、`~/.eshop-mcp/chrome-taobao-buyer` 的有效登录 Profile。
- 单测污染的 `~/.eshop-mcp/cookie-status/dmp.json` 已移入 `/tmp/eshop-accept/quarantine/dmp-status-leak.json`，相关测试已改为 mock，复测不再写真实目录。
- 临时脚本与结果保留在 `/tmp/eshop-accept`，不进入仓库；仓库内不写入任何 Cookie/凭据。

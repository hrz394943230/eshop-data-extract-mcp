# 0.3.2 验收问题与修改清单

> 验收对象：`eshop-mcp@0.3.2`
> 对照环境：同一批已登录 Cookie + 真实 Chrome 页面/接口
> 判定口径：按用户确认，**登录隔离通过；权限拒绝属于账号边界，不伪造取数通过**。
> 本清单只记录问题与修改建议，代码修改按优先级另行实施。
>
> **时效说明（2026-12-10）**：本文已按高权限账号最终复测更新；历史首轮数据仅作为问题发现证据保留。当前逐工具结论以 `acceptance-0.3.2-ledger.md` 为准。

## 1. 结论口径修订

| 项 | 原记录 | 修订后 |
|---|---|---|
| B3 商家 SSO 逐平台核验 | ⚠️ 首轮 7/8 `VALID` | ✅ `sycm`/`wxt`/`dmp`/`taobao_live` 为 `VALID`；数据银行与联盟身份为 `PERMISSION_DENIED`；星河为 `NOT_FOUND`（无角色） |
| C4 数据银行 | 🟡 认证受限 | ✅ **权限状态通过**：20/20 工具正确返回 `PERMISSION_DENIED`，按约定放行 |
| 买家与商家隔离 | 未发现串用 | ✅ 通过：独立 Chrome profile、独立 Cookie/会话存储 |

## 2. 问题总表

| ID | 严重度 | 模块 | 问题 | 浏览器对照 | 判定 | 建议修改 | 状态 |
|---|---|---|---|---|---|---|---|
| ISS-01 | P0 | `tb_search` | PC 搜索页触发滑块；工具曾在 worker tab 直调 mtop 报 `NETWORK`（`mtop.relationrecommend.WirelessRecommend.recommend`）；只递增 `page` 会重复第一页 | 买家 Chrome 的 PC 搜索页会要求手动滑块；官方移动 H5 同源接口无滑块，返回 10 条/页；平台真实分页要求携带上一页商品 ID | **代码缺陷/请求上下文与分页机制错误**：①脱离真实搜索页/默认上下文；②缺设备风控 Cookie；③未实现 `itemIds`/`itemS` 页链；④关闭 target 异步生效导致偶发 500 | **已改为官方移动 H5 接口**（`s.m.taobao.com/h5` + mtop v2.0，appId `29859`，移动 UA），实现 120s 页链缓存，target 关闭后立即置空 | ✅ 已完成低频真实复测：第 1/2 页各 10 条且商品不同，无滑块 |
| ISS-02 | P0 | `sycm_*` 接口 17 个 | 固定约 18s 后 `PAGE_READ_FAILED`；未识别平台 deny/punish | 高权限账号请求返回 `rgv587_flag: "sm"`、`action=deny`；页面出现 `bixi.alicdn.com/punish/...action=deny` iframe；同账号部分接口仍返回真实数据 | **代码缺陷 + 风控分类缺失**：不是无数据，是平台数据安全策略拒绝 | 已增加 deny/punish 识别与请求中 iframe 变更监测，命中后立即中止并返回 `PLATFORM_RISK_CONTROL` | ✅ 已完成：连续 3 次 1091/2444/2494ms；34 个工具 = 17 数据 + 17 风控 |
| ISS-03 | P1 | `dmp_get_leaf_category_audience_profile` | 两次复测均约 1.7s `PAGE_READ_FAILED` | 浏览器同 Cookie 实测：`/portrait/channel?type=1` 返回 `ok:true`；`/portrait/crowd` 返回 `ok:true`；`/portrait/coverage` 返回 `coverage:29044, showChart:true` | **代码缺陷**：真实 `portrait/crowd` 返回嵌套 `selectTagOptionSet` 且没有顶层 crowd id；旧逻辑强制要求 crowd id | 嵌套结构时允许无 `crowdId` 继续读取 `tag/list`；补叶子类目画像回归 | ✅ 已修复（29044，6 标签） |
| ISS-04 | P1 | `dmp_insight_get_traffic_chart` | 首次返回 `-32602`，原因是 `metrics[].key` 出现中文 `免费/付费`，违反输出 schema `^[a-z][a-z0-9_]{0,63}$`；复测恢复正常 | 平台返回本身合法，中文仅为展示名 | **输出契约缺陷（间歇）**：展示名被误当稳定 key | 当前代码已按 schema 过滤非法 key，只保留合法稳定键；新增中文 key 浏览器回归 | ✅ 已核实（无 `-32602`） |
| ISS-05 | P1 | `taobao_databank_*` | `login` 返回 `PERMISSION_DENIED`，随后 `check_login_status` 曾降级为 `NOT_FOUND`，20 个工具返回 `SESSION_REQUIRED` | 高权限账号仍无数据银行报表权限；20 个工具均返回平台权限拒绝 | **权限状态传播缺陷（非登录失败）**：权限结果未持久化，状态被误报为未登录 | 持久化无凭据的 `PERMISSION_DENIED` 平台状态；`check_login_status` 与工具错误码保持 `PERMISSION_DENIED`；成功捕获会话后清除 | ✅ 已修复并完成 20/20 真实调用 |
| ISS-06 | P1 | `taobao_affiliate_merchant` / `partner` | 首轮出现身份恢复后 `EXPIRED` 的候选问题；当前高权限账号两个联盟身份均为权限拒绝 | 浏览器身份接口与 MCP 最终状态均未发现取数错误；本范围无联盟取数工具 | **会话恢复问题不可复现；当前是账号身份权限边界** | 保留重启复测；仅身份核验，不伪造联盟取数 | ✅ 已闭环：商家端重启后 `VALID`；最终两联盟 `PERMISSION_DENIED` |
| ISS-07 | P2 | `sycm_*` 竞店监控 6 个 | `IDENTITY_MISMATCH` | 商家 Chrome 直接请求监控竞店接口 HTTP 200、`code:0`、返回 9 家竞店；每行 `shopId` 是竞店自身 ID（示例 `115556725`），不是当前店铺 ID | **代码缺陷**：监控列表行被错误套用当前店铺 `shopId` 校验 | 监控列表行忽略竞店自身 `shopId`，保留 `storeId`、页面账号/店铺指纹及输出过滤；补真实字段回归 | ✅ 已修复（列表/绩效真实通过） |
| ISS-08 | P2 | `dmp_boom_compare_key_metrics` | `PERMISSION_DENIED` | 浏览器同参数请求 `dmp.advgateway.../dataset/report/query.json`（dataset 156）返回 `info.ok:false`、`message:"当前数据集未向商家开放"` | **平台/账号限制，通过** | 无需改业务逻辑；可在错误信息中保留平台原文，便于用户理解 | 已确认非缺陷 |
| ISS-09 | P2 | `dmp_list_shop_spus` + 11 个 SPU 下游 | `total_count=0`，下游无 `spu_id` 未执行 | 真实 MCP 复测：`status=empty, total_count=0, rows=[]`，899ms；浏览器核验账号下无 SPU 数据 | **无数据，通过；下游未执行** | 无需修改；11 个下游记 `NOT_RUN`，不得折算通过 | ✅ 已补证 |
| ISS-10 | P2 | `taobao_star_*`（15） | 首轮订单为空；当前高权限账号 `check_login_status=NOT_FOUND`，无星河角色 | 浏览器无可用星河角色/订单前置数据 | **账号角色边界；未执行** | 15 个工具记 `NOT_RUN`；有角色后再从订单列表逐层复测 | ⛔ `NOT_RUN`，不计通过 |
| ISS-11 | P2 | `wxt_get_keyword_hourly_report` | 搜索计划 `85770866171` / adgroup `85711818990` 关键词列表为空，无 `keyword_id` 未执行 | 扫描 search campaign 找到可用组合：campaign `84240343733` / adgroup `84240355742` / keyword `2373788678104` | **原计划无关键词，非代码缺陷** | 按有数据计划复测小时报表 | ✅ 已补证（3.3s，7 个小时行） |
| ISS-12 | P3 | `sycm_*` 页面读取超时 | 14 个页面型接口统一约 18s 超时 | 同 ISS-02 | 与 ISS-02 合并处理；主要症状是未识别 punish/deny | 已随 ISS-02 让 deny 立即中止；阶段耗时诊断未新增 | ✅ 主症状已消除 |
| ISS-13 | P1 | `wxt_*`（23） | 未传 `scene` 时硬编码 `search`/`display`，`onesite` 计划会被查错场景；非搜索计划误走搜索专属接口 | 同一计划用 `campaignDetail` 跨场景探测可确认真实 `bizCode`；非搜索计划搜索专属数据为空 | **代码缺陷：场景默认值错误** | 新增 `wxt-scene-resolve.ts` 跨场景推断；非搜索计划返回业务空结果；创意工具支持推断或 `not_supported` | ✅ 已修复：23/23 有结论（14 数据 + 9 空/不支持） |
| ISS-14 | P1 | 搜索分页 / 浏览器 target | 第 2 页重复第一页；target 关闭后异步生效，偶发 `Unexpected server response: 500` | 平台请求第 N 页必须带上一页商品 `itemIds` 与 `itemS`；仅递增 `page` 无效 | **代码缺陷：分页协议与会话清理时序** | 实现页链缓存并在 `page>1` 时自动补前序页；关闭 target 后立即置空活动 target | ✅ 已修复并用第 1/2 页真实结果验证 |
| ISS-15 | P2 | `wxt_get_creative_material_content` / `interest_words` | 真实素材 ID 复测无内容/无兴趣词 | 素材报表返回真实 ID；内容与兴趣词接口业务列表为空 | **无数据，非代码缺陷** | 记录 `VERIFIED_EMPTY`；不伪造内容 | ✅ 已补证 |

## 3. 修改优先级

### P0（先修，直接影响可用性）
1. **ISS-01 `tb_search`**：✅ 已完成。改用官方移动 H5 接口并实现 `itemIds`/`itemS` 页链；买家低频复测第 1/2 页各 10 条、商品不同、无滑块。
2. **ISS-02 `sycm` 风控识别**：✅ 已完成。识别 punish/deny 风控页并返回 `PLATFORM_RISK_CONTROL`；连续 3 次 1091/2444/2494ms，不再固定约 18s。

### P1（契约/状态正确性）
3. **ISS-03 达摩盘画像链路**：✅ 已修复。真实接口覆盖量 `29044`，返回 6 个叶子类目画像标签。
4. **ISS-04 `traffic_chart` key 归一化**：✅ 已修复（2026-12-10）。真实接口返回驼峰键 `freeIpv/paidIpv`，违反输出 schema `^[a-z][a-z0-9_]{0,63}$`，导致 `-32602`。现统一归一化为 `free_ipv/paid_ipv`（趋势行同规则），新增 `src/tools/dmp-traffic-chart.test.ts` 回归。首轮“`freeIpv/paidIpv` 通过”的结论作废。
5. **ISS-05 数据银行权限状态传播**：✅ 已修复。`PERMISSION_DENIED` 不再降级为 `SESSION_REQUIRED`。
6. **ISS-06 淘宝客商家重启后 EXPIRED**：✅ 重启后真实复测 `VALID`，不可复现。
7. **ISS-13 万相台场景推断**：✅ 已修复并通过真实计划复测。
8. **ISS-14 搜索分页与 target 清理**：✅ 已修复并通过第 1/2 页低频复测。

### P2/P3（补证或文档）
9. 竞店监控：✅ 修复真实 `shopId` 误判；列表 9 家、绩效 9 行真实通过。SPU 与万相台关键词已补证为无数据/换计划可执行。星河/打爆/数据银行权限已确认非代码缺陷。
10. 补充各失败路径的错误码文档与回归用例。

## 4. 浏览器对照证据索引

| 模块 | 证据 |
|---|---|
| `tb_search` | 买家 Chrome `s.taobao.com/search?q=滤芯`：98万+结果、42 个商品链接、无验证码；页面 mtop 请求 67–894ms |
| `tb_search` 最终复测 | 买家 `灯具`：第 1 页 2.33s/10 条、第 2 页 2.04s/10 条且商品 ID 不同；无滑块。证据：`tb5-search-p1.json`、`tb5-search-p2.json` |
| `sycm` | 高权限账号：部分接口返回真实店铺数据；17 个接口响应 `rgv587_flag:sm`、`action=deny`，页面出现 `bixi.alicdn.com/punish/...action=deny` iframe |
| `sycm` 修复复测 | 命中 deny/punish 后 1091/2444/2494ms 返回 `PLATFORM_RISK_CONTROL`；竞店监控接口 HTTP 200、9 家竞店，列表/绩效真实通过 |
| `dmp` 画像 | 浏览器 `channel/crowd/coverage` 全部 `ok:true`，覆盖量 29044 |
| `dmp` 画像修复复测 | 2.14s，`coverage=29044`、`chart_available=true`、6 个标签；`traffic_chart` 首轮 1.80s 的 `freeIpv/paidIpv` 键后续被 schema 拒绝，已改为 `free_ipv/paid_ipv` 并用单测覆盖 |
| `dmp` 打爆对比 | 浏览器 dataset 156 返回“当前数据集未向商家开放” |
| `dmp` SPU | 真实 MCP `dmp_list_shop_spus` 899ms：`status=empty`、`total_count=0` |
| `taobao_star` | 浏览器订单页显示 `KISSAAIR / 415650016`、`共 0 项数据` |
| `taobao_star` 最终状态 | 当前高权限账号无星河角色，`check_login_status=NOT_FOUND`；15 个工具 `NOT_RUN` |
| 万相台场景/素材 | 未传 `scene` 的计划经 `campaignDetail` 推断成功；14 个数据工具 + 9 个空/不支持结论；真实素材 ID 内容/兴趣词为空 |
| 万相台小时报表 | campaign `84240343733` / adgroup `84240355742` / keyword `2373788678104`：3.32s，7 个小时行 |

## 5. 清理记录

- 最终清理已停止验收 harness/MCP 子进程与 4 个 MCP 托管 Chrome 实例；未影响用户普通 Chrome 或 Playwright MCP Chrome。
- 4 个登录 Profile 的 `SingletonLock`/`SingletonSocket`/`SingletonCookie` 已移入 `/tmp/eshop-accept/stale-locks-final-20261210-123231` 隔离；未删除 Cookie、Local State 或 Session Storage。
- 最终验收仅保留有效登录 Profile（`/tmp/eshop-accept/highperm-20261209/chrome-merchant`、`chrome-taobao-buyer` 与 `~/.eshop-mcp/` 下同名 Profile）；停止验收 harness、探针页、测试 Chrome 与残留锁。
- 单测污染的 `~/.eshop-mcp/cookie-status/dmp.json` 已移入 `/tmp/eshop-accept/quarantine/dmp-status-leak.json`，相关测试已改为 mock，复测不再写真实目录。
- 临时脚本与结果保留在 `/tmp/eshop-accept`，不进入仓库；仓库内不写入任何 Cookie/凭据。

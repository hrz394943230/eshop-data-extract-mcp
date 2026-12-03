# 电商工具业务语义与原子性统一审查报告

日期：2026-12-03。现状基线：`8cbad46`；旧实现基线：`4e5aee8`。

## 决策摘要

**结论：保留语义紧密的组合，收敛重复入口；业务语义差别较大时分开。** 同时覆盖当前 205 个公开工具和之前移除的 59 个入口，共 264 个入口记录。以下审查结论保留审批时的基线；实施进度与验收边界见文末「实施记录」。

用户明确要求工具原子化、浏览器实例无关。目标是提供可组合、可复现口径的电商数据查询，不以恢复到 264 个工具为目标。本轮通过 MCP `tools/list` 读取当前 205 个工具，并逐项对照源码注册、输入输出契约；对聚合、参数分支和疑似重复项进一步沿处理函数核查。删除清单中的 59 项沿用上一轮源码证据，并按最新标准重新评估。浏览器实例依赖不作为本轮审查主线。

以下是 59 个已删除入口的筛选结果，当前工具的统计见下一节。

| 建议 | 旧入口数 | 含义 |
|---|---:|---|
| NO-GO：不恢复旧入口 | 13 | 8 个通用页面读取器、淘宝当前页搜索、3 个生意参谋页面入口、罗盘页面榜单 |
| GO：保留业务能力、重建原子工具 | 32 | 数据银行 16、星河 13、淘宝联盟商家 3；按语义重建，允许汇总、趋势和相近维度合并 |
| EXPERIMENT：核对后去重 | 1 | 数据银行类目资产规模；只有口径等价才复用类目资产查询 |
| DEFER：暂缓恢复 | 13 | 缺少已证实的消费场景，或只有报表配置、缺少数据查询闭环 |

置信度：代码行为和重复入口判断高；恢复优先级中。没有调用频率、业务收益或用户使用日志，不能断言暂缓项永远无价值。**32 是旧入口对应的能力数量，不是计划新增工具数。**

## 原子性与会话边界

- **原子性按业务语义定义，不按 HTTP 请求数、结果表数或查询次数定义。** 一个工具完成一个清晰的业务任务；同一任务下的汇总、趋势、对照、附属明细允许组合。
- 原子性不等于只调用一个 HTTP 接口。会话校验、目录解析、平台接口拼接可在内部完成；不得顺带执行无关业务查询或变更。
- **鼓励用参数承载语义相近的查询**：如日/小时、已投放/未投放关键词、本品/标杆、SKU/渠道销售分组。`view`、`kind`、`group_by` 本身不是问题；分支必须可预测，标明对象和口径。业务目的、主要对象和数据含义差别大时才分开，不能只因共用页面或端点合并。
- 允许 `account_id`、`shop_id`、`brand_id`、`order_id`、`item_id`、日期等业务定位。业务账户不能由当前激活标签、窗口顺序或任意实例中的最近登录隐式决定；单账户默认值须明确，多账户歧义按业务身份解决。
- 公共参数、出参和续页凭证不得依赖 `tab_id`、窗口 ID、浏览器实例 ID 或 CDP 地址。仅隐藏 schema 中的字段不算完成解耦。
- 会话层可使用浏览器原生接口和官方 SSO。换标签、关业务页、内部页面重建后，查询仍能按同一业务身份执行；登录失效和权限不足分别报告。浏览器实例无关不等于脱离登录态。
- 名称采用 `get_*` / `list_*`，不恢复 `read_current_*` 的页面语义。迁移表说明旧能力去向；不为数量增加重复别名。

## 当前 205 个工具的审查结论

实际清单来自本地 `dist/index.js` 的 MCP `tools/list`，读取全部分页后计数为 205；全部能对应到当前源码中的注册点，没有把遗留源码里未注册的工具算入。只执行了协议连接与列目录，没有调用业务工具、运行回归测试或重新登录。源码分析包含公开 schema、注册 handler，以及疑似重叠、分支和聚合函数的下游实现；不是全仓安全/类型审计。

| 处理建议 | 当前入口数 | 解释 |
|---|---:|---|
| 保留 | 187 | 未发现需要因业务语义差异而拆开的明确问题；包括合理组合和参数化查询 |
| 收敛 | 12 | 5 组语义重叠入口，推荐统一契约；不是删除 12 项业务能力 |
| 调整 | 6 | 修正无效参数、跨语义分支或默认全量聚合；不等于全部拆成小工具 |

逐项明细在本文末尾，205 项各出现一次。分类是本轮设计建议，不是上线批准；合并后的工具总数需等目标契约和兼容策略确定，不能用 205 减去 12 计算。

### 审查维度

| 维度 | 结论 | 范围与证据 |
|---|---|---|
| 业务边界与复用 | 建议调整 | 5 组重复/近似入口，2 处语义差异较大的组合，见 C1–C5、A2–A3 |
| 参数契约 | 需要修正 | A1 的参数公开但不生效，有代码直接证据 |
| 组合与参数化 | 大部分可保留 | 同范围汇总/趋势、对照、分组和元数据联查不算违反原子性 |
| 类型/输出 | 局部检查 | 分支需使用清晰的 discriminator 和字段说明；未对全仓类型安全作通过结论 |
| 测试 | 仅静态核查 | 现有注册/接口测试不能自动证明无效筛选已生效；后续契约变更补对应场景 |
| 浏览器/安全 | 非本轮主审项 | 沿用既有会话边界，不据此重新声称全部平台实测通过 |

### A1：旧聚合工具暴露未生效参数 `[CONTRACT]`

这是确定的契约问题，不是因为“包含多个查询”而判定错误。

| 工具 | 公开但该业务请求链未使用的参数 | 源码依据 |
|---|---|---|
| `dmp_insight_get_traffic_analysis` | `start_date`、`end_date`、`page`、`page_size`；`period` 只作用于渠道子结果 | [通用参数](../src/tools/dmp-insight-raw.ts#L238)、[流量请求](../src/dmp/api/insight-raw.ts#L621) |
| `dmp_insight_get_channel_analysis` | `page`、`page_size`；分布按截止日，会员价值按日期范围，并非一套全局筛选 | [渠道请求](../src/dmp/api/insight-raw.ts#L654) |
| `dmp_insight_get_crowd_analysis` | `benchmark_id`、`start_date`、`end_date`、`page`、`page_size`；画像与特征不传周期时还各用不同默认值 | [人群 schema](../src/tools/dmp-insight-raw.ts#L633)、[人群请求](../src/dmp/api/insight-raw.ts#L708) |
| `dmp_insight_get_keyword_analysis` | `start_date`、`end_date`、`period`、`scene_id`；描述却称 `scene_id=371` 可限定关键词推广 | [关键词 schema](../src/tools/dmp-insight-raw.ts#L736)、[关键词请求](../src/dmp/api/insight-raw.ts#L811) |

建议：去除不支持的参数，或有平台证据后真正接入；禁止静默接收后忽略。允许保留相关子报表组合，但必须逐段返回实际统计范围。若各段范围不同，用段级参数/元数据解释，不用一个名义上的全局日期制造一致口径假象。验收应验证参数对实际请求的影响，或明确拒绝该参数，不能只断言结果包含某字段。

### A2：渠道分布与会员价值归因建议分开 `[LAYER]`

`dmp_insight_get_channel_analysis` 固定查询三类渠道分布，再联查会员价值渠道差异。前三项是同一商品资产分布的 `all/advertising/brand_advertising` 切片，可以合并；会员价值使用另一组归因参数和时间范围，业务问题已经不同，适合独立。

现成目标已有 `dmp_insight_get_channel_distribution` 和 `dmp_insight_get_member_value_difference`。建议迁移到这两个语义边界，分布工具可支持有界的多渠道选择，不必拆成三个入口。旧聚合入口在能力、默认值和调用方迁移核对后退出。[实现](../src/dmp/api/insight-raw.ts#L654)

### A3：关键词与投放商品建议分开，已投放/未投放词可以合并 `[CONTRACT]`

`dmp_insight_get_keyword_report_page.kind` 同时包括 `delivered_keywords`、`undelivered_keywords`、`delivered_items`。前两者是关键词投放状态，建议继续参数化；第三者返回商品，后续识别、关联及解读不同，建议独立为投放商品查询。不要因为两个分支共用 `/keyword/delivered` 就认定它们业务相同。

`dmp_insight_get_keyword_analysis` 也同时读取这三张表并共用 `page/page_size`，应随上述边界调整。关键词概况与关键词列表可以按需组合，分页必须只作用于被请求的列表；不必为已投放和未投放词各造一个工具。[分支与请求](../src/dmp/api/insight-raw.ts#L811)、[输出投影](../src/tools/dmp-insight-raw.ts#L764)

### A4：资产流动大全应收窄默认范围，而非机械拆成 12 个工具

`dmp_insight_get_asset_flow_analysis` 固定并发读取 12 个子结果，覆盖诊断、流动概况、三种方向的本品/标杆渠道、渠道贡献和同行进出名单，还返回两份旧兼容别名。它们都与资产流动有关，不能仅凭请求数量判定不原子；问题在于一次普通调用强制读取所有分析层级，同时已有概况、渠道、贡献、同行明细入口。

建议保留“资产流动效果”的紧密组合（本品/标杆、阶段和方向），用小而明确的 section 选择需要的层级；同行名单继续使用已有分页查询，渠道贡献保留其归因口径。移除冗余别名前先查兼容依赖。无需重新制造 12 个工具，也不以一次读取全部作为默认。`start_date` 目前只影响渠道贡献等使用范围参数的部分结果，不能描述成整个分析的统一起日。[聚合实现](../src/dmp/api/insight-raw.ts#L569)

### C1–C5：5 组入口值得收敛 `[DUPLICATE]`

| 编号 | 当前入口（合计 12 个） | 建议边界及不可丢失的差异 |
|---|---|---|
| C1 | `get_wxt_overview`、`wxt_get_scene_summary`、`wxt_compare_scene_summary` | 统一为场景效果查询，允许多场景及 realtime/settled/both。保留归因口径、逐场景状态和缺值；旧聚合的归一化与新工具不完全等价，不能直接改名删除 |
| C2 | `get_wxt_plans`、`wxt_list_campaign_page` | 同一计划查询入口支持场景、商品过滤和明确分页/有界批量；保留嵌套单元、续页身份、空状态筛选含义。旧批量导出不要被一页结果悄悄替代 |
| C3 | `dmp_boom_get_item_info`、`dmp_insight_get_item_info`、`dmp_insight_get_new_product_profile` | 都围绕同一商品信息卡，收敛为稳定的商品经营档案，生命周期/新品权益可为字段组。三个当前投影不同，不能按响应字段完全重复处理 |
| C4 | `dmp_boom_get_item_labels`、`dmp_insight_get_labels` | 同商品、同标签与策略数据，保留一个公开标签查询，继承更严格的作用域校验；不因“打爆/洞察”两个页面名称重复暴露 |
| C5 | `dmp_insight_get_traffic_trend`、`dmp_insight_get_traffic_chart` | 后者验证商品并规范 ID 后调用前者相同的趋势处理函数。保留一份指标定义＋趋势值契约，保留身份验证和格式说明 |

证据：C1 [旧汇总](../src/wxt/overview.ts#L22)、[新汇总与对比](../src/tools/wxt-reports.ts#L86)；C2 [旧批量](../src/wxt/plans.ts#L35)、[分页投影](../src/tools/wxt-reports.ts#L120)；C3 [公共信息卡请求](../src/dmp/api/client.ts#L266)、[旧精简投影](../src/tools/dmp-item.ts#L49)、[新品投影](../src/tools/dmp-insight-raw.ts#L141)；C4 [标签请求一](../src/dmp/api/client.ts#L286)、[标签请求二](../src/dmp/api/insight-raw.ts#L354)；C5 [共用处理](../src/tools/dmp-insight-raw.ts#L460)、[chart 包装](../src/tools/dmp-insight-raw.ts#L536)。

### 明确保留的组合，避免过度拆分

| 代表工具/工具族 | 保留理由 |
|---|---|
| `tb_item_detail` | 店铺、SKU、图片、视频共同描述一个商品，多个来源接口不改变其业务任务 |
| `tb_item_qa` | 问题及其回答是同一问答查询；展开回答参数合理，不必另增多个工具 |
| `login`、`check_login_status` | 多平台归属同一登录/状态检查任务；交互式登录与只读检查继续分开 |
| 千川商品 detail_overview、promotion_account_effect、product_plan_effects | 同商品/账户/计划效果的汇总、对照和时间序列可合并；日/小时是粒度参数 |
| 千川 product_detail_breakdown | 抖音号/计划/素材都是同一商品效果的归因维度；已有 `kind` 区分记录，允许参数化 |
| 罗盘 product_sales_breakdown、list_short_videos、shop_transactions | SKU/渠道分组，自营/合作，或接口版本，不自动构成独立业务功能 |
| 飞鸽 performance_overview | 接待漏斗、在线/小休时长及趋势共同回答同一客服绩效问题 |
| SYCM period_overview、peer/competitor compare | 同范围经营指标及对照可一起查询，不因覆盖支付和流量就拆成多工具 |
| DMP market_track_opportunity_detail、机会 ranks | 市场与本店、人群及投放结构共同解释同一机会；排名可按结果区段返回，无须按每张 UI 表拆开 |
| DMP SPU/类目画像及比较工具 | 覆盖人数、标签目录、所选画像及比较人群紧密关联，内部多次请求是查询实现 |
| `dmp_insight_get_context` | 若明确为单品资产分析初始化快照，日期、标杆、信息卡与资产概览可以组合；应描述业务范围，不能泛化成任意页面上下文 |
| `dmp_insight_get_audience_report`、`dmp_list_market_rankings` | 同类画像视图或市场排名目标可通过有限枚举选择；字段、统计期与对象类型须明确 |
| `run_python_on_data` | 属于计算基础设施，“执行一段分析代码”是稳定的单一工具职责，不按脚本内部计算次数拆分；仍与平台取数工具分开 |

已分别存在的汇总/趋势、日/小时或本品/对比工具，不因此都需要立即合并：**可合并不等于必须改**。优先处理有直接重复证据的 C1–C5；其余只有在减少选择歧义且不增加参数负担时再收敛。不同平台的数据口径不因名称相似而合并到一个电商万能查询器。

## 已删除 59 个入口的逐项筛选（按最新标准修订）

下面数据银行和星河表中的名称省略平台前缀，完整标识可与 [59 项删除清单](../scripts/removed-current-page-tools.json) 对照。

### 不恢复的 13 个旧入口

| 旧入口 | 判断及替代 |
|---|---|
| `sycm_read_current_report` | NO-GO：页面内容不构成固定业务契约 |
| `douyin_compass_read_current_report` | NO-GO：同上 |
| `douyin_shop_read_current_report` | NO-GO：同上；不能将任意页面变成报表接口 |
| `douyin_qianchuan_read_current_report` | NO-GO：同上 |
| `taobao_databank_read_current_report` | NO-GO：同上 |
| `taobao_live_read_current_report` | NO-GO：同上；独立直播数据需求另定契约 |
| `taobao_affiliate_merchant_read_current_report` | NO-GO：同上；结算查询见下表 |
| `taobao_affiliate_partner_read_current_report` | NO-GO：同上；不能据此认定推广者业务没有价值 |
| `tb_search_current_page` | NO-GO：抓已打开页面的商品卡片、筛选、排序；关键词查询由 `tb_search` 承担 |
| `sycm_read_current_shop_overview` | NO-GO：复用 `sycm_get_shop_realtime_overview`、`sycm_get_shop_period_overview`；字段差异补到对应查询 |
| `sycm_read_current_traffic_sources` | NO-GO：复用 `sycm_get_shop_traffic_sources`；独立渠道或指标缺口补到该业务契约 |
| `sycm_read_current_product_ranking` | NO-GO：复用 `sycm_get_shop_product_ranking` 的周期、排序、分页 |
| `douyin_compass_read_current_product_ranking` | NO-GO：复用 `douyin_compass_list_products` 的日期、排序、筛选、分页 |

淘宝当前页搜索另有广告标记和广告素材字段。现有 `tb_search` 不提供这两个字段，因此两者**不是字段完全等价**。本轮不恢复 DOM 抓取；若广告识别是实际任务，需验证原生搜索响应的可信标记，再增强同一搜索结果。不可用猜测代替广告身份，也不能承诺 API 查询重现某个页面的个性化曝光。

依据：[当前搜索入口](../src/index.ts)、[MTop 搜索](../src/taobao-cdp/api/search.ts)、[搜索投影](../src/taobao/api/search.ts)、[生意参谋接口工具](../src/tools/sycm-native.ts)、[罗盘接口工具](../src/tools/douyin-compass.ts)。旧实现可用 `git show 4e5aee8:src/tools/tb-search-page.ts` 等命令复核。

### 数据银行：30 个专用旧入口

| 旧名称（前缀 `taobao_databank_`） | 判断 | 业务价值与原子边界 |
|---|---|---|
| `read_current_consumer_assets` | GO | 品牌资产分层快照；品牌、统计日 |
| `read_current_consumer_asset_trend` | GO | 资产变化趋势；品牌、阶段、日期区间 |
| `read_current_consumer_value_kline` | DEFER | 价值预测周/月 K 线有独立口径，但尚无已证实决策用途；不能当普通资产趋势替代 |
| `read_current_category_assets` | GO | 二级类目资产表；品牌、日期、类目筛选、分页 |
| `read_current_category_asset_detail` | GO | 类目资产对标有价值；同一类目、指标和范围的概况、对标与趋势可组合，必要时选择返回部分 |
| `read_current_category_asset_volumes` | EXPERIMENT | 与类目资产表都有 `consumer_assets`；核对统计范围、精度和日期后决定复用，不能直接假定等价 |
| `read_current_category_consumer_overlap` | GO | 跨类目人群重合；显式基准类目、日期，保留分母定义 |
| `read_current_opportunity_audiences` | GO | 高潜、内容、流失等机会人群指标；品牌、日期 |
| `read_current_industry_ranking` | GO | 品牌行业位置；品牌、日期、分页，保留排名口径 |
| `read_current_value_forecast_context` | DEFER | 弹窗状态不保留；行业目录可能成为预测查询前置，随预测需求重新设计 |
| `read_current_journey_trend` | GO | AIPL 阶段变化；品类、阶段、日期区间 |
| `read_current_asset_flow_cohorts` | GO | 期初期末人群基数；品类、日期区间，与流转率查询分别提供 |
| `read_current_asset_flow_transitions` | GO | 阶段流转人数及比例；品类、日期区间，保持基数可核对 |
| `read_current_campaign_crowds` | GO | 活动人群目录，提供后续查询的 crowd_id；筛选、分页 |
| `read_current_marketing_crowd_insight` | GO | 重命名为人群覆盖及数据可用性查询；旧实现不等于完整人群洞察，显式 crowd_id |
| `read_current_campaign_crowd_source` | GO | 按 crowd_id 读取人群圈选规则、来源及日期，解释分析对象的边界 |
| `read_current_live_video_report` | DEFER | 旧实现主要是报告编号、创建日、来源映射；先证实与人群来源详情的独立价值 |
| `read_current_campaign_calendar` | GO | 按年度/筛选查询活动时间和编号，服务活动选取及周期对齐 |
| `read_current_campaign_report` | DEFER | 旧实现是活动阶段、截止日、目标人群等元数据，不是活动效果；待明确报告数据消费链再恢复详情契约 |
| `read_current_purchased_member_report` | DEFER | 旧实现返回日期、渲染类型、工作簿数；尚不读取会员效果数据，不恢复为“会员分析” |
| `list_current_video_content_reports` | DEFER | 目录本身原子且可能有用；与明确的内容报告消费场景一起恢复，不孤立增加目录 |
| `read_current_video_content_report` | DEFER | 旧实现主要为内容筛选配置；待确定需要报告定义还是内容效果 |
| `list_current_live_content_reports` | DEFER | 同视频目录；尚未证明报告消费闭环 |
| `read_current_live_content_report` | DEFER | 旧实现主要为店铺、发布者、分析时段配置；待确定业务用途 |
| `read_current_commodity_analysis_report` | DEFER | 自定义报告定义可能有用，但不是商品经营指标；需明确独立消费场景及与现有目录差异 |
| `list_current_commodity_report_items` | GO | 按 report_id 查询报告包含的商品，支撑分析范围核对及后续商品查询 |
| `read_current_item_set_rules` | GO | 按 item_set_id 查询商品集规则，保留交并差关系；解释分析样本定义 |
| `read_current_score_balance` | DEFER | 算力券余额是平台资源管理；本轮没有明确预算/计算任务需求 |
| `list_current_score_income` | DEFER | 算力券到账明细；待资源管理或额度对账任务出现 |
| `read_current_tag_expiration` | DEFER | 标签有效期有运营价值，但需有标签生命周期/到期提醒任务才优先恢复 |

上述元数据不因“不是指标”而一律删除：人群规则、商品集规则、商品集合直接决定分析样本，故保留；其他报告元数据暂缓是需求证据不足，不能等同无价值。现有目录工具本轮不删除。

依据：`4e5aee8:src/tools/databank-assets.ts` 的描述、输出 schema 和 handler，以及 [历史契约](archive/merchant-current-report-removed-current-page.md) 的资产、报告、权益章节。原测试和映射在 [归档清单](archive/current-page-tests/manifest.json)。

### 星河：13 个专用旧入口

保留这些业务方向，不按旧 UI 页签原样恢复。所有查询显式提供 order_id；需要内容、人群、日期或分页时也显式提供。下面的拆分是目标语义，最终名称和字段以原生接口证据为准。

| 旧名称（前缀 `taobao_star_`） | 判断 | 原子化目标 |
|---|---|---|
| `read_current_order_effect` | GO | 保留订单效果查询；同一订单、日期和归因口径的汇总与趋势可合并 |
| `list_current_order_effect_details` | GO | 订单效果明细表，明确分组、日期、筛选、分页 |
| `list_current_order_content_links` | GO | 内容挂链与商品关联，按订单分页 |
| `list_current_order_feed_products` | GO | 投流产品及预算、状态，按订单和任务状态分页 |
| `list_current_order_talents` | GO | 达人任务费用明细可附带同范围费用汇总，不必为总计单独增加工具 |
| `list_current_order_creator_info` | GO | 达人作品交付信息；与达人费用不是同一数据表，不凭名称相近合并 |
| `list_current_order_search_words` | GO | 内容关联搜索词，明确内容范围和统计口径 |
| `list_current_order_top_items` | GO | 订单归因商品排行，明确排名指标和范围 |
| `read_current_order_conversion` | GO | 转化人群的维度指标，明确内容、人群及维度；不能与一般画像默认等价 |
| `read_current_order_goods_conversion` | GO | 同一任务商品转化的汇总、趋势、明细允许合并；全店 TOP 与订单归因排行范围不同，建议独立或复用准确的排行入口 |
| `read_current_order_crowd_funnel` | GO | 同一人群转化漏斗和维度下钻可合并；分别声明筛选及作用域，避免 UI 的隐式选择 |
| `read_current_order_crowd_search` | GO | 同一人群的搜索词统计和维度明细可合并；词云样式不成为工具能力 |
| `read_current_order_crowd_portrait` | GO | 查询明确人群和标签的画像，可同时传入比较人群；同口径对比有一致业务语义，不要求拆开 |

依据：`4e5aee8:src/tools/taobao-star.ts` 的旧描述、schema 和投影逻辑，以及仍在仓库中的 `src/cdp/taobao-star-*.ts`。本轮未重新验证星河真实角色权限和各业务接口。

### 淘宝联盟商家：3 个专用旧入口

| 旧入口 | 判断 | 原子化目标 |
|---|---|---|
| `taobao_affiliate_merchant_read_current_account_detail` | GO | 查询指定日期范围的账户支出明细，保留货币单位 |
| `taobao_affiliate_merchant_read_current_settled_orders` | GO | 查询已结算订单，按日期、订单等平台支持条件分页 |
| `taobao_affiliate_merchant_read_current_refund_orders` | GO | 查询维权退款及退回佣金，按日期、订单等条件分页 |

账户支出与订单结算的粒度差别大，建议分开；结算订单与退款订单可保留两个工具，也可在字段及日期口径明确后收敛为带 record_type 的佣金订单明细查询。暂不把复用端点视为等价依据。依据：`4e5aee8:src/tools/affiliate-settlement.ts`；原生接口可用性仍需有权限的账号验收。

## 备选方案与外部证据

| 方案 | 判断 | 长期取舍 |
|---|---|---|
| 保持全部删除 | NO-GO | 成本低，但缺失星河效果、资产流转、佣金对账等独立能力 |
| 原样恢复 59 个 | NO-GO | 返回数量快，但重新引入页面状态、重复入口和复合工具 |
| 每平台一个通用查询器 | NO-GO | 将不相关业务压到任意 action/report_type 中，参数分支和出参难以理解；这与同业务内部的有界参数化不同 |
| 按业务对象重建并逐项验收 | GO | 复用会话层，保留能力、去除重复、合并相近查询、分开语义差别大的功能；投入较大但边界可维护 |

外部核查于 2026-12-03 完成，范围仅限设计边界：[MCP 工具规范](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 规定命名与输入/输出 schema，不要求暴露 tab；[Playwright MCP 官方项目](https://github.com/microsoft/playwright-mcp/blob/main/README.md) 定位浏览器自动化并提供页面/标签能力。后者适合浏览器交互，不能作为本项目业务工具必须暴露页面上下文的依据。本次未 clone 或运行第三方项目，不作性能、稳定性或商业平台接口可用性比较。

## 未知项与验收

本轮仅静态代码和文档筛选，没有平台调用实验。GO 指业务方向值得保留，不代表原生协议或账号权限已验收。最强反对意见是部分暂缓项可能已被外部工作流使用；如提供此类依赖，立即重审对应行，而不是按工具名永久删除。

后续实施必须满足：

1. 每个工具有一个明确业务任务、可预测出参、显式范围及日期口径；允许相近查询组合，声明“报告详情”时明确是定义还是数据。
2. 输入输出及业务调用链都与页面状态解耦；更换激活标签、存在多个同平台标签、内部页面重建均不改变业务账户和查询参数。
3. 多账户场景通过业务身份路由；禁止跨买家/商家会话混用，遵守 [认证政策](authentication.md)。
4. 单独验证成功、空数据、无权限、登录失效；无权限不能伪装成登录过期或空列表。
5. 去重须先核对统计范围、指标定义、精度和分页；不能因名称相似合并。
6. 同一业务内的组合可以留在工具；跨业务流程放在 skill 或调用方。会话启动与鉴权留在服务内部。
7. 契约检查、真实注册清单、文档及能力迁移表保持一致，不以工具总数验收。

本轮交付为这一份统一审查报告，未恢复注册、改业务代码、重新打包或提交。下一步先确定保留边界，再针对 GO 项补齐原生协议证据和原子契约；DEFER 项在明确使用任务或下游依赖出现时重审。类目资产去重的实验须覆盖同品牌同日同类目下的指标精度、缺值及分页差异，结果一致才复用，否则保留独立语义。

## 附录：当前公开工具逐项审查（205 项）

每行的“保留”只表示通过本轮业务语义边界筛选，不代表全部实现、权限或平台行为已实测通过。入口名链接指向源码注册文件，括号为注册行号；C/A 编号对应上文问题和收敛方案。

### 认证与会话（2 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`login`](../src/tools/auth.ts#L56)（56） | 保留 | 统一登录任务可批量核验子平台；不与只读检查混合 |
| [`check_login_status`](../src/tools/auth.ts#L60)（60） | 保留 | 同类状态的多平台批查合理，保留独立只读入口 |

### 通用计算（1 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`run_python_on_data`](../src/index.ts#L425)（425） | 保留 | 通用计算执行原语，不按脚本中计算步骤拆分 |

### 淘宝买家（4 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`tb_search`](../src/index.ts#L440)（440） | 保留 | 关键词、排序、价格和页码都是商品搜索条件 |
| [`tb_item_detail`](../src/index.ts#L451)（451） | 保留 | SKU、店铺、图片和视频共同描述同一商品 |
| [`tb_item_reviews`](../src/index.ts#L465)（465） | 保留 | 评价过滤与有界翻页属于同一评价集合查询 |
| [`tb_item_qa`](../src/index.ts#L475)（475） | 保留 | 问题和展开回答属于同一问答对象层级 |

### 万相台（26 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`get_wxt_overview`](../src/index.ts#L239)（239） | 收敛 | C1：场景汇总族收敛，保留多场景与逐项状态 |
| [`get_wxt_plans`](../src/index.ts#L246)（246） | 收敛 | C2：统一计划查询，保留批量与商品筛选语义 |
| [`wxt_get_account`](../src/index.ts#L255)（255） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`wxt_list_marketing_scenes`](../src/index.ts#L261)（261） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_get_scene_summary`](../src/index.ts#L268)（268） | 收敛 | C1：作为统一场景效果契约基础，保留 mode |
| [`wxt_compare_scene_summary`](../src/index.ts#L275)（275） | 收敛 | C1：同场景实时/结算对照可作为模式参数 |
| [`wxt_list_campaign_page`](../src/index.ts#L282)（282） | 收敛 | C2：统一计划查询，保留分页、单元及续页校验 |
| [`wxt_get_campaign_detail`](../src/index.ts#L290)（290） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`wxt_get_campaign_adgroups`](../src/index.ts#L297)（297） | 保留 | 计划下单元与素材关联是同一对象关系查询 |
| [`wxt_list_operation_logs`](../src/index.ts#L304)（304） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_get_crowd_bindings`](../src/index.ts#L311)（311） | 保留 | 计划/单元只改变绑定层级，不改变查询目的 |
| [`wxt_list_creative_page`](../src/index.ts#L318)（318） | 保留 | 创意状态、内容关联、效果都是创意报表属性 |
| [`wxt_list_custom_creative_materials`](../src/index.ts#L325)（325） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_get_personalized_creative_summary`](../src/index.ts#L332)（332） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`wxt_get_creative_material_content`](../src/index.ts#L339)（339） | 保留 | 平台内容摘要与解释共同构成同一内容洞察 |
| [`wxt_get_creative_material_interest_words`](../src/index.ts#L346)（346） | 保留 | 高低兴趣词是同一素材兴趣分析的对照两侧 |
| [`wxt_list_keyword_page`](../src/index.ts#L353)（353） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_list_negative_keywords`](../src/index.ts#L360)（360） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_get_keyword_hourly_report`](../src/index.ts#L367)（367） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`wxt_list_campaign_trend_topics`](../src/index.ts#L374)（374） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`wxt_list_campaign_trend_keywords`](../src/index.ts#L381)（381） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`wxt_list_potential_keywords`](../src/index.ts#L388)（388） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_list_crowd_report_page`](../src/index.ts#L395)（395） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_list_adgroup_report_page`](../src/index.ts#L402)（402） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`wxt_get_adgroup_detail`](../src/index.ts#L409)（409） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`wxt_list_campaign_group_report_page`](../src/index.ts#L416)（416） | 保留 | 多场景是计划组集合筛选，不需按场景建工具 |

### 生意参谋（34 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`sycm_get_shop_daily_trend`](../src/tools/sycm-native.ts#L249)（249） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`sycm_get_shop_realtime_overview`](../src/tools/sycm-native.ts#L266)（266） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`sycm_get_shop_period_overview`](../src/tools/sycm-native.ts#L281)（281） | 保留 | 同店同期经营概况允许组合流量与交易，部分失败须保留 |
| [`sycm_get_shop_traffic_sources`](../src/tools/sycm-native.ts#L298)（298） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`sycm_get_shop_product_ranking`](../src/tools/sycm-native.ts#L310)（310） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`sycm_list_market_categories`](../src/tools/sycm-native.ts#L329)（329） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_market_category_overview`](../src/tools/sycm-native.ts#L352)（352） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`sycm_get_shop_daily_core_metrics`](../src/tools/sycm-native.ts#L369)（369） | 保留 | 同一自然日的经营指标集合，非跨任务万能工具 |
| [`sycm_get_shop_promotion_overview`](../src/tools/sycm-native.ts#L382)（382） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`sycm_list_shop_traffic_search_words`](../src/tools/sycm-native.ts#L395)（395） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_product_overview`](../src/tools/sycm-native.ts#L413)（413） | 保留 | 同商品同周期多指标合理，不按指标类别拆分 |
| [`sycm_get_product_daily_trend`](../src/tools/sycm-native.ts#L427)（427） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`sycm_list_product_skus`](../src/tools/sycm-native.ts#L445)（445） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_product_traffic_sources`](../src/tools/sycm-native.ts#L463)（463） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`sycm_list_market_item_rankings`](../src/tools/sycm-native.ts#L475)（475） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_shop_rankings`](../src/tools/sycm-native.ts#L496)（496） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_search_words`](../src/tools/sycm-native.ts#L513)（513） | 保留 | 热搜/飙升是同类词榜的排序/口径选择 |
| [`sycm_list_market_price_segments`](../src/tools/sycm-native.ts#L534)（534） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_price_bands`](../src/tools/sycm-native.ts#L549)（549） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_price_band_items`](../src/tools/sycm-native.ts#L572)（572） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_category_attributes`](../src/tools/sycm-native.ts#L586)（586） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_market_attribute_values`](../src/tools/sycm-native.ts#L600)（600） | 保留 | 一或两项属性组合是同一维度分析 |
| [`sycm_list_market_attribute_value_items`](../src/tools/sycm-native.ts#L618)（618） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_shop_profile`](../src/tools/sycm-native.ts#L632)（632） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`sycm_get_shop_daily_peer_benchmarks`](../src/tools/sycm-native.ts#L647)（647） | 保留 | 本店、均值、优秀值是同一对标任务 |
| [`sycm_get_shop_peer_daily_trend`](../src/tools/sycm-native.ts#L663)（663） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`sycm_list_monitored_market_shops`](../src/tools/sycm-rivals.ts#L75)（75） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_list_monitored_shop_performance`](../src/tools/sycm-rivals.ts#L87)（87） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_compare_monitored_shop_metrics`](../src/tools/sycm-rivals.ts#L101)（101） | 保留 | 同口径本店与竞店对比，允许批量目标 |
| [`sycm_compare_monitored_shop_daily_trend`](../src/tools/sycm-rivals.ts#L113)（113） | 保留 | 多店同指标趋势对比，仍是同一个业务问题 |
| [`sycm_list_monitored_shop_top_items`](../src/tools/sycm-rivals.ts#L127)（127） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_monitored_shop_activity`](../src/tools/sycm-rivals.ts#L140)（140） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`sycm_list_competitor_loss_items`](../src/tools/sycm-rivals.ts#L150)（150） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`sycm_get_competitor_loss_targets`](../src/tools/sycm-rivals.ts#L166)（166） | 保留 | 商品与店铺去向共同解释同范围流失，可组合 |

### 达摩盘（81 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`dmp_get_shop_overview`](../src/index.ts#L490)（490） | 保留 | 同范围经营、生命周期与同行参考可组合 |
| [`dmp_get_new_product_monitor_overview`](../src/index.ts#L497)（497） | 保留 | 新品规模、效率、历史与同行构成同一监控快照 |
| [`dmp_list_new_product_monitor_categories`](../src/index.ts#L504)（504） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_list_new_product_growth_insights`](../src/index.ts#L511)（511） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_new_product_growth_trend`](../src/index.ts#L518)（518） | 保留 | 日/月与指标为同类趋势维度 |
| [`dmp_list_shop_channel_audience_categories`](../src/index.ts#L525)（525） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_shop_channel_audience_overview`](../src/index.ts#L532)（532） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`dmp_list_shop_channel_audience_distribution`](../src/index.ts#L539)（539） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_shop_channel_audience_funnel`](../src/index.ts#L546)（546） | 保留 | 本店/同行同一渠道漏斗可以组合 |
| [`dmp_list_shop_leaf_categories`](../src/index.ts#L553)（553） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_leaf_category_overview`](../src/index.ts#L563)（563） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`dmp_get_leaf_category_growth_stages`](../src/index.ts#L570)（570） | 保留 | 价格带目录与成长阶段关联，属于同一分析 |
| [`dmp_get_leaf_category_price_band_trend`](../src/index.ts#L577)（577） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`dmp_get_leaf_category_channel_analysis`](../src/index.ts#L584)（584） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_list_leaf_category_audience_filters`](../src/index.ts#L592)（592） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_leaf_category_audience_profile`](../src/index.ts#L599)（599） | 保留 | 覆盖、标签目录和标签分布共同定义画像 |
| [`dmp_compare_leaf_category_audience_profile`](../src/index.ts#L606)（606） | 保留 | 两对象同口径画像对比是一个清晰任务 |
| [`dmp_get_market_report_context`](../src/index.ts#L613)（613） | 保留 | 类目、日期、榜型、筛选目录共同构成市场查询元数据 |
| [`dmp_get_market_opportunity_overview`](../src/index.ts#L620)（620） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`dmp_get_market_item_growth`](../src/index.ts#L627)（627） | 保留 | 属性目录与选中属性结果是同一货品增长分析 |
| [`dmp_get_market_crowd_growth`](../src/index.ts#L634)（634） | 保留 | 标签目录与选中人群增长结果语义一致 |
| [`dmp_list_market_track_opportunities`](../src/index.ts#L641)（641） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_list_market_crowd_opportunities`](../src/index.ts#L648)（648） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_market_track_opportunity_detail`](../src/index.ts#L655)（655） | 保留 | 赛道规模、对标、人群和投放结构共同解释机会 |
| [`dmp_get_market_crowd_opportunity_detail`](../src/index.ts#L662)（662） | 保留 | 市场与本店对同一机会人群的表现可对照返回 |
| [`dmp_list_market_track_opportunity_ranks`](../src/index.ts#L669)（669） | 保留 | 赛道下店铺/商品排名是紧密相关对比，保留分段类型 |
| [`dmp_list_market_crowd_opportunity_ranks`](../src/index.ts#L676)（676） | 保留 | 同一人群的店铺/商品/渠道偏好可组合，不能混淆排行口径 |
| [`dmp_list_market_rankings`](../src/index.ts#L683)（683） | 保留 | 店铺/商品是市场排名目标，有限参数化合理 |
| [`dmp_list_shop_spus`](../src/index.ts#L690)（690） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_spu_asset_flow_context`](../src/index.ts#L697)（697） | 保留 | SPU 身份、可用日期、标杆构成同一查询范围 |
| [`dmp_list_benchmark_pools`](../src/index.ts#L704)（704） | 保留 | 商品/SPU 都是标杆池主体；配额是同一目录元数据 |
| [`dmp_get_spu_asset_flow_overview`](../src/index.ts#L711)（711） | 保留 | 本品/标杆同一流动概况允许合并 |
| [`dmp_get_spu_asset_transfer_channels`](../src/index.ts#L718)（718） | 保留 | 方向和本品/标杆是流转渠道分析维度 |
| [`dmp_list_spu_peer_asset_transfers`](../src/index.ts#L725)（725） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_spu_asset_distribution`](../src/index.ts#L732)（732） | 保留 | 本品/标杆同口径资产分布可合并 |
| [`dmp_get_spu_asset_trend`](../src/index.ts#L739)（739） | 保留 | 同一资产层级的对比趋势，指标组合理 |
| [`dmp_get_spu_active_touchpoints`](../src/index.ts#L746)（746） | 保留 | 渠道路径只是同一触点表的下钻 |
| [`dmp_list_spu_items`](../src/index.ts#L753)（753） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_get_spu_audience_profile`](../src/index.ts#L760)（760） | 保留 | 覆盖量、标签及画像归属同一人群定义 |
| [`dmp_get_spu_audience_opportunity`](../src/index.ts#L767)（767） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_compare_spu_audience_profiles`](../src/index.ts#L774)（774） | 保留 | 同 SPU 两组资产人群对照不需拆开 |
| [`dmp_boom_list_shop_categories`](../src/index.ts#L781)（781） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_boom_list_shop_items`](../src/index.ts#L786)（786） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_boom_get_item_info`](../src/index.ts#L795)（795） | 收敛 | C3：同一信息卡，精简字段投影需兼容迁移 |
| [`dmp_boom_get_item_labels`](../src/index.ts#L800)（800） | 收敛 | C4：与 insight 标签同业务同端点 |
| [`dmp_boom_get_latest_date`](../src/index.ts#L805)（805） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_boom_list_success_items`](../src/index.ts#L810)（810） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`dmp_boom_compare_key_metrics`](../src/index.ts#L819)（819） | 保留 | 同口径对象对比，保留一个明确比较任务 |
| [`dmp_boom_compare_promo_scene`](../src/index.ts#L828)（828） | 保留 | 同口径对象对比，保留一个明确比较任务 |
| [`dmp_boom_compare_crowd`](../src/index.ts#L837)（837） | 保留 | 同口径对象对比，保留一个明确比较任务 |
| [`dmp_boom_get_promo_scene_detail`](../src/index.ts#L846)（846） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`dmp_insight_get_benchmark_list`](../src/index.ts#L857)（857） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_insight_get_asset_overview`](../src/index.ts#L862)（862） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`dmp_insight_get_grow_diagnose`](../src/index.ts#L871)（871） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_insight_get_strategy_diagnose`](../src/index.ts#L876)（876） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_insight_get_asset_flow_analysis`](../src/index.ts#L881)（881） | 调整 | A4：默认强制全量；收窄/选择分析区段，保留同语义组合 |
| [`dmp_insight_get_context`](../src/index.ts#L886)（886） | 保留 | 单品资产分析初始化快照合理，描述需明确业务范围 |
| [`dmp_insight_get_asset_flow_diagnose`](../src/index.ts#L891)（891） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_insight_get_asset_flow_overview`](../src/index.ts#L897)（897） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`dmp_insight_compare_asset_flow`](../src/index.ts#L903)（903） | 保留 | 同日期和周期的本品/标杆流动对比合理 |
| [`dmp_insight_get_asset_transfer_channels`](../src/index.ts#L910)（910） | 保留 | 流入/加深/流出及本品/标杆都是同一渠道表的范围 |
| [`dmp_insight_compare_asset_transfer_channels`](../src/index.ts#L919)（919） | 保留 | 本品/标杆同方向对比是单一明确任务 |
| [`dmp_insight_get_asset_channel_contribution`](../src/index.ts#L926)（926） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`dmp_insight_get_item_info`](../src/index.ts#L932)（932） | 收敛 | C3：同一信息卡，不另保留原始 data 入口 |
| [`dmp_insight_get_new_product_profile`](../src/index.ts#L937)（937） | 收敛 | C3：新品字段并入商品经营档案，保留校验与缺值 |
| [`dmp_insight_get_labels`](../src/index.ts#L944)（944） | 收敛 | C4：统一商品标签查询，保留作用域校验 |
| [`dmp_insight_get_traffic_analysis`](../src/index.ts#L949)（949） | 调整 | A1：去除无效日期/分页；指标、趋势、渠道可有界组合 |
| [`dmp_insight_get_traffic_indicators`](../src/index.ts#L954)（954） | 保留 | 这是指标定义目录，可为趋势消费提供元数据，不是重复趋势 |
| [`dmp_insight_get_traffic_trend`](../src/index.ts#L960)（960） | 收敛 | C5：与 chart 共用趋势处理；保留一份契约 |
| [`dmp_insight_get_traffic_chart`](../src/index.ts#L966)（966） | 收敛 | C5：保留指标定义与商品校验，不以图表另建入口 |
| [`dmp_insight_get_traffic_channels`](../src/index.ts#L973)（973） | 保留 | 渠道专用查询保留，旧 aggregate 的调整不删除此能力 |
| [`dmp_insight_get_channel_analysis`](../src/index.ts#L979)（979） | 调整 | A1/A2：去除无效分页，渠道分布与会员价值分开 |
| [`dmp_insight_get_channel_distribution`](../src/index.ts#L984)（984） | 保留 | all/ad/brand_ad 是同一分布的切片，可单选或有界批量 |
| [`dmp_insight_get_member_value_difference`](../src/index.ts#L990)（990） | 保留 | 会员价值归因与资产分布语义不同，保持独立 |
| [`dmp_insight_get_crowd_analysis`](../src/index.ts#L999)（999） | 调整 | A1：移除无效参数，显式画像/特征各自统计期 |
| [`dmp_insight_get_audience_report`](../src/index.ts#L1004)（1004） | 保留 | 商详浏览/人群特征是相近画像视图，标明各自统计期 |
| [`dmp_insight_get_related_audience`](../src/index.ts#L1010)（1010） | 保留 | 关联人群和跨类目兴趣共同解释同一商品受众 |
| [`dmp_insight_get_keyword_analysis`](../src/index.ts#L1017)（1017） | 调整 | A1/A3：无效筛选需修正，商品与关键词分开 |
| [`dmp_insight_get_keyword_overview`](../src/index.ts#L1022)（1022） | 保留 | 关键词概况保留，可与明确的关键词列表有限组合 |
| [`dmp_insight_get_keyword_report_page`](../src/index.ts#L1028)（1028） | 调整 | A3：词的投放状态可合并，delivered_items 建议独立 |
| [`dmp_insight_list_peer_transfers`](../src/index.ts#L1034)（1034） | 保留 | 同行流入/流出是同类关系的方向参数，保留分页 |

### 抖音罗盘（25 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`douyin_compass_get_product_details`](../src/tools/douyin-compass.ts#L122)（122） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`douyin_compass_get_product_core_metrics`](../src/tools/douyin-compass.ts#L134)（134） | 保留 | 同指标上期与同行参考可以同时返回 |
| [`douyin_compass_list_product_sales_breakdown`](../src/tools/douyin-compass.ts#L150)（150） | 保留 | SKU/渠道是同一商品销售的分组维度，允许合并 |
| [`douyin_compass_get_product_sku_trend`](../src/tools/douyin-compass.ts#L170)（170） | 保留 | 一到两个指标共用同一 SKU 时间序列 |
| [`douyin_compass_list_short_videos`](../src/tools/douyin-compass.ts#L186)（186） | 保留 | 自营/合作仍是同类短视频效果查询 |
| [`douyin_compass_list_current_live_rooms`](../src/tools/douyin-compass.ts#L210)（210） | 保留 | current 指正在直播，保留业务实时性 |
| [`douyin_compass_get_recent_live_room`](../src/tools/douyin-compass.ts#L221)（221） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`douyin_compass_list_live_authors`](../src/tools/douyin-compass.ts#L228)（228） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_get_live_overview_metrics`](../src/tools/douyin-compass.ts#L241)（241） | 保留 | trend_metrics 是可选趋势指标目录，不是捆绑趋势数据 |
| [`douyin_compass_get_live_overview_trend`](../src/tools/douyin-compass.ts#L249)（249） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`douyin_compass_get_live_account_distribution`](../src/tools/douyin-compass.ts#L260)（260） | 保留 | 一个明确业务对象的属性或详情查询 |
| [`douyin_compass_list_live_room_reports`](../src/tools/douyin-compass.ts#L274)（274） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_list_products`](../src/tools/douyin-compass.ts#L289)（289） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_get_shop_transactions`](../src/tools/douyin-compass.ts#L309)（309） | 保留 | 版本和经营方式不改变店铺成交查询目的 |
| [`douyin_compass_get_product_traffic`](../src/tools/douyin-compass.ts#L319)（319） | 保留 | trend_metrics 为指标目录，实际趋势已有独立入口 |
| [`douyin_compass_get_product_traffic_trend`](../src/tools/douyin-compass.ts#L328)（328） | 保留 | 同一对象的时间序列/时间粒度查询，语义明确 |
| [`douyin_compass_get_product_traffic_source_funnel`](../src/tools/douyin-compass.ts#L339)（339） | 保留 | 阶段规模和转化率共同构成一个漏斗 |
| [`douyin_compass_list_product_traffic_sources`](../src/tools/douyin-compass.ts#L347)（347） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_get_product_traffic_loss`](../src/tools/douyin-compass.ts#L365)（365） | 保留 | 查询目的单一，相关附属字段未形成明显跨业务任务 |
| [`douyin_compass_list_product_traffic_loss_categories`](../src/tools/douyin-compass.ts#L374)（374） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_list_product_traffic_loss_products`](../src/tools/douyin-compass.ts#L384)（384） | 保留 | 竞品与本店同类商品属于流失去向比较 |
| [`douyin_compass_list_product_traffic_conversion_filters`](../src/tools/douyin-compass.ts#L400)（400） | 保留 | 为同类转化查询发现合法筛选对象 |
| [`douyin_compass_list_product_traffic_conversions`](../src/tools/douyin-compass.ts#L413)（413） | 保留 | 载体和对象是转化明细的筛选维度 |
| [`douyin_compass_list_activities`](../src/tools/douyin-compass.ts#L431)（431） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_compass_get_activity_overview`](../src/tools/douyin-compass.ts#L444)（444） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |

### 抖店飞鸽（7 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`douyin_shop_get_customer_service_overview`](../src/tools/douyin-feige.ts#L81)（81） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`douyin_shop_get_customer_service_daily`](../src/tools/douyin-feige.ts#L89)（89） | 保留 | 日粒度客服表现；可与 hourly 参数化，但无须本轮强合 |
| [`douyin_shop_get_customer_service_hourly`](../src/tools/douyin-feige.ts#L96)（96） | 保留 | 小时粒度客服表现；授权/可用期区别不能丢失 |
| [`douyin_shop_list_customer_service_groups`](../src/tools/douyin-feige.ts#L105)（105） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_shop_get_customer_service_performance_overview`](../src/tools/douyin-feige.ts#L114)（114） | 保留 | 漏斗、时长和趋势共同描述客服绩效，可保留 |
| [`douyin_shop_get_customer_service_staff_performance`](../src/tools/douyin-feige.ts#L124)（124） | 保留 | 人员绩效和同范围全店参考可同时返回 |
| [`douyin_shop_get_customer_service_group_performance`](../src/tools/douyin-feige.ts#L140)（140） | 保留 | 组指标及成员身份是同一分组绩效对象；权限区别明确 |

### 抖店库存与售后（2 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`douyin_shop_list_sku_inventory`](../src/tools/douyin-shop-inventory.ts#L9)（9） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_shop_list_after_sales`](../src/tools/douyin-shop-aftersales.ts#L9)（9） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |

### 巨量千川（18 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`douyin_qianchuan_list_materials`](../src/tools/qianchuan-material.ts#L142)（142） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_list_material_related_plans`](../src/tools/qianchuan-material.ts#L157)（157） | 保留 | 直播/商品是素材关联计划的目标分类 |
| [`douyin_qianchuan_list_roi2_materials`](../src/tools/qianchuan-material.ts#L167)（167） | 保留 | 素材类型、目标、新旧版仍是素材效果查询 |
| [`douyin_qianchuan_list_roi2_material_related_plans`](../src/tools/qianchuan-material.ts#L182)（182） | 保留 | 关联计划独立于关联商品；版本分支可内部统一 |
| [`douyin_qianchuan_list_roi2_material_related_products`](../src/tools/qianchuan-material.ts#L189)（189） | 保留 | 关联商品独立于计划列表，不强制捆绑返回 |
| [`douyin_qianchuan_list_roi2_products`](../src/tools/qianchuan-material.ts#L198)（198） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_list_roi2_product_anchors`](../src/tools/qianchuan-material.ts#L211)（211） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_get_roi2_product_detail_overview`](../src/tools/qianchuan-material.ts#L223)（223） | 保留 | 同商品同范围汇总、趋势与对照可组合 |
| [`douyin_qianchuan_list_roi2_product_detail_breakdown`](../src/tools/qianchuan-material.ts#L239)（239） | 保留 | anchor/plan/material 是商品效果归因维度，kind 已区分 |
| [`douyin_qianchuan_list_roi2_live_anchors`](../src/tools/qianchuan-material.ts#L260)（260） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_list_roi2_live_sessions`](../src/tools/qianchuan-material.ts#L269)（269） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_list_roi2_current_live_sessions`](../src/tools/qianchuan-material.ts#L281)（281） | 保留 | current 指正在直播的业务状态，不是当前浏览器页面 |
| [`douyin_qianchuan_get_roi2_live_core`](../src/tools/qianchuan-material.ts#L293)（293） | 保留 | 直播核心指标及上期对照语义一致 |
| [`douyin_qianchuan_get_roi2_live_core_trend`](../src/tools/qianchuan-material.ts#L302)（302） | 保留 | 同一指标按日/小时/五分钟取趋势，可参数化 |
| [`douyin_qianchuan_get_roi2_live_funnel`](../src/tools/qianchuan-material.ts#L313)（313） | 保留 | 同一分析范围的指标组，未见需按指标拆分 |
| [`douyin_qianchuan_get_promotion_account_effect`](../src/tools/qianchuan-material.ts#L324)（324） | 保留 | 同账户投放效果总计和时间序列可组合 |
| [`douyin_qianchuan_list_promotion_product_plans`](../src/tools/qianchuan-material.ts#L335)（335） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`douyin_qianchuan_list_promotion_product_plan_effects`](../src/tools/qianchuan-material.ts#L344)（344） | 保留 | 每个计划的指标与日/时数据属同一效果查询 |

### 淘宝星河（1 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`taobao_star_list_orders`](../src/tools/taobao-star.ts#L84)（84） | 保留 | 订单目录提供后续 order_id；状态/角色是业务筛选 |

### 数据银行（4 项）

| 当前工具／注册位置 | 结论 | 语义边界与处理建议 |
|---|---|---|
| [`taobao_databank_list_brands`](../src/tools/databank-assets.ts#L137)（137） | 保留 | 一个明确业务集合的目录/明细，筛选和分页合理 |
| [`taobao_databank_list_purchased_member_reports`](../src/tools/databank-assets.ts#L159)（159） | 保留 | 目录查询本身原子；报告数据消费缺口见已删项，不因此再删目录 |
| [`taobao_databank_list_commodity_analysis_reports`](../src/tools/databank-assets.ts#L174)（174） | 保留 | 自定义商品报告目录；类型/状态/排序都是目录条件 |
| [`taobao_databank_list_item_sets`](../src/tools/databank-assets.ts#L191)（191） | 保留 | 商品集目录不等于集合规则，规则能力需按旧清单补齐 |

## 实施记录

用户批准按本报告实施，并补充确认：**联盟结算三项先标记待授权，完成其余项。** 以下旧入口均不恢复原名称或页面读取行为；新入口通过已登记平台会话发出浏览器原生请求。

### 现有工具调整

| 审查项 | 实际入口与变化 |
|---|---|
| C1 | `get_wxt_overview`、`wxt_compare_scene_summary` 合入 `wxt_get_scene_summary`；`scenes` 多场景，`mode` 支持实时、结算或两者 |
| C2 | `get_wxt_plans` 合入 `wxt_list_campaign_page`；多场景、商品筛选、每场景有界页数、身份/日期/模式固定的续页 |
| C3 | `dmp_boom_get_item_info`、`dmp_insight_get_new_product_profile` 合入 `dmp_insight_get_item_info`；完整商品卡与新品字段同时返回 |
| C4 | `dmp_boom_get_item_labels` 合入 `dmp_insight_get_labels` |
| C5 | `dmp_insight_get_traffic_trend` 合入带商品归属校验的 `dmp_insight_get_traffic_chart` |
| A1 | 流量、人群、关键词组合工具删除无效日期/分页/标杆等参数，实际生效参数在达摩盘契约列明 |
| A2 | `dmp_insight_get_channel_analysis` 退出公开目录；渠道分布参数化保留，会员价值差异单独查询 |
| A3 | 关键词分页仅区分已投放/未投放；新增 `dmp_insight_list_promoted_items` 保存商品字段，关键词组合不再夹带商品列表 |
| A4 | 资产流动组合通过 `sections` 选择诊断/概况/指定方向渠道，默认仅概况；同行分页与渠道贡献使用各自工具，无重复别名 |

### 旧能力恢复去向

| 旧能力（省略平台前缀和 current） | 新入口 |
|---|---|
| 数据银行 consumer_assets | `taobao_databank_get_consumer_assets` |
| consumer_asset_trend | `taobao_databank_get_consumer_asset_trend` |
| category_assets | `taobao_databank_list_category_assets` |
| category_asset_detail | `taobao_databank_get_category_asset_detail` |
| category_consumer_overlap | `taobao_databank_get_category_consumer_overlap` |
| opportunity_audiences | `taobao_databank_get_opportunity_audiences` |
| industry_ranking | `taobao_databank_list_industry_rankings` |
| journey_trend | `taobao_databank_get_journey_trend` |
| asset_flow_cohorts | `taobao_databank_get_asset_flow_cohorts` |
| asset_flow_transitions | `taobao_databank_get_asset_flow_transitions` |
| campaign_crowds | `taobao_databank_list_campaign_crowds` |
| marketing_crowd_insight | `taobao_databank_get_marketing_crowd_availability`，只承诺覆盖与可分析状态，不称完整效果报告 |
| campaign_crowd_source | `taobao_databank_get_campaign_crowd_source` |
| campaign_calendar | `taobao_databank_list_campaign_calendar` |
| commodity_report_items | `taobao_databank_list_commodity_report_items` |
| item_set_rules | `taobao_databank_get_item_set_rules` |
| 星河 order_effect | `taobao_star_get_order_effect` |
| order_effect_details | `taobao_star_list_order_effect_details` |
| order_content_links | `taobao_star_list_order_content_links` |
| order_feed_products | `taobao_star_list_order_feed_products` |
| order_talents | `taobao_star_list_order_talents` |
| order_creator_info | `taobao_star_list_order_creator_info` |
| order_search_words | `taobao_star_list_order_search_words` |
| order_top_items | `taobao_star_list_order_top_items` |
| order_conversion | `taobao_star_get_order_conversion` |
| order_goods_conversion | `taobao_star_get_order_goods_conversion`，全店 TOP 另用 `taobao_star_list_order_shop_top_items` |
| order_crowd_funnel | `taobao_star_get_order_crowd_funnel` |
| order_crowd_search | `taobao_star_get_order_crowd_search` |
| order_crowd_portrait | `taobao_star_get_order_crowd_portrait` |

新契约分别见[万相台](tool-contracts/wxt.md)、[达摩盘](tool-contracts/dmp-cdp.md)、[数据银行](tool-contracts/databank-native.md)、[星河](tool-contracts/taobao-star-native.md)。星河报表统一采用 `get_order_*` 或 `list_order_*`，参数为业务订单与筛选，不读取当前页。

### 暂缓与验证边界

- 联盟商家账户明细、已结算订单、退款订单：**待授权**。旧实现仅有页面表格解析，当前子账号被平台拒绝准入，没有结算接口协议与正向证据，不恢复公开入口。后续具备结算权限后继续按原生接口重建。
- 数据银行类目资产规模：仍为 EXPERIMENT。未证明与类目资产口径等价，不能宣称已合并或恢复。
- 原 13 项 DEFER 和 13 项 NO-GO 保持原决策。全部 59 个旧名称继续禁止注册。
- 数据银行和星河以官网脚本协议及受控接口验证实现；官方数据银行品牌权限尚未核验，星河账号待角色选择。受控成功不等于官方账号业务取数通过，也不扩充为单次登录互通证明。

### 完成验证

- MCP `tools/list`：**228 个公开工具**，由 205 基线收敛 8 个旧入口、新增 31 个入口组成（数据银行 16、星河 14、达摩盘商品分页 1）。未恢复当前页通用工具，也没有丢失原报告要求保留的其余业务入口。
- 构建与契约：228 个最小请求通过（星河额外执行运行时条件校验），227 个工具映射业务契约，188 个结构化输出与 39 个 JSON 文本输出具备通过校验的成功示例；余下 1 个为本地 Python 分析。公共 schema 不含 tab、target、browser、window 或 CDP 定位参数。
- 完整单元回归：**50 个文件、467 项通过**。覆盖合并后语义、无效参数拒绝、身份固定、分页一致性、原生响应范围、人群归属与 `.env` 初始化。
- 真实 Chrome 受控回归：万相台/达摩盘 **6 个用例通过**（万相台主用例 350 多次 MCP 调用）；数据银行 **5 个用例通过**，覆盖全部 16 新入口；星河 **5 个用例通过**，另有 **55 项原生协议单测**。这些是本地 HTTPS/接口 fixture，不代表官网权限取数已通过。
- npm 打包安装验证通过：编译入口与独立安装后的入口都能启动，11 个 skill 资源、规范化工具及新增契约文档完整。
- 三轮隔离只读复审完成，无剩余阻塞。修复了星河模式参数/筛选/日期/响应范围/目标人群校验、数据银行单实体回显校验、环境初始化顺序；额外修正活动人群空页状态。

原 205 项附录与旧 59 项表保留为审查时快照，源码行号对应基线，不用其旧注册位置推断当前公开目录。本轮未修改官方登录授权状态，未新增跨平台凭据搬运。

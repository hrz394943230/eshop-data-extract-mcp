# eshop-mcp

> 当前版本仅对外开放淘宝／天猫前后台及抖音工具。京东、拼多多、小红书暂不注册到 MCP，登录与 Cookie／登录状态查询也不接受这些平台；相关实现和契约保留，待真实平台验证后再开放。

<div align="center">

**为 AI 助手提供淘宝/天猫生态结构化数据接口的 MCP Server**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue)](https://www.typescriptlang.org/)

覆盖消费者视角（C 端搜索、商品详情、评论、问大家）和商家视角（万相台投放数据、达摩盘人群资产与竞品分析）

[快速开始](#快速开始) • [功能特性](#功能特性) • [架构设计](#架构设计) • [使用文档](#使用文档)

</div>

---

## 功能特性

### 🔐 登录认证
- **阿里妈妈统一登录**：通过 CDP 打开 Chrome，引导用户完成 SSO 登录后自动提取万相台和达摩盘的 cookie
- **淘宝 C 端登录**：独立的淘宝登录管理，支持与阿里妈妈使用不同账号

### 🛒 消费者视角工具
| 工具 | 描述 |
|------|------|
| `tb_search` | 淘宝关键词搜索，支持排序（综合/销量/价格）和价格筛选 |
| `tb_item_detail` | 按商品 ID 请求详情、店铺、销量、SKU 和媒体接口 |
| `tb_item_reviews` | 获取商品评论，支持好/中/差评和有图筛选，自动翻页（最多100条） |
| `tb_item_qa` | 获取最多 50 个「问大家」问题，支持展开每个问题的回答 |

详见[淘宝／天猫消费者工具契约](docs/tool-contracts/taobao-consumer.md)。

### 📊 商家视角工具

#### 生意参谋

支持从当前已登录店铺读取 38 个经营、商品、流量、市场和竞店报表。使用 `login` 登记生意参谋标签。参数、结果示例和真实账号验收命令见[生意参谋工具契约](docs/tool-contracts/sycm.md)。

#### 万相台（WXT）

通过同一已登记 Chrome 会话提供 26 个只读工具，覆盖账户与场景、计划与单元、计划组、人群、关键词、创意和操作记录。支持实时／结算对比、关键词小时报表和分页续读；连续取数时保留当前文档的 CSRF 凭据，并校验账号与报表归属。完整参数与返回契约见[万相台工具契约](docs/tool-contracts/wxt.md)。

| 工具 | 描述 |
|------|------|
| `wxt_get_account` | 核对当前万相台账户和会员标识 |
| `wxt_list_marketing_scenes` | 列出当前账户的营销场景、报表别名和可用于计划组筛选的场景 |
| `wxt_get_scene_summary` | 按多个场景和日期读取实时、结算或两种口径的汇总 |
| `wxt_list_campaign_page` | 按多个场景有界分页读取计划及单元，支持商品筛选 |
| `wxt_list_campaign_group_report_page` | 分页读取计划组及效果，支持多场景、组 ID 或名称片段筛选 |
| `wxt_get_campaign_detail` | 按计划 ID 直接读取预算、投放状态、出价设置及所属计划组 |
| `wxt_get_campaign_adgroups` | 按计划 ID 查找推广单元和素材关联，支持续查 |
| `wxt_list_adgroup_report_page` | 按计划或单元分页读取推广单元状态、关联素材和效果指标 |
| `wxt_get_adgroup_detail` | 按计划和单元 ID 读取投放状态、素材及智能调价配置 |
| `wxt_list_operation_logs` | 按场景、日期和推广对象分页读取操作记录 |
| `wxt_get_crowd_bindings` | 读取指定计划或推广单元的人群绑定、投放状态和溢价 |
| `wxt_list_creative_page` | 按计划或推广单元分页读取创意、素材、审核状态和效果指标 |
| `wxt_list_custom_creative_materials` | 读取推广单元自定义创意素材的曝光和点击率 |
| `wxt_get_personalized_creative_summary` | 读取个性化创意的整体和店铺新客效果 |
| `wxt_get_creative_material_content` | 读取自定义创意素材内容洞察和说明 |
| `wxt_get_creative_material_interest_words` | 读取关键词推广创意素材的搜索兴趣词聚类和点击率 |
| `wxt_list_keyword_page` | 按计划或推广单元分页读取关键词、状态、出价、质量分和效果指标 |
| `wxt_list_negative_keywords` | 读取计划或推广单元配置的屏蔽词和匹配规则 |
| `wxt_get_keyword_hourly_report` | 读取单个关键词当天逐小时的实时效果 |
| `wxt_list_campaign_trend_topics` | 分页读取关键词推广的趋势主题及效果 |
| `wxt_list_campaign_trend_keywords` | 读取关键词推广按成交金额排名的前十个趋势词 |
| `wxt_list_potential_keywords` | 读取推广单元流量智选的潜力词及效果 |
| `wxt_list_crowd_report_page` | 按计划或推广单元分页读取推广人群的状态、出价、溢价和效果指标 |

这些工具复用已登记的万相台会话请求接口，无需提供或选择浏览器标签。详见[万相台工具契约](docs/tool-contracts/wxt.md)。

#### 达摩盘（DMP）
- **店铺管理**：商品类目列表、商品筛选（按类目/关键词/生命周期）
- **商品洞察**：生命周期分析、人群资产（OVITRW 六层）、成长诊断
- **竞争分析**：竞品识别、人群流向分析、竞争力诊断
- **对比报表**：关键经营指标、推广场景效果、人群结构对比
- **流动报表**：单独读取资产流动诊断、流动概况、渠道贡献和竞品流转分页
- **单品流量图表**：返回指标名称、显示格式和按日期索引的趋势值
- **全店货品概览**：读取经营指标、环比、货品结构及可选同行同层对照
- **店铺新品成长监控**：读取规模、冷启、打爆、广告消耗、类目与平台洞察，查看逐日或逐月趋势及去年同期
- **店铺渠道人群分析**：读取授权类目、渠道人群总览、一级与二级渠道分布及投放漏斗
- **叶子类目报表**：分页读取类目经营数据、推广消耗和市场指标
- **类目详情**：读取推广 ROI、货品成长阶段和价格带占比趋势
- **类目渠道分析**：按一级投放场景读取推广指标，可选归因模型与累计天数
- **叶子类目人群画像**：读取渠道、行为、覆盖量与标签占比，可与另一类目或本店单品对比
- **SPU 洞察**：按店铺目录选择 SPU，读取关联商品、资产构成与趋势、活跃触点、流动渠道树、同行明细及分层与机会人群
- **市场分析**：读取市场机会概览、货品与人群增长、细分赛道及高潜人群的榜单、详情和关联排行，以及支持价格带、商品属性和人群筛选的店铺与商品榜单
- 可独立读取单品流量指标、流量趋势、流量渠道和关键词概览
- `dmp_insight_compare_asset_flow` 按同一截止日和周期读取本品与标杆的流动概况
- `dmp_insight_compare_asset_transfer_channels` 按同一方向、截止日和周期读取两侧的流动渠道
- `dmp_insight_get_item_info` 返回完整商品卡以及新品标记、生命周期、潜力等级和扶持权益
- `dmp_insight_get_related_audience` 读取单品关联人群占比和二级类目兴趣度
- `dmp_list_benchmark_pools` 读取商品或 SPU 标杆池目录及自定义配额

达摩盘数据通过已登记商家会话请求接口，无需选择或保持浏览器标签，现有入参与返回口径见[达摩盘 CDP 兼容说明](docs/tool-contracts/dmp-cdp.md)。

#### 商家业务接口

当前开放淘宝／天猫和抖音的商家业务工具。“读取当前页”类入口已移除；保留的接口工具见[商家报表契约](docs/tool-contracts/merchant-current-report.md)。

`douyin_compass_list_activities` 读取罗盘经营版活动大屏的活动目录，`douyin_compass_get_activity_overview` 读取当前店铺的累计支付金额、商品曝光人数和成交订单数。两者使用 `login` 登记的商家会话。 [罗盘活动大屏契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘活动大屏)

`douyin_compass_get_shop_transactions` 读取店铺成交与退款指标，`douyin_compass_get_product_traffic` 和 `douyin_compass_get_product_traffic_trend` 读取商品流量概览和趋势。日期与指标范围按各报表的罗盘配置核对。 [成交与商品流量契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘店铺成交与商品流量)

`douyin_compass_get_product_traffic_source_funnel` 读取曝光、点击与成交漏斗。`douyin_compass_list_product_traffic_sources` 读取自营商品卡渠道、自营直播和短视频及合作达人明细。 [商品流量来源契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘商品流量来源)

罗盘商品流量去向支持整体流失、去向类目、按类目分页读取去向商品和本店同类目商品。 [商品流量去向契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘商品流量去向)

罗盘商品流量转化支持先查可选的直播间、短视频、达人或商品卡渠道，再分页读取对应单品的曝光、点击和成交。 [商品流量转化契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘商品流量转化)

`douyin_compass_list_products` 在经营版商品列表分页读取商品及店铺已配置的指标，可按商品名或 ID、销售方式、载体和终端筛选。 [罗盘商品列表契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘商品列表)

罗盘商品详情工具读取当前商品资料、核心指标、上周期对照与同行参考。可按 SKU 或渠道分页读取销售与占比，并按 SKU 下钻到销售趋势。 [罗盘商品详情契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘商品详情)

罗盘直播概览可分页读取平台当前可见的正在直播场次，也可查询近一场直播及成交、观看和时长。 [罗盘直播概览契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘直播概览)

罗盘直播历史报表支持查询授权账号目录、核心指标、趋势、自营与合作构成，并分页读取历史场次。 [罗盘直播历史报表契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘直播历史报表)

`douyin_compass_list_short_videos` 分页读取自营和合作短视频及店铺配置的指标，支持按发布时间、挂车和投放属性筛选。 [罗盘短视频契约](docs/tool-contracts/merchant-current-report.md#抖音罗盘短视频列表)

`douyin_shop_get_customer_service_overview`、`douyin_shop_get_customer_service_daily` 和 `douyin_shop_get_customer_service_hourly` 读取飞鸽店铺的客服概览、每日和小时明细。通过 `login({"platform":"douyin"})` 或选择子平台 `douyin_feige` 独立登记飞鸽会话，默认统计最近七个完整日。当天小时报表需要当前店铺开通。 [飞鸽客服报表契约](docs/tool-contracts/merchant-current-report.md#抖店飞鸽店铺客服数据)

登记 `douyin_feige` 会话后，可读取客服分组目录、人员绩效、分组绩效和含接待漏斗与在线时长的绩效总览。绩效默认统计当天，仅本人权限的账号可查询个人绩效与可见分组。 [飞鸽客服绩效契约](docs/tool-contracts/merchant-current-report.md#飞鸽客服人员和分组) · [绩效总览](docs/tool-contracts/merchant-current-report.md#飞鸽客服绩效总览)

<details>
<summary>待验证平台实现（京东、拼多多、小红书，当前不对外开放）</summary>

以下仅保留实现说明，当前版本无法通过 MCP 调用。

打开小红书笔记后，可用 `xhs_read_current_note` 读取正文、图片和互动数，用 `xhs_read_current_note_comments` 读取已加载的评论和已展开回复。 [小红书当前笔记契约](docs/tool-contracts/cdp-first-batch.md#小红书当前笔记)

在灵犀「搜索洞察」登记商家会话后，可读取授权类目、数据截止日、搜索上下游词、长尾词榜及需求属性的占比和趋势。 [灵犀搜索洞察契约](docs/tool-contracts/merchant-current-report.md#小红书灵犀搜索洞察)

在蒲公英「内容广场」登记品牌或代理商会话后，可读取关键词热度、笔记榜及单篇笔记互动。 [蒲公英内容广场契约](docs/tool-contracts/merchant-current-report.md#小红书蒲公英内容广场)

在京准通首页登记商家会话后，可核对当前广告账号及所属主账号，并读取总花费、快车、全站营销与站外广告的花费。 [京准通首页契约](docs/tool-contracts/merchant-current-report.md#京准通首页账号和投放花费)

京准通消费记录沿用财务记录中选定的日期、账号和资金类型，读取账单流水及筛选合计。页面开放查看详情时，可按流水读取广告计费明细或消息营销订单号。 [消费记录契约](docs/tool-contracts/merchant-current-report.md#京准通消费记录) · [流水详情契约](docs/tool-contracts/merchant-current-report.md#京准通消费流水详情)

京准通快车账户、推广计划、单元、创意、关键词、人群、商品定向、流量包和门店报表沿用当前标签的日期、账户范围和归因口径，支持指定页码。订单明细报表可读取逐 SKU 的广告归因订单。 [快车报表契约](docs/tool-contracts/merchant-current-report.md#京准通快车账户报表) · [定向与流量包契约](docs/tool-contracts/merchant-current-report.md#京准通快车人群商品定向和流量包报表) · [门店报表契约](docs/tool-contracts/merchant-current-report.md#京准通快车门店报表) · [归因订单明细契约](docs/tool-contracts/merchant-current-report.md#京准通快车归因订单明细)

京准通全站营销可读取账户、单品、新品及全店推广的花费和成交汇总，并从效果报表读取分 SKU 的广告归因订单明细。 [全站营销报表契约](docs/tool-contracts/merchant-current-report.md#京准通全站营销报表)

京准通门店推广报表可按所选城市、门店和账户范围读取汇总、趋势，以及按天、按计划或按门店分组的明细。 [门店推广报表契约](docs/tool-contracts/merchant-current-report.md#京准通门店推广报表)

京准通站外广告可读取当前媒体与维度的投放报表、期间对比及效果报表中的分 SKU 归因订单。 [站外广告报表契约](docs/tool-contracts/merchant-current-report.md#京准通站外广告报表)

拼多多推广中心支持核对当前店铺、读取投放汇总及分日分时数据、分页读取推广单元、查看单个推广详情，以及读取每日账户流水和月账单。 [商品推广报表](docs/tool-contracts/merchant-current-report.md#拼多多商品推广概览与单元报表) · [每日账户流水](docs/tool-contracts/merchant-current-report.md#拼多多每日账户流水) · [推广账户月账单](docs/tool-contracts/merchant-current-report.md#拼多多推广账户月账单)

直播推广支持店铺汇总、分日分时指标，以及推广直播间和直播场次分页，沿用推广中心的商家会话。 [直播推广报表](docs/tool-contracts/merchant-current-report.md#拼多多直播推广报表)

直播推广管理支持按页读取推广状态、预算日限额、出价和期间效果指标，也可读取已打开推广的详情配置、效果趋势、对比期、直播场次、今日推广诊断和操作记录。 [直播推广管理](docs/tool-contracts/merchant-current-report.md#拼多多直播推广管理) · [操作记录](docs/tool-contracts/merchant-current-report.md#拼多多直播推广操作记录)

拼多多商家后台支持登记并核对操作者和店铺，读取当前页已加载的订单、页面显示的筛选条件和分页信息。请先在 Chrome 中提交下单日期、状态等筛选并选择页码，再调用 `pdd_shop_read_current_orders`；工具接受 `tab_id` 和 `max_rows`，自动提交筛选和翻页尚待授权样本验证与接入。还可从售后列表和详情读取状态、时间、退款展示金额，以及读取能确认店铺归属的经营、流量和库存表格。 [商家后台契约](docs/tool-contracts/merchant-current-report.md#拼多多商家后台会话与当前报表) · [订单查询](docs/tool-contracts/merchant-current-report.md#拼多多商家后台当前订单) · [售后工作台](docs/tool-contracts/merchant-current-report.md#拼多多售后工作台当前列表) · [售后详情](docs/tool-contracts/merchant-current-report.md#拼多多当前售后详情)

订单详情支持读取实付、实收和可见的预估及优惠承担金额。商品列表读取价格区间、活动价和商品总库存。已打开的规格表提供 SKU 库存、拼单价和单买价，并注明覆盖范围和可编辑字段。 [订单金额与优惠](docs/tool-contracts/merchant-current-report.md#拼多多当前订单金额与优惠) · [商品列表与 SKU 库存](docs/tool-contracts/merchant-current-report.md#拼多多商品列表与-sku-库存)

客服服务数据支持读取当前待回复人数、实时回复率和所选统计周期的咨询、接待及响应指标。 [客服服务数据](docs/tool-contracts/merchant-current-report.md#拼多多客服服务数据)

流量看板分别读取实时访客和浏览量，以及所选历史周期的流量、成团和支付转化指标。 [流量看板](docs/tool-contracts/merchant-current-report.md#拼多多流量看板)

京麦工具可核对当前业务主体，读取商品列表可确认的 SKU 库存，以及订单查询与跟踪页的订单号和可见金额。 [京麦会话与取数契约](docs/tool-contracts/merchant-current-report.md#京麦会话商品和订单)

在新版京东商智「流量概况」登记商家会话后，可核对供应商或店铺身份，按当前筛选读取流量、加购和成交的汇总及趋势。 [商智流量概况契约](docs/tool-contracts/merchant-current-report.md#京东商智流量概况)

新版商智「流量来源」支持读取场域渠道目录和素材来源，并按当前筛选下钻渠道或查询单个来源的分段趋势。 [商智流量来源契约](docs/tool-contracts/merchant-current-report.md#京东商智流量来源)

从「流量来源」打开一个渠道或素材的详情页后，可读取来源明细及 SPU、SKU 商品归因效果。 [商智来源详情契约](docs/tool-contracts/merchant-current-report.md#京东商智来源明细和商品效果)

`jd_shangzhi_get_trade_overview`、`jd_shangzhi_get_trade_trend` 读取交易概况当前汇总和趋势，分别提供成交子单数及商品件数等指标。 [商智交易概况契约](docs/tool-contracts/merchant-current-report.md#京东商智交易概况)

`jd_shangzhi_list_promotions`、`jd_shangzhi_get_promotion_overview`、`jd_shangzhi_get_promotion_trend` 读取大促作战室向当前商家身份开放的活动、统计区间及指标。 [商智大促作战室契约](docs/tool-contracts/merchant-current-report.md#京东商智大促作战室)

</details>

`douyin_qianchuan_list_materials` 读取千川广告账户的视频、图片、标题和图文素材及投放指标，`douyin_qianchuan_list_material_related_plans` 查询素材关联的直播与商品计划。全域投放工具读取素材与直播画面，并分页查询关联计划与商品。这些工具共用商家登录。旧版全域报表传 `version: "v2"`。 [千川素材报表契约](docs/tool-contracts/merchant-current-report.md#巨量千川素材与关联计划)

`douyin_qianchuan_get_promotion_account_effect` 读取乘方账户总计、对照周期及分日或分时指标。`douyin_qianchuan_list_promotion_product_plans` 分页读取商品推广计划的筛选目录，`douyin_qianchuan_list_promotion_product_plan_effects` 读取这些计划的投放指标及时间下钻。 [千川账户效果和商品计划契约](docs/tool-contracts/merchant-current-report.md#千川乘方账户效果和商品推广计划)

`douyin_qianchuan_list_roi2_products` 按千川全域投放商品分析的独立产出日读取商品指标和总计，支持官网商品搜索、排序和分页。 [千川全域商品报表契约](docs/tool-contracts/merchant-current-report.md#千川全域投放商品分析)

`douyin_qianchuan_get_roi2_product_detail_overview` 读取指定商品的投放汇总、分日或分时数据及对照期指标，支持素材和抖音号筛选。 [千川商品详情概览契约](docs/tool-contracts/merchant-current-report.md#千川全域投放商品详情概览)

`douyin_qianchuan_list_roi2_product_anchors` 查找商品分析使用的带货抖音号内部 ID。`douyin_qianchuan_list_roi2_product_detail_breakdown` 分页读取指定商品按抖音号、投放计划或素材划分的指标和时间下钻。 [千川商品分组明细契约](docs/tool-contracts/merchant-current-report.md#千川商品全域投放分组明细)

`douyin_qianchuan_list_roi2_live_anchors` 查询直播分析可选的抖音号。将返回的 `anchor_id` 传给 `douyin_qianchuan_list_roi2_live_sessions`，可读取该账号的已结束直播场次、投放指标和平台汇总。 [千川全域直播报表契约](docs/tool-contracts/merchant-current-report.md#千川全域投放直播分析)

`douyin_qianchuan_list_roi2_current_live_sessions` 读取当前广告账户正在直播的场次快照，包括直播间 ID、抖音展示号、开播时间和直播时长。 [正在直播场次契约](docs/tool-contracts/merchant-current-report.md#千川正在直播场次)

`douyin_qianchuan_get_roi2_live_core` 读取指定抖音号的直播核心数据与上一等长周期对照。`douyin_qianchuan_get_roi2_live_core_trend` 按日、小时或五分钟读取核心指标趋势。 [千川直播核心指标契约](docs/tool-contracts/merchant-current-report.md#千川直播核心数据与趋势)

`douyin_qianchuan_get_roi2_live_funnel` 读取指定抖音号的流量承接漏斗，返回平台定义的阶段指标、转化率和取值来源。 [千川直播流量承接契约](docs/tool-contracts/merchant-current-report.md#千川直播流量承接)

生意参谋支持实时和历史经营、同行基准、流量及商品表现，以及市场普惠版的类目、排行、属性和竞店数据。所有工具复用同一个已登记的 Chrome 商家会话。 [生意参谋工具契约](docs/tool-contracts/merchant-current-report.md#生意参谋原生接口) · [真实店铺验收范围](docs/tool-contracts/platform-validation.md#生意参谋-9)

### 🐍 数据分析
- **run_python_on_data**：在 E2B 隔离沙箱中执行 Python 代码（预装 pandas/numpy/matplotlib 等）

---

## 快速开始

### 前置要求
- Node.js >= 18
- Google Chrome（平台登录和取数需要）

### 通过 npx 使用

在 MCP 客户端配置中添加：

```json
{
  "mcpServers": {
    "eshop": {
      "command": "npx",
      "args": ["-y", "eshop-mcp@latest"]
    }
  }
}
```

如需配置环境变量：

```json
{
  "mcpServers": {
    "eshop": {
      "command": "npx",
      "args": ["-y", "eshop-mcp@latest"],
      "env": {
        "CDP_PORT": "9222",
        "CHROME_USER_DATA_DIR": "~/ChromeDebug",
        "ESHOP_MCP_TRUNCATE": "false"
      }
    }
  }
}
```

### 配置

本地开发时可在项目根目录创建 `.env` 文件；通过 MCP 客户端使用 npx 时，推荐在客户端配置的 `env` 中设置：

```bash
# Chrome DevTools Protocol 端口
CDP_PORT=9222

# Chrome 用户数据目录
CHROME_USER_DATA_DIR=~/ChromeDebug

# 数据存储目录
# ESHOP_MCP_DATA_DIR=~/.eshop-mcp

# 输出截断策略（默认 false 返回完整数据）
ESHOP_MCP_TRUNCATE=false

# E2B 沙箱 API Key（可选，仅 run_python_on_data 需要）
# E2B_API_KEY=your_api_key_here
```

### 本地开发

```bash
# 克隆项目
git clone https://cnb.cool/turingdistract/eshop-data-extract-mcp.git
cd eshop-data-extract-mcp

# 安装依赖
npm install

# 构建项目
npm run build

# 开发模式（热重载）
npm run dev
```

### 接入 Claude Desktop / Claude Code

如需使用本地构建产物而不是 npx：

```json
{
  "mcpServers": {
    "eshop": {
      "command": "node",
      "args": ["/path/to/eshop-data-extract-mcp/dist/index.js"]
    }
  }
}
```

---

## A2C-SMCP 业务 Skill

本服务通过 MCP 资源发布 11 份电商业务 Skill。运营人员可以提供各平台的等价数据或已有报表。SMCP Computer 发现并注册 Skill 后，Agent 用 `client:get_skills` 查找技能，用 `client:get_skill` 读取入口正文或包内参考。

每份 Skill 的根 URI 为 `skill://io.github.hrz394943230.eshop-mcp/<skill-name>`。根资源声明 `_meta.source: resources`。同一根 URI 下可枚举和读取 `SKILL.md` 与已声明参考文件，例如 `product-diagnosis/references/taobao-product.md`。

`npm run test:skills` 会构建并安装 npm 压缩包，分别通过 stdio 验证资源与现有工具。使用工单指定版本直连 Rust SDK 时，应在 MCP 客户端启动后调用 Computer 的 `restage_mcp_skills` 注册技能。下面的验收程序会执行这一步。请先为该版本建立临时检出，再从本仓库运行下面的命令。 [Rust SDK 提交 335ff5d](https://github.com/A2C-SMCP/rust-sdk/tree/335ff5d88338cd8a711b2187d101c63bb8de7b35)

```bash
eshop_sdk_dir=/path/to/temporary/rust-sdk
mkdir -p "$eshop_sdk_dir/examples"
cp scripts/verify-smcp-skills.rs "$eshop_sdk_dir/examples/verify-smcp-skills.rs"
cargo build --locked --manifest-path "$eshop_sdk_dir/Cargo.toml" --features full --example verify-smcp-skills
ESHOP_SMCP_SKILL_PROBE="$eshop_sdk_dir/target/debug/examples/verify-smcp-skills" npm run test:skills
```

---

## 架构设计

```
eshop-mcp/
├── src/
│   ├── index.ts           # MCP Server 入口
│   ├── tools/             # MCP 工具定义
│   ├── taobao/            # 淘宝 C 端 API
│   │   └── api/           # MTOP API + CDP 后端
│   ├── wxt/               # 万相台 API
│   ├── dmp/               # 达摩盘 API
│   ├── cookie/            # Cookie 管理系统
│   └── e2b/               # Python 沙箱
├── dist/                  # 编译输出
└── tests/                 # 测试文件
```

### 技术栈
- **Runtime**: Node.js (ES2022, ESM)
- **Language**: TypeScript 5.0+
- **MCP SDK**: `@modelcontextprotocol/sdk`
- **Validation**: Zod
- **Testing**: Vitest
- **Automation**: Chrome DevTools Protocol (CDP)

---

## 使用文档

### 登录与 Cookie 管理

1. **商家后台 Chrome 调试模式**（可在首次使用前手动启动）：
   ```bash
   /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
     --remote-debugging-port=9222 \
     --user-data-dir=~/ChromeDebug
   ```

2. **执行登录**：
   ```typescript
   // 阿里妈妈登录（万相台/达摩盘）
   await login({ platform: "taobao_tmall", primary_platform: "wxt", platforms: ["wxt", "dmp"] })

   // 淘宝 C 端登录（可使用不同账号）
   await login({ platform: "taobao" })
   ```

3. **Cookie 管理**：
   - 淘宝买家使用 `ESHOP_MCP_DATA_DIR/chrome-taobao-buyer` 下的独立 Chrome 配置。再次调用 `login` 会先检查该配置中的淘宝买家会话。
   - 首次可在本机 Chrome 144+ 打开 `chrome://inspect/#remote-debugging` 并启用调试，保留一个已登录的淘宝首页标签，再调用 `login {"platform":"taobao","reuse_local_chrome":true}` 并确认 Chrome 的连接提示。也可直接调用 `login {"platform":"taobao"}`，在买家窗口手动登录。
   - 返回 `waiting_for_verification` 时，在原标签完成人工验证，再用相同参数调用 `login`。
   - Cookie 通常可持续数天
   - 过期后重新调用对应登录工具即可
   - 消费者工具使用已登录页面或受控工作页。旧配置中的 `TAOBAO_BACKEND` 可以删除。显式登录和刷新由登录工具管理。

### 接口会话取数

先通过 `login` 登记对应平台身份，再以业务参数调用工具。工具自动管理内部接口会话，无需提供 `tab_id` 或维持业务标签；例如 `tb_item_detail {"item_id":"123"}`。实现及验证范围见[原生接口会话迁移](docs/api-session-migration.md)。

### DMP 工具使用顺序

```typescript
// 1. 获取商品列表（打爆路径）
dmp_boom_list_shop_items({ leaf_cate_id: 123 })

// 2. 查看商品生命周期（打爆路径）
dmp_insight_get_item_info({ item_id: "123" })

// 3. 获取对标选项（单品洞察）
dmp_insight_get_benchmark_list({ item_id: "123" })

// 4. 诊断分析（单品洞察，使用 benchmark_id）
dmp_insight_get_grow_diagnose({
  item_id: "123",
  benchmark_id: 123
})

// 5. 成功品对比（打爆路径）
dmp_boom_compare_key_metrics({
  my_item_id: "123",
  comp_item_id: "456",
  start_date: "2026-10-01",
  end_date: "2026-10-02"
})
```

---

## 注意事项

### ⚠️ 反爬风险
- 高频调用可能触发滑块验证
- 建议控制调用频率
- 遇到平台验证时，工具停止本次读取。请在 Chrome 中手动完成验证后重新调用。

### 📁 数据存储
- 工具输出数据保存在 `~/.eshop-mcp/` 目录
- 按模块分目录（`taobao/`、`wxt/`、`dmp/`）
- `ESHOP_MCP_TRUNCATE=true` 时截断输出并保存完整数据

### 🔒 隐私与安全
- Cookie 数据仅存储在本地
- 不会上传到任何远程服务器
- 请妥善保管 `.env` 文件中的敏感信息

---

## 开发指南

新增或修改任何平台登录、会话与适配器时，必须遵守[平台认证与官方 SSO 接入规范](docs/authentication.md)：复用官方 SSO，隔离买家与商家会话，分别核验身份和业务权限，并提供干净浏览器配置下的实测证据。

### 运行测试

```bash
# 单元测试
npm test

# 集成测试
npm run test:integration

# 根据编译产物核对已注册工具和契约文档
npm run check:contracts

# 测试监视模式
npm run test:watch
```

### 项目脚本

| 命令 | 描述 |
|------|------|
| `npm run build` | 编译 TypeScript |
| `npm run dev` | 开发模式（热重载） |
| `npm start` | 运行编译后的服务器 |
| `npm test` | 运行单元测试 |
| `npm run test:integration` | 运行集成测试 |
| `npm run test:release` | 当前公开能力的原生接口发布验收，含零标签与 MCP 注册链路 |
| `npm run check:contracts` | 从实际注册清单校验最小请求和输出示例。`npm run --silent check:contracts -- --json` 导出工具契约与 schema |

### 发布到 npm

本仓库通过 [GitHub Actions](.github/workflows/publish.yml) 和 npm Trusted Publishing 发布。将已验收的 `develop` 合并到 `main`，使用 `npm version` 更新 `package.json` 与 lockfile，推送对应版本 tag 后触发发布。

流水线执行单元测试、当前公开能力的 Chrome 原生接口验收（`npm run test:release`）、类型与工具契约检查，以及 npm 压缩包安装后的 MCP 启动验证。Chrome 缺失会直接失败；历史未公开平台的旧页面用例不属于发布冒烟集。完整测试文件仍保留。

例如发布已确认的版本：

```bash
npm version minor
git push origin main --follow-tags
```

发布任务使用仓库配置的 npm 可信发布身份，不依赖本地登录。发布完成后可运行 `npx -y eshop-mcp@latest`，或用 `npx -y eshop-mcp@0.2.1` 固定版本。该进程通过标准输入输出提供 MCP，启动后等待客户端请求属于正常状态。

---

## 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

---

## 许可证

本项目采用 MIT 许可证 - 详见 [LICENSE](LICENSE) 文件

---

## 相关链接

- [MCP 协议文档](https://modelcontextprotocol.io/)
- [Claude Desktop](https://claude.ai/download)
- [项目远程仓库](https://cnb.cool/turingdistract/eshop-data-extract-mcp)

---

<div align="center">

**Made with ❤️ by TuringDistract**

</div>

### 一次扫码，关联商家后台

使用 `login`，传 `{"platform":"douyin"}` 联动抖店、罗盘和巨量千川；传 `{"platform":"taobao_tmall"}` 联动已接入的淘宝天猫商家后台。首次调用打开登录页，扫码后用相同参数重试；内部自动续接原标签，无需提供标签 ID。各平台分别验证登录态，不要求属于同一家店铺。补充授权或验证会单独提示，已成功平台可继续使用。

淘宝天猫可用 `{"platform":"taobao_tmall","primary_platform":"wxt","platforms":["wxt","dmp","sycm"]}` 选择主入口和需要联动的后台。淘宝买家使用 `login({platform: "taobao"})`。平台 SSO 决定实际免扫码范围。[参数、状态与使用边界](docs/tool-contracts/merchant-current-report.md#统一商家登录)。

登录只保留 `login`，检查只保留 `check_login_status`；后者支持同样的体系及 `platforms` 筛选，省略参数检查全部。旧登录与检查工具名已移除，调用方需迁移。[完整契约](docs/tool-contracts/cdp-first-batch.md#login)。

平台开放白名单维护于 `src/platform-exposure.ts`。新增平台完成真实验收后，再同步工具注册、登录体系与契约测试；仅存在适配器不代表已对外开放。

工具业务边界调整与旧入口替代关系见[统一审查及实施记录](docs/tool-restoration-decision.md#实施记录)。数据银行原生接口见[数据银行契约](docs/tool-contracts/databank-native.md)，星河订单分析见[星河契约](docs/tool-contracts/taobao-star-native.md)。联盟结算三项待授权核验，通用“读取当前页”工具不恢复。

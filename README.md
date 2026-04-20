# eshop-data-extract-mcp

电商数据提取 MCP Server，为 AI 助手提供淘宝/天猫生态的结构化数据接口。覆盖消费者视角（C 端搜索、商品详情、评论、问大家）和商家视角（万相台投放数据、达摩盘人群资产与竞品分析）。

## 快速开始

### 前置要求

- Node.js >= 18
- pnpm（推荐）或 npm
- Google Chrome（登录功能需要）

### 安装与构建

```bash
pnpm install
pnpm build
```

### 配置

在项目根目录创建 `.env` 文件（可参考 `.env.example`）：

```bash
# Chrome DevTools Protocol 端口（默认 9222）
CDP_PORT=9222

# Chrome 用户数据目录（默认 ~/ChromeDebug）
CHROME_USER_DATA_DIR=~/ChromeDebug

# 数据存储目录（默认 ~/.eshop-mcp）
# ESHOP_MCP_DATA_DIR=~/.eshop-mcp

# 输出截断策略：true 时超长输出自动截断并保存完整数据到文件；false 时返回完整数据（默认 false）
ESHOP_MCP_TRUNCATE=false

# E2B 沙箱 API Key（仅 run_python_on_data 工具需要，可选）
# E2B_API_KEY=
```

### 启动

```bash
# 生产模式
pnpm start

# 开发模式（热重载）
pnpm dev
```

### 接入 Claude Desktop / Claude Code

在 MCP 客户端配置中添加：

```json
{
  "mcpServers": {
    "eshop-data-extract": {
      "command": "node",
      "args": ["/path/to/eshop-data-extract-mcp/dist/index.js"]
    }
  }
}
```

## 工具清单

### 登录认证

| 工具 | 描述 |
|------|------|
| `alimama_login` | 阿里妈妈生态统一登录：通过 CDP 打开 Chrome，引导用户完成 SSO 登录后自动提取万相台和达摩盘的 cookie |
| `tb_login` | 淘宝 C 端登录：通过 CDP 打开 Chrome，引导用户完成淘宝登录后自动提取 cookie（与阿里妈妈登录分开管理，支持不同账号） |

### 淘宝 C 端工具（消费者视角）

| 工具 | 描述 |
|------|------|
| `tb_search` | 淘宝关键词搜索商品列表，返回商品ID/标题/价格/销量/店铺/发货地等，支持排序（综合/销量/价格）和价格筛选 |
| `tb_item_detail` | 获取淘宝商品详情：标题、价格、主图列表、SKU文本、商品属性、详情描述图片URL |
| `tb_item_reviews` | 获取淘宝/天猫商品评论，支持好/中/差评和有图筛选，自动翻页。返回评论内容、时间、图片URL、SKU、追评。默认50条，硬上限100条 |
| `tb_item_qa` | 获取淘宝商品「问大家」数据，支持获取每个问题的全部回答。默认20条，硬上限50条 |

### 万相台（WXT）工具（商家视角）

| 工具 | 描述 |
|------|------|
| `get_wxt_overview` | 拉取万相台各场景的汇总报表数据，不做任何聚合/分类/诊断 |
| `get_wxt_plans` | 拉取万相台各场景的计划明细，支持按场景/日期/状态筛选 |

### 达摩盘（DMP）工具（商家视角）

**店铺级**

| 工具 | 描述 |
|------|------|
| `dmp_list_shop_categories` | 列出店铺所有商品类目（一级→二级→叶子类目三级结构），用于找到目标商品所在类目 |
| `dmp_list_shop_items` | 按类目/关键词/生命周期筛选店铺商品列表（分页），返回 itemId/名称/类目/生命周期/价格/近30天GMV |

**商品基础**

| 工具 | 描述 |
|------|------|
| `dmp_get_item_info` | 获取商品基础信息：生命周期阶段（冷启期→成长期→成熟期→爆品期→衰退期）、上架天数、类目名 |
| `dmp_get_item_labels` | 获取商品标签画像和 DMP 推荐的推广策略建议 |
| `dmp_get_benchmark_list` | 获取商品可用的对标选项（同行均值、TOP5%、自定义竞品等），返回 benchmarkId 供其他工具使用 |

**元数据**

| 工具 | 描述 |
|------|------|
| `dmp_get_latest_date` | 获取指定场景最新可用的数据日期（数据通常有 T+1 延迟） |

**单品洞察**

| 工具 | 描述 |
|------|------|
| `dmp_get_asset_overview` | 获取商品 OVITRW 六层人群资产概览（认知→兴趣→行动→首购→复购→至爱） |
| `dmp_get_grow_diagnose` | 获取 DMP 生成的商品成长诊断文本（当前状态 + 建议），需要 benchmark_id |
| `dmp_get_strategy_diagnose` | 诊断商品当前的推广投放策略是否合理，给出优化建议 |

**竞争分析**

| 工具 | 描述 |
|------|------|
| `dmp_get_compete_subjects` | 获取与当前商品存在人群资产争夺的竞品列表及排名。transfer_type=1 查谁在抢你的用户，=2 查用户流向谁 |
| `dmp_get_compete_diagnose` | 获取商品竞争力诊断文本（相对于对标的竞争优劣势），需要 benchmark_id |

**报表对比（竞品数据为脱敏范围值）**

| 工具 | 描述 |
|------|------|
| `dmp_compare_key_metrics` | 本品 vs 竞品关键经营指标对比（IPV、转化率、客单价、加购率等） |
| `dmp_compare_promo_scene` | 按推广场景（关键词/全站/人群等）对比本品与竞品的推广效果（展现/点击/ROI） |
| `dmp_compare_crowd` | 对比本品与竞品的人群结构（新老客占比、各人群转化率和加购率） |

### 数据分析工具

| 工具 | 描述 |
|------|------|
| `run_python_on_data` | 在 E2B 隔离沙箱中执行 Python 代码（预装 pandas/numpy/matplotlib 等），支持上传文件、生成图表。需设置 `E2B_API_KEY` |

## 注意事项

### 登录与 Cookie 管理

- **买家/卖家账号分离**：`tb_login`（淘宝 C 端）和 `alimama_login`（万相台/达摩盘）独立管理 cookie，支持使用不同账号
- **Chrome 调试模式**：登录功能需要 Chrome 以调试模式运行。首次使用前手动启动：
  ```bash
  /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222 --user-data-dir=~/ChromeDebug
  ```
- **Cookie 有效期**：淘宝登录态通常可持续数天。如遇接口报错提示登录过期，重新调用对应的 login 工具即可
- **反爬风险**：高频调用可能触发滑块验证，建议控制调用频率

### 数据存储

- 工具输出的数据文件默认保存在 `~/.eshop-mcp/` 目录下，按模块分目录（`taobao/`、`wxt/`、`dmp/`）
- 当 `ESHOP_MCP_TRUNCATE=true` 时，超长输出会截断返回摘要并将完整数据保存到文件
- 当 `ESHOP_MCP_TRUNCATE=false`（默认）时，返回完整数据，不截断不保存

### DMP 工具使用顺序

DMP 工具间存在依赖关系，推荐调用顺序：

1. `dmp_list_shop_items` → 获取商品 `item_id`
2. `dmp_get_item_info` → 了解商品生命周期
3. `dmp_get_benchmark_list` → 获取 `benchmark_id`
4. 使用 `benchmark_id` 调用诊断类工具（`dmp_get_grow_diagnose` / `dmp_get_compete_diagnose`）
5. 竞品对比类工具需要同时传入 `my_item_id` 和 `comp_item_id`

### E2B Python 沙箱

- 需要单独申请 [E2B API Key](https://e2b.dev)
- 首次调用会触发沙箱模板构建，耗时 1-2 分钟
- 预装依赖：pandas、numpy、pyarrow、openpyxl、matplotlib、seaborn（支持中文字体）

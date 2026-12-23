# eshop-mcp

[![npm version](https://img.shields.io/npm/v/eshop-mcp)](https://www.npmjs.com/package/eshop-mcp)
[![Publish](https://github.com/hrz394943230/eshop-data-extract-mcp/actions/workflows/publish.yml/badge.svg)](https://github.com/hrz394943230/eshop-data-extract-mcp/actions/workflows/publish.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

为 AI 助手提供淘宝／天猫与抖音电商数据的 **MCP Server**。覆盖买家商品查询、商家经营分析、广告投放、人群资产和内容效果，通过本机 Chrome 复用平台官方登录态，以业务参数请求数据。

工具调用无需传入 `tab_id`、浏览器实例或窗口信息。浏览器连接、会话与工作页由服务内部管理；平台取数仍需要本机 Chrome 和具备相应权限的账号。

[快速开始](#快速开始) · [登录与取数](#登录与取数) · [能力范围](#能力范围) · [配置](#配置) · [常见问题](#常见问题) · [开发与贡献](#开发与贡献)

## 快速开始

### 环境要求

- Node.js **18 或更高版本**，以及随 Node.js 安装的 npm／npx。
- 支持 **MCP stdio** 的客户端。
- 本机 Google Chrome；首次登录需要能够操作浏览器并完成扫码或安全验证。

### 配置 MCP 客户端

将以下配置添加到客户端的 MCP 配置中，然后重新连接服务。不同客户端的配置入口与外层结构可能不同，核心是 `command` 和 `args`。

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

也可以在终端启动：

```bash
npx -y eshop-mcp@latest
```

服务通过标准输入输出与 MCP 客户端通信，不提供网页界面。直接在终端启动后等待请求是正常行为；业务工具应由 MCP 客户端调用。

一般使用只需上面的 `command` 和 `args`。MCP 启动时只注册工具，取数和检查登录状态按需启动无头 Chrome。需要人工登录时，调用 `login` 打开独立的 Chrome 窗口。已运行的服务不会自动升级，切换版本后需重新连接。

## 登录与取数

已有有效会话可以直接调用数据工具。默认配置下，淘宝／天猫商家首次登录时调用 `login`，在独立 Chrome 完成主入口的官方登录，然后用相同参数再次调用 `login`。MCP 会正常退出自己启动的 Chrome，使用同一商家配置访问其他后台并核验身份。保持 MCP 服务运行，可用 `check_login_status` 查看结果。买家、抖音和显式配置 `CDP_PORT` 的商家登录按工具提示续接。

以下 JSON 是传给 MCP 工具的参数，不是终端命令。

| 用途 | 工具 | 参数 |
| --- | --- | --- |
| 淘宝／天猫买家登录 | `login` | `{"platform":"taobao"}` |
| 淘宝／天猫商家登录 | `login` | `{"platform":"taobao_tmall"}` |
| 抖音商家登录 | `login` | `{"platform":"douyin"}` |
| 检查全部已开放平台 | `check_login_status` | `{}` |

商家登录可指定主入口和需要联动的平台。例如，以万相台为主入口，核验万相台、达摩盘和生意参谋：

```json
{
  "platform": "taobao_tmall",
  "primary_platform": "wxt",
  "platforms": ["wxt", "dmp", "sycm"]
}
```

登录成功后，可以让助手“查询指定淘宝商品的详情”或“读取万相台各场景的投放汇总”。对应调用示例：

| 工具 | 参数示例 |
| --- | --- |
| `tb_item_detail` | `{"item_id":"替换为实际商品ID"}` |
| `wxt_get_scene_summary` | `{"scenes":["onesite"]}` |

工具以商品、日期、计划、订单等业务条件查询数据，无需先切换到某个报表页面。字段、日期范围、分页和指标单位以各工具 schema 与[工具契约](#文档导航)为准。

### 登录边界

- **买家与商家隔离**：淘宝买家使用独立 Chrome 配置和会话存储，可与商家使用不同账号。
- **复用官方 SSO**：联动后台时由平台决定是否免扫码；首次授权、安全验证和角色选择仍需用户完成。
- **逐平台核验**：一个平台登录成功不代表其他平台已就绪，也不代表拥有所有报表权限。部分平台失败时，已就绪平台可以独立使用。
- **需要额外操作的后台**：通过 `check_login_status` 查看最近一次淘宝商家联动结果。若某个后台需要单独验证或选角色，可将它指定为 `primary_platform` 再发起官方登录。其他已登记的后台可以继续使用。
- **取数遇到登录要求**：工具会返回提示，需要时再调用 `login` 打开窗口。

详细规则见[认证与官方 SSO 规范](docs/authentication.md)和[商家登录契约](docs/tool-contracts/merchant-current-report.md#统一商家登录)。

## 能力范围

`0.2.1` 发布包提供 **228 个工具**与 **11 份业务 Skill（24 个 MCP 资源）**。实际可用工具以客户端发现结果为准，数据范围取决于平台、账号角色和业务权限。

| 领域 | 主要能力 | 文档 |
| --- | --- | --- |
| 淘宝／天猫买家 | 商品搜索、详情、评论、问大家 | [消费者工具](docs/tool-contracts/taobao-consumer.md) |
| 生意参谋 | 经营、商品、流量、市场和竞店报表 | [生意参谋](docs/tool-contracts/sycm.md) |
| 万相台 | 场景汇总，计划、单元、人群、关键词、创意与操作记录 | [万相台](docs/tool-contracts/wxt.md) |
| 达摩盘 | 商品与 SPU 洞察、人群资产、标杆对比、类目与市场分析 | [达摩盘](docs/tool-contracts/dmp-cdp.md) |
| 数据银行 | 品牌消费者资产、流转、类目、机会人群与营销活动查询 | [数据银行](docs/tool-contracts/databank-native.md) |
| 淘宝星河 | 订单目录、效果、搜索词、人群与商品转化分析 | [星河订单分析](docs/tool-contracts/taobao-star-native.md) |
| 淘宝直播、淘宝客商家、淘宝联盟 | 已接入的直播与联盟业务查询 | [商家业务契约](docs/tool-contracts/merchant-current-report.md) |
| 抖店、飞鸽 | 库存、售后、客服概览及人员与分组绩效 | [商家业务契约](docs/tool-contracts/merchant-current-report.md) |
| 抖音罗盘 | 成交、商品流量、商品分析、直播与短视频报表 | [商家业务契约](docs/tool-contracts/merchant-current-report.md) |
| 巨量千川 | 账户效果、推广计划、素材、全域商品与直播分析 | [商家业务契约](docs/tool-contracts/merchant-current-report.md) |
| Python 分析 | `run_python_on_data` 在 E2B 云端沙箱执行分析代码 | [实现与输入约束](src/e2b/run-python-on-data.ts) |

**验证范围与限制：**

- 当前仅开放淘宝／天猫与抖音；京东、拼多多、小红书的保留实现不注册为公共工具。
- 通用“读取当前页”工具已移除。旧入口的替代关系见[工具审查与迁移记录](docs/tool-restoration-decision.md)。
- 联盟结算三项仍待授权核验；数据银行品牌权限、星河角色及报表的官方账号正向验收仍有未完成项，不能把受控测试通过视为官网取数全部通过。
- 已验证场景及剩余限制见[平台验收记录](docs/tool-contracts/platform-validation.md)和各模块契约。

### 业务 Skill

业务 Skill 覆盖商品诊断、竞品分析、投放诊断、人群分析、经营复盘、异常诊断、创意评估、关键词分析、市场机会、售前咨询和商品运营风险。

支持 MCP 资源的客户端可以枚举并读取这些文档；是否自动注册为 Skill 取决于客户端。资源入口格式为：

```text
skill://io.github.hrz394943230.eshop-mcp/<skill-name>
```

例如：`skill://io.github.hrz394943230.eshop-mcp/product-diagnosis`。Skill 正文与参考文件位于 [skills/](skills/)，无需配置 E2B 即可读取。

## 配置

通过 MCP 客户端的 `env` 设置环境变量。一般使用默认值即可；浏览器配置属于服务部署设置，不是业务工具参数。

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `CDP_PORT` | 自动分配 | 连接自行管理的商家 Chrome 时使用。该实例需使用 `--enable-automation` 和独立的 `--user-data-dir`，窗口模式和进程退出由启动者管理 |
| `CHROME_USER_DATA_DIR` | `ESHOP_MCP_DATA_DIR/chrome-merchant` | 自定义由服务启动的商家 Chrome 配置目录 |
| `ESHOP_MCP_CHROME_PATH` | 平台默认 Chrome 路径（Linux 为 `/usr/bin/google-chrome`） | 覆盖自动启动的 Chrome 可执行文件路径（如非标准安装位置或包装脚本）；留空使用平台默认 |
| `ESHOP_MCP_DATA_DIR` | 用户主目录下的 `.eshop-mcp` | 本地会话及工具数据目录 |
| `ESHOP_MCP_TRUNCATE` | `false` | 对支持截断的输出启用长度限制；完整数据保存行为以工具返回为准 |
| `E2B_API_KEY` | 未设置 | 仅 `run_python_on_data` 需要 |

默认商家和淘宝买家分别使用 `~/.eshop-mcp/chrome-merchant` 和 `~/.eshop-mcp/chrome-taobao-buyer`。已有会话文件仍保存在原位置。原 `~/ChromeDebug` 的浏览器资料保留在原目录。切换到新商家目录时，可能需要通过 `login` 完成一次平台登录。

若要继续复用原有商家 Chrome 会话，可把 `CHROME_USER_DATA_DIR` 显式设为旧目录的**绝对路径**，并移除 `CDP_PORT` 以启用自动分配端口。若旧实例仍在使用固定端口，请先退出该实例。客户端 JSON 中的 `~` 或 `$HOME` 可能不会展开。

本地开发可使用 `.env`；自动加载依赖 Node.js 20.12+。较早版本请通过进程环境或客户端 `env` 传入。不要将 `.env`、Cookie、浏览器配置目录或业务原始数据提交到仓库。

### 数据与隐私

登录会话保存在本机，取数时由浏览器向对应平台发起请求。工具结果会交给你配置的 MCP 客户端，后续如何发送给模型由客户端决定。

`run_python_on_data` 是可选的**云端**分析能力：执行的代码及通过 `files` 指定的本地文件会发送到 E2B 沙箱。未配置 `E2B_API_KEY` 不影响其他工具；使用前应确认数据允许发送到该服务。

## 常见问题

| 现象 | 处理方式 |
| --- | --- |
| 客户端找不到 `npx` | 确认已安装 Node.js，并让客户端能访问其可执行文件；必要时将 `command` 改成 `npx` 的绝对路径。 |
| 终端启动后没有交互界面 | 这是 stdio 服务，需由 MCP 客户端发起请求。 |
| 无法连接 Chrome／`CDP_UNAVAILABLE` | 调用对应平台的 `login` 打开独立 Chrome。如果设置过 `CDP_PORT`，移除它即可恢复自动启动。 |
| 会话未登记或过期 | 调用对应体系的 `login`，按工具提示完成浏览器操作。 |
| 返回需要验证 | 在已有登录窗口中完成验证。若提示来自无头取数，调用对应平台的 `login` 打开可操作的登录页。 |
| 已登录但返回权限不足 | 检查平台产品开通、子账号权限和角色；重新登录不会自动获得业务权限。 |
| 找不到旧版工具或提示参数不支持 | 重新连接以刷新工具列表，按[迁移记录](docs/tool-restoration-decision.md)更新调用；不再传入 `tab_id` 等浏览器句柄。 |

## 开发与贡献

```bash
git clone https://github.com/hrz394943230/eshop-data-extract-mcp.git
cd eshop-data-extract-mcp
npm ci
npm run build
```

开发时使用 `npm run dev`；连接本地编译产物时，将客户端命令设置为 `node`，参数设置为 `dist/index.js` 的绝对路径。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 使用 tsx 热重载 |
| `npm run build` | 编译 TypeScript 到 `dist/` |
| `npm start` | 启动编译后的 stdio 服务 |
| `npm run lint` | TypeScript 类型检查 |
| `npm test` | 单元测试 |
| `npm run test:integration` | 浏览器等集成测试；执行前核对各用例的环境要求 |
| `npm run check:contracts` | 构建并检查实际注册工具、最小请求与输出契约 |
| `npm run test:skills` | 打包、安装，并验证 MCP 资源与工具 |

发布分支 `main` 另提供 `npm run test:release`，运行当前公开能力的受控 Chrome 验收；该测试不替代官方账号的权限与真实业务验收。

核心代码位于 `src/tools/`（业务工具）、`src/cookie/`（登录与会话）、`src/cdp/`（浏览器请求基础设施）、`src/taobao-cdp/`（买家会话）和 `src/e2b/`（云端分析）。

提交改动前请阅读 [CLAUDE.md](CLAUDE.md)。新增或修改登录、会话与平台适配器必须遵守[认证规范](docs/authentication.md)，同步工具契约并记录验证边界。问题反馈请提交到 [GitHub Issues](https://github.com/hrz394943230/eshop-data-extract-mcp/issues)，附版本、操作步骤和脱敏错误信息。

### 版本发布

`develop` 用于开发，验收后合并到 `main`。发布时同步 npm 包版本、lockfile 和 MCP 服务版本，再创建匹配包版本的 `v*.*.*` 标签。

发布由 [main 分支的 GitHub Actions 工作流](https://github.com/hrz394943230/eshop-data-extract-mcp/blob/main/.github/workflows/publish.yml)执行：完成测试、类型检查、工具契约和安装验证后，通过 npm Trusted Publishing 上传。发布完成后还应确认 npm 的版本标签，并从全新缓存验证 `npx` 启动与 MCP 握手。

## 文档导航

- [平台认证与官方 SSO](docs/authentication.md)
- [原生接口会话迁移与验收](docs/api-session-migration.md)
- [工具边界审查及旧入口迁移](docs/tool-restoration-decision.md)
- [公共登录与基础工具契约](docs/tool-contracts/cdp-first-batch.md)
- [平台验收范围](docs/tool-contracts/platform-validation.md)
- [业务 Skill 源文件](skills/)

## 许可证

[MIT](LICENSE)

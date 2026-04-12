# Patrol 重构规格

## 目标

把当前 `patrol_store` 这个带业务偏见的"巡店+诊断"大工具，拆成两个纯数据获取工具：
- `get_wxt_overview`：场景级汇总数据
- `get_wxt_plans`：场景级计划列表，支持 JSON 落盘供 pandas 消费

业务诊断/分类（above/below/noReturn/zeroSpend）会在后续的 `talk_to_data` 工具中以数据问答的形式重建，本次重构完全不涉及。

---

## 1. 代码分层

核心思路：
1. **`src/tools/`**：跨数据源的 MCP 薄 wrapper 统一放顶层，index.ts 集中注册。
2. **`src/wxt/`**：万相台一切私有依赖收拢到这里（API/cookie/归一化/场景配置/能力函数）。新增其他数据源时开 `src/<source>/` 新目录，与 wxt 并列。
3. **`src/config.ts` 和 `src/storage/`**：保留顶层，但变成**数据源感知**的通用设施（路径按 `source` 分隔，逻辑在多源之间复用）。
4. **能力函数 vs 辅助模块的层级**：`getOverview/getPlans` 是 tools 直接调用的能力层；`api/cookie/normalize` 是它们依赖的底层。通过 `src/wxt/index.ts` barrel 把能力函数暴露出去，消费者（tools）只从 `'../wxt'` 单点 import，看不到内部层级。

```
src/
├── index.ts                        # MCP server 入口，集中注册 tools
├── config.ts                       # 顶层全局：DATA_DIR / CDP_PORT / CHROME_USER_DATA_DIR / REQUEST_TIMEOUT / MAX_CONCURRENCY
├── storage/
│   └── paths.ts                    # 数据源感知路径：cookieDir(source) / cookiePath(source, accountId) / ensureDir。snapshot 相关全删
├── tools/                          # 跨域 MCP wrapper 薄层
│   ├── get-wxt-overview.ts
│   ├── get-wxt-plans.ts
│   ├── wxt-login.ts                # 重命名自 login.ts，内部调用改为从 'src/wxt' 导入
│   └── wxt-refresh-cookie.ts       # 重命名自 refresh-cookie.ts
└── wxt/                            # 万相台域，自包含
    ├── index.ts                    # barrel：export { getOverview, getPlans, getValidCookie, loginAndExtract, refreshCookie }
    ├── config.ts                   # 万相台私有常量：SOURCE='wxt' / SCENE_CONFIG / API_BASE / HEADERS_BASE / PAGE_SIZE / MAX_PLANS / ALL_SCENES
    ├── overview.ts                 # 能力函数 getOverview(params): Promise<OverviewResult>
    ├── plans.ts                    # 能力函数 getPlans(params): Promise<PlansResult>
    ├── api/
    │   ├── client.ts               # fetchPlans / fetchSummary / checkAccess（迁自 src/api/client.ts）
    │   ├── types.ts                # 迁自 src/api/types.ts，并按 §4 清理旧类型、新增 §3 类型
    │   └── rate-limiter.ts         # 迁自 src/api/rate-limiter.ts
    ├── cookie/
    │   ├── manager.ts              # 迁自 src/cookie/manager.ts；改为调 storage/paths 时传入 SOURCE='wxt'
    │   ├── chrome-launcher.ts      # 迁自 src/cookie/chrome-launcher.ts
    │   └── cdp.ts                  # 迁自 src/cookie/cdp.ts
    └── normalize/
        ├── plan-row.ts             # campaignToPlanRow(campaign, scene): PlanRow
        ├── overview-scene.ts       # summaryToOverviewScene(summary): OverviewSceneData
        └── plan-parser.ts          # 迁自 src/patrol-diagnosis/plan-parser.ts
```

### 分层约束

- **`src/tools/*.ts`**：只做 `server.tool()` 注册 + zod 校验 + 调用 `src/wxt` 的能力函数 + `content[0].text` 包装 + `isError` 兜底。**不允许** import `src/wxt/api`、`src/wxt/cookie`、`src/wxt/normalize` 的任何子模块，只能从 `src/wxt/index.ts` 拿。
- **`src/wxt/overview.ts` 和 `src/wxt/plans.ts`**：能力层。可以 import `./api`、`./cookie`、`./normalize`、`./config`，但**不 import** MCP SDK，也**不 import** `src/tools/*`。
- **`src/wxt/api|cookie|normalize/*`**：底层。可以 import `src/config.ts`、`src/storage/paths.ts`、`./config.ts`（wxt 自己的），但**不得反向 import** `src/wxt/overview.ts` 或 `plans.ts`。
- **`src/config.ts` 和 `src/storage/`**：最底层通用设施。不得 import 任何 `src/wxt` 内部文件。

### 数据源标识与复用

`src/storage/paths.ts` 的 API 全部加 `source: string` 参数：

```ts
export function cookieDir(source: string): string {
  return path.join(DATA_DIR, 'cookies', source);
}
export function cookiePath(source: string, accountId: string): string {
  return path.join(cookieDir(source), `${accountId}.json`);
}
export async function ensureDir(dir: string): Promise<void> { /* unchanged */ }
```

路径变化：
- 旧：`~/.eshop-mcp/cookies/<accountId>.json`
- 新：`~/.eshop-mcp/cookies/wxt/<accountId>.json`

迁移说明：个人项目无外部调用方，执行重构后需要重新 login 一次（或手动把现有 cookie 文件 `mv` 到新目录）。

`src/wxt/cookie/manager.ts` 里引用 `SOURCE` 常量（来自 `src/wxt/config.ts`），调用 `cookieDir(SOURCE)`、`cookiePath(SOURCE, accountId)`。后续新数据源只需在各自 `config.ts` 里定义 `SOURCE = 'xxx'`，复用同一套 `storage/paths.ts`。

### `src/wxt/index.ts` barrel

```ts
export { getOverview } from './overview.js';
export { getPlans } from './plans.js';
export { getValidCookie, loginAndExtract, refreshCookie } from './cookie/manager.js';
export type { PlanRow, OverviewSceneData, PlansResult, OverviewResult, CommonMeta, SceneError } from './api/types.js';
```

Tools 层只 `import { getOverview } from '../wxt/index.js'`，拿不到内部结构。

---

## 2. MCP 工具契约

### 2.1 `get_wxt_overview`

**用途**：拉取万象台各场景的汇总报表数据（/report/query.json），不做任何聚合/分类/诊断。

**入参**

| 名称 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `scenes` | `string[]` | `['onesite','search','display']` | 要拉的场景 |
| `startDate` | `string` | 今天（YYYY-MM-DD） | 报表起始日期 |
| `endDate` | `string` | = `startDate` | 报表结束日期。省略时与 `startDate` 相同，即单日查询 |

**出参**（JSON stringify 后放进 content[0].text）

```jsonc
{
  "meta": {
    "storeName": "xxx",
    "accountId": "xxx:1",
    "filters": { "startDate": "2026-04-12", "endDate": "2026-04-12", "scenes": ["onesite","search","display"] },
    "byScene": {
      "onesite": { "fetchedAt": "2026-04-12 14:23:05" },
      "search":  { "fetchedAt": "2026-04-12 14:23:05" },
      "display": { "fetchedAt": "2026-04-12 14:23:06" }
    },
    "fetchedAt": "2026-04-12 14:23:06",
    "toolVersion": "0.2.0",
    "errors": []        // SceneError[]
  },
  "scenes": {
    "onesite": {
      "scene_name": "货品全站推广",
      "spend": 120.5,
      "roi": 2.3,
      "gmv": 277.15,
      "clicks": 88,
      "impressions": 3200,
      "ctr": 0.0275,
      "cvr": 0.023,
      "cpc": 1.37,
      "cart_count": 5,
      "order_count": 2
    },
    "search": { ... },
    "display": { ... }
  }
}
```

**关键行为**
- **不落盘**：overview 不支持 `save_file_path`，只返回内存数据。
- **不降级**：当 `/report/query.json` 返回空时，字段保持 0/null，**绝不**从 plans 数据聚合填补（这是当前 `patrol.ts` 里要删掉的"偏见"逻辑）。
- **部分失败**：任一场景失败 → 成功场景仍返回，失败场景进 `meta.errors`；全部失败时 throw。
- **字段拉齐**：`fetchSummary` 的 `fields` 要从当前的 `roi,charge,alipayInshopAmt` 扩到 `roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum`，与 `get_wxt_plans` 对齐。
- **日期行为**：`startDate > endDate` 时 throw `INVALID_DATE_RANGE`；`startDate` 省略取今天，`endDate` 省略等于 `startDate`；返回的每个场景指标是"整段区间的聚合值"，不做日切分拆。

---

### 2.2 `get_wxt_plans`

**用途**：拉取万象台各场景的计划明细（/campaign/horizontal/findPage.json），支持按 scene/date/status 筛选，支持 JSON 落盘。

**入参**

| 名称 | 类型 | 默认 | 上限 | 说明 |
|---|---|---|---|---|
| `scenes` | `string[]` | `['onesite','search','display']` | — | 场景 |
| `startDate` | `string` | 今天（YYYY-MM-DD） | — | 报表起始日期 |
| `endDate` | `string` | = `startDate` | — | 报表结束日期。省略时与 `startDate` 相同，即单日查询 |
| `statusList` | `string[]` | `['start']` | — | 计划状态过滤 |
| `maxPlans` | `number` | `200` | `500` | 每个场景的最大拉取量。超过上限会被截断到上限 |
| `previewRows` | `number` | `5` | `20` | 返回体里预览 rows 的条数 |
| `save_file_path` | `string?` | — | — | 只接受**绝对路径**。传相对路径时 throw。文件存在即覆写 |

**出参**

```jsonc
{
  "meta": {
    "storeName": "xxx",
    "accountId": "xxx:1",
    "filters": {
      "scenes": ["onesite","search"],
      "startDate": "2026-04-12",
      "endDate": "2026-04-12",
      "statusList": ["start"],
      "maxPlans": 200
    },
    "byScene": {
      "onesite": { "totalCount": 248, "fetchedCount": 200 },
      "search":  { "totalCount": 45,  "fetchedCount": 45  }
    },
    "fetchedAt": "2026-04-12 14:23:06",
    "toolVersion": "0.2.0",
    "errors": [],                // SceneError[]
    "savedTo": "/abs/path.json", // 仅当传了 save_file_path 且写成功
    "previewOnly": false         // 见下方"返回体内容策略"
  },
  "rows": [ /* PlanRow[]，见 §3 */ ]
}
```

**返回体内容策略**（rows 字段的内容按以下规则决定）

| 场景 | rows 内容 |
|---|---|
| 传了 `save_file_path` 且写成功 | 只返回前 `previewRows` 条；`meta.previewOnly = true`；`meta.savedTo` 填入绝对路径 |
| 没传 `save_file_path`，且 `总 rows ≤ previewRows` | 全量返回；`meta.previewOnly = false` |
| 没传 `save_file_path`，且 `总 rows > previewRows` | 只返回前 `previewRows` 条；`meta.previewOnly = true`；`meta.hint = "结果超过 previewRows，请传 save_file_path 落盘后用 pandas 读取"` |

**关键行为**
- **多场景合并到一个文件**：rows 里每条含 `scene` 列，pandas 可直接 `groupby('scene')`。
- **部分失败**：任一场景失败 → 成功场景的 rows 照常返回，失败的进 `meta.errors`；全部失败 throw。
- **写文件失败**：显式 throw（不静默，因为是用户主动请求落盘）。
- **绝对路径校验**：`path.isAbsolute(save_file_path) === false` 时 throw `INVALID_PATH: save_file_path must be absolute`。
- **日期范围**：`startDate > endDate` 时 throw `INVALID_DATE_RANGE`。日期范围**不会**体现在 rows 的粒度上——每行仍是"计划 × 聚合区间"，即整段区间内该计划的累计指标（这是万相台 API 的行为，不做日切分拆）。若用户希望按日分析，应当多次调用工具，每次查单日。
- **日期默认值**：`startDate` 省略时取"今天（MCP server 本地时区）"；`endDate` 省略时等于最终的 `startDate`；两者都省略即查询当天单日。

---

## 3. `PlanRow` 归一化字段规格

每行（`rows[i]`）的字段（snake_case，业务易读型）：

| 字段 | 类型 | 来源（API CampaignItem） | 说明 |
|---|---|---|---|
| `scene` | string | （调用方注入） | `onesite` / `search` / `display` |
| `campaign_id` | string | `campaignId`（stringify） | id 保留为字符串，避免 JSON number 精度丢失 |
| `campaign_name` | string | `cleanPlanName(campaignName)` | 去掉前后杂音后的展示名 |
| `product` | string | `parsePlanName(name).product` | 计划名中首段，无分隔符时为空字符串 |
| `plan` | string | `parsePlanName(name).plan` | 计划名中第二段 |
| `group` | string | `parsePlanName(name).group` | 计划名中第三段 |
| `spend` | number | `reportInfoList[0].charge` | 元，直接 float |
| `roi` | number | `reportInfoList[0].roi` | 原值 |
| `gmv` | number | `reportInfoList[0].alipayInshopAmt` | 元 |
| `clicks` | number (int) | `reportInfoList[0].click` | |
| `impressions` | number (int) | `reportInfoList[0].adPv` | |
| `ctr` | number | `reportInfoList[0].ctr` | **保留 API 原值**（API 已经是 0.0275 这种小数形式，表示 2.75%） |
| `cvr` | number | `reportInfoList[0].cvr` | 同 ctr |
| `cpc` | number | `reportInfoList[0].ecpc` | 元 |
| `cart_count` | number (int) | `reportInfoList[0].cartInshopNum` | |
| `order_count` | number (int) | `reportInfoList[0].alipayInshopNum` | |

**删除的字段**：`itemId`（API 不返回，当前都是空字符串，直接去掉）、`spendVal/roiVal/gmvVal`（被主字段替代）、`parsed` 嵌套对象（被 product/plan/group 三列替代）。

**ID 为 string、指标为 number** 的原则确认：只有 `campaign_id` 是 string，其他指标全是 number；空/缺失用 `0`，不用 `null`（和当前 fmt2 行为一致，便于 pandas 直接求和）。

### 3.1 时间格式约定

**所有表示"墙钟时间"的字段**（`meta.fetchedAt`、`meta.byScene.<scene>.fetchedAt`、将来任何 `*_at` 字段）统一用字符串：

- **格式**：`"YYYY-MM-DD HH:mm:ss"`（24 小时制，无时区后缀）
- **时区**：服务器本地时区（MCP server 运行环境），不做 UTC 转换
- **类型**：`string`，不是 `number`
- **禁用**：不允许裸 Unix 时间戳、不允许 ISO 8601 带 `T` 或 `Z` 的格式

**实现要点**
- 在 `src/wxt/normalize/` 或新增 `src/wxt/utils/time.ts` 提供单一函数 `formatTimestamp(d: Date = new Date()): string`，所有能力函数都通过它生成 `fetchedAt`，避免格式漂移。
- `date`（报表日期）字段继续沿用 `"YYYY-MM-DD"`，与 API 入参保持一致，不受此规则影响。
- `meta.filters` 里的 `date` 仍是 `"YYYY-MM-DD"`，与输入原样回显。

pandas 消费方用 `pd.to_datetime(df['fetchedAt'])` 即可解析，无需额外 format 参数。

---

## 4. 清理与迁移范围

### 4.1 删除（连同对应测试）
- `src/tools/patrol.ts` + `src/tools/patrol.integration.test.ts`
- `src/patrol-diagnosis/diagnose.ts` + `diagnose.test.ts`
- `src/patrol-diagnosis/field-mapper.ts` + `field-mapper.test.ts`
- `src/storage/snapshot.ts` + `src/storage/snapshot.test.ts`
- `src/storage/paths.ts` 里的 `snapshotDir` / `snapshotPath` 函数
- `src/index.ts` 里的 `patrol_store` 工具注册（tool 对象整个去掉）

### 4.2 文件迁移（git mv 或新建后删旧）

| 旧路径 | 新路径 |
|---|---|
| `src/api/client.ts` | `src/wxt/api/client.ts` |
| `src/api/types.ts` | `src/wxt/api/types.ts` |
| `src/api/rate-limiter.ts` | `src/wxt/api/rate-limiter.ts` |
| `src/api/rate-limiter.test.ts` | `src/wxt/api/rate-limiter.test.ts` |
| `src/cookie/manager.ts` | `src/wxt/cookie/manager.ts` |
| `src/cookie/manager.test.ts` | `src/wxt/cookie/manager.test.ts` |
| `src/cookie/chrome-launcher.ts` | `src/wxt/cookie/chrome-launcher.ts` |
| `src/cookie/cdp.ts` | `src/wxt/cookie/cdp.ts` |
| `src/patrol-diagnosis/plan-parser.ts` | `src/wxt/normalize/plan-parser.ts` |
| `src/patrol-diagnosis/plan-parser.test.ts` | `src/wxt/normalize/plan-parser.test.ts` |

迁移后 `src/api/`、`src/cookie/`、`src/patrol-diagnosis/` 三个旧目录整个删除。

### 4.3 新建文件
- `src/wxt/index.ts`（barrel export）
- `src/wxt/config.ts`（从 `src/config.ts` 拆出万相台私有常量）
- `src/wxt/overview.ts`
- `src/wxt/plans.ts`
- `src/wxt/normalize/plan-row.ts`
- `src/wxt/normalize/overview-scene.ts`
- `src/wxt/plans.test.ts`
- `src/wxt/overview.test.ts`
- `src/tools/get-wxt-overview.ts`
- `src/tools/get-wxt-plans.ts`

### 4.4 `src/config.ts` 拆分

| 常量 | 去向 |
|---|---|
| `DATA_DIR` | 留顶层（全数据源共用） |
| `CDP_PORT` | 留顶层（Chrome 相关，可复用） |
| `CHROME_USER_DATA_DIR` | 留顶层（Chrome 相关，可复用） |
| `REQUEST_TIMEOUT` | 留顶层（通用 HTTP 默认） |
| `MAX_CONCURRENCY` | 留顶层（通用限流默认） |
| `MAX_PLANS` | 移至 `src/wxt/config.ts`（万相台私有） |
| `PAGE_SIZE` | 移至 `src/wxt/config.ts` |
| `SCENE_CONFIG` | 移至 `src/wxt/config.ts` |
| `SceneKey` type | 移至 `src/wxt/config.ts` |
| `ALL_SCENES` | 移至 `src/wxt/config.ts` |
| `API_BASE` | 移至 `src/wxt/config.ts` |
| `HEADERS_BASE` | 移至 `src/wxt/config.ts` |

`src/wxt/config.ts` 额外新增：
- `export const SOURCE = 'wxt' as const;`（给 `storage/paths.ts` 使用）
- `export const MAX_PLANS_UPPER_BOUND = 500;`
- `export const MAX_PREVIEW_ROWS = 20;`

### 4.5 `src/storage/paths.ts` 改造
- 删除 `snapshotDir` / `snapshotPath`
- `cookieDir()` 签名改为 `cookieDir(source: string)`，路径从 `cookies/` 改为 `cookies/<source>/`
- `cookiePath()` 签名改为 `cookiePath(source: string, accountId: string)`
- `ensureDir` 保持不变

### 4.6 `src/wxt/api/types.ts`（从旧 types.ts 改造）

**删掉的类型**：`PlanItem` / `Diagnosis` / `DiagnosisSummary` / `SceneSummary` / `SceneResult` / `SceneResultSummary` / `PatrolResult` / `PatrolResponse` / `Snapshot`

**新增的类型**（字段结构见 §2、§3）：`PlanRow` / `OverviewSceneData` / `CommonMeta` / `PlansResult` / `OverviewResult` / `SceneError`（保留）

`CampaignItem` / `ReportInfo` / `FindPageResponse` / `ReportQueryResponse` / `ReportSummaryItem` / `CheckAccessResponse` / `CookieEntry` / `StoredCookie` 全部保留。

### 4.7 `src/wxt/api/client.ts` 修改
- `fetchSummary` 的 `fields` 参数从 `'roi,charge,alipayInshopAmt'` 扩到 `'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum'`
- 返回类型适配新 10 字段
- **函数签名从 `date: string` 改为 `startDate: string, endDate: string`**，对应的 `conditionList` 里 `startTime: startDate, endTime: endDate`
  - 影响的函数：`fetchPlans(scene, cookieString, csrfId, startDate, endDate, statusList, maxPlans)` 和 `fetchSummary(scene, cookieString, csrfId, startDate, endDate)`
  - 调用方（`src/wxt/overview.ts` 和 `src/wxt/plans.ts`）负责把 `endDate` 省略时 fallback 到 `startDate`
- 所有从 `'../config.js'` 的 import 改为从 `'../config.js'`（注意：指的是 `src/wxt/config.ts` 而非顶层 `src/config.ts`；通用设施从 `'../../config.js'` 拿）

### 4.8 `src/wxt/cookie/manager.ts` 修改
- `import { cookieDir, cookiePath } from '../../storage/paths.js'`
- `import { SOURCE } from '../config.js'`
- 所有 `cookieDir()` 调用改成 `cookieDir(SOURCE)`，`cookiePath(accountId)` 改成 `cookiePath(SOURCE, accountId)`
- 首次启动时如果旧路径 `~/.eshop-mcp/cookies/<accountId>.json` 存在而新路径不存在，**不做自动迁移**——直接让用户重新 login（避免在通用层里塞 wxt 特殊逻辑）

### 4.9 `src/tools/login.ts` 和 `src/tools/refresh-cookie.ts` 重命名

**文件重命名**
- `src/tools/login.ts` → `src/tools/wxt-login.ts`
- `src/tools/refresh-cookie.ts` → `src/tools/wxt-refresh-cookie.ts`

**MCP 工具名重命名**
- `login` → `wxt_login`
- `refresh_cookie` → `wxt_refresh_cookie`

**实现变更**
- `import { loginAndExtract, refreshCookie } from '../wxt/index.js'`（从 wxt barrel 拿能力函数，不再引用 `src/cookie/*`）
- 工具描述同步带上"万相台"字样，例如：`"万相台（阿里妈妈）登录：通过 CDP 打开 Chrome，引导用户登录后自动提取 cookie"`。
- `src/index.ts` 的 `server.tool(...)` 第一个参数全部同步改名。

**向后兼容**：不做 alias。个人项目无外部依赖，旧工具名调用会直接返回 "Unknown tool"。

---

## 5. 测试

**保留并迁移**
- `src/wxt/normalize/plan-parser.test.ts`（迁自 `src/patrol-diagnosis/`，内容不变）
- `src/wxt/cookie/manager.test.ts`（迁自 `src/cookie/`，路径常量相关断言需同步更新为 `cookies/wxt/` 前缀）
- `src/wxt/api/rate-limiter.test.ts`（迁自 `src/api/`，内容不变）

**新增**
- `src/wxt/plans.test.ts`：mock `fetchPlans` / `fetchSummary`，验证
  - 正常 path：单场景 + 多场景的 rows 合并，每行含正确 `scene` 列
  - `save_file_path` 非绝对路径 → throw `INVALID_PATH`
  - `startDate > endDate` → throw `INVALID_DATE_RANGE`
  - `endDate` 省略 → 实际传给 `fetchPlans` 的 `endDate === startDate`
  - `startDate` 和 `endDate` 都省略 → 实际传给 `fetchPlans` 的是今天（本地时区）
  - `startDate != endDate`（跨日查询）→ 正确透传到 API 的 `startTime/endTime`，`meta.filters` 回显两个日期
  - 传 `save_file_path` + 写文件成功 → 文件内容可被 `JSON.parse` 且结构匹配 `PlansResult`；返回体 `meta.previewOnly=true`、`meta.savedTo` 为绝对路径、`rows` 条数 == previewRows
  - 不传 `save_file_path` 且总行数 ≤ previewRows → 全量返回，`previewOnly=false`
  - 不传 `save_file_path` 且总行数 > previewRows → 预览 N 条 + `meta.hint` 文案存在
  - 部分场景失败 → `meta.errors` 记录，成功场景 rows 保留
  - 全部失败 → throw
  - 数值字段类型正确（spend/roi/gmv/ctr/cvr/cpc 是 number，campaign_id 是 string）
  - plan-parser 的 product/plan/group 分列正确
  - `meta.fetchedAt` 匹配 `/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/`
- `src/wxt/overview.test.ts`：mock `fetchSummary`，验证
  - 正常多场景返回，字段与 `OverviewSceneData` 对齐
  - `/report/query` 返回空 → 10 个指标字段是 0，**不**从 plans 聚合（回归"去掉降级逻辑"这条）
  - 部分失败 → `meta.errors` + 成功 scenes 保留
  - 字段归一化映射（charge→spend / alipayInshopAmt→gmv / adPv→impressions / ecpc→cpc / cartInshopNum→cart_count / alipayInshopNum→order_count / click→clicks）
  - `startDate != endDate` 的范围查询正确透传
  - `meta.fetchedAt` 格式校验

---

## 6. 向后兼容

**不做兼容**。`patrol_store` 直接从 `src/index.ts` 移除，旧工具名调用方会收到 "Unknown tool" 错误。理由：
- 这是个人项目，没有外部调用方
- 新工具语义变化大（数据形状不同、诊断没了），做 alias 反而混乱

---

## 7. 实施步骤（执行顺序）

阶段 A — 骨架与搬家（不改行为）
1. 新建 `src/wxt/` 目录结构与空 `src/wxt/index.ts`
2. 新建 `src/wxt/config.ts`：从 `src/config.ts` 迁入万相台私有常量，并加 `SOURCE = 'wxt'`、`MAX_PLANS_UPPER_BOUND`、`MAX_PREVIEW_ROWS`
3. 删瘦 `src/config.ts`：只留 `DATA_DIR / CDP_PORT / CHROME_USER_DATA_DIR / REQUEST_TIMEOUT / MAX_CONCURRENCY`
4. 迁移 `src/api/` → `src/wxt/api/`，更新所有相对 import
5. 迁移 `src/cookie/` → `src/wxt/cookie/`，更新相对 import
6. 迁移 `src/patrol-diagnosis/plan-parser.ts(+test)` → `src/wxt/normalize/`
7. 改造 `src/storage/paths.ts`：加 `source` 参数、删 snapshot 函数
8. 改造 `src/wxt/cookie/manager.ts`：使用 `cookieDir(SOURCE) / cookiePath(SOURCE, accountId)`；同步更新 `manager.test.ts`
9. 删除 `src/api/`、`src/cookie/`、`src/patrol-diagnosis/`、`src/storage/snapshot.ts(+test)` 旧空壳
10. `npm run build` 通过（验证搬家没漏 import）

阶段 B — 旧 patrol 代码下线
11. 删除 `src/tools/patrol.ts` + `patrol.integration.test.ts`
12. 从 `src/index.ts` 删除 `patrol_store` 工具注册
13. 删除 `src/wxt/api/types.ts`（原 `src/api/types.ts`）中标记为废弃的类型（`PlanItem` 等，§4.6）
14. 删除 `src/wxt/patrol-diagnosis-leftover`（如有残留）
15. `npm run build` 通过（此时 MCP server 仅剩老的 `login` / `refresh_cookie` 两个工具，阶段 D 里再统一改名）

阶段 C — 新能力层
16. 改 `src/wxt/api/client.ts` 的 `fetchSummary` 字段集到 10 字段，更新返回类型
17. 在 `src/wxt/api/types.ts` 新增 `PlanRow / OverviewSceneData / CommonMeta / PlansResult / OverviewResult`
18. 写 `src/wxt/normalize/plan-row.ts`：`campaignToPlanRow(campaign, scene): PlanRow`（使用 plan-parser 拆 product/plan/group）
19. 写 `src/wxt/normalize/overview-scene.ts`：`summaryToOverviewScene(summary, sceneKey): OverviewSceneData`
20. 写 `src/wxt/plans.ts`：`getPlans(params)`，含绝对路径校验、落盘、多场景错误收集、previewRows 策略
21. 写 `src/wxt/overview.ts`：`getOverview(params)`，含多场景错误收集
22. 写 `src/wxt/index.ts`：barrel export（§1 末尾的列表）

阶段 D — MCP 暴露
23. 写 `src/tools/get-wxt-overview.ts`：zod schema + 调 `getOverview` + content 包装
24. 写 `src/tools/get-wxt-plans.ts`：同上
25. 重命名 `src/tools/login.ts` → `src/tools/wxt-login.ts`，重命名 `src/tools/refresh-cookie.ts` → `src/tools/wxt-refresh-cookie.ts`，并把 import 源改为 `'../wxt/index.js'`
26. 改 `src/index.ts`：
    - 工具名 `login` → `wxt_login`、`refresh_cookie` → `wxt_refresh_cookie`
    - 新注册 `get_wxt_overview` / `get_wxt_plans`
    - import 源同步改
27. `npm run build` 通过

阶段 E — 测试与验收
28. 写 `src/wxt/plans.test.ts`（覆盖 §5 列出的 8 项）
29. 写 `src/wxt/overview.test.ts`（覆盖 §5 列出的 4 项）
30. `npm test` 全绿
31. `npm start` 起 MCP server，用 MCP inspector 或 Claude Desktop 手动调：
    - `wxt_login` → 确认 cookie 落到 `~/.eshop-mcp/cookies/wxt/<accountId>.json`
    - `wxt_refresh_cookie` → 确认能在不弹登录窗口的前提下刷新
    - `get_wxt_overview`（默认参数）→ 返回 3 场景的汇总
    - `get_wxt_plans`（不传 save_file_path，小 maxPlans）→ 返回全量或预览 + hint
    - `get_wxt_plans`（传绝对 save_file_path）→ 返回预览 + savedTo，文件可被 `pd.DataFrame(json.load(open(path))['rows'])` 直接读入
    - `get_wxt_plans`（传相对路径）→ 返回 `INVALID_PATH` 错误

---

## 8. 关键设计决策回顾

| 决策 | 选择 | 备选及否决理由 |
|---|---|---|
| 工具粒度 | 单工具 + `scenes` 数组 | 按场景拆 6 个工具 → MCP 列表膨胀 |
| JSON 结构 | `{meta, rows}` 包裹 | records 裸数组 → 丢失上下文；columnar → 人读困难 |
| 字段命名 | 业务易读 snake_case | API 原名 → 阿里妈妈黑话；raw+normalized 双存 → 文件翻倍 |
| 数值类型 | id=string，指标=number | 全 string → pandas 不便；全 number → id 精度风险 |
| overview 降级 | 删掉 | 保留 → 带"偏见"；拆两个工具 → 增加心智负担 |
| 多场景 save | 合并一个文件，rows 带 scene 列 | 拆多文件 → 用户要处理多份 |
| 返回体策略 | 传 save 只返回预览；不传按量自适应 | 全量返回 → 上下文炸；强制落盘 → 交互多一步 |
| diagnose + snapshot | 完全删除 | 保留 → 死代码；改名保留 → 无意义 |
| 旧工具 `patrol_store` | 直接删 | alias → 增加维护成本 |
| field-mapper | 删掉重写 | 保留 → 字符串/数值混乱；改造 → 结构名义一致但语义变了 |

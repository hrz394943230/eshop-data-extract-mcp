# 巡店工具 (patrol_store) 实现规格书

> 基于 Chrome 扩展巡店功能完美复刻，使用逆向 API 替代 DOM 提取

---

## 1. 目标

将 Chrome 扩展 `chrome-extension-wanxiangtai` 的巡店功能迁移到 MCP server，通过阿里妈妈逆向 API 获取数据，输出与扩展 `diagnose()` 完全一致的 JSON 结构。第一版纯只读，不含写操���。

---

## 2. MCP Tools 清单

### 2.1 `patrol_store` — 巡店主工具

**功能**：采集三个推广场景的计划数据 + 汇总数据 + 效率分类诊断

**输入参数** (Zod schema)：

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `storeName` | string | 是 | - | 店铺名称（用于快照存储标识） |
| `scenes` | string[] | 否 | `['onesite','search','display']` | 要巡检的场景列表 |
| `date` | string | 否 | 今天 `YYYY-MM-DD` | 报表日期 |
| `statusList` | string[] | 否 | `['start']` | 计划状态过滤 |
| `maxPlans` | number | 否 | 200（环境变量 `MAX_PLANS` ���覆盖） | 每个场景最大拉取计划数 |

**输出结构**（严格对齐 Chrome 扩展 diagnose() 格式）：

```typescript
interface PatrolResult {
  storeName: string;
  timestamp: number;
  date: string;
  scenes: {
    [sceneKey: string]: {  // 'onesite' | 'search' | 'display'
      sceneName: string;   // '货品全站推广' | '关键词推广' | '人群推广'
      summary: {
        roi: number;       // 汇总 ROI（同时作为该场景的 benchmarkRoi）
        spend: number;     // 汇总花费
        gmv: number;       // 汇总成交额
      };
      diagnosis: {
        above: PlanItem[];     // ROI > benchmarkRoi
        below: PlanItem[];     // 0 < ROI <= benchmarkRoi
        noReturn: PlanItem[];  // ROI = 0 且有花费
        zeroSpend: PlanItem[]; // 花费 = 0
        totalSpend: number;    // 有花费计划的累计花费
        benchmarkRoi: number;  // 基准 ROI = 汇总 ROI
      };
      totalPlans: number;      // API 返回的计划总数
      fetchedPlans: number;    // 实际拉取的计划数
    };
  };
  errors: SceneError[];  // 部分场景失败时的错误信息
}

interface PlanItem {
  name: string;           // 计划名称（经 _planKey 清洗）
  spend: string;          // 花费（字符串，保持扩展格式）
  roi: string;            // ROI
  totalGmv: string;       // 总成交金额
  clicks: string;         // 点击量
  impressions: string;    // 展现量
  convRate: string;       // 点击转化率（百分比字符串）
  ctr: string;            // 点击率（百分��字符串）
  cpc: string;            // 平均点击花费
  cart: string;           // 总购物车数
  orders: string;         // 总成交笔数
  itemId: string;         // 商品 ID（如有）
  planId: string;         // 计划 ID（campaignId）
  // 诊断附加字段
  spendVal: number | null;
  roiVal: number;
  gmvVal: number;
  parsed: {               // parsePlanName 解析结果
    product: string;
    plan: string;
    group: string;
  };
}

interface SceneError {
  scene: string;          // 场景 key
  error: string;          // 错误信息
}
```

### 2.2 `login` — 登录工具

**功能**：通过 CDP 打开 Chrome 浏览器，引导用户登录阿里妈妈，登录成功后自动提取 cookie + csrfId

**输入参数**：无（或可选 storeName 用于绑定）

**流程**：
1. 检查 Chrome 调试端口是否可连接
2. 如不可连接，自动启动 Chrome（`--remote-debugging-port` + `--user-data-dir`）
3. 通过 CDP 打开 `https://one.alimama.com` 登录页
4. 监听页面 URL 跳转（登录成功后会跳转到首页 `one.alimama.com/index.html`）
5. 检测到跳转后，通过 CDP `Network.getAllCookies` 提取全部 cookie
6. 从页面 URL 提取 csrfId
7. 保存到 `~/.eshop-mcp/cookies/{accountId}.json`
8. 返回成功信息 + accountId

**输出**：
```typescript
{
  success: boolean;
  accountId: string;
  message: string;
}
```

### 2.3 `refresh_cookie` — Cookie 刷新���具

**功能**：在已登录的 Chrome 上刷新 cookie（不需要重新登录）

**输入参数**：无

**流程**：
1. 连接 CDP
2. `Network.getAllCookies` 提取 cookie
3. 从当前打开的 alimama 页面 URL 提取 csrfId
4. 调用 `checkAccess.json` 验证有效性
5. 保存到存储文件
6. 返回结果

**输出**：
```typescript
{
  success: boolean;
  accountId: string;
  message: string;
  expiresHint: string;  // cookie 大致过期时间提示
}
```

---

## 3. Cookie 管理

### 3.1 生命周期

```
patrol_store 调用
  → 读取缓存的 cookie
  → checkAccess.json 验证
  → 有效 → 继续请求
  → 无效 → CDP 自动刷新
           → 成功 → 继续请求
           → 失败（Chrome未打开）→ 返回错误提示"请使用 login tool 登录"
```

### 3.2 存储位置

- 默认路径：`~/.eshop-mcp/`（`os.homedir() + '/.eshop-mcp/'`）
- 可通过 `ESHOP_MCP_DATA_DIR` 环境变量覆盖
- 目录结构：

```
~/.eshop-mcp/
├── cookies/
│   └── {accountId}.json      # cookie + csrfId + cookieString
├── snapshots/
│   └── {storeName}/
│       └── {YYYY-MM-DD}.json # 当天所有快照数组
└── config.json               # 全局配置（可选）
```

### 3.3 Cookie 文件格式

```json
{
  "accountId": "用户ID或昵称",
  "cookieString": "完整的 Cookie 请求头字符串",
  "csrfId": "8784989c1507702a8d1ec71fe05644f4_1_1_1",
  "cookies": [
    { "name": "...", "value": "...", "domain": "...", "path": "/", "expires": ... }
  ],
  "updatedAt": "2026-04-11T10:30:00.000Z"
}
```

### 3.4 csrfId 获取

从 CDP 连接的 alimama 页面 URL 参数中提取，和 cookie 一起存储到文件中。

---

## 4. API 调用

### 4.1 核心端点

| 用途 | 方法 | 端点 | bizCode |
|------|------|------|---------|
| 登录状态检查 | POST | `/member/checkAccess.json?csrfId={csrf}&bizCode=universalBP` | universalBP |
| 计划列表+内嵌报表 | POST | `/campaign/horizontal/findPage.json?csrfId={csrf}&bizCode={biz}` | 按场景 |
| 报表汇总查询 | POST | `/report/query.json?csrfId={csrf}&bizCode={biz}` | 按场景 |

### 4.2 场景 bizCode 映射

```typescript
const SCENE_CONFIG = {
  onesite: { bizCode: 'onebpSite', name: '货品全站推广' },
  search:  { bizCode: 'onebpSearch', name: '关键词推广' },
  display: { bizCode: 'onebpDisplay', name: '人群推广' },
};
```

### 4.3 请求头

```typescript
const HEADERS = {
  'Content-Type': 'application/json',
  'Referer': 'https://one.alimama.com/index.html',
  'X-Requested-With': 'XMLHttpRequest',
  'bx-v': '2.5.36',
  'Cookie': cookieString,
};
```

### 4.4 计划列表请求体

```typescript
{
  bizCode: sceneConfig.bizCode,
  offset: 0,              // 分页偏移
  pageSize: 40,            // 每页条数
  statusList: ['start'],   // 计划状态
  adgroupRequired: false,
  csrfId: csrfId,
  rptQuery: {
    fields: 'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum',
    conditionList: [{
      sourceList: ['scene', 'campaign_list'],
      effectEqual: '15',
      unifyType: 'last_click_by_effect_time',
      startTime: date,     // 'YYYY-MM-DD'
      endTime: date,
      isRt: true,
    }],
  },
}
```

### 4.5 报表汇总请求体（获取场景级汇总 ROI/花费/GMV）

```typescript
{
  bizCode: sceneConfig.bizCode,
  csrfId: csrfId,
  fields: 'roi,charge,alipayInshopAmt',
  conditionList: [{
    sourceList: ['scene'],
    effectEqual: '15',
    unifyType: 'last_click_by_effect_time',
    startTime: date,
    endTime: date,
    isRt: true,
  }],
}
```

### 4.6 API 字段到扩展字段映射

| API 字段 (reportInfoList) | 输出字段 (PlanItem) | 格式化 |
|---------------------------|---------------------|--------|
| `charge` | `spend` | 保留2位小数字符串 |
| `roi` | `roi` | 保留2位小数字符串 |
| `alipayInshopAmt` | `totalGmv` | 保留2位小数字符串 |
| `click` | `clicks` | 整数字符串 |
| `adPv` | `impressions` | 整数字符串 |
| `ctr` | `ctr` | 转百分比字符串 (×100 + '%') |
| `cvr` | `convRate` | 转百分比字符串 |
| `ecpc` | `cpc` | 保留2位小数字符串 |
| `cartInshopNum` | `cart` | 整数字符串 |
| `alipayInshopNum` | `orders` | 整数字符串 |
| `campaignId` | `planId` | 字符串 |
| `campaignName` | `name` | 经 _planKey 清洗 |

缺失字段（API 无对应数据）：
- `directGmv` → `'-'`（API 有 alipayDirAmt 但本期不拉取，严格对齐扩展）
- `itemId` → 从 campaignName 解析或为 `''`
- `cartRate` / `cartCost` / `gmvCost` → 不输出（扩展也非核心字段）

---

## 5. 请求策略

### 5.1 并行 + 限流

- **场景间**：三个场景（onesite/search/display）并行请求
- **场景内**：分页请求串行执行，每次请求间加 300-500ms 随机延迟
- **全局并发**：所有 API 请求共享一个全局限流队列，最大并发数 3
- **超时**：单个请求 15 秒超时

### 5.2 分页策略

- 每页 40 条（pageSize: 40）
- 串行翻页，直到拉满 maxPlans 或无更多数据
- 返回 `totalPlans`（API 返回的总数）和 `fetchedPlans`（实际拉取数）

### 5.3 重试

- API 请求失败自动重试 1 次（间隔 1 秒）
- 重试失败则该场景标记为 error，不阻塞其他场景

---

## 6. 分类诊断逻辑

严格复刻 Chrome 扩展的 `diagnose()` 函数：

```typescript
function diagnose(plans: PlanItem[], benchmarkRoi: number): Diagnosis {
  const above = [];     // ROI > benchmarkRoi
  const below = [];     // 0 < ROI <= benchmarkRoi
  const noReturn = [];  // ROI === 0 且 spend > 0
  const zeroSpend = []; // spend === 0

  for (const p of plans) {
    const sp = parseFloat(p.spend) || null;
    const roi = parseFloat(p.roi) || 0;

    const item = {
      ...p,
      spendVal: sp === 0 ? 0 : sp,
      roiVal: roi,
      gmvVal: parseFloat(p.totalGmv) || 0,
      parsed: parsePlanName(p.name),
    };

    if (sp === null || sp === undefined) continue;  // 无数据跳过
    if (sp === 0) { zeroSpend.push(item); continue; }
    if (roi > benchmarkRoi) above.push(item);
    else if (roi > 0) below.push(item);
    else noReturn.push(item);
  }

  // 排序
  above.sort((a, b) => b.roiVal - a.roiVal);         // ROI 降序
  below.sort((a, b) => a.roiVal - b.roiVal);          // ROI 升序
  noReturn.sort((a, b) => (b.spendVal||0) - (a.spendVal||0)); // 花费降序

  const totalSpend = [...above, ...below, ...noReturn]
    .reduce((sum, p) => sum + (p.spendVal || 0), 0);

  return { above, below, noReturn, zeroSpend, totalSpend, benchmarkRoi };
}
```

### 6.1 基准 ROI

每个场景用该场景自身的汇总 ROI 作为 benchmarkRoi（通过 `report/query.json` 获取）。

### 6.2 计划名清洗 (_planKey)

保留 Chrome 扩展的清洗逻辑，去除可能的动态状态后缀：

```typescript
const STATUS_SUFFIXES = [
  '频繁撞线预警', '数据稳定期', '预算撞线', '效果波动期',
  '学习期', '出价探索中', '审核中', '已删除',
];

function cleanPlanName(name: string): string {
  let cleaned = name;
  for (const suffix of STATUS_SUFFIXES) {
    cleaned = cleaned.replace(suffix, '').trim();
  }
  return cleaned;
}
```

### 6.3 计划名解析 (parsePlanName)

```typescript
function parsePlanName(name: string): { product: string; plan: string; group: string } {
  // 从 "平台推荐 计划：XXX 计划组：YYY" 格式解析
  const planMatch = name.match(/计划[：:]\s*(.+?)(?:\s+计划组|$)/);
  const groupMatch = name.match(/计划组[：:]\s*(.+?)$/);
  return {
    product: planMatch?.[1] || name,
    plan: planMatch?.[1] ? `${planMatch[1]}${groupMatch?.[1] ? '_' + groupMatch[1] : ''}` : name,
    group: groupMatch?.[1] || '',
  };
}
```

---

## 7. 快照存储

### 7.1 存储路径

```
~/.eshop-mcp/snapshots/{storeName}/{YYYY-MM-DD}.json
```

### 7.2 快照格式

与 Chrome 扩展的 `buildSnapshot()` 对齐：

```typescript
interface Snapshot {
  ts: number;              // 时间戳（毫秒）
  summary: {
    [sceneKey: string]: {
      spend: number;
      gmv: number;
      roi: number;
      wasteSpend: number;  // noReturn 类计划的花费合计
    };
  };
  plans: {
    [sceneKey: string]: {
      [planKey: string]: {  // 'pid_{planId}' 或清洗后的计划名
        cat: 'above' | 'below' | 'noReturn' | 'zeroSpend';
        spend: number;
        roi: number;
        name: string;       // 截断至30字符
        planId: string;
      };
    };
  };
}
```

### 7.3 存储策略

- 每次巡店成功后追加快照到当天文件的数组中
- 单天最多保留 10 个快照（超出删除最早的）
- 日期文件保留 90 天（超出自动清理）

---

## 8. CDP 配置

### 8.1 环境变量

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `ESHOP_MCP_DATA_DIR` | `~/.eshop-mcp/` | 数据存储根目录 |
| `CDP_PORT` | `9222` | Chrome 远程调试端口 |
| `CHROME_USER_DATA_DIR` | `~/ChromeDebug` | Chrome 用户数据目录 |
| `MAX_PLANS` | `200` | 每场景最大计划拉取数 |
| `NO_PROXY` | `*` | 绕过系统代理（CDP 需要） |

### 8.2 Chrome 启动参数

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=${CDP_PORT} \
  --user-data-dir=${CHROME_USER_DATA_DIR}
```

跨平台 Chrome 路径检测：
- macOS: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`
- Windows: `C:\Program Files\Google\Chrome\Application\chrome.exe`
- Linux: `/usr/bin/google-chrome` 或 `/usr/bin/chromium-browser`

### 8.3 登录检测

打开 `https://one.alimama.com` 后，监听页面 URL 变化：
- 未登录：停留在登录页（URL 包含 `login` 或 `uac`）
- 登录成功：跳转到 `one.alimama.com/index.html` 或包含 `csrfId` 参数的 URL
- 轮询间隔：2 秒
- 超时：5 分钟（返回超时错误）

---

## 9. 多店铺支持

### 9.1 账号标识

- 第一版使用 `checkAccess.json` 返回的用户 ID 或昵称作为 accountId
- 后续逆向到店铺名接口后切换为真实店铺名

### 9.2 Cookie 隔离

每个 accountId 独立存储 cookie：
```
~/.eshop-mcp/cookies/{accountId}.json
```

### 9.3 patrol_store 的 storeName 参数

用户传入的 `storeName` 用于快照存储的目录标识。与 accountId 是多对一关系（一个账号可能有多个叫法，但 cookie 是同一套）。

当前账号的 cookie 自动从最近更新的 cookie 文件中获取。后续版本可增加 accountId 参数显式指定。

---

## 10. 错误处理

### 10.1 错误类型

| 错误码 | 含义 | 触发条件 | 用户提示 |
|--------|------|----------|----------|
| `COOKIE_EXPIRED` | Cookie 过期 | checkAccess 失败 + CDP 刷新失败 | "请使用 login tool 登录阿里妈妈" |
| `CDP_UNAVAILABLE` | Chrome 未启动 | CDP 连接失败 | "请使用 login tool 启动 Chrome 并登录" |
| `SCENE_FAILED` | 场景请求失败 | 某场景 API 报错 | 返回成功场景数据 + 失败场景错误信息 |
| `RATE_LIMITED` | 被风控限流 | API 返回风控响应 | "请稍后重试，阿里妈妈风控限制" |
| `NO_DATA` | 无有效数据 | 所有场景都失败 | "所有场景数据获取失败" |

### 10.2 部分失败策略

三场景并行，任一场景失败不阻塞其他场景。返回结果中：
- 成功场景：正常的 diagnosis 数据
- 失败场景：`errors` 数组中包含 `{ scene, error }` 条目

---

## 11. 文件结构

```
src/
├── index.ts                   # MCP server 入口 + tool 注册
├── tools/
│   ├── patrol.ts              # patrol_store tool 实现
│   ├── login.ts               # login tool 实现
│   └── refresh-cookie.ts      # refresh_cookie tool 实现
├── api/
│   ├── client.ts              # 阿里妈妈 API 客户端（请求封装）
│   ├── types.ts               # API 请求/响应类型定义
│   └── rate-limiter.ts        # 全局限流队列
├── cookie/
│   ├── manager.ts             # Cookie 读写管理
│   ├── cdp.ts                 # CDP 连接 + cookie 提取
│   └── chrome-launcher.ts     # Chrome 进程启动
├── diagnosis/
│   ├── diagnose.ts            # 分类诊断逻辑（复刻 diagnose()）
│   ├── plan-parser.ts         # 计划名解析 + 清洗
│   └── field-mapper.ts        # API 字段到扩展字段的映射
├── storage/
│   ├── snapshot.ts            # 快照存储管理
│   └── paths.ts               # 存储路径管理
└── config.ts                  # 环境变量 + 默认配置
```

---

## 12. 依赖

```json
{
  "@modelcontextprotocol/sdk": "已有",
  "zod": "已有",
  "chrome-remote-interface": "CDP 连接库",
  "cross-spawn": "跨平台进程启动（可选，用 child_process 也行）"
}
```

---

## 13. 决策记录

| 决策项 | 选择 | 原因 |
|--------|------|------|
| Cookie 续期 | 每次请求前自动检测 | 对用户透明，无感知 |
| 基准 ROI | 沿用扩展逻辑（场景汇总ROI） | 保持行为一致 |
| 字段格式 | 严格对齐扩展 | 完美复刻需求 |
| 请求策略 | 三场景并行 + 场景内串行限流 | 平衡速度与风控 |
| CDP 降级 | 失败时返回错误引导登录 | 用户有主动权 |
| csrfId | 和 cookie 一起从 CDP 提取 | 统一管理 |
| 一致性校验 | 去掉（API数据精确） | 简化输出 |
| 快照存储 | 本地 JSON + 按日期店铺分文件 | 简单可靠 |
| 存储路径 | ~/.eshop-mcp/ + 环境变量覆盖 | 跨平台兼容 |
| 多店铺 | 支持，cookie 按 accountId 隔离 | 实际需求 |
| 登录流程 | CDP 自动打开浏览器 + URL 跳转检测 | 自动化程度高 |
| 写操作 | 第一版不含 | 先稳定只读功能 |
| 归因模型 | 固定默认参数 | 和万相台页面一致 |
| 计划名清洗 | 保留 _planKey 逻辑 | 防御性设计 |
| 店铺名 | 第一版用 accountId 代替，后续逆向接口 | 渐进式开发 |
| Tool 粒度 | 一个主 tool + scenes 过滤参数 | 灵活且简洁 |
| 分页 | 自动全量拉取（受 maxPlans 限制） | 和扩展行为一致 |
| 计划状态 | 默认只看投放中 | 和扩展一致 |
| 时间范围 | 默认今天，支持自定义 | 灵活性 |
| 部分失败 | 返回成功数据 + 失败信息 | 不浪费已获取数据 |
| CDP 端口 | 环境变量可配 | 灵活性 |

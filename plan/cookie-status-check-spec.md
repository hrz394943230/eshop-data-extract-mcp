# Cookie 状态检查工具规格书

> 暴露 cookie 可用性检查能力，让 AI agent 主动探测登录态

---

## 1. 问题背景

当前 cookie 校验逻辑（`getValidCookie`）仅在数据工具调用时被动触发。存在两个问题：

1. **AI agent 无法提前探测**：执行批量任务前不知道哪些平台可用，只有调用失败时才发现 cookie 过期，浪费一轮交互
2. **Taobao checkAccess 是假验证**：只看 `unb` cookie 字符串是否存在，不发真实请求 — 服务端已过期的会话仍返回 `valid: true`

---

## 2. 设计决策

### 2.1 Cookie 状态模型

经讨论，cookie 对外只有 **3 种状态**：

| 状态 | 含义 | 用户动作 |
|------|------|---------|
| `VALID` | 可用 | 无 |
| `NOT_FOUND` | 本地无存储，从未登录 | 调用 login tool |
| `EXPIRED` | 会话失效（含自动恢复失败） | 调用 login tool |

**排除的状态及理由**：

- ~~`TOKEN_EXPIRED`~~：短期 token 过期是内部实现细节，由 `mtopRequest` / `getDmpAuth` 自动恢复，对调用方透明。自动恢复成功 = `VALID`，失败 = `EXPIRED`
- ~~`BLOCKED`~~：风控拦截不是 cookie 状态，而是 API 请求层的响应状态，应在各平台 API client 中处理，不混入 cookie 校验逻辑

### 2.2 Taobao checkAccess 增强

现状：仅解析 cookieString 检查 `unb` 是否存在（纯字符串操作，不发网络请求）

问题：`unb` 存在 ≠ 会话有效。cookie 文件里永远有 `unb`，直到被删除。

方案：改为发一次轻量 mtop 请求真实验证会话。

---

## 3. 改动清单

### 3.1 增强 Taobao `checkAccess`（platforms/taobao.ts）

```typescript
// src/cookie/platforms/taobao.ts

import { MTOP_BASE, APP_KEY, MTOP_HEADERS } from '../../taobao/config.js';

export const taobaoPlatform: PlatformDef = {
  // ... id, cookieUrls, seedUrl, extractCsrf, extractTokens 不变

  async checkAccess(cookieString, _csrf, tokens) {
    // 1. 快速检查：unb 不存在直接 false
    const hasUnb = cookieString.split('; ').some(c => c.startsWith('unb='));
    if (!hasUnb) return { valid: false };

    // 2. 用 mtop.common.getTimestamp 验证会话是否真的有效
    //    这是最轻量的 mtop 接口，不需要有效 _m_h5_tk 签名也能判断登录态
    try {
      const m_h5_tk = tokens._m_h5_tk ?? '';
      const token = m_h5_tk.split('_')[0] || '';
      const t = String(Date.now());
      const data = '{}';
      const sign = md5(`${token}&${t}&${APP_KEY}&${data}`);

      const params = new URLSearchParams({
        jsv: '2.7.2', appKey: APP_KEY, t, sign,
        api: 'mtop.common.getTimestamp', v: '1.0',
        dataType: 'json', data,
      });

      const res = await fetch(
        `${MTOP_BASE}/mtop.common.getTimestamp/1.0/?${params}`,
        {
          headers: { ...MTOP_HEADERS, Cookie: cookieString },
          signal: AbortSignal.timeout(5000),
        },
      );

      if (!res.ok) return { valid: false };
      const json = await res.json();
      const ret = json?.ret?.[0] ?? '';

      // ret 包含 SESSION_EXPIRED / SID_INVALID 等表示登录态失效
      if (ret.includes('SESSION_EXPIRED') || ret.includes('SID_INVALID') || ret.includes('FAIL_SYS_USER_VALIDATE')) {
        return { valid: false };
      }

      // 请求成功（即使 token 过期也只是签名问题，不代表会话失效）
      return { valid: true, accountId: undefined };
    } catch {
      // 网络异常时保守返回 valid（避免因网络抖动误判为过期）
      // unb 存在 + 网络不可达 → 保持现有行为
      return { valid: true, accountId: undefined };
    }
  },
};
```

**关键判断逻辑**：
- `unb` 不存在 → `false`（cookie 文件被清或格式异常）
- mtop 返回 `SESSION_EXPIRED` / `SID_INVALID` / `FAIL_SYS_USER_VALIDATE` → `false`（服务端确认过期）
- mtop 返回 `TOKEN_EXPIRED` → `true`（签名 token 过期 ≠ 会话过期，token 可自动刷新）
- 网络异常 → `true`（保守策略，不因网络问题误触登录流程）

**需要提取的工具函数**：`md5` 当前定义在 `src/taobao/api/mtop.ts`，需提取到共享位置（如 `src/utils/crypto.ts`）或在 taobao platform 中独立导入。

### 3.2 新增 MCP Tool `check_cookie_status`

```typescript
// src/index.ts 新增

server.tool(
  'check_cookie_status',
  '检查指定平台（或全部平台）的 cookie 登录状态',
  {
    platform: z
      .enum(['wxt', 'dmp', 'taobao', 'all'])
      .default('all')
      .describe('要检查的平台，默认检查全部'),
  },
  checkCookieStatusTool,
);
```

### 3.3 实现 `checkCookieStatusTool`

```typescript
// src/tools/check-cookie-status.ts

import { loadLatestCookie } from '../cookie/manager.js';
import { getPlatform, PLATFORMS } from '../cookie/platform-registry.js';

export interface CookiePlatformStatus {
  platform: string;
  status: 'VALID' | 'NOT_FOUND' | 'EXPIRED';
  accountId?: string;
  updatedAt?: string;
  /** 状态为非 VALID 时的行动建议 */
  action?: string;
}

export async function checkCookieStatusTool(
  { platform }: { platform: string },
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const platformIds = platform === 'all'
    ? PLATFORMS.map(p => p.id)
    : [platform];

  const results: CookiePlatformStatus[] = [];

  // 并行检查所有目标平台
  await Promise.all(platformIds.map(async (pid) => {
    const status = await checkOnePlatform(pid);
    results.push(status);
  }));

  return {
    content: [{
      type: 'text',
      text: JSON.stringify(results, null, 2),
    }],
  };
}

async function checkOnePlatform(platformId: string): Promise<CookiePlatformStatus> {
  const stored = await loadLatestCookie(platformId);

  // 状态 1: NOT_FOUND
  if (!stored) {
    const loginTool = platformId === 'taobao' ? 'tb_login' : 'alimama_login';
    return {
      platform: platformId,
      status: 'NOT_FOUND',
      action: `请调用 ${loginTool} 登录`,
    };
  }

  // 状态 2/3: 验证是否有效
  const platformDef = getPlatform(platformId);
  try {
    const res = await platformDef.checkAccess(
      stored.cookieString, stored.csrfId, stored.tokens,
    );

    if (res.valid) {
      return {
        platform: platformId,
        status: 'VALID',
        accountId: res.accountId || stored.accountId,
        updatedAt: stored.updatedAt,
      };
    }
  } catch {
    // checkAccess 异常 → 视为过期
  }

  const loginTool = platformId === 'taobao' ? 'tb_login' : 'alimama_login';
  return {
    platform: platformId,
    status: 'EXPIRED',
    accountId: stored.accountId,
    updatedAt: stored.updatedAt,
    action: `Cookie 已过期，请调用 ${loginTool} 重新登录`,
  };
}
```

**设计要点**：

1. **不触发 CDP 自动刷新** — `check_cookie_status` 是只读探测，不应有副作用。与 `getValidCookie` 不同，它不尝试 CDP 刷新，只报告当前状态
2. **并行检查** — `all` 模式下 3 个平台并行验证，减少总耗时
3. **返回 action 字段** — 告诉 AI agent 下一步该调用什么 tool，形成闭环

### 3.4 `PlatformDef.checkAccess` 接口不变

现有接口 `{ valid: boolean; accountId?: string }` 足够表达 VALID / EXPIRED 两态。NOT_FOUND 在 manager 层通过 `loadLatestCookie` 返回 null 判断，不需要 platform 层感知。无需修改接口。

---

## 4. 文件变更总览

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `src/cookie/platforms/taobao.ts` | **修改** | checkAccess 从纯 unb 检查改为 mtop 真实验证 |
| `src/tools/check-cookie-status.ts` | **新增** | check_cookie_status tool 实现 |
| `src/index.ts` | **修改** | 注册 check_cookie_status tool |
| `src/utils/crypto.ts` | **新增**（可选） | 提取 md5 工具函数供 taobao platform 和 mtop.ts 共用 |

---

## 5. 返回示例

### 全部可用

```json
[
  { "platform": "wxt",    "status": "VALID", "accountId": "kissair旗舰店:claw", "updatedAt": "2026-04-22T10:00:00Z" },
  { "platform": "dmp",    "status": "VALID", "accountId": "kissair旗舰店",       "updatedAt": "2026-04-22T10:00:00Z" },
  { "platform": "taobao", "status": "VALID", "accountId": "default",             "updatedAt": "2026-04-22T09:30:00Z" }
]
```

### 部分过期

```json
[
  { "platform": "wxt",    "status": "VALID",   "accountId": "kissair旗舰店:claw", "updatedAt": "2026-04-22T10:00:00Z" },
  { "platform": "dmp",    "status": "EXPIRED", "accountId": "kissair旗舰店",       "updatedAt": "2026-04-20T08:00:00Z", "action": "Cookie 已过期，请调用 alimama_login 重新登录" },
  { "platform": "taobao", "status": "NOT_FOUND", "action": "请调用 tb_login 登录" }
]
```

---

## 6. 测试计划

| # | 场景 | 预期 |
|---|------|------|
| 1 | 无任何 cookie 文件 | 3 个平台均返回 `NOT_FOUND` |
| 2 | WXT cookie 有效 | WXT 返回 `VALID` + accountId |
| 3 | Taobao cookie 文件存在但 unb 缺失 | 返回 `EXPIRED` |
| 4 | Taobao cookie 有 unb 但服务端会话过期 | 返回 `EXPIRED`（新 checkAccess 能检测到） |
| 5 | Taobao cookie 有效但 _m_h5_tk 过期 | 返回 `VALID`（token 过期 ≠ 会话过期） |
| 6 | 网络不可达时 Taobao 有 unb | 返回 `VALID`（保守策略） |
| 7 | 指定单平台 `platform: 'wxt'` | 只返回 WXT 一条结果 |
| 8 | check 操作不触发 CDP 刷新 | 验证无 CDP 连接发生（只读） |

---

## 7. 非目标

- Cookie 自动刷新（已有 `getValidCookie` + CDP 机制，本 spec 不改动）
- 风控检测（属于 API client 层，不在 cookie 状态范围内）
- 多账号状态查询（当前每平台只存最新一个账号）

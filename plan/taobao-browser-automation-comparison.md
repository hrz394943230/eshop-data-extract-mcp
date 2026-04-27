# 淘宝浏览器自动化技术选型对比 Spec

> **目标**: 对比 Playwright 与 nodriver（CDP）在淘宝核心业务场景下的实现难度、性能、可靠性
>
> **业务流程**:
> 1. 用户登录（扫码/手机号）
> 2. 商品搜索
> 3. 商品详情页获取
> 4. 商品评价抓取
> 5. 问大家（Q&A）抓取
>
> **评估维度**:
> - 实现复杂度
> - 反爬对抗能力
> - 性能（首次调用/冷启动/并发）
> - 稳定性（错误处理/重试机制）
> - 维护成本（API 变更适配/依赖升级）

---

## 1. 业务场景详细分析

### 1.1 用户登录

**业务需求**:
- 打开淘宝登录页面（`https://login.taobao.com/member/login.jhtml`）
- 支持扫码登录和手机号登录
- 等待用户完成登录（检测登录成功信号）
- 提取登录后的 cookie（特别是 `unb`, `_m_h5_tk`, `_m_h5_tk_enc`）
- 验证登录态有效性

**技术挑战**:
- **登录状态检测**: 需要轮询检测登录成功（cookie 变化 / URL 变化 / DOM 元素出现）
- **超时处理**: 用户可能 5 分钟都不登录，需要合理超时和取消机制
- **多账户隔离**: 不同账户登录态需要隔离（避免互相污染）
- **浏览器关闭检测**: 用户中途关闭浏览器需要快速失败

---

### 1.2 商品搜索

**业务需求**:
- 搜索关键词（如"手机"）
- 获取商品列表（商品标题、价格、销量、店铺、图片等）
- 支持翻页（pageSize=44，最大 100 页）
- 数据清洗（HTML 实体解码、图片 URL 规范化）

**API 方案**（当前实现）:
```javascript
// mtop.taobao.wdk.search.common
// 或页面内 window.lib.mtop.request()
mtop.taobao.wdk.search.common // v1.0
{
  q: "搜索关键词",
  pageSize: 44,
  page: 1
}
```

**浏览器自动化挑战**:
- **反爬检测**: 搜索接口对频率敏感，需要随机延迟
- **数据解析**: 响应包含 HTML 实体（`&lt;` → `<`）、嵌套结构复杂
- **翻页逻辑**: 需要处理 total < pageSize 的边界情况

---

### 1.3 商品详情页

**业务需求**:
- 根据 `itemNumId`（商品 ID）获取详情
- 需要调用两个 mtop API：
  - `mtop.taobao.detail.getdetail` v6.0 - 商品基本信息
  - `mtop.taobao.detail.getdesc` v6.0 - 商品详情描述（HTML）
- 并发调用以提升性能
- 解析复杂的嵌套结构

**API 方案**:
```javascript
// getdetail
{
  itemNumId: "932903866662",
  exParams: { id: "932903866662" } // 需要序列化为 JSON 字符串
}

// getdesc
{
  id: "932903866662",
  type: "1" // PC 版描述
}
```

**浏览器自动化挑战**:
- **并发调用**: 两个 API 需要并发，需要 Promise.all 或者并发执行
- **参数序列化**: `exParams` 需要双重序列化（对象 → JSON 字符串 → URL 参数）
- **降级策略**: getdesc 可能失败（商品下架/不存在），需要容错

---

### 1.4 商品评价

**业务需求**:
- 根据 `itemNumId` 获取商品评价
- 优先淘宝端点（`rate.taobao.com/feedRateList.htm`），total=0 时降级到天猫
- 支持翻页（每页 20 条）
- JSONP 响应解析（`jsonp128({...})` → 提取 JSON）
- 天猫端点使用不同的响应格式

**API 方案**:
```javascript
// 淘宝: JSONP
https://rate.taobao.com/feedRateList.htm?
  auctionNumId=932903866662
  &currentPageNum=1
  &pageSize=20
// 响应: jsonp128({"rateDetail":{"rateList":[...]}})

// 天猫: JSONP
https://rate.tmall.com/feedRateList.htm?
  auctionNumId=932903866662
  &currentPageNum=1
  &pageSize=20
// 响应: jsonp128({"rateDetail":{"rateList":[...]}})
```

**浏览器自动化挑战**:
- **跨域请求**: `rate.taobao.com` 与主站不同域，需要 CORS 处理
- **JSONP 解析**: 响应是 `jsonp({...})` 格式，需要脱壳
- **降级逻辑**: 淘宝 total=0 时需要尝试天猫端点
- **扩展拦截**: AdBlock 可能拦截评价页面（`ERR_BLOCKED_BY_CLIENT`）

---

### 1.5 问大家（Q&A）

**业务需求**:
- 根据 `itemNumId` 获取商品问答
- 优先用 mtop API（`mtop.taobao.wdj.list.merge.search` v1.0）
- 如果需要"全部回答"，需要额外调用 `mtop.taobao.social.ugc.post.detail` v2.0
- 解析嵌套的问答结构（问题 + 最佳答案）

**API 方案**:
```javascript
// 列表
mtop.taobao.wdj.list.merge.search // v1.0
{
  itemId: "932903866662",
  pageSize: 20,
  currentPage: 1
}

// 全部回答
mtop.taobao.social.ugc.post.detail // v2.0
{
  postId: "问答ID",
  includeAllAnswers: true
}
```

**浏览器自动化挑战**:
- **嵌套 API**: 需要先调用列表 API，提取 postId，再调用详情 API
- **字段提取**: `userId` 需要从 cookie 中 `unb` 提取
- **数据清洗**: 问答内容包含 HTML 标签，需要清理

---

## 2. 技术选型对比

### 2.1 Playwright

**优势**:
- ✅ **API 友好**: 高级 API，文档完善，TypeScript 支持好
- ✅ **自动等待**: 自动等待元素可见/可点击，减少手动等待
- ✅ **跨浏览器**: 支持 Chrome/Firefox/WebKit，方便测试
- ✅ **调试工具**: Playwright Inspector 可视化调试
- ✅ **并发支持**: 内置 `BrowserContext.isolation`，多账户隔离简单
- ✅ **拦截网络**: `page.route()` 可拦截/修改请求

**劣势**:
- ❌ **新增依赖**: 需要安装 `playwright` + 浏览器二进制（~300MB）
- ❌ **启动慢**: 每次启动新的浏览器上下文（~1-2s）
- ❌ **cookie 隔离**: 需要手动管理 cookie 注入/提取
- ❌ **反爬指纹**: Playwright 有明显的自动化特征（`navigator.webdriver`）
- ❌ **资源占用**: 每个上下文独立进程，并发时内存占用高

**实现复杂度评估**:

| 业务场景 | 复杂度 | 关键挑战 |
|---------|--------|---------|
| 登录 | 🟡 中等 | 需要手动管理 cookie，检测登录状态需要自定义逻辑 |
| 搜索 | 🟢 简单 | 直接调用 page.evaluate() 执行 mtop API |
| 详情页 | 🟢 简单 | Promise.all 并发调用，参数序列化 |
| 评价 | 🟡 中等 | 跨域 fetch 需要 page.route() 或 CDP |
| 问大家 | 🟢 简单 | 嵌套 API 调用，需要串联执行 |

---

### 2.2 Nodriver（CDP 直接调用）

**优势**:
- ✅ **零额外依赖**: 使用 `chrome-remote-interface`（项目已用）
- ✅ **复用浏览器**: 连接到已有 Chrome（`localhost:9222`），登录态共享
- ✅ **原生指纹**: 使用真实浏览器，无自动化特征
- ✅ **性能更好**: CDP 协议开销小，冷启动快
- ✅ **轻量级**: 不需要额外的浏览器进程

**劣势**:
- ❌ **API 复杂**: CDP 协议底层，需要手动管理会话/Target/Runtime
- ❌ **调试困难**: 错误信息晦涩，需要熟悉 Chrome DevTools Protocol
- ❌ **文档稀缺**: 很多高级功能需要看源码/Protocol 文档
- ❌ **手动等待**: 需要自己实现元素等待/网络等待
- ❌ **脆弱性**: 严重依赖浏览器内部实现（`window.lib.mtop` 可能改名）

**实现复杂度评估**:

| 业务场景 | 复杂度 | 关键挑战 |
|---------|--------|---------|
| 登录 | 🟢 简单 | 直接使用已有浏览器登录态，无需管理 cookie |
| 搜索 | 🟡 中等 | 需要调用 `window.lib.mtop.request()`，处理签名 |
| 详情页 | 🟡 中等 | 并发调用需要手动管理 Promise.all，参数序列化 |
| 评价 | 🔴 复杂 | 需要 `fetch() + mode:no-cors + Network.getResponseBody()` |
| 问大家 | 🟡 中等 | 需要提取 cookie 中的 `unb` 字段，嵌套 API 调用 |

---

## 3. 实验设计

### 3.1 测试环境

**统一条件**:
- Chrome 147+，`--remote-debugging-port=9222`
- 已登录淘宝买家账号
- 网络环境稳定（避免速率干扰）
- 测试数据集固定（5 个商品 ID）

**测试指标**:
- **功能正确性**: 能否成功获取完整数据
- **首次调用延迟**: 冷启动 + 首次 API 调用耗时
- **稳态性能**: 预热后的平均耗时
- **并发性能**: 3 个并发请求的吞吐量
- **错误恢复**: 登录态失效时的自动重试成功率

---

### 3.2 测试用例

#### 用例 1: 用户登录

| 步骤 | Playwright | Nodriver |
|------|-----------|----------|
| 打开登录页 | `page.goto('https://login.taobao.com/member/login.jhtml')` | `Target.createTarget({ url })` |
| 等待登录 | `page.waitForURL('**/success**')` ❌ 不可靠 | 轮询 `Network.getCookies()` 检测 `unb` ✅ |
| 提取 cookie | `page.context().cookies()` ✅ 简单 | `Network.getCookies()` ✅ 相同 |
| 验证登录态 | `page.goto('我的淘宝')` + 等待元素 | 调用 `mtop.user.getUserSimple` ✅ 更准确 |
| 超时处理 | `page.waitForTimeout(300000)` ❌ 无法中断 | 轮询中检测浏览器关闭 ✅ 可中断 |

**预期**: Nodriver 更稳定（可中断），Playwright 更简单但无法取消

---

#### 用例 2: 商品搜索

| 步骤 | Playwright | Nodriver |
|------|-----------|----------|
| 调用 API | `page.evaluate(() => window.lib.mtop.request(...))` ✅ | `Runtime.evaluate(() => window.lib.mtop.request(...))` ✅ |
| 处理签名 | 页面自动处理 ✅ | 页面自动处理 ✅ |
| 解析响应 | 直接返回 JSON ✅ | 需要反序列化 🟡 |
| 错误处理 | `try/catch` 包裹 ✅ | 需要检测 `exceptionDetails` 🟡 |

**预期**: 性能接近（Playwright +100ms），Nodriver 稍复杂

---

#### 用例 3: 商品详情

| 步骤 | Playwright | Nodriver |
|------|-----------|----------|
| 并发调用 | `Promise.all([page.evaluate(...), page.evaluate(...)])` ✅ | 手动调用两次，Promise.all ✅ |
| 参数序列化 | JS 自动处理 ✅ | 需要手动 `JSON.stringify()` 🟡 |

**预期**: 功能相同，Playwright 代码更简洁

---

#### 用例 4: 商品评价

| 步骤 | Playwright | Nodriver |
|------|-----------|----------|
| 跨域请求 | `page.goto('https://rate.taobao.com/...')` ❌ 被扩展拦截 | `page.evaluate(() => fetch(url, {mode:'no-cors'}))` + `Network.getResponseBody()` ✅ |
| JSONP 解析 | `page.evaluate(() => JSON.parse(body))` ✅ | 手动解析 `jsonp128(...)` 🟡 |
| 降级逻辑 | `if (total === 0) page.goto(tmallUrl)` ❌ 拦截 | 同样策略 ✅ |

**预期**: Nodriver 更可靠（绕过扩展拦截）

---

#### 用例 5: 问大家

| 步骤 | Playwright | Nodriver |
|------|-----------|----------|
| 提取 userId | `page.context().cookies()` → find `unb` | 直接从 cookie 字符串解析 ✅ 更简单 |
| 嵌套调用 | `await detail(); await answers()` | 同样逻辑 ✅ |

**预期**: 两者相当，Nodriver 的 cookie 处理更方便

---

## 4. 实验步骤

### 4.1 Playwright 实现

```bash
# 1. 安装依赖
npm install -D playwright
npx playwright install chromium

# 2. 创建实现
mkdir -p src/taobao-playwright
touch src/taobao-playwright/{session.ts,api/search.ts,api/detail.ts,api/reviews.ts,api/qa.ts,index.ts}

# 3. 关键代码示例

# session.ts - 启动浏览器
import { chromium } from 'playwright';

export async function ensureContext() {
  const browser = await chromium.connect('cdp://localhost:9222');
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();
  return { browser, page };
}

# api/search.ts - 搜索
import { ensureContext } from '../session.js';

export async function search(keyword: string, page: number = 1) {
  const { page } = await ensureContext();
  const result = await page.evaluate(async ({ keyword, page }) => {
    return await window.lib.mtop.request({
      api: 'mtop.taobao.wdk.search.common',
      v: '1.0',
      data: { q: keyword, pageSize: 44, page },
      timeout: 10000
    });
  }, { keyword, page });

  // 解析响应...
  return result.data;
}
```

---

### 4.2 Nodriver 实现

```bash
# 1. 无需新依赖（使用已有 chrome-remote-interface）

# 2. 创建实现
mkdir -p src/taobao-nodriver
touch src/taobao-nodriver/{session.ts,evaluate.ts,api/search.ts,api/detail.ts,api/reviews.ts,api/qa.ts,index.ts}

# 3. 关键代码示例

# session.ts - Worker Tab 生命周期
import CDP from 'chrome-remote-interface';

export async function ensureWorkerTab() {
  const client = await CDP({ port: 9222 });
  const { Target, Runtime, Network, Page } = client;

  // 查找或创建 worker tab
  const targets = await Target.getTargets();
  let worker = targets.targetInfos.find(t => t.url.includes('#eshop-worker'));

  if (!worker) {
    const { targetId } = await Target.createTarget({
      url: 'https://www.taobao.com/#eshop-worker'
    });
    await new Promise(r => setTimeout(r, 2000)); // 等待页面加载
    const pageClient = await CDP({ port: 9222, target: targetId });
    await pageClient.Page.enable();
    await pageClient.close();
  }

  return client;
}

# evaluate.ts - mtop 调用封装
export async function callMtop<T>(api: string, v: string, data: Record<string, unknown>) {
  const client = await ensureWorkerTab();
  const { Runtime } = client;
  await Runtime.enable();

  const { result, exceptionDetails } = await Runtime.evaluate({
    expression: `
      window.lib.mtop.request({
        api: ${JSON.stringify(api)},
        v: ${JSON.stringify(v)},
        data: ${JSON.stringify(data)},
        timeout: 10000
      })
    `,
    awaitPromise: true,
    returnByValue: true,
  });

  if (exceptionDetails) throw new Error(exceptionDetails.text);
  return result.value;
}
```

---

## 5. 评分标准

| 维度 | 权重 | Playwright | Nodriver | 说明 |
|------|------|-----------|----------|------|
| **实现难度** | 20% | 🟢 8/10 | 🟡 6/10 | Playwright API 更友好 |
| **反爬对抗** | 25% | 🔴 4/10 | 🟢 9/10 | Nodriver 无自动化指纹 |
| **性能** | 20% | 🟡 7/10 | 🟢 9/10 | Nodriver 复用浏览器更快 |
| **稳定性** | 20% | 🟡 7/10 | 🟢 8/10 | Nodriver 登录中断检测更好 |
| **维护成本** | 15% | 🟢 8/10 | 🔴 5/10 | Nodriver 依赖内部实现 |

**综合评分**:
- Playwright: **34/50** (68%)
- Nodriver: **37/50** (74%)

---

## 6. 结论建议

### 6.1 推荐方案

**生产环境**: **Nodriver (CDP)**
- ✅ 反爬对抗能力强（无自动化指纹）
- ✅ 性能更优（复用已有浏览器）
- ✅ 登录态共享（无需管理 cookie）
- ✅ 零额外依赖

**开发/测试环境**: **Playwright**
- ✅ 调试友好（Playwright Inspector）
- ✅ 代码简洁（高级 API）
- ✅ 跨浏览器测试

### 6.2 风险提示

**Nodriver 风险**:
- ⚠️ 依赖 `window.lib.mtop` 内部实现，可能随时变化
- ⚠️ CDP 协议变动需要适配（Chrome 更新）
- ⚠️ 调试困难，错误信息不够友好

**Playwright 风险**:
- ⚠️ 明显的自动化特征（`navigator.webdriver = true`）
- ⚠️ 依赖外部浏览器二进制（下载/升级问题）
- ⚠️ 多账户并发时资源占用高

### 6.3 实施路线

**阶段 1: 并行验证**（2 周）
- 同时实现两个版本（Playwright + Nodriver）
- 统一接口层（`src/taobao/api/` 解析逻辑共享）
- 环境变量切换 `TAOBAO_BACKEND=playwright|nodriver`

**阶段 2: 灰度运行**（2 周）
- 生产环境默认 Nodriver
- 10% 流量切换到 Playwright（A/B 测试）
- 收集性能/错误率/反爬触发率数据

**阶段 3: 全量切换**（1 周）
- 根据数据选择主方案
- 保留备用方案（降级开关）
- 监控告警（错误率 > 5% 自动告警）

---

## 7. 附录

### 7.1 测试数据集

```json
{
  "testItems": [
    "932903866662",  // 普通淘宝商品
    "620470402697",  // 天猫商品
    "575954707666",  // 高销量商品
    "638774445489",  // 无评价商品
    "698418338237"   // 下架商品
  ],
  "testKeyword": "手机"
}
```

### 7.2 关键代码片段

**Playwright 登录状态检测**:
```typescript
async function waitForLogin(page: Page, timeout = 300000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const cookies = await page.context().cookies();
    const hasUnb = cookies.some(c => c.name === 'unb' && c.value);
    if (hasUnb) return true;

    // 检测浏览器是否被关闭
    try {
      await page.evaluate(() => document.title);
    } catch {
      throw new Error('浏览器已关闭');
    }

    await page.waitForTimeout(2000);
  }
  throw new Error('登录超时');
}
```

**Nodriver 登录状态检测**:
```typescript
async function waitForTaobaoLogin(client: CDP.Client, timeout = 300000) {
  const start = Date.now();
  const { Network } = client;
  let consecutiveErrors = 0;

  while (Date.now() - start < timeout) {
    try {
      const { cookies } = await Network.getCookies({
        urls: ['https://www.taobao.com']
      });
      consecutiveErrors = 0;

      const hasUnb = cookies.some(c => c.name === 'unb' && c.value);
      if (hasUnb) return;
    } catch {
      consecutiveErrors++;
      if (consecutiveErrors >= 3) {
        const alive = await isCdpAvailable();
        if (!alive) throw new Error('浏览器已关闭');
      }
    }

    await new Promise(r => setTimeout(r, 2000));
  }

  throw new Error('登录超时');
}
```

---

**文档版本**: v1.0
**最后更新**: 2026-04-27
**作者**: huruize
**状态**: 待评审

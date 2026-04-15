/**
 * DMP 达摩盘集成测试 — 真实 API 调用
 *
 * 门控：需要有效的 DMP cookie（通过 alimama_login 获取）。
 * 如果 cookie 无效或不存在，整组测试自动跳过。
 *
 * 运行: npm run test:integration
 *
 * 注意:
 *   - 这些测试会真实调用达摩盘 API，请确保有有效登录态
 *   - 需要店铺有商品数据才能通过
 *   - 报表对比工具需要先获取竞品 ID
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { getValidCookie } from '../cookie/manager.js';
import {
  getDmpAuth,
  resetCsrfCache,
  listShopCategories,
  listShopItems,
  getItemInfo,
  getItemLabels,
  getBenchmarkList,
  getLatestDate,
  getAssetOverview,
  getGrowDiagnose,
  getStrategyDiagnose,
  getCompeteSubjects,
  getCompeteDiagnose,
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
} from './index.js';

const TIMEOUT = 30_000;

// ─── 门控：检查 DMP cookie 是否可用 ───

let hasCookie = false;

try {
  const cookie = await getValidCookie('dmp');
  hasCookie = !!cookie?.cookieString;
} catch {
  hasCookie = false;
}

const describeIf = hasCookie ? describe : describe.skip;

// ─── 测试上下文（跨 test 共享中间结果） ───

let itemId: string;
let benchmarkId: number;
let compItemId: string;
let latestDate: string;

describeIf('DMP 达摩盘 — 集成测试 (真实 API)', () => {
  beforeAll(() => {
    resetCsrfCache();
  });

  // ═══════════════════════════════════════════════════════
  // 认证
  // ═══════════════════════════════════════════════════════

  it('getDmpAuth 获取 csrfId', async () => {
    const auth = await getDmpAuth();
    expect(auth.csrfId).toBeTruthy();
    expect(auth.tbToken).toBeTruthy();
    expect(auth.cookieString).toBeTruthy();
    console.log(`  csrfId: ${auth.csrfId.substring(0, 20)}...`);
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 元数据
  // ═══════════════════════════════════════════════════════

  it('dmp_get_latest_date 获取最新数据日期', async () => {
    const res = await getLatestDate();
    expect(res).toBeDefined();
    // 响应中应该包含日期信息
    console.log('  latestDate result:', JSON.stringify(res).substring(0, 200));
    // 尝试提取日期（API 返回格式可能不同）
    // API 实际返回 { minDate, maxDate }
    latestDate = (res as any).maxDate || (res as any).latestDate || (res as any).endDate || new Date().toISOString().split('T')[0];
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 店铺类
  // ═══════════════════════════════════════════════════════

  it('dmp_list_shop_categories 获取类目树', async () => {
    const res = await listShopCategories();
    expect(res).toBeDefined();
    console.log(`  类目数量: ${Array.isArray(res) ? res.length : 'N/A'}`);
    // 类目可能是数组或嵌套结构
    if (Array.isArray(res) && res.length > 0) {
      console.log(`  首个类目: ${JSON.stringify(res[0]).substring(0, 100)}`);
    }
  }, TIMEOUT);

  it('dmp_list_shop_items 获取商品列表', async () => {
    const res = await listShopItems({ page: 1, pageSize: 5 });
    expect(res).toBeDefined();
    console.log(`  商品列表结构: ${JSON.stringify(res).substring(0, 300)}`);

    // 从结果中提取 itemId 供后续测试使用
    const list = (res as any).list || (res as any).data?.list || [];
    if (list.length > 0) {
      itemId = String(list[0].itemId || list[0].id);
      console.log(`  选定 itemId: ${itemId} (${(list[0].itemName || list[0].name || '').substring(0, 30)})`);
    }
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 商品类（依赖 itemId）
  // ═══════════════════════════════════════════════════════

  it('dmp_get_item_info 获取商品信息', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const res = await getItemInfo(itemId);
    expect(res).toBeDefined();
    console.log(`  商品: [${(res as any).id}] ${(res as any).name}`);
    console.log(`  生命周期: ${(res as any).curStage || (res as any).curStatge} (${(res as any).curStageDays}天)`);
  }, TIMEOUT);

  it('dmp_get_item_labels 获取标签', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const res = await getItemLabels(itemId);
    expect(res).toBeDefined();
    console.log(`  标签数据: ${JSON.stringify(res).substring(0, 300)}`);
  }, TIMEOUT);

  it('dmp_get_benchmark_list 获取对标列表', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const res = await getBenchmarkList(itemId);
    expect(res).toBeDefined();
    const list = (res as any).list || [];
    console.log(`  对标选项数: ${list.length}`);
    if (list.length > 0) {
      benchmarkId = list[0].benchmarkId;
      console.log(`  选定 benchmarkId: ${benchmarkId} (${list[0].benchmarkName})`);
    }
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 单品洞察（依赖 itemId + benchmarkId）
  // ═══════════════════════════════════════════════════════

  it('dmp_get_asset_overview 获取 OVITRW 资产概览', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const endDate = latestDate || new Date().toISOString().split('T')[0];
    const res = await getAssetOverview(itemId, endDate, benchmarkId);
    expect(res).toBeDefined();
    console.log(`  资产概览: ${JSON.stringify(res).substring(0, 400)}`);
  }, TIMEOUT);

  it('dmp_get_grow_diagnose 获取成长诊断', async () => {
    if (!itemId || !benchmarkId) {
      console.log('  ⚠ 跳过: 无 itemId 或 benchmarkId');
      return;
    }

    const res = await getGrowDiagnose(itemId, benchmarkId);
    expect(res).toBeDefined();
    console.log(`  成长诊断: ${JSON.stringify(res).substring(0, 300)}`);
  }, TIMEOUT);

  it('dmp_get_strategy_diagnose 获取策略诊断', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const res = await getStrategyDiagnose(itemId);
    expect(res).toBeDefined();
    console.log(`  策略诊断: ${JSON.stringify(res).substring(0, 300)}`);
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 竞争分析（依赖 itemId）
  // ═══════════════════════════════════════════════════════

  it('dmp_get_compete_subjects 获取竞品列表', async () => {
    if (!itemId) {
      console.log('  ⚠ 跳过: 无 itemId');
      return;
    }

    const endDate = latestDate || new Date().toISOString().split('T')[0];
    const res = await getCompeteSubjects(itemId, { endDate });
    expect(res).toBeDefined();

    const list = (res as any).list || [];
    console.log(`  竞品数: ${list.length}`);
    if (list.length > 0) {
      // API 实际返回 id/name（不是 subjectId/subjectName）
      compItemId = String(list[0].id || list[0].subjectId || list[0].itemId);
      console.log(`  选定 compItemId: ${compItemId} (${(list[0].name || list[0].subjectName || list[0].itemTitle || '').substring(0, 30)})`);
    }
  }, TIMEOUT);

  it('dmp_get_compete_diagnose 获取竞争诊断', async () => {
    if (!itemId || !benchmarkId) {
      console.log('  ⚠ 跳过: 无 itemId 或 benchmarkId');
      return;
    }

    const res = await getCompeteDiagnose(itemId, benchmarkId);
    expect(res).toBeDefined();
    console.log(`  竞争诊断: ${JSON.stringify(res).substring(0, 300)}`);
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════
  // 报表对比（依赖 itemId + compItemId）
  // ═══════════════════════════════════════════════════════

  it('dmp_compare_key_metrics 关键指标对比', async () => {
    if (!itemId || !compItemId) {
      console.log('  ⚠ 跳过: 无 itemId 或 compItemId');
      return;
    }

    const endDate = latestDate || new Date().toISOString().split('T')[0];
    // 取最近 7 天
    const start = new Date(endDate);
    start.setDate(start.getDate() - 7);
    const startDate = start.toISOString().split('T')[0];

    const res = await queryKeyMetricsCompare(itemId, compItemId, startDate, endDate);
    console.log(`  关键指标对比: ${JSON.stringify(res).substring(0, 400)}`);
    // 可能返回 null（数据不足）
    if (res) {
      expect(res.my).toBeDefined();
      expect(res.comp).toBeDefined();
    }
  }, TIMEOUT);

  it('dmp_compare_promo_scene 推广场景对比', async () => {
    if (!itemId || !compItemId) {
      console.log('  ⚠ 跳过: 无 itemId 或 compItemId');
      return;
    }

    const endDate = latestDate || new Date().toISOString().split('T')[0];
    const start = new Date(endDate);
    start.setDate(start.getDate() - 7);
    const startDate = start.toISOString().split('T')[0];

    const res = await queryPromoSceneCompare(itemId, compItemId, startDate, endDate);
    console.log(`  推广场景对比: ${JSON.stringify(res).substring(0, 400)}`);
    if (res) {
      expect(res.colNames).toBeDefined();
      expect(res.data).toBeDefined();
    }
  }, TIMEOUT);

  it('dmp_compare_crowd 人群对比', async () => {
    if (!itemId || !compItemId) {
      console.log('  ⚠ 跳过: 无 itemId 或 compItemId');
      return;
    }

    const endDate = latestDate || new Date().toISOString().split('T')[0];
    const start = new Date(endDate);
    start.setDate(start.getDate() - 7);
    const startDate = start.toISOString().split('T')[0];

    const res = await queryCrowdCompare(itemId, compItemId, startDate, endDate);
    console.log(`  人群对比: ${JSON.stringify(res).substring(0, 400)}`);
    if (res) {
      expect(res.colNames).toBeDefined();
      expect(res.data).toBeDefined();
    }
  }, TIMEOUT);
});

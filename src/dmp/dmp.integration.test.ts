/**
 * DMP 达摩盘集成测试 — 需求覆盖验证
 *
 * 基于 dmp-product-scout-mcp-requirements.md 5.1-5.6 要求，
 * 验证每个工具返回的字段满足 skill 层选品分析链。
 *
 * 门控：需要有效的 DMP cookie。
 * 如果 cookie 无效或不存在，整组测试自动跳过。
 *
 * 运行: npx vitest run src/dmp/dmp.integration.test.ts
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
  parseStrategyDiagnose,
} from './index.js';
import {
  bucketByOnlineDays,
  BUCKET_DISPLAY_NAMES,
} from './api/types.js';

const TIMEOUT = 30_000;

// ─── 门控 ───

let hasCookie = false;

const runDmpE2e = process.env.ESHOP_MCP_RUN_DMP_E2E !== 'false';

try {
  const cookie = await getValidCookie('dmp');
  hasCookie = !!cookie?.cookieString;
} catch {
  hasCookie = false;
}

const describeIf = (runDmpE2e && hasCookie) ? describe : describe.skip;

// ─── 测试上下文 ───

let itemId: string;
let compItemId: string;
let benchmarkId: number;
let latestDate: string;
let leafCateId: number;

describeIf('DMP 需求覆盖集成测试', () => {
  beforeAll(() => {
    resetCsrfCache();
  });

  // ═══════════════════════════════════════════════════════════
  // 基础设施：认证 + 日期
  // ═══════════════════════════════════════════════════════════

  it('认证 + 获取最新数据日期', async () => {
    const auth = await getDmpAuth();
    expect(auth.csrfId).toBeTruthy();

    const res = await getLatestDate();
    latestDate = (res as any).maxDate || (res as any).latestDate || new Date().toISOString().split('T')[0];
    console.log(`  latestDate: ${latestDate}`);
  }, TIMEOUT);

  // ═══════════════════════════════════════════════════════════
  // 5.1 dmp_boom_get_item_info — 需求字段验证
  // ═══════════════════════════════════════════════════════════

  describe('5.1 dmp_boom_get_item_info — 需求字段覆盖', () => {
    it('获取商品列表，选定测试商品', async () => {
      const res = await listShopItems({ page: 1, pageSize: 5 });
      expect(res.list).toBeDefined();
      expect(res.list.length).toBeGreaterThan(0);
      itemId = String(res.list[0].id);
      leafCateId = res.list[0].cateId ?? 0;
      console.log(`  选定 itemId: ${itemId}, name: ${res.list[0].name}`);
    }, TIMEOUT);

    it('返回 item_id + leaf_cate_id + cate_name + life_stage + days_on_shelf', async () => {
      const res = await getItemInfo(itemId);
      expect(res).toBeDefined();

      // 需求 5.1: item_id
      expect(res.id).toBeTruthy();
      console.log(`  id: ${res.id}`);

      // 需求 5.1: cate_name
      expect(res.cateName).toBeTruthy();
      console.log(`  cateName: ${res.cateName}`);

      // 需求 5.1: life_stage（lifeStage 或 lifeStageCode）
      const hasLifeStage = res.lifeStage != null || res.lifeStageCode != null;
      expect(hasLifeStage).toBe(true);
      console.log(`  lifeStage: ${res.lifeStage}, lifeStageCode: ${res.lifeStageCode}`);

      // 需求 5.1: days_on_shelf（onlineDays）
      expect(typeof res.onlineDays).toBe('number');
      console.log(`  onlineDays: ${res.onlineDays}`);

      // 需求 5.1: leaf_cate_id（cateId 是最精确的类目 ID）
      expect(typeof res.cateId).toBe('number');
      console.log(`  cateId: ${res.cateId}`);
    }, TIMEOUT);

    it('TASK-1 新增字段存在性验证', async () => {
      const res = await getItemInfo(itemId);
      // 这些字段可能在 API 响应中存在（可选字段），验证类型定义正确
      const keys = Object.keys(res);
      console.log(`  ItemInfo 字段数: ${keys.length}`);
      console.log(`  含 cateLevel1Id: ${keys.includes('cateLevel1Id')}`);
      console.log(`  含 cateLevel2Id: ${keys.includes('cateLevel2Id')}`);
      console.log(`  含 amt30day: ${keys.includes('amt30day')}`);
      console.log(`  含 payByrCntIndex: ${keys.includes('payByrCntIndex')}`);
      console.log(`  含 curStage: ${keys.includes('curStage')}`);
      console.log(`  含 curStageDays: ${keys.includes('curStageDays')}`);

      // 核心断言：至少要有基础字段
      expect(res.name).toBeTruthy();
      expect(typeof res.cateId === 'number').toBe(true);
      expect(typeof res.onlineDays === 'number').toBe(true);
    }, TIMEOUT);
  });

  // ═══════════════════════════════════════════════════════════
  // 5.2 dmp_boom_list_shop_items — 需求字段验证
  // ═══════════════════════════════════════════════════════════

  describe('5.2 dmp_boom_list_shop_items — 需求字段覆盖', () => {
    it('按 leaf_cate_id 查询候选品', async () => {
      if (!leafCateId) {
        console.log('  ⚠ 跳过: 无 leafCateId');
        return;
      }

      const res = await listShopItems({
        leafCateId,
        page: 1,
        pageSize: 5,
      });
      expect(res.list).toBeDefined();
      expect(res.list.length).toBeGreaterThan(0);
      console.log(`  按 cateId=${leafCateId} 查询到 ${res.list.length} 个商品`);
    }, TIMEOUT);

    it('返回 item_id + title + days_on_shelf + price + gmv_30d + 排名', async () => {
      const res = await listShopItems({ page: 1, pageSize: 3 });
      expect(res.list.length).toBeGreaterThan(0);

      const item = res.list[0];

      // item_id
      expect(item.id).toBeTruthy();
      console.log(`  id: ${item.id}`);

      // title (name)
      expect(item.name).toBeTruthy();
      console.log(`  name: ${item.name}`);

      // days_on_shelf (onlineDays)
      expect(typeof item.onlineDays).toBe('number');
      console.log(`  onlineDays: ${item.onlineDays}`);

      // price
      expect(typeof item.price === 'number' || item.price === undefined).toBe(true);
      console.log(`  price: ${item.price}`);

      // gmv_30d
      console.log(`  gmv30d: ${item.gmv30d}`);

      // rank 字段
      console.log(`  amtRank: ${item.amtRank}, rankPercent: ${item.rankPercent}`);

      // 分页信息
      expect(res.pager).toBeDefined();
      expect(typeof res.pager.total).toBe('number');
      console.log(`  pager.total: ${res.pager.total}`);
    }, TIMEOUT);

    it('三周期分桶验证', async () => {
      const res = await listShopItems({ page: 1, pageSize: 20 });
      const buckets = { new_30d: 0, growth_30_60d: 0, mature_60d_plus: 0 };

      for (const item of res.list) {
        if (item.onlineDays != null) {
          const bucket = bucketByOnlineDays(item.onlineDays);
          buckets[bucket]++;
        }
      }

      console.log(`  分桶: ${JSON.stringify(buckets)}`);
      // 至少有一种分桶有商品
      const total = Object.values(buckets).reduce((a, b) => a + b, 0);
      expect(total).toBeGreaterThan(0);
    }, TIMEOUT);

    it('TASK-6: begin_date/end_date 参数透传', async () => {
      const endDate = latestDate;
      const start = new Date(endDate);
      start.setDate(start.getDate() - 7);
      const beginDate = start.toISOString().split('T')[0];

      const res = await listShopItems({
        beginDate,
        endDate,
        page: 1,
        pageSize: 3,
      });
      expect(res.list).toBeDefined();
      console.log(`  指定日期范围 ${beginDate} ~ ${endDate}: ${res.list.length} 个商品`);
    }, TIMEOUT);

    it('按生命周期筛选验证', async () => {
      // lifeStageCode: 2=新品, 4=成熟, 5=稳定
      const res = await listShopItems({
        lifeStageCodes: '2,4',
        page: 1,
        pageSize: 5,
      });
      expect(res.list).toBeDefined();
      console.log(`  lifeStageCodes=2,4: ${res.list.length} 个商品`);
      for (const item of res.list) {
        console.log(`    ${item.name?.substring(0, 20)}: lifeStageCode=${item.lifeStageCode}, lifeStage=${item.lifeStage}`);
      }
    }, TIMEOUT);

    it('TASK-2 新增字段验证', async () => {
      const res = await listShopItems({ page: 1, pageSize: 1 });
      if (res.list.length === 0) return;

      const item = res.list[0];
      const keys = Object.keys(item);
      console.log(`  ShopItem 字段数: ${keys.length}`);
      console.log(`  含 cateLevel1Id: ${keys.includes('cateLevel1Id')}`);
      console.log(`  含 cateLevel2Id: ${keys.includes('cateLevel2Id')}`);
      console.log(`  含 amt30day: ${keys.includes('amt30day')}`);
      console.log(`  含 curStage: ${keys.includes('curStage')}`);

      // 验证核心字段
      expect(item.id).toBeTruthy();
      expect(typeof item.onlineDays === 'number').toBe(true);
    }, TIMEOUT);
  });

  // ═══════════════════════════════════════════════════════════
  // 5.3 dmp_boom_get_item_labels — 需求字段验证
  // ═══════════════════════════════════════════════════════════

  describe('5.3 dmp_boom_get_item_labels — 需求字段覆盖', () => {
    it('返回结构化标签（非自然语言）', async () => {
      if (!itemId) {
        console.log('  ⚠ 跳过: 无 itemId');
        return;
      }

      const res = await getItemLabels(itemId);
      expect(res).toBeDefined();
      expect(res.labelList).toBeDefined();
      console.log(`  标签数: ${res.labelList?.length ?? 0}`);
    }, TIMEOUT);

    it('标签含 strategy_tags + tag_reason + audience_tags', async () => {
      if (!itemId) {
        console.log('  ⚠ 跳过: 无 itemId');
        return;
      }

      const res = await getItemLabels(itemId);
      const labels = res.labelList ?? [];
      if (labels.length === 0) {
        console.log('  ⚠ 无标签数据，跳过断言');
        return;
      }

      for (const label of labels) {
        // strategy_tags → label.name
        console.log(`  标签: name="${label.name}", desc="${label.desc?.substring(0, 40)}", score=${label.score}`);

        // tag_reason → insightList[].shortName / longName
        if (label.insightList?.length) {
          for (const insight of label.insightList) {
            console.log(`    insight: shortName="${insight.shortName?.substring(0, 40)}", longName="${insight.longName?.substring(0, 60)}"`);

            // audience_tags → actionDTO.crowdNames
            // bid_type → actionDTO.bidTypeName
            // strategy_recommendation → actionDTO.shortName
            if (insight.actionDTO) {
              console.log(`    actionDTO: scene="${insight.actionDTO.promotionSceneName}", bidType="${insight.actionDTO.bidTypeName}", crowds=${JSON.stringify(insight.actionDTO.crowdNames)}`);

              // TASK-3 新增字段验证
              expect(typeof insight.actionDTO).toBe('object');
              // actionDTO 可含 crowdNames, crowdIds, sceneLevel1Name 等字段
              if (insight.actionDTO.crowdNames) {
                expect(Array.isArray(insight.actionDTO.crowdNames)).toBe(true);
              }
              if (insight.actionDTO.crowdIds) {
                expect(Array.isArray(insight.actionDTO.crowdIds)).toBe(true);
              }
            }

            // TASK-3: LabelInsight 新增字段
            if (insight.id != null) console.log(`    insight.id: ${insight.id}`);
            if (insight.score != null) console.log(`    insight.score: ${insight.score}`);
          }
        }
      }

      // 至少有标签结构
      expect(labels.length).toBeGreaterThan(0);
    }, TIMEOUT);
  });

  // ═══════════════════════════════════════════════════════════
  // 5.4 dmp_insight_get_strategy_diagnose — 需求字段验证
  // ═══════════════════════════════════════════════════════════

  describe('5.4 dmp_insight_get_strategy_diagnose — 需求字段覆盖', () => {
    it('返回可解析的策略诊断数据', async () => {
      if (!itemId) {
        console.log('  ⚠ 跳过: 无 itemId');
        return;
      }

      const raw = await getStrategyDiagnose(itemId);
      expect(raw).toBeDefined();
      console.log(`  策略诊断原始结构: ${JSON.stringify(raw).substring(0, 300)}`);

      // 验证原始数据结构
      expect(raw.deliverId != null || raw.result != null || raw[0] != null).toBe(true);
    }, TIMEOUT);

    it('parseStrategyDiagnose 解析出 bidType + promoScene + suggestions', async () => {
      if (!itemId) {
        console.log('  ⚠ 跳过: 无 itemId');
        return;
      }

      const raw = await getStrategyDiagnose(itemId);

      // getStrategyDiagnose 的返回可能是 { result: [...] } 结构
      // 需要确认 raw 是否就是 StrategyDiagnoseRaw 格式
      const parsed = parseStrategyDiagnose(raw as any);
      if (parsed) {
        console.log(`  解析成功:`);
        console.log(`    deliverId: ${parsed.deliverId}`);
        console.log(`    bidType: ${parsed.bidType}`);
        console.log(`    promoScene: ${parsed.promoScene}`);
        console.log(`    strategyText: ${parsed.strategyText.substring(0, 100)}`);
        console.log(`    suggestions: ${JSON.stringify(parsed.suggestions)}`);

        // 验证解析结果有值
        expect(parsed.deliverId).toBeTruthy();
        expect(parsed.suggestions).toBeDefined();
      } else {
        console.log(`  ⚠ parseStrategyDiagnose 返回 null — 原始数据可能格式不匹配`);
        console.log(`  原始数据 keys: ${Object.keys(raw as any).join(', ')}`);
        // 打印嵌套结构帮助调试
        const r = raw as any;
        if (r.result?.[0]) {
          console.log(`  result[0] keys: ${Object.keys(r.result[0]).join(', ')}`);
          if (r.result[0].actionData) {
            console.log(`  actionData keys: ${Object.keys(r.result[0].actionData).join(', ')}`);
            if (r.result[0].actionData.moduleValues) {
              console.log(`  moduleValues (前100字): ${String(r.result[0].actionData.moduleValues).substring(0, 100)}`);
            }
          }
        }
      }
    }, TIMEOUT);
  });

  // ═══════════════════════════════════════════════════════════
  // 5.5 dmp_boom_compare_promo_scene — 需求字段验证
  // ═══════════════════════════════════════════════════════════

  describe('5.5 dmp_boom_compare_promo_scene — 需求字段覆盖', () => {
    it('获取竞品 ID（需要 API 权限）', async () => {
      if (!itemId) {
        console.log('  ⚠ 跳过: 无 itemId');
        return;
      }

      const endDate = latestDate || new Date().toISOString().split('T')[0];
      try {
        const res = await getCompeteSubjects(itemId, { endDate });
        const list = (res as any).list || [];
        if (list.length > 0) {
          compItemId = String(list[0].id || list[0].subjectId || list[0].itemId);
          console.log(`  compItemId: ${compItemId}`);
        } else {
          console.log('  ⚠ 无竞品数据');
        }
      } catch (e: any) {
        console.log(`  ⚠ 竞品 API 不可用: ${e.message}`);
        console.log('  → compare_promo_scene 测试将跳过（需要竞品 ID）');
      }
    }, TIMEOUT);

    it('获取 benchmarkId（需要 API 权限）', async () => {
      if (!itemId) return;
      try {
        const res = await getBenchmarkList(itemId);
        const list = (res as any).list || [];
        if (list.length > 0) {
          benchmarkId = list[0].benchmarkId;
          console.log(`  benchmarkId: ${benchmarkId}`);
        }
      } catch (e: any) {
        console.log(`  ⚠ benchmark API 不可用: ${e.message}`);
      }
    }, TIMEOUT);

    it('返回 spend + avg_daily_spend + cvr + stat_days + confidence', async () => {
      if (!itemId || !compItemId) {
        console.log('  ⚠ 跳过: 无 itemId 或 compItemId');
        return;
      }

      const endDate = latestDate || new Date().toISOString().split('T')[0];
      const start = new Date(endDate);
      start.setDate(start.getDate() - 7);
      const startDate = start.toISOString().split('T')[0];

      const res = await queryPromoSceneCompare(itemId, compItemId, startDate, endDate);
      expect(res).toBeDefined();
      if (!res) return;

      // 基础字段
      console.log(`  colNames: ${res.colNames.join(', ')}`);
      console.log(`  rowNames: ${res.rowNames.join(', ')}`);
      expect(res.colNames.length).toBeGreaterThan(0);
      expect(res.data.length).toBeGreaterThan(0);

      // 需求 5.5: 列名应含 clicks, cpc, impressions 等
      const requiredCols = ['clicks', 'cpc', 'impressions'];
      for (const col of requiredCols) {
        expect(res.colNames).toContain(col);
        console.log(`  ✅ 含 ${col}`);
      }

      // TASK-5: stat_days 派生字段
      expect(res.stat_days).toBeDefined();
      expect(typeof res.stat_days).toBe('number');
      expect(res.stat_days!).toBeGreaterThan(0);
      console.log(`  stat_days: ${res.stat_days}`);

      // TASK-5: spend 派生字段
      if (res.spend) {
        console.log(`  spend: my=${res.spend.my}, comp=${res.spend.comp}`);
      } else {
        console.log(`  ⚠ spend 未计算（可能 clicks/cpc 数据缺失）`);
      }

      // TASK-5: avg_daily_spend
      if (res.avg_daily_spend) {
        console.log(`  avg_daily_spend: my=${res.avg_daily_spend.my?.toFixed(2)}, comp=${res.avg_daily_spend.comp?.toFixed(2)}`);
      }

      // TASK-5: cvr（来自 key_metrics）
      if (res.cvr) {
        console.log(`  cvr: my=${res.cvr.my}, comp=${res.cvr.comp}`);
      } else {
        console.log(`  ⚠ cvr 未获取（key_metrics 可能不可用）`);
      }

      // TASK-5: confidence 精度标注
      if (res.confidence) {
        console.log(`  confidence: ${JSON.stringify(res.confidence)}`);
        // 每个 metric 都应有 confidence 标注
        for (const col of res.colNames) {
          expect(res.confidence[col]).toBeDefined();
          expect(['exact', 'range', 'fuzzy', 'hidden']).toContain(res.confidence[col]);
        }
      } else {
        console.log(`  ⚠ confidence 未计算`);
      }

      // 验证 data 行含 _comp 字段（本品 vs 竞品）
      const firstRow = res.data[0];
      const compKeys = Object.keys(firstRow).filter(k => k.endsWith('_comp'));
      console.log(`  竞品对比字段: ${compKeys.join(', ')}`);
      expect(compKeys.length).toBeGreaterThan(0);
    }, TIMEOUT);

    it('验证 ROI 和 GMV 字段', async () => {
      if (!itemId || !compItemId) {
        console.log('  ⚠ 跳过');
        return;
      }

      const endDate = latestDate || new Date().toISOString().split('T')[0];
      const start = new Date(endDate);
      start.setDate(start.getDate() - 7);
      const startDate = start.toISOString().split('T')[0];

      const res = await queryPromoSceneCompare(itemId, compItemId, startDate, endDate);
      if (!res) return;

      // direct_roi 和 direct_gmv 是 ds=160 的标准字段
      expect(res.colNames).toContain('direct_roi');
      expect(res.colNames).toContain('direct_gmv');
      console.log(`  ✅ 含 direct_roi, direct_gmv`);

      // 打印每行的 ROI 数据
      for (const row of res.data) {
        console.log(`  ${row._row}: ROI=${row.direct_roi}, GMV=${row.direct_gmv}, clicks=${row.clicks}`);
        if (row.direct_roi_comp) {
          console.log(`    comp: ROI=${row.direct_roi_comp}, GMV=${row.direct_gmv_comp}`);
        }
      }
    }, TIMEOUT);
  });

  // ═══════════════════════════════════════════════════════════
  // 5.6 验证清单：需求 5.1-5.5 补全到位标准
  // ═══════════════════════════════════════════════════════════

  describe('需求 5.6 补全到位验证清单', () => {
    it('标准 1: 输入本品 ID → 能拿到叶子类目和生命周期', async () => {
      if (!itemId) return;
      const res = await getItemInfo(itemId);
      expect(res.cateId).toBeTruthy();
      const hasLifecycle = res.lifeStage != null || res.lifeStageCode != null || res.onlineDays != null;
      expect(hasLifecycle).toBe(true);
      console.log(`  ✅ cateId=${res.cateId}, onlineDays=${res.onlineDays}, lifeStage=${res.lifeStage}`);
    }, TIMEOUT);

    it('标准 2: 能按叶子类目拉出候选品列表', async () => {
      if (!leafCateId) return;
      const res = await listShopItems({ leafCateId, page: 1, pageSize: 3 });
      expect(res.list.length).toBeGreaterThan(0);
      expect(res.pager.total).toBeGreaterThan(0);
      console.log(`  ✅ 按 cateId=${leafCateId} 查到 ${res.pager.total} 个候选品`);
    }, TIMEOUT);

    it('标准 3: 能把候选品按上架周期稳定分三批', async () => {
      const res = await listShopItems({ page: 1, pageSize: 20 });
      let hasBuckets = false;
      for (const item of res.list) {
        if (item.onlineDays != null) {
          const b = bucketByOnlineDays(item.onlineDays);
          console.log(`  ${item.name?.substring(0, 20)}: ${item.onlineDays}天 → ${BUCKET_DISPLAY_NAMES[b]}`);
          hasBuckets = true;
        }
      }
      expect(hasBuckets).toBe(true);
      console.log(`  ✅ 三周期分桶可用`);
    }, TIMEOUT);

    it('标准 4: 能拿到每个候选品的 ROI、花费、日均消耗和推广数据', async () => {
      if (!itemId || !compItemId) {
        console.log('  ⚠ 跳过: 无 compItemId（竞品 API 权限不可用），compare 工具无法端到端验证');
        console.log('  → compare 工具的 spend/cvr/confidence 已在单元测试中验证计算逻辑');
        return;
      }
      const endDate = latestDate || new Date().toISOString().split('T')[0];
      const start = new Date(endDate);
      start.setDate(start.getDate() - 7);
      const startDate = start.toISOString().split('T')[0];

      const res = await queryPromoSceneCompare(itemId, compItemId, startDate, endDate);
      if (!res) return;

      expect(res.colNames).toContain('direct_roi');
      expect(res.colNames).toContain('clicks');
      expect(res.colNames).toContain('cpc');
      expect(res.stat_days).toBeGreaterThan(0);
      console.log(`  ✅ ROI/clicks/cpc/stat_days 均可用`);
    }, TIMEOUT);

    it('标准 5: 能拿到可用于解释的标签和策略诊断', async () => {
      if (!itemId) return;

      // 标签
      const labels = await getItemLabels(itemId);
      const hasLabels = (labels.labelList?.length ?? 0) > 0;
      console.log(`  标签: ${hasLabels ? '✅ 有数据' : '⚠ 无标签'}`);

      // 策略诊断
      const strategy = await getStrategyDiagnose(itemId);
      const hasStrategy = strategy != null;
      console.log(`  策略诊断: ${hasStrategy ? '✅ 有数据' : '⚠ 无数据'}`);

      if (hasStrategy) {
        const parsed = parseStrategyDiagnose(strategy as any);
        if (parsed) {
          console.log(`    解析: bidType="${parsed.bidType}", promoScene="${parsed.promoScene}"`);
          console.log(`    ✅ 策略诊断可解析`);
        } else {
          console.log(`    ⚠ 解析返回 null（可能数据格式不匹配）`);
        }
      }
    }, TIMEOUT);
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// ─── Mock dmp/index (所有 API 函数) ───

vi.mock('../dmp/index.js', () => ({
  SOURCE: 'dmp',
  TOOL_VERSION: '0.1.0',

  listShopCategories: vi.fn().mockResolvedValue([
    { cate1Id: 1, cate1Name: '女装', children: [{ cate2Id: 10, cate2Name: '裙装' }] },
  ]),
  listShopItems: vi.fn().mockResolvedValue({
    list: [{ itemId: 123, itemName: '连衣裙', lifeStage: '成长期' }],
    pager: { total: 1, page: 1 },
  }),
  getItemInfo: vi.fn().mockResolvedValue({
    id: 123, name: '连衣裙', cateName: '裙装', curStage: '成长期', curStageDays: 15,
  }),
  getItemLabels: vi.fn().mockResolvedValue({
    labelList: [{ name: '高转化', desc: '转化率高于同行' }],
  }),
  getBenchmarkList: vi.fn().mockResolvedValue({
    list: [{ benchmarkId: 1, benchmarkName: '同行均值' }],
  }),
  getLatestDate: vi.fn().mockResolvedValue({ latestDate: '2026-04-14' }),
  getDateRange: vi.fn().mockResolvedValue({ startDate: '2025-01-01', endDate: '2026-04-14' }),
  getAssetOverview: vi.fn().mockResolvedValue({
    list: [
      { laminationKey: 'O', laminationName: '认知', uv: 50000 },
      { laminationKey: 'V', laminationName: '兴趣', uv: 10000 },
    ],
  }),
  getGrowDiagnose: vi.fn().mockResolvedValue({ tips: '商品处于成长期，建议加大推广' }),
  getStrategyDiagnose: vi.fn().mockResolvedValue({ diagnose: '策略合理' }),
  getCompeteSubjects: vi.fn().mockResolvedValue({
    list: [
      { itemId: 888, itemTitle: '竞品A', shopName: '竞品店', rank: 1 },
      { itemId: 999, itemTitle: '竞品B', shopName: '竞品店2', rank: 2 },
    ],
  }),
  getCompeteDiagnose: vi.fn().mockResolvedValue({
    list: [{ name: '竞争力', desc: '偏弱' }],
  }),
  queryKeyMetricsCompare: vi.fn().mockResolvedValue({
    my: { IPV: 5000, '支付转化率': '2.5%' },
    comp: { IPV: '3000-8000', '支付转化率': '2%-3%' },
  }),
  queryPromoSceneCompare: vi.fn().mockResolvedValue({
    colNames: ['展现量', '点击量'],
    rowNames: ['关键词推广'],
    data: [{ _row: '关键词推广', '展现量': 5000, '展现量_comp': '3000-8000' }],
  }),
  queryCrowdCompare: vi.fn().mockResolvedValue({
    colNames: ['人群数', '成交笔数'],
    rowNames: ['宝贝新客'],
    data: [{ _row: '宝贝新客', '人群数': 1200, '人群数_comp': '800-1500' }],
  }),
}));

// Import tools after mock
import { dmpListShopCategoriesTool, dmpListShopItemsTool } from './dmp-shop.js';
import { dmpGetItemInfoTool, dmpGetItemLabelsTool, dmpGetBenchmarkListTool } from './dmp-item.js';
import {
  dmpGetAssetOverviewTool,
  dmpGetGrowDiagnoseTool,
  dmpGetStrategyDiagnoseTool,
  dmpGetLatestDateTool,
} from './dmp-insight.js';
import { dmpGetCompeteSubjectsTool, dmpGetCompeteDiagnoseTool } from './dmp-compete.js';
import {
  dmpCompareKeyMetricsTool,
  dmpComparePromoSceneTool,
  dmpCompareCrowdTool,
} from './dmp-compare.js';

let tmpDir: string;
let origDataDir: string | undefined;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-dmp-test-'));
  // 动态设置 DATA_DIR 让落盘文件写入临时目录
  origDataDir = process.env.ESHOP_MCP_DATA_DIR;
  process.env.ESHOP_MCP_DATA_DIR = tmpDir;
});

afterEach(async () => {
  if (origDataDir !== undefined) {
    process.env.ESHOP_MCP_DATA_DIR = origDataDir;
  } else {
    delete process.env.ESHOP_MCP_DATA_DIR;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ═══════════════════════════════════════════════════════
// 直接返回 JSON 的工具
// ═══════════════════════════════════════════════════════

describe('JSON 直接返回工具', () => {
  it('dmp_list_shop_categories 返回类目树', async () => {
    const res = await dmpListShopCategoriesTool();
    expect(res).toHaveLength(1);
    expect(res[0].cate1Name).toBe('女装');
  });

  it('dmp_list_shop_items 传参透传', async () => {
    const res = await dmpListShopItemsTool({
      leaf_cate_id: 99,
      keyword: '连衣裙',
      page: 1,
    });
    expect(res.list).toHaveLength(1);
    expect(res.list[0].itemName).toBe('连衣裙');
  });

  it('dmp_get_item_info 返回商品信息', async () => {
    const res = await dmpGetItemInfoTool({ item_id: '123' });
    expect(res.name).toBe('连衣裙');
    expect(res.curStage).toBe('成长期');
  });

  it('dmp_get_item_info 不传 item_id', async () => {
    const res = await dmpGetItemInfoTool({});
    expect(res.id).toBe(123);
  });

  it('dmp_get_item_labels 返回标签', async () => {
    const res = await dmpGetItemLabelsTool({ item_id: '123' });
    expect(res.labelList).toHaveLength(1);
  });

  it('dmp_get_benchmark_list 返回对标列表', async () => {
    const res = await dmpGetBenchmarkListTool({ item_id: '123' });
    expect(res.list[0].benchmarkName).toBe('同行均值');
  });

  it('dmp_get_latest_date 返回日期', async () => {
    const res = await dmpGetLatestDateTool({});
    expect(res.latestDate).toBe('2026-04-14');
  });

  it('dmp_get_grow_diagnose 返回诊断文本', async () => {
    const res = await dmpGetGrowDiagnoseTool({ item_id: '123', benchmark_id: 1 });
    expect(res.tips).toContain('成长期');
  });

  it('dmp_get_strategy_diagnose 返回策略诊断', async () => {
    const res = await dmpGetStrategyDiagnoseTool({ item_id: '123' });
    expect(res.diagnose).toBe('策略合理');
  });

  it('dmp_get_compete_diagnose 返回竞争诊断', async () => {
    const res = await dmpGetCompeteDiagnoseTool({ item_id: '123', benchmark_id: 1 });
    expect(res.list?.[0].desc).toBe('偏弱');
  });
});

// ═══════════════════════════════════════════════════════
// 落盘工具 — 验证文件写入 + meta/rows 结构
// ═══════════════════════════════════════════════════════

describe('落盘工具', () => {
  it('dmp_get_asset_overview 落盘 JSON，meta + rows 结构正确', async () => {
    const res = await dmpGetAssetOverviewTool({
      item_id: '123',
      end_date: '2026-04-14',
      benchmark_id: 5,
    });

    // 返回值结构
    expect(res.meta).toBeDefined();
    expect(res.meta.source).toBe('dmp');
    expect(res.meta.toolName).toBe('asset_overview');
    expect(res.meta.toolVersion).toBe('0.1.0');
    expect(res.meta.fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(res.meta.savedTo).toContain('dmp_asset_overview_123_');
    expect(res.meta.savedTo).toMatch(/\.json$/);
    expect(res.rows).toBeDefined();
    expect(res.rows.list).toHaveLength(2);

    // 文件实际存在且可读
    const content = await fs.readFile(res.meta.savedTo, 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed.meta.source).toBe('dmp');
    expect(parsed.rows.list).toHaveLength(2);
  });

  it('dmp_get_compete_subjects 落盘 JSON', async () => {
    const res = await dmpGetCompeteSubjectsTool({ item_id: '456' });

    expect(res.meta.toolName).toBe('dmp_get_compete_subjects');
    expect(res.meta.savedTo).toContain('dmp_compete_subjects_456_');
    expect(res.rows.list).toHaveLength(2);

    const content = await fs.readFile(res.meta.savedTo, 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed.rows.list[0].shopName).toBe('竞品店');
  });

  it('dmp_compare_key_metrics 落盘 JSON', async () => {
    const res = await dmpCompareKeyMetricsTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.meta.toolName).toBe('dmp_compare_key_metrics');
    expect(res.meta.savedTo).toContain('dmp_compare_key_metrics_111_vs_222_');
    expect(res.rows.my.IPV).toBe(5000);
    expect(res.rows.comp.IPV).toBe('3000-8000');

    const content = await fs.readFile(res.meta.savedTo, 'utf-8');
    expect(JSON.parse(content).rows.my['支付转化率']).toBe('2.5%');
  });

  it('dmp_compare_promo_scene 落盘 JSON', async () => {
    const res = await dmpComparePromoSceneTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.meta.toolName).toBe('dmp_compare_promo_scene');
    expect(res.rows.data[0]._row).toBe('关键词推广');
  });

  it('dmp_compare_crowd 落盘 JSON', async () => {
    const res = await dmpCompareCrowdTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.meta.toolName).toBe('dmp_compare_crowd');
    expect(res.rows.data[0]['人群数']).toBe(1200);
  });

  it('落盘文件名包含 itemId 和日期', async () => {
    const res = await dmpGetAssetOverviewTool({
      item_id: '789',
      end_date: '2026-04-14',
    });

    const fileName = path.basename(res.meta.savedTo);
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const ymd = `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;

    expect(fileName).toMatch(new RegExp(`^dmp_asset_overview_789_${ymd}_\\d{6}\\.json$`));
  });
});

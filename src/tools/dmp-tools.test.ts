import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';

// ─── Mock dmp/index (所有 API 函数) ───

vi.mock('../dmp/index.js', () => ({
  SOURCE: 'dmp',
  TOOL_VERSION: '0.1.0',

  listShopCategories: vi.fn().mockResolvedValue([
    { cate1Id: 1, cate1Name: '女装', children: [{ cate2Id: 10, cate2Name: '裙装' }] },
  ]),
  listShopItems: vi.fn().mockResolvedValue({
    list: [{ id: 123, name: '连衣裙', lifeStage: '成长期' }],
    pager: { total: 1, page: 1 },
  }),
  getItemInfo: vi.fn().mockResolvedValue({
    id: 123, name: '连衣裙', cateName: '裙装', curStage: '成长期', curStageDays: 15,
    cateId: 50011872,
    sellerBcType: 'B', onlineDays: 100, lifeStageCode: 2, gmv30d: 50000,
    gmv30dGrowthRate: 0.05, gmv30dRank: 3, gmv30dRankIncr: 1,
    reservePrice: 199, priceLevel: 2, rankPercent: 0.03,
    ipv30day: 8000, hotItemLabel: 0, superTop: false, amtRank: 5,
    amt30DayAvg: 1666.67, detailUrl: 'https://detail.tmall.com/item.htm?id=123',
    pictUrl: 'https://img.alicdn.com/test.jpg', attribute: '颜色:白色',
    leafCateAvgStageDays: 30, curStatge: 2,
    // 这些应该被过滤掉
    labels: null, ztcRoi: null, wxtPpc: null, emptyArr: [],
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
      { itemId: 888, itemTitle: '成功品A', shopName: '成功店铺', price: '99.00' },
      { itemId: 999, itemTitle: '成功品B', shopName: '成功店铺2', price: '199.00' },
    ],
  }),
  getGrowSuccessItems: vi.fn().mockResolvedValue({
    list: [
      { itemId: 888, itemTitle: '成功品A', shopName: '成功店铺', price: '99.00' },
      { itemId: 999, itemTitle: '成功品B', shopName: '成功店铺2', price: '199.00' },
    ],
    pager: { total: 100, pageSize: 10, currentPage: 1 },
  }),
  getCompeteDiagnose: vi.fn().mockResolvedValue({
    list: [{ name: '竞争力', desc: '偏弱' }],
  }),
  queryKeyMetricsCompare: vi.fn().mockResolvedValue({
    my: { ipv: 5000, pay_cvr: 0.025 },
    comp: { ipv: '3000-8000', pay_cvr: '2%-3%' },
  }),
  queryPromoSceneCompare: vi.fn().mockResolvedValue({
    colNames: ['impressions', 'clicks'],
    rowNames: ['关键词推广'],
    data: [{ _row: '关键词推广', impressions: 5000, impressions_comp: '3000-8000' }],
  }),
  queryCrowdCompare: vi.fn().mockResolvedValue({
    colNames: ['crowd_size', 'pay_cnt'],
    rowNames: ['宝贝新客'],
    data: [{ _row: '宝贝新客', crowd_size: 1200, crowd_size_comp: '800-1500' }],
  }),
  queryPromoSceneDetail: vi.fn().mockResolvedValue({
    colNames: ['impressions', 'clicks'],
    rowNames: ['关键词推广 | 手动出价'],
    data: [{ _row: '关键词推广 | 手动出价', impressions: 3000, impressions_comp: '1000-5000' }],
  }),
  getInsightContext: vi.fn().mockResolvedValue({ endDate: '2026-05-13', itemInfo: { id: 123 } }),
  getDmpReportIdentity: vi.fn().mockReturnValue({ tabId: 'internal', accountId: 'a', storeId: '1' }),
  getVerifiedInsightItemInfo: vi.fn().mockResolvedValue({ id: 123, name: '连衣裙', isNew: false, extension: { newProductSupportRights: [] } }),
  getInsightItemInfo: vi.fn().mockResolvedValue({ id: 123, name: '连衣裙' }),
  getInsightBenchmarkList: vi.fn().mockResolvedValue({ list: [{ benchmarkId: 1 }] }),
  getInsightGrowthPath: vi.fn().mockResolvedValue({ tips: '成长路径' }),
  getInsightLabels: vi.fn().mockResolvedValue({ labelList: [{ name: '店铺成交主力' }] }),
  getInsightStrategyDiagnose: vi.fn().mockResolvedValue({ result: [{ deliverId: 163 }] }),
  getInsightAssetOverview: vi.fn().mockResolvedValue({ list: [{ laminationKey: 'O' }] }),
  getInsightAssetFlowDiagnose: vi.fn().mockResolvedValue({ list: [{ name: '【资产流动】' }] }),
  getInsightAssetFlowOverview: vi.fn().mockResolvedValue({ list: [{ statusName: '资产总体', inflowUv: 7 }] }),
  getInsightAssetChannelContribution: vi.fn().mockResolvedValue({ TABLE: { rows: [], values: [] } }),
  getInsightPeerAssetInflow: vi.fn().mockResolvedValue({ list: [{ itemId: 888 }] }),
  getInsightAssetFlowAnalysis: vi.fn().mockResolvedValue({
    competeDiagnose: { list: [{ name: '【资产流动】' }] },
    flowOverview: { list: [{ statusName: '资产总体', inflowUv: 7 }] },
    channelContribution: { TABLE: { rows: [], values: [] } },
    peerInflow: { list: [{ itemId: 888 }] },
  }),
  getInsightTrafficAnalysis: vi.fn().mockResolvedValue({ indicators: [], trend: { list: [] }, channel: [] }),
  getInsightChannelAnalysis: vi.fn().mockResolvedValue({ list: [] }),
  getInsightCrowdAnalysis: vi.fn().mockResolvedValue({ portraitChannels: { channelList: [] }, crowd: {} }),
  getInsightKeywordAnalysis: vi.fn().mockResolvedValue({ dateRange: {}, overview: {}, deliveredKeywords: { list: [] } }),
}));

// Import tools after mock
import * as dmpApi from '../dmp/index.js';
import { dmpListShopCategoriesTool, dmpListShopItemsTool } from './dmp-shop.js';
import { dmpGetItemInfoSchema, dmpGetItemInfoTool, dmpGetItemLabelsTool, dmpGetBenchmarkListTool } from './dmp-item.js';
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
  dmpGetPromoSceneDetailTool,
} from './dmp-compare.js';
import {
  dmpInsightContextTool,
  dmpInsightItemInfoRawTool,
  dmpInsightBenchmarkListRawTool,
  dmpInsightGrowthPathTool,
  dmpInsightLabelsRawTool,
  dmpInsightStrategyDiagnoseRawTool,
  dmpInsightAssetOverviewRawTool,
  dmpInsightAssetFlowDiagnoseTool,
  dmpInsightAssetFlowAnalysisTool,
  dmpInsightTrafficAnalysisTool,
  dmpInsightChannelAnalysisTool,
  dmpInsightCrowdAnalysisTool,
  dmpInsightKeywordAnalysisTool,
} from './dmp-insight-raw.js';

// ═══════════════════════════════════════════════════════
// 直接返回 JSON 的工具
// ═══════════════════════════════════════════════════════

describe('JSON 直接返回工具', () => {
  it('dmp_boom_list_shop_categories 返回类目树', async () => {
    const res = await dmpListShopCategoriesTool();
    expect(res).toHaveLength(1);
    expect(res[0].cate1Name).toBe('女装');
  });

  it('dmp_boom_list_shop_items 传参透传', async () => {
    const res = await dmpListShopItemsTool({
      leaf_cate_id: 99,
      keyword: '连衣裙',
      page: 1,
    });
    expect(res.list).toHaveLength(1);
    expect(res.list[0].name).toBe('连衣裙');
  });

  it('dmp_boom_get_item_info 返回精简商品信息', async () => {
    const res = await dmpGetItemInfoTool({ item_id: '123' });
    expect(res.name).toBe('连衣裙');
    expect(res.curStage).toBe('成长期');
    // 核心字段始终存在
    expect(res.gmv30d).toBe(50000);
    expect(res.sellerBcType).toBe('B');
    expect(res.detailUrl).toContain('detail.tmall.com');
    // null 字段应被过滤
    expect(res).not.toHaveProperty('labels');
    expect(res).not.toHaveProperty('ztcRoi');
    expect(res).not.toHaveProperty('wxtPpc');
    // 空数组应被过滤
    expect(res).not.toHaveProperty('emptyArr');
  });

  it('dmp_boom_get_item_info 要求明确商品，不沿用当前选择', () => {
    expect(z.object(dmpGetItemInfoSchema).safeParse({}).success).toBe(false);
    expect(z.object(dmpGetItemInfoSchema).safeParse({ item_id: '  ' }).success).toBe(false);
  });

  it('dmp_boom_get_item_labels 返回标签', async () => {
    const res = await dmpGetItemLabelsTool({ item_id: '123' });
    expect(res.labelList).toHaveLength(1);
  });

  it('dmp_insight_get_benchmark_list 返回对标列表', async () => {
    const res = await dmpGetBenchmarkListTool({ item_id: '123' });
    expect(res.list[0].benchmarkName).toBe('同行均值');
  });

  it('dmp_boom_get_latest_date 返回日期', async () => {
    const res = await dmpGetLatestDateTool({});
    expect(res.latestDate).toBe('2026-04-14');
  });

  it('dmp_insight_get_grow_diagnose 返回诊断文本', async () => {
    const res = await dmpGetGrowDiagnoseTool({ item_id: '123', benchmark_id: 1 });
    expect(res.tips).toContain('成长期');
  });

  it('dmp_insight_get_strategy_diagnose 返回策略诊断', async () => {
    const res = await dmpGetStrategyDiagnoseTool({ item_id: '123' });
    expect(res.diagnose).toBe('策略合理');
  });

  it('dmp_insight_get_compete_diagnose 返回竞争诊断', async () => {
    const res = await dmpGetCompeteDiagnoseTool({ item_id: '123', benchmark_id: 1 });
    expect(res.list?.[0].desc).toBe('偏弱');
  });
});

// ═══════════════════════════════════════════════════════
// 返回原始 API 数据的工具（落盘由 withOutputFormat 统一处理）
// ═══════════════════════════════════════════════════════

describe('返回原始数据的工具', () => {
  it('dmp_insight_get_asset_overview 返回原始 API 数据', async () => {
    const res = await dmpGetAssetOverviewTool({
      item_id: '123',
      end_date: '2026-04-14',
      benchmark_id: 5,
    });

    expect(res.list).toHaveLength(2);
    expect(res.list[0].laminationKey).toBe('O');
    expect(res.list[1].laminationName).toBe('兴趣');
  });

  it('dmp_boom_list_success_items 返回成功品列表', async () => {
    const res = await dmpGetCompeteSubjectsTool({ item_id: '456' });

    expect(res.list).toHaveLength(2);
    expect(res.list[0].shopName).toBe('成功店铺');
  });

  it('dmp_boom_compare_key_metrics 返回原始 API 数据', async () => {
    const res = await dmpCompareKeyMetricsTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.my.ipv).toBe(5000);
    expect(res.comp.ipv).toBe('3000-8000');
  });

  it('dmp_boom_compare_promo_scene 返回原始 API 数据', async () => {
    const res = await dmpComparePromoSceneTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.data[0]._row).toBe('关键词推广');
  });

  it('dmp_boom_compare_crowd 返回原始 API 数据', async () => {
    const res = await dmpCompareCrowdTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
    });

    expect(res.data[0].crowd_size).toBe(1200);
  });

  it('dmp_boom_get_promo_scene_detail 返回策略明细', async () => {
    const res = await dmpGetPromoSceneDetailTool({
      my_item_id: '111',
      comp_item_id: '222',
      start_date: '2026-04-01',
      end_date: '2026-04-07',
      scene_id: '371',
    });

    expect(res.data[0]._row).toBe('关键词推广 | 手动出价');
  });
});

describe('单品洞察 CDP 原始透传工具', () => {
  const base = { item_id: '123', benchmark_id: 1, end_date: '2026-05-13' };

  it('覆盖页面基础模块工具', async () => {
    await expect(dmpInsightContextTool(base)).resolves.toHaveProperty('itemInfo');
    await expect(dmpInsightItemInfoRawTool({ item_id: '123' })).resolves.toMatchObject({ item_id: '123', product: { id: 123, name: '连衣裙' }, new_product: { is_new: false, support_rights: [] } });
    await expect(dmpInsightBenchmarkListRawTool({ item_id: '123' })).resolves.toHaveProperty('list');
    await expect(dmpInsightGrowthPathTool(base)).resolves.toHaveProperty('tips');
    await expect(dmpInsightLabelsRawTool({ item_id: '123' })).resolves.toHaveProperty('labelList');
    await expect(dmpInsightStrategyDiagnoseRawTool({ item_id: '123' })).resolves.toHaveProperty('result');
    await expect(dmpInsightAssetOverviewRawTool(base)).resolves.toHaveProperty('list');
    await expect(dmpInsightAssetFlowDiagnoseTool(base)).resolves.toHaveProperty('list');
  });

  it('覆盖页面表格/分析模块工具', async () => {
    await expect(dmpInsightAssetFlowAnalysisTool(base)).resolves.toHaveProperty('competeDiagnose');
    await expect(dmpInsightAssetFlowAnalysisTool(base)).resolves.toHaveProperty('flowOverview');
    await expect(dmpInsightAssetFlowAnalysisTool(base)).resolves.toHaveProperty('channelContribution');
    await expect(dmpInsightAssetFlowAnalysisTool(base)).resolves.toHaveProperty('peerInflow');
    await expect(dmpInsightTrafficAnalysisTool(base)).resolves.toHaveProperty('indicators');
    await expect(dmpInsightChannelAnalysisTool(base)).resolves.toHaveProperty('list');
    await expect(dmpInsightCrowdAnalysisTool(base)).resolves.toHaveProperty('portraitChannels');
    await expect(dmpInsightKeywordAnalysisTool({ ...base, scene_id: '371' })).resolves.toHaveProperty('overview');
  });

  it('会 trim 字符串入参，避免 item_id/date/scene_id 前后空格进入接口', async () => {
    await dmpInsightStrategyDiagnoseRawTool({
      item_id: ' 616494189888 ',
      module_id: ' 20 ',
    });
    expect(dmpApi.getInsightStrategyDiagnose).toHaveBeenLastCalledWith({
      itemId: '616494189888',
      deliverIds: undefined,
      moduleId: '20',
    });

    await dmpInsightAssetFlowDiagnoseTool({
      item_id: ' 616494189888 ',
      end_date: ' 2026-05-13 ',
    });
    expect(dmpApi.getInsightAssetFlowDiagnose).toHaveBeenLastCalledWith({
      itemId: '616494189888',
      benchmarkId: undefined,
      endDate: '2026-05-13',
      period: undefined,
    });

    await dmpInsightKeywordAnalysisTool({
      item_id: ' 616494189888 ',
      start_date: ' 2026-04-14 ',
      end_date: ' 2026-05-13 ',
      scene_id: ' 371 ',
    });
    expect(dmpApi.getInsightKeywordAnalysis).toHaveBeenLastCalledWith({
      itemId: '616494189888',
      benchmarkId: undefined,
      startDate: '2026-04-14',
      endDate: '2026-05-13',
      period: undefined,
      page: undefined,
      pageSize: undefined,
      sceneId: '371',
    });
  });
});

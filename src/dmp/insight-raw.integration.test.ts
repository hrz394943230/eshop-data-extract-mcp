import { describe, it, expect, beforeAll } from 'vitest';
import { isCdpReportProxyAvailable } from './api/cdp-proxy.js';
import { withDmpReportPage } from './api/cdp-session.js';
import { dmpInsightAssetTransferChannelComparisonTool, dmpInsightNewProductProfileTool } from '../tools/dmp-insight-raw.js';
import {
  getInsightContext,
  getInsightItemInfo,
  getInsightBenchmarkList,
  getInsightGrowthPath,
  getInsightLabels,
  getInsightStrategyDiagnose,
  getInsightAssetOverview,
  getInsightAssetFlowDiagnose,
  getInsightAssetFlowOverview,
  getInsightAssetChannelContribution,
  getInsightPeerAssetInflow,
  getInsightTrafficAnalysis,
  getInsightChannelAnalysis,
  getInsightCrowdAnalysis,
  getInsightKeywordAnalysis,
} from './api/insight-raw.js';

const ITEM_ID = process.env.DMP_INSIGHT_E2E_ITEM_ID || '1035586197661';
const benchmarkInput = process.env.DMP_INSIGHT_E2E_BENCHMARK_ID || '104432';
const numericBenchmark = Number(benchmarkInput);
const BENCHMARK_ID = Number.isSafeInteger(numericBenchmark) && String(numericBenchmark) === benchmarkInput ? numericBenchmark : benchmarkInput;
const END_DATE = process.env.DMP_INSIGHT_E2E_END_DATE || '2026-05-13';
const TAB_ID = process.env.DMP_INSIGHT_E2E_TAB_ID;
const NEW_PRODUCT_ITEM_ID = process.env.DMP_INSIGHT_E2E_NEW_PRODUCT_ITEM_ID?.trim() ?? '';
const runDmpE2e = process.env.ESHOP_MCP_RUN_DMP_E2E === 'true';
const TIMEOUT = 60_000;

function expectObject(value: unknown) {
  expect(value).toBeTruthy();
  expect(typeof value).toBe('object');
}

describe.runIf(runDmpE2e)('DMP 单品洞察 CDP 原始透传 e2e', () => {
  beforeAll(async () => {
    if (!(await isCdpReportProxyAvailable())) {
      throw new Error('CDP 不可用：请先启动带 --remote-debugging-port=9222 的已登录 Chrome/DMP 页面');
    }
  }, TIMEOUT);

  it('基础上下文、单品、标杆、成长、标签、策略、资产诊断均可返回', () => withDmpReportPage(async () => {
    const context = await getInsightContext({
      itemId: ITEM_ID,
      benchmarkId: BENCHMARK_ID,
      endDate: END_DATE,
    });
    expectObject(context);

    const itemInfo = await getInsightItemInfo(ITEM_ID);
    expectObject(itemInfo);
    expect((itemInfo as any).id || (itemInfo as any).itemId).toBeTruthy();

    const benchmarkList = await getInsightBenchmarkList(ITEM_ID);
    expectObject(benchmarkList);
    expect(Array.isArray((benchmarkList as any).list)).toBe(true);

    const growth = await getInsightGrowthPath({ itemId: ITEM_ID, benchmarkId: BENCHMARK_ID });
    expectObject(growth);

    const labels = await getInsightLabels(ITEM_ID);
    expectObject(labels);
    expect(Array.isArray((labels as any).labelList)).toBe(true);

    const strategy = await getInsightStrategyDiagnose({ itemId: ITEM_ID });
    expectObject(strategy);

    const assetOverview = await getInsightAssetOverview({
      itemId: ITEM_ID,
      benchmarkId: BENCHMARK_ID,
      endDate: END_DATE,
    });
    expectObject(assetOverview);

    const flowDiagnose = await getInsightAssetFlowDiagnose({
      itemId: ITEM_ID,
      benchmarkId: BENCHMARK_ID,
      endDate: END_DATE,
      period: 30,
    });
    expectObject(flowDiagnose);
  }, TAB_ID), TIMEOUT);

  it('页面表格和分析模块均可返回原始数据', () => withDmpReportPage(async () => {
    const common = {
      itemId: ITEM_ID,
      benchmarkId: BENCHMARK_ID,
      endDate: END_DATE,
      period: 30,
      pageSize: 10,
    };

    const flowOverview = await getInsightAssetFlowOverview(common);
    expectObject(flowOverview);
    expect(Array.isArray((flowOverview as any).list)).toBe(true);
    expect((flowOverview as any).list[0]).toHaveProperty('statusName');

    const channelContribution = await getInsightAssetChannelContribution(common);
    expectObject(channelContribution);

    const peerInflow = await getInsightPeerAssetInflow(common);
    expectObject(peerInflow);

    const traffic = await getInsightTrafficAnalysis(common);
    expectObject(traffic);
    expect(traffic).toHaveProperty('indicators');
    expect(traffic).toHaveProperty('trend');
    expect(traffic).toHaveProperty('channel');

    const channel = await getInsightChannelAnalysis(common);
    expectObject(channel);

    const crowd = await getInsightCrowdAnalysis(common);
    expectObject(crowd);
    expect(crowd).toHaveProperty('portraitChannels');
    expect(crowd).toHaveProperty('crowd');

    const keyword = await getInsightKeywordAnalysis({ ...common, sceneId: '371' });
    expectObject(keyword);
    expect(keyword).toHaveProperty('dateRange');
    expect(keyword).toHaveProperty('overview');
  }, TAB_ID), TIMEOUT);

  it('未传 benchmarkId 时会自动获取 benchmark 并返回依赖对标的模块', () => withDmpReportPage(async () => {
    const context = await getInsightContext({
      itemId: ITEM_ID,
      endDate: END_DATE,
    });
    expectObject(context);
    expect((context as any).benchmarkId).toBeTruthy();

    const growth = await getInsightGrowthPath({ itemId: ITEM_ID });
    expectObject(growth);

    const assetOverview = await getInsightAssetOverview({
      itemId: ITEM_ID,
      endDate: END_DATE,
    });
    expectObject(assetOverview);

    const flowDiagnose = await getInsightAssetFlowDiagnose({
      itemId: ITEM_ID,
      endDate: END_DATE,
      period: 30,
    });
    expectObject(flowDiagnose);

    const peerInflow = await getInsightPeerAssetInflow({
      itemId: ITEM_ID,
      endDate: END_DATE,
      period: 30,
      pageSize: 10,
    });
    expectObject(peerInflow);

    const traffic = await getInsightTrafficAnalysis({
      itemId: ITEM_ID,
      endDate: END_DATE,
      period: 30,
      pageSize: 10,
    });
    expectObject(traffic);
  }, TAB_ID), TIMEOUT);

  it('同一授权店铺的本品和标杆能返回同周期的流入渠道', () => withDmpReportPage(async () => {
    const comparison = await dmpInsightAssetTransferChannelComparisonTool({
      item_id: ITEM_ID, benchmark_id: BENCHMARK_ID, end_date: END_DATE, period: 30, direction: 'inflow',
    });
    expect(comparison).toMatchObject({ item_id: ITEM_ID, benchmark_id: BENCHMARK_ID, end_date: END_DATE,
      end_date_source: 'requested', period: 30, direction: 'inflow' });
    for (const cohort of [comparison.item, comparison.benchmark]) {
      expect(cohort.status).toBe('results');
      expect(cohort.rows.some(row => row.value !== null)).toBe(true);
    }
  }, TAB_ID), TIMEOUT);

  it.runIf(/^[1-9]\d{0,31}$/.test(NEW_PRODUCT_ITEM_ID))('授权新品能返回潜力等级或扶持权益', () => withDmpReportPage(async () => {
    const profile = await dmpInsightNewProductProfileTool({ item_id: NEW_PRODUCT_ITEM_ID });
    expect(profile.item_id).toBe(NEW_PRODUCT_ITEM_ID);
    expect(profile.potential_level || profile.support_rights?.length).toBeTruthy();
  }, TAB_ID), TIMEOUT);
});

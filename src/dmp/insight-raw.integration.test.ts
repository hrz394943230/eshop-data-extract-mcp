import { describe, it, expect, beforeAll } from 'vitest';
import { isCdpReportProxyAvailable } from './api/cdp-proxy.js';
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
const BENCHMARK_ID = Number(process.env.DMP_INSIGHT_E2E_BENCHMARK_ID || '104432');
const END_DATE = process.env.DMP_INSIGHT_E2E_END_DATE || '2026-05-13';
const TIMEOUT = 60_000;

function expectObject(value: unknown) {
  expect(value).toBeTruthy();
  expect(typeof value).toBe('object');
}

describe('DMP 单品洞察 CDP 原始透传 e2e', () => {
  beforeAll(async () => {
    if (!(await isCdpReportProxyAvailable())) {
      throw new Error('CDP 不可用：请先启动带 --remote-debugging-port=9222 的已登录 Chrome/DMP 页面');
    }
  }, TIMEOUT);

  it('基础上下文、单品、标杆、成长、标签、策略、资产诊断均可返回', async () => {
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
  }, TIMEOUT);

  it('页面表格和分析模块均可返回原始数据', async () => {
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
  }, TIMEOUT);

  it('未传 benchmarkId 时会自动获取 benchmark 并返回依赖对标的模块', async () => {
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
  }, TIMEOUT);
});

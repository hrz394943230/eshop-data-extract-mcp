import { beforeEach, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());

vi.mock('../wxt/api/cdp-session.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../wxt/api/cdp-session.js')>();
  return {
    ...actual,
    withWxtReportSession: (_tab: string | undefined, read: Parameters<typeof actual.withWxtReportSession>[1]) =>
      read({
        tabId: 'tab', accountId: 'seller', memberId: 'member', post,
        readLocalDay: async () => '2026-12-10',
      }),
  };
});

import { wxtCrowdBindingsTool } from './wxt-activity.js';
import { wxtCreativeMaterialsTool, wxtCreativeMaterialInterestTool } from './wxt-creative-insights.js';

beforeEach(() => {
  post.mockReset();
});

it('人群绑定未传 scene 时按计划推断货品全站推广', async () => {
  post.mockImplementation(async (operation: string, bizCode: string) => {
    if (operation === 'campaignDetail') return { data: bizCode === 'onebpSite' ? { campaignId: '85670315434' } : null };
    if (operation === 'crowdBindings') return { data: { list: [{ crowdId: '1001', crowdName: '人群A', onlineStatus: 1 }] } };
    throw new Error(`unexpected request: ${operation} ${bizCode}`);
  });

  const result = await wxtCrowdBindingsTool({ campaign_id: '85670315434' });

  expect(result).toMatchObject({ scene: 'onesite', scene_name: '货品全站推广', status: 'results', binding_level: 'campaign' });
  expect(result.rows).toEqual([expect.objectContaining({ crowd_id: '1001', name: '人群A' })]);
  expect(post.mock.calls.map(([operation, bizCode]) => [operation, bizCode])).toEqual([
    ['campaignDetail', 'onebpSite'],
    ['crowdBindings', 'onebpSite'],
  ]);
});

it('自定义素材报表未传 scene 时按计划推断；非搜索计划的兴趣词返回 not_supported', async () => {
  post.mockImplementation(async (operation: string, bizCode: string) => {
    if (operation === 'campaignDetail') return { data: bizCode === 'onebpSite' ? { campaignId: '85670315434' } : null };
    if (operation === 'adgroupDetail') return { data: { campaignId: '85670315434', adgroupId: '85670483088', materialId: '1100098189409', itemId: '919409035953' } };
    if (operation === 'creativeInsightEligibility') return { data: true };
    if (operation === 'creativeMaterials') return { data: [{ materialId: '1100098189409', impressions: 100, ctr: 0.05 }] };
    if (operation === 'creativeMaterialInterest') return { data: null };
    throw new Error(`unexpected request: ${operation} ${bizCode}`);
  });

  const materials = await wxtCreativeMaterialsTool({ campaign_id: '85670315434', adgroup_id: '85670483088' });
  expect(materials).toMatchObject({ scene: 'onesite', status: 'results' });
  expect(materials.rows).toEqual([{ material_id: '1100098189409', impressions: 100, ctr: 0.05 }]);

  const interest = await wxtCreativeMaterialInterestTool({
    campaign_id: '85670315434', adgroup_id: '85670483088', material_id: '1100098189409',
  });
  expect(interest).toMatchObject({ scene: 'search', status: 'not_supported', top: null, bottom: null });
  expect(post.mock.calls.some(([operation, bizCode]) => operation === 'creativeMaterials' && bizCode === 'onebpSite')).toBe(true);
});

it('搜索专属工具遇到非搜索计划时返回业务空结果', async () => {
  const { wxtNegativeKeywordsTool } = await import('./wxt-negative-keywords.js');
  const { wxtPotentialKeywordsTool } = await import('./wxt-potential-keywords.js');
  const { wxtTrendTopicsTool, wxtTrendKeywordsTool } = await import('./wxt-campaign-trends.js');
  post.mockImplementation(async (operation: string, bizCode: string) => {
    if (operation === 'campaignDetail') return { data: bizCode === 'onebpSite' ? { campaignId: '85670315434' } : null };
    throw new Error(`unexpected request: ${operation} ${bizCode}`);
  });

  const negative = await wxtNegativeKeywordsTool({ campaign_id: '85670315434' });
  expect(negative).toMatchObject({ scene: 'search', status: 'empty', reported_rows: 0, rows: [] });

  const potential = await wxtPotentialKeywordsTool({ campaign_id: '85670315434', adgroup_id: '85670483088' });
  expect(potential).toMatchObject({ scene: 'search', status: 'empty', reported_rows: 0, rows: [] });

  const topics = await wxtTrendTopicsTool({ campaign_id: '85670315434' });
  expect(topics).toMatchObject({ scene: 'search', status: 'empty', total_count: 0, rows: [] });

  const keywords = await wxtTrendKeywordsTool({ campaign_id: '85670315434' });
  expect(keywords).toMatchObject({ scene: 'search', status: 'empty', rows: [] });
  expect(post.mock.calls.every(([operation]) => operation === 'campaignDetail')).toBe(true);
});

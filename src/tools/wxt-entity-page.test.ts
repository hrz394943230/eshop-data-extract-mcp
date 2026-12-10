import { beforeEach, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());

vi.mock('../wxt/api/cdp-session.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../wxt/api/cdp-session.js')>();
  return {
    ...actual,
    withWxtReportSession: (_tab: string | undefined, read: Parameters<typeof actual.withWxtReportSession>[1]) =>
      read({
        tabId: 'tab', accountId: 'seller', memberId: 'member', post,
        readLocalDay: async () => '2026-12-09',
      }),
  };
});

import { readWxtEntityPage } from './wxt-entity-page.js';

beforeEach(() => {
  post.mockReset();
});

it('infers a non-search campaign scene and treats keyword ads as an empty business result', async () => {
  post.mockImplementation(async (operation: string, bizCode: string) => {
    if (operation === 'campaignDetail') {
      return { data: bizCode === 'onebpDisplay' ? { campaignId: '85670315434' } : null };
    }
    throw new Error(`unexpected request: ${operation} ${bizCode}`);
  });

  const { result } = await readWxtEntityPage(
    { campaign_id: '85670315434' }, 'keywordPage', 'search', () => ({ keyword: 'fixture' }),
  );

  expect(result).toMatchObject({
    scene: 'display', scene_name: '人群推广', status: 'empty',
    total_count: 0, reported_rows: 0, skipped_rows: 0, rows: [],
  });
  expect(post.mock.calls.map(([operation, bizCode]) => [operation, bizCode])).toEqual([
    ['campaignDetail', 'onebpSite'],
    ['campaignDetail', 'onebpSearch'],
    ['campaignDetail', 'onebpDisplay'],
  ]);
});

it('resolves campaign adgroups before reading a search campaign without an adgroup id', async () => {
  post.mockImplementation(async (operation: string) => {
    if (operation === 'adgroupPage') {
      return { data: { count: 1, list: [{ campaignId: '85634488496', adgroupId: '85522731295' }] } };
    }
    if (operation === 'keywordPage') {
      return { data: { count: 1, list: [{ campaignId: '85634488496', adgroupId: '85522731295', metrics: { charge: 1 } }] } };
    }
    throw new Error(`unexpected request: ${operation}`);
  });

  const { result } = await readWxtEntityPage(
    { campaign_id: '85634488496', scene: 'search' }, 'keywordPage', 'onesite', () => ({ keyword: 'fixture' }),
  );

  expect(result).toMatchObject({ scene: 'search', status: 'results', total_count: 1 });
  expect(result.rows).toEqual([expect.objectContaining({ keyword: 'fixture', campaign_id: '85634488496' })]);
  expect(post).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenNthCalledWith(1, 'adgroupPage', 'onebpSearch', expect.objectContaining({
    campaignIdList: ['85634488496'], requestSource: 'campaignAdgroupHorizontal',
  }));
  expect(post).toHaveBeenNthCalledWith(2, 'keywordPage', 'onebpSearch', expect.objectContaining({
    campaignIdList: ['85634488496'], adgroupIdList: ['85522731295'],
  }));
});

it('does not re-resolve adgroups when an explicit adgroup id is supplied', async () => {
  post.mockResolvedValue({ data: {
    count: 1,
    list: [{ campaignId: '85634488496', adgroupId: '85522731295', metrics: { charge: 1 } }],
  } });

  const { result } = await readWxtEntityPage(
    { campaign_id: '85634488496', adgroup_id: '85522731295', scene: 'search' }, 'keywordPage', 'onesite',
    () => ({ keyword: 'fixture' }),
  );

  expect(result).toMatchObject({ scene: 'search', status: 'results', total_count: 1 });
  expect(post).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledWith('keywordPage', 'onebpSearch', expect.objectContaining({
    campaignIdList: ['85634488496'], adgroupIdList: ['85522731295'],
  }));
});

it('returns an empty keyword page for an explicit non-search scene without reading the platform', async () => {
  const { result } = await readWxtEntityPage(
    { campaign_id: '85670315434', scene: 'onesite' }, 'keywordPage', 'search', () => ({ keyword: 'fixture' }),
  );

  expect(result).toMatchObject({
    scene: 'onesite', status: 'empty', total_count: 0, reported_rows: 0, rows: [],
  });
  expect(post).not.toHaveBeenCalled();
});

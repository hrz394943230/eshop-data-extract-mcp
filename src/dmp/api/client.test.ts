import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockDmpPage = vi.hoisted(() => vi.fn());
vi.mock('./cdp-session.js', () => ({ fetchDmpPage: mockDmpPage }));

function cdpUrl(index: number) {
  const { base, path, params } = mockDmpPage.mock.calls[index][0];
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, String(value));
  return url.href;
}

function replyToPage<T>(response: ReturnType<typeof dmpOk<T>>) {
  mockDmpPage.mockResolvedValueOnce(response.json().then(reply => reply.data));
}

import {
  apiGet,
  listShopCategories,
  listShopItems,
  getItemInfo,
  getItemLabels,
  getBenchmarkList,
  getLatestDate,
  getDateRange,
  getAssetOverview,
  getGrowDiagnose,
  getStrategyDiagnose,
  getCompeteSubjects,
  getCompeteDiagnose,
} from './client.js';

// Helper: 构造 DMP API 标准响应
function dmpOk<T>(data: T) {
  return {
    ok: true,
    json: () => Promise.resolve({ data, info: { ok: true } }),
  };
}

beforeEach(() => mockDmpPage.mockReset());

describe('apiGet', () => {
  it('将业务参数交给 CDP 页面传输', async () => {
    mockDmpPage.mockResolvedValueOnce({ result: 'ok' });
    await expect(apiGet('https://dmp.taobao.com', '/api/test', { foo: 'bar', num: 42 })).resolves.toEqual({ result: 'ok' });
    expect(mockDmpPage).toHaveBeenCalledWith({
      base: 'https://dmp.taobao.com', path: '/api/test', method: 'GET', params: { foo: 'bar', num: 42 },
    });
  });

  it('向上传递 CDP 读取错误', async () => {
    mockDmpPage.mockRejectedValueOnce(new Error('selected page refused access'));
    await expect(apiGet('https://dmp.taobao.com', '/api/test')).rejects.toThrow('selected page refused access');
  });
});

describe('店铺 API', () => {
  it('listShopCategories 调用正确端点', async () => {
    const categories = [{ cate1Id: 1, cate1Name: '女装' }];
    replyToPage(dmpOk(categories));

    const res = await listShopCategories();
    expect(res).toEqual(categories);

    const url = cdpUrl(0);
    expect(url).toContain('dmp.advgateway.taobao.com/api/dmp/shop/std/cate');
    expect(url).toContain('cateModel=2');
    expect(url).toContain('filterModel=0');
  });

  it('listShopItems 传参正确', async () => {
    // resolveEndDate calls getLatestDate
    replyToPage(dmpOk('2026-04-14'));
    const page = { list: [{ id: 123, name: '连衣裙' }], pager: { total: 1, page: 1 } };
    replyToPage(dmpOk(page));
    replyToPage(dmpOk([]));

    const res = await listShopItems({
      leafCateId: 99,
      keyword: '连衣裙',
      page: 2,
      pageSize: 10,
    });
    expect(res.list).toHaveLength(1);

    const url = cdpUrl(1);
    expect(url).toContain('/api/goods/shop/item/list');
    expect(url).toContain('leafCateId=99');
    expect(url).toContain('keyword=');
    expect(url).toContain('page=2');
    expect(url).toContain('pageSize=10');
    expect(url).toContain('beginDate=');
    expect(url).toContain('endDate=');
  });

  it('listShopItems 无参数时使用默认值', async () => {
    // resolveEndDate calls getLatestDate
    replyToPage(dmpOk('2026-04-14'));
    replyToPage(dmpOk({ list: [], pager: { total: 0, page: 1 } }));
    replyToPage(dmpOk([]));

    await listShopItems();
    const url = cdpUrl(1);
    expect(url).toContain('page=1');
    expect(url).toContain('pageSize=20');
    // 不应包含可选参数
    expect(url).not.toContain('cate1Id');
    expect(url).not.toContain('keyword');
  });

  it.each([{ maxDate: '20261002' }, { maxDate: 20261002 }, { maxDate: '20260230', latestDate: '20261002' }])(
    'listShopItems 保留平台紧凑日期并计算有效起始日 %j', async latest => {
      replyToPage(dmpOk(latest));
      replyToPage(dmpOk({ list: [], pager: { total: 0, page: 1 } }));
      replyToPage(dmpOk([]));
      await listShopItems();
      expect(Object.fromEntries(new URL(cdpUrl(1)).searchParams)).toMatchObject({
        beginDate: '2026-04-05', endDate: '20261002',
      });
    },
  );
});

describe('商品 API', () => {
  it('getItemInfo 不传 itemId 则不附加参数', async () => {
    replyToPage(dmpOk({ id: 1, name: '默认商品' }));

    const res = await getItemInfo();
    expect(res.name).toBe('默认商品');

    const url = cdpUrl(0);
    expect(url).toContain('/api/goods/item/info');
    expect(url).toContain('scene=1');
    expect(url).not.toContain('itemId=');
  });

  it('getItemInfo 传 itemId', async () => {
    replyToPage(dmpOk({ id: 999, name: '指定商品' }));

    const res = await getItemInfo('999');
    expect(res.id).toBe(999);

    const url = cdpUrl(0);
    expect(url).toContain('itemId=999');
  });

  it('getItemLabels 调用正确端点', async () => {
    replyToPage(dmpOk({ labelList: [{ name: '高转化' }] }));

    const res = await getItemLabels('123');
    expect(res.labelList).toHaveLength(1);

    const url = cdpUrl(0);
    expect(url).toContain('/api/goods/analysis/label');
    expect(url).toContain('itemId=123');
  });

  it('getBenchmarkList 调用正确端点', async () => {
    replyToPage(
      dmpOk({ list: [{ benchmarkId: 1, benchmarkName: '同行均值' }] }),
    );

    const res = await getBenchmarkList('456');
    expect(res.list[0].benchmarkName).toBe('同行均值');

    const url = cdpUrl(0);
    expect(url).toContain('dmp.taobao.com/api_2/goods/benchmark/list');
  });
});

describe('元数据 API', () => {
  it('getLatestDate 默认 sceneCode', async () => {
    replyToPage(dmpOk({ latestDate: '2026-04-14' }));

    const res = await getLatestDate();
    expect(res.latestDate).toBe('2026-04-14');

    const url = cdpUrl(0);
    expect(url).toContain('/api_2/latestDay');
    expect(url).toContain('sceneCode=goodsSpuCompete');
  });

  it('getLatestDate 自定义 sceneCode', async () => {
    replyToPage(dmpOk({ latestDate: '2026-04-13' }));

    await getLatestDate('customScene');
    const url = cdpUrl(0);
    expect(url).toContain('sceneCode=customScene');
  });

  it('getDateRange 调用正确端点', async () => {
    replyToPage(
      dmpOk({ startDate: '2025-01-01', endDate: '2026-04-14' }),
    );

    const res = await getDateRange();
    expect(res.startDate).toBe('2025-01-01');
  });
});

describe('单品洞察 API', () => {
  it('getAssetOverview 不传 benchmarkId', async () => {
    replyToPage(dmpOk({ list: [{ laminationKey: 'O' }] }));

    const res = await getAssetOverview('123', '2026-04-14');
    expect(res.list).toHaveLength(1);

    const url = cdpUrl(0);
    expect(url).toContain('/api/goods/analysis/overview/v2');
    expect(url).toContain('subjectType=1');
    expect(url).toContain('subjectId=123');
    expect(url).toContain('endDate=2026-04-14');
    expect(url).not.toContain('benchmarkId');
  });

  it('getAssetOverview 传 benchmarkId', async () => {
    replyToPage(dmpOk({ list: [] }));

    await getAssetOverview('123', '2026-04-14', 5);
    const url = cdpUrl(0);
    expect(url).toContain('benchmarkId=5');
  });

  it('getGrowDiagnose 调用正确端点', async () => {
    replyToPage(dmpOk({ tips: '成长健康' }));

    const res = await getGrowDiagnose('123', 5);
    expect(res.tips).toBe('成长健康');

    const url = cdpUrl(0);
    expect(url).toContain('dmp.advgateway.taobao.com/api/goods/analysis/grow/diagnose');
    expect(url).toContain('itemId=123');
    expect(url).toContain('benchmarkId=5');
  });

  it('getStrategyDiagnose 使用 POST + 默认参数', async () => {
    replyToPage(dmpOk({ diagnose: '策略合理' }));

    await getStrategyDiagnose('123');

    const [request] = mockDmpPage.mock.calls[0];
    const url = cdpUrl(0);
    expect(url).toContain('/api/dmp/strategy/diagnose');
    expect(request.method).toBe('POST');

    const body = request.body;
    expect(body.deliverIds).toEqual([163]);
    expect(body.moduleId).toBe('20');
    expect(body.contextParams.itemId).toBe('123');
  });
});

describe('竞争分析 API', () => {
  it('getCompeteSubjects 默认参数', async () => {
    // resolveEndDate 内部会调 getLatestDate（一次 fetch）
    replyToPage(dmpOk({ maxDate: '2026-04-14' }));
    // 然后才是竞品列表的 fetch
    replyToPage(
      dmpOk({ list: [{ itemId: 888, shopName: '竞品店' }] }),
    );

    const res = await getCompeteSubjects('123');
    expect(res.list[0].shopName).toBe('竞品店');

    const url = cdpUrl(1);
    expect(url).toContain('/api_2/goods/view/compete/subject/list');
    expect(url).toContain('subjectType=1');
    expect(url).toContain('subjectId=123');
    expect(url).toContain('transferType=1');
    expect(url).toContain('period=30');
    expect(url).toContain('statusId=0');
  });

  it('getCompeteSubjects 自定义参数', async () => {
    replyToPage(dmpOk({ list: [] }));

    await getCompeteSubjects('123', {
      transferType: 2,
      period: 7,
      endDate: '2026-04-10',
    });

    const url = cdpUrl(0);
    expect(url).toContain('transferType=2');
    expect(url).toContain('period=7');
    expect(url).toContain('endDate=2026-04-10');
  });

  it('getCompeteDiagnose 调用正确端点', async () => {
    // resolveEndDate（无缓存时会调 getLatestDate）
    replyToPage(dmpOk({ maxDate: '2026-04-14' }));
    replyToPage(
      dmpOk({ list: [{ name: '竞争力', desc: '偏弱' }] }),
    );

    const res = await getCompeteDiagnose('123', 5);
    expect(res.list?.[0].desc).toBe('偏弱');

    const url = cdpUrl(1);
    expect(url).toContain('/api_2/goods/compete/diagnose');
    expect(url).toContain('period=30');
  });
});

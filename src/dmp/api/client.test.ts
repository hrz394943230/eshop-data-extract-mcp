import { describe, it, expect, beforeEach, vi } from 'vitest';

// ─── Mock 依赖 ───

const mockCookie = {
  platformId: 'dmp',
  accountId: 'test-shop',
  cookieString: 'cookie=abc; _tb_token_=tbk123',
  csrfId: 'xsrf-uuid',
  tokens: { tbToken: 'tbk123' },
  cookies: [],
  updatedAt: new Date().toISOString(),
};

vi.mock('../../cookie/manager.js', () => ({
  getValidCookie: vi.fn(),
}));

// 在 import 之后手动设置 mockResolvedValue（不会被 restoreAllMocks 清除）
import { getValidCookie } from '../../cookie/manager.js';

// Mock global fetch
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import {
  getDmpAuth,
  resetCsrfCache,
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

function dmpError(message: string) {
  return {
    ok: true,
    json: () =>
      Promise.resolve({ data: null, info: { ok: false, message } }),
  };
}

beforeEach(() => {
  mockFetch.mockReset();
  (getValidCookie as ReturnType<typeof vi.fn>).mockResolvedValue(mockCookie);
  resetCsrfCache();
});

// ═══════════════════════════════════════════════════════
// ensureAuth / getDmpAuth
// ═══════════════════════════════════════════════════════

describe('getDmpAuth', () => {
  it('首次调用 → 请求 loginuserinfo 获取 csrfId', async () => {
    mockFetch.mockResolvedValueOnce(
      dmpOk({ loginUser: 'test', csrfId: 'csrf-from-api', accountLevel: 'L3' }),
    );

    const auth = await getDmpAuth();
    expect(auth.csrfId).toBe('csrf-from-api');
    expect(auth.tbToken).toBe('tbk123');
    expect(auth.cookieString).toContain('cookie=abc');

    // fetch 应该被调用过一次（loginuserinfo）
    expect(mockFetch).toHaveBeenCalledOnce();
    const url = mockFetch.mock.calls[0][0] as string;
    expect(url).toContain('/api_2/login/loginuserinfo');
    expect(url).toContain('bizCode=dmp');
  });

  it('第二次调用 → 使用缓存的 csrfId，不再请求', async () => {
    mockFetch.mockResolvedValueOnce(
      dmpOk({ loginUser: 'test', csrfId: 'cached-csrf' }),
    );

    await getDmpAuth();
    mockFetch.mockClear();

    const auth2 = await getDmpAuth();
    expect(auth2.csrfId).toBe('cached-csrf');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('resetCsrfCache 后重新请求', async () => {
    mockFetch
      .mockResolvedValueOnce(dmpOk({ csrfId: 'first' }))
      .mockResolvedValueOnce(dmpOk({ csrfId: 'second' }));

    const a1 = await getDmpAuth();
    expect(a1.csrfId).toBe('first');

    resetCsrfCache();
    const a2 = await getDmpAuth();
    expect(a2.csrfId).toBe('second');
  });

  it('loginuserinfo 返回无 csrfId → 抛错', async () => {
    mockFetch.mockResolvedValueOnce(dmpOk({ loginUser: 'test' }));
    await expect(getDmpAuth()).rejects.toThrow('无法获取 csrfId');
  });

  it('loginuserinfo HTTP 失败 → 抛错', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 502, statusText: 'Bad Gateway' });
    await expect(getDmpAuth()).rejects.toThrow('HTTP 502');
  });
});

// ═══════════════════════════════════════════════════════
// apiGet 通用测试
// ═══════════════════════════════════════════════════════

describe('apiGet', () => {
  // 每次 apiGet 内部先 getDmpAuth（如果 csrfId 未缓存会调 loginuserinfo），
  // 然后再调实际 API。所以 mock 顺序要注意。

  function setupAuth() {
    mockFetch.mockResolvedValueOnce(
      dmpOk({ csrfId: 'test-csrf' }),
    );
  }

  it('正确拼接 URL 含 auth params + extraParams', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ result: 'ok' }));

    await apiGet('https://example.com', '/api/test', { foo: 'bar', num: 42 });

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('https://example.com/api/test?');
    expect(url).toContain('bizCode=dmp');
    expect(url).toContain('_tb_token_=tbk123');
    expect(url).toContain('csrfId=test-csrf');
    expect(url).toContain('foo=bar');
    expect(url).toContain('num=42');
  });

  it('API 返回 ok=false → 抛出 DMP API error', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpError('参数错误'));

    await expect(
      apiGet('https://x.com', '/api/fail'),
    ).rejects.toThrow('DMP API error: 参数错误');
  });

  it('HTTP 非 200 → 抛出 HTTP 错误', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    });

    await expect(
      apiGet('https://x.com', '/api/fail'),
    ).rejects.toThrow('HTTP 500');
  });
});

// ═══════════════════════════════════════════════════════
// 各 API 函数单元测试
// ═══════════════════════════════════════════════════════

describe('店铺 API', () => {
  function setupAuth() {
    mockFetch.mockResolvedValueOnce(dmpOk({ csrfId: 'c' }));
  }

  it('listShopCategories 调用正确端点', async () => {
    setupAuth();
    const categories = [{ cate1Id: 1, cate1Name: '女装' }];
    mockFetch.mockResolvedValueOnce(dmpOk(categories));

    const res = await listShopCategories();
    expect(res).toEqual(categories);

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('dmp.advgateway.taobao.com/api/dmp/shop/std/cate');
    expect(url).toContain('cateModel=2');
    expect(url).toContain('filterModel=0');
  });

  it('listShopItems 传参正确', async () => {
    setupAuth();
    // resolveEndDate calls getLatestDate
    mockFetch.mockResolvedValueOnce(dmpOk('2026-04-14'));
    const page = { list: [{ id: 123, name: '连衣裙' }], pager: { total: 1, page: 1 } };
    mockFetch.mockResolvedValueOnce(dmpOk(page));

    const res = await listShopItems({
      leafCateId: 99,
      keyword: '连衣裙',
      page: 2,
      pageSize: 10,
    });
    expect(res.list).toHaveLength(1);

    const url = mockFetch.mock.calls[2][0] as string;
    expect(url).toContain('/api/goods/shop/item/list');
    expect(url).toContain('leafCateId=99');
    expect(url).toContain('keyword=');
    expect(url).toContain('page=2');
    expect(url).toContain('pageSize=10');
    expect(url).toContain('beginDate=');
    expect(url).toContain('endDate=');
  });

  it('listShopItems 无参数时使用默认值', async () => {
    setupAuth();
    // resolveEndDate calls getLatestDate
    mockFetch.mockResolvedValueOnce(dmpOk('2026-04-14'));
    mockFetch.mockResolvedValueOnce(dmpOk({ list: [], pager: { total: 0, page: 1 } }));

    await listShopItems();
    const url = mockFetch.mock.calls[2][0] as string;
    expect(url).toContain('page=1');
    expect(url).toContain('pageSize=20');
    // 不应包含可选参数
    expect(url).not.toContain('cate1Id');
    expect(url).not.toContain('keyword');
  });
});

describe('商品 API', () => {
  function setupAuth() {
    mockFetch.mockResolvedValueOnce(dmpOk({ csrfId: 'c' }));
  }

  it('getItemInfo 不传 itemId 则不附加参数', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ id: 1, name: '默认商品' }));

    const res = await getItemInfo();
    expect(res.name).toBe('默认商品');

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('/api/goods/item/info');
    expect(url).toContain('scene=1');
    expect(url).not.toContain('itemId=');
  });

  it('getItemInfo 传 itemId', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ id: 999, name: '指定商品' }));

    const res = await getItemInfo('999');
    expect(res.id).toBe(999);

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('itemId=999');
  });

  it('getItemLabels 调用正确端点', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ labelList: [{ name: '高转化' }] }));

    const res = await getItemLabels('123');
    expect(res.labelList).toHaveLength(1);

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('/api/goods/analysis/label');
    expect(url).toContain('itemId=123');
  });

  it('getBenchmarkList 调用正确端点', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(
      dmpOk({ list: [{ benchmarkId: 1, benchmarkName: '同行均值' }] }),
    );

    const res = await getBenchmarkList('456');
    expect(res.list[0].benchmarkName).toBe('同行均值');

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('dmp.taobao.com/api_2/goods/benchmark/list');
  });
});

describe('元数据 API', () => {
  function setupAuth() {
    mockFetch.mockResolvedValueOnce(dmpOk({ csrfId: 'c' }));
  }

  it('getLatestDate 默认 sceneCode', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ latestDate: '2026-04-14' }));

    const res = await getLatestDate();
    expect(res.latestDate).toBe('2026-04-14');

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('/api_2/latestDay');
    expect(url).toContain('sceneCode=goodsSpuCompete');
  });

  it('getLatestDate 自定义 sceneCode', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ latestDate: '2026-04-13' }));

    await getLatestDate('customScene');
    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('sceneCode=customScene');
  });

  it('getDateRange 调用正确端点', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(
      dmpOk({ startDate: '2025-01-01', endDate: '2026-04-14' }),
    );

    const res = await getDateRange();
    expect(res.startDate).toBe('2025-01-01');
  });
});

describe('单品洞察 API', () => {
  function setupAuth() {
    mockFetch.mockResolvedValueOnce(dmpOk({ csrfId: 'c' }));
  }

  it('getAssetOverview 不传 benchmarkId', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ list: [{ laminationKey: 'O' }] }));

    const res = await getAssetOverview('123', '2026-04-14');
    expect(res.list).toHaveLength(1);

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('/api/goods/analysis/overview/v2');
    expect(url).toContain('subjectType=1');
    expect(url).toContain('subjectId=123');
    expect(url).toContain('endDate=2026-04-14');
    expect(url).not.toContain('benchmarkId');
  });

  it('getAssetOverview 传 benchmarkId', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ list: [] }));

    await getAssetOverview('123', '2026-04-14', 5);
    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('benchmarkId=5');
  });

  it('getGrowDiagnose 调用正确端点', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ tips: '成长健康' }));

    const res = await getGrowDiagnose('123', 5);
    expect(res.tips).toBe('成长健康');

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('dmp.advgateway.taobao.com/api/goods/analysis/grow/diagnose');
    expect(url).toContain('itemId=123');
    expect(url).toContain('benchmarkId=5');
  });

  it('getStrategyDiagnose 使用 POST + 默认参数', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ diagnose: '策略合理' }));

    await getStrategyDiagnose('123');

    const [url, opts] = mockFetch.mock.calls[1];
    expect(url).toContain('/api/dmp/strategy/diagnose');
    expect(opts.method).toBe('POST');

    const body = JSON.parse(opts.body);
    expect(body.deliverIds).toEqual([163]);
    expect(body.moduleId).toBe('20');
    expect(body.contextParams.itemId).toBe('123');
  });
});

describe('竞争分析 API', () => {
  function setupAuth() {
    mockFetch.mockResolvedValueOnce(dmpOk({ csrfId: 'c' }));
  }

  it('getCompeteSubjects 默认参数', async () => {
    setupAuth();
    // resolveEndDate 内部会调 getLatestDate（一次 fetch）
    mockFetch.mockResolvedValueOnce(dmpOk({ maxDate: '2026-04-14' }));
    // 然后才是竞品列表的 fetch
    mockFetch.mockResolvedValueOnce(
      dmpOk({ list: [{ itemId: 888, shopName: '竞品店' }] }),
    );

    const res = await getCompeteSubjects('123');
    expect(res.list[0].shopName).toBe('竞品店');

    // 第 3 个 fetch 调用 = compete_subjects（0=auth, 1=latestDate, 2=API）
    const url = mockFetch.mock.calls[2][0] as string;
    expect(url).toContain('/api_2/goods/view/compete/subject/list');
    expect(url).toContain('subjectType=1');
    expect(url).toContain('subjectId=123');
    expect(url).toContain('transferType=1');
    expect(url).toContain('period=30');
    expect(url).toContain('statusId=0');
  });

  it('getCompeteSubjects 自定义参数', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce(dmpOk({ list: [] }));

    await getCompeteSubjects('123', {
      transferType: 2,
      period: 7,
      endDate: '2026-04-10',
    });

    const url = mockFetch.mock.calls[1][0] as string;
    expect(url).toContain('transferType=2');
    expect(url).toContain('period=7');
    expect(url).toContain('endDate=2026-04-10');
  });

  it('getCompeteDiagnose 调用正确端点', async () => {
    setupAuth();
    // resolveEndDate（无缓存时会调 getLatestDate）
    mockFetch.mockResolvedValueOnce(dmpOk({ maxDate: '2026-04-14' }));
    mockFetch.mockResolvedValueOnce(
      dmpOk({ list: [{ name: '竞争力', desc: '偏弱' }] }),
    );

    const res = await getCompeteDiagnose('123', 5);
    expect(res.list?.[0].desc).toBe('偏弱');

    // 0=auth, 1=latestDate, 2=API
    const url = mockFetch.mock.calls[2][0] as string;
    expect(url).toContain('/api_2/goods/compete/diagnose');
    expect(url).toContain('period=30');
  });
});

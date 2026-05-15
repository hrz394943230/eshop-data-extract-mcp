import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock dependencies before importing the SUT
vi.mock('./api/client.js', () => ({
  fetchSummary: vi.fn(),
  fetchPlans: vi.fn(),
  checkAccess: vi.fn(),
  isAuthHttpError: (err: unknown) => err instanceof Error && /\bHTTP (401|403)\b/.test(err.message),
}));

vi.mock('../cookie/manager.js', () => ({
  getValidCookie: vi.fn().mockResolvedValue({
    platformId: 'wxt',
    accountId: 'store-A:1',
    cookieString: 'cookie=1',
    csrfId: 'csrf',
    tokens: {},
    cookies: [],
    updatedAt: new Date().toISOString(),
  }),
  refreshCookieViaCdp: vi.fn(),
}));

// Import after mocks
import { fetchSummary } from './api/client.js';
import { getValidCookie, refreshCookieViaCdp } from '../cookie/manager.js';
import { getOverview } from './overview.js';

const mockedFetchSummary = fetchSummary as unknown as ReturnType<typeof vi.fn>;
const mockedGetValidCookie = getValidCookie as unknown as ReturnType<typeof vi.fn>;
const mockedRefreshCookieViaCdp = refreshCookieViaCdp as unknown as ReturnType<typeof vi.fn>;

const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

beforeEach(() => {
  mockedFetchSummary.mockReset();
  mockedRefreshCookieViaCdp.mockReset();
  mockedGetValidCookie.mockClear();
});

describe('getOverview', () => {
  it('正常多场景返回，字段与 OverviewSceneData 对齐', async () => {
    mockedFetchSummary.mockImplementation(async (scene: string) => ({
      roi: 2.5,
      charge: 120.5,
      click: 88,
      alipayInshopAmt: 301.25,
      alipayInshopNum: 2,
      adPv: 3200,
      ctr: 0.0275,
      cvr: 0.023,
      ecpc: 1.37,
      cartInshopNum: 5,
    }));

    const res = await getOverview({
      scenes: ['onesite', 'search', 'display'],
      startDate: '2026-04-12',
    });

    expect(Object.keys(res.scenes)).toEqual(['onesite', 'search', 'display']);
    for (const key of ['onesite', 'search', 'display'] as const) {
      const s = res.scenes[key];
      expect(typeof s.scene_name).toBe('string');
      expect(s.spend).toBe(120.5);
      expect(s.roi).toBe(2.5);
      expect(s.gmv).toBe(301.25);
      expect(s.clicks).toBe(88);
      expect(s.impressions).toBe(3200);
      expect(s.ctr).toBe(0.0275);
      expect(s.cvr).toBe(0.023);
      expect(s.cpc).toBe(1.37);
      expect(s.cart_count).toBe(5);
      expect(s.order_count).toBe(2);
    }

    expect(res.meta.fetchedAt).toMatch(TS_RE);
    expect(res.meta.byScene.onesite.fetchedAt).toMatch(TS_RE);
    expect(res.meta.errors).toEqual([]);
    expect(res.meta.filters).toEqual({
      scenes: ['onesite', 'search', 'display'],
      startDate: '2026-04-12',
      endDate: '2026-04-12',
    });
    expect(res.meta.storeName).toBe('store-A');
    expect(res.meta.accountId).toBe('store-A:1');
    expect(mockedGetValidCookie).toHaveBeenCalledWith('wxt', { refresh: 'silent' });
  });

  it('/report/query 返回空 → 所有指标字段是 0，不从 plans 聚合', async () => {
    mockedFetchSummary.mockResolvedValue({});

    const res = await getOverview({ scenes: ['onesite'], startDate: '2026-04-12' });

    const s = res.scenes.onesite;
    expect(s.spend).toBe(0);
    expect(s.roi).toBe(0);
    expect(s.gmv).toBe(0);
    expect(s.clicks).toBe(0);
    expect(s.impressions).toBe(0);
    expect(s.ctr).toBe(0);
    expect(s.cvr).toBe(0);
    expect(s.cpc).toBe(0);
    expect(s.cart_count).toBe(0);
    expect(s.order_count).toBe(0);
  });

  it('部分失败 → meta.errors + 成功 scenes 保留', async () => {
    mockedFetchSummary.mockImplementation(async (scene: string) => {
      if (scene === 'search') throw new Error('API timeout');
      return {
        roi: 1.5,
        charge: 100,
        alipayInshopAmt: 150,
        click: 10,
      };
    });

    const res = await getOverview({
      scenes: ['onesite', 'search', 'display'],
      startDate: '2026-04-12',
    });

    expect(res.scenes.onesite).toBeDefined();
    expect(res.scenes.display).toBeDefined();
    expect(res.scenes.search).toBeUndefined();
    expect(res.meta.errors).toHaveLength(1);
    expect(res.meta.errors[0].scene).toBe('search');
    expect(res.meta.errors[0].error).toContain('API timeout');
  });

  it('全部失败 → throw NO_DATA', async () => {
    mockedFetchSummary.mockRejectedValue(new Error('boom'));

    await expect(
      getOverview({ scenes: ['onesite'], startDate: '2026-04-12' }),
    ).rejects.toThrow('NO_DATA');
  });

  it('startDate != endDate 的范围查询正确透传', async () => {
    mockedFetchSummary.mockResolvedValue({ charge: 10, alipayInshopAmt: 20 });

    const res = await getOverview({
      scenes: ['onesite'],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
    });

    expect(mockedFetchSummary).toHaveBeenCalledWith(
      'onesite',
      'cookie=1',
      'csrf',
      '2026-04-01',
      '2026-04-07',
    );
    expect(res.meta.filters.startDate).toBe('2026-04-01');
    expect(res.meta.filters.endDate).toBe('2026-04-07');
  });

  it('startDate > endDate 时 throw INVALID_DATE_RANGE', async () => {
    await expect(
      getOverview({ startDate: '2026-04-10', endDate: '2026-04-01' }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
  });

  it('endDate 省略时 fallback 为 startDate', async () => {
    mockedFetchSummary.mockResolvedValue({ charge: 1 });
    await getOverview({ scenes: ['onesite'], startDate: '2026-04-12' });
    expect(mockedFetchSummary).toHaveBeenCalledWith(
      'onesite',
      'cookie=1',
      'csrf',
      '2026-04-12',
      '2026-04-12',
    );
  });

  it('业务接口 403 时 silent refresh 后重试一次', async () => {
    mockedFetchSummary
      .mockRejectedValueOnce(new Error('HTTP 403 Forbidden'))
      .mockResolvedValueOnce({ charge: 10 });
    mockedRefreshCookieViaCdp.mockResolvedValue({
      platformId: 'wxt',
      accountId: 'store-A:1',
      cookieString: 'cookie=2',
      csrfId: 'csrf2',
      tokens: {},
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    const res = await getOverview({ scenes: ['onesite'], startDate: '2026-04-12' });

    expect(res.scenes.onesite.spend).toBe(10);
    expect(mockedRefreshCookieViaCdp).toHaveBeenCalledWith('wxt', {
      mode: 'silent',
      existingAccountId: 'store-A:1',
    });
    expect(mockedFetchSummary).toHaveBeenLastCalledWith(
      'onesite',
      'cookie=2',
      'csrf2',
      '2026-04-12',
      '2026-04-12',
    );
  });
});

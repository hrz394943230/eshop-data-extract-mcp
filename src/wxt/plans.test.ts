import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./api/client.js', () => ({
  fetchPlans: vi.fn(),
  fetchSummary: vi.fn(),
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

import { fetchPlans } from './api/client.js';
import { getValidCookie, refreshCookieViaCdp } from '../cookie/manager.js';
import { getPlans } from './plans.js';
import type { CampaignItem } from './api/types.js';

const mockedFetchPlans = fetchPlans as unknown as ReturnType<typeof vi.fn>;
const mockedGetValidCookie = getValidCookie as unknown as ReturnType<typeof vi.fn>;
const mockedRefreshCookieViaCdp = refreshCookieViaCdp as unknown as ReturnType<typeof vi.fn>;

const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function mkItem(id: number, name: string, overrides: Record<string, any> = {}): CampaignItem {
  const { itemId, ...metricOverrides } = overrides;
  return {
    campaignId: id,
    campaignName: name,
    adgroupList: [
      {
        material: {
          materialId: itemId ?? `item-${id}`,
        },
      },
    ],
    reportInfoList: [
      {
        charge: 120.5,
        roi: 2.3,
        alipayInshopAmt: 277.15,
        click: 88,
        adPv: 3200,
        ctr: 0.0275,
        cvr: 0.023,
        ecpc: 1.37,
        cartInshopNum: 5,
        alipayInshopNum: 2,
        ...metricOverrides,
      },
    ],
  };
}

beforeEach(() => {
  mockedFetchPlans.mockReset();
  mockedRefreshCookieViaCdp.mockReset();
  mockedGetValidCookie.mockClear();
});

describe('getPlans — 正常路径', () => {
  it('单场景返回 rows 含正确 scene 列', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [mkItem(1, '计划：商品A 计划组：人群1')],
      totalCount: 1,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
    });

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].scene).toBe('onesite');
    expect(res.rows[0].campaign_id).toBe('1');
    expect(res.rows[0].product).toBe('商品A');
    expect(res.rows[0].plan).toBe('商品A_人群1');
    expect(res.rows[0].group).toBe('人群1');
    expect(res.meta.byScene.onesite).toEqual({ totalCount: 1, fetchedCount: 1 });
    expect(mockedGetValidCookie).toHaveBeenCalledWith('wxt', { refresh: 'silent' });
  });

  it('多场景合并到一个 rows 数组，每行 scene 列正确', async () => {
    mockedFetchPlans.mockImplementation(async (scene: string) => ({
      items: [mkItem(1, `${scene}-plan`)],
      totalCount: 1,
    }));

    const res = await getPlans({
      scenes: ['onesite', 'search'],
      startDate: '2026-04-12',
    });

    expect(res.rows).toHaveLength(2);
    const sceneSet = new Set(res.rows.map((r) => r.scene));
    expect(sceneSet).toEqual(new Set(['onesite', 'search']));
  });

  it('数值字段类型正确（指标是 number, campaign_id 是 string）', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [mkItem(12345, '计划：X')],
      totalCount: 1,
    });

    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12' });
    const row = res.rows[0];
    expect(typeof row.campaign_id).toBe('string');
    expect(row.campaign_id).toBe('12345');
    expect(typeof row.spend).toBe('number');
    expect(typeof row.roi).toBe('number');
    expect(typeof row.gmv).toBe('number');
    expect(typeof row.ctr).toBe('number');
    expect(typeof row.cvr).toBe('number');
    expect(typeof row.cpc).toBe('number');
    expect(row.spend).toBe(120.5);
    expect(row.ctr).toBe(0.0275);
  });

  it('返回完整行数据（不做预览截断）', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: Array.from({ length: 10 }, (_, i) => mkItem(i + 1, `计划${i}`)),
      totalCount: 10,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
    });

    expect(res.rows).toHaveLength(10);
  });

  it('meta.fetchedAt 匹配 YYYY-MM-DD HH:mm:ss', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [mkItem(1, 'x')], totalCount: 1 });
    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12' });
    expect(res.meta.fetchedAt).toMatch(TS_RE);
  });

  it('itemIds 未传时返回所有 rows', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [
        mkItem(1, '计划：商品A', { itemId: 'item-a' }),
        mkItem(2, '计划：商品B', { itemId: 'item-b' }),
      ],
      totalCount: 2,
    });

    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12' });

    expect(res.rows.map((r) => r.item_id)).toEqual(['item-a', 'item-b']);
    expect(res.meta.filters.itemIds).toBeUndefined();
  });

  it('itemIds 为空数组时按未传处理', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [mkItem(1, '计划：商品A', { itemId: 'item-a' })],
      totalCount: 1,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      itemIds: [],
    });

    expect(res.rows).toHaveLength(1);
    expect(res.meta.filters.itemIds).toBeUndefined();
  });

  it('按 itemIds 精确过滤，不把商品过滤下推给 fetchPlans', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [
        mkItem(1, '计划：商品A', { itemId: 'item-a' }),
        mkItem(2, '计划：商品B', { itemId: 'item-b' }),
        mkItem(3, '计划：商品C', { itemId: 'item-c' }),
      ],
      totalCount: 3,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      itemIds: ['item-a', 'item-c'],
    });

    expect(res.rows.map((r) => r.item_id)).toEqual(['item-a', 'item-c']);
    expect(res.meta.filters.itemIds).toEqual(['item-a', 'item-c']);
    expect(res.meta.byScene.onesite).toEqual({ totalCount: 3, fetchedCount: 2 });
    expect(mockedFetchPlans).toHaveBeenCalledWith(
      'onesite',
      'cookie=1',
      'csrf',
      '2026-04-12',
      '2026-04-12',
      ['start'],
    );
  });

  it('多场景分别按 itemIds 过滤后合并返回', async () => {
    mockedFetchPlans.mockImplementation(async (scene: string) => ({
      items: [
        mkItem(1, `${scene}-A`, { itemId: 'item-a' }),
        mkItem(2, `${scene}-B`, { itemId: 'item-b' }),
      ],
      totalCount: 2,
    }));

    const res = await getPlans({
      scenes: ['onesite', 'search'],
      startDate: '2026-04-12',
      itemIds: ['item-b'],
    });

    expect(res.rows).toHaveLength(2);
    expect(res.rows.every((r) => r.item_id === 'item-b')).toBe(true);
    expect(new Set(res.rows.map((r) => r.scene))).toEqual(new Set(['onesite', 'search']));
    expect(res.meta.byScene.onesite).toEqual({ totalCount: 2, fetchedCount: 1 });
    expect(res.meta.byScene.search).toEqual({ totalCount: 2, fetchedCount: 1 });
  });

  it('itemIds 无命中时返回空 rows 但不报错', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [mkItem(1, '计划：商品A', { itemId: 'item-a' })],
      totalCount: 1,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      itemIds: ['missing-item'],
    });

    expect(res.rows).toEqual([]);
    expect(res.meta.byScene.onesite).toEqual({ totalCount: 1, fetchedCount: 0 });
  });
});

describe('getPlans — 日期处理', () => {
  it('endDate 省略时等于 startDate', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [], totalCount: 0 });
    await getPlans({ scenes: ['onesite'], startDate: '2026-04-12' });
    expect(mockedFetchPlans).toHaveBeenCalledWith(
      'onesite',
      'cookie=1',
      'csrf',
      '2026-04-12',
      '2026-04-12',
      ['start'],
    );
  });

  it('startDate + endDate 都省略时取今天', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [], totalCount: 0 });
    await getPlans({ scenes: ['onesite'] });
    const call = mockedFetchPlans.mock.calls[0];
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    expect(call[3]).toBe(todayStr);
    expect(call[4]).toBe(todayStr);
  });

  it('startDate != endDate 跨日查询正确透传', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [], totalCount: 0 });
    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
    });
    expect(mockedFetchPlans).toHaveBeenCalledWith(
      'onesite',
      'cookie=1',
      'csrf',
      '2026-04-01',
      '2026-04-07',
      ['start'],
    );
    expect(res.meta.filters.startDate).toBe('2026-04-01');
    expect(res.meta.filters.endDate).toBe('2026-04-07');
  });

  it('startDate > endDate 时 throw INVALID_DATE_RANGE', async () => {
    await expect(
      getPlans({ startDate: '2026-04-10', endDate: '2026-04-01' }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
  });
});

describe('getPlans — 错误处理', () => {
  it('部分场景失败 → errors 记录 + 成功场景 rows 保留', async () => {
    mockedFetchPlans.mockImplementation(async (scene: string) => {
      if (scene === 'search') throw new Error('search boom');
      return { items: [mkItem(1, `${scene}-x`)], totalCount: 1 };
    });

    const res = await getPlans({
      scenes: ['onesite', 'search', 'display'],
      startDate: '2026-04-12',
    });

    expect(res.rows).toHaveLength(2);
    expect(res.rows.every((r) => r.scene !== 'search')).toBe(true);
    expect(res.meta.errors).toHaveLength(1);
    expect(res.meta.errors[0].scene).toBe('search');
    expect(res.meta.errors[0].error).toContain('search boom');
  });

  it('全部场景失败 → throw NO_DATA', async () => {
    mockedFetchPlans.mockRejectedValue(new Error('boom'));
    await expect(
      getPlans({ scenes: ['onesite'], startDate: '2026-04-12' }),
    ).rejects.toThrow('NO_DATA');
  });

  it('业务接口 403 时 silent refresh 后重试一次', async () => {
    mockedFetchPlans
      .mockRejectedValueOnce(new Error('HTTP 403 Forbidden'))
      .mockResolvedValueOnce({
        items: [mkItem(9, 'refreshed-plan')],
        totalCount: 1,
      });
    mockedRefreshCookieViaCdp.mockResolvedValue({
      platformId: 'wxt',
      accountId: 'store-A:1',
      cookieString: 'cookie=2',
      csrfId: 'csrf2',
      tokens: {},
      cookies: [],
      updatedAt: new Date().toISOString(),
    });

    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12' });

    expect(res.rows).toHaveLength(1);
    expect(mockedRefreshCookieViaCdp).toHaveBeenCalledWith('wxt', {
      mode: 'silent',
      existingAccountId: 'store-A:1',
    });
    expect(mockedFetchPlans).toHaveBeenLastCalledWith(
      'onesite',
      'cookie=2',
      'csrf2',
      '2026-04-12',
      '2026-04-12',
      ['start'],
    );
  });
});

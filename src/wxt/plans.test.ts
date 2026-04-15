import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

vi.mock('./api/client.js', () => ({
  fetchPlans: vi.fn(),
  fetchSummary: vi.fn(),
  checkAccess: vi.fn(),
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
}));

import { fetchPlans } from './api/client.js';
import { getPlans } from './plans.js';
import type { CampaignItem } from './api/types.js';

const mockedFetchPlans = fetchPlans as unknown as ReturnType<typeof vi.fn>;

const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function mkItem(id: number, name: string, overrides: Record<string, any> = {}): CampaignItem {
  return {
    campaignId: id,
    campaignName: name,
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
        ...overrides,
      },
    ],
  };
}

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-plans-test-'));
  mockedFetchPlans.mockReset();
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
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
      save_file_dir: tmpDir,
    });

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].scene).toBe('onesite');
    expect(res.rows[0].campaign_id).toBe('1');
    expect(res.rows[0].product).toBe('商品A');
    expect(res.rows[0].plan).toBe('商品A_人群1');
    expect(res.rows[0].group).toBe('人群1');
    expect(res.meta.byScene.onesite).toEqual({ totalCount: 1, fetchedCount: 1 });
  });

  it('多场景合并到一个 rows 数组，每行 scene 列正确', async () => {
    mockedFetchPlans.mockImplementation(async (scene: string) => ({
      items: [mkItem(1, `${scene}-plan`)],
      totalCount: 1,
    }));

    const res = await getPlans({
      scenes: ['onesite', 'search'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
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

    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12', save_file_dir: tmpDir });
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

  it('meta.fetchedAt 匹配 YYYY-MM-DD HH:mm:ss', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [mkItem(1, 'x')], totalCount: 1 });
    const res = await getPlans({ scenes: ['onesite'], startDate: '2026-04-12', save_file_dir: tmpDir });
    expect(res.meta.fetchedAt).toMatch(TS_RE);
  });
});

describe('getPlans — 日期处理', () => {
  it('endDate 省略时等于 startDate', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [], totalCount: 0 });
    await getPlans({ scenes: ['onesite'], startDate: '2026-04-12', save_file_dir: tmpDir });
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
    await getPlans({ scenes: ['onesite'], save_file_dir: tmpDir });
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
      save_file_dir: tmpDir,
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

describe('getPlans — 自动落盘', () => {
  it('非绝对路径 throw INVALID_PATH', async () => {
    await expect(
      getPlans({
        scenes: ['onesite'],
        startDate: '2026-04-12',
        save_file_dir: 'relative/dir',
      }),
    ).rejects.toThrow('INVALID_PATH');
  });

  it('每次调用自动写文件 → savedTo 存在 + 文件可读', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: Array.from({ length: 10 }, (_, i) => mkItem(i + 1, `计划${i}`)),
      totalCount: 10,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
    });

    expect(res.meta.savedTo).toBeTruthy();
    expect(res.meta.savedTo!.startsWith(tmpDir)).toBe(true);
    expect(res.meta.savedTo!.endsWith('.json')).toBe(true);

    const content = await fs.readFile(res.meta.savedTo!, 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed.rows).toHaveLength(10);
    expect(parsed.meta.storeName).toBe('store-A');
  });

  it('文件名包含店铺名和日期', async () => {
    mockedFetchPlans.mockResolvedValue({ items: [mkItem(1, 'x')], totalCount: 1 });
    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
    });

    const fileName = path.basename(res.meta.savedTo!);
    expect(fileName).toMatch(/^store-A_20260412_\d{6}\.json$/);
  });
});

describe('getPlans — 预览策略', () => {
  it('总行数 <= 5 → 全量返回，previewOnly=false', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: [mkItem(1, 'x'), mkItem(2, 'y')],
      totalCount: 2,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
    });

    expect(res.rows).toHaveLength(2);
    expect(res.meta.previewOnly).toBe(false);
  });

  it('总行数 > 5 → 预览 5 条 + previewOnly=true', async () => {
    mockedFetchPlans.mockResolvedValue({
      items: Array.from({ length: 10 }, (_, i) => mkItem(i + 1, `计划${i}`)),
      totalCount: 10,
    });

    const res = await getPlans({
      scenes: ['onesite'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
    });

    expect(res.rows).toHaveLength(5);
    expect(res.meta.previewOnly).toBe(true);
  });

  it('多场景时预览按场景轮询分配', async () => {
    mockedFetchPlans.mockImplementation(async (scene: string) => ({
      items: Array.from({ length: 4 }, (_, i) => mkItem(i + 1, `${scene}-${i}`)),
      totalCount: 4,
    }));

    const res = await getPlans({
      scenes: ['onesite', 'search', 'display'],
      startDate: '2026-04-12',
      save_file_dir: tmpDir,
    });

    // 8 条总数 > 5，预览 5 条，三个场景轮询: onesite, search, display, onesite, search
    expect(res.rows).toHaveLength(5);
    const sceneOrder = res.rows.map((r) => r.scene);
    expect(sceneOrder[0]).toBe('onesite');
    expect(sceneOrder[1]).toBe('search');
    expect(sceneOrder[2]).toBe('display');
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
      save_file_dir: tmpDir,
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
});

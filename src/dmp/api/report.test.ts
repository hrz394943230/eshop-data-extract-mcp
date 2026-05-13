import { describe, it, expect, beforeEach, vi } from 'vitest';

// ─── Mock 依赖 ───

vi.mock('../../cookie/manager.js', () => ({
  getValidCookie: vi.fn().mockResolvedValue({
    platformId: 'dmp',
    accountId: 'test-shop',
    cookieString: 'cookie=abc',
    csrfId: 'xsrf',
    tokens: { tbToken: 'tbk' },
    cookies: [],
    updatedAt: new Date().toISOString(),
  }),
}));

// Mock CDP 代理 — 强制走 apiPost fallback（单元测试不依赖真实 Chrome）
vi.mock('./cdp-proxy.js', () => ({
  isCdpReportProxyAvailable: vi.fn().mockResolvedValue(false),
  cdpPost: vi.fn(),
}));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// 为 report 的 apiPost 提供 ensureAuth
function setupAuth() {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: () => Promise.resolve({ data: { csrfId: 'test-csrf' }, info: { ok: true } }),
  });
}

import {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
} from './report.js';

import { resetCsrfCache } from './client.js';

beforeEach(() => {
  mockFetch.mockReset();
  resetCsrfCache();
});

// ═══════════════════════════════════════════════════════
// queryKeyMetricsCompare (ds=156, INDEX_CARD)
// ═══════════════════════════════════════════════════════

describe('queryKeyMetricsCompare', () => {
  it('解析 INDEX_CARD 响应 → my + comp 英文字段名 + 数值解析', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          data: {
            INDEX_CARD: {
              fields: [
                { id: 6813, name: 'IPV' },
                { id: 6896, name: '支付转化率' },
                { id: 6897, name: '加购率' },
              ],
              values: [
                { value: '5000', c_value: '3000-8000' },
                { value: '0.025', c_value: '2%-3%' },
                { value: '0.051', c_value: '4%-6%' },
              ],
            },
          },
          info: { ok: true },
        }),
    });

    const res = await queryKeyMetricsCompare('111', '222', '2026-04-01', '2026-04-07');

    expect(res).not.toBeNull();
    expect(res!.my.ipv).toBe(5000);
    expect(res!.my.pay_cvr).toBe(0.025);
    expect(res!.comp.ipv).toBe('3000-8000');
    expect(res!.comp.cart_rate).toBe('4%-6%');
  });

  it('API body 包含正确的 datasetId 和 filterCondition', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { INDEX_CARD: { fields: [], values: [] } }, info: { ok: true } }),
    });

    await queryKeyMetricsCompare('111', '222', '2026-04-01', '2026-04-07');

    // 第二个 fetch 调用 = report query
    const [url, opts] = mockFetch.mock.calls[1];
    expect(url).toContain('/dataplatform/dataset/report/query.json');
    expect(opts.method).toBe('POST');

    const body = JSON.parse(opts.body);
    expect(body.datasetId).toBe(156);
    expect(body.type).toBe('INDEX_CARD');

    // filterCondition 包含本品 ID
    const filter = JSON.parse(body.filterCondition);
    expect(filter[1].values).toEqual(['111']);

    // filterCompareCondition 包含竞品 ID
    const compare = JSON.parse(body.filterCompareCondition);
    expect(compare[1].values).toEqual(['222']);
  });

  it('返回无 INDEX_CARD → null', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: {}, info: { ok: true } }),
    });

    const res = await queryKeyMetricsCompare('111', '222', '2026-04-01', '2026-04-07');
    expect(res).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════
// queryPromoSceneCompare (ds=160, TABLE)
// ═══════════════════════════════════════════════════════

describe('queryPromoSceneCompare', () => {
  it('解析 TABLE 响应 → colNames 英文 + rowNames + data', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          data: {
            TABLE: {
              columns: [
                { cells: [{ field: { id: 6911, name: '展现量' } }] },
                { cells: [{ field: { id: 6985, name: '点击量' } }] },
              ],
              rows: [
                { cells: [{ value: '关键词推广' }] },
                { cells: [{ value: '全站推广' }] },
              ],
              values: [
                [
                  { value: '5000', c_value: '3000-8000' },
                  { value: '200', c_value: '100-300' },
                ],
                [
                  { value: '8000', c_value: '5000-12000' },
                  { value: '400', c_value: '200-600' },
                ],
              ],
            },
          },
          info: { ok: true },
        }),
    });

    const res = await queryPromoSceneCompare('111', '222', '2026-04-01', '2026-04-07');

    expect(res).not.toBeNull();
    expect(res!.colNames).toEqual(['impressions', 'clicks']);
    expect(res!.rowNames).toEqual(['关键词推广', '全站推广']);
    expect(res!.data).toHaveLength(2);
    expect(res!.data[0]._row).toBe('关键词推广');
    expect(res!.data[0].impressions).toBe(5000);
    expect(res!.data[0].impressions_comp).toBe('3000-8000');
    expect(res!.data[1]._row).toBe('全站推广');
  });

  it('ds=160 filter/compare 方向正确（filter=竞品, compare=本品）', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({ data: { TABLE: { columns: [], rows: [], values: [] } }, info: { ok: true } }),
    });

    await queryPromoSceneCompare('MY_ID', 'COMP_ID', '2026-04-01', '2026-04-07');

    const body = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(body.datasetId).toBe(160);

    // filter = 竞品
    const filter = JSON.parse(body.filterCondition);
    expect(filter[0].values).toEqual(['COMP_ID']);

    // compare = 本品
    const compare = JSON.parse(body.filterCompareCondition);
    expect(compare[0].values).toEqual(['MY_ID']);
  });

  it('返回无 TABLE → null', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: {}, info: { ok: true } }),
    });

    const res = await queryPromoSceneCompare('111', '222', '2026-04-01', '2026-04-07');
    expect(res).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════
// queryCrowdCompare (ds=175, TABLE)
// ═══════════════════════════════════════════════════════

describe('queryCrowdCompare', () => {
  it('解析人群对比数据', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          data: {
            TABLE: {
              columns: [
                { cells: [{ field: { id: 7469, name: '人群数' } }] },
                { cells: [{ field: { id: 7468, name: '成交笔数' } }] },
              ],
              rows: [
                { cells: [{ value: '宝贝新客且店铺老客' }] },
                { cells: [{ value: '类目新客' }] },
              ],
              values: [
                [
                  { value: '1200', c_value: '800-1500' },
                  { value: '30', c_value: '20-40' },
                ],
                [
                  { value: '3000', c_value: '2000-5000' },
                  { value: '10', c_value: '5-15' },
                ],
              ],
            },
          },
          info: { ok: true },
        }),
    });

    const res = await queryCrowdCompare('111', '222', '2026-04-01', '2026-04-07');

    expect(res).not.toBeNull();
    expect(res!.data[0]._row).toBe('宝贝新客且店铺老客');
    expect(res!.data[0].crowd_size).toBe(1200);
    expect(res!.data[0].crowd_size_comp).toBe('800-1500');
    expect(res!.data[1]._row).toBe('类目新客');
  });

  it('ds=175 filter/compare 方向正确（filter=本品, compare=竞品）', async () => {
    setupAuth();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({ data: { TABLE: { columns: [], rows: [], values: [] } }, info: { ok: true } }),
    });

    await queryCrowdCompare('MY_ID', 'COMP_ID', '2026-04-01', '2026-04-07');

    const body = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(body.datasetId).toBe(175);

    // filter = 本品
    const filter = JSON.parse(body.filterCondition);
    expect(filter[0].values).toEqual(['MY_ID']);

    // compare = 竞品
    const compare = JSON.parse(body.filterCompareCondition);
    expect(compare[0].values).toEqual(['COMP_ID']);
  });
});

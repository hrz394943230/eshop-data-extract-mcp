import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockReport = vi.hoisted(() => vi.fn());
vi.mock('./cdp-proxy.js', () => ({ cdpDmpPost: mockReport }));

function replyToReport(response: { ok: boolean; json(): Promise<{ data: unknown }> }) {
  mockReport.mockResolvedValueOnce(response.json().then(reply => reply.data));
}

import {
  queryKeyMetricsCompare,
  queryPromoSceneCompare,
  queryCrowdCompare,
} from './report.js';

beforeEach(() => {
  mockReport.mockReset();
});

// ═══════════════════════════════════════════════════════
// queryKeyMetricsCompare (ds=156, INDEX_CARD)
// ═══════════════════════════════════════════════════════

describe('queryKeyMetricsCompare', () => {
  it('解析 INDEX_CARD 响应 → my + comp 英文字段名 + 数值解析', async () => {
    replyToReport({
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
    replyToReport({
      ok: true,
      json: () => Promise.resolve({ data: { INDEX_CARD: { fields: [], values: [] } }, info: { ok: true } }),
    });

    await queryKeyMetricsCompare('111', '222', '2026-04-01', '2026-04-07');

    const [base, path, body] = mockReport.mock.calls[0];
    expect(base).toBe('https://dmp.advgateway.taobao.com');
    expect(path).toBe('/dataplatform/dataset/report/query.json');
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
    replyToReport({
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
    replyToReport({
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
    replyToReport({
      ok: true,
      json: () =>
        Promise.resolve({ data: { TABLE: { columns: [], rows: [], values: [] } }, info: { ok: true } }),
    });

    await queryPromoSceneCompare('MY_ID', 'COMP_ID', '2026-04-01', '2026-04-07');

    const body = mockReport.mock.calls[0][2];
    expect(body.datasetId).toBe(160);

    // filter = 竞品
    const filter = JSON.parse(body.filterCondition);
    expect(filter[0].values).toEqual(['COMP_ID']);

    // compare = 本品
    const compare = JSON.parse(body.filterCompareCondition);
    expect(compare[0].values).toEqual(['MY_ID']);
  });

  it.each([
    { ownCpc: '3', ownSpend: 60, ownDaily: 30 },
    { ownCpc: '1–2', ownSpend: null, ownDaily: null },
    { ownCpc: undefined, ownSpend: null, ownDaily: null },
  ])('按 DS160 主体方向估算花费并保留缺值和真实零转化率（$ownCpc）', async ({ ownCpc, ownSpend, ownDaily }) => {
    replyToReport({ ok: true, json: async () => ({ data: { TABLE: {
      columns: [{ cells: [{ field: { id: 6985, name: '点击量' } }] }, { cells: [{ field: { id: 6909, name: '点击单价' } }] }],
      rows: [{ cells: [{ value: '推广渠道' }] }],
      values: [[{ value: '10', c_value: '20' }, { value: '2', c_value: ownCpc }]],
    } }, info: { ok: true } }) });
    replyToReport({ ok: true, json: async () => ({ data: { INDEX_CARD: {
      fields: [{ id: 6896, name: '支付转化率' }], values: [{ value: '0', c_value: '12.5%' }],
    } }, info: { ok: true } }) });

    expect(await queryPromoSceneCompare('111', '222', '2026-04-01', '2026-04-02')).toMatchObject({
      data: [{ clicks: 10, clicks_comp: 20 }], spend: { my: ownSpend, comp: 20 },
      avg_daily_spend: { my: ownDaily, comp: 10 }, stat_days: 2, cvr: { my: 0, comp: 12.5 },
    });
  });

  it('返回无 TABLE → null', async () => {
    replyToReport({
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
    replyToReport({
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
    replyToReport({
      ok: true,
      json: () =>
        Promise.resolve({ data: { TABLE: { columns: [], rows: [], values: [] } }, info: { ok: true } }),
    });

    await queryCrowdCompare('MY_ID', 'COMP_ID', '2026-04-01', '2026-04-07');

    const body = mockReport.mock.calls[0][2];
    expect(body.datasetId).toBe(175);

    // filter = 本品
    const filter = JSON.parse(body.filterCondition);
    expect(filter[0].values).toEqual(['MY_ID']);

    // compare = 竞品
    const compare = JSON.parse(body.filterCompareCondition);
    expect(compare[0].values).toEqual(['COMP_ID']);
  });
});

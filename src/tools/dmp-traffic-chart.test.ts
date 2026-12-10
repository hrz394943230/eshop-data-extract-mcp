import { expect, it, vi } from 'vitest';

vi.mock('../dmp/index.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../dmp/index.js')>();
  return {
    ...actual,
    getDmpReportIdentity: () => ({ tabId: 'tab', accountId: 'seller', storeId: '346544594' }),
    getVerifiedInsightItemInfo: async () => ({ id: 692158916380 }),
    getInsightTrafficSeries: async (_itemId: string, view: 'indicators' | 'trend') => view === 'indicators'
      ? {
        channelMode: 1,
        report: [
          { key: 'freeIpv', name: '免费', valueType: 0 },
          { key: 'paidIpv', name: '付费', valueType: 0 },
        ],
      }
      : {
        channelMode: 1,
        report: { list: [{ date: '20261208', freeIpv: 952, paidIpv: 0 }] },
      },
  };
});

it('normalizes camelCase traffic metric keys before emitting structured output', async () => {
  const { dmpInsightTrafficChartTool, dmpTrafficChartOutputSchema, normalizeTrafficMetricKey } = await import('./dmp-insight-raw.js');

  expect(normalizeTrafficMetricKey('freeIpv')).toBe('free_ipv');
  expect(normalizeTrafficMetricKey('paidIpv')).toBe('paid_ipv');

  const result = await dmpInsightTrafficChartTool({ item_id: '692158916380' });
  expect(result).toMatchObject({
    metrics: [
      { key: 'free_ipv', name: '免费', display_format: 'number' },
      { key: 'paid_ipv', name: '付费', display_format: 'number' },
    ],
    points: [{ date: '20261208', values: { free_ipv: 952, paid_ipv: 0 } }],
  });
  expect(dmpTrafficChartOutputSchema.safeParse(result).success).toBe(true);
});

import { expect, it, vi } from 'vitest';

const report = {
  empty: false, leaf: false, operator: 4,
  selectTagOptionSet: [{
    empty: false, leaf: false, operator: 2,
    selectTagOptionSet: [{
      empty: true, leaf: true, operator: 1, selectTagOptionSet: [],
      selects: [{ key: '221813_166819', names: '692158916380', tagId: 221813, optionGroupId: 166819, values: '692158916380' }],
      accessToken: 'must-not-leak',
    }],
  }],
};

vi.mock('../dmp/index.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../dmp/index.js')>();
  return {
    ...actual,
    getDmpReportIdentity: () => ({ tabId: 'tab', accountId: 'seller', storeId: '346544594' }),
    getInsightAudienceReport: async () => ({ date: '20260707', period: 1, report: { selectTagOptionSet: report } }),
  };
});

it('keeps the live crowd selection tree instead of collapsing each node to an empty object', async () => {
  const { dmpInsightAudienceReportTool } = await import('./dmp-insight-raw.js');
  const result = await dmpInsightAudienceReportTool({ item_id: '692158916380', view: 'detail_view' });
  const selection = (result.report as { selectTagOptionSet: typeof report }).selectTagOptionSet;
  expect(selection.selectTagOptionSet[0].selectTagOptionSet[0].selects[0].names).toBe('692158916380');
  expect(selection.selectTagOptionSet[0].selectTagOptionSet[0]).not.toHaveProperty('accessToken');
  expect(result.date).toEqual({ latestDate: '2026-07-07' });
});

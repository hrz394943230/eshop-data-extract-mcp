import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockPage = vi.hoisted(() => vi.fn());
vi.mock('./cdp-session.js', () => ({ fetchDmpPage: mockPage, withDmpReportPage: vi.fn() }));

import { getLeafAudienceTags } from './leaf-audience.js';

beforeEach(() => mockPage.mockReset());

it('omits crowdId for a live nested crowd definition that has no id', async () => {
  mockPage.mockResolvedValueOnce([{ id: 213510, tagName: '城市等级' }]);
  await expect(getLeafAudienceTags({ empty: false, operator: 4, selectTagOptionSet: [{ empty: true }] }))
    .resolves.toEqual([{ id: 213510, tagName: '城市等级' }]);
  expect(mockPage).toHaveBeenCalledWith(expect.objectContaining({
    path: '/api_2/analysis/insight/tag/list', body: { tagGroupIds: ['6851'] },
  }));
});

it('keeps crowdId when a stored crowd exposes it', async () => {
  mockPage.mockResolvedValueOnce(null);
  await getLeafAudienceTags({ selectTagOptionSet: [{ id: 'fixture-audience' }] });
  expect(mockPage).toHaveBeenCalledWith(expect.objectContaining({
    body: { tagGroupIds: ['6851'], crowdId: 'fixture-audience' },
  }));
});

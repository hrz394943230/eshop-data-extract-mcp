import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ summary: vi.fn(), page: vi.fn() }));
vi.mock('./wxt-reports.js', async importOriginal => ({ ...(await importOriginal<typeof import('./wxt-reports.js')>()), wxtGetSceneSummaryTool: mocks.summary, wxtListCampaignPageTool: mocks.page }));
import { wxtCampaignsInput, wxtCampaignsTool, wxtSummaryInput, wxtSummaryOutput, wxtSummaryTool } from './wxt-unified.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { dmpInsightTrafficAnalysisSchema, dmpInsightCrowdAnalysisSchema, dmpInsightKeywordAnalysisSchema, dmpInsightKeywordReportPageSchema, dmpInsightAssetFlowAnalysisSchema } from './dmp-insight-raw.js';
import { z } from 'zod';
const identity = { account_id: 'a', member_id: 'm', start_date: '2026-11-01', end_date: '2026-11-01', attribution_window_days: 15, attribution_model: 'click' };
beforeEach(() => vi.clearAllMocks());
describe('semantic tool convergence', () => {
  it('returns both accounting modes without converting missing metrics to zero and preserves permission per scene', async () => {
    mocks.summary.mockImplementation(async args => {
      if (args.scene === 'display') throw new CdpPageError('PERMISSION_DENIED');
      return { ...identity, ...args, scene_name: '全站', status: 'empty', metrics: null };
    });
    const result = await wxtSummaryTool(wxtSummaryInput.parse({ scenes: ['onesite', 'display'], mode: 'both' }));
    expect(result.scenes[0].reports).toEqual([{ mode: 'realtime', status: 'empty', metrics: null }, { mode: 'settled', status: 'empty', metrics: null }]);
    expect(result.scenes[1].reports.every(r => r.status === 'permission_denied')).toBe(true);
    expect(wxtSummaryOutput.parse(result)).toEqual(result);
    expect(mocks.summary.mock.calls[1][0].startDate).toBe('2026-11-01');
  });
  it('pins browser-local date and account even when the first scene is denied', async () => {
    mocks.summary.mockImplementation(async (args, onScope) => {
      onScope(identity);
      if (args.scene === 'onesite') throw new CdpPageError('PERMISSION_DENIED');
      return { ...identity, ...args, status: 'empty', metrics: null };
    });
    const result = await wxtSummaryTool(wxtSummaryInput.parse({ scenes: ['onesite','search'] }));
    expect(mocks.summary.mock.calls[1][0]).toMatchObject({ startDate: identity.start_date, endDate: identity.end_date });
    expect(result.scenes[0].reports).toEqual([{ mode: 'realtime', status: 'permission_denied', code: 'PERMISSION_DENIED' }]);
  });
  it('fails closed if the account changes between requests', async () => {
    mocks.summary.mockResolvedValueOnce({ ...identity, scene: 'onesite', mode: 'realtime', status: 'empty', metrics: null });
    mocks.summary.mockResolvedValueOnce({ ...identity, account_id: 'other', scene: 'search', mode: 'realtime', status: 'empty', metrics: null });
    await expect(wxtSummaryTool(wxtSummaryInput.parse({ scenes: ['onesite','search'] }))).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
  });
  it('bounds per-scene reads, preserves nested units and advances unfiltered cursors', async () => {
    mocks.page.mockImplementation(async args => ({ ...identity, scene: args.scene, mode: 'settled', statuses: [], total_count: 100, next_offset: args.offset + 50,
      rows: [{ campaign_id: String(args.offset + 1), item_id: '10', adgroups: [{ id: '20' }] }, { campaign_id: String(args.offset + 2), item_id: '11', adgroups: [] }] }));
    const result = await wxtCampaignsTool(wxtCampaignsInput.parse({ scenes: ['onesite','search'], item_ids: ['10'], statusList: [], max_pages: 2 }));
    expect(mocks.page).toHaveBeenCalledTimes(4);
    expect(result.next_offsets).toEqual({ onesite: 100, search: 100 });
    expect(result.groups[0].rows).toEqual([{ campaign_id: '1', item_id: '10', adgroups: [{ id: '20' }] }, { campaign_id: '51', item_id: '10', adgroups: [{ id: '20' }] }]);
    expect(mocks.page.mock.calls[1][0]).toMatchObject({ expected_identity: { account_id: 'a', member_id: 'm' }, expected_mode: 'settled', offset: 50, statusList: [] });
    expect(wxtCampaignsInput.safeParse({ offsets: { search: 50 }, scenes: ['search'] }).success).toBe(false);
  });

  it('pins pagination context before a first-scene permission failure', async () => {
    mocks.page.mockImplementation(async (args, onScope) => {
      onScope({ ...identity, mode: 'settled' });
      if (args.scene === 'onesite') throw new CdpPageError('PERMISSION_DENIED');
      return { ...identity, scene: args.scene, mode: 'settled', statuses: [], total_count: 0, next_offset: null, rows: [] };
    });
    await wxtCampaignsTool(wxtCampaignsInput.parse({ scenes: ['onesite','search'] }));
    expect(mocks.page.mock.calls[1][0]).toMatchObject({ startDate: identity.start_date, endDate: identity.end_date,
      expected_identity: { account_id: 'a', member_id: 'm' }, expected_mode: 'settled' });
  });
  it('rejects inconsistent totals and repeated campaign IDs within a bounded batch', async () => {
    for (const changedTotal of [true, false]) {
      mocks.page.mockImplementation(async args => ({ ...identity, scene: args.scene, mode: 'settled', statuses: [],
        total_count: args.offset && changedTotal ? 101 : 100, next_offset: args.offset + 40,
        rows: [{ campaign_id: 'same', item_id: '10', adgroups: [] }] }));
      await expect(wxtCampaignsTool(wxtCampaignsInput.parse({ max_pages: 2 }))).rejects.toMatchObject({ code: 'PAGE_READ_FAILED' });
    }
  });
  it('keeps per-scene failed cursors and does not restart completed scenes', async () => {
    mocks.page.mockImplementation(async args => {
      if (args.scene === 'display') throw new CdpPageError('PERMISSION_DENIED');
      return { ...identity, scene: args.scene, mode: 'settled', statuses: [], total_count: 0, next_offset: null, rows: [] };
    });
    const result = await wxtCampaignsTool(wxtCampaignsInput.parse({ scenes: ['onesite','search','display'], offsets: { onesite: null, search: 50, display: 0 }, startDate: identity.start_date, endDate: identity.end_date, expected_identity: { account_id: 'a', member_id: 'm' }, expected_mode: 'settled' }));
    expect(mocks.page).toHaveBeenCalledTimes(2);
    expect(result.next_offsets).toEqual({ onesite: null, search: null, display: 0 });
    expect(result.groups[2]).toMatchObject({ status: 'permission_denied', code: 'PERMISSION_DENIED', pages_read: 0 });
  });
  it('rejects filters which cannot affect platform requests', () => {
    expect(wxtSummaryInput.safeParse({ scene: 'onesite' }).success).toBe(false);
    expect(wxtCampaignsInput.safeParse({ scene: 'onesite', offset: 0 }).success).toBe(false);
    expect(wxtCampaignsInput.safeParse({ itemIds: ['123'] }).success).toBe(false);
    for (const [schema, input] of [
      [dmpInsightTrafficAnalysisSchema, { item_id: '123', start_date: '2026-11-01' }],
      [dmpInsightCrowdAnalysisSchema, { item_id: '123', benchmark_id: 1 }],
      [dmpInsightKeywordAnalysisSchema, { item_id: '123', scene_id: '371' }],
      [dmpInsightKeywordReportPageSchema, { item_id: '123', kind: 'delivered_items' }],
      [dmpInsightAssetFlowAnalysisSchema, { item_id: '123', start_date: '2026-11-01' }],
    ] as const) expect(z.strictObject(schema).safeParse(input).success).toBe(false);
    expect(z.strictObject(dmpInsightCrowdAnalysisSchema).parse({ item_id: '123' }).period).toBe(30);
  });
});

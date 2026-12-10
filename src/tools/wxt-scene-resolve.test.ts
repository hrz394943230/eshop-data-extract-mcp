import { expect, it, vi } from 'vitest';
import type { WxtReportPost } from '../wxt/api/client.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

function postReturning(byBizCode: Record<string, unknown>): WxtReportPost {
  return vi.fn(async (_operation: string, bizCode: string) => ({ data: byBizCode[bizCode] ?? null })) as unknown as WxtReportPost;
}

it('returns the scene whose campaignDetail matches the campaign id', async () => {
  const post = postReturning({ onebpDisplay: { campaignId: '85670315434' } });
  await expect(inferWxtCampaignScene(post, '85670315434')).resolves.toBe('display');
});

it('ignores a campaignDetail response for another campaign', async () => {
  const post = postReturning({ onebpSite: { campaignId: '99999999999' }, onebpSearch: { campaignId: '85770866171' } });
  await expect(inferWxtCampaignScene(post, '85770866171')).resolves.toBe('search');
});

it('reports PAGE_READ_FAILED when no scene exposes the campaign', async () => {
  const post = postReturning({});
  await expect(inferWxtCampaignScene(post, '85770866171')).rejects.toMatchObject({ code: 'PAGE_READ_FAILED' });
});

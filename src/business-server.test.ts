import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { BusinessMcpServer } from './business-server.js';
import { wxtListCampaignPageSchema, wxtGetCampaignAdgroupsSchema } from './tools/wxt-reports.js';
import { wxtOperationLogsInput } from './tools/wxt-activity.js';
import { wxtEntityPageInput } from './tools/wxt-entity-page.js';
import { wxtCampaignGroupPageInput } from './tools/wxt-campaign-groups.js';
import { wxtTrendTopicsInput } from './tools/wxt-campaign-trends.js';

let server: BusinessMcpServer;
let client: Client;
beforeEach(() => {
  server = new BusinessMcpServer({ name: 'business-contract', version: '1' });
  client = new Client({ name: 'contract-client', version: '1' });
});
async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
}
afterEach(async () => { await client.close(); await server.close(); });

it('hides handles while preserving business defaults and cross-field validation', async () => {
  const run = vi.fn(async ({ first, last }: { first: number; last: number }) => {
    const result = { tab_id: 'private-context', first, last, scope: { tab_id: 'private-context', account_id: 'seller' } };
    return { structuredContent: result, content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
  });
  server.registerTool('report', {
    inputSchema: z.strictObject({ tab_id: z.string().optional(), first: z.number().default(1), last: z.number() })
      .refine(args => args.first <= args.last, 'invalid range'),
    outputSchema: z.strictObject({ tab_id: z.string(), first: z.number(), last: z.number(),
      scope: z.strictObject({ tab_id: z.string(), account_id: z.string() }) }),
  }, run);
  await connect();
  const { tools } = await client.listTools();
  expect(JSON.stringify(tools[0].inputSchema)).not.toContain('tab_id');
  expect(JSON.stringify(tools[0].outputSchema)).not.toContain('tab_id');
  const result = await client.callTool({ name: 'report', arguments: { last: 3 } });
  expect(result.isError).not.toBe(true);
  expect(result.structuredContent).toEqual({ first: 1, last: 3, scope: { account_id: 'seller' } });
  expect(JSON.stringify(result)).not.toContain('private-context');
  expect((await client.callTool({ name: 'report', arguments: { first: 5, last: 3 } })).isError).toBe(true);
  expect((await client.callTool({ name: 'report', arguments: { last: 3, tab_id: 'user-tab' } })).isError).toBe(true);
  expect(run).toHaveBeenCalledTimes(1);
});

it('validates the internal result before projecting the public output', async () => {
  server.registerTool('broken', { inputSchema: {}, outputSchema: { tab_id: z.string(), total: z.number() } },
    async () => ({ structuredContent: { total: 2 }, content: [] }));
  await connect();
  expect((await client.callTool({ name: 'broken', arguments: {} })).isError).toBe(true);
});

it('preserves public business limits, strictness and descriptions in nested output schemas', async () => {
  const business = z.strictObject({ rows: z.array(z.strictObject({ total: z.number().min(0) })
    .describe('业务结果')).min(1).max(3).describe('最多三个结果') }).describe('报表');
  const internal = z.strictObject({ tab_id: z.string(), rows: z.array(z.strictObject({
    tab_id: z.string(), total: z.number().min(0),
  }).describe('业务结果')).min(1).max(3).describe('最多三个结果') }).describe('报表');
  server.registerTool('bounded', { inputSchema: {}, outputSchema: internal }, async () => ({
    content: [], structuredContent: { tab_id: 'private', rows: [{ tab_id: 'private', total: 1 }] },
  }));
  await connect();
  const { tools } = await client.listTools();
  const expected = z.toJSONSchema(business, { target: 'draft-7', io: 'output' });
  delete expected.$schema;
  const actual = { ...tools[0].outputSchema };
  delete actual.$schema;
  expect(actual).toEqual(expected);
});

it.each([
  ['campaigns', wxtListCampaignPageSchema, { scene: 'onesite' }],
  ['adgroups', wxtGetCampaignAdgroupsSchema, { scene: 'onesite', campaign_id: '41' }],
  ['logs', wxtOperationLogsInput, { scene: 'onesite' }],
  ['entities', wxtEntityPageInput('search', '创意'), { scene: 'search', campaign_id: '41' }],
  ['groups', wxtCampaignGroupPageInput, { scenes: ['search'], expected_biz_codes: ['onebpSearch'] }],
  ['trends', wxtTrendTopicsInput, { campaign_id: '41' }],
] as const)('permits %s continuation without browser handles and retains scope requirements', async (name, inputSchema, scope) => {
  const run = vi.fn(async () => ({ content: [{ type: 'text' as const, text: '{}' }] }));
  server.registerTool(name, { inputSchema }, run);
  await connect();
  const args = { offset: 40, startDate: '2026-12-01', endDate: '2026-12-01',
    expected_identity: { account_id: 'seller', member_id: '18' },
    ...(name !== 'logs' && { expected_mode: 'settled' }), ...scope };
  expect((await client.callTool({ name, arguments: args })).isError).not.toBe(true);
  expect(run).toHaveBeenCalledTimes(1);
  for (const field of ['startDate', 'endDate', 'expected_identity']) {
    const incomplete = { ...args } as Record<string, unknown>;
    delete incomplete[field];
    expect((await client.callTool({ name, arguments: incomplete })).isError).toBe(true);
  }
  expect(run).toHaveBeenCalledTimes(1);
});

import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { BusinessMcpServer } from '../business-server.js';
import { dmpNewProductCategoriesInput, dmpNewProductCategoriesOutput, dmpNewProductCategoriesTool } from './dmp-new-product-monitor.js';
import { getNewProductMonitorCategoryPage } from '../dmp/index.js';

vi.mock('../dmp/index.js', async importOriginal => ({
  ...await importOriginal<typeof import('../dmp/index.js')>(),
  getDmpReportIdentity: () => ({ tabId: 'internal', accountId: 'seller', storeId: '18' }),
  getShopOverviewLatestDate: async () => ['20261201', '2026-12-01'],
  getNewProductMonitorCategoryPage: vi.fn(async () => ({ rows: [], total: 10 })),
}));
afterEach(() => vi.clearAllMocks());

it('queries DMP page two without a tab and rejects missing or changed business scope', async () => {
  const server = new BusinessMcpServer({ name: 'dmp-test', version: '1' });
  const client = new Client({ name: 'dmp-client', version: '1' });
  server.registerTool('categories', { inputSchema: dmpNewProductCategoriesInput, outputSchema: dmpNewProductCategoriesOutput },
    async args => ({ content: [], structuredContent: await dmpNewProductCategoriesTool(args) }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(a), client.connect(b)]);
    const args = { page: 2, page_size: 10, period: 7, end_date: '2026-12-01',
      expected_identity: { account_id: 'seller', store_id: '18' } };
    const result = await client.callTool({ name: 'categories', arguments: args });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({ page: 2, status: 'empty', rows: [] });
    expect(result.structuredContent).not.toHaveProperty('tab_id');
    expect(getNewProductMonitorCategoryPage).toHaveBeenCalledWith(
      { storeId: '18', endDate: '2026-12-01', period: 7 }, 2, 10, undefined, undefined);
    for (const field of ['period', 'end_date', 'expected_identity']) {
      const incomplete = { ...args } as Record<string, unknown>;
      delete incomplete[field];
      expect((await client.callTool({ name: 'categories', arguments: incomplete })).isError).toBe(true);
    }
    expect((await client.callTool({ name: 'categories', arguments: { ...args,
      expected_identity: { account_id: 'other', store_id: '18' },
    } })).isError).toBe(true);
    expect(getNewProductMonitorCategoryPage).toHaveBeenCalledTimes(1);
  } finally { await client.close(); await server.close(); }
});

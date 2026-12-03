import { afterEach, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ mkdir: vi.fn(), writeFile: vi.fn() }));
vi.mock('node:fs/promises', () => ({ default: disk }));
vi.mock('./config.js', () => ({ DATA_DIR: '/test-data', TRUNCATE_OUTPUT: true }));
import { withOutputFormat } from './output-format.js';

afterEach(() => vi.clearAllMocks());

it.each([60, 4000])('removes browser handles before preview and saved output (limit %i)', async maxChars => {
  const handler = withOutputFormat(async () => ({ tab_id: 'private-target',
    account_id: 'seller', rows: Array.from({ length: 4 }, (_, i) => ({
      tab_ids: ['private-target'], item_id: String(i), name: 'business data', total: i,
    })),
  }), { module: 'report', save: true, maxChars });
  const result = await handler({});
  expect(result.isError).not.toBe(true);
  expect(result.content[0].text).not.toMatch(/tab_ids?|private-target/);
  expect(result.content[0].text).toContain('/test-data/report/');
  const stored = JSON.parse(disk.writeFile.mock.calls[0][1]);
  expect(stored.rows).toHaveLength(4);
  expect(stored.rows[3]).toEqual({ item_id: '3', name: 'business data', total: 3 });
  expect(JSON.stringify(stored)).not.toMatch(/tab_ids?|private-target/);
});

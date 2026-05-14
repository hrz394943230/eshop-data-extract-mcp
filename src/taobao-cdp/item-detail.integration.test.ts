/**
 * Real CDP e2e for tb_item_detail.
 *
 * Run with:
 *   npm run test:integration -- src/taobao-cdp/item-detail.integration.test.ts
 *
 * Preconditions:
 * - Chrome is available on CDP_PORT
 * - tb_login has saved a valid buyer Taobao cookie
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { isCdpAvailable } from '../cookie/cdp.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';
import { getItemDetail } from './api/detail.js';

const ITEM_ID = '1037963340271';

const runTbE2e = process.env.ESHOP_MCP_RUN_TB_E2E === 'true';

let shouldRun = false;
let skipReason = '';

beforeAll(async () => {
  if (!runTbE2e) {
    skipReason = 'ESHOP_MCP_RUN_TB_E2E is not set to true';
    return;
  }
  if (!(await isCdpAvailable())) {
    skipReason = 'Chrome CDP is not available';
    return;
  }
  const cookie = await loadLatestTaobaoBuyerCookie();
  if (!cookie?.cookieString) {
    skipReason = 'taobao buyer cookie not found; run tb_login first';
    return;
  }
  shouldRun = true;
});

describe('tb_item_detail CDP e2e', () => {
  it('uses saved buyer cookie and returns item detail without hanging', async () => {
    if (!shouldRun) {
      console.warn(`[SKIP] ${skipReason}`);
      return;
    }

    const detail = await getItemDetail(ITEM_ID);
    expect(detail.item_id).toBe(ITEM_ID);
    expect(detail.detail_url).toContain(ITEM_ID);
    expect(
      detail.title ||
      detail.images.length ||
      detail.skus.length ||
      detail.properties.length,
    ).toBeTruthy();
  }, 30_000);
});

/**
 * Real CDP e2e for tb_item_detail.
 *
 * Run with:
 *   ESHOP_MCP_RUN_TB_E2E=true npx vitest run src/taobao-cdp/item-detail.integration.test.ts
 *
 * Preconditions:
 * - The dedicated buyer Chrome profile is available
 * - login({platform: 'taobao'}) has saved a valid buyer session
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openBuyerChrome } from '../cookie/taobao-buyer-login.js';
import { loadLatestTaobaoBuyerCookie } from '../cookie/manager.js';
import { getItemDetail } from './api/detail.js';
import { disposeWorkerTab } from './session.js';

const ITEM_ID = '1037963340271';

const runTbE2e = process.env.ESHOP_MCP_RUN_TB_E2E === 'true';

describe.runIf(runTbE2e)('tb_item_detail CDP e2e', () => {
  beforeAll(async () => {
    const browser = await openBuyerChrome(false);
    await browser.close();
    if (!(await loadLatestTaobaoBuyerCookie())?.cookieString) throw new Error('Taobao buyer session required; run login({platform: "taobao"}) first');
  });

  afterAll(disposeWorkerTab);

  it('uses saved buyer cookie and returns item detail without hanging', async () => {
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

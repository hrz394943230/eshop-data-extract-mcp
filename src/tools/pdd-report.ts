import { CdpPageError } from '../cdp/page-errors.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

export function readPddReport<T extends object>(
  platform: 'pdd_ads' | 'pdd_shop',
  tabId: string | undefined,
  report: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string,
    cleanJson: (value: unknown) => unknown) => Promise<T>,
  acceptsPage?: (url: URL) => boolean,
) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, selected, identity, stored) => {
    const sanitizer = createReportSanitizer(stored.cookies);
    const result = await report(page, identity, sanitizer.textWithJson, sanitizer.json);
    if (JSON.stringify(sanitizer.json(result)) !== JSON.stringify(result)) throw new CdpPageError('PAGE_READ_FAILED');
    return { platform, tab_id: selected, ...result };
  }, acceptsPage));
}

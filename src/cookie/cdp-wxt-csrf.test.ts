import { describe, expect, it, vi } from 'vitest';

const browserClose = vi.fn().mockResolvedValue(undefined);
const getTargets = vi.fn().mockResolvedValue({
  targetInfos: [
    {
      type: 'page',
      url: 'https://one.alimama.com/index.html?csrfId=browser-level-csrf',
    },
  ],
});
const connectBrowserTarget = vi.fn().mockResolvedValue({
  close: browserClose,
  Target: { getTargets },
});
const connectPageTarget = vi.fn();

vi.mock('./cdp-browser.js', () => ({
  connectBrowserTarget,
}));

vi.mock('chrome-remote-interface', () => ({
  default: connectPageTarget,
}));

describe('extractWxtCsrfFromPage', () => {
  it('通过 Browser Target 查询页面列表，不依赖默认 page target', async () => {
    const { extractWxtCsrfFromPage } = await import('./cdp-wxt-csrf.js');

    await expect(extractWxtCsrfFromPage()).resolves.toBe(
      'browser-level-csrf',
    );
    expect(connectBrowserTarget).toHaveBeenCalledOnce();
    expect(getTargets).toHaveBeenCalledOnce();
    expect(connectPageTarget).not.toHaveBeenCalled();
    expect(browserClose).toHaveBeenCalledOnce();
  });
});

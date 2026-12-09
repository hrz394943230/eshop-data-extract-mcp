import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { CdpPageError } from '../cdp/page-errors.js';

vi.mock('./manager.js', () => ({ captureBrowserPlatformSession: vi.fn() }));
vi.mock('./platform-status.js', () => ({ recordPlatformPermissionDenied: vi.fn().mockResolvedValue(undefined),
  clearPlatformAccessStatus: vi.fn().mockResolvedValue(undefined), loadPlatformAccessStatus: vi.fn().mockResolvedValue(null) }));
vi.mock('./cdp.js', () => ({ ensureCdpAvailable: vi.fn(), activateAndFocus: vi.fn() }));
vi.mock('./cdp-browser.js', () => ({
  connectBrowserTarget: vi.fn(),
  connectPageTarget: vi.fn().mockResolvedValue({
    close: vi.fn().mockResolvedValue(undefined),
    Page: { frameStoppedLoading: () => () => {}, navigatedWithinDocument: () => () => {}, enable: vi.fn() },
  }),
  createOwnedPageTarget: (browser: any, options: unknown) => browser.Target.createTarget(options).then((result: { targetId: string }) => result.targetId),
  closeOwnedPageTarget: (browser: any, targetId: string) => browser.Target.closeTarget({ targetId }),
  finishMerchantChromeLogin: vi.fn(),
  withLoginPage: (_tabId: string, read: () => Promise<unknown>) => read(),
  isOwnedBrowserTarget: () => false,
  forgetClosedPageTarget: vi.fn(),
}));
vi.mock('./managed-chrome.js', () => ({
  withChromeLogin: (_profile: string, run: () => unknown) => run(),
  withChromeProfileLogin: (_profile: string, run: () => unknown) => run(),
  retainMerchantChromeLogin: vi.fn(),
  completeNativeMerchantLogin: vi.fn().mockResolvedValue(undefined),
  startNativeMerchantLogin: vi.fn().mockResolvedValue(undefined),
}));
import { captureBrowserPlatformSession } from './manager.js';
import { ensureCdpAvailable, activateAndFocus } from './cdp.js';
import { connectBrowserTarget, finishMerchantChromeLogin } from './cdp-browser.js';
import { latestTaobaoMerchantLogin, loginMerchantGroup, groupPlatformIds } from './group-login.js';
import { completeNativeMerchantLogin, startNativeMerchantLogin } from './managed-chrome.js';
import { PLATFORMS } from './platform-registry.js';

let pages: Array<{ targetId: string; type: string; url: string; browserContextId?: string }>;
let browser: any;
let serial = 0;
const capture = vi.mocked(captureBrowserPlatformSession);
const entry = (id: string) => PLATFORMS.find(platform => platform.id === id)!.loginEntry!.url;
function page(id: string, platform: string, browserContextId?: string) {
  const value = { targetId: id, type: 'page', url: entry(platform), browserContextId };
  pages.push(value);
  return value;
}
async function run(options: Parameters<typeof loginMerchantGroup>[0]) {
  const promise = loginMerchantGroup(options);
  await vi.runAllTimersAsync();
  return promise;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  pages = [];
  browser = {
    close: vi.fn().mockResolvedValue(undefined),
    Target: {
      getBrowserContexts: vi.fn().mockResolvedValue({ browserContextIds: ['isolated'] }),
      getTargets: vi.fn(async () => ({ targetInfos: [...pages] })),
      createTarget: vi.fn(async ({ url, browserContextId }) => {
        const targetId = `new-${++serial}`;
        pages.push({ targetId, type: 'page', url, browserContextId });
        return { targetId };
      }),
      getTargetInfo: vi.fn(async ({ targetId }) => ({ targetInfo: pages.find(page => page.targetId === targetId) })),
      closeTarget: vi.fn(async ({ targetId }) => { pages = pages.filter(page => page.targetId !== targetId); }),
    },
  };
  vi.mocked(connectBrowserTarget).mockResolvedValue(browser);
  vi.mocked(ensureCdpAvailable).mockResolvedValue(true);
  vi.mocked(activateAndFocus).mockResolvedValue();
  capture.mockImplementation(async platform => ({ accountId: `account-${platform}`, storeId: `store-${platform}` }));
});
afterEach(() => vi.useRealTimers());

describe('merchant group login', () => {
  it('reports an ongoing login without asking the user to choose a tab', async () => {
    let release!: () => void;
    vi.mocked(ensureCdpAvailable).mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(true); }));
    const first = loginMerchantGroup({ group: 'douyin', platforms: ['douyin_shop'] });
    await expect(loginMerchantGroup({ group: 'douyin', platforms: ['douyin_shop'] }))
      .rejects.toMatchObject({ code: 'LOGIN_IN_PROGRESS' });
    release();
    expect((await first).success).toBe(true);
    expect(finishMerchantChromeLogin).toHaveBeenCalledOnce();
  });

  it('opens one scan page, resumes the same tabs and accepts different stores across products', async () => {
    capture.mockRejectedValue(new CdpPageError('AUTH_EXPIRED'));
    const first = await run({ group: 'douyin' });
    expect(first.status).toBe('action_required');
    expect(first.pending_platforms).toEqual(['douyin_compass', 'douyin_qianchuan', 'douyin_feige']);
    expect(browser.Target.createTarget).toHaveBeenCalledTimes(1);
    expect(activateAndFocus).toHaveBeenCalledWith(first.tab_ids.douyin_shop);
    capture.mockImplementation(async platform => ({ accountId: platform, storeId: `different-${platform}` }));
    const resumed = await run({ group: 'douyin' });
    expect(resumed.success).toBe(true);
    expect(resumed.platforms.map(p => p.identity?.storeId)).toEqual([
      'different-douyin_shop', 'different-douyin_compass', 'different-douyin_qianchuan', 'different-douyin_feige',
    ]);
    expect(browser.Target.createTarget).toHaveBeenCalledTimes(4);
    await run({ group: 'douyin' });
    expect(browser.Target.createTarget).toHaveBeenCalledTimes(4);
  });

  it('keeps verification and permission failures independent and does not expose raw errors', async () => {
    page('source', 'douyin_shop');
    capture.mockImplementation(async platform => {
      if (platform === 'douyin_compass') throw new CdpPageError('PLATFORM_VERIFICATION');
      if (platform === 'douyin_qianchuan') throw new Error('cookie=secret');
      return { accountId: 'seller' };
    });
    const result = await run({ group: 'douyin', tab_ids: { douyin_shop: 'source' } });
    expect(result.status).toBe('partial');
    expect(result.success).toBe(false);
    expect(result.platforms.map(p => p.status)).toEqual(['ready', 'needs_verification', 'error', 'ready']);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(capture.mock.calls.filter(([platform]) => platform === 'douyin_compass')).toHaveLength(1);
  });

  it('refreshes snapshots after sibling SSO visits while guarding each original identity', async () => {
    page('refresh-source', 'douyin_shop');
    await run({ group: 'douyin', tab_ids: { douyin_shop: 'refresh-source' } });
    expect(capture.mock.calls.map(([id]) => id)).toEqual([
      'douyin_shop', 'douyin_compass', 'douyin_qianchuan', 'douyin_feige',
      'douyin_shop', 'douyin_compass', 'douyin_qianchuan', 'douyin_feige',
    ]);
    expect(capture.mock.calls[4][2]).toEqual({ accountId: 'account-douyin_shop', storeId: 'store-douyin_shop' });
  });

  it('supports Taobao/Tmall merchant products including WXT and DMP without buyer registration', async () => {
    page('taobao-source', 'sycm');
    const result = await run({ group: 'taobao_tmall', tab_ids: { sycm: 'taobao-source' } });
    expect(result.success).toBe(true);
    expect(result.platforms.map(p => p.platform)).toEqual(expect.arrayContaining(['sycm', 'wxt', 'dmp', 'taobao_databank', 'taobao_star']));
    expect(groupPlatformIds).not.toContain('taobao');
    expect(result.platforms.some(p => p.platform === 'taobao')).toBe(false);
  });

  it('visits all registered Taobao merchant entries in the background with an existing primary session', async () => {
    const result = await run({ group: 'taobao_tmall' });
    expect(result.platforms).toHaveLength(8);
    expect(result.success).toBe(true);
    expect(startNativeMerchantLogin).not.toHaveBeenCalled();
    expect(browser.Target.createTarget.mock.calls.every(([options]: [{ background: boolean }]) => options.background)).toBe(true);
    expect(browser.Target.closeTarget).toHaveBeenCalledTimes(8);
    expect(pages).toEqual([]);
  });

  it('opens only the official primary entry for manual login and resumes SSO after Chrome exits', async () => {
    capture.mockRejectedValue(new CdpPageError('AUTH_EXPIRED'));
    const result = await run({ group: 'taobao_tmall', platforms: ['sycm', 'wxt', 'dmp'] });
    expect(result.status).toBe('action_required');
    expect(startNativeMerchantLogin).toHaveBeenCalledExactlyOnceWith(entry('sycm'), expect.any(Function));
    expect(latestTaobaoMerchantLogin()).toMatchObject({ requested: ['sycm', 'wxt', 'dmp'], pending: true });
    expect(browser.Target.createTarget).toHaveBeenCalledTimes(1);
    capture.mockImplementation(async platform => {
      if (platform === 'dmp') throw new CdpPageError('PLATFORM_VERIFICATION');
      return { accountId: `identity-${platform}` };
    });
    await vi.mocked(startNativeMerchantLogin).mock.calls[0][1]();
    expect(startNativeMerchantLogin).toHaveBeenCalledOnce();
    expect(latestTaobaoMerchantLogin()).toMatchObject({ pending: false, statuses: [
      { platform: 'sycm', status: 'ready' },
      { platform: 'wxt', status: 'ready' },
      { platform: 'dmp', status: 'needs_verification' },
    ] });
    expect(JSON.stringify(latestTaobaoMerchantLogin())).not.toMatch(/tab_id|identity/);
    expect(pages.map(page => page.url)).toEqual([entry('dmp')]);
  });

  it('retries the same instance after an exit timeout and starts handoff on browser exit', async () => {
    const options = { group: 'taobao_tmall' as const, platforms: ['sycm'] };
    capture.mockRejectedValue(new CdpPageError('AUTH_EXPIRED'));
    await run(options);
    vi.mocked(completeNativeMerchantLogin).mockRejectedValueOnce(new CdpPageError('CHROME_NATIVE_EXIT_TIMEOUT'));
    await expect(loginMerchantGroup(options)).rejects.toMatchObject({ code: 'CHROME_NATIVE_EXIT_TIMEOUT' });
    expect(latestTaobaoMerchantLogin()).toMatchObject({
      phase: 'exit_failed', code: 'CHROME_NATIVE_EXIT_TIMEOUT',
    });
    await expect(loginMerchantGroup({ ...options, primary_platform: 'wxt' }))
      .rejects.toMatchObject({ code: 'CHROME_NATIVE_LOGIN_PENDING' });
    expect(completeNativeMerchantLogin).toHaveBeenCalledOnce();
    await expect(loginMerchantGroup(options)).resolves.toMatchObject({ status: 'action_required' });
    expect(startNativeMerchantLogin).toHaveBeenCalledOnce();
    expect(completeNativeMerchantLogin).toHaveBeenCalledTimes(2);
    capture.mockResolvedValue({ accountId: 'seller' });
    await vi.mocked(startNativeMerchantLogin).mock.calls[0][1]();
    expect(latestTaobaoMerchantLogin()).toMatchObject({
      pending: false, phase: 'finished', statuses: [{ platform: 'sycm', status: 'ready' }],
    });
  });

  it('still verifies requested siblings after manual login if the primary session cannot be confirmed', async () => {
    capture.mockRejectedValue(new CdpPageError('AUTH_UNVERIFIED'));
    await run({ group: 'taobao_tmall', platforms: ['sycm', 'wxt'] });
    capture.mockImplementation(async platform => {
      if (platform === 'sycm') throw new CdpPageError('PLATFORM_VERIFICATION');
      return { accountId: 'different-advertiser' };
    });
    await vi.mocked(startNativeMerchantLogin).mock.calls[0][1]();
    expect(latestTaobaoMerchantLogin()).toMatchObject({ pending: false, unvisited: [], statuses: [
      { platform: 'sycm', status: 'needs_verification' }, { platform: 'wxt', status: 'ready' },
    ] });
  });

  it('rejects cross-family and buyer requests before opening Chrome', async () => {
    await expect(loginMerchantGroup({ group: 'douyin', platforms: ['wxt'] })).rejects.toMatchObject({ code: 'PAGE_UNSUPPORTED' });
    await expect(loginMerchantGroup({ group: 'taobao_tmall', primary_platform: 'taobao' })).rejects.toMatchObject({ code: 'PAGE_UNSUPPORTED' });
    expect(ensureCdpAvailable).not.toHaveBeenCalled();
  });

  it('uses the official entry when several report tabs are open', async () => {
    page('ambiguous-source', 'douyin_shop');
    page('compass-one', 'douyin_compass'); page('compass-two', 'douyin_compass');
    const result = await run({ group: 'douyin', tab_ids: { douyin_shop: 'ambiguous-source' } });
    expect(result.platforms[1]).toMatchObject({ platform: 'douyin_compass', status: 'ready' });
    expect(browser.Target.createTarget).toHaveBeenCalledWith(expect.objectContaining({ url: entry('douyin_compass') }));
    const selected = capture.mock.calls.find(([platform]) => platform === 'douyin_compass')?.[1];
    expect(selected).not.toBe('compass-one');
    expect(selected).not.toBe('compass-two');
  });

  it('never reuses isolated contexts or silently falls back from an explicit missing tab', async () => {
    page('isolated-source', 'douyin_shop', 'isolated');
    const result = await run({ group: 'douyin', tab_ids: { douyin_shop: 'isolated-source' } });
    expect(result.platforms[0].code).toBe('TAB_NOT_FOUND');
    expect(capture).not.toHaveBeenCalled();
    expect(browser.Target.createTarget).not.toHaveBeenCalled();
  });

  it('honors a selected primary platform and reports permission failures without retrying', async () => {
    page('wxt-source', 'wxt');
    capture.mockImplementation(async platform => {
      if (platform === 'dmp') throw new CdpPageError('PERMISSION_DENIED');
      return { accountId: 'advertiser' };
    });
    const result = await run({ group: 'taobao_tmall', primary_platform: 'wxt', platforms: ['dmp'], tab_ids: { wxt: 'wxt-source' } });
    expect(result.platforms.map(p => p.platform)).toEqual(['wxt', 'dmp']);
    expect(result.platforms[1].status).toBe('permission_denied');
    expect(capture.mock.calls.filter(([id]) => id === 'dmp')).toHaveLength(1);
  });
});

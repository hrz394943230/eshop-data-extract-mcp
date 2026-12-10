import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  withBuyerBrowserRead: vi.fn((run: () => unknown) => run()),
  withInteractiveChrome: vi.fn((_profile: string, run: () => unknown) => run()),
  loadBuyer: vi.fn(),
  openBrowser: vi.fn(),
  connectPage: vi.fn(),
  identify: vi.fn(),
  callMtop: vi.fn(),
  createTarget: vi.fn(),
  getTargets: vi.fn(),
  closeTarget: vi.fn(),
  browserClose: vi.fn(),
  pageClose: vi.fn(),
  bringToFront: vi.fn(),
  navigate: vi.fn(),
  setUserAgentOverride: vi.fn(),
  evaluate: vi.fn(),
}));

vi.mock('../../cookie/managed-chrome.js', () => ({
  withBuyerBrowserRead: mocks.withBuyerBrowserRead,
  withInteractiveChrome: mocks.withInteractiveChrome,
}));
vi.mock('../../cookie/manager.js', () => ({ loadLatestTaobaoBuyerCookie: mocks.loadBuyer }));
vi.mock('../../cookie/taobao-buyer-login.js', () => ({
  openBuyerChrome: mocks.openBrowser,
  connectBuyerPageTarget: mocks.connectPage,
}));
vi.mock('../../cdp/taobao-page.js', () => ({ readTaobaoIdentityFromClient: mocks.identify }));
vi.mock('../evaluate.js', () => ({ callMtopInClient: mocks.callMtop }));

beforeEach(() => {
  vi.resetModules();
  vi.useRealTimers();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.withBuyerBrowserRead.mockImplementation((run: () => unknown) => run());
  mocks.withInteractiveChrome.mockImplementation((_profile: string, run: () => unknown) => run());
  mocks.loadBuyer.mockResolvedValue({ accountId: 'buyer', cookies: [], cookieString: '' });
  mocks.getTargets.mockResolvedValue({ targetInfos: [] });
  mocks.createTarget.mockResolvedValue({ targetId: 'search-tab' });
  mocks.connectPage.mockResolvedValue({
    Runtime: { enable: vi.fn(), evaluate: mocks.evaluate },
    Network: { enable: vi.fn() },
    Page: { enable: vi.fn(), bringToFront: mocks.bringToFront, navigate: mocks.navigate },
    Emulation: { setUserAgentOverride: mocks.setUserAgentOverride },
    close: mocks.pageClose,
  });
  mocks.openBrowser.mockResolvedValue({
    Target: { getTargets: mocks.getTargets, createTarget: mocks.createTarget, closeTarget: mocks.closeTarget },
    close: mocks.browserClose,
  });
  mocks.identify.mockResolvedValue({ accountId: 'buyer' });
  mocks.callMtop.mockResolvedValue({ data: {} });
  mocks.evaluate.mockResolvedValue({ result: { value: 'ready' } });
  mocks.pageClose.mockResolvedValue(undefined);
  mocks.browserClose.mockResolvedValue(undefined);
  mocks.closeTarget.mockResolvedValue(undefined);
});

describe('淘宝搜索浏览器会话', () => {
  it('在持久化交互式买家 Chrome 的官方移动 H5 页面中调用搜索接口', async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    mocks.openBrowser.mockImplementation(async () => {
      order.push('open-browser');
      return {
        Target: { getTargets: mocks.getTargets, createTarget: mocks.createTarget, closeTarget: mocks.closeTarget },
        close: mocks.browserClose,
      };
    });
    mocks.withBuyerBrowserRead.mockImplementation(async (run: () => unknown) => {
      order.push('read-lease');
      return run();
    });
    const { searchItems } = await import('./search.js');
    const pending = searchItems({ keyword: '灯具' });
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(pending).resolves.toMatchObject({ currentPage: 1 });

    expect(order).toEqual(['open-browser', 'read-lease']);
    expect(mocks.withInteractiveChrome).toHaveBeenCalledWith('buyer', expect.any(Function));
    expect(mocks.createTarget).toHaveBeenCalledWith({ url: 'about:blank' });
    expect(mocks.setUserAgentOverride).toHaveBeenCalledWith(expect.objectContaining({
      userAgent: expect.stringContaining('Mobile Safari'),
    }));
    expect(mocks.bringToFront).toHaveBeenCalledOnce();
    expect(mocks.navigate).toHaveBeenCalledWith({ url: 'https://s.m.taobao.com/h5?q=%E7%81%AF%E5%85%B7&tab=all' });
    expect(mocks.callMtop).toHaveBeenCalledWith(expect.anything(),
      'mtop.relationrecommend.WirelessRecommend.recommend', '2.0', expect.objectContaining({ appId: '29859' }));
    expect(mocks.closeTarget).toHaveBeenCalledWith({ targetId: 'search-tab' });
    expect(mocks.browserClose).toHaveBeenCalledOnce();
  });

  it('第 2 页复用第 1 页商品 ID 作为 itemIds，并在短时缓存内不重复请求', async () => {
    vi.useFakeTimers();
    mocks.callMtop.mockImplementation(async (_client: unknown, _api: string, _version: string,
      data: { params: string }) => {
      const page = JSON.parse(data.params).page;
      return page === 1
        ? { data: { itemsArray: [{ item_id: '1' }, { item_id: '2' }], totalPage: '200' } }
        : { data: { itemsArray: [{ item_id: '3' }, { item_id: '4' }], totalPage: '200' } };
    });
    const { searchItems } = await import('./search.js');

    const first = searchItems({ keyword: '灯具', page: 2 });
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(first).resolves.toMatchObject({ currentPage: 2, items: [{ item_id: '3' }, { item_id: '4' }] });

    const pageParam = (index: number) => JSON.parse(mocks.callMtop.mock.calls[index][3].params);
    expect(mocks.callMtop).toHaveBeenCalledTimes(2);
    expect(pageParam(0)).toMatchObject({ page: 1 });
    expect(pageParam(1)).toMatchObject({ page: 2, itemIds: '1,2', itemS: 2 });

    const repeated = searchItems({ keyword: '灯具', page: 2 });
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(repeated).resolves.toMatchObject({ currentPage: 2 });
    expect(mocks.callMtop).toHaveBeenCalledTimes(2);
  });

  it('关闭搜索目标后不复用仍在列表中的 target，避免连接到正在关闭的页面', async () => {
    vi.useFakeTimers();
    // 模拟 closeTarget 已调用、但目标仍短暂出现在 Target.getTargets() 中的竞态。
    mocks.getTargets.mockResolvedValue({ targetInfos: [{ type: 'page', targetId: 'search-tab' }] });
    const { searchItems } = await import('./search.js');

    const first = searchItems({ keyword: '灯具' });
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(first).resolves.toMatchObject({ currentPage: 1 });
    const second = searchItems({ keyword: '手机壳' });
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(second).resolves.toMatchObject({ currentPage: 1 });

    expect(mocks.createTarget).toHaveBeenCalledTimes(2);
    expect(mocks.closeTarget).toHaveBeenCalledTimes(2);
  });

  it('检测到验证时保留前台页面并返回明确错误码', async () => {
    mocks.evaluate.mockResolvedValue({ result: { value: 'verification' } });
    const { searchItems } = await import('./search.js');

    await expect(searchItems({ keyword: '灯具' })).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(mocks.bringToFront).toHaveBeenCalledOnce();
    expect(mocks.closeTarget).not.toHaveBeenCalled();
    expect(mocks.browserClose).toHaveBeenCalledOnce();
  });
});

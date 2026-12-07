import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaobaoError } from '../taobao/api/errors.js';
import { runInNewContext } from 'node:vm';

const rootClose = vi.fn();
const pageClose = vi.fn();
const createBrowserContext = vi.fn();
const disposeBrowserContext = vi.fn();
const createTarget = vi.fn();
const setCookies = vi.fn();
const runtimeEvaluate = vi.fn();
const pageNavigate = vi.fn();
const loadEventFired = vi.fn();
const loadLatestTaobaoBuyerCookie = vi.fn();
vi.mock('../cookie/managed-chrome.js', () => ({ withBuyerBrowserRead: (run: () => unknown) => run() }));

vi.mock('../cookie/cdp.js', () => ({
  ensureCdpAvailable: () => { throw new Error('Buyer session must not use merchant browser'); },
  connectBrowserTarget: () => { throw new Error('Buyer session must not use merchant browser'); },
}));

vi.mock('../cookie/taobao-buyer-login.js', async () => {
  const { default: CDP } = await import('chrome-remote-interface');
  return {
    openBuyerChrome: vi.fn(() => CDP({ target: 'buyer-browser' })),
    connectBuyerPageTarget: vi.fn((target: string) => CDP({ target })),
  };
});

vi.mock('../cookie/manager.js', () => ({
  loadLatestTaobaoBuyerCookie,
}));

vi.mock('chrome-remote-interface', () => {
  const CDP = vi.fn(async (opts?: { target?: string }) => {
    if (opts?.target === 'target-1') {
      return {
        Runtime: {
          enable: vi.fn(),
          evaluate: runtimeEvaluate,
        },
        Network: {
          enable: vi.fn(),
        },
        Page: {
          enable: vi.fn(),
          navigate: pageNavigate,
          loadEventFired,
        },
        close: pageClose,
      };
    }

    return {
      Target: {
        createBrowserContext,
        disposeBrowserContext,
        createTarget,
      },
      Storage: {
        setCookies,
      },
      close: rootClose,
    };
  });
  return {
    default: Object.assign(CDP, {
      Version: vi.fn().mockResolvedValue({ webSocketDebuggerUrl: 'ws://browser' }),
    }),
  };
});

const { ensureWorkerTab, disposeWorkerTab, verifyStoredTaobaoBuyer } = await import('./session.js');

beforeEach(async () => {
  await disposeWorkerTab();
  rootClose.mockClear();
  rootClose.mockResolvedValue(undefined);
  pageClose.mockClear();
  pageClose.mockResolvedValue(undefined);
  createBrowserContext.mockReset().mockResolvedValue({ browserContextId: 'ctx-1' });
  disposeBrowserContext.mockReset().mockResolvedValue({});
  createTarget.mockReset().mockResolvedValue({ targetId: 'target-1' });
  setCookies.mockReset().mockResolvedValue({});
  runtimeEvaluate.mockReset().mockImplementation(async ({ expression }: { expression: string }) => ({
    result: { value: expression.includes('mtop.user.getUserSimple') ?
      { state: 'verified', accountId: 'buyer' } : true },
  }));
  pageNavigate.mockReset().mockResolvedValue({});
  loadEventFired.mockReset().mockResolvedValue({});
  loadLatestTaobaoBuyerCookie.mockReset().mockResolvedValue({
    platformId: 'taobao',
    accountId: 'buyer',
    authSource: 'tb_login',
    cookieString: 'unb=buyer; _m_h5_tk=tk_1',
    csrfId: '',
    tokens: { _m_h5_tk: 'tk_1' },
    cookies: [
      {
        name: 'unb',
        value: 'buyer',
        domain: '.taobao.com',
        path: '/',
        expires: 0,
      },
      {
        name: '_m_h5_tk',
        value: 'tk_1',
        domain: '.taobao.com',
        path: '/',
        expires: 1999999999,
      },
    ],
    updatedAt: new Date().toISOString(),
  });
});

describe('ensureWorkerTab', () => {
  it('在隔离 browser context 中创建淘宝 worker，并注入 tb_login 保存的买家 cookie', async () => {
    const session = await ensureWorkerTab();

    expect(createBrowserContext).toHaveBeenCalledOnce();
    expect(createTarget).toHaveBeenCalledWith({
      url: 'https://www.taobao.com/#eshop-mcp-taobao-worker',
      browserContextId: 'ctx-1',
    });
    expect(loadLatestTaobaoBuyerCookie).toHaveBeenCalledOnce();
    expect(runtimeEvaluate).toHaveBeenCalledWith(expect.objectContaining({
      expression: expect.stringContaining('mtop.user.getUserSimple'), awaitPromise: true,
    }));
    expect(setCookies).toHaveBeenCalledWith({
      cookies: [
        {
          name: 'unb',
          value: 'buyer',
          domain: '.taobao.com',
          path: '/',
        },
        {
          name: '_m_h5_tk',
          value: 'tk_1',
          domain: '.taobao.com',
          path: '/',
          expires: 1999999999,
        },
      ],
      browserContextId: 'ctx-1',
    });
    expect(pageNavigate).not.toHaveBeenCalled();
    expect(session.browserContextId).toBe('ctx-1');
  });

  it.each(['location','identity'] as const)('已有工作页的 %s 要求人工验证时保留当前页', async source => {
    await ensureWorkerTab();
    runtimeEvaluate.mockResolvedValueOnce({result:{value:source === 'location' ? 'verification' : true}});
    if (source === 'identity') runtimeEvaluate.mockResolvedValueOnce({result:{value:{state:'verification'}}});
    await expect(ensureWorkerTab()).rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(createTarget).toHaveBeenCalledOnce();
    expect(disposeBrowserContext).not.toHaveBeenCalled();
  });

  it.each(['location', 'identity'] as const)('首次初始化在 %s 要求验证时保留并续接同一买家工作页', async source => {
    runtimeEvaluate.mockResolvedValueOnce({ result: { value: source === 'location' ? 'verification' : true } });
    if (source === 'identity') runtimeEvaluate.mockResolvedValueOnce({ result: { value: { state: 'verification' } } });
    await expect(ensureWorkerTab()).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(disposeBrowserContext).not.toHaveBeenCalled();
    expect(pageClose).not.toHaveBeenCalled();
    // The user completes the challenge in the same document; retry must not reload it.
    const resumed = await ensureWorkerTab();
    expect(resumed.targetId).toBe('target-1');
    expect(createTarget).toHaveBeenCalledOnce();
    expect(setCookies).toHaveBeenCalledOnce();
    expect(pageNavigate).not.toHaveBeenCalled();
    await verifyStoredTaobaoBuyer(await loadLatestTaobaoBuyerCookie());
    expect(createTarget).toHaveBeenCalledOnce();
  });

  it('淘宝买家 cookie 不可用时快速抛 AUTH_EXPIRED，而不是打开商家账号页面挂起', async () => {
    loadLatestTaobaoBuyerCookie.mockResolvedValue(null);

    await expect(ensureWorkerTab()).rejects.toMatchObject({
      code: 'AUTH_EXPIRED',
    } satisfies Partial<TaobaoError>);
    expect(createTarget).not.toHaveBeenCalled();
    expect(pageNavigate).not.toHaveBeenCalled();
    expect(createBrowserContext).not.toHaveBeenCalled();
  });

  it('状态查询首次遇验证后，业务调用复用同一页，官网回跳丢失工作标记也不重建', async () => {
    const buyer = await loadLatestTaobaoBuyerCookie();
    runtimeEvaluate.mockResolvedValueOnce({ result: { value: 'verification' } });
    await expect(verifyStoredTaobaoBuyer(buyer)).rejects.toMatchObject({ code: 'PLATFORM_VERIFICATION' });
    expect(disposeBrowserContext).not.toHaveBeenCalled();
    runtimeEvaluate.mockImplementation(async ({ expression }: { expression: string }) => ({
      result: { value: expression.includes('mtop.user.getUserSimple')
        ? { state: 'verified', accountId: 'buyer' }
        : runInNewContext(expression, { location: new URL('https://www.taobao.com/'),
          window: { lib: { mtop: { request() {} } } }, document: { querySelectorAll: () => [] } }) },
    }));
    const resumed = await ensureWorkerTab();
    expect(await ensureWorkerTab()).toBe(resumed);
    expect(createTarget).toHaveBeenCalledOnce();
    expect(setCookies).toHaveBeenCalledOnce();
    expect(pageNavigate).not.toHaveBeenCalled();
  });

  it('买家切换后关闭旧工作页，并用最新 tb_login 快照建立隔离会话', async () => {
    const original = await ensureWorkerTab();
    expect(await ensureWorkerTab()).toBe(original);

    const secondBuyer = {
      accountId: 'other-buyer',
      updatedAt: '2026-11-28T12:00:00.000Z',
      cookieString: 'unb=200; _m_h5_tk=tk_2',
      tokens: { _m_h5_tk: 'tk_2' },
      cookies: [{ name: 'unb', value: '200', domain: '.taobao.com', path: '/', expires: 0 }],
    };
    loadLatestTaobaoBuyerCookie.mockResolvedValue(secondBuyer);
    runtimeEvaluate.mockImplementation(async ({ expression }: { expression: string }) => ({
      result: { value: expression.includes('mtop.user.getUserSimple') ?
        { state: 'verified', accountId: 'other-buyer' } : true },
    }));
    createBrowserContext.mockResolvedValue({ browserContextId: 'ctx-2' });
    const [firstCall, secondCall] = await Promise.all([ensureWorkerTab(), ensureWorkerTab()]);

    expect(firstCall).toBe(secondCall);
    expect(firstCall.browserContextId).toBe('ctx-2');
    expect(createBrowserContext).toHaveBeenCalledTimes(2);
    expect(disposeBrowserContext).toHaveBeenCalledWith({ browserContextId: 'ctx-1' });
    expect(setCookies).toHaveBeenLastCalledWith({
      browserContextId: 'ctx-2',
      cookies: [{ name: 'unb', value: '200', domain: '.taobao.com', path: '/' }],
    });
  });

  it('无法创建隔离上下文时不会将买家凭据注入默认 Chrome 会话', async () => {
    createBrowserContext.mockResolvedValue({});

    await expect(ensureWorkerTab()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(setCookies).not.toHaveBeenCalled();
    expect(createTarget).not.toHaveBeenCalled();
  });

  it('迟到的旧快照不会替换更新请求已选定的买家', async () => {
    const older = await loadLatestTaobaoBuyerCookie();
    const newer = { ...older, accountId: 'new-buyer', updatedAt: '2026-11-28T14:00:00.000Z' };
    runtimeEvaluate.mockImplementation(async ({ expression }: { expression: string }) => ({
      result: { value: expression.includes('mtop.user.getUserSimple') ?
        { state: 'verified', accountId: 'new-buyer' } : true },
    }));
    let release!: (snapshot: typeof older) => void;
    const readOld = new Promise(resolve => { release = resolve; });
    loadLatestTaobaoBuyerCookie.mockResolvedValue(newer).mockReturnValueOnce(readOld);

    const pending = ensureWorkerTab();
    const current = await ensureWorkerTab();
    release(older);
    expect(await pending).toBe(current);
    expect(createBrowserContext).toHaveBeenCalledOnce();
    expect(disposeBrowserContext).not.toHaveBeenCalled();
  });

  it('隔离工作页识别到另一个买家时拒绝取数并清理上下文', async () => {
    runtimeEvaluate.mockImplementation(async ({ expression }: { expression: string }) => ({
      result: { value: expression.includes('mtop.user.getUserSimple') ?
        { state: 'verified', accountId: 'switched-buyer' } : true },
    }));
    await expect(ensureWorkerTab()).rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
    expect(disposeBrowserContext).toHaveBeenCalledWith({ browserContextId: 'ctx-1' });
  });
});

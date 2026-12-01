import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaobaoError } from '../taobao/api/errors.js';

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
const checkAccess = vi.fn();

vi.mock('../cookie/cdp.js', () => ({
  ensureCdpAvailable: vi.fn().mockResolvedValue(true),
  connectBrowserTarget: vi.fn(async () => ({
    Target: {
      createBrowserContext,
      disposeBrowserContext,
      createTarget,
    },
    Storage: {
      setCookies,
    },
    close: rootClose,
  })),
}));

vi.mock('../cookie/manager.js', () => ({
  loadLatestTaobaoBuyerCookie,
}));

vi.mock('../cookie/platform-registry.js', () => ({
  getPlatform: vi.fn(() => ({
    checkAccess,
  })),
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

const { ensureWorkerTab, disposeWorkerTab } = await import('./session.js');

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
  runtimeEvaluate
    .mockReset()
    .mockResolvedValue({ result: { value: true } })
    .mockResolvedValueOnce({ result: { value: false } })
    .mockResolvedValueOnce({ result: { value: true } });
  pageNavigate.mockReset().mockResolvedValue({});
  loadEventFired.mockReset().mockResolvedValue({});
  checkAccess.mockReset().mockResolvedValue({ valid: true, accountId: 'buyer' });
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
    expect(checkAccess).toHaveBeenCalledWith('unb=buyer; _m_h5_tk=tk_1', '', { _m_h5_tk: 'tk_1' });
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

  it('淘宝买家 cookie 不可用时快速抛 AUTH_EXPIRED，而不是打开商家账号页面挂起', async () => {
    loadLatestTaobaoBuyerCookie.mockResolvedValue(null);

    await expect(ensureWorkerTab()).rejects.toMatchObject({
      code: 'AUTH_EXPIRED',
    } satisfies Partial<TaobaoError>);
    expect(createTarget).not.toHaveBeenCalled();
    expect(pageNavigate).not.toHaveBeenCalled();
    expect(disposeBrowserContext).toHaveBeenCalledWith({ browserContextId: 'ctx-1' });
  });

  it('无法创建隔离上下文时不会将买家凭据注入默认 Chrome 会话', async () => {
    createBrowserContext.mockResolvedValue({});

    await expect(ensureWorkerTab()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(setCookies).not.toHaveBeenCalled();
    expect(createTarget).not.toHaveBeenCalled();
  });
});

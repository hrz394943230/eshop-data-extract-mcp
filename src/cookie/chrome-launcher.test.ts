import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.fn();
const unref = vi.fn();

vi.mock('node:child_process', () => ({
  spawn,
}));

vi.mock('../config.js', () => ({
  CDP_PORT: 9222,
  CHROME_USER_DATA_DIR: '/tmp/eshop-chrome-test',
  CHROME_PATH: '',
}));

const { launchChrome } = await import('./chrome-launcher.js');

beforeEach(() => {
  spawn.mockReset().mockReturnValue({ unref, on: vi.fn() });
  unref.mockReset();
});

describe('launchChrome', () => {
  it('启动远程调试 Chrome 时不创建默认空白窗口', () => {
    launchChrome();

    expect(spawn).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining([
        '--remote-debugging-port=9222',
        '--user-data-dir=/tmp/eshop-chrome-test',
        '--no-startup-window',
      ]),
      { detached: true, stdio: 'ignore' },
    );
    expect(unref).toHaveBeenCalledOnce();
  });

  it('允许用 ESHOP_MCP_CHROME_PATH 覆盖默认 Chrome 路径', async () => {
    vi.resetModules();
    vi.doMock('../config.js', () => ({
      CDP_PORT: 9222,
      CHROME_USER_DATA_DIR: '/tmp/eshop-chrome-test',
      CHROME_PATH: '/opt/chrome-for-testing/chrome',
    }));
    const { launchChrome: launchWithOverride } = await import('./chrome-launcher.js');
    launchWithOverride();

    expect(spawn).toHaveBeenCalledWith(
      '/opt/chrome-for-testing/chrome',
      expect.any(Array),
      { detached: true, stdio: 'ignore' },
    );
  });
});

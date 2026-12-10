import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.fn();
const unref = vi.fn();

vi.mock('node:child_process', () => ({
  spawn,
}));

vi.mock('../config.js', () => ({
  CDP_PORT: 9222,
  CHROME_USER_DATA_DIR: '/tmp/eshop-chrome-test',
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

  it('交互式登录创建可见窗口', () => {
    launchChrome(0, '/tmp/eshop-interactive', 'interactive');

    expect(spawn).toHaveBeenCalledWith(
      expect.any(String),
      expect.not.arrayContaining(['--no-startup-window', '--headless', '--enable-automation']),
      { detached: true, stdio: 'ignore' },
    );
  });
});

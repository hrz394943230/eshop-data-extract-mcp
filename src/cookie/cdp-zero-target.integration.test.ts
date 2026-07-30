import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import CDP from 'chrome-remote-interface';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

function chromePath(): string {
  switch (process.platform) {
    case 'darwin':
      return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    case 'win32':
      return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    default:
      return '/usr/bin/google-chrome';
  }
}

async function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('无法分配 CDP 测试端口'));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitForBrowser(
  port: number,
  child: ChildProcess,
  stderr: () => string,
): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      await CDP.Version({ port });
      return;
    } catch {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `实验 Chrome 启动后退出（exit=${child.exitCode}, signal=${child.signalCode}）\n${stderr()}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(
    `实验 Chrome 未能在端口 ${port} 启动\n${stderr()}`,
  );
}

async function waitForExit(
  child: ChildProcess,
  timeoutMs = 5_000,
): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

const executable = chromePath();
const canRun = existsSync(executable);

describe.skipIf(!canRun)('CDP zero-target browser integration', () => {
  let child: ChildProcess;
  let profileDir: string;
  let port: number;
  let previousPort: string | undefined;
  let isCdpAvailable: () => Promise<boolean>;
  let openPage: (url: string) => Promise<void>;

  beforeAll(async () => {
    port = await reservePort();
    profileDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'eshop-cdp-zero-target-integration-'),
    );
    previousPort = process.env.CDP_PORT;
    process.env.CDP_PORT = String(port);

    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--no-startup-window',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-default-apps',
      '--disable-extensions',
      '--disable-component-extensions-with-background-pages',
    ];
    if (process.platform === 'linux') {
      args.push('--no-sandbox', '--disable-dev-shm-usage');
    }

    let chromeStderr = '';
    child = spawn(executable, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      chromeStderr = `${chromeStderr}${chunk}`.slice(-8_000);
    });

    await waitForBrowser(port, child, () => chromeStderr);
    ({ isCdpAvailable, openPage } = await import('./cdp.js'));
  }, 20_000);

  afterAll(async () => {
    try {
      const version = await CDP.Version({ port });
      const browser = await CDP({ target: version.webSocketDebuggerUrl });
      try {
        await browser.Browser.close();
      } finally {
        await browser.close().catch(() => {});
      }
    } catch {
      // Browser may already be closed after a failed test.
    }

    if (!(await waitForExit(child))) {
      child.kill('SIGTERM');
      await waitForExit(child);
    }
    await fs.rm(profileDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });

    if (previousPort === undefined) delete process.env.CDP_PORT;
    else process.env.CDP_PORT = previousPort;
  });

  it('识别零 Target Browser 并创建首个页面', async () => {
    expect(await CDP.List({ port })).toHaveLength(0);
    await expect(isCdpAvailable()).resolves.toBe(true);

    await openPage('about:blank');

    const targets = await CDP.List({ port });
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      type: 'page',
      url: 'about:blank',
    });
  });
});

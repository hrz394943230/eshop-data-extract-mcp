import { spawn } from 'node:child_process';
import { CDP_PORT, CHROME_PATH, CHROME_USER_DATA_DIR } from '../config.js';

function chromePath(): string {
  if (CHROME_PATH) return CHROME_PATH;
  switch (process.platform) {
    case 'darwin':
      return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    case 'win32':
      return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    default:
      return '/usr/bin/google-chrome';
  }
}

export function launchMerchantLoginChrome(userDataDir: string, entry: string) {
  const child = spawn(chromePath(), [
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    ...(process.platform === 'win32' ? ['--disable-background-mode'] : []),
    '--restore-last-session',
    entry,
  ], { detached: true, stdio: 'ignore' });
  child.unref();
  return child;
}

export function launchChrome(port = CDP_PORT, userDataDir = CHROME_USER_DATA_DIR,
  mode?: 'headless' | 'interactive', restoreTabs = false) {
  const child = spawn(
    chromePath(),
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      ...(restoreTabs ? [] : ['--no-startup-window']),
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-default-apps',
      ...(mode ? ['--enable-automation', '--restore-last-session', '--eshop-mcp-managed'] : []),
      ...(mode === 'headless' ? ['--headless'] : []),
    ],
    { detached: true, stdio: 'ignore' },
  );
  child.on('error', () => { /* CDP readiness reports launch failures to callers. */ });
  child.unref();
  return child;
}

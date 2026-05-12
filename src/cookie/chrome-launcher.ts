import { spawn } from 'node:child_process';
import { CDP_PORT, CHROME_USER_DATA_DIR } from '../config.js';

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

export function launchChrome(): void {
  const child = spawn(
    chromePath(),
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${CHROME_USER_DATA_DIR}`,
      '--no-startup-window',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-default-apps',
    ],
    { detached: true, stdio: 'ignore' },
  );
  child.unref();
}

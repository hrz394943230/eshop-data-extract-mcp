import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { afterEach, expect, it, vi } from 'vitest';

const roots: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })));
});

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-native-lock-'));
  roots.push(root);
  const merchant = path.join(root, 'chrome-merchant');
  await fs.mkdir(merchant, { recursive: true });
  await fs.writeFile(path.join(merchant, 'DevToolsActivePort'),
    '65530\n/devtools/browser/00000000-0000-0000-0000-000000000000\n');
  vi.stubEnv('ESHOP_MCP_DATA_DIR', root);
  vi.stubEnv('CHROME_USER_DATA_DIR', undefined);
  vi.stubEnv('CDP_PORT', undefined);
  vi.resetModules();
  return { merchant, lock: path.join(merchant, 'eshop-mcp-native-login.lock') };
}

it('does not let an orphaned native login lock block merchant reads', async () => {
  const { lock } = await fixture();
  await fs.mkdir(lock);
  const old = new Date(Date.now() - 60_000);
  await fs.utimes(lock, old, old);

  const { managedChromeEndpoint } = await import('./managed-chrome.js');
  await expect(managedChromeEndpoint('merchant', false)).rejects.toMatchObject({ code: 'CDP_UNAVAILABLE' });
});

it('does not race concurrent merchant platform checks against its own probe', async () => {
  await fixture();
  const { managedChromeEndpoint } = await import('./managed-chrome.js');
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => managedChromeEndpoint('merchant', false)));
  for (const result of results) {
    expect(result).toMatchObject({ status: 'rejected', reason: { code: 'CDP_UNAVAILABLE' } });
  }
});

it('rejects merchant reads while a native login holds a fresh lock', async () => {
  const { merchant, lock } = await fixture();
  const release = await lockfile.lock(path.join(merchant, 'eshop-mcp-native-login'), { realpath: false });
  try {
    const { managedChromeEndpoint } = await import('./managed-chrome.js');
    await expect(managedChromeEndpoint('merchant', false)).rejects.toMatchObject({ code: 'CHROME_NATIVE_LOGIN_PENDING' });
  } finally {
    await release();
  }
});

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

// Import the actual entry point in a fresh process: importing env.ts alone would
// not catch a platform import evaluating config.ts before the environment loader.
describe('entry-point environment initialization', () => {
  it.skipIf(typeof process.loadEnvFile !== 'function')('loads .env before platform configuration and preserves explicit process settings', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-env-order-'));
    try {
      const dataDir = path.join(cwd, 'data');
      await fs.writeFile(path.join(cwd, '.env'), `CDP_PORT=19234\nESHOP_MCP_DATA_DIR=${dataDir}\nESHOP_MCP_CHROME_PATH=/opt/chrome-from-env\nESHOP_MCP_TRUNCATE=true\n`);
      const script = `await import(${JSON.stringify(new URL('./index.ts', import.meta.url).href)});
        const { CDP_PORT, DATA_DIR, CHROME_PATH, CHROME_USER_DATA_DIR, TRUNCATE_OUTPUT } = await import(${JSON.stringify(new URL('./config.ts', import.meta.url).href)});
        process.stdout.write(JSON.stringify({ CDP_PORT, DATA_DIR, CHROME_PATH, CHROME_USER_DATA_DIR, TRUNCATE_OUTPUT }));
        process.exit(0);`;
      for (const port of [undefined, '19235']) {
        const chromeDir = port ? path.join(cwd, 'merchant-override') : undefined;
        const chromePath = port ? path.join(cwd, 'chrome-wrapper') : undefined;
        const { stdout } = await promisify(execFile)(process.execPath,
          ['--import', createRequire(import.meta.url).resolve('tsx'), '--input-type=module', '-e', script], {
            cwd, env: {
              ...process.env, CDP_PORT: port, CHROME_USER_DATA_DIR: chromeDir,
              ESHOP_MCP_CHROME_PATH: chromePath,
              ESHOP_MCP_DATA_DIR: undefined, ESHOP_MCP_TRUNCATE: undefined,
            }, timeout: 15_000,
          });
        expect(JSON.parse(stdout)).toEqual({
          CDP_PORT: port ? Number(port) : 19234,
          DATA_DIR: dataDir,
          CHROME_PATH: chromePath ?? '/opt/chrome-from-env',
          CHROME_USER_DATA_DIR: chromeDir ?? path.join(dataDir, 'chrome-merchant'),
          TRUNCATE_OUTPUT: true,
        });
      }
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });
});

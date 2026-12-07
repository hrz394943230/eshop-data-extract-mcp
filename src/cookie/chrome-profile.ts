import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CdpPageError } from '../cdp/page-errors.js';
import { CHROME_USER_DATA_DIR, DATA_DIR } from '../config.js';

export const buyerProfileDir = path.resolve(DATA_DIR, 'chrome-taobao-buyer');

export function localChromeDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
    case 'win32':
      return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
        'Google', 'Chrome', 'User Data');
    default:
      return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'google-chrome');
  }
}

// Resolve existing ancestors as well, so a new directory beneath a symlink
// cannot be created inside the everyday or other platform's Chrome profile.
async function canonicalPath(dir: string): Promise<string> {
  try {
    return await fs.realpath(dir);
  } catch (error) {
    const parent = path.dirname(dir);
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === dir) throw error;
    return path.join(await canonicalPath(parent), path.basename(dir));
  }
}

function contains(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export async function isolatedChromeProfile(kind: 'buyer' | 'merchant', externalDir?: string): Promise<string> {
  const ownDir = externalDir ?? (kind === 'buyer' ? buyerProfileDir : CHROME_USER_DATA_DIR);
  const otherDir = kind === 'buyer' ? CHROME_USER_DATA_DIR : buyerProfileDir;
  const [profile, other, everyday] = await Promise.all(
    [ownDir, otherDir, localChromeDir()].map(dir => canonicalPath(path.resolve(dir))),
  );
  const inBuyerDirectory = kind === 'merchant' && profile.toLowerCase().split(path.sep).includes('chrome-taobao-buyer');
  if (inBuyerDirectory || [other, everyday].some(dir => contains(dir, profile) || (!externalDir && contains(profile, dir)))) {
    throw new Error('电商 Chrome 配置目录必须与日常 Chrome 和买卖家另一侧的配置目录隔离');
  }
  return profile;
}

async function readProfileEndpoint(dir: string): Promise<URL> {
  const file = path.join(dir, 'DevToolsActivePort');
  if (!(await fs.lstat(file)).isFile()) throw new CdpPageError('CHROME_PROFILE_INVALID');
  const [port, endpoint] = (await fs.readFile(file, 'utf8')).trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      !/^\/devtools\/browser\/[a-f0-9-]+$/i.test(endpoint)) {
    throw new Error('Chrome 调试端点文件无效');
  }
  return new URL(`ws://127.0.0.1:${port}${endpoint}`);
}

export async function chromeProfileEndpoint(dir: string, kind?: 'buyer' | 'merchant'): Promise<URL> {
  const endpoint = await readProfileEndpoint(dir);
  if (kind) {
    const otherDir = kind === 'merchant' ? buyerProfileDir : CHROME_USER_DATA_DIR;
    const other = await readProfileEndpoint(otherDir).catch(() => undefined);
    if (other?.href === endpoint.href) throw new CdpPageError('CHROME_PROFILE_INVALID');
  }
  return endpoint;
}

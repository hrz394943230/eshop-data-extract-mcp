import path from 'node:path';
import fs from 'node:fs/promises';
import { DATA_DIR } from '../config.js';

export function cookieDir(source: string): string {
  return path.join(DATA_DIR, 'cookies', source);
}

export function cookiePath(source: string, accountId: string): string {
  return path.join(cookieDir(source), `${accountId}.json`);
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

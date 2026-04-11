import path from 'node:path';
import fs from 'node:fs/promises';
import { DATA_DIR } from '../config.js';

export function cookieDir(): string {
  return path.join(DATA_DIR, 'cookies');
}

export function cookiePath(accountId: string): string {
  return path.join(cookieDir(), `${accountId}.json`);
}

export function snapshotDir(storeName: string): string {
  return path.join(DATA_DIR, 'snapshots', storeName);
}

export function snapshotPath(storeName: string, date: string): string {
  return path.join(snapshotDir(storeName), `${date}.json`);
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

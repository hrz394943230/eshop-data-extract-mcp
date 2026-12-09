import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { ensureDir } from '../storage/paths.js';

/**
 * Business permission is a platform result, not a login failure. Keep it beside
 * the session store so a denied login is not later reported as "not logged in".
 * This file intentionally contains no Cookie, token or credential material.
 */
export interface PersistedPlatformAccessStatus {
  platform: string;
  status: 'PERMISSION_DENIED';
  code: string;
  accountId?: string;
  updatedAt: string;
}

const platformIdPattern = /^[a-z][a-z0-9_-]*$/;

function statusPath(platformId: string): string {
  if (!platformIdPattern.test(platformId)) throw new Error('invalid platform id');
  return path.join(DATA_DIR, 'cookie-status', `${platformId}.json`);
}

export async function recordPlatformPermissionDenied(
  platformId: string,
  details: { code?: string; accountId?: string } = {},
): Promise<void> {
  const file = statusPath(platformId);
  await ensureDir(path.dirname(file));
  const record: PersistedPlatformAccessStatus = {
    platform: platformId,
    status: 'PERMISSION_DENIED',
    code: details.code ?? 'PERMISSION_DENIED',
    ...(details.accountId ? { accountId: details.accountId } : {}),
    updatedAt: new Date().toISOString(),
  };
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(record, null, 2), { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, file);
}

export async function loadPlatformAccessStatus(platformId: string): Promise<PersistedPlatformAccessStatus | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(statusPath(platformId), 'utf-8'));
  } catch {
    return null;
  }
  const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!record || record.platform !== platformId || record.status !== 'PERMISSION_DENIED' ||
      typeof record.updatedAt !== 'string' || !Number.isFinite(Date.parse(record.updatedAt))) return null;
  return {
    platform: platformId,
    status: 'PERMISSION_DENIED',
    code: typeof record.code === 'string' && record.code.trim() ? record.code : 'PERMISSION_DENIED',
    ...(typeof record.accountId === 'string' && record.accountId.trim() ? { accountId: record.accountId } : {}),
    updatedAt: record.updatedAt,
  };
}

export async function clearPlatformAccessStatus(platformId: string): Promise<void> {
  try {
    await fs.unlink(statusPath(platformId));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

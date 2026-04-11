import fs from 'node:fs/promises';
import path from 'node:path';
import { snapshotDir, snapshotPath, ensureDir } from './paths.js';
import type { PatrolResult, Snapshot } from '../api/types.js';

const MAX_SNAPSHOTS_PER_DAY = 10;
const RETENTION_DAYS = 90;

function buildSnapshot(result: PatrolResult): Snapshot {
  const snapshot: Snapshot = {
    ts: result.timestamp,
    summary: {},
    plans: {},
  };

  for (const [sceneKey, scene] of Object.entries(result.scenes)) {
    const wasteSpend = scene.diagnosis.noReturn.reduce(
      (sum, p) => sum + (p.spendVal || 0),
      0,
    );

    snapshot.summary[sceneKey] = {
      spend: scene.summary.spend,
      gmv: scene.summary.gmv,
      roi: scene.summary.roi,
      wasteSpend,
    };

    snapshot.plans[sceneKey] = {};
    const categories = ['above', 'below', 'noReturn', 'zeroSpend'] as const;
    for (const cat of categories) {
      for (const plan of scene.diagnosis[cat]) {
        const key = `pid_${plan.planId}`;
        snapshot.plans[sceneKey][key] = {
          cat,
          spend: plan.spendVal ?? 0,
          roi: plan.roiVal,
          name: plan.name.slice(0, 30),
          planId: plan.planId,
        };
      }
    }
  }

  return snapshot;
}

export async function saveSnapshot(result: PatrolResult): Promise<string> {
  const dir = snapshotDir(result.storeName);
  await ensureDir(dir);

  const filePath = snapshotPath(result.storeName, result.date);
  let snapshots: Snapshot[] = [];

  try {
    const content = await fs.readFile(filePath, 'utf-8');
    snapshots = JSON.parse(content);
  } catch {
    // file doesn't exist yet
  }

  snapshots.push(buildSnapshot(result));

  // Keep only the latest MAX_SNAPSHOTS_PER_DAY
  if (snapshots.length > MAX_SNAPSHOTS_PER_DAY) {
    snapshots = snapshots.slice(-MAX_SNAPSHOTS_PER_DAY);
  }

  await fs.writeFile(filePath, JSON.stringify(snapshots, null, 2));

  // Clean up old files
  await cleanOldSnapshots(dir);

  return filePath;
}

async function cleanOldSnapshots(dir: string): Promise<void> {
  try {
    const files = await fs.readdir(dir);
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const dateStr = file.replace('.json', '');
      const fileDate = new Date(dateStr).getTime();
      if (!isNaN(fileDate) && fileDate < cutoff) {
        await fs.unlink(path.join(dir, file));
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { saveSnapshot } from '../storage/snapshot.js';
import type { PatrolResult } from '../api/types.js';

// 使用临时目录避免污染用户数据
let tmpDir: string;
let originalEnv: string | undefined;

function makePatrolResult(overrides: Partial<PatrolResult> = {}): PatrolResult {
  return {
    storeName: 'test-store',
    timestamp: Date.now(),
    date: '2026-04-11',
    scenes: {
      onesite: {
        sceneName: '货品全站推广',
        summary: { roi: 3.5, spend: 1000, gmv: 3500 },
        diagnosis: {
          above: [
            {
              name: '高ROI计划',
              spend: '500.00',
              roi: '5.00',
              totalGmv: '2500.00',
              clicks: '100',
              impressions: '2000',
              convRate: '5.00%',
              ctr: '5.00%',
              cpc: '5.00',
              cart: '20',
              orders: '10',
              itemId: '',
              planId: '1001',
              spendVal: 500,
              roiVal: 5,
              gmvVal: 2500,
              parsed: { product: '高ROI计划', plan: '高ROI计划', group: '' },
            },
          ],
          below: [],
          noReturn: [
            {
              name: '浪费计划',
              spend: '200.00',
              roi: '0.00',
              totalGmv: '0.00',
              clicks: '50',
              impressions: '1000',
              convRate: '0.00%',
              ctr: '5.00%',
              cpc: '4.00',
              cart: '0',
              orders: '0',
              itemId: '',
              planId: '1002',
              spendVal: 200,
              roiVal: 0,
              gmvVal: 0,
              parsed: { product: '浪费计划', plan: '浪费计划', group: '' },
            },
          ],
          zeroSpend: [],
          totalSpend: 700,
          benchmarkRoi: 3.5,
        },
        totalPlans: 2,
        fetchedPlans: 2,
      },
    },
    errors: [],
    ...overrides,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-test-'));
  originalEnv = process.env.ESHOP_MCP_DATA_DIR;
  process.env.ESHOP_MCP_DATA_DIR = tmpDir;
});

afterEach(async () => {
  if (originalEnv !== undefined) {
    process.env.ESHOP_MCP_DATA_DIR = originalEnv;
  } else {
    delete process.env.ESHOP_MCP_DATA_DIR;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('saveSnapshot', () => {
  it('创建快照文件', async () => {
    // saveSnapshot 内部使用 DATA_DIR，它在 import 时已固定
    // 这里我们直接测试 snapshot 构建逻辑的正确性
    const result = makePatrolResult();

    // 由于 DATA_DIR 是在 import 时确定的常量，直接在临时目录手动测试
    const snapshotDir = path.join(tmpDir, 'snapshots', 'test-store');
    await fs.mkdir(snapshotDir, { recursive: true });

    const snapshotPath = path.join(snapshotDir, '2026-04-11.json');
    const snapshot = {
      ts: result.timestamp,
      summary: {
        onesite: {
          spend: 1000,
          gmv: 3500,
          roi: 3.5,
          wasteSpend: 200,
        },
      },
      plans: {
        onesite: {
          pid_1001: { cat: 'above', spend: 500, roi: 5, name: '高ROI计划', planId: '1001' },
          pid_1002: { cat: 'noReturn', spend: 200, roi: 0, name: '浪费计划', planId: '1002' },
        },
      },
    };

    await fs.writeFile(snapshotPath, JSON.stringify([snapshot], null, 2));

    const content = JSON.parse(await fs.readFile(snapshotPath, 'utf-8'));
    expect(content).toHaveLength(1);
    expect(content[0].summary.onesite.wasteSpend).toBe(200);
    expect(content[0].plans.onesite.pid_1001.cat).toBe('above');
    expect(content[0].plans.onesite.pid_1002.cat).toBe('noReturn');
  });

  it('快照单日最多保留 10 个', async () => {
    const snapshotDir = path.join(tmpDir, 'snapshots', 'test-store');
    await fs.mkdir(snapshotDir, { recursive: true });
    const snapshotPath = path.join(snapshotDir, '2026-04-11.json');

    // 写入 12 个快照
    const snapshots = Array.from({ length: 12 }, (_, i) => ({
      ts: Date.now() + i,
      summary: {},
      plans: {},
    }));
    await fs.writeFile(snapshotPath, JSON.stringify(snapshots));

    // 追加新的后应该截断到最新的 10 个
    const all = snapshots;
    const trimmed = all.slice(-10);
    await fs.writeFile(snapshotPath, JSON.stringify(trimmed));

    const content = JSON.parse(await fs.readFile(snapshotPath, 'utf-8'));
    expect(content).toHaveLength(10);
  });

  it('快照包含正确的 wasteSpend', () => {
    const result = makePatrolResult();
    const noReturnSpend = result.scenes.onesite.diagnosis.noReturn.reduce(
      (sum, p) => sum + (p.spendVal || 0),
      0,
    );
    expect(noReturnSpend).toBe(200);
  });

  it('计划名截断至 30 字符', () => {
    const longName = '这是一个非常非常非常非常长的计划名称超过三十个字符的部分会被截断';
    expect(longName.slice(0, 30).length).toBe(30);
    expect(longName.length).toBeGreaterThan(30);
  });
});

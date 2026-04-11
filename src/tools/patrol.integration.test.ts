/**
 * patrol_store 集成测试
 * 需要已登录的 cookie 才能运行，跳过条件：无有效 cookie
 *
 * 运行方式：
 *   npx vitest run src/tools/patrol.integration.test.ts
 */

import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import { patrolStoreTool } from './patrol.js';
import { loadLatestCookie } from '../cookie/manager.js';

const hasCookie = await loadLatestCookie().then((c) => !!c).catch(() => false);

describe.skipIf(!hasCookie)('patrol_store 集成测试', () => {
  it('三场景并行拉取并返回诊断摘要 + 快照路径', async () => {
    const result = await patrolStoreTool({
      scenes: ['onesite', 'search', 'display'],
    });

    // storeName 自动从 accountId 提取
    expect(result.storeName).toBeTruthy();
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(result.timestamp).toBeGreaterThan(0);
    expect(result.snapshotPath).toBeTruthy();

    // 至少有一个场景成功
    const sceneKeys = Object.keys(result.scenes);
    expect(sceneKeys.length + result.errors.length).toBe(3);
    expect(sceneKeys.length).toBeGreaterThan(0);

    for (const [key, scene] of Object.entries(result.scenes)) {
      // summary 结构
      expect(scene.summary).toHaveProperty('roi');
      expect(scene.summary).toHaveProperty('spend');
      expect(scene.summary).toHaveProperty('gmv');
      expect(typeof scene.summary.roi).toBe('number');

      // diagnosis 摘要结构（计数而非完整计划列表）
      expect(typeof scene.diagnosis.aboveCount).toBe('number');
      expect(typeof scene.diagnosis.belowCount).toBe('number');
      expect(typeof scene.diagnosis.noReturnCount).toBe('number');
      expect(typeof scene.diagnosis.zeroSpendCount).toBe('number');
      expect(typeof scene.diagnosis.totalSpend).toBe('number');
      expect(typeof scene.diagnosis.benchmarkRoi).toBe('number');

      // 分类计划总数 <= fetchedPlans
      const classifiedCount =
        scene.diagnosis.aboveCount +
        scene.diagnosis.belowCount +
        scene.diagnosis.noReturnCount +
        scene.diagnosis.zeroSpendCount;
      expect(classifiedCount).toBeLessThanOrEqual(scene.fetchedPlans);
    }
  }, 60_000);

  it('快照文件包含完整数据', async () => {
    const result = await patrolStoreTool({
      scenes: ['onesite'],
    });

    const content = await fs.readFile(result.snapshotPath, 'utf-8');
    const snapshots = JSON.parse(content);
    expect(Array.isArray(snapshots)).toBe(true);
    expect(snapshots.length).toBeGreaterThan(0);

    const latest = snapshots[snapshots.length - 1];
    expect(latest).toHaveProperty('ts');
    expect(latest).toHaveProperty('summary');
    expect(latest).toHaveProperty('plans');
  }, 60_000);
});

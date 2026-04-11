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

let lastStoreName = '';

describe.skipIf(!hasCookie)('patrol_store 集成测试', () => {
  it('三场景并行拉取并返回完整诊断结果', async () => {
    const result = await patrolStoreTool({
      scenes: ['onesite', 'search', 'display'],
    });
    lastStoreName = result.storeName;

    // storeName 自动从 accountId 提取
    expect(result.storeName).toBeTruthy();
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(result.timestamp).toBeGreaterThan(0);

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

      // diagnosis 结构
      expect(scene.diagnosis).toHaveProperty('above');
      expect(scene.diagnosis).toHaveProperty('below');
      expect(scene.diagnosis).toHaveProperty('noReturn');
      expect(scene.diagnosis).toHaveProperty('zeroSpend');
      expect(typeof scene.diagnosis.totalSpend).toBe('number');
      expect(typeof scene.diagnosis.benchmarkRoi).toBe('number');

      // 分类计划总数 = fetchedPlans
      const classifiedCount =
        scene.diagnosis.above.length +
        scene.diagnosis.below.length +
        scene.diagnosis.noReturn.length +
        scene.diagnosis.zeroSpend.length;
      expect(classifiedCount).toBeLessThanOrEqual(scene.fetchedPlans);

      // 每个计划的字段完整性
      const allPlans = [
        ...scene.diagnosis.above,
        ...scene.diagnosis.below,
        ...scene.diagnosis.noReturn,
        ...scene.diagnosis.zeroSpend,
      ];
      for (const plan of allPlans.slice(0, 3)) {
        expect(plan).toHaveProperty('name');
        expect(plan).toHaveProperty('spend');
        expect(plan).toHaveProperty('roi');
        expect(plan).toHaveProperty('totalGmv');
        expect(plan).toHaveProperty('planId');
        expect(plan).toHaveProperty('parsed');
        expect(plan.parsed).toHaveProperty('product');
      }
    }
  }, 60_000);

  it('快照文件已写入', async () => {
    // saveSnapshot 是非阻塞的，等待写入完成
    await new Promise((r) => setTimeout(r, 500));

    const today = new Date().toISOString().slice(0, 10);
    const os = await import('node:os');
    const path = await import('node:path');
    const dataDir = process.env.ESHOP_MCP_DATA_DIR || path.join(os.homedir(), '.eshop-mcp');
    const snapshotPath = path.join(dataDir, 'snapshots', lastStoreName, `${today}.json`);

    const content = await fs.readFile(snapshotPath, 'utf-8');
    const snapshots = JSON.parse(content);
    expect(Array.isArray(snapshots)).toBe(true);
    expect(snapshots.length).toBeGreaterThan(0);

    const latest = snapshots[snapshots.length - 1];
    expect(latest).toHaveProperty('ts');
    expect(latest).toHaveProperty('summary');
    expect(latest).toHaveProperty('plans');
  });
});

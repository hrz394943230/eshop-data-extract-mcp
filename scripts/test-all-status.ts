import { patrolStoreTool } from '../src/tools/patrol.js';

const result = await patrolStoreTool({
  storeName: 'test-all-status',
  scenes: ['onesite', 'search', 'display'],
  statusList: ['start', 'pause', 'idle', 'end', 'delete'],
});

for (const [key, scene] of Object.entries(result.scenes)) {
  console.log(`${scene.sceneName} (${key}): 总数=${scene.totalPlans}, 拉取=${scene.fetchedPlans}`);
  console.log(`  汇总: ROI=${scene.summary.roi}, 花费=${scene.summary.spend}, GMV=${scene.summary.gmv}`);
  if (scene.fetchedPlans > 0) {
    console.log(`  前3个计划:`);
    const allPlans = [
      ...scene.diagnosis.above,
      ...scene.diagnosis.below,
      ...scene.diagnosis.noReturn,
      ...scene.diagnosis.zeroSpend,
    ];
    for (const p of allPlans.slice(0, 3)) {
      console.log(`    - ${p.name} | 花费=${p.spend} ROI=${p.roi} GMV=${p.totalGmv}`);
    }
  }
  console.log('');
}

if (result.errors.length > 0) {
  console.log('错误:', result.errors);
}

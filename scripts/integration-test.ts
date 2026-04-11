/**
 * 集成测试脚本
 * 用法：
 *   npx tsx scripts/integration-test.ts login      # 第一步：登录
 *   npx tsx scripts/integration-test.ts patrol      # 第二步：巡店
 *   npx tsx scripts/integration-test.ts refresh     # 刷新 cookie
 */

const cmd = process.argv[2];

async function runLogin() {
  const { loginTool } = await import('../src/tools/login.js');
  console.log('🔐 启动登录流程...');
  console.log('   将自动打开 Chrome，请在浏览器中登录阿里妈妈');
  console.log('   登录成功后会自动检测并提取 cookie\n');

  const result = await loginTool();
  console.log('登录结果:', JSON.stringify(result, null, 2));
}

async function runPatrol() {
  const { patrolStoreTool } = await import('../src/tools/patrol.js');
  console.log('🔍 开始巡店...\n');

  const start = Date.now();
  const result = await patrolStoreTool({
    storeName: 'integration-test',
    scenes: ['onesite', 'search', 'display'],
  });
  const elapsed = ((Date.now() - start) / 1000).toFixed(1);

  console.log(`✅ 巡店完成 (${elapsed}s)\n`);
  console.log('店铺:', result.storeName);
  console.log('日期:', result.date);
  console.log('');

  for (const [key, scene] of Object.entries(result.scenes)) {
    console.log(`━━━ ${scene.sceneName} (${key}) ━━━`);
    console.log(`  汇总: ROI=${scene.summary.roi}, 花费=${scene.summary.spend}, GMV=${scene.summary.gmv}`);
    console.log(`  计划: 总数=${scene.totalPlans}, 已拉取=${scene.fetchedPlans}`);
    console.log(`  诊断:`);
    console.log(`    高效 (above):    ${scene.diagnosis.above.length} 个`);
    console.log(`    低效 (below):    ${scene.diagnosis.below.length} 个`);
    console.log(`    零回报 (noReturn): ${scene.diagnosis.noReturn.length} 个`);
    console.log(`    零花费 (zeroSpend): ${scene.diagnosis.zeroSpend.length} 个`);
    console.log(`    有效花费合计: ${scene.diagnosis.totalSpend.toFixed(2)}`);
    console.log(`    基准ROI: ${scene.diagnosis.benchmarkRoi}`);
    console.log('');
  }

  if (result.errors.length > 0) {
    console.log('⚠️ 错误:');
    for (const err of result.errors) {
      console.log(`  ${err.scene}: ${err.error}`);
    }
  }

  // 打印完整 JSON 到文件
  const fs = await import('node:fs/promises');
  const outPath = './integration-test-output.json';
  await fs.writeFile(outPath, JSON.stringify(result, null, 2));
  console.log(`📄 完整结果已写入 ${outPath}`);
}

async function runRefresh() {
  const { refreshCookieTool } = await import('../src/tools/refresh-cookie.js');
  console.log('🔄 刷新 cookie...\n');

  const result = await refreshCookieTool();
  console.log('刷新结果:', JSON.stringify(result, null, 2));
}

async function main() {
  if (!cmd || !['login', 'patrol', 'refresh'].includes(cmd)) {
    console.log('用法:');
    console.log('  npx tsx scripts/integration-test.ts login    # 登录');
    console.log('  npx tsx scripts/integration-test.ts patrol   # 巡店');
    console.log('  npx tsx scripts/integration-test.ts refresh  # 刷新cookie');
    process.exit(1);
  }

  try {
    if (cmd === 'login') await runLogin();
    else if (cmd === 'patrol') await runPatrol();
    else if (cmd === 'refresh') await runRefresh();
  } catch (err) {
    console.error('❌ 失败:', err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

main();

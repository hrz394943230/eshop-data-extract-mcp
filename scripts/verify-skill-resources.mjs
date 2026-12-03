import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parse as parseYaml } from 'yaml';

const project = fileURLToPath(new URL('../', import.meta.url));
const namespace = 'io.github.hrz394943230.eshop-mcp';
const packages = [
  ['product-diagnosis', ["references/taobao-product.md"]],
  ['competitor-analysis', ["references/taobao-comparison.md"]],
  ['ad-performance-diagnosis', []],
  ['business-anomaly-diagnosis', []],
  ['business-review', []],
  ['keyword-analysis', []],
  ['audience-analysis', []],
  ['market-opportunity-analysis', []],
  ['creative-content-evaluation', []],
  ['pre-sales-inquiry-diagnosis', []],
  ['product-operations-risk', []],
];
const publishedFiles = packages.flatMap(([name, references]) =>
  ['SKILL.md', ...references].map(path => `skills/${name}/${path}`));

async function checkServer(entry, directory) {
  const client = new Client({ name: 'eshop-skill-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: directory,
    env: {
      ESHOP_MCP_DATA_DIR: join(directory, 'empty-cache'),
    },
  });
  try {
    await client.connect(transport);
    assert.deepEqual(client.getServerCapabilities()?.resources, {
      subscribe: true,
      listChanged: true,
    });
    const { resources } = await client.listResources();
    const byUri = new Map(resources.map(resource => [resource.uri, resource]));
    const expectedUris = packages.flatMap(([name, references]) => {
      const root = `skill://${namespace}/${name}`;
      return [root, ...['SKILL.md', ...references].map(path => `${root}/${path}`)];
    });
    assert.deepEqual(resources.map(({ uri }) => uri).sort(), expectedUris.sort());

    for (const [name, references] of packages) {
      const root = `skill://${namespace}/${name}`;
      const expectedEntry = await readFile(join(project, 'skills', name, 'SKILL.md'), 'utf8');
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(expectedEntry)?.[1];
      assert.ok(frontmatter, `Missing frontmatter for ${name}`);
      const metadata = parseYaml(frontmatter);
      assert.equal(metadata.name, name);
      assert.match(expectedEntry, /\p{Script=Han}/u);
      assert.deepEqual(byUri.get(root), {
        uri: root,
        name,
        description: metadata.description,
        mimeType: 'text/markdown',
        annotations: { audience: ['assistant'] },
        _meta: { source: 'resources' },
      });
      assert.deepEqual(await client.readResource({ uri: root }), {
        contents: [{ uri: root, mimeType: 'text/markdown', text: expectedEntry }],
      });

      for (const path of ['SKILL.md', ...references]) {
        const uri = `${root}/${path}`;
        assert.deepEqual(byUri.get(uri), { uri, name: path, mimeType: 'text/markdown' });
        const text = await readFile(join(project, 'skills', name, path), 'utf8');
        assert.deepEqual(await client.readResource({ uri }), {
          contents: [{ uri, mimeType: 'text/markdown', text }],
        });
      }
    }

    const knownUri = expectedUris[0];
    const unknownUri = `skill://${namespace}/product-diagnosis/references/unlisted.md`;
    await client.subscribeResource({ uri: knownUri });
    await client.unsubscribeResource({ uri: knownUri });
    await assert.rejects(client.subscribeResource({ uri: unknownUri }), /not found/);
    await assert.rejects(client.readResource({ uri: unknownUri }), /not found/);

    const { tools } = await client.listTools();
    for (const name of ['tb_search', 'tb_item_detail', 'check_login_status', 'wxt_get_scene_summary', 'wxt_list_campaign_page', 'taobao_databank_get_consumer_assets', 'taobao_star_get_order_effect', 'dmp_insight_list_promoted_items']) {
      assert.ok(tools.some(tool => tool.name === name), `Missing existing tool ${name}`);
    }
    for (const name of ['get_wxt_overview', 'get_wxt_plans', 'tb_search_current_page', 'taobao_databank_read_current_consumer_assets']) {
      assert.ok(!tools.some(tool => tool.name === name), `Removed tool exposed: ${name}`);
    }
    const status = await client.callTool({ name: 'check_login_status', arguments: { platform: 'taobao' } });
    assert.ok(!status.isError);
    const [taobao] = JSON.parse(status.content[0].text).platforms;
    assert.equal(taobao.platform, 'taobao');
    assert.equal(taobao.status, 'NOT_FOUND');
  } finally {
    await transport.close();
  }
}

const directory = await mkdtemp(join(tmpdir(), 'eshop-skills-'));
try {
  const npm = process.env.npm_execpath;
  assert.ok(npm, 'Run via npm run test:skills');
  const [tarball] = JSON.parse(execFileSync(process.execPath, [
    npm, 'pack', '--json', '--pack-destination', directory,
  ], { cwd: project, encoding: 'utf8' }));
  for (const path of ['docs/tool-contracts/databank-native.md', 'docs/tool-contracts/taobao-star-native.md', 'docs/tool-restoration-decision.md']) {
    assert.ok(tarball.files.some(file => file.path === path), `Missing packaged contract ${path}`);
  }
  const packedSkills = tarball.files.map(({ path }) => path).filter(path => path.startsWith('skills/'));
  assert.deepEqual(packedSkills.sort(), publishedFiles.sort());

  await checkServer(join(project, 'dist/index.js'), directory);
  console.log('PASS built MCP server: 11 skills, UTF-8 resources and existing tools');

  execFileSync(process.execPath, [
    npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-online',
    '--prefix', directory, join(directory, tarball.filename),
  ], { cwd: directory, stdio: 'inherit' });
  const installedEntry = join(directory, 'node_modules/eshop-mcp/dist/index.js');
  await checkServer(installedEntry, directory);
  console.log('PASS npm-installed MCP server: exact package contents, same resources and existing tools');

  const smcpProbe = process.env.ESHOP_SMCP_SKILL_PROBE;
  if (smcpProbe) {
    execFileSync(smcpProbe, [process.execPath, installedEntry], { cwd: directory, stdio: 'inherit' });
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}

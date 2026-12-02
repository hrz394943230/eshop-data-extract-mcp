import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectBrowserTarget } from '../src/cookie/cdp.ts';

const port = process.env.CDP_PORT ?? '9222';

const browser = await connectBrowserTarget();
let tabId;
try {
  const { targetInfos } = await browser.Target.getTargets();
  const pages = targetInfos.filter(target => target.type === 'page' && !target.subtype);
  const selectedTab = process.env.SYCM_UAT_TAB_ID;
  const matches = pages.filter(target => new URL(target.url).origin === 'https://sycm.taobao.com' &&
    (selectedTab === undefined || target.targetId === selectedTab));
  assert.equal(matches.length, 1, 'One 生意参谋 report tab is required');
  tabId = matches[0].targetId;
} finally {
  await browser.close();
}

const client = new Client({ name: 'sycm-live-uat', version: '1.0.0' });
const terminalCodes = new Set(['AUTH_EXPIRED', 'AUTH_UNVERIFIED', 'IDENTITY_MISMATCH', 'SESSION_REQUIRED', 'PLATFORM_VERIFICATION', 'PAGE_CHANGED']);
const day = /^\d{4}-\d{2}-\d{2}$/;
let storeId;
let accountId;
let checkFailure = false;
const emit = result => console.log(JSON.stringify(result));

function unpack(response) {
  const first = response.content?.[0];
  return response.structuredContent ?? (first?.type === 'text' ? JSON.parse(first.text) : undefined);
}

async function check(name, more = {}, verify = () => {}) {
  const response = await client.callTool({ name, arguments: { tab_id: tabId, ...more } });
  let data;
  try {
    data = unpack(response);
  } catch {
    data = undefined;
  }
  if (response.isError || !data) {
    const code = typeof data?.code === 'string' ? data.code : 'INVALID_TOOL_RESPONSE';
    emit({ tool: name, outcome: 'error', code });
    if (terminalCodes.has(code)) throw Error(code);
    if (code !== 'PERMISSION_DENIED') checkFailure = true;
    return;
  }

  try {
    assert.equal(data.tab_id, tabId, 'tab');
    assert.equal(data.account_id, accountId, 'account');
    if (data.store_id) {
      storeId ??= data.store_id;
      assert.equal(data.store_id, storeId, 'store');
    }
    verify(data);
  } catch (error) {
    const check = ['tab', 'account', 'store'].includes(error.message) ? error.message : 'business_contract';
    emit({ tool: name, outcome: 'assertion_failed', check });
    if (check !== 'business_contract') throw Error('UAT_SCOPE_MISMATCH');
    checkFailure = true;
    return;
  }

  const rows = data.rows ?? data.categories ?? null;
  const metrics = Array.isArray(data.metrics) ? data.metrics.length
    : data.metrics ? Object.values(data.metrics).filter(value => value !== null).length : null;
  emit({ tool: name, outcome: data.status ?? 'ok', rows: rows?.length ?? null, metric_count: metrics,
    traffic: data.traffic?.status, trade: data.trade?.status });
  if (data.status === 'unrecognized') checkFailure = true;
  return data;
}

function checkWindow(value) {
  assert.match(value.start_date, day);
  assert.match(value.end_date, day);
  assert.ok(value.start_date <= value.end_date);
}

try {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    env: { CDP_PORT: port, ...(process.env.ESHOP_MCP_DATA_DIR && { ESHOP_MCP_DATA_DIR: process.env.ESHOP_MCP_DATA_DIR }) },
    stderr: 'ignore',
  }));
  const login = await client.callTool({name:'login', arguments:{platform:'taobao_tmall', primary_platform:'sycm', platforms:['sycm']}});
  const registered = unpack(login);
  emit({ tool: 'login', outcome: registered?.success ? 'registered' : 'error', code: registered?.code ?? null });
  if (!registered?.success) throw Error(registered?.code ?? 'LOGIN_INCOMPLETE');
  accountId = registered.platforms.find(p => p.platform === 'sycm')?.identity?.accountId;
  assert.ok(accountId);

  if (process.argv.includes('--register-only')) process.exitCode = 0;
  else {
    const profile = await check('sycm_get_shop_profile', {}, value => assert.ok(value.store_id));
    await check('sycm_get_shop_realtime_overview', {}, value => assert.match(value.date, day));
    const daily = await check('sycm_get_shop_daily_trend', {}, value => {
      assert.match(value.latest_available_date, day);
      assert.match(value.requested_end_date, day);
      const dates = value.rows.map(row => row.date);
      assert.equal(new Set(dates).size, dates.length);
      assert.ok(dates.every(date => day.test(date) && date <= value.requested_end_date));
    });
    const endDate = daily?.latest_available_date;
    const explicitDay = endDate ? { end_date: endDate } : {};
    await check('sycm_get_shop_daily_core_metrics', explicitDay, value => {
      checkWindow(value);
      assert.equal(value.start_date, value.end_date);
      if (endDate) assert.equal(value.end_date, endDate);
    });
    for (const period of ['day', 'recent7', 'recent30']) {
      await check('sycm_get_shop_period_overview', { ...explicitDay, period }, value => {
        checkWindow(value);
        assert.equal(value.period, period);
        if (endDate) assert.equal(value.end_date, endDate);
      });
    }
    await check('sycm_get_shop_traffic_sources', { ...explicitDay, limit: 5 }, checkWindow);
    const ranking = await check('sycm_get_shop_product_ranking', { ...explicitDay, page_size: 5 }, value => {
      checkWindow(value);
      assert.ok(value.rows.length <= 5);
    });
    const item = ranking?.rows?.[0]?.item_id;
    if (item) {
      await check('sycm_get_product_overview', { ...explicitDay, item_id: item }, value => {
        checkWindow(value);
        assert.equal(value.item_id, item);
      });
      await check('sycm_list_product_skus', { ...explicitDay, item_id: item, page_size: 5 }, value => {
        checkWindow(value);
        assert.equal(value.item_id, item);
        assert.ok(value.rows.length <= 5);
      });
    } else emit({ group: 'product', outcome: 'no_authorized_sample' });
    const market = await check('sycm_list_market_categories', { limit: 100,
      ...(profile?.main_category_name && { query: profile.main_category_name }) });
    const category = market?.categories?.find(value => value.level !== 'first' &&
      value.parent_category_id === profile?.main_category_id)?.category_id;
    if (category) await check('sycm_get_market_category_overview', { category_id: category }, value => {
      checkWindow(value);
      assert.equal(value.category_id, category);
    });
    else emit({ group: 'market', outcome: 'no_authorized_sample' });
    if (checkFailure) process.exitCode = 1;
  }
} catch (error) {
  const code = typeof error.message === 'string' && /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'UAT_RUN_FAILED';
  emit({ outcome: 'stopped', code });
  process.exitCode = code === 'PLATFORM_VERIFICATION' || code === 'AUTH_EXPIRED' ? 2 : 1;
} finally {
  await client.close();
}

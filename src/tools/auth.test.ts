import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
vi.mock('../cookie/group-login.js', () => ({ loginMerchantGroup: vi.fn(), latestTaobaoMerchantLogin: vi.fn() }));
vi.mock('../cookie/manager.js', () => ({ captureBrowserPlatformSession: vi.fn(), taobaoLogin: vi.fn() }));
vi.mock('./check-cookie-status.js', () => ({ checkPlatformStatuses: vi.fn() }));
import { latestTaobaoMerchantLogin, loginMerchantGroup } from '../cookie/group-login.js';
import { captureBrowserPlatformSession, taobaoLogin } from '../cookie/manager.js';
import { checkPlatformStatuses } from './check-cookie-status.js';
import { exposedPlatformIds } from '../platform-exposure.js';
import { registerAuthTools } from './auth.js';
let server: McpServer;
let client: Client;
const decode = (result: any) => result.structuredContent ?? JSON.parse(result.content[0].text);
beforeEach(async () => {
  vi.clearAllMocks();
  server = new McpServer({ name: 'auth-test', version: '1' });
  registerAuthTools(server);
  client = new Client({ name: 'auth-test-client', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterEach(async () => { await client.close(); await server.close(); });
describe('unified MCP authentication', () => {
  it('exposes exactly two tools with no tab selectors', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).sort()).toEqual(['check_login_status', 'login']);
    for (const tool of tools) {
      expect(tool.inputSchema.properties).not.toHaveProperty('tab_id');
      expect(tool.inputSchema.properties).not.toHaveProperty('tab_ids');
      expect(tool.inputSchema.properties).not.toHaveProperty('expected_account_id');
    }
  });
  it.each([
    { platform: 'wxt' }, { platform: 'taobao_tmall', platforms: ['taobao'] },
    { platform: 'douyin', primary_platform: 'wxt' }, { platform: 'taobao_tmall', reuse_local_chrome: false },
    { platform: 'taobao', expected_account_id: 'buyer' }, { platform: 'douyin', tab_ids: {} },
    { platform: 'douyin', tab_id: 'private-tab' }, { platform: 'douyin', platforms: [] },
  ])('rejects invalid login before accessing the browser: %j', async arguments_ => {
    expect((await client.callTool({ name: 'login', arguments: arguments_ })).isError).toBe(true);
    expect(loginMerchantGroup).not.toHaveBeenCalled(); expect(taobaoLogin).not.toHaveBeenCalled();
  });
  it('dispatches the group and resumes without exposing internal tabs, preserving partial results', async () => {
    vi.mocked(loginMerchantGroup).mockResolvedValue({ group: 'taobao_tmall', success: false, status: 'partial', message: 'verification',
      platforms: [{ platform: 'wxt', status: 'ready', identity: { accountId: 'a' }, message: 'ok', tab_id: 'private-tab' },
        { platform: 'dmp', status: 'needs_verification', message: 'verify' }], pending_platforms: [], tab_ids: { wxt: 'private-tab' } });
    const request = { name: 'login', arguments: { platform: 'taobao_tmall', primary_platform: 'wxt', platforms: ['wxt', 'dmp'] } };
    const first = decode(await client.callTool(request));
    expect(first).toMatchObject({ platform: 'taobao_tmall', success: false, status: 'partial', platforms: [{ platform: 'wxt', status: 'ready' }, { status: 'needs_verification' }] });
    expect(JSON.stringify(first)).not.toContain('private-tab');
    await client.callTool(request);
    expect(loginMerchantGroup).toHaveBeenLastCalledWith({ group: 'taobao_tmall', primary_platform: 'wxt', platforms: ['wxt', 'dmp'] });
    expect(taobaoLogin).not.toHaveBeenCalled();
  });
  it('keeps buyer login on the isolated buyer path', async () => {
    vi.mocked(taobaoLogin).mockResolvedValue({ success: false, accountId: '', status: 'waiting_for_verification', message: 'verify', platforms: [] });
    const result = decode(await client.callTool({ name: 'login', arguments: { platform: 'taobao', reuse_local_chrome: true } }));
    expect(result.status).toBe('waiting_for_verification');
    expect(taobaoLogin).toHaveBeenCalledWith({ reuseLocalChrome: true });
    expect(loginMerchantGroup).not.toHaveBeenCalled();
  });
  it('checks only selected children and rejects a child from another system', async () => {
    vi.mocked(checkPlatformStatuses).mockResolvedValue([{ platform: 'wxt', status: 'VALID' }]);
    const result = decode(await client.callTool({ name: 'check_login_status', arguments: { platform: 'taobao_tmall', platforms: ['wxt'] } }));
    expect(result.platforms).toEqual([{ platform: 'wxt', status: 'VALID' }]);
    expect(checkPlatformStatuses).toHaveBeenCalledWith(['wxt']);
    expect((await client.callTool({ name: 'check_login_status', arguments: { platform: 'douyin', platforms: ['wxt'] } })).isError).toBe(true);
    expect(loginMerchantGroup).not.toHaveBeenCalled();
  });
  it.each(['jd', 'pdd', 'xiaohongshu'])('rejects unopened ecosystem %s', async platform => {
    for (const name of ['login', 'check_login_status']) {
      expect((await client.callTool({ name, arguments: { platform } })).isError).toBe(true);
    }
    expect(captureBrowserPlatformSession).not.toHaveBeenCalled();
    expect(checkPlatformStatuses).not.toHaveBeenCalled();
    expect(loginMerchantGroup).not.toHaveBeenCalled();
  });
  it.each(['jd_shop', 'pdd_ads', 'xhs_pgy'])('rejects unopened child %s even under all', async platform => {
    expect((await client.callTool({ name: 'check_login_status', arguments: { platform: 'all', platforms: [platform] } })).isError).toBe(true);
    expect((await client.callTool({ name: 'login', arguments: { platform: 'taobao_tmall', primary_platform: platform } })).isError).toBe(true);
    expect(checkPlatformStatuses).not.toHaveBeenCalled();
    expect(loginMerchantGroup).not.toHaveBeenCalled();
  });
  it('defaults status checks to exactly the exposed platforms', async () => {
    vi.mocked(checkPlatformStatuses).mockResolvedValue([]);
    await client.callTool({ name: 'check_login_status', arguments: {} });
    expect(vi.mocked(checkPlatformStatuses).mock.calls[0][0].sort()).toEqual([...exposedPlatformIds].sort());
  });
  it('reports the completed handoff outcome only for the requested Taobao merchant platforms', async () => {
    vi.mocked(checkPlatformStatuses).mockResolvedValue([{ platform: 'dmp', status: 'NOT_FOUND' }]);
    vi.mocked(latestTaobaoMerchantLogin).mockReturnValueOnce({
      requested: ['sycm', 'dmp'], unvisited: [], pending: false, phase: 'finished',
      started_at: '2026-12-08T08:00:00.000Z', updated_at: '2026-12-08T08:00:05.000Z', statuses: [
        { platform: 'sycm', status: 'ready', message: 'ready' },
        { platform: 'dmp', status: 'needs_verification', message: 'verify' },
      ],
    });
    const result = decode(await client.callTool({
      name: 'check_login_status', arguments: { platform: 'taobao_tmall', platforms: ['dmp'] },
    }));
    expect(result).toMatchObject({
      platforms: [{ platform: 'dmp', status: 'NOT_FOUND' }],
      last_taobao_merchant_login: {
        pending: false, phase: 'finished', updated_at: '2026-12-08T08:00:05.000Z',
        platforms: [{ platform: 'dmp', status: 'needs_verification' }],
      },
    });
  });
});

import { beforeEach, expect, it, vi } from 'vitest';
import { CdpPageError } from '../cdp/page-errors.js';
vi.mock('../cookie/manager.js', () => ({
  AlimamaReportSnapshotError: class extends Error {}, loadCookieSnapshots: vi.fn(),
  loadLatestCookie: vi.fn(), loadLatestTaobaoBuyerCookie: vi.fn(), getValidCookie: vi.fn(),
}));
import { loadLatestCookie, getValidCookie } from '../cookie/manager.js';
import { checkCookieStatusTool, checkPlatformStatuses } from './check-cookie-status.js';
beforeEach(() => { vi.clearAllMocks(); vi.mocked(loadLatestCookie).mockResolvedValue({ accountId: 'a' } as any); });
it.each([
  ['AUTH_EXPIRED', 'EXPIRED'], ['AUTH_UNVERIFIED', 'UNVERIFIED'], ['PERMISSION_DENIED', 'PERMISSION_DENIED'],
  ['PLATFORM_VERIFICATION', 'NEEDS_VERIFICATION'], ['TAB_REQUIRED', 'NEEDS_SELECTION'], ['CDP_UNAVAILABLE', 'ERROR'],
] as const)('distinguishes %s from expiration', async (code, status) => {
  vi.mocked(getValidCookie).mockRejectedValue(new CdpPageError(code));
  expect(await checkPlatformStatuses(['sycm'])).toEqual([expect.objectContaining({ platform: 'sycm', status, code })]);
});
it('does not leak unknown errors or label them expiration', async () => {
  vi.mocked(getValidCookie).mockRejectedValue(new Error('sensitive-cookie-value'));
  const results = await checkPlatformStatuses(['sycm']);
  expect(results[0].status).toBe('ERROR'); expect(JSON.stringify(results)).not.toContain('sensitive-cookie-value');
});
it('directs missing sessions to the correct login system', async () => {
  vi.mocked(loadLatestCookie).mockResolvedValue(null);
  const results = await checkPlatformStatuses(['sycm']);
  expect(results[0]).toMatchObject({ status: 'NOT_FOUND' });
  expect(results[0].action).toContain('"platform":"taobao_tmall"');
  expect(getValidCookie).not.toHaveBeenCalled();
});

it('checks only exposed platforms through the legacy all helper', async () => {
  const result = await checkCookieStatusTool({ platform: 'all' });
  const statuses = JSON.parse(result.content[0].text);
  expect(statuses).toHaveLength(12);
  expect(statuses.some((p: any) => /^(jd|pdd|xhs)_/.test(p.platform))).toBe(false);
  expect(statuses.some((p: any) => p.platform === 'taobao')).toBe(true);
});
it.each(['jd_shop', 'pdd_shop', 'xhs_pgy'])('rejects hidden cookie queries before reading storage: %s', async platform => {
  await expect(checkCookieStatusTool({ platform })).rejects.toThrow('Platform not exposed');
  expect(loadLatestCookie).not.toHaveBeenCalled();
  expect(getValidCookie).not.toHaveBeenCalled();
});

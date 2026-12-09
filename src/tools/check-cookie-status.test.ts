import { beforeEach, expect, it, vi } from 'vitest';
import { CdpPageError } from '../cdp/page-errors.js';
vi.mock('../cookie/manager.js', () => ({
  AlimamaReportSnapshotError: class extends Error {}, loadCookieSnapshots: vi.fn(),
  loadLatestCookie: vi.fn(), loadLatestTaobaoBuyerCookie: vi.fn(), getValidCookie: vi.fn(),
}));
vi.mock('../cookie/platform-status.js', () => ({
  loadPlatformAccessStatus: vi.fn(), recordPlatformPermissionDenied: vi.fn(), clearPlatformAccessStatus: vi.fn(),
}));
import { loadLatestCookie, getValidCookie } from '../cookie/manager.js';
import { clearPlatformAccessStatus, loadPlatformAccessStatus, recordPlatformPermissionDenied } from '../cookie/platform-status.js';
import { checkCookieStatusTool, checkPlatformStatuses } from './check-cookie-status.js';
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadLatestCookie).mockResolvedValue({ accountId: 'a' } as any);
  vi.mocked(loadPlatformAccessStatus).mockResolvedValue(null);
  vi.mocked(recordPlatformPermissionDenied).mockResolvedValue();
  vi.mocked(clearPlatformAccessStatus).mockResolvedValue();
});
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
it('keeps a recorded permission denial instead of reporting a missing session', async () => {
  vi.mocked(loadLatestCookie).mockResolvedValue(null);
  vi.mocked(loadPlatformAccessStatus).mockResolvedValue({
    platform: 'taobao_databank', status: 'PERMISSION_DENIED', code: 'PERMISSION_DENIED',
    accountId: 'fixture-account', updatedAt: '2026-12-09T00:00:00.000Z',
  });
  expect(await checkPlatformStatuses(['taobao_databank'])).toEqual([expect.objectContaining({
    platform: 'taobao_databank', status: 'PERMISSION_DENIED', accountId: 'fixture-account',
    updatedAt: '2026-12-09T00:00:00.000Z',
  })]);
  expect(getValidCookie).not.toHaveBeenCalled();
});

it('records a permission denial observed during validation and clears it on success', async () => {
  vi.mocked(getValidCookie).mockRejectedValueOnce(new CdpPageError('PERMISSION_DENIED'));
  await checkPlatformStatuses(['sycm']);
  expect(recordPlatformPermissionDenied).toHaveBeenCalledWith('sycm', { code: 'PERMISSION_DENIED', accountId: 'a' });
  vi.mocked(getValidCookie).mockResolvedValueOnce({ accountId: 'a', updatedAt: '2026-12-09T00:00:00.000Z' } as any);
  await checkPlatformStatuses(['sycm']);
  expect(clearPlatformAccessStatus).toHaveBeenCalledWith('sycm');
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
  expect(statuses).toHaveLength(13);
  expect(statuses.some((p: any) => /^(jd|pdd|xhs)_/.test(p.platform))).toBe(false);
  expect(statuses.some((p: any) => p.platform === 'taobao')).toBe(true);
});
it.each(['jd_shop', 'pdd_shop', 'xhs_pgy'])('rejects hidden cookie queries before reading storage: %s', async platform => {
  await expect(checkCookieStatusTool({ platform })).rejects.toThrow('Platform not exposed');
  expect(loadLatestCookie).not.toHaveBeenCalled();
  expect(getValidCookie).not.toHaveBeenCalled();
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CdpPageError } from '../../cdp/page-errors.js';

const session = vi.hoisted(() => ({ finalIdentity: vi.fn(), snapshot: vi.fn() }));
vi.mock('../../cookie/manager.js', () => ({
  resolveAlimamaReportSnapshot: session.snapshot,
  withPlatformApiSession: async (_platform: unknown, _definition: unknown, _tab: unknown,
    read: (page: unknown, tab: string, identity: unknown) => Promise<unknown>) => {
    const result = await read({}, 'internal-worker', { accountId: 'merchant', storeId: '18' });
    await session.finalIdentity();
    return result;
  },
}));

import { withWxtReportSession } from './cdp-session.js';

describe('managed WXT failure propagation', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(['IDENTITY_MISMATCH', 'PAGE_CHANGED', 'AUTH_EXPIRED', 'AUTH_UNVERIFIED',
    'PLATFORM_VERIFICATION', 'PLATFORM_RISK_CONTROL'] as const)(
    'preserves %s instead of replacing it with an unverified post-read session', async code => {
      const original = new CdpPageError(code);
      // An identity mismatch invalidates document-local CSRF. A subsequent
      // identity probe can therefore fail differently even when the account returns.
      session.finalIdentity.mockRejectedValue(new CdpPageError('AUTH_UNVERIFIED'));
      await expect(withWxtReportSession(undefined, async () => { throw original; })).rejects.toBe(original);
      expect(session.finalIdentity).not.toHaveBeenCalled();
    },
  );

  it('still checks identity after successful data and ordinary report failures', async () => {
    await expect(withWxtReportSession(undefined, async () => ({ rows: [] }))).resolves.toEqual({ rows: [] });
    const denied = new CdpPageError('PERMISSION_DENIED');
    await expect(withWxtReportSession(undefined, async () => { throw denied; })).rejects.toBe(denied);
    expect(session.finalIdentity).toHaveBeenCalledTimes(2);
    session.finalIdentity.mockRejectedValue(new CdpPageError('IDENTITY_MISMATCH'));
    await expect(withWxtReportSession(undefined, async () => ({ rows: [] })))
      .rejects.toMatchObject({ code: 'IDENTITY_MISMATCH' });
  });
});

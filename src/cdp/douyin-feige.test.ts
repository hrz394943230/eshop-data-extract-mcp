import { expect, it, vi } from 'vitest';
import { feigeOrigin, feigePageDefinition } from './douyin-feige.js';
import type { PageProbe } from './page-session.js';

it.each([
  [{ code: 0, data: { id: '101', ShopId: '201' } }, null],
  [{ code: 10060 }, 'AUTH_UNVERIFIED'],
  [{ httpStatus: 403 }, 'PERMISSION_DENIED'],
  [{ code: 10005 }, 'AUTH_EXPIRED'],
] as const)('keeps native identity separate from report permissions (%j)', async (packet, error) => {
  const evaluate = vi.fn(async (expression: string) => {
    if (expression === 'location.origin') return feigeOrigin;
    expect(expression).toContain('/backstage/currentuser');
    expect(expression).not.toContain('/backstage/menu/permission_list');
    expect(expression).not.toContain('/backstage/getCustomerServiceAllPermission');
    return packet;
  });
  const page: PageProbe = { evaluate, readCookies: async () => [] };
  const definition = feigePageDefinition({ classify: () => 'supported', identify: async () => { throw Error('legacy identity'); } });
  if (error) await expect(definition.identify(page)).rejects.toMatchObject({ code: error });
  else expect(await definition.identify(page)).toEqual({ accountId: '101', storeId: '201' });
  expect(evaluate).toHaveBeenCalledTimes(2);
});

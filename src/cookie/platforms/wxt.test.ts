import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../wxt/api/client.js', () => ({
  checkAccess: vi.fn(),
  probeBusinessAccess: vi.fn(),
}));

import { checkAccess, probeBusinessAccess } from '../../wxt/api/client.js';
import { wxtPlatform } from './wxt.js';

const mockedCheckAccess = checkAccess as unknown as ReturnType<typeof vi.fn>;
const mockedProbeBusinessAccess = probeBusinessAccess as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockedCheckAccess.mockReset();
  mockedProbeBusinessAccess.mockReset();
});

describe('wxtPlatform.checkAccess', () => {
  it('空 csrfId 直接判为无效，不调用 checkAccess 假阳性接口', async () => {
    const res = await wxtPlatform.checkAccess('cookie=1', '', {});

    expect(res.valid).toBe(false);
    expect(mockedCheckAccess).not.toHaveBeenCalled();
    expect(mockedProbeBusinessAccess).not.toHaveBeenCalled();
  });

  it('checkAccess 通过但业务探测失败时判为无效', async () => {
    mockedCheckAccess.mockResolvedValue({
      info: { ok: true },
      data: { meta: { nickName: 'store-A' } },
    });
    mockedProbeBusinessAccess.mockResolvedValue(false);

    const res = await wxtPlatform.checkAccess('cookie=1', 'csrf', {});

    expect(res.valid).toBe(false);
    expect(mockedProbeBusinessAccess).toHaveBeenCalledWith('cookie=1', 'csrf');
  });

  it('checkAccess 和业务探测都通过时返回账号信息', async () => {
    mockedCheckAccess.mockResolvedValue({
      info: { ok: true },
      data: { meta: { nickName: 'store-A' } },
    });
    mockedProbeBusinessAccess.mockResolvedValue(true);

    const res = await wxtPlatform.checkAccess('cookie=1', 'csrf', {});

    expect(res).toEqual({ valid: true, accountId: 'store-A' });
  });
});

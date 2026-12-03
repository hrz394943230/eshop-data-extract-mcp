import { expect, it, vi } from 'vitest';
import { compassPageDefinition } from './douyin-compass.js';
import { qianchuanMaterialPageDefinition } from './qianchuan-material.js';
import { feigePageDefinition } from './douyin-feige.js';
import type { PageDefinition, PageProbe } from './page-session.js';

it.each([
  { adapter: compassPageDefinition, origin: 'https://compass.jinritemai.com', entry: '/shop', value: '/unknown' },
  { adapter: qianchuanMaterialPageDefinition, origin: 'https://qianchuan.jinritemai.com', entry: '/uni-prom',
    value: 'https://qianchuan.jinritemai.com/unknown' },
  { adapter: feigePageDefinition, origin: 'https://im.jinritemai.com', entry: '/pc_seller_v2/main/workspace',
    value: 'https://fxg.jinritemai.com' },
])('refuses unknown native identity contexts without legacy DOM fallback: $origin', async ({ adapter, origin, value }) => {
  const legacy: PageDefinition = {
    classify: url => url.pathname === '/login' ? 'login' : url.pathname === '/verify' ? 'verification' : 'supported',
    identify: vi.fn().mockResolvedValue({ accountId: 'forged-dom-account', storeId: 'forged-dom-shop' }),
  };
  const definition = adapter(legacy);
  expect(definition.classify(new URL(origin + '/unknown'))).toBeUndefined();
  expect(definition.classify(new URL(origin + '/login'))).toBe('login');
  expect(definition.classify(new URL(origin + '/verify'))).toBe('verification');
  const evaluate = vi.fn().mockResolvedValue(value);
  await expect(definition.identify({ evaluate } as unknown as PageProbe)).rejects.toMatchObject({ code: 'PAGE_UNSUPPORTED' });
  expect(legacy.identify).not.toHaveBeenCalled();
  expect(evaluate).toHaveBeenCalledTimes(1);
});

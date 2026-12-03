import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { taobaoLiveIdentityExpression } from './taobao-live-session.js';

function fixture() {
  const request = vi.fn(async ({ api }: { api: string }) => ({ ret: ['SUCCESS::ok'],
    data: api === 'mtop.user.getUserSimple' ? { userNumId: '9007199254740993', nick: 'fixture' } : { result: [] } }));
  const controller = new AbortController();
  const context = { readSignal: controller.signal, window: { lib: { mtop: { request } } },
    location: new URL('https://liveplatform.taobao.com/restful/index/live/data/'),
    document: { querySelectorAll: () => [] }, stopForVerification: () => 'PLATFORM_VERIFICATION' };
  return { request, context, controller, read: () => runInNewContext(taobaoLiveIdentityExpression, context) };
}

it('does not continue native SDK calls after verification abort, even when the notice has disappeared', async () => {
  const { request, controller, read } = fixture();
  let finish!: () => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({
    ret: ['SUCCESS'], data: { userNumId: '12', nick: 'fixture' },
  }); }));
  const pending = read();
  controller.abort('PLATFORM_VERIFICATION');
  finish();
  expect(await pending).toEqual({ failure: 'PLATFORM_VERIFICATION' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('uses native account and live destination responses, accepting an empty menu', async () => {
  const { read, request } = fixture();
  expect(await read()).toEqual({ accountId: '9007199254740993' });
  expect(request.mock.calls.map(([args]) => args.api)).toEqual([
    'mtop.user.getUserSimple', 'mtop.taobao.tblive.portal.menu.user.list', 'mtop.user.getUserSimple',
  ]);
});

it.each([
  ['FAIL_SYS_SESSION_EXPIRED', 'AUTH_EXPIRED'], ['FAIL_SYS_USER_VALIDATE', 'PLATFORM_VERIFICATION'],
  ['FAIL_BIZ_PERMISSION_DENIED', 'PERMISSION_DENIED'], ['FAIL_UNKNOWN', 'AUTH_UNVERIFIED'],
])('does not claim a valid destination session on %s', async (wire, failure) => {
  const { read, request } = fixture();
  request.mockImplementation(async ({ api }) => api === 'mtop.user.getUserSimple'
    ? { ret: ['SUCCESS'], data: { userNumId: '12', nick: 'fixture' } }
    : { ret: [wire], data: { result: [] } });
  expect(await read()).toEqual({ failure });
});

it('rejects an identity switch around the destination request', async () => {
  const { read, request } = fixture();
  let count = 0;
  request.mockImplementation(async ({ api }) => ({ ret: ['SUCCESS'], data: api === 'mtop.user.getUserSimple'
    ? { userNumId: String(++count), nick: 'fixture' } : { result: [] } }));
  expect(await read()).toEqual({ failure: 'IDENTITY_MISMATCH' });
});

it('rejects route changes and imprecise account identifiers', async () => {
  const { read, request, context } = fixture();
  request.mockImplementationOnce(async () => {
    context.location.pathname = '/other';
    return { ret: ['SUCCESS'], data: { userNumId: '12', nick: 'fixture' } };
  });
  expect(await read()).toEqual({ failure: 'PAGE_CHANGED' });
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValue({ ret: ['SUCCESS'], data: { userNumId: Number.MAX_SAFE_INTEGER + 1 } } as never);
  expect(await read()).toEqual({ failure: 'AUTH_UNVERIFIED' });
});

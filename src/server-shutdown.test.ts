import { expect, it, vi } from 'vitest';
import { createServerShutdown } from './server-shutdown.js';

it('transport close and signal shutdown await the same delayed browser cleanup', async () => {
  let finish!: () => void;
  const dispose = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const server = { server: {} as { onclose?: () => void }, close: vi.fn(async () => { server.server.onclose?.(); }) };
  const shutdown = createServerShutdown(server, dispose);
  const stopped = vi.fn();
  const first = shutdown();
  expect(shutdown()).toBe(first);
  void first.then(stopped);
  await Promise.resolve();
  await Promise.resolve();
  expect(dispose).toHaveBeenCalledOnce();
  expect(stopped).not.toHaveBeenCalled();
  finish();
  await first;
  expect(stopped).toHaveBeenCalledOnce();
});

it('cleanup still runs when server close fails', async () => {
  const dispose = vi.fn(async () => {});
  const shutdown = createServerShutdown({ server: {}, close: async () => { throw new Error('transport failed'); } }, dispose);
  await expect(shutdown()).rejects.toThrow('transport failed');
  expect(dispose).toHaveBeenCalledOnce();
});

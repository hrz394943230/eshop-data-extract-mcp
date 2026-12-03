import { describe, expect, it } from 'vitest';
import { ResourceScope, currentScope, runInScope, it as ownedIt } from '../../tests/support/chrome-resources.js';

describe('owned Chrome test resources', () => {
  it('closes normal resources in reverse order and makes repeated disposal safe', async () => {
    const scope = new ResourceScope();
    const closed: number[] = [];
    const close = scope.own(async () => { closed.push(1); });
    scope.own(async () => { closed.push(2); });
    await scope.dispose(); await close(); await scope.dispose();
    expect(closed).toEqual([2, 1]);
  });
  it('closes all resources even when one cleanup fails', async () => {
    const scope = new ResourceScope();
    let cleaned = false;
    scope.own(async () => { cleaned = true; });
    scope.own(async () => { throw Error('fixture close failure'); });
    await expect(scope.dispose()).rejects.toThrow('Test resource cleanup failed');
    expect(cleaned).toBe(true);
  });
  it('waits for in-flight allocation and closes it before disposal resolves', async () => {
    const scope = new ResourceScope();
    let finish!: () => void;
    let closed = false;
    const creating = scope.acquire(() => new Promise<void>(resolve => { finish = resolve; }), async () => { closed = true; });
    const rejected = expect(creating).rejects.toThrow('Test resource scope has finished');
    const disposed = scope.dispose();
    finish();
    await disposed; await rejected;
    expect(closed).toBe(true);
  });
  it('binds late continuations to the old owner while another scope is active', async () => {
    const first = new ResourceScope(); const second = new ResourceScope();
    let resume!: () => void;
    const late = runInScope(first, async () => {
      await new Promise<void>(resolve => { resume = resolve; });
      expect(currentScope()).toBe(first);
      await expect(currentScope()!.acquire(async () => true, async () => {})).rejects.toThrow('Test resource scope has finished');
    });
    await first.dispose();
    await runInScope(second, async () => { resume(); await late; expect(currentScope()).toBe(second); });
    await second.dispose();
  });
});

ownedIt.each([{ label: 'first', value: 7 }, { label: 'second', value: 9 }])('scoped row $label', async row => {
  expect(currentScope()).toBeInstanceOf(ResourceScope);
  expect(expect.getState().currentTestName).toContain(row.label);
  expect(row.value).toBe(row.label === 'first' ? 7 : 9);
});
ownedIt.fails.each([{ label: 'forwarded timeout' }])('$label', async row => {
  expect(row.label).toBe('forwarded timeout');
  await new Promise<void>(resolve => { currentScope()!.own(async () => { resolve(); }); });
}, 25);

import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { wxtCsrfExpression, wxtCsrfReadyExpression } from './cdp-wxt-csrf.js';

it('retains document credentials after resource timing is cleared and observes rotation', () => {
  let entries = [{ name: 'https://one.alimama.com/api?csrfId=first', startTime: 1 }];
  let deliver: (list: { getEntries: () => typeof entries }) => void;
  const context = { URL, URLSearchParams, location: { href: 'https://one.alimama.com/index.html', origin: 'https://one.alimama.com' },
    performance: { getEntriesByType: () => entries },
    PerformanceObserver: class { constructor(cb: typeof deliver) { deliver = cb; } observe() {} takeRecords() { return []; } },
  };
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('first');
  entries = [];
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('first');
  deliver!({ getEntries: () => [{ name: 'https://one.alimama.com/api?csrfId=second', startTime: 2 }] });
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('second');
  deliver!({ getEntries: () => [{ name: 'https://evil.example/api?csrfId=foreign', startTime: 3 }] });
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('second');
  runInNewContext("globalThis.__eshopWxtCsrf.token = ''; globalThis.__eshopWxtCsrf.time = 4", context);
  context.location.href = 'https://one.alimama.com/index.html?csrfId=current-url';
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('current-url');
  context.location.href = 'https://one.alimama.com/index.html';
  entries = [{ name: 'https://one.alimama.com/api?csrfId=expired', startTime: 1 }];
  deliver!({ getEntries: () => entries });
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('');
  entries = [];
  expect(runInNewContext(wxtCsrfExpression, { ...context, __eshopWxtCsrf: undefined })).toBe('');
});

it('waits for native bootstrap resources, ignores foreign tokens and releases its wait observer', async () => {
  type Entry = { name: string; startTime: number };
  const entries: Entry[] = [];
  const observers = new Set<(list: { getEntries(): Entry[] }) => void>();
  const context = { URL, URLSearchParams, setTimeout, clearTimeout,
    addEventListener() {}, removeEventListener() {},
    location: { href: 'https://one.alimama.com/index.html', origin: 'https://one.alimama.com' },
    performance: { getEntriesByType: () => entries },
    PerformanceObserver: class {
      constructor(private cb: (list: { getEntries(): Entry[] }) => void) {}
      observe() { observers.add(this.cb); }
      disconnect() { observers.delete(this.cb); }
      takeRecords() { return []; }
    },
  };
  const ready = runInNewContext(wxtCsrfReadyExpression(1000), context);
  expect(observers.size).toBe(2);
  const deliver = (name: string) => {
    const entry = { name, startTime: entries.length + 1 };
    entries.push(entry);
    for (const cb of observers) cb({ getEntries: () => [entry] });
  };
  deliver('https://foreign.example/api?csrfId=foreign');
  expect(observers.size).toBe(2);
  deliver('https://one.alimama.com/api?csrfId=native-bootstrap');
  expect(await ready).toBe(true);
  expect(observers.size).toBe(1); // document token observer remains for rotation
  expect(runInNewContext(wxtCsrfExpression, context)).toBe('native-bootstrap');
});

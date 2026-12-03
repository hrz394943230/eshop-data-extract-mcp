import { expect, it } from 'vitest';
import { promotionBucketTime } from './qianchuan-promotion.js';
import { readTimeCell } from './qianchuan-material.js';

it.each([false, true])('reconciles native epoch milliseconds with the displayed Beijing bucket (hourly=%s)', hourly => {
  const label = hourly ? '2026-12-03 08:00' : '2026-12-03';
  const raw = String(Date.parse(`2026-12-03T${hourly ? '08' : '00'}:00:00+08:00`));
  expect(readTimeCell({ Value: raw, ValueStr: label }, value => value, value => promotionBucketTime(value, hourly))).toBe(label);
  expect(() => readTimeCell({ Value: raw, ValueStr: hourly ? '2026-12-02 08:00' : '2026-12-02' },
    value => value, value => promotionBucketTime(value, hourly))).toThrow(expect.objectContaining({ code: 'PAGE_CHANGED' }));
});

it.each(['2026-12-03T00:00:00.001+08:00', '2026-12-03T00:00:01+08:00', '2026-12-03T00:30:00+08:00'])
  ('rejects non-boundary epoch values: %s', value => {
    const raw = String(Date.parse(value));
    expect(promotionBucketTime(raw, false)).toBeNull();
    expect(promotionBucketTime(raw, true)).toBeNull();
  });

it('keeps calendar tokens and refuses ambiguous seconds or midday daily epochs', () => {
  expect(promotionBucketTime('20261203', false)).toBe('2026-12-03');
  expect(promotionBucketTime('2026120308', true)).toBe('2026-12-03 08:00');
  expect(promotionBucketTime('1796227200', false)).toBeNull();
  expect(promotionBucketTime('0001796227200', false)).toBeNull();
  expect(promotionBucketTime('0001796227200', true)).toBeNull();
  expect(promotionBucketTime(String(Date.parse('2026-12-03T12:00:00+08:00')), false)).toBeNull();
});

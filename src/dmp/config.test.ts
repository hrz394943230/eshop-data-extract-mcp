import { describe, expect, it } from 'vitest';
import { dmpAccountId } from './config.js';

describe('DMP authorized account identity', () => {
  it('accepts current loginuserinfo object without stringifying arbitrary objects', () => {
    expect(dmpAccountId({ loginUser: { nickname: 'shop:operator', shopId: 81 } })).toBe('shop:operator');
    expect(dmpAccountId({ loginUser: { shopId: 81 } })).toBe('');
    expect(dmpAccountId({ loginUser: ['shop'] })).toBe('');
  });
  it('retains existing scalar and top-level identities', () => {
    expect(dmpAccountId({ nick: 'legacy', loginUser: { nickname: 'nested' } })).toBe('legacy');
    expect(dmpAccountId({ loginUser: 'legacy' })).toBe('legacy');
    expect(dmpAccountId({ loginUser: 81 })).toBe('81');
  });
});

import { describe, expect, it, vi } from 'vitest';
import { databankPageDefinition } from './databank-page.js';

describe('data bank access pages', () => {
  const identify = vi.fn();
  const definition = databankPageDefinition({ classify: () => undefined, identify });
  it('classifies missing group authorization without asking for another login', () => {
    expect(definition.classify(new URL('https://databank.tmall.com/errorPage/noGroupAuth'))).toBe('permission');
    expect(definition.classify(new URL('https://databank.tmall.com/#/errorPage/noGroupAuth'))).toBe('permission');
    expect(identify).not.toHaveBeenCalled();
  });
  it('keeps the permission marker restricted to the official origin', () => {
    expect(definition.classify(new URL('https://example.com/errorPage/noGroupAuth'))).toBeUndefined();
    expect(definition.classify(new URL('http://databank.tmall.com/errorPage/noGroupAuth'))).toBeUndefined();
    expect(definition.classify(new URL('https://databank.tmall.com/welcome'))).toBe('login');
  });
});

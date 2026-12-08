import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageUrlsEqual, readAuthorizedPage, readWithPageCookieSanitizer, type PageDefinition } from './page-session.js';

describe('native router empty fragment policy', () => {
  const url = 'https://example.test/report?aavid=123';
  it('requires explicit opt-in for a bare fragment in either direction', () => {
    expect(pageUrlsEqual(url, url)).toBe(true);
    expect(pageUrlsEqual(url + '#', url)).toBe(false);
    expect(pageUrlsEqual(url + '#', url, true)).toBe(true);
    expect(pageUrlsEqual(url, url + '#', true)).toBe(true);
  });
  it.each([
    url + '#report', url + '##', url.replace('123', '456') + '#',
    url + '&aavid=456#', url.replace('/report', '/other') + '#',
    url.replace('example.test', 'other.test') + '#', url + '?',
  ])('still rejects a meaningful URL change: %s', changed => {
    expect(pageUrlsEqual(changed, url, true)).toBe(false);
  });
  it('does not remove a trailing # from a nonempty fragment', () => {
    expect(pageUrlsEqual(url + '#report#', url + '#report', true)).toBe(false);
  });
});

const { getFrameTree, createIsolatedWorld, onPageEvent } = vi.hoisted(() => ({
  getFrameTree: vi.fn(),
  createIsolatedWorld: vi.fn(),
  onPageEvent: vi.fn<(event: string, handler: () => void) => void>(),
}));

vi.mock('../cookie/cdp-browser.js', () => ({
  canReadOwnedLoginPage: () => false,
  isLoginPage: () => false,
  connectBrowserTarget: async () => ({
    Target: {
      getTargets: async () => ({
        targetInfos: [{ type: 'page', targetId: 'test-tab', url: 'https://example.test/' }],
      }),
      getBrowserContexts: async () => ({ browserContextIds: [] }),
    },
    close: async () => {},
  }),
  connectPageTarget: async () => ({
    Page: { getFrameTree, createIsolatedWorld },
    on: onPageEvent,
    close: async () => {},
  }),
  isOwnedBrowserTarget: () => false,
}));

const identify = vi.fn();
const read = vi.fn();
const definition: PageDefinition = {
  classify: () => 'supported',
  identify,
};

beforeEach(() => {
  getFrameTree.mockReset().mockResolvedValue({
    frameTree: { frame: { id: 'frame-1', loaderId: 'loader-1', url: 'https://example.test/' } },
  });
  createIsolatedWorld.mockReset();
  onPageEvent.mockClear();
  identify.mockClear();
  read.mockClear();
});

function disconnectPage(): never {
  const listener = onPageEvent.mock.calls.find(([event]) => event === 'disconnect')?.[1];
  if (!listener) throw new Error('Missing disconnection handler');
  listener();
  throw new Error('WebSocket connection closed');
}

describe('CDP initial page binding', () => {
  it.each([
    ['opening frame tree', getFrameTree],
    ['creating isolated world', createIsolatedWorld],
  ])('reports a tab closed while %s', async (_step, command) => {
    command.mockImplementationOnce(disconnectPage);
    await expect(readAuthorizedPage(definition, { tabId: 'test-tab' }, read))
      .rejects.toMatchObject({ code: 'PAGE_CHANGED' });
    expect(identify).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps a protocol failure distinct from a lost tab', async () => {
    createIsolatedWorld.mockRejectedValue(new Error('Protocol error'));
    await expect(readAuthorizedPage(definition, { tabId: 'test-tab' }, read))
      .rejects.toMatchObject({ code: 'PAGE_READ_FAILED' });
  });
});

it('filters both Cookie values when the browser rotates a credential during a read', async () => {
  const before = 'original-page-cookie';
  const after = 'rotated-page-cookie';
  let value = before;
  const page = { evaluate: vi.fn(), readCookies: vi.fn(async () => [{ name: 'session', value }]) };
  const result = await readWithPageCookieSanitizer(page, async () => {
    value = after;
    return `页面文本 ${before} ${after}`;
  });

  expect(result.sanitizer.textWithJson(result.value)).toBe('页面文本 [redacted] [redacted]');
  expect(page.readCookies.mock.calls).toEqual([[[]], [[]]]);
});

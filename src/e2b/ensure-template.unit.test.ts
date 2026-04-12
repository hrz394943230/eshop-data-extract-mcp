import { describe, it, expect, beforeEach } from 'vitest';
import {
  ensureTemplate,
  __resetEnsureTemplateCache,
} from './ensure-template.js';

beforeEach(() => {
  __resetEnsureTemplateCache();
});

describe('ensureTemplate — concurrency & caching', () => {
  it('runs build at most once even with 10 concurrent callers', async () => {
    let existsCalls = 0;
    let buildCalls = 0;
    let resolveBuild!: () => void;
    const buildStarted: Promise<void> = new Promise((r) => {
      resolveBuild = r;
    });

    // Mocked hooks: exists() says "not there", build() blocks until we
    // release it. If the cache is correct, only ONE build call fires.
    const deps = {
      apiKey: 'fake',
      exists: async () => {
        existsCalls++;
        return false;
      },
      build: async () => {
        buildCalls++;
        resolveBuild();
        // tiny delay so concurrent callers all queue up on the Promise
        await new Promise((r) => setTimeout(r, 20));
      },
      logger: () => {},
    };

    // 10 concurrent callers, all racing on the cached Promise.
    const all = Promise.all(
      Array.from({ length: 10 }, () => ensureTemplate(deps)),
    );
    await buildStarted;
    await all;

    expect(buildCalls).toBe(1);
    expect(existsCalls).toBe(1);
  });

  it('does not re-build after a successful build, even on fresh calls', async () => {
    let buildCalls = 0;
    const deps = {
      apiKey: 'fake',
      exists: async () => false,
      build: async () => {
        buildCalls++;
      },
      logger: () => {},
    };

    await ensureTemplate(deps);
    await ensureTemplate(deps);
    await ensureTemplate(deps);
    expect(buildCalls).toBe(1);
  });

  it('skips build when template already exists', async () => {
    let buildCalls = 0;
    const deps = {
      apiKey: 'fake',
      exists: async () => true,
      build: async () => {
        buildCalls++;
      },
      logger: () => {},
    };
    await ensureTemplate(deps);
    expect(buildCalls).toBe(0);
  });

  it('clears cache on build failure so a later caller can retry', async () => {
    let buildCalls = 0;
    const failingDeps = {
      apiKey: 'fake',
      exists: async () => false,
      build: async () => {
        buildCalls++;
        throw new Error('network flake');
      },
      logger: () => {},
    };
    await expect(ensureTemplate(failingDeps)).rejects.toThrow('network flake');

    // Second attempt — with a PASSING build. Cache must have been evicted,
    // otherwise this would resolve immediately without calling build again.
    const okDeps = {
      apiKey: 'fake',
      exists: async () => false,
      build: async () => {
        buildCalls++;
      },
      logger: () => {},
    };
    await ensureTemplate(okDeps);
    expect(buildCalls).toBe(2);
  });

  it('clears cache on exists() failure', async () => {
    let existsCalls = 0;
    const failingDeps = {
      apiKey: 'fake',
      exists: async () => {
        existsCalls++;
        throw new Error('auth fail');
      },
      build: async () => {},
      logger: () => {},
    };
    await expect(ensureTemplate(failingDeps)).rejects.toThrow('auth fail');

    const okDeps = {
      apiKey: 'fake',
      exists: async () => {
        existsCalls++;
        return true;
      },
      build: async () => {},
      logger: () => {},
    };
    await ensureTemplate(okDeps);
    expect(existsCalls).toBe(2);
  });
});

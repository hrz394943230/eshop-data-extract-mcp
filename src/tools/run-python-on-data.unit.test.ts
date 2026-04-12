import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runPythonOnDataTool,
  RunPythonOnDataInputError,
  type SandboxLike,
} from './run-python-on-data.js';

// --- shared helpers ----------------------------------------------------

/** Build a fake Execution object of the shape @e2b/code-interpreter returns. */
function fakeExecution(partial: {
  stdout?: string[];
  stderr?: string[];
  error?: { name: string; value: string; traceback: string } | null;
  results?: Array<{ text?: string; png?: string }>;
}) {
  return {
    logs: {
      stdout: partial.stdout ?? [],
      stderr: partial.stderr ?? [],
    },
    error: partial.error ?? undefined,
    results: (partial.results ?? []).map((r) => ({
      text: r.text,
      png: r.png,
    })),
  } as any;
}

function fakeSandbox(execution: any): SandboxLike & {
  writes: Array<{ path: string; size: number }>;
  killed: boolean;
} {
  const writes: Array<{ path: string; size: number }> = [];
  let killed = false;
  return {
    get killed() {
      return killed;
    },
    writes,
    files: {
      async write(p: string, data: Uint8Array | Buffer) {
        writes.push({ path: p, size: data.length });
        return {} as any;
      },
    },
    async runCode(_code: string, _opts: { timeoutMs: number }) {
      return execution;
    },
    async kill() {
      killed = true;
    },
  } as any;
}

const noopEnsure = async () => {};

// --- env hygiene -------------------------------------------------------

const ORIG_KEY = process.env.E2B_API_KEY;

beforeEach(() => {
  process.env.E2B_API_KEY = 'test-key';
});

afterEach(() => {
  if (ORIG_KEY === undefined) delete process.env.E2B_API_KEY;
  else process.env.E2B_API_KEY = ORIG_KEY;
});

// --- Tests -------------------------------------------------------------

describe('runPythonOnDataTool — input validation', () => {
  it('throws InputError when E2B_API_KEY is missing', async () => {
    delete process.env.E2B_API_KEY;
    await expect(
      runPythonOnDataTool(
        { code: 'print(1)' },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
      ),
    ).rejects.toBeInstanceOf(RunPythonOnDataInputError);
  });

  it('throws InputError when E2B_API_KEY is only whitespace', async () => {
    process.env.E2B_API_KEY = '   ';
    await expect(
      runPythonOnDataTool(
        { code: 'print(1)' },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
      ),
    ).rejects.toBeInstanceOf(RunPythonOnDataInputError);
  });

  it('rejects non-existent local_path', async () => {
    await expect(
      runPythonOnDataTool(
        {
          code: 'pass',
          files: [
            { local_path: '/definitely/not/there-xyz.json', remote_path: '/home/user/x.json' },
          ],
        },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
      ),
    ).rejects.toThrow(/不存在/);
  });

  it('rejects relative local_path', async () => {
    await expect(
      runPythonOnDataTool(
        {
          code: 'pass',
          files: [{ local_path: 'relative.json', remote_path: '/home/user/x.json' }],
        },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
      ),
    ).rejects.toThrow(/绝对路径/);
  });

  it('rejects remote_path outside /home/user or /tmp', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-unit-'));
    const local = path.join(tmp, 'a.json');
    fs.writeFileSync(local, '{}');
    try {
      await expect(
        runPythonOnDataTool(
          {
            code: 'pass',
            files: [{ local_path: local, remote_path: '/etc/shadow' }],
          },
          { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
        ),
      ).rejects.toThrow(/\/home\/user\/|\/tmp\//);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('rejects non-existent output_dir', async () => {
    await expect(
      runPythonOnDataTool(
        { code: 'pass', output_dir: '/definitely/not/a/real/dir-xyz' },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => fakeSandbox(fakeExecution({})) },
      ),
    ).rejects.toThrow(/output_dir.*不存在/);
  });
});

describe('runPythonOnDataTool — execution results', () => {
  it('uploads files and returns stdout/stderr from execution', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-unit-'));
    const local = path.join(tmp, 'a.json');
    fs.writeFileSync(local, '{"k":1}');
    try {
      const sandbox = fakeSandbox(
        fakeExecution({ stdout: ['hello\n', 'world\n'], stderr: ['warn\n'] }),
      );
      const res = await runPythonOnDataTool(
        {
          code: 'print("hi")',
          files: [{ local_path: local, remote_path: '/home/user/a.json' }],
        },
        {
          ensureTemplateFn: noopEnsure,
          createSandbox: async () => sandbox,
        },
      );
      expect(res.stdout).toBe('hello\nworld\n');
      expect(res.stderr).toBe('warn\n');
      expect(res.error).toBeNull();
      expect((sandbox as any).writes).toEqual([
        { path: '/home/user/a.json', size: 7 },
      ]);
      expect((sandbox as any).killed).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('does NOT truncate exactly-100KB stdout, truncates > 100KB', async () => {
    const MAX = 100 * 1024;
    const sandbox = fakeSandbox(
      fakeExecution({ stdout: ['x'.repeat(MAX)] }),
    );
    const res1 = await runPythonOnDataTool(
      { code: '' },
      { ensureTemplateFn: noopEnsure, createSandbox: async () => sandbox },
    );
    expect(res1.stdout.length).toBe(MAX);
    expect(res1.stdout.endsWith('...[truncated]')).toBe(false);

    const sandbox2 = fakeSandbox(
      fakeExecution({ stdout: ['y'.repeat(MAX + 500)] }),
    );
    const res2 = await runPythonOnDataTool(
      { code: '' },
      { ensureTemplateFn: noopEnsure, createSandbox: async () => sandbox2 },
    );
    expect(res2.stdout.endsWith('...[truncated]')).toBe(true);
    expect(res2.stdout.length).toBe(MAX + '...[truncated]'.length);
  });

  it('Python error: returns isError=false with populated error field', async () => {
    const sandbox = fakeSandbox(
      fakeExecution({
        stderr: ['Traceback blah\n'],
        error: { name: 'NameError', value: 'x', traceback: 'Traceback blah' },
      }),
    );
    const res = await runPythonOnDataTool(
      { code: 'x' },
      { ensureTemplateFn: noopEnsure, createSandbox: async () => sandbox },
    );
    expect(res.error).not.toBeNull();
    expect(res.error?.name).toBe('NameError');
    expect(res.error?.value).toBe('x');
  });

  it('writes PNG results to output_dir and attaches png_path', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-unit-'));
    try {
      // Tiny valid-ish PNG bytes (just 4 bytes — the tool doesn't care if
      // it's actually a valid PNG, it just writes the base64-decoded bytes).
      const rawBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      const base64 = rawBytes.toString('base64');
      const sandbox = fakeSandbox(
        fakeExecution({
          results: [
            { text: '<Figure>', png: base64 },
            { text: 'not an image' },
          ],
        }),
      );
      const res = await runPythonOnDataTool(
        { code: '', output_dir: tmp },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => sandbox },
      );
      expect(res.results).toHaveLength(2);
      expect(res.results[0].png_path).toBeDefined();
      expect(res.results[1].png_path).toBeUndefined();
      const written = fs.readFileSync(res.results[0].png_path!);
      expect(written.equals(rawBytes)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('kills the sandbox even when runCode throws', async () => {
    const writes: Array<{ path: string; size: number }> = [];
    let killed = false;
    const sandbox: SandboxLike = {
      files: {
        async write(p, d) {
          writes.push({ path: p, size: d.length });
          return {} as any;
        },
      },
      async runCode() {
        throw new Error('boom');
      },
      async kill() {
        killed = true;
      },
    };
    await expect(
      runPythonOnDataTool(
        { code: 'boom' },
        { ensureTemplateFn: noopEnsure, createSandbox: async () => sandbox },
      ),
    ).rejects.toThrow('boom');
    expect(killed).toBe(true);
  });
});

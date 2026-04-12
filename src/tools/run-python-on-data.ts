// run_python_on_data — run a Python snippet inside an E2B sandbox that has
// pandas / numpy / matplotlib preinstalled, with optional input-file upload
// and PNG capture. See plan/add_chat_to_data_tool.md for the design.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { Sandbox } from '@e2b/code-interpreter';
import type { Execution, Result } from '@e2b/code-interpreter';
import { ensureTemplate } from '../e2b/ensure-template.js';
import { TEMPLATE_NAME } from '../e2b/template.js';

// --- Constants ----------------------------------------------------------

const MAX_OUTPUT_CHARS = 100 * 1024; // 100 KB, per plan §4.5
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 300_000; // 5 min ceiling per plan §4.3

// --- Schema (Zod) -------------------------------------------------------

export const runPythonOnDataSchema = {
  code: z
    .string()
    .describe('要在 E2B 沙箱里执行的 Python 代码，相当于一个 Jupyter cell。'),
  files: z
    .array(
      z.object({
        local_path: z
          .string()
          .describe('本地绝对路径，tool 会读取后上传到沙箱。'),
        remote_path: z
          .string()
          .describe("沙箱内目标绝对路径，必须以 /home/user/ 或 /tmp/ 开头。"),
      }),
    )
    .optional()
    .describe('可选的上传文件列表，默认空。'),
  output_dir: z
    .string()
    .optional()
    .describe(
      '可选：matplotlib 产出的 PNG 会写到这个目录，默认 os.tmpdir()。目录必须已存在。',
    ),
  timeout_ms: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('同时作用于 sandbox 生命周期和 runCode 执行，默认 60000，上限 300000。'),
};

// --- Business types -----------------------------------------------------

export interface RunPythonOnDataParams {
  code: string;
  files?: Array<{ local_path: string; remote_path: string }>;
  output_dir?: string;
  timeout_ms?: number;
}

export interface RunPythonOnDataResult {
  stdout: string;
  stderr: string;
  error:
    | null
    | {
        name: string;
        value: string;
        traceback: string;
      };
  results: Array<{
    text: string;
    png_path?: string;
  }>;
}

/**
 * Testing seam: inject a custom sandbox factory. Production code leaves this
 * undefined and we use `Sandbox.create(TEMPLATE_NAME, {...})` from
 * @e2b/code-interpreter.
 *
 * We also expose ensureTemplate so unit tests can bypass the Promise-cache
 * (which otherwise leaks between tests).
 */
export interface RunPythonOnDataDeps {
  createSandbox?: (
    templateName: string,
    opts: { apiKey: string; timeoutMs: number },
  ) => Promise<SandboxLike>;
  ensureTemplateFn?: (opts: { apiKey: string }) => Promise<void>;
}

/** Structural subset of the real Sandbox we actually use — for mocking. */
export interface SandboxLike {
  files: {
    write(path: string, data: Uint8Array | Buffer): Promise<unknown>;
  };
  runCode(code: string, opts: { timeoutMs: number }): Promise<Execution>;
  kill(): Promise<void>;
}

// --- Helpers ------------------------------------------------------------

function truncate(s: string, max = MAX_OUTPUT_CHARS): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + '...[truncated]';
}

function isAbsolutePath(p: string): boolean {
  return path.isAbsolute(p);
}

function isAllowedRemotePath(p: string): boolean {
  return p.startsWith('/home/user/') || p.startsWith('/tmp/');
}

function clampTimeout(t: number | undefined): number {
  if (!t || !Number.isFinite(t) || t <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(t, MAX_TIMEOUT_MS);
}

/** Thrown for validation / env errors; the MCP wrapper will isError=true. */
export class RunPythonOnDataInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunPythonOnDataInputError';
  }
}

// --- Main ---------------------------------------------------------------

export async function runPythonOnDataTool(
  params: RunPythonOnDataParams,
  deps: RunPythonOnDataDeps = {},
): Promise<RunPythonOnDataResult> {
  // 1. E2B_API_KEY lazy check — only matters for this tool. Other tools
  //    (wxt_login etc.) keep working even if the user never set it.
  const apiKey = (process.env.E2B_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new RunPythonOnDataInputError(
      '缺少 E2B_API_KEY 环境变量。请在项目根目录的 .env 文件或 MCP 客户端配置里设置后再调用 run_python_on_data。',
    );
  }

  // 2. Validate files[]
  const files = params.files ?? [];
  for (const [i, f] of files.entries()) {
    if (!isAbsolutePath(f.local_path)) {
      throw new RunPythonOnDataInputError(
        `files[${i}].local_path 必须是绝对路径，收到: ${f.local_path}`,
      );
    }
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(f.local_path);
    } catch {
      throw new RunPythonOnDataInputError(
        `files[${i}].local_path 不存在或不可读: ${f.local_path}`,
      );
    }
    if (!stat.isFile()) {
      throw new RunPythonOnDataInputError(
        `files[${i}].local_path 不是一个文件: ${f.local_path}`,
      );
    }
    if (!isAbsolutePath(f.remote_path)) {
      throw new RunPythonOnDataInputError(
        `files[${i}].remote_path 必须是绝对路径，收到: ${f.remote_path}`,
      );
    }
    if (!isAllowedRemotePath(f.remote_path)) {
      throw new RunPythonOnDataInputError(
        `files[${i}].remote_path 必须以 /home/user/ 或 /tmp/ 开头，收到: ${f.remote_path}`,
      );
    }
  }

  // 3. output_dir: if set, must exist & be a dir. Else use os.tmpdir().
  const outputDir = params.output_dir ?? os.tmpdir();
  if (params.output_dir !== undefined) {
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(params.output_dir);
    } catch {
      throw new RunPythonOnDataInputError(
        `output_dir 不存在: ${params.output_dir}（不自动创建）`,
      );
    }
    if (!stat.isDirectory()) {
      throw new RunPythonOnDataInputError(
        `output_dir 不是目录: ${params.output_dir}`,
      );
    }
  }

  const timeoutMs = clampTimeout(params.timeout_ms);

  // 4. Ensure template (lazy build, cached process-wide).
  const ensureFn = deps.ensureTemplateFn ?? ensureTemplate;
  await ensureFn({ apiKey });

  // 5. Spin up sandbox. Use try/finally so we always kill it.
  const createFn =
    deps.createSandbox ??
    (async (name: string, opts: { apiKey: string; timeoutMs: number }) => {
      return (await Sandbox.create(name, {
        apiKey: opts.apiKey,
        timeoutMs: opts.timeoutMs,
      })) as unknown as SandboxLike;
    });

  const sandbox = await createFn(TEMPLATE_NAME, { apiKey, timeoutMs });

  try {
    // 6. Upload files sequentially (keep it simple, data-analysis payloads
    //    are usually small; we can parallelise later if it matters).
    for (const f of files) {
      const buf = await fsp.readFile(f.local_path);
      await sandbox.files.write(f.remote_path, buf);
    }

    // 7. Run the user code.
    const execution = await sandbox.runCode(params.code, { timeoutMs });

    // 8. Assemble result payload.
    return buildResult(execution, outputDir);
  } finally {
    // Fire-and-forget: if kill fails, don't mask the original result /
    // error. Log to stderr so it's still visible.
    try {
      await sandbox.kill();
    } catch (err) {
      console.error(
        `[e2b] failed to kill sandbox: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

function buildResult(
  execution: Execution,
  outputDir: string,
): RunPythonOnDataResult {
  const stdout = truncate((execution.logs?.stdout ?? []).join(''));
  const stderr = truncate((execution.logs?.stderr ?? []).join(''));

  const error = execution.error
    ? {
        name: execution.error.name,
        value: execution.error.value,
        traceback: execution.error.traceback,
      }
    : null;

  const results: RunPythonOnDataResult['results'] = [];
  const runId = Date.now();
  execution.results.forEach((r: Result, idx: number) => {
    const entry: { text: string; png_path?: string } = { text: r.text ?? '' };
    if (r.png) {
      const filename = `eshop-${runId}-${idx}.png`;
      const fullPath = path.join(outputDir, filename);
      // r.png is base64-encoded PNG
      fs.writeFileSync(fullPath, Buffer.from(r.png, 'base64'));
      entry.png_path = fullPath;
    }
    results.push(entry);
  });

  return { stdout, stderr, error, results };
}

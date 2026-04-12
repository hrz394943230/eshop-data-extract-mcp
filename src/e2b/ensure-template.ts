// ensureTemplate — idempotent, concurrency-safe lazy build of the
// eshop-chat-with-data E2B template.
//
// The FIRST call per process does:
//   1. Template.exists(TEMPLATE_NAME) — cheap API probe
//   2. If not: Template.build(template, TEMPLATE_NAME, {...}) and wait.
//
// Every subsequent call (concurrent or sequential) awaits the SAME cached
// Promise — the build happens at most once in a process's lifetime.
//
// If the probe OR build rejects, the cache is cleared so the next call gets
// a fresh attempt. Successful calls keep their resolved Promise forever.
//
// Build logs are streamed to `console.error` to stay out of MCP stdio's JSON
// channel (stdout), matching the existing tool conventions in this project.

import { Template, LogEntry } from 'e2b';
import { template, TEMPLATE_NAME } from './template.js';

/** Options that can be plumbed in for tests — all optional in production. */
export interface EnsureTemplateOpts {
  apiKey?: string;
  /**
   * Swappable hooks so unit tests can assert concurrency behavior without
   * hitting the real E2B API. Production code leaves them undefined and
   * we use the real `Template.exists` / `Template.build`.
   */
  exists?: (name: string, opts: { apiKey?: string }) => Promise<boolean>;
  build?: (name: string, opts: {
    apiKey?: string;
    cpuCount: number;
    memoryMB: number;
    onBuildLogs: (entry: LogEntry) => void;
  }) => Promise<void>;
  /** stderr writer — overridable for quieter tests. */
  logger?: (line: string) => void;
}

let cached: Promise<void> | null = null;

export function __resetEnsureTemplateCache(): void {
  cached = null;
}

export function ensureTemplate(opts: EnsureTemplateOpts = {}): Promise<void> {
  if (cached) return cached;

  const logger = opts.logger ?? ((line: string) => console.error(line));

  const existsFn = opts.exists
    ?? ((name: string, o: { apiKey?: string }) => Template.exists(name, o));
  const buildFn = opts.build
    ?? (async (
      name: string,
      o: {
        apiKey?: string;
        cpuCount: number;
        memoryMB: number;
        onBuildLogs: (entry: LogEntry) => void;
      },
    ) => {
      await Template.build(template, name, {
        apiKey: o.apiKey,
        cpuCount: o.cpuCount,
        memoryMB: o.memoryMB,
        onBuildLogs: o.onBuildLogs,
      });
    });

  const run = async (): Promise<void> => {
    logger(`[e2b] checking template "${TEMPLATE_NAME}" ...`);
    const already = await existsFn(TEMPLATE_NAME, { apiKey: opts.apiKey });
    if (already) {
      logger(`[e2b] template "${TEMPLATE_NAME}" already exists, skipping build`);
      return;
    }

    logger(
      `[e2b] template "${TEMPLATE_NAME}" not found, building (this takes ~1-2 min on first call)...`,
    );
    await buildFn(TEMPLATE_NAME, {
      apiKey: opts.apiKey,
      cpuCount: 2,
      memoryMB: 2048,
      onBuildLogs: (entry: LogEntry) => {
        logger(`[e2b build] ${entry.level}: ${entry.message}`);
      },
    });
    logger(`[e2b] template "${TEMPLATE_NAME}" build complete`);
  };

  // Seed the cache synchronously with an in-flight Promise so concurrent
  // callers share it. On rejection, evict so a later call can retry.
  cached = run().catch((err) => {
    cached = null;
    throw err;
  });
  return cached;
}

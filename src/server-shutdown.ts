/** Share cleanup between transport-close notifications and signal shutdown. */
export function createServerShutdown(
  server: { close(): Promise<void>; server: { onclose?: () => void } },
  dispose: () => Promise<void>,
) {
  let cleanupPromise: Promise<void> | undefined;
  let shutdownPromise: Promise<void> | undefined;
  const cleanup = () => cleanupPromise ??= Promise.resolve().then(dispose);
  const previousOnClose = server.server.onclose;
  server.server.onclose = () => {
    previousOnClose?.();
    void cleanup().catch(() => {});
  };
  return () => shutdownPromise ??= (async () => {
    try { await server.close(); }
    finally { await cleanup(); }
  })();
}

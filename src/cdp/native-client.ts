/** Internal adapter predicates only; readiness never substitutes for authentication. */
export function nativeClientReadyExpression(origin: string, ready: string): string {
  return `new Promise(resolve => {
    const deadline = Date.now() + 8000;
    const signal = typeof readSignal === 'undefined' ? undefined : readSignal;
    let timer;
    const finish = ready => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(ready);
    };
    const stop = () => finish(false);
    const check = () => {
      if (signal?.aborted || location.origin !== ${JSON.stringify(origin)}) return finish(false);
      if (${ready}) return finish(true);
      if (Date.now() >= deadline) return finish(false);
      timer = setTimeout(check, 100);
    };
    signal?.addEventListener('abort', stop, { once: true });
    check();
  })`;
}

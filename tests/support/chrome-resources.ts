import { AsyncLocalStorage } from 'node:async_hooks';
import RawCDP from 'chrome-remote-interface';
import { StdioClientTransport as RawTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { it as vitestIt, onTestFinished } from 'vitest';

export class ResourceScope {
  private ended = false;
  private cleanup: Array<() => Promise<void>> = [];
  private disposal?: Promise<void>;
  private pending = new Set<Promise<unknown>>();
  assertActive() {
    if (this.ended) throw new Error('Test resource scope has finished');
  }
  own(close: () => Promise<void>): () => Promise<void> {
    let closing: Promise<void> | undefined;
    const once = () => closing ??= Promise.resolve().then(close);
    this.cleanup.push(once);
    return once;
  }
  async acquire<T>(create: () => Promise<T>, close: (resource: T) => Promise<void>): Promise<T> {
    this.assertActive();
    const creating = create();
    this.pending.add(creating);
    try {
      const resource = await creating;
      const dispose = this.own(() => close(resource));
      if (this.ended) { await dispose(); this.assertActive(); }
      return resource;
    } finally { this.pending.delete(creating); }
  }
  dispose(): Promise<void> {
    this.ended = true;
    return this.disposal ??= (async () => {
      await Promise.allSettled([...this.pending]);
      const errors: unknown[] = [];
      for (const close of this.cleanup.reverse()) {
        try { await close(); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, 'Test resource cleanup failed');
    })();
  }
}
const contexts = new AsyncLocalStorage<ResourceScope>();
export function currentScope() { return contexts.getStore(); }
export function runInScope<T>(scope: ResourceScope, body: () => T): T { return contexts.run(scope, body); }

// This adapter deliberately supports only the registration forms used here.
// Vitest fixtures/extend/for and context callbacks are not part of this API.
type ScopedCase = string | number | boolean | Record<string, unknown>;
interface ScopedRegistration {
  (name: string, body: () => void | Promise<void>, timeout?: number): void;
  each<T extends ScopedCase>(cases: readonly T[]): (name: string, body: (value: T) => void | Promise<void>, timeout?: number) => void;
}
function executeOwned(body: () => void | Promise<void>) {
  const scope = new ResourceScope();
  onTestFinished(() => scope.dispose());
  return contexts.run(scope, body);
}
function scopedRegistration(registration: Pick<typeof vitestIt, 'each'> & ((name: string, body: () => void | Promise<void>, timeout?: number) => void)): ScopedRegistration {
  const register = (name: string, body: () => void | Promise<void>, timeout?: number) => {
    registration(name, () => executeOwned(body), timeout);
  };
  const each = <T extends ScopedCase>(cases: readonly T[]) => (name: string, body: (value: T) => void | Promise<void>, timeout?: number) => {
    if (cases.some(Array.isArray)) throw new Error('Tuple cases are not supported by scoped tests');
    registration.each(cases)(name, (value: T) => executeOwned(() => body(value)), timeout);
  };
  return Object.assign(register, { each });
}
export const it = Object.assign(scopedRegistration(vitestIt), { fails: scopedRegistration(vitestIt.fails) });

const ownedTargets = new Map<string, () => Promise<void>>();
const targetKey = (options: { port?: number; host?: string; id?: string }) => `${options.host ?? 'localhost'}:${options.port ?? 9222}:${options.id}`;
async function connect(options?: RawCDP.Options): Promise<RawCDP.Client> {
  if (arguments.length > 1 || typeof options === 'function') throw new Error('Scoped CDP supports Promise connections only');
  const scope = contexts.getStore();
  if (!scope) return RawCDP(options);
  return scope.acquire(async () => {
    const client = await RawCDP(options);
    const originalClose = client.close.bind(client);
    const close = scope.own(originalClose);
    client.close = close;
    return client;
  }, client => client.close());
};
export const CDP = Object.assign(connect, {
  List: RawCDP.List,
  Version: RawCDP.Version,
  async New(options: Parameters<typeof RawCDP.New>[0]) {
    const scope = contexts.getStore();
    if (!scope) return RawCDP.New(options);
    return scope.acquire(async () => {
      const target = await RawCDP.New(options);
      const closeOptions = { ...options, id: target.id };
      const close = scope.own(async () => {
        // A production operation may already have closed its own work page.
        if ((await RawCDP.List(options)).some(page => page.id === target.id)) await RawCDP.Close(closeOptions);
      });
      ownedTargets.set(targetKey(closeOptions), close);
      return target;
    }, async target => { await ownedTargets.get(targetKey({ ...options, id: target.id }))?.(); });
  },
  async Close(options: Parameters<typeof RawCDP.Close>[0]) {
    const close = ownedTargets.get(targetKey(options));
    if (close) return close();
    return RawCDP.Close(options);
  },
});
export class StdioClientTransport extends RawTransport {
  private scope = contexts.getStore();
  private closeOnce: () => Promise<void>;
  private closed = false;
  constructor(...args: ConstructorParameters<typeof RawTransport>) {
    super(...args);
    this.scope?.assertActive();
    let closed: Promise<void> | undefined;
    this.closeOnce = () => { this.closed = true; return closed ??= super.close(); };
    this.scope?.own(this.closeOnce);
  }
  override async start() {
    this.scope?.assertActive();
    if (this.closed) throw new Error('Test transport has closed');
    return super.start();
  }
  override close() { return this.closeOnce(); }
}

import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import CDP from 'chrome-remote-interface';
import lockfile from 'proper-lockfile';
import { CdpPageError } from '../cdp/page-errors.js';
import { CDP_PORT, REQUEST_TIMEOUT } from '../config.js';
import { launchChrome, launchMerchantLoginChrome } from './chrome-launcher.js';
import { chromeProfileEndpoint, isolatedChromeProfile } from './chrome-profile.js';

type Profile = 'buyer' | 'merchant';
type Mode = 'interactive' | 'headless';
type Endpoint = { url: URL; mode: Mode };
type LoginTabs = Record<string, string>;

const interactiveProfile = new AsyncLocalStorage<Profile>();
const nativeLoginHandoff = new AsyncLocalStorage<string>();
const transitions = new Map<string, Promise<Endpoint | undefined>>();
const children = new Map<string, ChildProcess>();
const verified = new Map<string, string>();
const nativeChildren = new WeakMap<ChildProcess, { started: number; spawned: number }>();

function chromeExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

export async function completeNativeMerchantLogin(child: ChildProcess): Promise<void> {
  if (chromeExited(child)) return;
  const pid = child.pid;
  const launch = nativeChildren.get(child);
  if (!pid || !launch) throw new CdpPageError('CHROME_NATIVE_EXIT_FAILED');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  const signal = controller.signal;
  const exited = once(child, 'exit', { signal });
  const exec = promisify(execFile);
  const quit = async () => {
    if (process.platform === 'darwin') {
      const parent = await exec('/bin/ps', ['-o', 'ppid=', '-p', String(pid)], { signal });
      if (Number(parent.stdout.trim()) !== process.pid || chromeExited(child)) {
        throw new CdpPageError('CHROME_NATIVE_EXIT_FAILED');
      }
      await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
        `function run(argv) {
          ObjC.import("AppKit");
          const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0]));
          if (ObjC.unwrap(app.executableURL.path) !== argv[1] || !app.terminate) throw Error("Quit failed");
        }`,
        String(pid), child.spawnfile], { signal });
    } else if (process.platform === 'win32') {
      await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `$chrome = Get-Process -Id ${pid} -ErrorAction Stop
        $null = $chrome.Handle
        $started = ([DateTimeOffset]$chrome.StartTime).ToUnixTimeMilliseconds()
        if ($started -lt ${launch.started} -or $started -gt ${launch.spawned} -or
          $chrome.ProcessName -ne 'chrome' -or !$chrome.CloseMainWindow()) { exit 1 }`],
      { signal, windowsHide: true });
    } else if (!child.kill('SIGTERM')) {
      throw new CdpPageError('CHROME_NATIVE_EXIT_FAILED');
    }
  };
  try {
    await Promise.all([exited, quit()]);
  } catch {
    if (!chromeExited(child)) {
      throw new CdpPageError(signal.aborted ? 'CHROME_NATIVE_EXIT_TIMEOUT' : 'CHROME_NATIVE_EXIT_FAILED');
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function nativeLoginLock(dir: string): string {
  return path.join(dir, 'eshop-mcp-native-login');
}

// A killed harness can leave the lock directory behind. Check with a stale
// window instead of trusting existence alone: a live login keeps refreshing
// the lock, while an orphan older than the window must not block readers.
// Do not acquire a probe lock here: concurrent platform checks would then
// mistake each other's short-lived probes for an active native login.
async function nativeLoginPending(dir: string): Promise<boolean> {
  return lockfile.check(nativeLoginLock(dir), { realpath: false, stale: 30_000 });
}

async function assertNativeLoginIdle(dir: string, profile: Profile): Promise<void> {
  if (profile === 'merchant' && nativeLoginHandoff.getStore() !== dir &&
      await nativeLoginPending(dir)) {
    throw new CdpPageError('CHROME_NATIVE_LOGIN_PENDING');
  }
}

export async function startNativeMerchantLogin(entry: string, resume: (error?: CdpPageError) => Promise<void>): Promise<ChildProcess> {
  const dir = await profileDirectory('merchant');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const releaseLogin = await lockfile.lock(nativeLoginLock(dir), { realpath: false }).catch(error => {
    if (error.code === 'ELOCKED') throw new CdpPageError('CHROME_NATIVE_LOGIN_PENDING');
    throw error;
  });
  try {
    const releaseMode = await lockfile.lock(path.join(dir, 'eshop-mcp-mode'), { realpath: false }).catch(error => {
      if (error.code === 'ELOCKED') throw new CdpPageError('CHROME_MODE_BUSY');
      throw error;
    });
    try {
      const current = await readEndpoint(dir, 'merchant');
      if (current && !await stopChrome(dir, 'merchant', current, false)) {
        throw new CdpPageError('CHROME_MODE_EXTERNAL');
      }
      const started = Date.now();
      const child = launchMerchantLoginChrome(dir, entry);
      await once(child, 'spawn').catch((error: NodeJS.ErrnoException) => {
        throw new CdpPageError(error.code === 'ENOENT' ? 'CHROME_NOT_FOUND' : 'CHROME_START_FAILED');
      });
      nativeChildren.set(child, { started, spawned: Date.now() });
      child.once('exit', () => {
        void nativeLoginHandoff.run(dir, async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
          let error: CdpPageError | undefined;
          try {
            if (process.platform !== 'win32') await waitForProfileUnlock(dir, controller.signal);
          } catch {
            error = new CdpPageError('CHROME_NATIVE_PROFILE_BUSY');
          } finally {
            clearTimeout(timer);
            controller.abort();
          }
          await resume(error);
        })
          .finally(releaseLogin)
          .catch(() => { console.error('商家 Chrome 登录续接失败。请再次调用 login 查看当前状态。'); });
      });
      return child;
    } finally {
      await releaseMode();
    }
  } catch (error) {
    await releaseLogin();
    throw error;
  }
}

export function withInteractiveChrome<T>(profile: Profile, run: () => Promise<T>): Promise<T> {
  return interactiveProfile.run(profile, run);
}

export async function withChromeLogin<T>(profile: Profile, run: (tabs?: LoginTabs) => Promise<T>, scope?: string): Promise<T> {
  if (profile === 'merchant' && CDP_PORT !== 0) return withInteractiveChrome(profile, () => run());
  return withChromeProfileLogin(profile, async dir => {
    const tabs = scope ? await checkRetainedLogin(dir, profile, scope) : undefined;
    return withInteractiveChrome(profile, () => run(tabs));
  });
}

export async function withChromeProfileLogin<T>(profile: Profile, run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await profileDirectory(profile);
  await assertNativeLoginIdle(dir, profile);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(path.join(dir, 'eshop-mcp-login'), { realpath: false }).catch(error => {
    if (error.code === 'ELOCKED') throw new CdpPageError('LOGIN_IN_PROGRESS');
    throw error;
  });
  try {
    await assertNativeLoginIdle(dir, profile);
    return await run(dir);
  } finally {
    await release();
  }
}

async function checkRetainedLogin(dir: string, profile: Profile, scope: string): Promise<LoginTabs | undefined> {
  const pending = await fs.readFile(path.join(dir, 'eshop-mcp-login.json'), 'utf8')
    .then(value => JSON.parse(value) as { endpoint?: string; scope?: string; tabs?: LoginTabs })
    .catch(() => undefined);
  if (!pending?.tabs) return;
  const current = await readEndpoint(dir, profile);
  if (current?.mode !== 'interactive' || current.url.href !== pending.endpoint) return;
  const endpoint = await verifiedEndpoint(dir, current);
  const client = await CDP({ target: endpoint.href, local: true });
  try {
    const { targetInfos } = await client.Target.getTargets();
    const open = Object.fromEntries(Object.entries(pending.tabs).filter(([, targetId]) =>
      targetInfos.some(target => target.targetId === targetId)));
    if (Object.keys(open).length && pending.scope !== scope) throw new CdpPageError('LOGIN_IN_PROGRESS');
    return open;
  } finally {
    await client.close().catch(() => {});
  }
}

export async function retainMerchantChromeLogin(scope: string, tabs: LoginTabs): Promise<void> {
  if (CDP_PORT !== 0) return;
  const dir = await profileDirectory('merchant');
  const current = await readEndpoint(dir, 'merchant');
  if (current?.mode !== 'interactive') return;
  const file = path.join(dir, 'eshop-mcp-login.json');
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify({ scope, tabs, endpoint: current.url.href }), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

export async function withBuyerBrowserRead<T>(run: () => Promise<T>): Promise<T> {
  const dir = await profileDirectory('buyer');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const lease = path.join(dir, `eshop-mcp-read-${process.pid}-${randomUUID()}`);
  await fs.writeFile(lease, '', { flag: 'wx', mode: 0o600 });
  try {
    if (await lockfile.check(path.join(dir, 'eshop-mcp-login'), { realpath: false })) {
      throw new CdpPageError('LOGIN_IN_PROGRESS');
    }
    return await run();
  } finally {
    await fs.unlink(lease).catch(() => {});
  }
}

async function buyerReadActive(dir: string): Promise<boolean> {
  for (const filename of await fs.readdir(dir)) {
    const match = /^eshop-mcp-read-(\d+)-[\da-f-]{36}$/.exec(filename);
    if (!match) continue;
    try {
      process.kill(Number(match[1]), 0);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return true;
      await fs.unlink(path.join(dir, filename)).catch(() => {});
    }
  }
  return false;
}

async function readEndpoint(dir: string, profile: Profile): Promise<Endpoint | undefined> {
  try {
    const url = await chromeProfileEndpoint(dir, profile);
    const response = await fetch(`http://${url.host}/json/version`, {
      signal: AbortSignal.timeout(1_000), redirect: 'error',
    });
    if (!response.ok) return;
    const info = await response.json() as { webSocketDebuggerUrl?: string; 'User-Agent'?: string };
    if (info.webSocketDebuggerUrl !== url.href || !info['User-Agent']) return;
    return { url, mode: info['User-Agent'].includes('HeadlessChrome/') ? 'headless' : 'interactive' };
  } catch (error) {
    if (error instanceof CdpPageError) throw error;
  }
}

async function isManaged(client: CDP.Client, dir: string): Promise<boolean> {
  return (await profileArguments(client, dir))?.includes('--eshop-mcp-managed') === true;
}

async function profileArguments(client: CDP.Client, dir: string): Promise<string[] | undefined> {
  const info = await client.Browser.getBrowserCommandLine().catch(() => undefined);
  if (info?.arguments) {
    return profileDirectoryArguments(info.arguments, dir) ? info.arguments : undefined;
  }
  // Chrome 仅在 --enable-automation 下返回 Browser.getBrowserCommandLine。
  // 交互模式为规避淘宝滑块刻意不携带该参数，因此改用浏览器进程的
  // 操作系统命令行校验同一个隔离目录。
  const { processInfo } = await client.SystemInfo.getProcessInfo().catch(() => ({ processInfo: [] }));
  const pid = processInfo.find(entry => entry.type === 'browser')?.id;
  if (!pid) return;
  const command = await processCommandLine(pid).catch(() => undefined);
  const prefix = '--user-data-dir=';
  const marker = `${prefix}${dir}`;
  if (!command || command.split(marker).length !== 2) return;
  const rest = command.slice(command.indexOf(marker) + marker.length);
  if (rest && !/^\s/.test(rest)) return;
  return command.includes(' --eshop-mcp-managed ') || command.endsWith(' --eshop-mcp-managed')
    ? [marker, '--eshop-mcp-managed']
    : [marker];
}

function profileDirectoryArguments(args: string[], dir: string): boolean {
  const prefix = '--user-data-dir=';
  const directories = args.filter(arg => arg.startsWith(prefix));
  const declared = directories?.[0]?.slice(prefix.length);
  return Boolean(declared) && directories.length === 1 && path.isAbsolute(declared) && declared === dir;
}

async function processCommandLine(pid: number): Promise<string | undefined> {
  const exec = promisify(execFile);
  if (process.platform === 'win32') {
    const { stdout } = await exec('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
    ], { windowsHide: true, timeout: 5_000 });
    return stdout.trim() || undefined;
  }
  const { stdout } = await exec('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], { timeout: 5_000 });
  return stdout.trim() || undefined;
}

async function verifiedEndpoint(dir: string, endpoint: Endpoint): Promise<URL> {
  if (verified.get(dir) === endpoint.url.href) return endpoint.url;
  const client = await CDP({ target: endpoint.url.href, local: true });
  try {
    if (!await profileArguments(client, dir)) {
      throw new CdpPageError('CHROME_MODE_EXTERNAL');
    }
    verified.set(dir, endpoint.url.href);
    return endpoint.url;
  } finally {
    await client.close().catch(() => {});
  }
}

async function startChrome(dir: string, profile: Profile, mode: Mode): Promise<Endpoint> {
  const abort = new AbortController();
  try {
    return await new Promise<Endpoint>((resolve, reject) => {
      const checkEndpoint = () => {
        void readEndpoint(dir, profile).then(endpoint => {
          if (!endpoint) return;
          if (endpoint.mode === mode) resolve(endpoint);
          else reject(new CdpPageError('CHROME_MODE_EXTERNAL'));
        }, reject);
      };
      const watcher = watch(dir, { signal: abort.signal }, (_event, name) => {
        if (name === null || name === 'DevToolsActivePort') checkEndpoint();
      });
      watcher.once('error', reject);
      const timer = setTimeout(() => reject(new CdpPageError('CHROME_START_TIMEOUT')), REQUEST_TIMEOUT);
      abort.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });

      const restoreTabs = profile === 'merchant' && mode === 'headless' && nativeLoginHandoff.getStore() === dir;
      const child = launchChrome(0, dir, mode, restoreTabs);
      children.set(dir, child);
      child.once('error', (error: NodeJS.ErrnoException) => {
        if (children.get(dir) === child) children.delete(dir);
        reject(new CdpPageError(error.code === 'ENOENT' ? 'CHROME_NOT_FOUND' : 'CHROME_START_FAILED'));
      });
      child.once('exit', () => {
        if (children.get(dir) === child) children.delete(dir);
        // Chrome's singleton can hand off a launch to an existing process.
        void readEndpoint(dir, profile).then(endpoint => {
          if (endpoint?.mode === mode) resolve(endpoint);
          else reject(new CdpPageError('CHROME_MODE_EXTERNAL'));
        }, reject);
      });
      checkEndpoint();
    });
  } finally {
    abort.abort();
  }
}

async function waitForProfileUnlock(dir: string, signal: AbortSignal): Promise<void> {
  const lock = path.join(dir, 'SingletonLock');
  return new Promise((resolve, reject) => {
    const check = () => {
      void fs.lstat(lock).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') resolve();
        else reject(error);
      });
    };
    const watcher = watch(dir, { signal }, (_event, name) => {
      if (name === null || name === 'SingletonLock') check();
    });
    watcher.once('error', reject);
    signal.addEventListener('abort', () => reject(new CdpPageError('CHROME_MODE_BUSY')), { once: true });
    check();
  });
}

async function stopChrome(dir: string, profile: Profile, endpoint: Endpoint, finishLogin: boolean): Promise<boolean> {
  const client = await CDP({ target: endpoint.url.href, local: true });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT);
  try {
    if (!await isManaged(client, dir)) return false;
    if (!finishLogin && endpoint.mode === 'interactive') {
      const loginActive = await lockfile.check(path.join(dir, 'eshop-mcp-login'), { realpath: false });
      if (loginActive) throw new CdpPageError('LOGIN_IN_PROGRESS');
      // 商家交互模式可能停在官方登录/授权页，不能擅自关闭。买家交互模式只用于
      // 搜索等短任务；是否有读者由下面的 buyerReadActive 租约判断，Chrome 自带
      // 的 newtab/whats-new 标签不应阻止其回到 headless 取数模式。
      if (profile === 'merchant') {
        const { targetInfos } = await client.Target.getTargets();
        if (targetInfos.some(target => target.type === 'page')) {
          throw new CdpPageError('LOGIN_IN_PROGRESS');
        }
      }
    }
    if (profile === 'merchant' && endpoint.mode === 'headless') {
      const { targetInfos } = await client.Target.getTargets();
      if (targetInfos.some(target => target.type === 'page' && target.attached)) {
        throw new CdpPageError('CHROME_MODE_BUSY');
      }
    }
    if (profile === 'buyer' && endpoint.mode === 'headless' && await buyerReadActive(dir)) {
      throw new CdpPageError('CHROME_MODE_BUSY');
    }

    const child = children.get(dir);
    let exited: Promise<unknown>;
    if (child) {
      exited = once(child, 'exit', { signal: abort.signal });
    } else if (process.platform === 'win32') {
      const { processInfo } = await client.SystemInfo.getProcessInfo();
      const pid = processInfo.find(info => info.type === 'browser')?.id;
      if (!Number.isSafeInteger(pid) || !pid || pid <= 0) throw new CdpPageError('CHROME_MODE_BUSY');
      exited = promisify(execFile)('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { Wait-Process -Id ${pid} -ErrorAction Stop }`,
      ], { signal: abort.signal, windowsHide: true });
    } else {
      exited = waitForProfileUnlock(dir, abort.signal);
    }
    const closing = client.Browser.close();
    // Chrome may disconnect CDP before replying to Browser.close. Exit or
    // release of its singleton lock is the signal that the profile is reusable.
    await Promise.all([exited, closing.catch(() => {})]);
    return true;
  } finally {
    clearTimeout(timer);
    abort.abort();
    await client.close().catch(() => {});
  }
}

async function transition(dir: string, profile: Profile, mode: Mode, finishLogin: boolean): Promise<Endpoint | undefined> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(path.join(dir, 'eshop-mcp-mode'), { realpath: false }).catch(error => {
    if (error.code === 'ELOCKED') throw new CdpPageError('CHROME_MODE_BUSY');
    throw error;
  });
  try {
    await assertNativeLoginIdle(dir, profile);
    const current = await readEndpoint(dir, profile);
    if (current?.mode === mode) return current;
    if (current && !await stopChrome(dir, profile, current, finishLogin)) {
      if (finishLogin) return;
      // A deliberately prestarted buyer browser remains under its operator's
      // control. Its directory is still verified before callers can use it.
      if (profile === 'buyer' && mode === 'interactive') return current;
      throw new CdpPageError('CHROME_MODE_EXTERNAL');
    }
    return startChrome(dir, profile, mode);
  } finally {
    await release();
  }
}

async function profileDirectory(profile: Profile): Promise<string> {
  return isolatedChromeProfile(profile).catch(() => { throw new CdpPageError('CHROME_PROFILE_INVALID'); });
}

async function changeMode(dir: string, profile: Profile, mode: Mode, finishLogin: boolean): Promise<Endpoint | undefined> {
  const previous = transitions.get(dir) ?? Promise.resolve();
  const changing = previous.catch(() => undefined).then(() => transition(dir, profile, mode, finishLogin));
  transitions.set(dir, changing);
  try {
    return await changing;
  } finally {
    if (transitions.get(dir) === changing) transitions.delete(dir);
  }
}

export async function managedChromeEndpoint(profile: Profile, allowLaunch: boolean): Promise<URL> {
  const dir = await profileDirectory(profile);
  await assertNativeLoginIdle(dir, profile);
  const mode = interactiveProfile.getStore() === profile ? 'interactive' : 'headless';
  const pending = transitions.get(dir);
  if (pending) await pending;
  const running = await readEndpoint(dir, profile);
  if (running?.mode === mode) return verifiedEndpoint(dir, running);
  if (!allowLaunch) {
    throw new CdpPageError(running ? 'LOGIN_IN_PROGRESS' : 'CDP_UNAVAILABLE');
  }
  const endpoint = await changeMode(dir, profile, mode, false);
  if (!endpoint) throw new CdpPageError('CDP_UNAVAILABLE');
  return verifiedEndpoint(dir, endpoint);
}

export async function finishManagedChromeLogin(profile: Profile): Promise<void> {
  const dir = await profileDirectory(profile);
  const current = await readEndpoint(dir, profile);
  if (current?.mode === 'interactive') {
    await changeMode(dir, profile, 'headless', true);
  }
  if (profile === 'merchant') await fs.unlink(path.join(dir, 'eshop-mcp-login.json')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
}

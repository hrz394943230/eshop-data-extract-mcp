import type { ChildProcess } from 'node:child_process';
import type { Protocol } from 'devtools-protocol';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageDefinition, PageIdentity } from '../cdp/page-session.js';
import { selectTaobaoStarRoleExpression } from '../cdp/taobao-star.js';
import { CDP_PORT } from '../config.js';
import {
  closeOwnedPageTarget, connectBrowserTarget, connectPageTarget, createOwnedPageTarget,
  finishMerchantChromeLogin, forgetClosedPageTarget, isOwnedBrowserTarget, withLoginPage,
} from './cdp-browser.js';
import { activateAndFocus, ensureCdpAvailable } from './cdp.js';
import {
  completeNativeMerchantLogin, retainMerchantChromeLogin, startNativeMerchantLogin, withChromeLogin, withChromeProfileLogin,
} from './managed-chrome.js';
import { captureBrowserPlatformSession } from './manager.js';
import { clearPlatformAccessStatus, recordPlatformPermissionDenied } from './platform-status.js';
import { PLATFORMS, getPlatform } from './platform-registry.js';

export const loginGroups = ['douyin', 'taobao_tmall'] as const;
export type LoginGroup = typeof loginGroups[number];
export const groupPlatformIds = PLATFORMS.filter(p => p.loginEntry).map(p => p.id);
export interface GroupLoginOptions {
  group: LoginGroup;
  primary_platform?: string;
  platforms?: string[];
  tab_ids?: Partial<Record<string, string>>;
}
type Target = Protocol.Target.TargetInfo;
export interface GroupPlatformStatus {
  platform: string;
  tab_id?: string;
  status: 'ready' | 'needs_login' | 'needs_verification' | 'permission_denied' | 'needs_selection' | 'unverified' | 'error';
  identity?: PageIdentity;
  code?: CdpPageError['code'];
  message: string;
}
const remembered = new Map<string, Map<string, string>>();
const backgroundPrompts = new Map<string, string>();
let active = false;
const primaryDefaults: Record<LoginGroup, string> = { douyin: 'douyin_shop', taobao_tmall: 'sycm' };
const retryable = new Set(['AUTH_EXPIRED', 'AUTH_UNVERIFIED', 'PAGE_CHANGED', 'PAGE_UNSUPPORTED', 'PAGE_READ_FAILED']);
let lastTaobaoLogin: {
  requested: string[];
  pending: boolean;
  statuses: Omit<GroupPlatformStatus, 'tab_id' | 'identity'>[];
  unvisited: string[];
} | undefined;
let nativeLogin: {
  scope: string;
  child: ChildProcess;
  phase: 'waiting_user_login' | 'closing_browser' | 'exit_failed' | 'verifying' | 'finished';
  startedAt: string;
  updatedAt: string;
  code?: CdpPageError['code'];
} | undefined;

function changeNativePhase(phase: NonNullable<typeof nativeLogin>['phase'], code?: CdpPageError['code']) {
  if (nativeLogin) Object.assign(nativeLogin, { phase, code, updatedAt: new Date().toISOString() });
}

export function latestTaobaoMerchantLogin(): (NonNullable<typeof lastTaobaoLogin> & {
  phase?: NonNullable<typeof nativeLogin>['phase'];
  started_at?: string;
  updated_at?: string;
  code?: CdpPageError['code'];
}) | undefined {
  if (!lastTaobaoLogin) return;
  return { ...lastTaobaoLogin, phase: nativeLogin?.phase, started_at: nativeLogin?.startedAt,
    updated_at: nativeLogin?.updatedAt, code: nativeLogin?.code };
}

function failure(platform: string, error: unknown, tab_id?: string): GroupPlatformStatus {
  const safe = error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
  const status = safe.code === 'AUTH_EXPIRED' ? 'needs_login' : safe.code === 'PLATFORM_VERIFICATION' ? 'needs_verification' :
    safe.code === 'PERMISSION_DENIED' ? 'permission_denied' :
    ['TAB_REQUIRED', 'ROLE_SELECTION_REQUIRED'].includes(safe.code) ? 'needs_selection' :
    ['AUTH_UNVERIFIED', 'PAGE_UNSUPPORTED', 'IDENTITY_MISMATCH'].includes(safe.code) ? 'unverified' : 'error';
  return { platform, tab_id, status, code: safe.code, message: safe.message };
}

async function capture(platform: string, tabId: string, expected?: PageIdentity): Promise<GroupPlatformStatus> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      const identity = await captureBrowserPlatformSession(platform, tabId, expected);
      return { platform, tab_id: tabId, status: 'ready', identity, message: '会话已核验并登记' };
    } catch (error) {
      if (!(error instanceof CdpPageError) || !retryable.has(error.code) || Date.now() >= deadline) return failure(platform, error, tabId);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}

async function captureAfterNavigation(platform: string, tabId: string): Promise<GroupPlatformStatus> {
  const page = await connectPageTarget(tabId);
  let expired = false;
  let changed = false;
  let wake: (() => void) | undefined;
  const notify = () => { changed = true; wake?.(); };
  const unsubscribe = [
    page.Page.frameStoppedLoading(notify),
    page.Page.navigatedWithinDocument(notify),
  ];
  const expire = () => { expired = true; notify(); };
  let timer = setTimeout(expire, 5_000);
  let starRoleSelected = false;
  try {
    await page.Page.enable();
    for (;;) {
      changed = false;
      try {
        const identity = await captureBrowserPlatformSession(platform, tabId);
        return { platform, tab_id: tabId, status: 'ready', identity, message: '会话已核验并登记' };
      } catch (error) {
        const result = failure(platform, error, tabId);
        const waitingForStarRole = platform === 'taobao_star' && result.code === 'ROLE_SELECTION_REQUIRED';
        if (waitingForStarRole && !starRoleSelected) {
          const selected = await page.Runtime.evaluate({
            expression: selectTaobaoStarRoleExpression, awaitPromise: true, returnByValue: true, timeout: 6_000,
          }).catch(() => undefined);
          if (selected?.result.value !== true) return result;
          starRoleSelected = true;
          clearTimeout(timer);
          expired = false;
          timer = setTimeout(expire, 8_000);
          continue;
        }
        if (!result.code || (!retryable.has(result.code) && !waitingForStarRole) || expired) return result;
        if (!changed) await new Promise<void>(resolve => { wake = resolve; });
      }
    }
  } finally {
    clearTimeout(timer);
    unsubscribe.forEach(off => off());
    await page.close().catch(() => {});
  }
}

/** Use an isolated profile for official authentication and independent platform registration. */
export async function loginMerchantGroup(options: GroupLoginOptions) {
  if (active) throw new CdpPageError('LOGIN_IN_PROGRESS');
  const primary = options.primary_platform ?? primaryDefaults[options.group];
  const requested = [...new Set([primary, ...(options.platforms ?? PLATFORMS.filter(p => p.loginEntry?.group === options.group).map(p => p.id))])];
  if (![...requested, ...Object.keys(options.tab_ids ?? {})].every(id => PLATFORMS.some(p => p.id === id && p.loginEntry?.group === options.group))) {
    throw new CdpPageError('PAGE_UNSUPPORTED');
  }
  active = true;
  const scope = JSON.stringify([options.group, primary, [...requested].sort()]);
  const background = options.group === 'taobao_tmall' && CDP_PORT === 0 && !options.tab_ids;
  try {
    const run = async (retainedTabs?: Partial<Record<string, string>>, resumedAfterManualLogin = false) => {
      if (!await ensureCdpAvailable()) throw new CdpPageError('CDP_UNAVAILABLE');
      const browser = await connectBrowserTarget();
      const owned = new Set<string>();
      const preserved = new Set<string>();
      let completed: { message: string } | undefined;
      try {
        const { browserContextIds } = await browser.Target.getBrowserContexts();
        const isolated = new Set(browserContextIds);
        const targets = async () => (await browser.Target.getTargets()).targetInfos.filter(target =>
          target.type === 'page' && !target.subtype && !isOwnedBrowserTarget(target) && !isolated.has(target.browserContextId ?? ''));
        // A caller-selected primary separates resumable sessions for different browser contexts/accounts.
        const key = `${options.group}:${primary}:${options.tab_ids?.[primary] ?? 'default'}`;
        const tabs = (!background ? remembered.get(key) : undefined) ?? new Map<string, string>();
        for (const [platform, targetId] of Object.entries(retainedTabs ?? {})) {
          if (targetId) tabs.set(platform, targetId);
        }
        if (!background) remembered.set(key, tabs);
        let context: string | undefined;
        let primarySelected = false;
        async function select(platformId: string): Promise<Target> {
          const platform = getPlatform(platformId);
          const definition = (platform.merchantPage ?? await platform.getReportPage?.()) as PageDefinition;
          const pages = await targets();
          const explicit = options.tab_ids?.[platformId];
          const known = explicit ?? tabs.get(platformId);
          let selected = known ? pages.find(page => page.targetId === known) : undefined;
          const promptId = background ? backgroundPrompts.get(platformId) : undefined;
          if (!selected && promptId) {
            const info = await browser.Target.getTargetInfo({ targetId: promptId }).catch(() => undefined);
            if (info && isOwnedBrowserTarget(info.targetInfo) && !isolated.has(info.targetInfo.browserContextId ?? '')) {
              selected = info.targetInfo;
              owned.add(promptId);
            } else if (!info) {
              forgetClosedPageTarget(promptId);
            }
            backgroundPrompts.delete(platformId);
          }
          if (explicit && !selected) throw new CdpPageError('TAB_NOT_FOUND');
          if (selected && primarySelected && selected.browserContextId !== context) throw new CdpPageError('IDENTITY_MISMATCH');
          if (!selected && (!background || resumedAfterManualLogin)) {
            const candidates = pages.filter(page => {
              if (primarySelected && page.browserContextId !== context) return false;
              try {
                const url = new URL(page.url);
                const state = definition.classify(url);
                return state === 'supported' || (resumedAfterManualLogin &&
                  url.origin === new URL(platform.loginEntry!.url).origin &&
                  (state === 'verification' || state === 'role_selection'));
              } catch { return false; }
            });
            // Several report tabs do not imply several logins. Let the official
            // entry resolve the profile's session instead of choosing a report tab.
            selected = candidates.length === 1 ? candidates[0] : undefined;
          }
          if (!selected) {
            const targetOptions = { url: platform.loginEntry!.url,
              ...(primarySelected && context ? { browserContextId: context } : {}), background: background || primarySelected };
            let targetId: string;
            if (background) {
              targetId = await createOwnedPageTarget(browser, targetOptions);
              owned.add(targetId);
            } else {
              ({ targetId } = await browser.Target.createTarget(targetOptions));
            }
            const info = await browser.Target.getTargetInfo({ targetId });
            selected = info.targetInfo;
          }
          if (primarySelected && selected.browserContextId !== context) throw new CdpPageError('IDENTITY_MISMATCH');
          tabs.set(platformId, selected.targetId);
          return selected;
        }
        function readTarget<T>(tabId: string, read: () => Promise<T>) {
          return background ? withLoginPage(tabId, read) : read();
        }
        const captureTarget = (id: string, target: Target) => background
          ? readTarget(target.targetId, () => captureAfterNavigation(id, target.targetId))
          : capture(id, target.targetId);
        const results: GroupPlatformStatus[] = [];
        try {
          const source = await select(primary);
          context = source.browserContextId;
          primarySelected = true;
          results.push(await captureTarget(primary, source));
        } catch (error) { results.push(failure(primary, error)); }
        if (resumedAfterManualLogin || results[0].status === 'ready' ||
            (background && ['permission_denied', 'needs_selection'].includes(results[0].status))) {
          for (const platform of requested.slice(1)) {
            try {
              const target = await select(platform);
              results.push(await captureTarget(platform, target));
            } catch (error) { results.push(failure(platform, error)); }
          }
          // Visiting a sibling can rotate shared cookies. Refresh snapshots only after all SSO visits,
          // retaining each platform's own identity (advertiser IDs and seller IDs are not interchangeable).
          for (let i = 0; i < results.length; i++) {
            const result = results[i];
            if (result.status === 'ready') {
              if (background) {
                const tabId = result.tab_id!;
                try { await readTarget(tabId, () => captureBrowserPlatformSession(result.platform, tabId, result.identity)); }
                catch (error) { results[i] = failure(result.platform, error, result.tab_id); }
              } else {
                results[i] = await capture(result.platform, result.tab_id!, result.identity);
              }
            }
          }
        }
        await Promise.all(results.map(result => result.status === 'permission_denied'
          ? recordPlatformPermissionDenied(result.platform, {
            code: result.code, ...(result.identity?.accountId && { accountId: result.identity.accountId }),
          }).catch(() => {})
          : result.status === 'ready' ? clearPlatformAccessStatus(result.platform).catch(() => {}) : undefined));
        const pending = results.filter(result => result.tab_id &&
          ['needs_login', 'needs_verification', 'needs_selection', 'unverified'].includes(result.status));
        if (background) {
          for (const result of pending) {
            const id = result.tab_id!;
            if (owned.has(id) && ['PLATFORM_VERIFICATION', 'ROLE_SELECTION_REQUIRED'].includes(result.code ?? '')) {
              preserved.add(id);
              backgroundPrompts.set(result.platform, id);
            }
          }
        }
        if (!background && pending.length) {
          await retainMerchantChromeLogin(scope, Object.fromEntries(pending.map(result => [result.platform, result.tab_id!])));
          await activateAndFocus(pending[0].tab_id!).catch(() => {});
        }
        const ready = results.filter(result => result.status === 'ready').length;
        const result = {
          group: options.group, success: ready === requested.length,
          status: ready === requested.length ? 'ready' : ready > 0 ? 'partial' : 'action_required',
          message: ready === requested.length ? '所选平台均已就绪' :
            pending.length && background ? '需要人工操作的后台可使用 login 指定为主入口。已登记的平台可以继续使用。' :
            pending.length ? '请在保留的 Chrome 标签完成扫码、账号选择或授权，然后使用相同参数再次调用。也可以关闭此次登录窗口，先查询已登记的平台。' :
            '请查看各平台的登录结果。已登记的平台可独立取数。',
          platforms: results, pending_platforms: requested.filter(id => !results.some(result => result.platform === id)),
          tab_ids: Object.fromEntries(requested.filter(id => tabs.has(id)).map(id => [id, tabs.get(id)!])),
        };
        if (!background && !pending.length) completed = result;
        return result;
      } finally {
        await Promise.allSettled([...owned].filter(id => !preserved.has(id)).map(id => closeOwnedPageTarget(browser, id)));
        await browser.close().catch(() => {});
        if (completed) {
          try {
            await finishMerchantChromeLogin();
          } catch {
            completed.message += ' 会话已登记，但 Chrome 尚未切换到无头模式。请退出此次登录窗口后重试取数。';
          }
        }
      }
    };
    if (!background) return await withChromeLogin('merchant', run, scope);

    if (lastTaobaoLogin?.pending && nativeLogin) {
      if (nativeLogin.scope !== scope) throw new CdpPageError('CHROME_NATIVE_LOGIN_PENDING');
      if (nativeLogin.phase !== 'verifying') {
        changeNativePhase('closing_browser');
        try {
          await completeNativeMerchantLogin(nativeLogin.child);
        } catch (error) {
          if (nativeLogin.phase === 'closing_browser') {
            changeNativePhase('exit_failed', error instanceof CdpPageError ? error.code : 'CHROME_NATIVE_EXIT_FAILED');
            throw error;
          }
        }
      }
      return {
        group: options.group, success: false, status: 'action_required',
        message: lastTaobaoLogin.pending ? new CdpPageError('CHROME_NATIVE_VERIFYING').message :
          '本次浏览器接管已结束，请调用 check_login_status 查看各后台结果。',
        platforms: [], pending_platforms: requested, tab_ids: {},
      };
    }

    let releasePreflight!: () => void;
    const preflightReleased = new Promise<void>(resolve => { releasePreflight = resolve; });
    try {
      return await withChromeProfileLogin('merchant', async () => {
        const result = await run();
        const main = result.platforms[0];
        if (!['needs_login', 'needs_verification', 'needs_selection'].includes(main.status) &&
            !['AUTH_UNVERIFIED', 'PAGE_UNSUPPORTED'].includes(main.code ?? '')) {
          nativeLogin = undefined;
          lastTaobaoLogin = {
            requested, pending: false, unvisited: result.pending_platforms,
            statuses: result.platforms.map(({ tab_id: _tab, identity: _identity, ...status }) => status),
          };
          return result;
        }

        const handoff: NonNullable<typeof lastTaobaoLogin> = {
          requested, pending: true, statuses: [], unvisited: requested,
        };
        const pending = new CdpPageError('CHROME_NATIVE_LOGIN_PENDING');
        const child = await startNativeMerchantLogin(getPlatform(primary).loginEntry!.url, async handoffError => {
          await preflightReleased;
          changeNativePhase('verifying');
          try {
            if (handoffError) throw handoffError;
            const resumed = await withChromeProfileLogin('merchant', () => run(undefined, true));
            handoff.statuses = resumed.platforms.map(({ tab_id: _tab, identity: _identity, ...status }) => status);
            handoff.unvisited = resumed.pending_platforms;
          } catch (error) {
            const { tab_id: _tab, identity: _identity, ...status } = failure(primary, error);
            handoff.statuses = [status];
            handoff.unvisited = requested.filter(id => id !== primary);
          } finally {
            changeNativePhase('finished');
            handoff.pending = false;
          }
        });
        const now = new Date().toISOString();
        nativeLogin = { child, scope, phase: 'waiting_user_login', startedAt: now, updatedAt: now };
        lastTaobaoLogin = handoff;
        return { ...result, message: pending.message };
      });
    } finally {
      releasePreflight();
    }
  } finally { active = false; }
}

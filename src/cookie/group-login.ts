import type { Protocol } from 'devtools-protocol';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageDefinition, PageIdentity } from '../cdp/page-session.js';
import { connectBrowserTarget, finishMerchantChromeLogin, isOwnedBrowserTarget } from './cdp-browser.js';
import { activateAndFocus, ensureCdpAvailable } from './cdp.js';
import { retainMerchantChromeLogin, withChromeLogin } from './managed-chrome.js';
import { captureBrowserPlatformSession } from './manager.js';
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
let active = false;
const primaryDefaults: Record<LoginGroup, string> = { douyin: 'douyin_shop', taobao_tmall: 'sycm' };
const retryable = new Set(['AUTH_EXPIRED', 'AUTH_UNVERIFIED', 'PAGE_CHANGED', 'PAGE_UNSUPPORTED', 'PAGE_READ_FAILED']);

function failure(platform: string, error: unknown, tab_id?: string): GroupPlatformStatus {
  const safe = error instanceof CdpPageError ? error : new CdpPageError('PAGE_READ_FAILED');
  const status = safe.code === 'AUTH_EXPIRED' ? 'needs_login' : safe.code === 'PLATFORM_VERIFICATION' ? 'needs_verification' :
    safe.code === 'PERMISSION_DENIED' ? 'permission_denied' : safe.code === 'TAB_REQUIRED' ? 'needs_selection' :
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

/** Interactive bootstrap; all pages stay open so scanning and permission prompts can be resumed. */
export async function loginMerchantGroup(options: GroupLoginOptions) {
  if (active) throw new CdpPageError('LOGIN_IN_PROGRESS');
  const primary = options.primary_platform ?? primaryDefaults[options.group];
  const requested = [...new Set([primary, ...(options.platforms ?? PLATFORMS.filter(p => p.loginEntry?.group === options.group).map(p => p.id))])];
  if (![...requested, ...Object.keys(options.tab_ids ?? {})].every(id => PLATFORMS.some(p => p.id === id && p.loginEntry?.group === options.group))) {
    throw new CdpPageError('PAGE_UNSUPPORTED');
  }
  active = true;
  const scope = JSON.stringify([options.group, primary, [...requested].sort()]);
  try {
    return await withChromeLogin('merchant', async retainedTabs => {
      if (!await ensureCdpAvailable()) throw new CdpPageError('CDP_UNAVAILABLE');
      const browser = await connectBrowserTarget();
      let completed: { message: string } | undefined;
      try {
        const { browserContextIds } = await browser.Target.getBrowserContexts();
        const isolated = new Set(browserContextIds);
        const targets = async () => (await browser.Target.getTargets()).targetInfos.filter(target =>
          target.type === 'page' && !target.subtype && !isOwnedBrowserTarget(target) && !isolated.has(target.browserContextId ?? ''));
        // A caller-selected primary separates resumable sessions for different browser contexts/accounts.
        const key = `${options.group}:${primary}:${options.tab_ids?.[primary] ?? 'default'}`;
        const tabs = remembered.get(key) ?? new Map<string, string>();
        for (const [platform, targetId] of Object.entries(retainedTabs ?? {})) tabs.set(platform, targetId);
        remembered.set(key, tabs);
        let context: string | undefined;
        let primarySelected = false;
        async function select(platformId: string): Promise<Target> {
          const platform = getPlatform(platformId);
          const definition = (platform.merchantPage ?? await platform.getReportPage?.()) as PageDefinition;
          const pages = await targets();
          const explicit = options.tab_ids?.[platformId];
          const known = explicit ?? tabs.get(platformId);
          let selected = known ? pages.find(page => page.targetId === known) : undefined;
          if (explicit && !selected) throw new CdpPageError('TAB_NOT_FOUND');
          if (selected && primarySelected && selected.browserContextId !== context) throw new CdpPageError('IDENTITY_MISMATCH');
          if (!selected) {
            const candidates = pages.filter(page => {
              if (primarySelected && page.browserContextId !== context) return false;
              try { return definition.classify(new URL(page.url)) === 'supported'; } catch { return false; }
            });
            // Several report tabs do not imply several logins. Let the official
            // entry resolve the profile's session instead of choosing a report tab.
            selected = candidates.length === 1 ? candidates[0] : undefined;
          }
          if (!selected) {
            const { targetId } = await browser.Target.createTarget({ url: platform.loginEntry!.url,
              ...(primarySelected && context ? { browserContextId: context } : {}), background: primarySelected });
            const info = await browser.Target.getTargetInfo({ targetId });
            selected = info.targetInfo;
          }
          if (primarySelected && selected.browserContextId !== context) throw new CdpPageError('IDENTITY_MISMATCH');
          tabs.set(platformId, selected.targetId);
          return selected;
        }
        const results: GroupPlatformStatus[] = [];
        try {
          const source = await select(primary);
          context = source.browserContextId;
          primarySelected = true;
          results.push(await capture(primary, source.targetId));
        } catch (error) { results.push(failure(primary, error)); }
        if (results[0].status === 'ready') {
          for (const platform of requested.slice(1)) {
            try {
              const target = await select(platform);
              results.push(await capture(platform, target.targetId));
            } catch (error) { results.push(failure(platform, error)); }
          }
          // Visiting a sibling can rotate shared cookies. Refresh snapshots only after all SSO visits,
          // retaining each platform's own identity (advertiser IDs and seller IDs are not interchangeable).
          for (let i = 0; i < results.length; i++) {
            const result = results[i];
            if (result.status === 'ready') results[i] = await capture(result.platform, result.tab_id!, result.identity);
          }
        }
        const pending = results.filter(result => result.tab_id &&
          ['needs_login', 'needs_verification', 'needs_selection', 'unverified'].includes(result.status));
        if (pending.length) {
          await retainMerchantChromeLogin(scope, Object.fromEntries(pending.map(result => [result.platform, result.tab_id!])));
          await activateAndFocus(pending[0].tab_id!).catch(() => {});
        }
        const ready = results.filter(result => result.status === 'ready').length;
        const result = {
          group: options.group, success: ready === requested.length,
          status: ready === requested.length ? 'ready' : ready > 0 ? 'partial' : 'action_required',
          message: ready === requested.length ? '所选平台均已就绪' :
            pending.length ? '请在保留的 Chrome 标签完成扫码、账号选择或授权，然后使用相同参数再次调用。也可以关闭此次登录窗口，先查询已登记的平台。' :
            '请查看各平台的登录结果。已登记的平台可独立取数。',
          platforms: results, pending_platforms: requested.filter(id => !results.some(result => result.platform === id)),
          tab_ids: Object.fromEntries(requested.filter(id => tabs.has(id)).map(id => [id, tabs.get(id)!])),
        };
        if (!pending.length) completed = result;
        return result;
      } finally {
        await browser.close().catch(() => {});
        if (completed) {
          try {
            await finishMerchantChromeLogin();
          } catch {
            completed.message += ' 会话已登记，但 Chrome 尚未切换到无头模式。请退出此次登录窗口后重试取数。';
          }
        }
      }
    }, scope);
  } finally { active = false; }
}

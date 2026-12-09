const messages = {
  CDP_UNAVAILABLE: '无法连接本机 Chrome，请调用对应平台的 login 打开浏览器后重试',
  CHROME_NOT_FOUND: '未找到本机 Google Chrome，请安装后重试',
  CHROME_START_FAILED: '无法启动独立的 Chrome，请检查系统是否允许启动 Google Chrome',
  CHROME_START_TIMEOUT: '独立 Chrome 未在时限内提供调试连接，请检查 Chrome 是否在该配置目录中运行',
  CHROME_PROFILE_INVALID: '无法使用独立 Chrome 配置目录，请检查目录权限以及它与日常 Chrome、买家和商家配置的隔离',
  CHROME_MODE_BUSY: '浏览器正在切换模式，请稍后重试',
  CHROME_MODE_EXTERNAL: '此配置目录已由另一个 Chrome 实例使用。请退出对应实例后重试',
  CHROME_NATIVE_LOGIN_PENDING: '请在独立商家 Chrome 完成官方操作，然后用相同参数再次调用 login，由 MCP 接管浏览器并核验各后台。',
  CHROME_NATIVE_EXIT_FAILED: 'MCP 未能正常退出本次商家 Chrome。请处理退出提示后重试；若仍失败，可从该实例菜单选择退出，MCP 将自动续接。',
  CHROME_NATIVE_EXIT_TIMEOUT: '商家 Chrome 未在时限内退出。请处理退出提示后重试；若仍失败，可从该实例菜单选择退出，MCP 将自动续接。',
  CHROME_NATIVE_PROFILE_BUSY: '商家 Chrome 已退出，但配置未在时限内释放。请检查是否有其他 Chrome 使用该商家配置，再调用 login 重试。',
  CHROME_NATIVE_VERIFYING: '商家 Chrome 已退出，MCP 正在接管配置并逐平台核验，请调用 check_login_status 查看进度。',
  CDP_EXTERNAL_UNAVAILABLE: '无法连接 CDP_PORT 指定的 Chrome，请检查该实例或移除 CDP_PORT 以自动启动独立 Chrome',
  CDP_CONFIGURATION_CONFLICT: '请移除 CDP_PORT 以自动管理 CHROME_USER_DATA_DIR 指定的 Chrome，或只设置 CDP_PORT 连接外部实例',
  CDP_EXTERNAL_PROFILE_UNVERIFIED: '外部 Chrome 必须通过 --enable-automation 和独立的 --user-data-dir 启动，供 MCP 核验配置目录',
  TAB_NOT_FOUND: '找不到指定的页面标签',
  ROLE_SELECTION_REQUIRED: '平台要求选择账号角色。请在官方页面手动完成选择。',
  TAB_REQUIRED: '无法唯一确定当前页面，请切到目标标签页，或关闭多余的同平台标签后重试',
  LOGIN_IN_PROGRESS: '此浏览器正在等待登录，请在已打开的官方窗口完成操作，再次调用 login 后重试',
  REPORT_REQUIRED: '当前页有多个匹配报表，请缩小选择范围或切换到只含目标报表的页面',
  PAGE_UNSUPPORTED: '当前页面不在支持的取数范围内',
  PAGE_CHANGED: '读取期间标签或页面已变化，请重新选择页面',
  AUTH_EXPIRED: '浏览器登录已失效，请在对应页面重新登录',
  AUTH_UNVERIFIED: '无法从当前页面确认登录身份',
  SESSION_REQUIRED: '请先使用 login 登记当前已登录商家会话',
  PERMISSION_DENIED: '当前账号没有读取此报表的权限',
  IDENTITY_MISMATCH: '页面账号、所属主账号、店铺或品牌与本次读取的身份不一致',
  PLATFORM_VERIFICATION: '平台要求人工验证。请在已打开的登录窗口完成验证。如果没有登录窗口，请调用对应平台的 login 后重试。',
  PLATFORM_RISK_CONTROL: '平台因当前环境风险拒绝读取，已停止本次操作。请在官网检查提示，等待平台恢复后再试。',
  DATE_IN_FUTURE: '结束日期不能晚于浏览器当天',
  REPORT_FILTER_INVALID: '所选筛选项不在当前报表可用范围内',
  PAGE_READ_FAILED: '页面读取失败或超时',
  PAGE_RESULT_TOO_LARGE: '页面读取结果超过大小限制',
  WORK_PAGE_CLEANUP_FAILED: '临时工作页清理失败',
};

export const verificationSurfaceSelector = [
  '[data-testid="verification-challenge"]','[data-testid="captcha"]','[data-testid="slider-captcha"]',
  '[data-testid="risk-control"]','[data-region="risk-control"]','[data-region="verification"]',
  '[aria-label="安全验证"]','[aria-label="人机验证"]','.geetest_panel','.geetest_panel_box','.nc-container','.nc_wrapper',
].join(',');
export const verificationNoticeSelector = '[role="alert"],[role="alertdialog"],[role="dialog"],dialog[open],' + verificationSurfaceSelector;
export const verificationNoticePattern =
  /请(?:先)?(?:完成|进行|输入)\s*(?:安全验证|身份验证|人机验证|滑块验证|点选验证|短信验证码?|验证码)|请(?:先)?完成验证|请(?:先)?拖动滑块|^(?:安全验证|身份验证|人机验证|滑块验证|点选验证|短信验证码?|验证码)(?:[，。！：:\s]|$)/;
export const browserHasVerificationNotice = String.raw`[...document.querySelectorAll(${JSON.stringify(verificationNoticeSelector)})].some(node => {
  if (![...node.getClientRects()].some(rect => rect.width > 0 && rect.height > 0) || getComputedStyle(node).visibility !== 'visible' ||
      node.closest('[hidden],[aria-hidden="true"]')) return false;
  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
    if (Number(getComputedStyle(ancestor).opacity) === 0) return false;
  }
  return node.matches(${JSON.stringify(verificationSurfaceSelector)}) ||
    [node.innerText,node.getAttribute('aria-label')].some(value => ${verificationNoticePattern}.test((value ?? '').trim()));
})`;

/**
 * A punish frame asking for an explicit deny is not a solvable challenge: the
 * platform has already refused this environment. Keep it separate from the
 * slider challenge so callers can tell "finish verification" from "wait for the
 * platform to lift risk control".
 */
export const riskControlSurfaceSelector = [
  'iframe[src*="action=deny"]','iframe[src*="action%3Ddeny"]','iframe[src*="punish"][src*="deny"]',
].join(',');
export const riskControlPattern = /(?:^|[?&/\s"'=])action=(?:deny|denied)(?:[&#/\s"']|$)|_____tmd_____\/(?:punish|deny)/i;
export const browserHasRiskControlNotice = String.raw`[...document.querySelectorAll(${JSON.stringify(riskControlSurfaceSelector)})].some(node => {
  if (node.tagName !== 'IFRAME' || !${riskControlPattern}.test(node.getAttribute?.('src') ?? node.src ?? '')) return false;
  if (![...node.getClientRects()].some(rect => rect.width > 0 && rect.height > 0) || getComputedStyle(node).visibility !== 'visible' ||
      node.closest('[hidden],[aria-hidden="true"]')) return false;
  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
    if (Number(getComputedStyle(ancestor).opacity) === 0) return false;
  }
  return true;
})`;

/** A punish frame without an explicit deny still hosts a solvable challenge. */
export const browserHasPunishFrame = String.raw`[...document.querySelectorAll('iframe[src*="punish"]')].some(node =>
  [...node.getClientRects()].some(rect => rect.width > 0 && rect.height > 0) &&
  !node.matches(${JSON.stringify(riskControlSurfaceSelector)}))`;

export const browserHasVerificationPayload = `payload => [payload, payload?.data].some(packet =>
  packet?.verify_center_decision_conf || packet?.verify_center_secondary_decision_conf || String(packet?.error_code) === '2046')`;

export function isBrowserVerificationResult(value: unknown) {
  return value !== null && typeof value === 'object' && 'verification' in value && value.verification === true;
}

export function isBrowserOpaqueRedirect(value: unknown) {
  return value !== null && typeof value === 'object' && 'opaqueRedirect' in value && value.opaqueRedirect === true;
}

export class CdpPageError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
    this.name = 'CdpPageError';
  }
}

export function isCdpPermissionDenied(error: unknown): boolean {
  return error instanceof CdpPageError && error.code === 'PERMISSION_DENIED';
}

export function isPlatformVerification(error: unknown): boolean {
  return error instanceof CdpPageError && error.code === 'PLATFORM_VERIFICATION';
}

export function isCdpSessionFailure(error: unknown): boolean {
  return error instanceof CdpPageError &&
    ['IDENTITY_MISMATCH', 'PAGE_CHANGED', 'AUTH_EXPIRED', 'AUTH_UNVERIFIED', 'PLATFORM_VERIFICATION', 'PLATFORM_RISK_CONTROL'].includes(error.code);
}

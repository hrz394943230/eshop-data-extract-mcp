const messages = {
  CDP_UNAVAILABLE: '无法连接本机 Chrome 调试端口',
  TAB_NOT_FOUND: '找不到指定的页面标签',
  TAB_REQUIRED: '无法唯一确定当前页面，请切到目标标签页，或关闭多余的同平台标签后重试',
  LOGIN_IN_PROGRESS: '商家登录正在进行，请在已打开的官方窗口完成当前登录后重试',
  REPORT_REQUIRED: '当前页有多个匹配报表，请缩小选择范围或切换到只含目标报表的页面',
  PAGE_UNSUPPORTED: '当前页面不在支持的取数范围内',
  PAGE_CHANGED: '读取期间标签或页面已变化，请重新选择页面',
  AUTH_EXPIRED: '浏览器登录已失效，请在对应页面重新登录',
  AUTH_UNVERIFIED: '无法从当前页面确认登录身份',
  SESSION_REQUIRED: '请先使用 login 登记当前已登录商家会话',
  PERMISSION_DENIED: '当前账号没有读取此报表的权限',
  IDENTITY_MISMATCH: '页面账号、所属主账号、店铺或品牌与本次读取的身份不一致',
  PLATFORM_VERIFICATION: '平台要求人工验证。请在 Chrome 中完成验证后重试。如果临时页已关闭，请前往对应平台官网完成验证。',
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

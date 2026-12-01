const messages = {
  CDP_UNAVAILABLE: '无法连接本机 Chrome 调试端口',
  TAB_NOT_FOUND: '找不到指定的页面标签',
  TAB_REQUIRED: '无法唯一确定当前页面，请先列出标签并指定 tab_id',
  PAGE_UNSUPPORTED: '当前页面不在支持的取数范围内',
  PAGE_CHANGED: '读取期间标签或页面已变化，请重新选择页面',
  AUTH_EXPIRED: '浏览器登录已失效，请在对应页面重新登录',
  AUTH_UNVERIFIED: '无法从当前页面确认登录身份',
  IDENTITY_MISMATCH: '页面账号或店铺与本次读取的身份不一致',
  PLATFORM_VERIFICATION: '平台要求人工验证，请在浏览器中完成后重试',
  PAGE_READ_FAILED: '页面读取失败或超时',
  PAGE_RESULT_TOO_LARGE: '页面读取结果超过大小限制',
  WORK_PAGE_CLEANUP_FAILED: '临时工作页清理失败',
};

export class CdpPageError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
    this.name = 'CdpPageError';
  }
}

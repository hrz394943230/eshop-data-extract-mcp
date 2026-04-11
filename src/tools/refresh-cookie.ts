import { isCdpAvailable, extractCookiesViaCdp } from '../cookie/cdp.js';
import { checkAccess } from '../api/client.js';
import { saveCookie, loadLatestCookie } from '../cookie/manager.js';
import type { StoredCookie } from '../api/types.js';

export async function refreshCookieTool(): Promise<{
  success: boolean;
  accountId: string;
  message: string;
  expiresHint: string;
}> {
  if (!(await isCdpAvailable())) {
    return {
      success: false,
      accountId: '',
      message: 'CDP_UNAVAILABLE: Chrome 未启动，请使用 login tool 登录',
      expiresHint: '',
    };
  }

  const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();

  if (!csrfId) {
    return {
      success: false,
      accountId: '',
      message: '无法从页面 URL 提取 csrfId，请先在 Chrome 中打开阿里妈妈',
      expiresHint: '',
    };
  }

  const res = await checkAccess(cookieString, csrfId);
  if (!res.info?.ok) {
    return {
      success: false,
      accountId: '',
      message: 'Cookie 验证失败，请使用 login tool 重新登录',
      expiresHint: '',
    };
  }

  // Use existing accountId if available
  const existing = await loadLatestCookie();
  const accountId =
    existing?.accountId || res.data?.meta?.nickName || String(res.data?.meta?.memberId || '') || 'default';
  const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

  const stored: StoredCookie = {
    accountId,
    cookieString,
    csrfId: finalCsrfId,
    cookies,
    updatedAt: new Date().toISOString(),
  };
  await saveCookie(stored);

  // Estimate expiry from cookie with longest expiry
  const maxExpiry = cookies.reduce(
    (max, c) => (c.expires > max ? c.expires : max),
    0,
  );
  const expiresHint = maxExpiry > 0
    ? `最长 cookie 过期时间: ${new Date(maxExpiry * 1000).toLocaleString()}`
    : '无法确定过期时间';

  return {
    success: true,
    accountId,
    message: `Cookie 刷新成功，账号: ${accountId}`,
    expiresHint,
  };
}

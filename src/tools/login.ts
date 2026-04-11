import { isCdpAvailable, openLoginPage, waitForLogin, extractCookiesViaCdp } from '../cookie/cdp.js';
import { launchChrome } from '../cookie/chrome-launcher.js';
import { saveCookie } from '../cookie/manager.js';
import { checkAccess } from '../api/client.js';
import type { StoredCookie } from '../api/types.js';

export async function loginTool(): Promise<{
  success: boolean;
  accountId: string;
  message: string;
}> {
  // 1. Check if Chrome is available, launch if not
  if (!(await isCdpAvailable())) {
    launchChrome();
    // Wait a bit for Chrome to start
    await new Promise((r) => setTimeout(r, 3000));

    if (!(await isCdpAvailable())) {
      return {
        success: false,
        accountId: '',
        message: 'CDP_UNAVAILABLE: 无法启动 Chrome，请手动启动带调试端口的 Chrome',
      };
    }
  }

  // 2. Open login page
  await openLoginPage();

  // 3. Wait for login (URL redirect detection)
  try {
    await waitForLogin();
  } catch (err) {
    return {
      success: false,
      accountId: '',
      message: `登录超时: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // 4. Extract cookies
  const { cookies, cookieString, csrfId } = await extractCookiesViaCdp();

  if (!csrfId) {
    return {
      success: false,
      accountId: '',
      message: '无法从页面 URL 提取 csrfId，请确认已成功登录阿里妈妈',
    };
  }

  // 5. Verify access and get account info
  const res = await checkAccess(cookieString, csrfId);
  if (!res.info?.ok) {
    return {
      success: false,
      accountId: '',
      message: '登录验证失败，请重新尝试',
    };
  }

  const accountId = res.data?.meta?.nickName || String(res.data?.meta?.memberId || '') || 'default';
  // checkAccess 返回的 csrfId 最可靠
  const finalCsrfId = res.data?.accessInfo?.csrfId || csrfId;

  // 6. Save cookie
  const stored: StoredCookie = {
    accountId,
    cookieString,
    csrfId: finalCsrfId,
    cookies,
    updatedAt: new Date().toISOString(),
  };
  await saveCookie(stored);

  return {
    success: true,
    accountId,
    message: `登录成功，账号: ${accountId}`,
  };
}

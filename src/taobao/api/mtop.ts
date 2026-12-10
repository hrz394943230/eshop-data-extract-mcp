import { TaobaoError } from './errors.js';
import type { MtopResponse } from './types.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import { taobaoPageAuthFailure, taobaoVerificationRet } from '../../cdp/taobao-page.js';

const TOKEN_EXPIRED_RE = /TOKEN_EXPIRED|TOKEN_EXOIRED|FAIL_SYS_TOKEN/;

/**
 * 根据 mtop 返回的 ret 分类，抛出对应 TaobaoError。
 * SUCCESS 不抛。日志便于实测收敛正则（首批上线后观察 `[mtop] ret=...` 再调整）。
 */
export function classifyMtopResult(result: MtopResponse<unknown>, api: string, safeText = (value: string) => value): void {
  const statuses = Array.isArray(result?.ret) ? result.ret : [];
  if (statuses.some(value =>
    typeof value === 'string' && taobaoVerificationRet.test(value.split('::', 1)[0]))) {
    throw new CdpPageError('PLATFORM_VERIFICATION');
  }
  const ret = typeof statuses[0] === 'string' ? statuses[0] : '';
  if (ret.startsWith('SUCCESS')) return;

  const safeRet = safeText(ret);
  console.error(`[mtop] api=${api} ret=${safeRet}`);

  if (/ITEM_NOT_FOUND|ITEM_DELETED|FAIL_BIZ_ITEM|ITEM_IS_OFFLINE/i.test(ret)) {
    throw new TaobaoError('ITEM_NOT_FOUND', '商品不存在或已下架', safeRet);
  }
  if (/RGV587|FAIL_SYS_USER_VALIDATE|USER_VALIDATE/i.test(ret)) {
    throw new CdpPageError('PLATFORM_RISK_CONTROL');
  }
  if (TOKEN_EXPIRED_RE.test(ret) || taobaoPageAuthFailure(ret.split('::', 1)[0]) === 'AUTH_EXPIRED') {
    throw new TaobaoError('AUTH_EXPIRED', '登录态失效，请重新登录', safeRet);
  }
  if (/FAIL_SYS_TRAFFIC|FAIL_SYS_FLOWLIMIT|FAIL_SYS_HSF_THROTTLE/.test(ret)) {
    throw new TaobaoError('RATE_LIMITED', '触发限流或反爬', safeRet);
  }
  throw new TaobaoError('API_ERROR', `mtop 调用失败: ${safeRet}`, safeRet);
}

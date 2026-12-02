import { taobaoLogin, type BuyerLoginResult } from '../cookie/manager.js';
import type { BuyerLoginOptions } from '../cookie/taobao-buyer-login.js';

export async function tbLoginTool(options: BuyerLoginOptions = {}): Promise<BuyerLoginResult> {
  return taobaoLogin(options);
}

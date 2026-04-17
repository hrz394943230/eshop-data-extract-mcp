import { taobaoLogin, type LoginResult } from '../cookie/manager.js';

export async function tbLoginTool(): Promise<LoginResult> {
  return await taobaoLogin();
}

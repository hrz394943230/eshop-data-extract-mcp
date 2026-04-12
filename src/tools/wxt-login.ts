import { loginAndExtract, type LoginResult } from '../wxt/index.js';

export async function wxtLoginTool(): Promise<LoginResult> {
  return await loginAndExtract();
}

import { loginAndExtract, type LoginResult } from '../cookie/manager.js';

export async function alimamaLoginTool(): Promise<LoginResult> {
  return await loginAndExtract();
}

import type { PlatformDef } from './platform.js';
import { wxtPlatform } from './platforms/wxt.js';
import { dmpPlatform } from './platforms/dmp.js';
import { taobaoPlatform } from './platforms/taobao.js';
import { merchantReportPlatforms } from './platforms/merchant-report.js';

/** 所有已注册平台，登录时按顺序遍历 */
export const PLATFORMS: PlatformDef[] = [
  wxtPlatform,
  dmpPlatform,
  taobaoPlatform,
  ...merchantReportPlatforms,
];

export function getPlatform(id: string): PlatformDef {
  const p = PLATFORMS.find((p) => p.id === id);
  if (!p) throw new Error(`Unknown platform: ${id}`);
  return p;
}

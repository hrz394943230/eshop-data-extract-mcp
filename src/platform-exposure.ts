/** Public release allowlist. Add platforms only after real-platform acceptance. */
export const exposedPlatformIds = [
  'taobao', 'wxt', 'dmp', 'sycm',
  'taobao_databank', 'taobao_live', 'taobao_affiliate_merchant',
  'taobao_affiliate_partner', 'taobao_star',
  'douyin_shop', 'douyin_compass', 'douyin_qianchuan', 'douyin_feige',
] as const;

export function isPlatformExposed(id: string): boolean {
  return (exposedPlatformIds as readonly string[]).includes(id);
}

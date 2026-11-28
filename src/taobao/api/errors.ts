/**
 * 淘宝 C 端 API 统一错误类型。
 *
 * 所有淘宝 API 失败路径（mtop ret 非 SUCCESS、HTTP 异常、反爬拦截、
 * JSONP 解析失败）都应抛出 TaobaoError，由 output-format.ts 统一
 * 序列化为 { error, code, ret } 结构输出给 LLM。
 */

export type TaobaoErrorCode =
  | 'ITEM_NOT_FOUND'
  | 'IDENTITY_MISMATCH'
  | 'AUTH_EXPIRED'
  | 'RATE_LIMITED'
  | 'API_ERROR'
  | 'NETWORK';

export class TaobaoError extends Error {
  constructor(
    public code: TaobaoErrorCode,
    message: string,
    public retCode?: string,
  ) {
    super(message);
    this.name = 'TaobaoError';
  }
}

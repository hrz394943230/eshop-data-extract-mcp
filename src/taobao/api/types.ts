// ─── mtop 通用响应 ───

export interface MtopResponse<T = unknown> {
  api?: string;
  v?: string;
  ret?: string[];
  data?: T;
}

// ─── 搜索结果 ───

export interface SearchResult {
  /** 商品列表 */
  items: SearchItem[];
  /** 搜索结果总数 */
  totalResults: number;
  /** 当前页码 */
  currentPage: number;
  /** 是否有更多 */
  hasMore: boolean;
}

export interface SearchItem {
  /** 商品 ID */
  item_id: string;
  /** 商品标题 */
  title: string;
  /** 搜索卡片展示价（券后/补贴后等平台展示口径） */
  price: string;
  /** 平台销量/付款人数文案；口径由平台决定，不固定为月销量 */
  sales: string;
  /** 店铺名；淘宝 C 店在 appsearch 未返回店名时为空字符串 */
  shop_name: string;
  /** 发货地 */
  location: string;
  /** 是否天猫（appsearch isB2c=1） */
  is_tmall: boolean;
  /** 头图 URL */
  pic_url: string;
}

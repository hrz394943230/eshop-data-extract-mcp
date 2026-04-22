/**
 * 淘宝商品详情 API
 *
 * 组合两个接口获取完整信息：
 * - mtop.taobao.detail.getdetail v6.0 — 基础信息、图片、SKU 文本、价格
 * - mtop.taobao.detail.getdesc v6.0 — 详情描述、商品属性、卖家 ID
 */

import { mtopRequest } from './mtop.js';

export interface ItemDetail {
  /** 商品 ID */
  item_id: string;
  /** 标题 */
  title: string;
  /** 副标题 */
  subtitle: string;
  /** 价格 */
  price: string;
  /** 收藏数 */
  favcount: number;
  /** 评论数 */
  comment_count: number;
  /** 类目 ID */
  category_id: string;
  /** SKU 提示文本 */
  sku_text: string;
  /** 主图 URL 列表 */
  images: string[];
  /** 卖家 ID */
  seller_id: string;
  /** 商品属性列表 */
  properties: Array<{ name: string; value: string }>;
  /** 详情图片 URL 列表（从描述 HTML 中提取） */
  desc_images: string[];
  /** 商品链接 */
  detail_url: string;
}

/**
 * 轻量校验 item_id 是否合法。
 *
 * 用于 qa / reviews 等接口遇到"空结果"时做兜底判别：这些接口对无效 ID
 * 往往返回合法的空响应（`total: 0`），无法从响应特征区分"ID 非法"还是
 * "真实无内容"。本函数走 mtop.taobao.detail.getdetail，无效 ID 会被
 * mtop.ts 的 classifyMtopResult 抛为 TaobaoError('ITEM_NOT_FOUND')。
 *
 * - 商品存在 → 正常返回（调用方继续返回空数组）
 * - 商品不存在 → 抛 TaobaoError('ITEM_NOT_FOUND') 给 LLM
 * - cookie 失效 → 抛 TaobaoError('AUTH_EXPIRED')
 *
 * 注意：此函数要求已登录（走 mtop 需要 _m_h5_tk）。无登录态场景不要调用。
 */
export async function verifyItemId(itemId: string): Promise<void> {
  await mtopRequest<Record<string, unknown>>(
    'mtop.taobao.detail.getdetail',
    '6.0',
    { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
  );
}

export async function getItemDetail(itemId: string): Promise<ItemDetail> {
  // 并行请求：getdetail 失败直接冒泡（ITEM_NOT_FOUND 等），
  // getdesc 失败降级为空（属性/详情图为空，保持原有静默行为）。
  const [detailRes, descSettled] = await Promise.all([
    mtopRequest<Record<string, unknown>>(
      'mtop.taobao.detail.getdetail',
      '6.0',
      { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
    ),
    mtopRequest<Record<string, unknown>>(
      'mtop.taobao.detail.getdesc',
      '6.0',
      { id: itemId, type: '1' },
    ).catch(() => null),
  ]);

  const item = (detailRes?.data?.item ?? {}) as Record<string, unknown>;
  const desc = (descSettled?.data ?? {}) as Record<string, unknown>;

  // 解析价格（从 apiStack 中获取，结构: { price: { price: { priceText: "148" } } }）
  let price = '';
  const apiStack = detailRes?.data?.apiStack;
  if (Array.isArray(apiStack)) {
    for (const entry of apiStack) {
      if (typeof entry.value === 'string') {
        try {
          const parsed = JSON.parse(entry.value);
          const priceObj = parsed?.price;
          price = priceObj?.price?.priceText || priceObj?.priceText || '';
        } catch { /* ignore */ }
      }
    }
  }

  // 解析图片列表
  const rawImages = Array.isArray(item.images) ? item.images as string[] : [];
  const images = rawImages.map((url) => {
    if (url.startsWith('//')) return `https:${url}`;
    return url;
  });

  // 解析描述
  const descHtml = String(desc.pcDescContent || '');
  const descImages = extractImagesFromHtml(descHtml);

  // 解析属性
  const rawProps = desc.itemProperties;
  const properties: Array<{ name: string; value: string }> = [];
  if (Array.isArray(rawProps)) {
    for (const p of rawProps) {
      if (p && typeof p === 'object' && 'name' in p && 'value' in p) {
        properties.push({ name: String(p.name).trim(), value: String(p.value).trim() });
      }
    }
  }

  return {
    item_id: String(item.itemId || itemId),
    title: String(item.title || ''),
    subtitle: String(item.subtitle || ''),
    price,
    favcount: Number(item.favcount) || 0,
    comment_count: Number(item.commentCount) || 0,
    category_id: String(item.categoryId || ''),
    sku_text: String(item.skuText || ''),
    images,
    seller_id: String(desc.sellerId || ''),
    properties,
    desc_images: descImages,
    detail_url: `https://item.taobao.com/item.htm?id=${itemId}`,
  };
}

function extractImagesFromHtml(html: string): string[] {
  const urls: string[] = [];
  const regex = /src=["']([^"']+)["']/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    let url = match[1];
    if (url.startsWith('//')) url = `https:${url}`;
    if (url.includes('alicdn.com') || url.includes('taobaocdn.com')) {
      urls.push(url);
    }
  }
  return urls;
}

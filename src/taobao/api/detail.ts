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

export async function getItemDetail(itemId: string): Promise<ItemDetail> {
  // 并行请求基础信息和描述
  const [detailRes, descRes] = await Promise.all([
    mtopRequest<Record<string, unknown>>(
      'mtop.taobao.detail.getdetail',
      '6.0',
      { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
    ),
    mtopRequest<Record<string, unknown>>(
      'mtop.taobao.detail.getdesc',
      '6.0',
      { id: itemId, type: '1' },
    ),
  ]);

  // 检查响应
  const detailRet = detailRes?.ret?.[0] ?? '';
  if (!detailRet.startsWith('SUCCESS')) {
    throw new Error(`获取详情失败: ${detailRet || '未知错误'}`);
  }

  const item = (detailRes?.data?.item ?? {}) as Record<string, unknown>;
  const desc = (descRes?.data ?? {}) as Record<string, unknown>;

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

/**
 * 淘宝商品详情 API
 *
 * 组合两个接口获取完整信息：
 * - mtop.taobao.detail.getdetail v6.0 — 基础信息、图片、SKU 文本、价格
 * - mtop.taobao.detail.getdesc v6.0 — 详情描述、商品属性、卖家 ID
 */

import { mtopRequest } from './mtop.js';
import { TaobaoError } from './errors.js';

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
  /** SKU 提示文本（"请选择颜色分类" 之类的占位文案） */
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
  /** SKU 列表（从 pcdetail.data.get 提取；某些商品无 SKU 则为空数组） */
  skus: SkuItem[];
}

export interface SkuItem {
  /** SKU ID */
  sku_id: string;
  /** 属性组合名（多属性用 " / " 拼接，如 "黑色 / XL"） */
  name: string;
  /** SKU 价格（priceText，如 "39.8"） */
  price: string;
  /** 库存数（priceMoney 的 SKU 维度没有库存时为 0） */
  quantity: number;
  /** SKU 对应图（多属性时取第一个有图的 value.image） */
  image: string;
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
  // 三端并发：
  //   getdetail → 老字段（subtitle/favcount/commentCount/categoryId/skuText 占位），失败冒泡（ITEM_NOT_FOUND）
  //   getdesc   → 属性 + 详情描述图，失败降级为空
  //   pcdetail  → SKU（颜色/规格/各 SKU 价格），失败降级为空 SKU
  const [detailRes, descSettled, pcDetailSettled] = await Promise.all([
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
    mtopRequest<Record<string, unknown>>(
      'mtop.taobao.pcdetail.data.get',
      '1.0',
      { id: itemId },
    ).catch(() => null),
  ]);

  const detail = parseItemDetail(detailRes, descSettled, pcDetailSettled, itemId);
  assertUsableItemDetail(detail);
  return detail;
}

/**
 * 从 getdetail + getdesc + pcdetail 的原始响应解析出 ItemDetail。
 * detailRes 已是 SUCCESS；descRes / pcDetailRes 可能为 null（降级）。
 * 供 Node 直连 / CDP backend 共用。
 */
export function parseItemDetail(
  detailRes: { data?: Record<string, unknown> } | null | undefined,
  descRes: { data?: Record<string, unknown> } | null | undefined,
  pcDetailRes: { data?: Record<string, unknown> } | null | undefined,
  itemId: string,
): ItemDetail {
  const item = (detailRes?.data?.item ?? {}) as Record<string, unknown>;
  const desc = (descRes?.data ?? {}) as Record<string, unknown>;
  const pcData = (pcDetailRes?.data ?? {}) as Record<string, unknown>;
  const pcItem = (pcData.item ?? {}) as Record<string, unknown>;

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
  if (!price) {
    const skuCore = (pcData.skuCore ?? {}) as Record<string, unknown>;
    const sku2info = (skuCore.sku2info ?? {}) as Record<string, Record<string, unknown>>;
    const defaultInfo = sku2info['0'] ?? Object.values(sku2info)[0];
    const priceObj = (defaultInfo?.price ?? {}) as Record<string, unknown>;
    price = String(priceObj.priceText || '');
  }

  // 解析图片列表
  const rawImages = Array.isArray(item.images) ? item.images as string[] : [];
  const fallbackImages = Array.isArray(pcItem.images) ? pcItem.images as string[] : [];
  const images = (rawImages.length ? rawImages : fallbackImages).map((url) => {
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

  const skus = parseSkusFromPcDetail(pcDetailRes);

  return {
    item_id: String(item.itemId || pcItem.itemId || pcItem.item_id || itemId),
    title: String(item.title || pcItem.title || ''),
    subtitle: String(item.subtitle || ''),
    price,
    favcount: Number(item.favcount) || 0,
    comment_count: Number(item.commentCount) || 0,
    category_id: String(item.categoryId || pcItem.categoryId || ''),
    sku_text: String(item.skuText || ''),
    images,
    seller_id: String(desc.sellerId || ''),
    properties,
    desc_images: descImages,
    detail_url: `https://item.taobao.com/item.htm?id=${itemId}`,
    skus,
  };
}

export function assertUsableItemDetail(detail: ItemDetail): void {
  const hasUsefulData =
    detail.title ||
    detail.images.length > 0 ||
    detail.skus.length > 0 ||
    detail.properties.length > 0;

  if (!hasUsefulData) {
    throw new TaobaoError(
      'API_ERROR',
      '淘宝详情接口返回空数据。请确认已通过 tb_login 登录个人买家账号；如果浏览器显示“商家账号不支持访问其他店铺商品详情”，需要重新执行 tb_login，并确保 CDP 后端使用买家 cookie。',
    );
  }
}

/**
 * 从 mtop.taobao.pcdetail.data.get 的响应中提取 SKU 列表。
 *
 * 结构：
 *   skuBase.props[]:  [{ pid, name, values: [{ vid, name, image? }] }]
 *   skuBase.skus[]:   [{ propPath: "pid:vid;pid:vid", skuId }]
 *   skuCore.sku2info: { [skuId]: { price: { priceText }, quantity } }
 *
 * propPath 可能多属性（"颜色;尺码"），按属性 pid:vid 对拆后 join name。
 */
export function parseSkusFromPcDetail(
  pcDetailRes: { data?: Record<string, unknown> } | null | undefined,
): SkuItem[] {
  const data = pcDetailRes?.data;
  if (!data || typeof data !== 'object') return [];

  const skuBase = (data as Record<string, unknown>).skuBase as Record<string, unknown> | undefined;
  const skuCore = (data as Record<string, unknown>).skuCore as Record<string, unknown> | undefined;
  if (!skuBase) return [];

  const propsArr = Array.isArray(skuBase.props) ? skuBase.props as Array<Record<string, unknown>> : [];
  const skusArr = Array.isArray(skuBase.skus) ? skuBase.skus as Array<Record<string, unknown>> : [];
  const sku2info = (skuCore?.sku2info ?? {}) as Record<string, Record<string, unknown>>;

  // pid → { name, values: { vid → { name, image } } }
  const propMap = new Map<string, { name: string; values: Map<string, { name: string; image: string }> }>();
  for (const p of propsArr) {
    const pid = String(p.pid || '');
    if (!pid) continue;
    const values = new Map<string, { name: string; image: string }>();
    const valsArr = Array.isArray(p.values) ? p.values as Array<Record<string, unknown>> : [];
    for (const v of valsArr) {
      values.set(String(v.vid || ''), {
        name: String(v.name || ''),
        image: String(v.image || ''),
      });
    }
    propMap.set(pid, { name: String(p.name || ''), values });
  }

  const results: SkuItem[] = [];
  for (const sku of skusArr) {
    const skuId = String(sku.skuId || '');
    if (!skuId) continue;
    const propPath = String(sku.propPath || '');

    const nameParts: string[] = [];
    let image = '';
    for (const seg of propPath.split(';').filter(Boolean)) {
      const [pid, vid] = seg.split(':');
      const prop = propMap.get(pid);
      const val = prop?.values.get(vid);
      if (val) {
        nameParts.push(val.name);
        if (!image && val.image) image = val.image;
      }
    }

    const info = sku2info[skuId] as Record<string, unknown> | undefined;
    const priceObj = (info?.price ?? {}) as Record<string, unknown>;
    const price = String(priceObj.priceText || '');
    const quantity = Number(info?.quantity) || 0;

    results.push({
      sku_id: skuId,
      name: nameParts.join(' / '),
      price,
      quantity,
      image,
    });
  }

  return results;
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

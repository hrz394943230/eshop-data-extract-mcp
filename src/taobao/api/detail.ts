/**
 * 淘宝商品详情 API
 *
 * 组合两个接口获取完整信息：
 * - mtop.taobao.detail.getdetail v6.0 — 基础信息、图片、SKU 文本、价格
 * - mtop.taobao.detail.getdesc v6.0 — 详情描述、商品属性、卖家 ID
 */

import { mtopRequest, openMtopBuyerSession } from './mtop.js';
import { TaobaoError } from './errors.js';

export type DetailSourceStatus = 'available' | 'unavailable' | 'partial' | 'rate_limited';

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
  category_name: string | null;
  shop: { id: string | null; name: string | null } | null;
  sales_text: string | null;
  videos: Array<{ url: string; cover_url: string | null }>;
  source_status: {
    images: DetailSourceStatus;
    description: DetailSourceStatus;
    sku: DetailSourceStatus;
    videos: DetailSourceStatus;
  };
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
  options: Array<{ name: string; value: string; image: string | null }>;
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
export async function verifyItemId(itemId: string, request = mtopRequest): Promise<void> {
  await request<Record<string, unknown>>(
    'mtop.taobao.detail.getdetail',
    '6.0',
    { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
  );
}

export async function getItemDetail(itemId: string): Promise<ItemDetail> {
  const { request } = await openMtopBuyerSession();
  // 三端并发：
  //   getdetail → 老字段（subtitle/favcount/commentCount/categoryId/skuText 占位），失败冒泡（ITEM_NOT_FOUND）
  //   getdesc   → 属性 + 详情描述图，失败降级为空
  //   pcdetail  → SKU（颜色/规格/各 SKU 价格），失败降级为空 SKU
  const [detailRes, descSettled, pcDetailSettled] = await Promise.all([
    request<Record<string, unknown>>(
      'mtop.taobao.detail.getdetail',
      '6.0',
      { itemNumId: itemId, exParams: JSON.stringify({ id: itemId }) },
    ),
    request<Record<string, unknown>>(
      'mtop.taobao.detail.getdesc',
      '6.0',
      { id: itemId, type: '1' },
    ).catch(() => null),
    request<Record<string, unknown>>(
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
  desktop?: Record<string, unknown> | null,
): ItemDetail {
  const item = (detailRes?.data?.item ?? {}) as Record<string, unknown>;
  const desc = (descRes?.data ?? {}) as Record<string, unknown>;
  const pcData = (pcDetailRes?.data ?? {}) as Record<string, unknown>;
  const pcItem = (pcData.item ?? {}) as Record<string, unknown>;
  const desktopItem = asRecord(desktop?.item);
  assertDetailSource(itemId, item, asRecord(detailRes?.data), pcItem, pcData, desktopItem, desc);
  const seller = asRecord(detailRes?.data?.seller);
  const pcSeller = asRecord(pcData.seller);
  const desktopSeller = asRecord(desktop?.seller);
  const shopId = domainText(desktopSeller.shopId) ?? domainText(seller.shopId) ?? domainText(pcSeller.shopId);
  const shopName = domainText(desktopSeller.shopName) ?? domainText(seller.shopName) ?? domainText(pcSeller.shopName);
  const videoSources = [desktopItem.videos, item.videos, pcItem.videos].filter(Array.isArray);
  const parsedVideoSources = videoSources.map(source => ({ source, media: parseVideos(source) }));
  const gallery = parsedVideoSources.find(entry => entry.media.length > 0)
    ?? parsedVideoSources.find(entry => entry.source.length > 0) ?? parsedVideoSources[0];
  const videos = gallery?.media ?? [];
  let salesText: string | null = null;

  // 解析价格（从 apiStack 中获取，结构: { price: { price: { priceText: "148" } } }）
  let price = '';
  const apiStack = detailRes?.data?.apiStack;
  if (Array.isArray(apiStack)) {
    for (const entry of apiStack) {
      const raw = asRecord(entry).value;
      if (typeof raw !== 'string') continue;
      let parsed: Record<string, unknown>;
      try { parsed = asRecord(JSON.parse(raw)); } catch { continue; }
      const pricedItem = asRecord(parsed.item);
      assertDetailSource(itemId, parsed, pricedItem);
      const priceObj = asRecord(parsed.price);
      price = domainText(asRecord(priceObj.price).priceText) ?? domainText(priceObj.priceText) ?? price;
      salesText ??= domainText(pricedItem.sellCount);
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
  const imageSources = [desktopItem.images, item.images, pcItem.images].filter(Array.isArray)
    .map(source => source.map(taobaoDetailMediaUrl));
  const imageSource = imageSources.find(source => source.some(Boolean))
    ?? imageSources.find(source => source.length > 0) ?? imageSources[0];
  const images = imageSource?.filter(url => url !== null) ?? [];

  // 解析描述
  const descSource = Array.isArray(desc.descImages)
    ? desc.descImages.map(taobaoDetailMediaUrl)
    : typeof desc.pcDescContent === 'string' ? taobaoDescriptionImages(desc.pcDescContent) : undefined;
  const descImages = descSource?.filter(url => url !== null) ?? [];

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

  const skuBase = mergeSkuBase(desktop?.skuBase, pcData.skuBase);
  const desktopSkuInfo = asRecord(asRecord(desktop?.skuCore).sku2info);
  const fallbackSkuInfo = asRecord(asRecord(pcData.skuCore).sku2info);
  const sku2info = { ...fallbackSkuInfo };
  for (const [id, row] of Object.entries(desktopSkuInfo)) {
    const current = asRecord(row);
    const fallback = asRecord(fallbackSkuInfo[id]);
    const quantity = current.quantity;
    sku2info[id] = {
      price: { priceText: domainText(asRecord(current.price).priceText) ?? asRecord(fallback.price).priceText },
      quantity: domainText(quantity) !== null && Number.isFinite(Number(quantity)) ? quantity : fallback.quantity,
    };
  }
  const { skus, partial: skuPartial } = parseSkuMatrix({
    data: { skuBase, skuCore: { sku2info } },
  });

  return {
    item_id: String(item.itemId || pcItem.itemId || pcItem.item_id || itemId),
    title: String(desktopItem.title || item.title || pcItem.title || ''),
    subtitle: String(item.subtitle || ''),
    price: domainText(desktop?.displayPrice) ?? price,
    favcount: Number(item.favcount) || 0,
    comment_count: Number(item.commentCount) || 0,
    category_id: String(desktopItem.categoryId || item.categoryId || pcItem.categoryId || ''),
    sku_text: String(item.skuText || ''),
    images,
    seller_id: String(desc.sellerId || ''),
    properties,
    desc_images: descImages,
    detail_url: `https://item.taobao.com/item.htm?id=${itemId}`,
    skus,
    category_name: domainText(desktopItem.categoryName) ?? domainText(item.categoryName) ?? domainText(pcItem.categoryName),
    shop: shopId || shopName ? { id: shopId, name: shopName } : null,
    sales_text: domainText(desktopItem.sellCount) ?? salesText ?? domainText(item.sellCount) ?? domainText(pcItem.sellCount),
    videos,
    source_status: {
      images: mediaSourceStatus(imageSource),
      description: mediaSourceStatus(descSource),
      sku: !Array.isArray(asRecord(skuBase).skus) ? 'unavailable' : skuPartial ? 'partial' : 'available',
      videos: !gallery ? 'unavailable' : gallery.source.some(entry => !videoUrl(entry)) ? 'partial' : 'available',
    },
  };
}

function mediaSourceStatus(source: Array<string | null> | undefined): DetailSourceStatus {
  return !source ? 'unavailable' : source.includes(null) ? 'partial' : 'available';
}

function assertDetailSource(itemId: string, ...sources: Record<string, unknown>[]): void {
  for (const source of sources) {
    const ids = [domainText(source.itemId), domainText(source.item_id)];
    if (ids.some(id => id !== null && id !== itemId)) {
      throw new TaobaoError('IDENTITY_MISMATCH', '淘宝详情来源返回了另一件商品');
    }
  }
}

function mergeSkuBase(desktop: unknown, fallback: unknown): unknown {
  const page = asRecord(desktop);
  const pc = asRecord(fallback);
  if (!Array.isArray(page.skus)) return fallback;
  if (!Array.isArray(pc.skus)) return desktop;
  return {
    skus: mergeSkuEntries(page.skus, pc.skus, 'skuId'),
    props: mergeSkuEntries(page.props, pc.props, 'pid'),
  };
}

function mergeSkuEntries(
  preferred: unknown, fallback: unknown, idKey: 'skuId' | 'pid' | 'vid',
): Record<string, unknown>[] {
  const entries = new Map<string, Record<string, unknown>>();
  const invalidSkus: Record<string, unknown>[] = [];
  for (const source of [preferred, fallback]) {
    if (!Array.isArray(source)) continue;
    for (const raw of source) {
      const row = asRecord(raw);
      const id = domainText(row[idKey]);
      if (id === null) {
        if (idKey === 'skuId') invalidSkus.push(row);
        continue;
      }
      const existing = entries.get(id);
      if (!existing) {
        entries.set(id, row);
      } else {
        const values = Object.fromEntries(Object.entries(existing).filter(([, v]) => v != null && v !== ''));
        const merged = { ...row, ...values };
        if (idKey === 'pid') merged.values = mergeSkuEntries(existing.values, row.values, 'vid');
        entries.set(id, merged);
      }
    }
  }
  return [...entries.values(), ...invalidSkus];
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
  return parseSkuMatrix(pcDetailRes).skus;
}

function parseSkuMatrix(pcDetailRes: { data?: Record<string, unknown> } | null | undefined) {
  const data = pcDetailRes?.data;
  if (!data || typeof data !== 'object') return { skus: [], partial: false };

  const skuBase = (data as Record<string, unknown>).skuBase as Record<string, unknown> | undefined;
  const skuCore = (data as Record<string, unknown>).skuCore as Record<string, unknown> | undefined;
  if (!skuBase) return { skus: [], partial: false };

  const propsArr = Array.isArray(skuBase.props) ? skuBase.props as Array<Record<string, unknown>> : [];
  const skusArr = Array.isArray(skuBase.skus) ? skuBase.skus as Array<Record<string, unknown>> : [];
  const sku2info = (skuCore?.sku2info ?? {}) as Record<string, Record<string, unknown>>;

  // pid → { name, values: { vid → { name, image } } }
  type SkuOption = { name: string; image: string | null; imageRejected: boolean };
  const propMap = new Map<string, { name: string; values: Map<string, SkuOption> }>();
  for (const p of propsArr) {
    const pid = String(p.pid || '');
    if (!pid) continue;
    const values = new Map<string, SkuOption>();
    const valsArr = Array.isArray(p.values) ? p.values as Array<Record<string, unknown>> : [];
    for (const v of valsArr) {
      const image = taobaoDetailMediaUrl(v.image);
      values.set(String(v.vid || ''), {
        name: String(v.name || ''),
        image,
        imageRejected: Boolean(!image && (v.imageRejected || v.image)),
      });
    }
    propMap.set(pid, { name: String(p.name || ''), values });
  }

  const results: SkuItem[] = [];
  let partial = false;
  for (const sku of skusArr) {
    const skuId = String(sku.skuId || '');
    if (!skuId) {
      partial = true;
      continue;
    }
    const propPath = String(sku.propPath || '');
    if (!propPath.trim() && propsArr.length > 0) partial = true;

    const nameParts: string[] = [];
    const options: SkuItem['options'] = [];
    let image = '';
    for (const seg of propPath.split(';').filter(Boolean)) {
      const [pid, vid] = seg.split(':');
      const prop = propMap.get(pid);
      const val = prop?.values.get(vid);
      if (!prop || !val) {
        partial = true;
        continue;
      }
      if (!prop.name || !val.name || val.imageRejected) partial = true;
      nameParts.push(val.name);
      if (!image && val.image) image = val.image;
      options.push({ name: prop.name, value: val.name, image: val.image });
    }

    const info = sku2info[skuId] as Record<string, unknown> | undefined;
    const priceObj = (info?.price ?? {}) as Record<string, unknown>;
    const price = domainText(priceObj.priceText) ?? '';
    if (!price) partial = true;
    const quantity = Number(info?.quantity) || 0;

    results.push({
      sku_id: skuId,
      name: nameParts.join(' / '),
      price,
      quantity,
      image,
      options,
    });
  }

  return { skus: results, partial };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function domainText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
}

export function taobaoDetailMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.startsWith('//') ? `https:${value}` : value);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.port && !url.username && !url.password &&
        /(^|\.)(alicdn\.com|taobaocdn\.com|tbcdn\.cn|video\.taobao\.com)$/.test(url.hostname)) {
      return url.origin + url.pathname;
    }
  } catch {
    // Ignore malformed media URLs.
  }
  return null;
}

function parseVideos(value: unknown): ItemDetail['videos'] {
  if (!Array.isArray(value)) return [];
  const videos = new Map<string, ItemDetail['videos'][number]>();
  for (const entry of value) {
    const data = asRecord(entry);
    const url = videoUrl(entry);
    if (url && !videos.has(url)) {
      videos.set(url, { url, cover_url: taobaoDetailMediaUrl(data.thumbnailUrl ?? data.coverUrl) });
    }
  }
  return [...videos.values()];
}

function videoUrl(entry: unknown): string | null {
  const data = asRecord(entry);
  return taobaoDetailMediaUrl(data.videoUrl ?? data.url);
}

export function taobaoDescriptionImages(html: unknown): Array<string | null> {
  if (typeof html !== 'string') return [];
  const urls: Array<string | null> = [];
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const lazy = /\sdata-src\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const immediate = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const url = taobaoDetailMediaUrl(lazy) ?? taobaoDetailMediaUrl(immediate);
    if (lazy || immediate) urls.push(url);
  }
  return urls;
}

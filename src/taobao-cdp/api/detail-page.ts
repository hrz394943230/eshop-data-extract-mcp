import { readWithPageCookieSanitizer, type PageProbe } from '../../cdp/page-session.js';
import { taobaoVerificationRet } from '../../cdp/taobao-page.js';
import { taobaoDescriptionImages, taobaoDetailMediaUrl } from '../../taobao/api/detail.js';

export interface DesktopItemSnapshot extends Record<string, unknown> {
  item: { itemId: string };
  skuBase?: { props: unknown[]; skus: Array<{ skuId?: string | number }> };
  skuCore?: { sku2info: Record<string, { price?: { priceText?: string | number } }> };
}

// Keep desktop loader and MTop projections at the browser boundary.
const productFields = String.raw`
  const taobaoDetailMediaUrl = (${taobaoDetailMediaUrl.toString()});
  function value(v) {
    return (typeof v === 'string' && v.length <= 512) || (typeof v === 'number' && Number.isFinite(v)) ? v : undefined;
  }
  function images(v) {
    return Array.isArray(v) ? v.map(taobaoDetailMediaUrl) : undefined;
  }
  function videos(v) {
    return Array.isArray(v) ? v.map(video => ({
      videoUrl: taobaoDetailMediaUrl(video?.videoUrl ?? video?.url),
      thumbnailUrl: taobaoDetailMediaUrl(video?.thumbnailUrl ?? video?.coverUrl),
    })) : undefined;
  }
  function productItem(item, headImage) {
    if (!item) return undefined;
    return {
      itemId: value(item.itemId), item_id: value(item.item_id), title: value(item.title), subtitle: value(item.subtitle),
      categoryId: value(item.categoryId), categoryName: value(item.categoryName), sellCount: value(item.sellCount),
      favcount: value(item.favcount), commentCount: value(item.commentCount), skuText: value(item.skuText),
      images: images(item.images), videos: videos(item.videos ?? headImage?.videos),
    };
  }
  function productSeller(seller, storeCard) {
    let shopId = value(seller?.shopId);
    if (shopId === undefined) {
      try {
        const url = new URL(seller?.pcShopUrl ?? storeCard?.shopUrl, location.href);
        const match = /^shop(\d+)\.taobao\.com$/.exec(url.hostname);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && match) shopId = match[1];
      } catch {}
    }
    return { shopId, shopName: value(seller?.shopName ?? storeCard?.shopName) };
  }
  function productSku(skuBase, skuCore) {
    const skus = Array.isArray(skuBase?.skus)
      ? skuBase.skus.map(row => ({ skuId: value(row?.skuId), propPath: value(row?.propPath) })) : undefined;
    const props = Array.isArray(skuBase?.props) ? skuBase.props.map(group => ({
      pid: value(group?.pid), name: value(group?.name),
      values: Array.isArray(group?.values) ? group.values.map(option => {
        const image = taobaoDetailMediaUrl(option?.image);
        return { vid: value(option?.vid), name: value(option?.name), image, imageRejected: Boolean(option?.image && !image) };
      }) : [],
    })) : undefined;
    const entries = Object.entries(skuCore?.sku2info ?? {}).filter(([id]) => /^(0|[1-9]\d*)$/.test(id));
    return {
      skuBase: skus ? { skus, props: props ?? [] } : undefined,
      skuCore: entries.length ? { sku2info: Object.fromEntries(entries.map(([id, row]) => [id, {
        price: { priceText: value(row?.price?.priceText) }, quantity: value(row?.quantity),
      }])) } : undefined,
    };
  }
`;

const readDesktopSnapshot = String.raw`(() => {
  ${productFields}
  const details = window.__ICE_APP_CONTEXT__?.loaderData?.home?.data?.res;
  if (!details || typeof details.item?.itemId !== 'string') return null;
  const { item, seller, skuBase, skuCore, componentsVO } = details;
  return {
    item: productItem(item, componentsVO?.headImageVO),
    seller: productSeller(seller, componentsVO?.storeCardVO),
    displayPrice: value(componentsVO?.priceVO?.price?.priceText ?? skuCore?.sku2info?.['0']?.price?.priceText),
    ...productSku(skuBase, skuCore),
  };
})()`;

export const projectItemMtopResult = String.raw`(raw, api) => {
  ${productFields}
  const taobaoDescriptionImages = (${taobaoDescriptionImages.toString()});
  if (Array.isArray(raw?.ret) && raw.ret.some(value =>
    typeof value === 'string' && ${taobaoVerificationRet}.test(value.split('::',1)[0]))) return { ret:['USER_VALIDATE'] };
  const code = typeof raw?.ret?.[0] === 'string' ? raw.ret[0].split('::', 1)[0] : '';
  const ret = [/^[A-Z][A-Z0-9_]{0,79}$/.test(code) ? code : 'API_ERROR'];
  if (code !== 'SUCCESS' || typeof raw.data !== 'object' || !raw.data) return { ret };
  const data = raw.data;
  const itemIds = { itemId: value(data.itemId), item_id: value(data.item_id) };
  if (api === 'mtop.taobao.detail.getdesc') {
    return { ret, data: {
      ...itemIds,
      sellerId: value(data.sellerId),
      descImages: typeof data.pcDescContent === 'string' ? taobaoDescriptionImages(data.pcDescContent) : undefined,
      itemProperties: Array.isArray(data.itemProperties) ? data.itemProperties.map(prop => ({
        name: value(prop?.name) ?? '', value: value(prop?.value) ?? '',
      })) : undefined,
    } };
  }
  const item = productItem(data.item);
  const seller = productSeller(data.seller);
  if (api === 'mtop.taobao.pcdetail.data.get') {
    return { ret, data: { ...itemIds, item, seller, ...productSku(data.skuBase, data.skuCore) } };
  }
  const apiStack = Array.isArray(data.apiStack) ? data.apiStack.flatMap(row => {
    if (typeof row?.value !== 'string') return [];
    try {
      const parsed = JSON.parse(row.value);
      const nested = value(parsed?.price?.price?.priceText);
      const priceText = (typeof nested === 'string' && !nested.trim() ? undefined : nested)
        ?? value(parsed?.price?.priceText);
      return [{ value: JSON.stringify({
        itemId: value(parsed?.itemId), item_id: value(parsed?.item_id),
        price: { priceText },
        item: { itemId: value(parsed?.item?.itemId), item_id: value(parsed?.item?.item_id),
          sellCount: value(parsed?.item?.sellCount) },
      }) }];
    } catch { return []; }
  }) : undefined;
  return { ret, data: { ...itemIds, item, seller, apiStack } };
}`;

export async function readDesktopItemSnapshot(page: PageProbe): Promise<DesktopItemSnapshot | null> {
  const { value, sanitizer } = await readWithPageCookieSanitizer(page, () => page.evaluate(readDesktopSnapshot, 'main', 2_000_000));
  return value ? sanitizer.json(value) as DesktopItemSnapshot : null;
}

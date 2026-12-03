import { taobaoAffiliatePageDefinition } from './taobao-affiliate-session.js';
import { sycmSessionDefinition } from './sycm-session.js';
import { databankOrigin, databankPageDefinition } from './databank-page.js';
import { compassPageDefinition, compassOrigin } from './douyin-compass.js';
import { feigeOrigin, feigePageDefinition } from './douyin-feige.js';
import { fxgOrigin, fxgShopPageDefinition } from './douyin-shop-session.js';
import { jztOrigin, jztPageDefinition } from './jd-jzt.js';
import { jdShopOrigin, jdShopPageDefinition } from './jd-shop.js';
import { shangzhiOrigin, shangzhiPageDefinition } from './jd-shangzhi.js';
import { merchantPageDefinition } from './merchant-page.js';
import type { PageDefinition } from './page-session.js';
import { pddAdsOrigin, pddAdsPageDefinition } from './pdd-ads.js';
import { pddShopOrigin, pddShopPageDefinition } from './pdd-shop.js';
import { qianchuanMaterialPageDefinition, qianchuanOrigin } from './qianchuan-material.js';
import { taobaoLivePageDefinition } from './taobao-live-session.js';
import { taobaoPageDefinition } from './taobao-page.js';
import { taobaoStarOrigin, taobaoStarPageDefinition } from './taobao-star.js';
import { lingxiOrigin, lingxiPageDefinition } from './xhs-lingxi.js';
import { pgyOrigin, pgyPageDefinition } from './xhs-pgy.js';

export const merchantPlatforms = {
  sycm: { name: '生意参谋', origins: ['https://sycm.taobao.com'], reportTitles: [
    '流量来源', '店铺来源', '商品来源', '实时来源分析', '流量概况', '商品排行', '经营概况', '整体看板', '交易总览',
    'SKU销售详情', '市场商品排行', '市场店铺排行', '搜索词排行', '竞店监控', '竞品流失', '价格带', '属性分析',
  ], entityStoreReports: ['市场店铺排行', '竞店监控'], columnsByReport: {
    商品排行: ['商品 ID', '支付买家数', '支付转化率', '支付件数', '商品加购人数'],
    交易总览: ['支付买家数', '支付转化率', '下单金额', '下单买家数', '成功退款金额'],
    SKU销售详情: ['商品名称', '支付买家数', '支付件数', '加购件数'],
    市场商品排行: ['支付买家数', '搜索访客数', '加购人数', '收藏人数'],
    市场店铺排行: ['店铺名称', '支付买家数', '在售商品数'],
    搜索词排行: ['搜索词', '搜索热度', '点击率', '支付转化率'],
    竞店监控: ['店铺名称', '访客指数', '支付买家指数'],
    竞品流失: ['流失金额', '流失人数', '流失率', '流失指数'],
    价格带: ['价格带', '支付买家数', '象限'],
    属性分析: ['属性值', '支付买家数', '支付金额占比', '支付金额增速', '动销商品增速'],
  } },
  douyin_compass: { name: '抖音电商罗盘', origins: [compassOrigin], reportTitles: ['商品榜单', '商品排行', '流量来源', '经营概况'],
    entityStoreReports: ['商品榜单', '商品排行'] },
  douyin_shop: { name: '抖店', origins: [fxgOrigin], reportTitles: ['经营概况', '商品排行', '店铺数据'] },
  douyin_qianchuan: { name: '巨量千川', origins: [qianchuanOrigin], reportTitles: ['投放报表', '素材报表', '素材分析'] },
  douyin_feige: { name: '抖店飞鸽', origins: [feigeOrigin], reportTitles: [] },
  jd_shangzhi: { name: '京东商智', origins: [shangzhiOrigin],
    reportTitles: ['经营概况', '流量概况', '流量来源'] },
  jd_jzt: { name: '京准通', origins: [jztOrigin], reportTitles: ['投放报表'] },
  jd_shop: { name: '京东商家工作台', origins: [jdShopOrigin], reportTitles: ['经营概况', '商品库存'], strictReportContext: true },
  pdd_shop: { name: '拼多多商家后台', origins: [pddShopOrigin],
    reportTitles: ['经营概况', '经营总览', '流量来源', '流量数据', '商品库存', '库存管理'], strictReportContext: true },
  pdd_ads: { name: '拼多多推广中心', origins: [pddAdsOrigin], reportTitles: ['推广报表'] },
  xhs_pgy: { name: '小红书蒲公英', origins: [pgyOrigin], reportTitles: ['笔记榜单'] },
  xhs_lingxi: { name: '小红书灵犀', origins: [lingxiOrigin], reportTitles: ['关键词热度'] },
  taobao_databank: { name: '天猫品牌数据引擎', origins: [databankOrigin], reportTitles: ['消费者资产'] },
  taobao_live: { name: '淘宝直播中控台', origins: ['https://liveplatform.taobao.com'], reportTitles: ['直播概览'], strictReportContext: true },
  taobao_affiliate_merchant: { name: '淘宝联盟商家中心', origins: ['https://ad.alimama.com'],
    reportTitles: ['效果报表', '流量来源', '账户明细'], columnsByReport: { 账户明细: ['支出金额', '佣金支出'] } },
  taobao_affiliate_partner: { name: '淘宝联盟生态伙伴', origins: ['https://pub.alimama.com'], reportTitles: ['效果报表'] },
  taobao_star: { name: '淘宝星河', origins: [taobaoStarOrigin], reportTitles: [] },
} as const;

export type MerchantPlatformId = keyof typeof merchantPlatforms;
export const merchantPlatformIds = Object.keys(merchantPlatforms) as MerchantPlatformId[];

const alibabaSessionPlatforms = new Set<MerchantPlatformId>([
  'sycm', 'taobao_databank', 'taobao_live', 'taobao_affiliate_merchant', 'taobao_affiliate_partner',
]);

function withTaobaoLoginRedirect(
  definition: PageDefinition,
  acceptsRedirect: (url: URL) => boolean = () => true,
): PageDefinition {
  return {
    ...definition,
    classify(url) {
      const report = definition.classify(url);
      if (report) return report;
      if (url.origin !== 'https://login.taobao.com' || url.pathname !== '/member/login.jhtml' ||
          taobaoPageDefinition.classify(url) !== 'login') return;
      const redirects = url.searchParams.getAll('redirectURL');
      if (redirects.length !== 1) return;
      try {
        const destination = new URL(redirects[0]);
        if (acceptsRedirect(destination) && definition.classify(destination) === 'supported') return 'login';
      } catch { /* A redirect without a valid absolute URL does not identify this platform. */ }
    },
  };
}

const definitions = Object.fromEntries(merchantPlatformIds.map(id => {
  const definition = merchantPageDefinition(
    merchantPlatforms[id].origins,
    alibabaSessionPlatforms.has(id) ? taobaoPageDefinition.identify : undefined,
    id === 'sycm',
    id === 'sycm',
  );
  if (id === 'sycm') return [id, sycmSessionDefinition(definition)];
  if (id === 'taobao_databank') return [id, databankPageDefinition(definition)];
  if (id === 'taobao_star') return [id, taobaoStarPageDefinition(definition)];
  if (id === 'douyin_compass') return [id, compassPageDefinition(definition)];
  if (id === 'douyin_shop') return [id, fxgShopPageDefinition(definition)];
  if (id === 'douyin_feige') return [id, feigePageDefinition(definition)];
  if (id === 'douyin_qianchuan') return [id, qianchuanMaterialPageDefinition(definition)];
  if (id === 'jd_jzt') return [id, jztPageDefinition(definition)];
  if (id === 'jd_shop') return [id, jdShopPageDefinition(definition)];
  if (id === 'jd_shangzhi') return [id, shangzhiPageDefinition(definition)];
  if (id === 'pdd_ads') return [id, pddAdsPageDefinition(definition)];
  if (id === 'pdd_shop') return [id, pddShopPageDefinition(definition)];
  if (id === 'xhs_lingxi') return [id, lingxiPageDefinition(definition)];
  if (id === 'xhs_pgy') return [id, pgyPageDefinition(definition)];
  if (id === 'taobao_live') return [id, withTaobaoLoginRedirect(taobaoLivePageDefinition(definition))];
  if (id === 'taobao_affiliate_merchant' || id === 'taobao_affiliate_partner') {
    return [id, withTaobaoLoginRedirect(taobaoAffiliatePageDefinition(definition, id))];
  }
  return [id, definition];
}));

export function merchantDefinition(id: MerchantPlatformId) {
  return definitions[id];
}

export function merchantPlatformForOrigin(origin: unknown) {
  return merchantPlatformIds.find(key => merchantPlatforms[key].origins.some(allowed => allowed === origin));
}

export function merchantDefinitionForOrigin(origin: unknown) {
  const id = merchantPlatformForOrigin(origin);
  return id === undefined ? undefined : definitions[id];
}

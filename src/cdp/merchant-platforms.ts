import { merchantPageDefinition } from './merchant-page.js';
import { taobaoPageDefinition } from './taobao-page.js';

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
} as const;

export const sycmSpec = merchantPlatforms.sycm;
export const sycmPageDefinition = merchantPageDefinition(sycmSpec.origins, taobaoPageDefinition.identify, true, true);

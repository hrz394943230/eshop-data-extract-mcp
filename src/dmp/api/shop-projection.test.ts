import { expect, it } from 'vitest';
import { projectShopCategories, projectShopItemsPage } from './shop-projection.js';

const categories = [{
  cate1Id: 25, cate1Name: '玩具/童车/益智/早教/游乐设备',
  cate2Id: 50024050, cate2Name: '电子/发光/整蛊/解压/充气玩具',
  leafCateId: 250804, leafCateName: '发光玩具',
  distance: 99999999.99, sellerId: 3086827513, shopId: 346544594, memberId: 120642172,
}, {
  cate1Id: 25, cate1Name: '玩具/童车/益智/早教/游乐设备',
  cate2Id: 50024050, cate2Name: '电子/发光/整蛊/解压/充气玩具',
  leafCateId: 201599003, leafCateName: '儿童化妆玩具',
  sellerId: 3086827513,
}];

it('projects the flat category response into a three-level business tree', () => {
  expect(projectShopCategories(categories)).toEqual([{
    cate1Id: 25, cate1Name: '玩具/童车/益智/早教/游乐设备', children: [{
      cate2Id: 50024050, cate2Name: '电子/发光/整蛊/解压/充气玩具', children: [
        { leafCateId: 250804, leafCateName: '发光玩具' },
        { leafCateId: 201599003, leafCateName: '儿童化妆玩具' },
      ],
    }],
  }]);
});

it('keeps terminal and nested category nodes without inventing empty children', () => {
  expect(projectShopCategories([
    { cate1Id: 32, cate1Name: '一级终止类目' },
    { cate1Id: 61, cate1Name: '二级终止类目的父级', cate2Id: 62, cate2Name: '二级终止类目' },
    { cate1Id: 21, cate1Name: '树形类目', children: [{
      cate2Id: 22, cate2Name: '树形二级', children: [{ leafCateId: 23, leafCateName: '树形叶子' }],
    }] },
  ])).toEqual([
    { cate1Id: 32, cate1Name: '一级终止类目' },
    { cate1Id: 61, cate1Name: '二级终止类目的父级', children: [{ cate2Id: 62, cate2Name: '二级终止类目' }] },
    { cate1Id: 21, cate1Name: '树形类目', children: [{
      cate2Id: 22, cate2Name: '树形二级', children: [{ leafCateId: 23, leafCateName: '树形叶子' }],
    }] },
  ]);
});

it('projects shop items to contract fields and derives GMV/category/lifecycle from platform payloads', () => {
  const page = projectShopItemsPage({
    pager: { total: 242, pageSize: 20, currentPage: 1 },
    list: [{
      id: 692158916380,
      name: '圣诞节星空投影灯',
      pictUrl: 'https://img.alicdn.com/item.jpg',
      detailUrl: 'https://detail.tmall.com/item.htm?id=692158916380',
      cateId: 250804, cateName: null,
      price: null, reservePrice: 99,
      onlineDays: 1485, curStageDays: 20,
      pctRank: 0.006132798679089516,
      cateRankComparison: '<span class="color-red">升0%</span>',
      lifeCycleList: [{ type: 4, lifeCycleDesc: '成长期', tips: '近30日GMV排名在叶子类目TOP55%~TOP千分之5的货品' }],
      paidIpv: 4445,
      charge: 0,
      indicators: [
        { key: 'alipayAmt', value: 256337.77000000002 },
        { key: 'charge', value: 46392.11000000002 },
        { key: 'roi', value: 4.96225608190703 },
      ],
      indicatorsRaw: Array.from({ length: 100 }, (_, index) => ({ key: `noise-${index}`, value: null })),
    }],
  }, 1, projectShopCategories(categories));

  expect(page).toEqual({
    pager: { total: 242, page: 1 },
    list: [{
      id: 692158916380, name: '圣诞节星空投影灯',
      pictUrl: 'https://img.alicdn.com/item.jpg', detailUrl: 'https://detail.tmall.com/item.htm?id=692158916380',
      cateId: 250804, cateName: '发光玩具',
      cateLevel1Id: 25, cateLevel1Name: '玩具/童车/益智/早教/游乐设备',
      cateLevel2Id: 50024050, cateLevel2Name: '电子/发光/整蛊/解压/充气玩具',
      leafCateId: 250804, leafCateName: '发光玩具',
      price: null, reservePrice: 99, gmv30d: 256337.77000000002, paidIpv30d: 4445,
      charge: 46392.11000000002, onlineDays: 1485, curStageDays: 20, curStage: '成长期',
      lifeStageCode: 4, amtRank: null, rankPercent: 0.006132798679089516,
    }],
  });
  expect(JSON.stringify(page)).not.toContain('<span');
  expect(JSON.stringify(page)).not.toContain('indicatorsRaw');
});

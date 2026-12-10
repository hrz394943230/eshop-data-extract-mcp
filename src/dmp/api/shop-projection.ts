import { CdpPageError } from '../../cdp/page-errors.js';
import type { ShopCategory1, ShopCategory2, ShopItem, ShopItemsPage } from './types.js';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function id(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function number(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function indicatorValues(value: unknown): Map<string, unknown> {
  const values = new Map<string, unknown>();
  if (!Array.isArray(value)) return values;
  for (const entry of value) {
    const row = record(entry);
    const key = text(row?.key);
    if (key && !values.has(key)) values.set(key, row?.value);
  }
  return values;
}

export function projectShopCategories(value: unknown): ShopCategory1[] {
  if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  type Category2Draft = ShopCategory2 & { leaves: Map<number, NonNullable<ShopCategory2['children']>[number]> };
  type Category1Draft = ShopCategory1 & { categories: Map<number, Category2Draft> };
  const level1 = new Map<number, Category1Draft>();
  const ensureFirst = (rawId: unknown, rawName: unknown): Category1Draft | null => {
    const cate1Id = id(rawId);
    const cate1Name = text(rawName);
    if (cate1Id === null || cate1Name === null) return null;
    let first = level1.get(cate1Id);
    if (!first) {
      first = { cate1Id, cate1Name, categories: new Map() };
      level1.set(cate1Id, first);
    }
    return first;
  };
  const ensureSecond = (first: Category1Draft, rawId: unknown, rawName: unknown): Category2Draft | null => {
    const cate2Id = id(rawId);
    const cate2Name = text(rawName);
    if (cate2Id === null || cate2Name === null) return null;
    let second = first.categories.get(cate2Id);
    if (!second) {
      second = { cate2Id, cate2Name, leaves: new Map() };
      first.categories.set(cate2Id, second);
    }
    return second;
  };
  const addLeaf = (second: Category2Draft, row: Record<string, unknown>) => {
    const leafCateId = id(row.leafCateId);
    const leafCateName = text(row.leafCateName);
    if (leafCateId !== null && leafCateName !== null && !second.leaves.has(leafCateId)) {
      second.leaves.set(leafCateId, { leafCateId, leafCateName });
    }
  };

  for (const entry of value) {
    const row = record(entry);
    if (!row) continue;
    const first = ensureFirst(row.cate1Id, row.cate1Name);
    if (!first) continue;
    const inlineSecond = ensureSecond(first, row.cate2Id, row.cate2Name);
    if (inlineSecond) addLeaf(inlineSecond, row);
    for (const childValue of Array.isArray(row.children) ? row.children : []) {
      const child = record(childValue);
      if (!child) continue;
      const second = ensureSecond(first, child.cate2Id, child.cate2Name) ??
        (child.cate2Id == null ? inlineSecond : null);
      if (!second) continue;
      addLeaf(second, child);
      for (const leafValue of Array.isArray(child.children) ? child.children : []) {
        const leaf = record(leafValue);
        if (leaf) addLeaf(second, leaf);
      }
    }
  }

  return [...level1.values()].map(({ categories, ...first }) => {
    const children = [...categories.values()].map(({ leaves, ...second }) => leaves.size
      ? { ...second, children: [...leaves.values()] }
      : second);
    return children.length ? { ...first, children } : first;
  });
}

interface CategoryPath {
  cate1Id: number;
  cate1Name: string;
  cate2Id: number;
  cate2Name: string;
  leafCateId: number;
  leafCateName: string;
}

function categoryIndex(categories: ShopCategory1[]): Map<number, CategoryPath> {
  const index = new Map<number, CategoryPath>();
  for (const first of categories) for (const second of first.children ?? []) for (const leaf of second.children ?? []) {
    index.set(leaf.leafCateId, { cate1Id: first.cate1Id, cate1Name: first.cate1Name,
      cate2Id: second.cate2Id, cate2Name: second.cate2Name,
      leafCateId: leaf.leafCateId, leafCateName: leaf.leafCateName });
  }
  return index;
}

function projectShopItem(value: unknown, categories: Map<number, CategoryPath>): ShopItem {
  const row = record(value);
  if (!row) throw new CdpPageError('PAGE_READ_FAILED');
  const itemId = id(row.id);
  const name = text(row.name);
  if (itemId === null || name === null) throw new CdpPageError('PAGE_READ_FAILED');
  const cateId = id(row.cateId);
  const category = cateId === null ? undefined : categories.get(cateId);
  const indicators = indicatorValues(row.indicators);
  const lifecycle = Array.isArray(row.lifeCycleList) ? record(row.lifeCycleList[0]) : null;
  return {
    id: itemId,
    name,
    pictUrl: text(row.pictUrl),
    detailUrl: text(row.detailUrl),
    cateId,
    cateName: category?.leafCateName ?? text(row.cateName),
    cateLevel1Id: category?.cate1Id ?? id(row.cateLevel1Id),
    cateLevel1Name: category?.cate1Name ?? text(row.cateLevel1Name),
    cateLevel2Id: category?.cate2Id ?? id(row.cateLevel2Id),
    cateLevel2Name: category?.cate2Name ?? text(row.cateLevel2Name),
    leafCateId: category?.leafCateId ?? id(row.leafCateId) ?? cateId,
    leafCateName: category?.leafCateName ?? text(row.leafCateName),
    price: number(row.price),
    reservePrice: number(row.reservePrice),
    gmv30d: number(indicators.get('alipayAmt')) ?? number(row.gmv),
    paidIpv30d: number(row.paidIpv) ?? number(indicators.get('paidIpv')),
    charge: number(indicators.get('charge')) ?? number(row.charge),
    onlineDays: number(row.onlineDays),
    curStageDays: number(row.curStageDays),
    curStage: text(row.curStage) ?? text(lifecycle?.lifeCycleDesc),
    lifeStageCode: number(row.lifeStageCode) ?? number(lifecycle?.type),
    amtRank: number(row.gmvRank) ?? number(row.amtRank) ?? number(row.rank),
    rankPercent: number(row.pctRank) ?? number(row.rankPercent),
  };
}

export function projectShopItemsPage(
  value: unknown,
  page: number,
  categories: ShopCategory1[],
): ShopItemsPage {
  const report = record(value);
  if (!report || !Array.isArray(report.list)) throw new CdpPageError('PAGE_READ_FAILED');
  const pager = record(report.pager);
  const total = number(pager?.total);
  if (total === null) throw new CdpPageError('PAGE_READ_FAILED');
  const index = categoryIndex(categories);
  return { list: report.list.map(item => projectShopItem(item, index)), pager: { total, page } };
}

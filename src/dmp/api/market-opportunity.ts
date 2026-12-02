import { CdpPageError } from '../../cdp/page-errors.js';
import { DMP_GW_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';
import {
  assertMarketReportScope, assertMarketShop, marketCategoryId, marketPath, marketReportRow, readMarketList, readMarketObject, readMarketReport,
  type MarketReportParams,
} from './market.js';

type ReportFields = Record<string, unknown>;
type MetricUnit = 'count' | 'cny' | 'position' | 'rate' | 'ratio' | 'times_per_buyer' | 'items_per_order';
export type OpportunityMetricSpec = readonly [
  valueKey: string, unit: MetricUnit, changeKey?: string, changeUnit?: 'rate' | 'positions',
];
type MetricSet = Record<string, OpportunityMetricSpec>;

export const opportunityMetricSpecs = {
  track: {
    search_count: ['schCnt', 'count'],
    paid_orders: ['alipayCnt', 'count', 'alipayCntPop'],
    new_buyers: ['newCustCnt', 'count', 'newCustCntPop'],
    active_items: ['saleCnt', 'count', 'saleCntPop'],
    demand_supply_ratio: ['dtcRatio', 'ratio'],
  },
  trackShop: {
    paid_amount: ['alipayAmt', 'cny', 'alipayAmtPop'],
    paid_amount_rank: ['alipayAmtRank', 'position', 'alipayAmtRankPop', 'positions'],
    paid_orders: ['alipayCnt', 'count', 'alipayCntPop'],
    active_items: ['saleCnt', 'count', 'saleCntPop'],
  },
  investment: {
    clicks: ['clk', 'count', 'clkPop'],
    click_through_rate: ['ctr', 'rate', 'ctrPop'],
    paid_conversion_rate: ['cvr', 'rate', 'cvrPop'],
    same_day_attributed_roi: ['roi', 'ratio', 'roiPop'],
  },
  crowdMarket: {
    paid_buyers: ['alipayUv', 'count', 'alipayUvPop'],
    purchase_frequency: ['apf', 'times_per_buyer', 'apfPop'],
    items_per_order: ['pvc', 'items_per_order', 'pvcPop'],
    price_per_item: ['qup', 'cny', 'qupPop'],
  },
  crowdShop: {
    purchase_penetration_rate: ['pmRate', 'rate', 'pmRatePop'],
    annual_customer_ltv: ['ltv', 'cny', 'ltvPop'],
    customer_acquisition_cost: ['alipayAcc', 'cny', 'alipayAccPop'],
    marketing_reach_rate: ['adReachRate', 'rate', 'adReachRatePop'],
  },
} as const satisfies Record<string, MetricSet>;

function projectMetrics(section: ReportFields | null, specs: MetricSet) {
  if (!section) return null;
  return Object.fromEntries(Object.values(specs).flatMap(([key, , change]) => change
    ? [[key, section[key]], [change, section[change]]] : [[key, section[key]]]));
}

type SubjectKey = 'trackId' | 'crowdId';
function verifySubject(response: ReportFields | null, key: SubjectKey, selectedId: string) {
  const id = response?.[key];
  if (id == null) return;
  const valid = typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id) &&
    (!Number.isInteger(id) || Number.isSafeInteger(id)));
  if (!valid || String(id) !== selectedId) throw new CdpPageError('IDENTITY_MISMATCH');
}

type MarketPeriodWire = { cateId: string | number; periodType: string | number; date: string };
function pageQueryPeriod(params: MarketReportParams): MarketPeriodWire {
  return { cateId: String(params.cateId), periodType: String(params.periodType), date: params.date };
}

type OpportunityReportPath = '/item/track/detail' | '/crowd/detail' | '/item/track/rank' | '/crowd/rank';
function getOpportunityReport<Output>(
  path: OpportunityReportPath,
  params: MarketPeriodWire,
  key: SubjectKey,
  selectedId: string,
  storeId: string,
  project: (response: ReportFields) => Output,
) {
  return readMarketReport(() => fetchDmpPage<Output | null>({
    base: DMP_GW_BASE, path: marketPath + path, method: 'POST', body: { ...params, [key]: selectedId },
    projectData(value) {
      const response = readMarketObject(value);
      if (!response) return null;
      assertMarketReportScope(response, params);
      verifySubject(response, key, selectedId);
      assertMarketShop(response, storeId);
      return project(response);
    },
  }));
}

function projectInvestment(rows: unknown) {
  return readMarketList(rows)?.map(value => {
    const row = marketReportRow(value);
    return row && { channelName: row.marketSceneName, spendShare: row.costZb,
      metrics: projectMetrics(row, opportunityMetricSpecs.investment) };
  }) ?? null;
}

export function getMarketTrackOpportunityDetail(params: MarketReportParams, trackId: string, storeId: string) {
  return getOpportunityReport('/item/track/detail', params, 'trackId', trackId, storeId, response => {
    const track = readMarketObject(response.track);
    const shop = readMarketObject(response.shop);
    const crowd = readMarketObject(response.crowd);
    const structure = readMarketObject(response.structure);
    verifySubject(track, 'trackId', trackId);
    assertMarketShop(shop, storeId);
    return {
      track: projectMetrics(track, opportunityMetricSpecs.track), shop: projectMetrics(shop, opportunityMetricSpecs.trackShop),
      judgment: track?.dtcRatioJudge,
      audience: crowd && {
        gender: marketReportRow(crowd.gender)?.dataInsight, age: marketReportRow(crowd.age)?.dataInsight,
        cityLevel: marketReportRow(crowd.city_level)?.dataInsight, consumptionPower: marketReportRow(crowd.pp_level)?.dataInsight,
      },
      trackInvestment: projectInvestment(structure?.track), shopInvestment: projectInvestment(structure?.shop),
    };
  });
}

export function getMarketCrowdOpportunityDetail(params: MarketReportParams, crowdId: string, storeId: string) {
  return getOpportunityReport('/crowd/detail', pageQueryPeriod(params), 'crowdId', crowdId, storeId, response => {
    const crowd = readMarketObject(response.crowd);
    const shop = readMarketObject(response.shop);
    verifySubject(crowd, 'crowdId', crowdId);
    assertMarketShop(shop, storeId);
    return { market: projectMetrics(readMarketObject(response.market), opportunityMetricSpecs.crowdMarket),
      shop: projectMetrics(shop, opportunityMetricSpecs.crowdShop) };
  });
}

function opportunityOwnShop(value: unknown) {
  if (value === true || value === 1 || value === '1') return true;
  return value === false || value === 0 || value === '0' ? false : null;
}

function projectRankShops(value: unknown) {
  return readMarketList(value)?.map(entry => {
    const row = marketReportRow(entry);
    return row && { shopId: row.shopId ?? row.storeId, name: row.shopName, paidQuantity: row.alipayQuantity };
  }) ?? null;
}

function projectRankItems(value: unknown, metric: 'alipayQuantity' | 'alipayAmt', storeId: string, shopOnly = false) {
  return readMarketList(value)?.map(entry => {
    const row = marketReportRow(entry);
    if (!row) return null;
    const claimedOwnShop = opportunityOwnShop(row.ownShop);
    if (shopOnly || claimedOwnShop === true) assertMarketShop(row, storeId);
    const reportedShop = row.shopId ?? row.storeId;
    const shopId = marketCategoryId(reportedShop);
    if (row.shopId != null && row.storeId != null && shopId !== marketCategoryId(row.storeId)) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    const identifiedOwnShop = shopId === null ? null : shopId === storeId.replace(/^0+/, '');
    if ((shopOnly && claimedOwnShop === false) ||
        (claimedOwnShop !== null && identifiedOwnShop !== null && claimedOwnShop !== identifiedOwnShop)) {
      throw new CdpPageError('IDENTITY_MISMATCH');
    }
    const ownShop = shopOnly ? true : claimedOwnShop ?? identifiedOwnShop;
    return { itemId: row.itemId, shopId: reportedShop, name: row.itemName, listingDays: row.startsDays,
      value: row[metric], ownShop };
  }) ?? null;
}

export function getMarketTrackOpportunityRanks(params: MarketReportParams, trackId: string, storeId: string) {
  return getOpportunityReport('/item/track/rank', pageQueryPeriod(params), 'trackId', trackId, storeId, response => ({
    trackShops: projectRankShops(response.trackShop),
    trackItems: projectRankItems(response.trackItem, 'alipayQuantity', storeId),
    shopItems: projectRankItems(response.shopItem, 'alipayAmt', storeId, true),
  }));
}

export function getMarketCrowdOpportunityRanks(params: MarketReportParams, crowdId: string, storeId: string) {
  return getOpportunityReport('/crowd/rank', pageQueryPeriod(params), 'crowdId', crowdId, storeId, response => ({
    shops: projectRankShops(response.shop),
    items: projectRankItems(response.item, 'alipayQuantity', storeId),
    channels: readMarketList(response.product)?.map(entry => {
      const row = marketReportRow(entry);
      return row && { name: row.marketSceneName, clicks: row.adClick };
    }) ?? null,
  }));
}

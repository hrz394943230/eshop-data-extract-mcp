import {
  PAGE_SIZE,
  SCENE_CONFIG,
  type SceneKey,
} from '../config.js';
import { CdpPageError } from '../../cdp/page-errors.js';
import type {
  AdgroupDetail,
  CampaignDetail,
  FindPageResponse,
  CampaignItem,
  ReportQueryResponse,
  ReportSummaryItem,
} from './types.js';

export type WxtEntityPageOperation = 'creativePage' | 'keywordPage' | 'crowdPage' | 'adgroupPage';
export type WxtPagedReportOperation = WxtEntityPageOperation | 'campaignGroupPage';
export type WxtReportOperation = 'overview' | 'summary' | 'summaryComparison' | 'plans' | 'campaignPage' | 'campaignDetail' |
  'adgroupDetail' | 'operationLogs' | 'crowdBindings' | 'marketingScenes' | 'negativeKeywords' | 'keywordMembership' |
  'keywordHourly' | 'trendTopics' | 'trendKeywords' | 'potentialKeywords' | 'creativeInsightEligibility' |
  'creativeMaterials' | 'aigcCreativeTotal' | 'creativeMaterialContent' | 'creativeMaterialInterest' |
  WxtPagedReportOperation;
export type WxtReportPost = <T>(operation: WxtReportOperation, bizCode: string, body: Record<string, unknown>,
  scope?: { itemId: string }) => Promise<T>;
export const MARKETING_SCENE_COMPONENT = 'b_onebp_main_step_one_scene';
export const SUMMARY_ATTRIBUTION = { windowDays: 15, model: 'last_click_by_effect_time' } as const;
export const OPERATION_LOG_PAGE_SIZE = 40;
export const SUMMARY_METRIC_FIELDS = [
  'roi', 'charge', 'click', 'adPv', 'ctr', 'cvr', 'ecpc', 'cartInshopNum', 'alipayInshopAmt', 'alipayInshopNum',
] as const;
export const POTENTIAL_KEYWORD_METRICS = [
  'adPv', 'click', 'ctr', 'ecpc', 'charge', 'itemColInshopNum', 'cartInshopNum', 'shopColDirNum', 'colCartNum', 'cvr', 'roi',
] as const;

export async function readWxtReportOwner(post: WxtReportPost, bizCode: string, campaignId: string, adgroupId?: string) {
  const { data: owner } = await post<{ data: CampaignDetail | AdgroupDetail | null }>(
    adgroupId ? 'adgroupDetail' : 'campaignDetail', bizCode, { campaignId, ...(adgroupId && { adgroupId }) });
  if (owner === null) return null;
  if (owner.campaignId !== campaignId || (adgroupId && (!('adgroupId' in owner) || owner.adgroupId !== adgroupId))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return owner;
}

function randomDelay(): Promise<void> {
  const ms = 300 + Math.random() * 200;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchPlans(
  scene: SceneKey,
  post: WxtReportPost,
  startDate: string,
  endDate: string,
  statusList: string[],
): Promise<{ items: CampaignItem[]; totalCount: number }> {
  const allItems: CampaignItem[] = [];
  let totalCount = 0;
  let offset = 0;
  const seenPages = new Set<string>();

  while (true) {
    if (offset > 0) await randomDelay();

    const { items: list, totalCount: reportedTotal, nextOffset } = await fetchPlanPage(
      post, { scene, startDate, endDate, statusList, offset },
    );
    if (list.length === 0) break;
    totalCount = reportedTotal ?? 0;

    const pageKey = JSON.stringify(list.map(row => row.campaignId));
    if (seenPages.has(pageKey)) throw new Error('WXT_REPEATED_PAGE: 万相台返回了重复的计划分页');
    seenPages.add(pageKey);

    allItems.push(...list);

    if (nextOffset === null) break;
    offset = nextOffset;
  }

  return { items: allItems, totalCount };
}

interface PlanPageQuery {
  scene: SceneKey;
  startDate: string;
  endDate: string;
  statusList: string[];
  offset: number;
}

export async function fetchPlanPage(
  post: WxtReportPost,
  { scene, startDate, endDate, statusList, offset }: PlanPageQuery,
  reportMode?: 'realtime' | 'settled',
): Promise<{ items: CampaignItem[]; totalCount: number | null; nextOffset: number | null }> {
  const { bizCode } = SCENE_CONFIG[scene];
  const includeAdgroups = reportMode !== undefined;
  const res = await post<FindPageResponse>(includeAdgroups ? 'campaignPage' : 'plans', bizCode, {
    bizCode, offset, pageSize: PAGE_SIZE, statusList, adgroupRequired: true,
    rptQuery: {
      fields: 'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum',
      conditionList: [{
        sourceList: ['scene', 'campaign_list'], effectEqual: '15', unifyType: 'last_click_by_effect_time',
        startTime: startDate, endTime: endDate, isRt: reportMode !== 'settled',
      }],
    },
  });
  // data.result and data.totalCount are legacy aliases.
  const items = res.data?.list ?? res.data?.result ?? [];
  const count = res.data?.count ?? res.data?.totalCount;
  const totalCount = typeof count === 'number' && count >= 0 ? count : null;
  if (includeAdgroups && (res.data?.count === null || items.length > PAGE_SIZE ||
    (totalCount !== null && items.length !== Math.min(PAGE_SIZE, Math.max(0, totalCount - offset))))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const reachedTotal = includeAdgroups && totalCount !== null && offset + items.length >= totalCount;
  const isLast = items.length < PAGE_SIZE || reachedTotal;
  return { items, totalCount, nextOffset: isLast ? null : offset + PAGE_SIZE };
}

export async function fetchSummary(
  scene: SceneKey,
  post: WxtReportPost,
  startDate: string,
  endDate: string,
  fromRealTime = true,
  operation: 'overview' | 'summary' | 'summaryComparison' = 'summary',
): Promise<ReportSummaryItem | undefined> {
  const { bizCode } = SCENE_CONFIG[scene];

  // /report/query.json 的 body 是完全扁平结构（不像 /campaign/horizontal/findPage.json
  // 那样把查询条件包在 rptQuery.conditionList 里）。关键字段：
  //   - startTime/endTime 顶层
  //   - sourceList/effectEqual/unifyType 顶层（不是 conditionList）
  //   - queryFieldIn 是数组（不是逗号字符串）
  //   - fromRealTime: true 使用包含实时数据的口径，false 请求结算口径。
  const body = {
    bizCode,
    itemSelectedMode: 'all',
    mx_bizCode: bizCode,
    startTime: startDate,
    endTime: endDate,
    effectEqual: String(SUMMARY_ATTRIBUTION.windowDays),
    unifyType: SUMMARY_ATTRIBUTION.model,
    sourceList: ['scene'],
    queryFieldIn: SUMMARY_METRIC_FIELDS,
    fromRealTime,
    allDay: false,
    fromHourTable: true,
    splitType: 'sum',
    queryDomains: [],
    needEffHour: false,
  };

  const res = await post<ReportQueryResponse>(operation, bizCode, body);

  return res.data?.list?.[0] ?? res.data?.result?.[0];
}

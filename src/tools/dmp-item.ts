import { z } from 'zod';
import { getItemInfo, getItemLabels, getBenchmarkList } from '../dmp/index.js';
import { trimOptionalString, trimString } from './params.js';

// ─── dmp_boom_get_item_info ───

/** 始终输出的核心字段 */
const ITEM_INFO_CORE_FIELDS = [
  'id', 'name', 'detailUrl', 'pictUrl', 'reservePrice',
  'cateId', 'cateName', 'cateLevel1Id', 'cateLevel2Id', 'sellerBcType',
  'onlineDays', 'lifeStageCode', 'curStatge', 'curStageDays',
  'gmv30d', 'gmv30dGrowthRate', 'gmv30dRank', 'gmv30dRankIncr',
  'rankPercent', 'ipv30day', 'priceLevel', 'hotItemLabel', 'superTop',
  'attribute', 'amtRank', 'amt30DayAvg',
] as const;

const CORE_FIELD_SET = new Set<string>(ITEM_INFO_CORE_FIELDS);

/** 精简商品信息：核心字段始终输出，扩展字段仅输出非空值 */
function compactItemInfo(raw: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const key of ITEM_INFO_CORE_FIELDS) {
    if (key in raw) result[key] = raw[key];
  }

  for (const [key, value] of Object.entries(raw)) {
    if (CORE_FIELD_SET.has(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === 'number' && value === 0) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'string' && value === '') continue;
    result[key] = value;
  }

  return result;
}

export const dmpGetItemInfoSchema = {
  item_id: z
    .string()
    .trim()
    .optional()
    .describe(
      '商品ID，不传则返回 DMP 当前选中的商品。核心字段始终返回（id, name, detailUrl, pictUrl, reservePrice, cateId, cateName, onlineDays, lifeStageCode, gmv30d, gmv30dGrowthRate, gmv30dRank, rankPercent, ipv30day, priceLevel, hotItemLabel, superTop, attribute, amtRank 等），扩展字段仅在有值时返回',
    ),
};

export async function dmpGetItemInfoTool(params: { item_id?: string }) {
  const raw = await getItemInfo(trimOptionalString(params.item_id));
  return compactItemInfo(raw as Record<string, unknown>);
}

// ─── dmp_boom_get_item_labels ───

export const dmpGetItemLabelsSchema = {
  item_id: z
    .string()
    .trim()
    .describe(
      '商品ID（必填）。返回 labelList[]，每项含 id, name（标签分类，如"转化力超越同行"）, desc, score, directionFlag, insightList[]。insightList[].actionDTO 含 promotionSceneName, bidTypeName, crowdNames, sceneLevel1Name 等策略推荐字段',
    ),
};

export async function dmpGetItemLabelsTool(params: { item_id: string }) {
  return await getItemLabels(trimString(params.item_id));
}

// ─── dmp_insight_get_benchmark_list ───

export const dmpGetBenchmarkListSchema = {
  item_id: z
    .string()
    .trim()
    .describe('商品ID（必填）。返回 list[]，含 benchmarkId, benchmarkName, benchmarkDesc'),
};

export async function dmpGetBenchmarkListTool(params: { item_id: string }) {
  return await getBenchmarkList(trimString(params.item_id));
}

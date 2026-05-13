import { z } from 'zod';
import { getItemInfo, getItemLabels, getBenchmarkList } from '../dmp/index.js';

// ─── dmp_get_item_info ───

export const dmpGetItemInfoSchema = {
  item_id: z
    .string()
    .optional()
    .describe(
      '商品ID，不传则返回 DMP 当前选中的商品。返回字段：id, name, picUrl, cateId, cateName, cateLevel1Id, cateLevel2Id, leafCateId, price, reservePrice, gmv30d, paidIpv30d, amt30day, charge, onlineDays, curStage, curStageDays, lifeStage, lifeStageCode, isNew, potenLevel, itemLevel, amtRank, rankPercent, uv30d, cartNum30d, collectNum30d, payBuyerCnt30d, payByrCntIndex。部分字段可能为 null',
    ),
};

export async function dmpGetItemInfoTool(params: { item_id?: string }) {
  return await getItemInfo(params.item_id);
}

// ─── dmp_get_item_labels ───

export const dmpGetItemLabelsSchema = {
  item_id: z
    .string()
    .describe(
      '商品ID（必填）。返回 labelList[]，每项含 id, name（标签分类，如"转化力超越同行"）, desc, score, directionFlag, insightList[]。insightList[].actionDTO 含 promotionSceneName, bidTypeName, crowdNames, sceneLevel1Name 等策略推荐字段',
    ),
};

export async function dmpGetItemLabelsTool(params: { item_id: string }) {
  return await getItemLabels(params.item_id);
}

// ─── dmp_get_benchmark_list ───

export const dmpGetBenchmarkListSchema = {
  item_id: z
    .string()
    .describe('商品ID（必填）。返回 list[]，含 benchmarkId, benchmarkName, benchmarkDesc'),
};

export async function dmpGetBenchmarkListTool(params: { item_id: string }) {
  return await getBenchmarkList(params.item_id);
}

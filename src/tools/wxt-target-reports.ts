import { z } from 'zod';
import type { CrowdReportRow, KeywordReportRow } from '../wxt/api/types.js';
import { readDecimal } from '../wxt/normalize/overview-scene.js';
import {
  readWxtEntityPage, readWxtEntityPlatformCode, readWxtEntityPlatformValue,
  wxtEntityPageInput, wxtEntityPageOutputFields, wxtEntityPlatformCode, wxtEntityPlatformValue, wxtEntityReportRowFields,
} from './wxt-entity-page.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema } from './wxt-reports.js';

const keywordRow = z.strictObject({
  ...wxtEntityReportRowFields,
  keyword_id: wxtEntityIdSchema,
  word: z.string().nullable(),
  match_scope: wxtEntityPlatformCode,
  status: wxtEntityPlatformCode,
  bid_price: wxtEntityPlatformValue,
  quality_score: wxtEntityPlatformValue,
});

const crowdRow = z.strictObject({
  ...wxtEntityReportRowFields,
  crowd_id: wxtEntityIdSchema,
  name: z.string().nullable(),
  label_group_name: z.string().nullable(),
  online_status: wxtEntityPlatformCode,
  bid_price: wxtEntityPlatformValue,
  discount: wxtEntityPlatformValue,
});

export const wxtKeywordPageInput = wxtEntityPageInput('search', '关键词');
export const wxtKeywordPageOutput = z.strictObject({
  ...wxtEntityPageOutputFields, rows: z.array(keywordRow),
  quality_score_status: z.enum(['results', 'partial', 'empty', 'not_requested', 'unavailable', 'permission_denied']),
});
export const wxtCrowdPageInput = wxtEntityPageInput('display', '推广人群');
export const wxtCrowdPageOutput = z.strictObject({ ...wxtEntityPageOutputFields, rows: z.array(crowdRow) });

function readQualityScore(raw: string | number | undefined) {
  const value = readWxtEntityPlatformValue(raw);
  const score = readDecimal(value ?? undefined);
  return score !== null && score >= 0 && score <= 10 ? value : null;
}

export async function wxtKeywordPageTool(args: z.infer<typeof wxtKeywordPageInput>) {
  const { result, keywordScoreLookup } = await readWxtEntityPage(args, 'keywordPage', 'search', (raw: KeywordReportRow) => {
    const keywordId = readWxtEntityId(raw.keywordId);
    if (!keywordId) return null;
    return {
      keyword_id: keywordId,
      word: readWxtReportText(raw.word),
      match_scope: readWxtEntityPlatformCode(raw.matchScope),
      status: readWxtEntityPlatformCode(raw.status),
      bid_price: readWxtEntityPlatformValue(raw.bidPrice),
      quality_score: readQualityScore(raw.qualityScore),
    };
  });
  const reportedScores = result.rows.filter(row => row.quality_score !== null).length;
  const quality_score_status = keywordScoreLookup === 'read'
    ? reportedScores === 0 ? 'empty' : reportedScores === result.rows.length ? 'results' : 'partial'
    : keywordScoreLookup ?? (result.rows.length ? 'unavailable' : 'not_requested');
  return { ...result, quality_score_status };
}

export async function wxtCrowdPageTool(args: z.infer<typeof wxtCrowdPageInput>) {
  const { result } = await readWxtEntityPage(args, 'crowdPage', 'display', (raw: CrowdReportRow) => {
    const crowdId = readWxtEntityId(raw.crowdId);
    if (!crowdId) return null;
    return {
      crowd_id: crowdId,
      name: readWxtReportText(raw.name),
      label_group_name: readWxtReportText(raw.labelGroupName),
      online_status: readWxtEntityPlatformCode(raw.onlineStatus),
      bid_price: readWxtEntityPlatformValue(raw.bidPrice),
      discount: readWxtEntityPlatformValue(raw.discount),
    };
  });
  return result;
}

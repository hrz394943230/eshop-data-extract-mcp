import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { withWxtReportSession } from '../wxt/api/cdp-session.js';
import { readWxtReportOwner, type WxtReportPost } from '../wxt/api/client.js';
import type { AigcCreativeTotalReport, CreativeMaterialContent, CreativeMaterialInterest, CreativeMaterialReportRow } from '../wxt/api/types.js';
import { ALL_SCENES, SCENE_CONFIG } from '../wxt/config.js';
import { readCreativeRatio, readDecimal, readReportCount } from '../wxt/normalize/overview-scene.js';
import { daysBefore } from '../wxt/utils/time.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema, wxtExpectedIdentitySchema, wxtGetAccountSchema, wxtReportDate } from './wxt-reports.js';
import { inferWxtCampaignScene } from './wxt-scene-resolve.js';

const source = z.enum(ALL_SCENES);
const limit = z.int().min(1).max(200);
const sort = z.enum(['ctr', 'impressions']);
const datesAndScope = z.strictObject({
  ...wxtGetAccountSchema, scene: source.optional(), campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema,
  expected_identity: wxtExpectedIdentitySchema.optional(), startDate: wxtReportDate.optional(), endDate: wxtReportDate.optional(),
});
const insightContext = z.strictObject({
  tab_id: z.string(), ...wxtExpectedIdentitySchema.shape, scene: source,
  campaign_id: wxtEntityIdSchema, adgroup_id: wxtEntityIdSchema, start_date: wxtReportDate, end_date: wxtReportDate,
  status: z.enum(['results', 'empty', 'not_found', 'not_supported', 'unavailable']),
});
const count = z.int().nonnegative().nullable();
const ratio = z.number().min(0).max(1).nullable();

export const wxtCreativeMaterialsInput = datesAndScope.extend({ sort_by: sort.default('ctr'), limit: limit.default(100) });
export const wxtCreativeMaterialsOutput = insightContext.extend({
  sort_by: sort, limit, reported_rows: z.int().min(0).max(1000).nullable(), skipped_rows: z.int().min(0).max(1000),
  truncated: z.boolean(), rows: z.array(z.strictObject({ material_id: wxtEntityIdSchema, impressions: count, ctr: ratio })).max(200),
});
export const wxtAigcCreativeTotalInput = datesAndScope;
export const wxtAigcCreativeTotalOutput = insightContext.extend({
  metrics: z.strictObject({
    impressions: count, clicks: count, ctr: ratio, new_customer_impressions: count, new_customer_clicks: count, new_customer_ctr: ratio,
  }).nullable(),
});
const materialInput = datesAndScope.extend({ material_id: wxtEntityIdSchema });
const materialContext = insightContext.extend({ status: z.enum(['results', 'empty', 'not_found', 'not_supported', 'unavailable', 'material_not_on_report']),
  material_id: wxtEntityIdSchema });
export const wxtCreativeMaterialContentInput = materialInput;
export const wxtCreativeMaterialContentOutput = materialContext.extend({ summary: z.string().nullable(),
  details: z.array(z.strictObject({ label: z.string().nullable(), description: z.string().nullable() })).nullable() });
export const wxtCreativeMaterialInterestInput = materialInput.extend({ scene: z.literal('search').optional() });
const interestRows = z.array(z.strictObject({ keyword: z.string(), ctr: ratio })).nullable();
export const wxtCreativeMaterialInterestOutput = materialContext.extend({ scene: z.literal('search'), top: interestRows, bottom: interestRows });

type WxtCreativeInsightArgs = z.infer<typeof datesAndScope>;
type CreativeReaderContext = {
  post: WxtReportPost; bizCode: string; adgroupId: string; itemId: string; nativeItemId: string | null; reportBody: Record<string, unknown>;
};

function requestId(id: string) {
  const numeric = Number(id);
  return Number.isSafeInteger(numeric) ? numeric : id;
}

async function readWxtCreativeInsight<Reply>(
  args: WxtCreativeInsightArgs, tab: 'customCreative' | 'personalizedAigc', read: (context: CreativeReaderContext) => Promise<Reply | null>,
) {
  const campaignId = args.campaign_id.replace(/^0+/, '');
  const adgroupId = args.adgroup_id.replace(/^0+/, '');
  const materials = tab === 'customCreative';

  return withWxtReportSession(args.tab_id, async ({ tabId, accountId, memberId, post, readLocalDay }) => {
    const scene = args.scene ?? await inferWxtCampaignScene(post, campaignId);
    const { bizCode } = SCENE_CONFIG[scene];
    const identity = { account_id: accountId, member_id: memberId ?? null };
    if (args.expected_identity && (args.expected_identity.account_id !== identity.account_id ||
        args.expected_identity.member_id !== identity.member_id)) throw new CdpPageError('IDENTITY_MISMATCH');
    const today = await readLocalDay();
    const startDate = args.startDate ?? args.endDate ?? daysBefore(today, 15);
    const endDate = args.endDate ?? args.startDate ?? daysBefore(today, 1);
    if (startDate > endDate || endDate > today) throw new CdpPageError('REPORT_FILTER_INVALID');
    const context = { tab_id: tabId, ...identity, scene, campaign_id: campaignId, adgroup_id: adgroupId,
      start_date: startDate, end_date: endDate };
    const owner = await readWxtReportOwner(post, bizCode, campaignId, adgroupId);
    if (owner === null) return { context, status: 'not_found' as const, data: null };
    const nativeItemId = 'adgroupId' in owner ? readWxtEntityId(owner.materialId) : null;
    const itemId = nativeItemId ?? ('adgroupId' in owner ? readWxtEntityId(owner.itemId) : null);
    if (itemId === null) return { context, status: 'unavailable' as const, data: null };

    const { data: supported } = await post<{ data: boolean | null }>('creativeInsightEligibility', bizCode, {
      adgroupId: requestId(adgroupId), itemId: requestId(itemId), checkType: tab + 'Tab',
    });
    if (supported !== true) return { context, status: supported === false ? 'not_supported' as const : 'unavailable' as const, data: null };
    const reportBody = {
      campaignIdIn: [requestId(campaignId)], adgroupIdIn: [requestId(adgroupId)], startTime: startDate, endTime: endDate,
      rptQueryType: materials ? 'customerMaterial' : 'personalizedAigcQuery', rptQuery: { conditionList: [{ isRt: true }] },
    };
    const data = await read({ post, bizCode, adgroupId, itemId, nativeItemId, reportBody });
    return { context, status: data === null ? 'unavailable' as const : 'results' as const, data };
  });
}

async function readCreativeMaterialReport({ post, bizCode, reportBody, itemId }: CreativeReaderContext, orderField: 'ctr' | 'pv') {
  const { data } = await post<{ data: Array<CreativeMaterialReportRow | null> | null }>('creativeMaterials', bizCode, {
    ...reportBody, orderField, orderBy: 'desc',
  }, { itemId });
  return data;
}

export async function wxtCreativeMaterialsTool(args: z.infer<typeof wxtCreativeMaterialsInput>): Promise<z.infer<typeof wxtCreativeMaterialsOutput>> {
  const { context, status, data } = await readWxtCreativeInsight(args, 'customCreative',
    reader => readCreativeMaterialReport(reader, args.sort_by === 'ctr' ? 'ctr' : 'pv'));
  const available = (data ?? []).flatMap(row => {
    const materialId = readWxtEntityId(row?.materialId);
    return materialId && row ? [{ material_id: materialId, impressions: readReportCount(row.impressions), ctr: readCreativeRatio(row.ctr) }] : [];
  });
  available.sort((left, right) => (right[args.sort_by] ?? -1) - (left[args.sort_by] ?? -1));
  const reported_rows = data?.length ?? null;
  return { ...context, status: available.length ? 'results' : reported_rows === 0 ? 'empty' : status === 'results' ? 'unavailable' : status,
    sort_by: args.sort_by, limit: args.limit, reported_rows, skipped_rows: (reported_rows ?? 0) - available.length,
    truncated: available.length > args.limit, rows: available.slice(0, args.limit) };
}

export async function wxtAigcCreativeTotalTool(args: z.infer<typeof wxtAigcCreativeTotalInput>): Promise<z.infer<typeof wxtAigcCreativeTotalOutput>> {
  const { context, status, data } = await readWxtCreativeInsight(args, 'personalizedAigc', async ({ post, bizCode, reportBody, nativeItemId }) => {
    if (nativeItemId === null) return null;
    const { data } = await post<{ data: AigcCreativeTotalReport | null }>('aigcCreativeTotal', bizCode, reportBody, { itemId: nativeItemId });
    return data;
  });
  if (data === null) return { ...context, status, metrics: null };
  const ctr = readDecimal(data.ctr);
  const metrics = {
    impressions: readReportCount(data.impressions), clicks: readReportCount(data.clicks),
    ctr: ctr !== null && ctr >= 0 && ctr <= 1 ? ctr : null,
    new_customer_impressions: readReportCount(data.newCustomerImpressions), new_customer_clicks: readReportCount(data.newCustomerClicks),
    new_customer_ctr: readCreativeRatio(data.newCustomerCtr),
  };
  return Object.values(metrics).some(value => value !== null) ? { ...context, status, metrics }
    : { ...context, status: 'unavailable', metrics: null };
}

async function readSelectedMaterial<Reply>(args: z.infer<typeof materialInput>,
  read: (context: CreativeReaderContext, materialId: string) => Promise<Reply | null>) {
  const materialId = args.material_id.replace(/^0+/, '');
  const result = await readWxtCreativeInsight(args, 'customCreative', async reader => {
    const materials = await readCreativeMaterialReport(reader, 'ctr');
    if (materials === null) return null;
    const matches = materials.filter(row => row?.materialId === materialId);
    if (matches.length === 1) return { status: 'results' as const, payload: await read(reader, materialId) };
    const complete = materials.every(row => readWxtEntityId(row?.materialId) !== null);
    return { status: complete && !matches.length ? 'material_not_on_report' as const : 'unavailable' as const, payload: null };
  });
  return { context: { ...result.context, material_id: materialId }, status: result.data?.status ?? result.status, data: result.data?.payload ?? null };
}

export async function wxtCreativeMaterialContentTool(args: z.infer<typeof wxtCreativeMaterialContentInput>)
  : Promise<z.infer<typeof wxtCreativeMaterialContentOutput>> {
  const { context, status, data } = await readSelectedMaterial(args, async ({ post, bizCode, nativeItemId }, materialId) => {
    if (nativeItemId === null) return null;
    const { data } = await post<{ data: CreativeMaterialContent | null }>('creativeMaterialContent', bizCode, {
      itemId: requestId(nativeItemId), materialId: requestId(materialId),
    });
    return data;
  });
  const summary = readWxtReportText(data?.summary);
  const details = data?.details?.flatMap(row => {
    const label = readWxtReportText(row.label);
    const description = readWxtReportText(row.description);
    return label || description ? [{ label, description }] : [];
  }) ?? null;
  const outcome = summary || details?.length ? 'results'
    : status === 'results' ? data === null ? 'unavailable' : 'empty' : status;
  return { ...context, status: outcome, summary, details };
}

export async function wxtCreativeMaterialInterestTool(args: z.infer<typeof wxtCreativeMaterialInterestInput>)
  : Promise<z.infer<typeof wxtCreativeMaterialInterestOutput>> {
  const { context, status, data } = await readSelectedMaterial(args, async ({ post, bizCode, adgroupId, itemId }, materialId) => {
    const { data } = await post<{ data: CreativeMaterialInterest | null }>('creativeMaterialInterest', bizCode, {
      adgroupId: requestId(adgroupId), materialId: requestId(materialId),
    }, { itemId });
    return data;
  });
  // Interest-word clusters exist only for keyword promotion campaigns.
  if (context.scene !== 'search') return { ...context, scene: 'search', status: 'not_supported', top: null, bottom: null };
  const normalize = (rows: CreativeMaterialInterest['top'] | undefined) => rows?.flatMap(row => {
    const keyword = readWxtReportText(row?.word);
    return keyword && !keyword.includes('[redacted]') ? [{ keyword, ctr: readCreativeRatio(row.ctr) }] : [];
  }) ?? null;
  const top = normalize(data?.top);
  const bottom = normalize(data?.bottom);
  const outcome = top?.length || bottom?.length ? 'results' : data?.top?.length === 0 && data?.bottom?.length === 0
    ? 'empty' : status === 'results' ? 'unavailable' : status;
  return { ...context, scene: 'search', status: outcome, top, bottom };
}

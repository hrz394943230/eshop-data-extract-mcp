import { z } from 'zod';
import { marketCategoryId, readDmpReportValue } from '../dmp/index.js';
import {
  getMarketCrowdOpportunityDetail, getMarketCrowdOpportunityRanks,
  getMarketTrackOpportunityDetail, getMarketTrackOpportunityRanks, opportunityMetricSpecs, type OpportunityMetricSpec,
} from '../dmp/api/market-opportunity.js';
import {
  dmpMarketOpportunityListInput, marketFacetSchema, marketMetricJudgment, marketOpportunityDivisionSchema,
  marketReportLabel, marketReportStatusSchema, marketReportText, marketReportValueSchema, marketScopeOutput,
  prepareMarketOpportunitySubject, readMarketReportStatus,
} from './dmp-market.js';

const subject = z.strictObject({ id: marketFacetSchema, name: z.string().nullable() });
const outputScope = {
  ...marketScopeOutput, scene: z.literal('opportunity'), selected_chance: marketOpportunityDivisionSchema.nullable(),
  subject: subject.nullable(), status: marketReportStatusSchema,
};
function metricsFor(specs: Record<string, OpportunityMetricSpec>) {
  return z.array(z.strictObject({
    metric: z.enum(Object.keys(specs)), unit: z.enum(['count', 'cny', 'position', 'rate', 'ratio', 'times_per_buyer', 'items_per_order']),
    value: marketReportValueSchema, change: marketReportValueSchema, change_unit: z.enum(['rate', 'positions']).nullable(),
  }));
}
const audienceInsights = z.strictObject({
  gender: z.string().nullable(), age: z.string().nullable(), city_level: z.string().nullable(),
  consumption_power: z.string().nullable(),
});
const investmentRow = z.strictObject({ channel_name: z.string(), spend_share: marketReportValueSchema,
  metrics: metricsFor(opportunityMetricSpecs.investment) });
const itemScope = z.enum(['all', 'own_shop']);

export const dmpMarketTrackSubjectInput = {
  ...dmpMarketOpportunityListInput, track_id: marketFacetSchema.describe('所选机会分类赛道榜中的赛道标识，保留目录类型'),
};
export const dmpMarketCrowdSubjectInput = {
  ...dmpMarketOpportunityListInput, crowd_id: marketFacetSchema.describe('所选机会分类高潜人群榜中的人群标识，保留目录类型'),
};
export const dmpMarketCrowdRankInput = {
  ...dmpMarketCrowdSubjectInput, item_scope: itemScope.optional().describe('在人群偏好商品榜内筛选本店商品，默认全部'),
};
export const dmpMarketTrackDetailOutput = z.strictObject({
  ...outputScope, track_metrics: metricsFor(opportunityMetricSpecs.track), shop_metrics: metricsFor(opportunityMetricSpecs.trackShop),
  demand_supply_judgment: z.enum(['above', 'equal', 'below']).nullable(),
  audience_insights: audienceInsights.nullable(), track_investment: z.array(investmentRow), shop_investment: z.array(investmentRow),
});
export const dmpMarketCrowdDetailOutput = z.strictObject({
  ...outputScope, market_metrics: metricsFor(opportunityMetricSpecs.crowdMarket), shop_metrics: metricsFor(opportunityMetricSpecs.crowdShop),
});

const rankRow = { position: z.int().positive(), name: z.string().nullable(), value: marketReportValueSchema };
const shopRankRow = z.strictObject({ ...rankRow, shop_id: z.string().nullable() });
const itemRankRow = z.strictObject({
  ...rankRow, item_id: z.string().nullable(), shop_id: z.string().nullable(),
  listing_days: marketReportValueSchema, own_shop: z.boolean().nullable(),
});
const channelRankRow = z.strictObject(rankRow);
function rankTable<Row extends z.ZodType>(row: Row) {
  return z.strictObject({ status: marketReportStatusSchema, reported_rows: z.int().nonnegative().nullable(),
    skipped_rows: z.int().nonnegative(), rows: z.array(row) });
}
export const dmpMarketTrackRankOutput = z.strictObject({
  ...outputScope, track_shops: rankTable(shopRankRow), track_items: rankTable(itemRankRow), shop_items: rankTable(itemRankRow),
});
export const dmpMarketCrowdRankOutput = z.strictObject({
  ...outputScope, item_scope: itemScope, shops: rankTable(shopRankRow),
  items: rankTable(itemRankRow).extend({ filtered_rows: z.int().nonnegative(), unknown_ownership_rows: z.int().nonnegative() }),
  channels: rankTable(channelRankRow),
});

function readMetrics(raw: Record<string, unknown> | null | undefined, specs: Record<string, OpportunityMetricSpec>) {
  return Object.entries(specs).flatMap(([metric, [key, unit, changeKey, changeUnit]]) => {
    const value = readDmpReportValue(raw?.[key]);
    const change = changeKey ? readDmpReportValue(raw?.[changeKey]) : null;
    return value !== null || change !== null
      ? [{ metric, unit, value, change, change_unit: changeKey ? changeUnit ?? 'rate' : null }] : [];
  });
}

type TrackReport = NonNullable<Awaited<ReturnType<typeof getMarketTrackOpportunityDetail>>['data']>;
function readInvestment(raw: TrackReport['trackInvestment'] | undefined) {
  return (raw ?? []).flatMap(row => {
    const channel_name = marketReportLabel(row?.channelName);
    return row && channel_name ? [{ channel_name, spend_share: readDmpReportValue(row.spendShare),
      metrics: readMetrics(row.metrics, opportunityMetricSpecs.investment) }] : [];
  });
}

type PreparedSubject = Awaited<ReturnType<typeof prepareMarketOpportunitySubject>>;
function buildContext(scope: PreparedSubject) {
  const selected = scope.selected;
  return { ...scope.context, subject: selected ? { id: selected.id, name: selected.name } : null };
}

type TrackInput = z.infer<z.ZodObject<typeof dmpMarketTrackSubjectInput>>;
type CrowdInput = z.infer<z.ZodObject<typeof dmpMarketCrowdSubjectInput>>;

export async function dmpMarketTrackDetailTool(args: TrackInput) {
  const scope = await prepareMarketOpportunitySubject('track', args, args.track_id);
  const selected = scope.selected;
  const report = selected ? await getMarketTrackOpportunityDetail(selected.params, selected.wireId, scope.context.store_id) : null;
  const data = report?.data;
  const track_metrics = readMetrics(data?.track, opportunityMetricSpecs.track);
  const shop_metrics = readMetrics(data?.shop, opportunityMetricSpecs.trackShop);
  const demand_supply_judgment = marketMetricJudgment(data?.judgment);
  const audience = { gender: marketReportText(data?.audience?.gender), age: marketReportText(data?.audience?.age),
    city_level: marketReportText(data?.audience?.cityLevel), consumption_power: marketReportText(data?.audience?.consumptionPower) };
  const audience_insights = Object.values(audience).some(value => value !== null) ? audience : null;
  const track_investment = readInvestment(data?.trackInvestment);
  const shop_investment = readInvestment(data?.shopInvestment);
  const count = track_metrics.length + shop_metrics.length + track_investment.length + shop_investment.length +
    Number(audience_insights !== null) + Number(demand_supply_judgment !== null);
  const status = scope.unavailable ?? readMarketReportStatus(!!report?.permissionDenied, count, null);
  return { ...buildContext(scope), status, track_metrics, shop_metrics, demand_supply_judgment,
    audience_insights, track_investment, shop_investment };
}

export async function dmpMarketCrowdDetailTool(args: CrowdInput) {
  const scope = await prepareMarketOpportunitySubject('crowd', args, args.crowd_id);
  const selected = scope.selected;
  const report = selected ? await getMarketCrowdOpportunityDetail(selected.params, selected.wireId, scope.context.store_id) : null;
  const market_metrics = readMetrics(report?.data?.market, opportunityMetricSpecs.crowdMarket);
  const shop_metrics = readMetrics(report?.data?.shop, opportunityMetricSpecs.crowdShop);
  const status = scope.unavailable ?? readMarketReportStatus(!!report?.permissionDenied, market_metrics.length + shop_metrics.length, null);
  return { ...buildContext(scope), status, market_metrics, shop_metrics };
}

function readRankTable<Raw, Row>(source: Array<Raw | null> | null | undefined, project: (row: Raw, position: number) => Row | null) {
  const rows = (source ?? []).flatMap((row, index) => {
    const projected = row === null ? null : project(row, index + 1);
    return projected === null ? [] : [projected];
  });
  const reported_rows = source?.length ?? null;
  return { status: readMarketReportStatus(false, rows.length, reported_rows), reported_rows,
    skipped_rows: (reported_rows ?? 0) - rows.length, rows };
}

function readShopRank(row: { shopId: unknown; name: unknown; paidQuantity: unknown }, position: number) {
  const shop_id = marketCategoryId(row.shopId);
  const name = marketReportLabel(row.name);
  const value = readDmpReportValue(row.paidQuantity);
  return shop_id || name || value !== null ? { position, shop_id, name, value } : null;
}

function readItemRank(
  row: { itemId: unknown; shopId: unknown; name: unknown; listingDays: unknown; value: unknown; ownShop: boolean | null },
  position: number,
) {
  const item_id = marketCategoryId(row.itemId);
  const name = marketReportLabel(row.name);
  const value = readDmpReportValue(row.value);
  if (!item_id && !name && value === null) return null;
  return { position, item_id, name, value, shop_id: marketCategoryId(row.shopId), listing_days: readDmpReportValue(row.listingDays),
    own_shop: row.ownShop };
}

function readChannelRank(row: { name: unknown; clicks: unknown }, position: number) {
  const name = marketReportLabel(row.name);
  const value = readDmpReportValue(row.clicks);
  return name || value !== null ? { position, name, value } : null;
}

function rankStatus(scope: PreparedSubject, denied: boolean, ...tables: Array<{ status: z.infer<typeof marketReportStatusSchema> }>) {
  return scope.unavailable ?? readMarketReportStatus(denied, tables.filter(table => table.status === 'results').length,
    tables.some(table => table.status === 'empty') ? 0 : null);
}

export async function dmpMarketTrackRankTool(args: TrackInput) {
  const scope = await prepareMarketOpportunitySubject('track', args, args.track_id);
  const selected = scope.selected;
  const report = selected ? await getMarketTrackOpportunityRanks(selected.params, selected.wireId, scope.context.store_id) : null;
  const track_shops = readRankTable(report?.data?.trackShops, readShopRank);
  const track_items = readRankTable(report?.data?.trackItems, readItemRank);
  const shop_items = readRankTable(report?.data?.shopItems, readItemRank);
  return { ...buildContext(scope), status: rankStatus(scope, !!report?.permissionDenied, track_shops, track_items, shop_items),
    track_shops, track_items, shop_items };
}

export async function dmpMarketCrowdRankTool(args: z.infer<z.ZodObject<typeof dmpMarketCrowdRankInput>>) {
  const scope = await prepareMarketOpportunitySubject('crowd', args, args.crowd_id);
  const selected = scope.selected;
  const report = selected ? await getMarketCrowdOpportunityRanks(selected.params, selected.wireId, scope.context.store_id) : null;
  const shops = readRankTable(report?.data?.shops, readShopRank);
  const table = readRankTable(report?.data?.items, readItemRank);
  const channels = readRankTable(report?.data?.channels, readChannelRank);
  const item_scope = args.item_scope ?? 'all';
  const rows = item_scope === 'own_shop' ? table.rows.filter(row => row.own_shop === true) : table.rows;
  const unknown_ownership_rows = table.rows.filter(row => row.own_shop === null).length;
  const filtered_rows = table.rows.length - rows.length;
  const status = table.status === 'results' && rows.length === 0
    ? (unknown_ownership_rows > 0 ? 'unavailable' as const : 'empty' as const)
    : table.status;
  const items = { ...table, rows, filtered_rows, unknown_ownership_rows, status };
  return { ...buildContext(scope), status: rankStatus(scope, !!report?.permissionDenied, shops, items, channels),
    item_scope, shops, items, channels };
}

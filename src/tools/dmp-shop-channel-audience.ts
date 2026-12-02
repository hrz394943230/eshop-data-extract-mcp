import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import {
  getDmpReportIdentity, getShopChannelAudienceCategories, getShopChannelAudienceDistribution,
  getShopChannelAudienceFunnel, getShopChannelAudienceOverview, readDmpChannelCode, readDmpReportValue, readSpuReportId,
  type ShopChannelAudienceScope,
} from '../dmp/index.js';

const period = z.union([z.literal(7), z.literal(30)]);
const id = z.string().regex(/^(?!0+$)\d{1,32}$/);
const code = z.string().refine(value => readDmpChannelCode(value) !== null && value !== '-1');
const status = z.enum(['results', 'empty', 'unavailable']);
const text = z.string().nullable();
const value = z.union([z.number(), z.string()]).nullable();
const responseIdentity = { tab_id: z.string(), account_id: z.string(), store_id: z.string() };
const rowStatus = { status, reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative() };
const category = z.strictObject({ category_id: id, category_name: text, parent_id: id.nullable() });
const scopeMeta = { ...responseIdentity, category: category.nullable(), period };

export const dmpShopChannelAudienceInput = { category_id: id.optional(), period: period.optional() };
export const dmpShopChannelAudienceCategoriesOutput = z.strictObject({ ...responseIdentity, status, categories: z.array(category) });

const measure = { name: text, description: text, value };
export const dmpShopChannelAudienceOverviewOutput = z.strictObject({ ...scopeMeta, ...rowStatus,
  default_indicator: code.nullable(), rows: z.array(z.strictObject({ indicator: code, ...measure })),
});
export const dmpShopChannelAudienceDistributionInput = { ...dmpShopChannelAudienceInput, indicator: code.optional(), parent_channel_id: code.optional() };
export const dmpShopChannelAudienceDistributionOutput = z.strictObject({ ...scopeMeta, ...rowStatus,
  indicator: code.nullable(), parent_channel_id: code.nullable(), description: text,
  rows: z.array(z.strictObject({ channel_id: code, name: text, description: text,
    indicator: z.strictObject(measure).nullable(), conversion: z.strictObject(measure).nullable() })),
});
export const dmpShopChannelAudienceFunnelInput = { ...dmpShopChannelAudienceInput, parent_channel_id: code, channel_id: code,
  include_peer: z.boolean().optional() };
export const dmpShopChannelAudienceFunnelOutput = z.strictObject({ ...scopeMeta, ...rowStatus,
  parent_channel_id: code, channel_id: code, include_peer: z.boolean(), rows: z.array(z.strictObject({
    stage: code.nullable(), name: z.string(), value, peer_value: value, conversion_name: text, conversion: value, peer_conversion: value,
  })), optimization: z.strictObject({ analysis_channel: text, reached_without_purchase: value }).nullable(),
});

function readText(raw: unknown) {
  return typeof raw === 'string' && readDmpReportValue(raw) !== null ? raw.trim() : null;
}

function currentShop() {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  const canonicalStore = readSpuReportId(storeId);
  if (!storeId || !canonicalStore) throw new CdpPageError('AUTH_UNVERIFIED');
  return { storeId: canonicalStore, meta: { tab_id: tabId, account_id: accountId, store_id: storeId } };
}

function listOutcome(raw: unknown[] | null | undefined, count: number) {
  return { status: count ? 'results' as const : raw?.length === 0 ? 'empty' as const : 'unavailable' as const,
    reported_rows: raw?.length ?? null, skipped_rows: (raw?.length ?? 0) - count };
}

async function readCategories(storeId: string) {
  const raw = await getShopChannelAudienceCategories(storeId);
  const catalog = new Map<string, z.infer<typeof category>>();
  const add = (id: string, name: unknown, parent_id: string | null) => {
    const category_name = readText(name);
    const current = catalog.get(id);
    if (current && (current.parent_id !== parent_id || (current.category_name && category_name && current.category_name !== category_name))) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    if (!current || !current.category_name) catalog.set(id, { category_id: id, category_name, parent_id });
  };
  for (const row of raw ?? []) {
    if (!row) continue;
    const first = readSpuReportId(row.firstId);
    const second = readSpuReportId(row.secondId);
    if (!first) continue;
    add(first, row.firstName, null);
    if (second && second !== first) add(second, row.secondName, first);
  }
  return { raw, catalog };
}

export async function dmpShopChannelAudienceCategoriesTool(): Promise<z.infer<typeof dmpShopChannelAudienceCategoriesOutput>> {
  const { storeId, meta } = currentShop();
  const { raw, catalog } = await readCategories(storeId);
  const { status } = listOutcome(raw, catalog.size);
  return { ...meta, status, categories: [...catalog.values()] };
}

type ScopeArgs = z.infer<z.ZodObject<typeof dmpShopChannelAudienceInput>>;
async function prepareScope(args: ScopeArgs) {
  const { storeId, meta } = currentShop();
  const scope: ShopChannelAudienceScope = { storeId, categoryId: '-1', period: args.period ?? 7 };
  let category: z.infer<typeof dmpShopChannelAudienceCategoriesOutput>['categories'][number] | null = null;
  if (args.category_id !== undefined) {
    const { raw, catalog } = await readCategories(storeId);
    category = catalog.get(readSpuReportId(args.category_id) ?? '') ?? null;
    if (!category) throw new CdpPageError(raw === null ? 'PAGE_READ_FAILED' : 'REPORT_FILTER_INVALID');
    scope.categoryId = category.category_id;
  }
  return { scope, meta: { ...meta, category, period: scope.period } };
}

function readMeasure(row: { name: unknown; tips: unknown; value: unknown }) {
  return { name: readText(row.name), description: readText(row.tips), value: readDmpReportValue(row.value) };
}

function checkedCode(input: unknown) {
  const parsed = code.safeParse(readDmpChannelCode(input));
  return parsed.success ? parsed.data : null;
}

function verifyUnique(keys: string[]) {
  if (new Set(keys).size !== keys.length) throw new CdpPageError('PAGE_READ_FAILED');
}

async function readOverview(scope: ShopChannelAudienceScope) {
  const raw = await getShopChannelAudienceOverview(scope);
  const rows = (raw ?? []).flatMap(row => {
    const indicator = checkedCode(row?.code);
    return indicator && row ? [{ indicator, ...readMeasure(row) }] : [];
  });
  verifyUnique(rows.map(row => row.indicator));
  return { default_indicator: checkedCode(raw?.[0]?.code), rows, ...listOutcome(raw, rows.length) };
}

export async function dmpShopChannelAudienceOverviewTool(args: ScopeArgs): Promise<z.infer<typeof dmpShopChannelAudienceOverviewOutput>> {
  const { scope, meta } = await prepareScope(args);
  return { ...meta, ...await readOverview(scope) };
}

async function readDistribution(scope: ShopChannelAudienceScope, indicator: string, channelId: string) {
  const data = await getShopChannelAudienceDistribution(scope, indicator, channelId);
  const rows = (data?.rows ?? []).flatMap(row => {
    const channel_id = checkedCode(row?.id);
    return channel_id && row ? [{ channel_id, name: readText(row.name), description: readText(row.tips),
      indicator: row.indicator ? readMeasure(row.indicator) : null, conversion: row.conversion ? readMeasure(row.conversion) : null }] : [];
  });
  verifyUnique(rows.map(row => row.channel_id));
  return { description: readText(data?.description), rows, ...listOutcome(data?.rows, rows.length) };
}

function requireChannel(report: Awaited<ReturnType<typeof readDistribution>>, channelId: string) {
  if (!report.rows.some(row => row.channel_id === channelId)) {
    throw new CdpPageError(report.status === 'unavailable' ? 'PAGE_READ_FAILED' : 'REPORT_FILTER_INVALID');
  }
}

export async function dmpShopChannelAudienceDistributionTool(args: z.infer<z.ZodObject<typeof dmpShopChannelAudienceDistributionInput>>)
  : Promise<z.infer<typeof dmpShopChannelAudienceDistributionOutput>> {
  const { scope, meta } = await prepareScope(args);
  const overview = await readOverview(scope);
  if (args.indicator !== undefined && !overview.rows.some(row => row.indicator === args.indicator)) {
    throw new CdpPageError(overview.status === 'unavailable' ? 'PAGE_READ_FAILED' : 'REPORT_FILTER_INVALID');
  }
  const indicator = args.indicator ?? overview.default_indicator;
  const parent_channel_id = args.parent_channel_id ?? null;
  if (indicator === null) return { ...meta, indicator, parent_channel_id, description: null, rows: [],
    status: overview.status === 'empty' ? 'empty' : 'unavailable', reported_rows: null, skipped_rows: 0 };
  if (parent_channel_id !== null) requireChannel(await readDistribution(scope, indicator, '-1'), parent_channel_id);
  return { ...meta, indicator, parent_channel_id, ...await readDistribution(scope, indicator, parent_channel_id ?? '-1') };
}

export async function dmpShopChannelAudienceFunnelTool(args: z.infer<z.ZodObject<typeof dmpShopChannelAudienceFunnelInput>>)
  : Promise<z.infer<typeof dmpShopChannelAudienceFunnelOutput>> {
  const { scope, meta } = await prepareScope(args);
  const context = { ...meta, parent_channel_id: args.parent_channel_id, channel_id: args.channel_id, include_peer: args.include_peer ?? false };
  const { default_indicator } = await readOverview(scope);
  if (default_indicator === null) return { ...context, status: 'unavailable', reported_rows: null,
    skipped_rows: 0, rows: [], optimization: null };
  requireChannel(await readDistribution(scope, default_indicator, '-1'), args.parent_channel_id);
  requireChannel(await readDistribution(scope, default_indicator, args.parent_channel_id), args.channel_id);
  const data = await getShopChannelAudienceFunnel(scope, args.channel_id, context.include_peer);
  const rows = (data?.rows ?? []).flatMap(row => {
    const name = readText(row?.name);
    return name && row ? [{ stage: checkedCode(row.code), name, value: readDmpReportValue(row.value), peer_value: readDmpReportValue(row.peerValue),
      conversion_name: readText(row.portionName), conversion: readDmpReportValue(row.portion), peer_conversion: readDmpReportValue(row.peerPortion) }] : [];
  });
  const optimization = data?.optimization ? { analysis_channel: readText(data.optimization.channel),
    reached_without_purchase: readDmpReportValue(data.optimization.reachedUnconverted) } : null;
  return { ...context, ...listOutcome(data?.rows, rows.length), rows,
    optimization: optimization && Object.values(optimization).some(value => value !== null) ? optimization : null };
}

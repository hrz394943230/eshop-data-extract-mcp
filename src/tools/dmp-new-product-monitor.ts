import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { reportDayLabel } from '../cdp/report-period.js';
import {
  getDmpReportIdentity, getNewProductGrowthInsights, getNewProductGrowthTrend, getNewProductMonitorCategoryPage, getNewProductMonitorOverview,
  getShopOverviewLatestDate, newProductCategoryMetrics, newProductGrowthIntervals, newProductGrowthMetrics, newProductMetrics,
  readDmpReportValue, readSpuReportId, showsNewProductGrowthPeers,
} from '../dmp/index.js';

const status = z.enum(['results', 'empty', 'unavailable']);
const day = z.iso.date().refine(value => !value.startsWith('0000-'));
const periods = z.union([z.literal(1), z.literal(7), z.literal(30)]);
const periodInput = { end_date: day.optional(), period: periods.optional() };
const meta = { tab_id: z.string(), account_id: z.string(), store_id: z.string(), status };
const periodMeta = { ...meta, latest_date: day, end_date: day, date_source: z.enum(['requested', 'platform']), period: periods };
const cell = z.union([z.number(), z.string()]).nullable();
const categoryId = z.string().regex(/^[1-9]\d{0,31}$/).nullable();

export const dmpNewProductMonitorInput = periodInput;
export const dmpNewProductMonitorOutput = z.strictObject({
  ...periodMeta,
  metrics: z.array(z.strictObject({
    metric: z.enum(Object.keys(newProductMetrics) as [keyof typeof newProductMetrics, ...Array<keyof typeof newProductMetrics>]),
    value: cell, share: cell, change_rate: cell, last_year_value: cell, last_year_share: cell,
    peer_value: cell, peer_share: cell,
  })),
});

const sortBy = z.enum(['new_item_count', 'paid_amount', 'ad_spend']);
const sortOrder = z.enum(['asc', 'desc']);
export const dmpNewProductCategoriesInput = {
  ...periodInput, page: z.int().min(1).max(100000).optional(), page_size: z.int().min(1).max(50).optional(),
  sort_by: sortBy.optional(), order: sortOrder.optional(),
  expected_identity: z.strictObject({ account_id: z.string().min(1).max(256), store_id: z.string().regex(/^\d{1,128}$/) }).optional(),
};
export const dmpNewProductCategoriesOutput = z.strictObject({
  ...periodMeta, page: z.int().positive(), page_size: z.int().min(1).max(50), sort_by: sortBy.nullable(), order: sortOrder.nullable(),
  total_count: z.int().nonnegative().nullable(), next_page: z.int().positive().nullable(), reported_rows: z.int().nonnegative().nullable(),
  skipped_rows: z.int().nonnegative(), rows: z.array(z.strictObject({
    category_id: categoryId, category_name: z.string(), metrics: z.array(z.strictObject({
      metric: z.enum(Object.keys(newProductCategoryMetrics) as [keyof typeof newProductCategoryMetrics, ...Array<keyof typeof newProductCategoryMetrics>]),
      value: cell, last_year_value: cell,
    })),
  })),
});

export const dmpNewProductGrowthInsightsOutput = z.strictObject({ ...meta,
  rows: z.array(z.strictObject({ category_id: categoryId, insight: z.string() })),
  reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
});

const growthMetric = z.enum(Object.keys(newProductGrowthMetrics) as Array<keyof typeof newProductGrowthMetrics>);
const growthInterval = z.enum(Object.keys(newProductGrowthIntervals) as Array<keyof typeof newProductGrowthIntervals>);
const monthLabel = z.string().regex(/^(?!0000)\d{4}-?(?:0[1-9]|1[0-2])$/);
const trendLabel = z.union([reportDayLabel, monthLabel]);

export const dmpNewProductGrowthTrendInput = { metric: growthMetric.optional(), interval: growthInterval.optional() };
export const dmpNewProductGrowthTrendOutput = z.strictObject({ ...meta, metric: growthMetric, interval: growthInterval, peer_series: z.boolean(),
  reported_rows: z.int().nonnegative().nullable(), skipped_rows: z.int().nonnegative(),
  points: z.array(z.strictObject({ date_label: trendLabel, value: cell, last_year_value: cell, peer_value: cell, peer_last_year_value: cell })),
});

function reportIdentity() {
  const { tabId, accountId, storeId } = getDmpReportIdentity();
  const canonicalStore = readSpuReportId(storeId);
  if (!storeId || !canonicalStore) throw new CdpPageError('AUTH_UNVERIFIED');
  return { storeId: canonicalStore, meta: { tab_id: tabId, account_id: accountId, store_id: storeId } };
}

function reportText(value: unknown) {
  return typeof value === 'string' && readDmpReportValue(value) !== null ? value.trim() : null;
}

async function monitorScope(args: z.infer<z.ZodObject<typeof periodInput>>, expected?: { account_id: string; store_id: string }) {
  const { storeId, meta } = reportIdentity();
  if (expected && (expected.account_id !== meta.account_id || expected.store_id !== meta.store_id)) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
  const [requestDate, latestDate] = await getShopOverviewLatestDate();
  const latest = day.safeParse(latestDate);
  if (!latest.success || typeof requestDate !== 'string') throw new CdpPageError('PAGE_READ_FAILED');
  const selectedDate = args.end_date ?? latest.data;
  if (selectedDate > latest.data) throw new CdpPageError('REPORT_FILTER_INVALID');
  const period = args.period ?? 30;
  return { filters: { storeId, endDate: args.end_date ?? requestDate, period },
    meta: { ...meta, latest_date: latest.data, end_date: selectedDate, date_source: args.end_date ? 'requested' as const : 'platform' as const, period } };
}

export async function dmpNewProductMonitorTool(args: z.infer<z.ZodObject<typeof periodInput>>): Promise<z.infer<typeof dmpNewProductMonitorOutput>> {
  const { filters, meta } = await monitorScope(args);
  const data = await getNewProductMonitorOverview(filters);
  const metrics = (data?.metrics ?? []).map(({ metric, cells }) => ({ metric, value: readDmpReportValue(cells.value),
    share: readDmpReportValue(cells.proportion), change_rate: readDmpReportValue(cells.growthRatio),
    last_year_value: readDmpReportValue(cells.lastYearValue), last_year_share: readDmpReportValue(cells.lastYearProportion),
    peer_value: readDmpReportValue(cells.benchmarkValue), peer_share: readDmpReportValue(cells.benchmarkProportion),
  }));
  const readable = metrics.some(({ metric: _metric, ...cells }) => Object.values(cells).some(value => value !== null));
  return { ...meta, status: readable ? 'results' : data?.empty ? 'empty' : 'unavailable', metrics };
}

export async function dmpNewProductCategoriesTool(args: z.infer<z.ZodObject<typeof dmpNewProductCategoriesInput>> & { tab_id?: string })
  : Promise<z.infer<typeof dmpNewProductCategoriesOutput>> {
  if (args.order && !args.sort_by) throw new CdpPageError('REPORT_FILTER_INVALID');
  const page = args.page ?? 1;
  if (page > 1 && (!args.tab_id || !args.expected_identity || !args.end_date || !args.period)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const { filters, meta } = await monitorScope(args, args.expected_identity);
  const pageSize = args.page_size ?? 10;
  const order = args.sort_by ? args.order ?? 'desc' : undefined;
  const data = await getNewProductMonitorCategoryPage(filters, page, pageSize, args.sort_by, order);
  const rows = (data?.rows ?? []).flatMap(row => {
    const name = reportText(row?.name);
    return row && name ? [{ category_id: readSpuReportId(row.id), category_name: name, metrics: row.metrics.map(metric => ({
      metric: metric.metric, value: readDmpReportValue(metric.value), last_year_value: readDmpReportValue(metric.lastYear),
    })) }] : [];
  });
  const reported_rows = data?.rows?.length ?? null;
  const total_count = data?.total ?? null;
  const hasMore = page < 100000 && reported_rows === pageSize && (total_count === null || page * pageSize < total_count);
  return { ...meta, page, page_size: pageSize, sort_by: args.sort_by ?? null, order: order ?? null, total_count,
    next_page: hasMore ? page + 1 : null, status: rows.length ? 'results' : reported_rows === 0 || total_count === 0 ? 'empty' : 'unavailable',
    reported_rows, skipped_rows: (reported_rows ?? 0) - rows.length, rows };
}

export async function dmpNewProductGrowthInsightsTool(): Promise<z.infer<typeof dmpNewProductGrowthInsightsOutput>> {
  const { storeId, meta } = reportIdentity();
  const data = await getNewProductGrowthInsights(storeId);
  const rows = (data ?? []).flatMap(row => {
    const insight = reportText(row?.tips);
    return row && insight ? [{ category_id: readSpuReportId(row.id), insight }] : [];
  });
  return { ...meta, status: rows.length ? 'results' : data?.length === 0 ? 'empty' : 'unavailable',
    reported_rows: data?.length ?? null, skipped_rows: (data?.length ?? 0) - rows.length, rows };
}

export async function dmpNewProductGrowthTrendTool(args: z.infer<z.ZodObject<typeof dmpNewProductGrowthTrendInput>>)
  : Promise<z.infer<typeof dmpNewProductGrowthTrendOutput>> {
  const { storeId, meta } = reportIdentity();
  const metric = args.metric ?? 'paid_amount';
  const interval = args.interval ?? 'day';
  const data = await getNewProductGrowthTrend(storeId, metric, interval);
  const points = (data ?? []).flatMap(point => {
    const label = typeof point?.label === 'number' && Number.isSafeInteger(point.label)
      ? String(point.label) : reportText(point?.label);
    const date = (interval === 'day' ? reportDayLabel : trendLabel).safeParse(label);
    return point && date.success ? [{ date_label: date.data, value: readDmpReportValue(point.value),
      last_year_value: readDmpReportValue(point.lastYear), peer_value: readDmpReportValue(point.peer),
      peer_last_year_value: readDmpReportValue(point.peerLastYear) }] : [];
  });
  const readable = points.some(({ date_label: _date, ...values }) => Object.values(values).some(value => value !== null));
  return { ...meta, metric, interval, peer_series: showsNewProductGrowthPeers(metric),
    status: readable ? 'results' : data?.length === 0 ? 'empty' : 'unavailable',
    reported_rows: data?.length ?? null, skipped_rows: (data?.length ?? 0) - points.length, points };
}

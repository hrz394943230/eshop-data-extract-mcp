import { z } from 'zod';
import { detailSourceFields } from './jd-shangzhi-detail-selection.js';
import { hasShangzhiSourceMetrics, shangzhiSourceId, shangzhiSourceMetricDefinitions,
  shangzhiSourceMetricValues, sourceMetricCodes } from './jd-shangzhi-source.js';
import { isShangzhiSourceDetail, readShangzhiDetailPayload, shangzhiDecimal, shangzhiReportContext,
  shangzhiReportStatus, shangzhiReportText, sourceHierarchy, sourceMaterial, type DetailSelection } from './jd-shangzhi.js';
import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';

export const shangzhiDetailDimension = z.enum([...Object.values(detailSourceFields), 'sku_id'] as const);
export const shangzhiProductGroup = z.enum(['spu', 'sku']);
export const shangzhiDetailContext = z.strictObject({
  view: z.enum(['last_field', 'material']),
  source_path: z.array(z.string().regex(shangzhiSourceId)).min(1).max(4),
  source_name: z.string().nullable(),
  source_available: z.boolean(),
  products_available: z.boolean(),
  detail_dimension: shangzhiDetailDimension.nullable(),
  recommendation_mode: z.enum(['7-1', '7-2', '7-3']).nullable(),
  product_group: shangzhiProductGroup.nullable(),
});

const detailMetadata = z.strictObject({
  group_field: z.enum([...shangzhiDetailDimension.options, 'spu_id']),
  parent_spu_id: z.string().regex(shangzhiSourceId).nullable(),
  upstream_limit: z.union([z.literal(100), z.literal(1000)]),
  search: z.string().max(12000),
  sort: z.strictObject({ field: z.string(), code: z.enum(sourceMetricCodes), direction: z.enum(['asc', 'desc']) }).nullable(),
  metric_fields: z.array(z.string()),
});

type Clean = (value: string) => string;
type Row = Record<string, unknown>;
type PageOptions = { page: number; pageSize: number };
type ProductOptions = PageOptions & Pick<DetailSelection, 'group' | 'spuId'>;

function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new CdpPageError('PAGE_READ_FAILED');
  return parsed.data;
}

async function detailPayload(page: PageProbe, operation: DetailSelection['operation'], clean: Clean, options?: ProductOptions) {
  const href = await page.evaluate('location.href');
  const url = typeof href === 'string' ? new URL(href) : undefined;
  if (!url || !isShangzhiSourceDetail(url)) throw new CdpPageError('PAGE_UNSUPPORTED');
  if (options?.spuId && clean(options.spuId) !== options.spuId) throw new CdpPageError('REPORT_FILTER_INVALID');
  const view = url.searchParams.get('flowType') === 'material' ? 'material' : 'last_field';
  const metrics = shangzhiSourceMetricDefinitions(view);
  const reply = await readShangzhiDetailPayload(page, { operation, view, metrics: operation === 'context' ? [] : metrics,
    group: options?.group, spuId: options?.spuId });
  const selected = checked(shangzhiDetailContext, reply.context);
  if (selected.source_path.some(id => clean(id) !== id)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const context = { ...selected, source_name: shangzhiReportText(selected.source_name, clean) };
  return { reply, context, metrics };
}

export async function getShangzhiSourceDetailContext(page: PageProbe, clean: Clean) {
  return (await detailPayload(page, 'context', clean)).context;
}

function checkSource(row: Row, selection: z.infer<typeof shangzhiDetailContext>) {
  const { view, source_path } = selection;
  const mismatch = view === 'material' ? row[sourceMaterial] != null && row[sourceMaterial] !== source_path[0] :
    source_path.some((id, index) => row[sourceHierarchy[index]] != null && row[sourceHierarchy[index]] !== id);
  if (mismatch) throw new CdpPageError('REPORT_FILTER_INVALID');
}

function productId(value: unknown, clean: Clean) {
  const text = shangzhiReportText(value, clean);
  return text && shangzhiSourceId.test(text) ? text : null;
}

function productLink(value: unknown, clean: Clean) {
  const text = shangzhiReportText(value, clean);
  if (!text) return null;
  try {
    const url = new URL(text, 'https://item.jd.com');
    if (url.origin === 'https://item.jd.com' && !url.username && !url.password && /^\/\d+\.html$/.test(url.pathname)) {
      return url.origin + url.pathname;
    }
  } catch { /* Ignore malformed product links. */ }
  return null;
}

// Scale accepted decimal text to integers so large values and scientific notation sort without rounding.
function sortNumber(value: string | null) {
  if (value === null) return null;
  const [coefficient, exponent] = value.toLowerCase().split('e');
  const fraction = coefficient.split('.')[1]?.length ?? 0;
  return BigInt(coefficient.replace('.', '')) * 10n ** BigInt(1019 + Number(exponent ?? 0) - fraction);
}

export async function listShangzhiSourceDetails(page: PageProbe, operation: 'source' | 'products', options: ProductOptions, clean: Clean) {
  const { reply, context, metrics } = await detailPayload(page, operation, clean, options);
  const scope = shangzhiReportContext(reply, clean);
  const metadata = checked(detailMetadata, reply.detailResult);
  const { group_field, parent_spu_id, upstream_limit, search, sort, metric_fields } = metadata;
  if (!Array.isArray(reply.rows) || reply.rows.length > upstream_limit || clean(search) !== search) throw new CdpPageError('PAGE_READ_FAILED');
  const searchTerms = search ? search.split(',').filter(Boolean) : [];
  const requested = metrics.filter(metric => metric_fields.includes(metric.field));
  const seen = new Set<string>();
  const rows = reply.rows.map((row: Row) => {
    checkSource(row, context);
    const productGrouped = group_field === 'sku_id' || group_field === 'spu_id';
    const key = productGrouped ? productId(row[group_field], clean) : shangzhiReportText(row[group_field], clean);
    if (!key || seen.has(key)) throw new CdpPageError('PAGE_READ_FAILED');
    seen.add(key);
    const sku_id = productId(row.sku_id, clean);
    const spu_id = productId(row.spu_id, clean);
    if (parent_spu_id && row.spu_id != null && spu_id !== parent_spu_id) throw new CdpPageError('REPORT_FILTER_INVALID');
    return { key, name: shangzhiReportText(row.name, clean), sku_id, spu_id: parent_spu_id ?? spu_id,
      product_url: productLink(row.pro_url, clean), metrics: shangzhiSourceMetricValues(row, requested, clean),
      sortValue: sort ? sortNumber(shangzhiDecimal(row[sort.field], clean)) : null };
  });
  const matches = rows.filter(row => !searchTerms.length || searchTerms.some(term => row.key.includes(term) || row.name?.includes(term)));
  if (sort) matches.sort((left, right) => {
    if (left.sortValue === right.sortValue) return 0;
    if (left.sortValue === null) return 1;
    if (right.sortValue === null) return -1;
    return (left.sortValue < right.sortValue ? -1 : 1) * (sort.direction === 'asc' ? 1 : -1);
  });
  const from = (options.page - 1) * options.pageSize;
  const status = shangzhiReportStatus(reply.issue, hasShangzhiSourceMetrics(reply.issue ? rows : matches));
  return { ...scope, ...context, status,
    group_field, parent_spu_id, upstream_limit, search_terms: searchTerms, sort: sort && { metric: sort.code, direction: sort.direction },
    page: options.page, page_size: options.pageSize, matched_rows: matches.length, has_next: from + options.pageSize < matches.length,
    limit_reached: rows.length === upstream_limit,
    rows: matches.slice(from, from + options.pageSize).map(({ sortValue, ...row }) => row) };
}

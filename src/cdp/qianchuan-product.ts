import { CdpPageError } from './page-errors.js';
import { MAX_BOUNDED_RESULT_CHARS, type PageProbe } from './page-session.js';
import {
  condition, dimensionId, embeddedQianchuanJson, entries, exactPageTotal, hasComparisonMetricValue, isQianchuanMetricCode, object,
  publicThumbnail, qianchuanAnchorPresentation, qianchuanCalendarTime, qianchuanDetailHour, qianchuanDimensionImage, qianchuanId,
  qianchuanTimeBucket, readComparisonMetrics, readMetrics, readQianchuanFlags, readTimeCell, reportDisplay, request, requestStats,
  requireQianchuanDataset, roi2CommonParameters, roi2DimensionsText, roi2MetricConfig, roi2Window, scopedData, text, unpackRow,
  verifyPagedReport, verifyQianchuanReportScope, verifyReportBindings,
} from './qianchuan-material.js';
import type { Clean, RecordValue, Roi2Period, Scope } from './qianchuan-material.js';

const module = '7491250607680913418';
const source = 'roi2-product-list';
const dimensions = ['qianchuan_product_id', 'qianchuan_product_name', 'qianchuan_product_info'];
const productWindow = { surface: 'product', reportName: 'qianchuan_product_for_roi2_report', includeToday: true } as const;
const productFlags = ['inSmartInstallmentWhiteList', 'hitCommissionFreeUpgrade', 'inOverallMarketingWhiteList',
  'inStarOrAllianceWhiteList', 'inFrozenStarOrAllianceWhiteList', 'Hit24PurPayROI', 'inGoodsPaymentQcpx', 'uni_net_roi_shop_id'];
const campaignBinding = [['marketing_goal', '1'], ['marketingGoal', '1'], ['adlab_mode_fork', '1']] as const;
const overviewSource = 'productDetailOverview';
const overviewFrame = '7491250607680962570';
const anchorModule = '7491227135600803849';
const anchorSource = 'roi2-product-anchor-list';
const breakdownSource = 'roi2-product-analysis-detail-list';
const costMetric = 'stat_cost_for_roi2';
const anchorIdFields = ['anchor_id'] as const;
const anchorDisplayFields = ['anchor_show_id'] as const;
const productIdFields = ['qianchuan_product_id', 'product_id'] as const;
const materialIdFields = ['material_id', 'materialId'] as const;
const productMaterialReports = {
  all: { moduleId: '7491250607681060874', type: null },
  video: { moduleId: '7491227135600853001', type: '3' },
  image: { moduleId: '7493433195673681929', type: '2' },
  carousel: { moduleId: '7493424502594404390', type: '4' },
} as const;
export const qianchuanProductMaterialTypes = ['all', 'video', 'image', 'carousel'] as const;
export const qianchuanProductGranularities = ['total', 'day', 'hour'] as const;
const dayMs = 86_400_000;
const isoDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);

type ProductListArgs = Roi2Period & { keyword?: string; page?: number; page_size?: number; sort_metric?: string; sort_order?: 'asc' | 'desc' };
type ProductAnchorArgs = Pick<ProductListArgs, keyof Roi2Period | 'keyword' | 'page' | 'page_size'>;

function productInfo(cells: RecordValue) {
  const raw = object(cells.qianchuan_product_info)?.ValueStr;
  if (typeof raw !== 'string' || raw.length > 16_384) return undefined;
  try { return object(JSON.parse(raw)); } catch { return undefined; }
}

function productParameters(flags: RecordValue, usePureSettle: boolean) {
  const params = roi2CommonParameters(flags, 'product');
  if (flags.inGoodsPaymentQcpx) {
    params.qcpx_smart_coupon_spe = ['1'];
    params.qcpx_smart_coupon_shop = ['1'];
    params.qcpx_smart_coupon_desc = ['1'];
  }
  if (usePureSettle && !flags.uni_net_roi_shop_id) params.pure_settle = ['1'];
  return params;
}

export async function readQianchuanRoi2Products(page: PageProbe, scope: Scope, clean: Clean, args: ProductListArgs) {
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 20;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize) || (args.sort_order && !args.sort_metric) ||
      [args.keyword, args.sort_metric].some(value => value && clean(value) !== value)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const flags = await readQianchuanFlags(page, productFlags);
  const window = await roi2Window(page, scope, args, productWindow);
  const params = productParameters(flags, true);
  const { dataset, catalog } = await roi2MetricConfig(page, scope, clean, module, source, params, 'product');
  if (args.sort_metric && !catalog.some(metric => metric.code === args.sort_metric && metric.sortable)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const defaultSort = 'stat_cost_for_overall_roi2';
  const sort_metric = args.sort_metric ?? (catalog.some(metric => metric.code === defaultSort) ? defaultSort :
    catalog.find(metric => metric.sortable)?.code ?? null);
  const sort_order = sort_metric ? args.sort_order ?? 'desc' : null;
  const pagination = { Offset: String(offset), Limit: String(pageSize) };
  const verify = (context: RecordValue, cells = object(context.Dimensions)) => {
    verifyPagedReport(context, dataset, window.wire, pagination);
    return verifyProductListIdentity(context, cells, scope, productIdFields, clean);
  };
  const { stats, rows, summary } = await requestStats(page, scope, window.wire, {
    DataSetKey: dataset, Metrics: catalog.map(metric => metric.code), Dimensions: dimensions,
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('marketing_goal', '1'), condition('adlab_mode_fork', '1'),
      ...(args.keyword ? [condition('qianchuan_product_name', args.keyword)] : []),
    ] }, ...(sort_metric && { OrderBy: [{ Field: sort_metric, Type: sort_order === 'asc' ? 1 : 2 }] }),
    PageParams: pagination, refer: `ecp,${module},${module}`, reqFrom: source,
  }, source, 'product', verify);
  const total_count = exactPageTotal(stats, rows, offset, pageSize);
  const metricsFor = (values: RecordValue) => readMetrics(values, catalog, clean)
    .map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) }));
  const seen = new Set<string>();
  const products = rows.map(raw => {
    const { row, dimensions: cells, metrics } = unpackRow(raw, scope);
    const echoedId = verify(row, cells);
    const product_id = productReportId({}, cells, productIdFields, clean);
    if (echoedId !== product_id) throw new CdpPageError('IDENTITY_MISMATCH');
    if (!product_id) throw new CdpPageError('PAGE_READ_FAILED');
    if (seen.has(product_id)) throw new CdpPageError('PAGE_CHANGED');
    seen.add(product_id);
    const metadata = productInfo(cells);
    return { product_id, name: reportDisplay(text(metadata?.qianchuan_product_name, clean)) ??
      reportDisplay(roi2DimensionsText(cells, 'qianchuan_product_name', clean)),
    image_url: publicThumbnail(text(metadata?.qianchuan_product_image, clean, 2_048), clean), metrics: metricsFor(metrics) };
  });
  const totals = summary ? metricsFor(summary) : [];
  return { ...window.dates, marketing_goal: 'product' as const, page: currentPage, page_size: pageSize, total_count,
    has_more: offset + pageSize < total_count, sort_metric, sort_order, status: products.length ? 'results' as const : 'empty' as const,
    summary_metrics: totals.some(metric => metric.value !== null || metric.value_text !== null) ? totals : null, products };
}

export async function readQianchuanRoi2ProductAnchors(page: PageProbe, scope: Scope, clean: Clean, args: ProductAnchorArgs) {
  const keyword = args.keyword ?? '';
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize) || clean(keyword) !== keyword) throw new CdpPageError('REPORT_FILTER_INVALID');
  const window = await roi2Window(page, scope, args, productWindow);
  const config = scopedData(await request(page, 'config', scope.advertiserId, { ModuleId: anchorModule }, {}, 'product'), scope);
  const info = object(config.ModuleInfo);
  if (info?.ModuleId !== undefined && info.ModuleId !== anchorModule) throw new CdpPageError('PAGE_READ_FAILED');
  const dataset = requireQianchuanDataset(object(info?.DataSetInfo)?.Identifier, clean);
  const pagination = { Offset: String(offset), Limit: String(pageSize) };
  const verify = (context: RecordValue, cells = object(context.Dimensions)) => {
    verifyPagedReport(context, dataset, window.wire, pagination);
    return verifyProductListIdentity(context, cells, scope, anchorIdFields, clean);
  };
  const { stats, rows } = await requestStats(page, scope, window.wire, {
    DataSetKey: dataset, Dimensions: ['anchor_name', 'anchor_show_id', 'anchor_icon', 'anchor_auth_type'], Metrics: [costMetric],
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId), condition('marketing_goal', '1'),
      condition('adlab_mode_fork', '1'), condition('anchor_name', keyword),
    ] }, OrderBy: [{ Field: costMetric, Type: 2 }], PageParams: pagination,
    refer: `ecp,${module},${anchorModule}`, reqFrom: anchorSource,
  }, anchorSource, 'product', verify);
  const total_count = exactPageTotal(stats, rows, offset, pageSize);
  const seen = new Set<string>();
  const anchors = rows.flatMap(raw => {
    const { row, dimensions: cells } = unpackRow(raw, scope);
    const echoedId = verify(row, cells);
    const anchor_id = productReportId({}, cells, anchorIdFields, clean);
    if (echoedId !== anchor_id) throw new CdpPageError('IDENTITY_MISMATCH');
    if (!anchor_id) return [];
    if (seen.has(anchor_id)) throw new CdpPageError('PAGE_CHANGED');
    seen.add(anchor_id);
    return [{ anchor_id, ...qianchuanAnchorPresentation(cells, clean) }];
  });
  return { ...window.dates, marketing_goal: 'product' as const, page: currentPage, page_size: pageSize, total_count,
    has_more: offset + pageSize < total_count, sort_metric: costMetric, status: anchors.length ? 'results' as const : 'empty' as const, anchors };
}

type ProductDetailArgs = Roi2Period & {
  product_id: string;
  material_type?: typeof qianchuanProductMaterialTypes[number];
  granularity?: typeof qianchuanProductGranularities[number];
  anchor_ids?: string[];
};
type ProductOverviewArgs = ProductDetailArgs & {
  metric_codes?: string[];
  compare_start_date?: string;
  compare_end_date?: string;
};

function productDetailFilters(scope: Scope, clean: Clean, args: ProductDetailArgs, excludeProductCard: boolean) {
  const { product_id, material_type = 'all', anchor_ids = [] } = args;
  const anchorIds = new Set(anchor_ids);
  if (anchorIds.size !== anchor_ids.length || (material_type === 'image' && anchorIds.size) ||
      [product_id, ...anchor_ids].some(id => clean(id) !== id)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const { moduleId, type } = productMaterialReports[material_type];
  const bindings = [...campaignBinding, ['qianchuan_product_id', product_id], ['product_id', product_id],
    ...(type === null ? [] : [['material_type', type], ['materialType', type]] as const),
    ...(excludeProductCard ? [['is_product_card', '0']] as const : []),
  ] as const;
  const filters = [condition('advertiser_id', scope.advertiserId), condition('marketing_goal', '1'),
    condition('adlab_mode_fork', '1'), condition('qianchuan_product_id', product_id),
    ...(type === null ? [] : [condition('material_type', type), condition('ignore_other_creative', 'on')]),
    ...(excludeProductCard ? [condition('is_product_card', '0')] : []),
    ...(anchorIds.size ? [{ Field: 'anchor_id', Operator: 7, Values: anchor_ids }] : []),
  ];
  function verifyIdentity(context: RecordValue, cells?: RecordValue) {
    verifyReportBindings(context, bindings, cells);
    if (!anchorIds.size) return;
    const anchor = productReportId(context, cells, anchorIdFields, clean);
    if (anchor && !anchorIds.has(anchor)) throw new CdpPageError('IDENTITY_MISMATCH');
  }
  return { moduleId, type, filters, verifyIdentity };
}

function overviewTrendCode({ code, attributes }: { code: string; attributes: unknown }, clean: Clean) {
  const attrs = new Map<string, unknown>();
  for (const raw of entries(attributes)) {
    const item = object(raw);
    const key = item?.Key ?? item?.key ?? item?.name;
    if (typeof key === 'string' && !attrs.has(key)) attrs.set(key, item?.Value ?? item?.value);
  }
  if (attrs.has('no_trend')) return null;
  const value = attrs.get('trend_metric') ?? attrs.get('realTrendMetric5Minute') ?? code;
  if (value === '') return null;
  if (typeof value !== 'string' || !isQianchuanMetricCode(value) || clean(value) !== value) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

export async function readQianchuanRoi2ProductOverview(page: PageProbe, scope: Scope, clean: Clean, args: ProductOverviewArgs) {
  const { product_id, material_type = 'all', granularity = 'day', anchor_ids = [], metric_codes } = args;
  const { moduleId, type, filters, verifyIdentity } = productDetailFilters(scope, clean, args, material_type === 'all' && anchor_ids.length > 0);
  const requested = metric_codes && new Set(metric_codes);
  if (metric_codes && (requested?.size !== metric_codes.length || metric_codes.some(code => !isQianchuanMetricCode(code) || clean(code) !== code))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const window = await roi2Window(page, scope, args, productWindow);
  const start = Date.parse(window.dates.start_date);
  const days = (Date.parse(window.dates.end_date) - start) / dayMs + 1;
  const compare_start_date = args.compare_start_date ?? isoDay(start - days * dayMs);
  const compare_end_date = args.compare_end_date ?? isoDay(start - dayMs);
  if ((args.compare_start_date === undefined) !== (args.compare_end_date === undefined) ||
      compare_start_date > compare_end_date || compare_end_date >= window.dates.start_date ||
      compare_start_date < isoDay(start - 360 * dayMs) || Date.parse(compare_end_date) - Date.parse(compare_start_date) >= 180 * dayMs) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const flags = await readQianchuanFlags(page, [...productFlags, 'uniPromProductSupportAtlas']);
  if (material_type === 'carousel' && !flags.uniPromProductSupportAtlas) throw new CdpPageError('PERMISSION_DENIED');
  const { dataset, catalog } = await roi2MetricConfig(page, scope, clean, moduleId, overviewSource,
    productParameters(flags, type !== null), 'product', requested);
  const comparison = { RatioStartTime: `${compare_start_date} 00:00:00`, RatioEndTime: `${compare_end_date} 23:59:59` };
  const timeDimension = granularity === 'total' ? null : `stat_time_${granularity}`;
  function verify(context: RecordValue, cells = object(context.Dimensions)) {
    verifyPagedReport(context, dataset, window.wire, {});
    verifyQianchuanReportScope(context, scope, cells);
    verifyIdentity(context, cells);
    if (context.ComparisonParams !== undefined) {
      const echoed = object(context.ComparisonParams);
      if (!echoed || Object.entries(comparison).some(([key, expected]) => echoed[key] !== undefined && echoed[key] !== expected)) {
        throw new CdpPageError('PAGE_CHANGED');
      }
    }
  }
  const trendSources = new Map(catalog.map(metric => [metric.code, timeDimension ? overviewTrendCode(metric, clean) : null]));
  const trendCatalog = catalog.filter(metric => trendSources.get(metric.code));
  const query = {
    DataSetKey: dataset, ...(timeDimension && { Dimensions: [timeDimension] }),
    Filters: { ConditionRelationshipType: 1, Conditions: filters }, ComparisonParams: comparison,
    refer: `ecp,${overviewFrame},${moduleId}`, reqFrom: overviewSource,
  };
  const totalsByCode = new Map<string, unknown>();
  const valuesByTime = new Map<string, Map<string, unknown>>();
  async function readBatch(codes: string[], resultLimit?: number): Promise<void> {
    let result: Awaited<ReturnType<typeof requestStats>>;
    try {
      result = await requestStats(page, scope, window.wire, { ...query, Metrics: codes }, overviewSource, 'product', verify, resultLimit);
    } catch (error) {
      if (!(error instanceof CdpPageError) || error.code !== 'PAGE_RESULT_TOO_LARGE' || resultLimit) throw error;
      if (codes.length === 1) {
        // The longest hourly window can include both the selected code and its trend alias in each row.
        return readBatch(codes, MAX_BOUNDED_RESULT_CHARS);
      }
      const split = Math.ceil(codes.length / 2);
      // Keep both date windows intact so the platform retains the same comparison for every metric.
      await readBatch(codes.slice(0, split));
      await readBatch(codes.slice(split));
      return;
    }
    const { stats, rows, summary } = result;
    if (stats.TotalCount != null) exactPageTotal(stats, rows, 0, Number.MAX_SAFE_INTEGER);
    for (const code of codes) {
      if (summary && Object.hasOwn(summary, code)) totalsByCode.set(code, summary[code]);
    }
    const buckets = new Set<string>();
    for (const raw of rows) {
      const record = object(raw);
      if (!record) throw new CdpPageError('PAGE_READ_FAILED');
      const { row, dimensions: cells, metrics } = unpackRow(timeDimension ? record : { ...record, Dimensions: record.Dimensions ?? {} }, scope);
      verify(row, cells);
      if (granularity === 'total' || !timeDimension) {
        if (Object.hasOwn(cells, 'stat_time_day') || Object.hasOwn(cells, 'stat_time_hour')) throw new CdpPageError('PAGE_CHANGED');
        continue;
      }
      const time = readTimeCell(cells[timeDimension], clean, value => qianchuanTimeBucket(value, granularity));
      if (time < window.wire.StartTime.slice(0, time.length) || time > window.wire.EndTime.slice(0, time.length) || buckets.has(time)) {
        throw new CdpPageError('PAGE_CHANGED');
      }
      buckets.add(time);
      const values = valuesByTime.get(time) ?? new Map<string, unknown>();
      for (const code of codes) {
        const source = trendSources.get(code);
        if (source && Object.hasOwn(metrics, source)) values.set(code, metrics[source]);
      }
      valuesByTime.set(time, values);
    }
  }
  await readBatch(catalog.map(metric => metric.code));
  const points = trendCatalog.length ? [...valuesByTime.keys()].sort().map(time => ({
    time, metrics: readComparisonMetrics(Object.fromEntries(valuesByTime.get(time)!), trendCatalog, clean),
  })) : [];
  const summaryMetrics = readComparisonMetrics(Object.fromEntries(totalsByCode), catalog, clean);
  const totals = summaryMetrics.some(hasComparisonMetricValue) ? summaryMetrics : null;
  const hasResults = totals !== null || points.some(point => point.metrics.some(hasComparisonMetricValue));
  return { ...window.dates, marketing_goal: 'product' as const, product_id, material_type, granularity, anchor_ids,
    compare_start_date, compare_end_date, status: hasResults ? 'results' as const : 'empty' as const, totals, points: hasResults ? points : [] };
}

export const qianchuanProductBreakdownGroups = ['anchor', 'plan', 'material'] as const;
const breakdownTabs = {
  anchor: { code: 'aweme', name: '带货抖音号', dimensions: ['anchor_show_id', 'anchor_name', 'anchor_icon'] },
  plan: { code: 'ad', name: '投放计划', dimensions: ['ad_id', 'ad_name', 'anchor_show_id'] },
  material: { code: 'material', name: '素材信息', dimensions: ['material_id', 'material_name_v2', 'material_create_time_v2', 'material_content_v2'] },
} as const;
type BreakdownGroup = typeof qianchuanProductBreakdownGroups[number];
type ProductBreakdownArgs = ProductDetailArgs & { group_by?: BreakdownGroup; page?: number; page_size?: number;
  sort_field?: string; sort_order?: 'asc' | 'desc' };
type BreakdownBindings = Parameters<typeof verifyReportBindings>[1];
type VerifyBreakdown = (context: RecordValue, cells?: RecordValue, bindings?: BreakdownBindings) => string | null;

function declaredIdentity(row: RecordValue, cells: RecordValue | undefined, fields: readonly string[], accepts: (value: string) => boolean) {
  let id: string | null = null;
  for (const field of fields) {
    const rawCell = cells?.[field];
    const cell = object(rawCell);
    if (rawCell != null && !cell) throw new CdpPageError('IDENTITY_MISMATCH');
    for (const value of [row[field], cell?.Value, cell?.ValueStr]) {
      if (value == null || (typeof value === 'string' && ['', '-', '--'].includes(value.trim()))) continue;
      if (typeof value !== 'string' || !accepts(value) || (id !== null && id !== value)) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      id = value;
    }
  }
  return id;
}

function productReportId(row: RecordValue, cells: RecordValue | undefined, fields: readonly string[], clean: Clean, allowAigc = false) {
  return declaredIdentity(row, cells, fields, value => (qianchuanId.test(value) || (allowAigc && value === '-2')) && clean(value) === value);
}

function verifyProductListIdentity(context: RecordValue, cells: RecordValue | undefined, scope: Scope, fields: readonly string[], clean: Clean) {
  verifyQianchuanReportScope(context, scope, cells);
  verifyReportBindings(context, campaignBinding, cells);
  const id = productReportId(context, cells, fields, clean);
  const extra = object(context.Extra);
  if (!extra) return id;
  const extraCells = object(extra.Dimensions);
  verifyQianchuanReportScope(extra, scope, extraCells);
  verifyReportBindings(extra, campaignBinding, extraCells);
  const extraId = productReportId(extra, extraCells, fields, clean);
  if (id && extraId && id !== extraId) throw new CdpPageError('IDENTITY_MISMATCH');
  return id ?? extraId;
}

type BreakdownAnchorScope = { id: string | null; displayId: string | null };

function mergeBreakdownAnchorScope(parent: BreakdownAnchorScope, child: BreakdownAnchorScope): BreakdownAnchorScope {
  if ((parent.id && child.id && parent.id !== child.id) || (parent.displayId && child.displayId && parent.displayId !== child.displayId)) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
  return { id: parent.id ?? child.id, displayId: parent.displayId ?? child.displayId };
}

function breakdownAnchorScope(row: RecordValue, cells: RecordValue, group: BreakdownGroup, includePlanAnchor: boolean): BreakdownAnchorScope {
  if (group !== 'anchor' && !includePlanAnchor) return { id: null, displayId: null };
  const read = (context: RecordValue, dimensions?: RecordValue) => ({
    id: declaredIdentity(context, dimensions, anchorIdFields, value => qianchuanId.test(value)),
    displayId: declaredIdentity(context, dimensions, anchorDisplayFields, value => value.length <= 240),
  });
  const current = read(row, cells);
  const extra = object(row.Extra);
  return extra ? mergeBreakdownAnchorScope(current, read(extra, object(extra.Dimensions))) : current;
}

function breakdownIdentity(group: BreakdownGroup, materialType: NonNullable<ProductDetailArgs['material_type']>, anchor: BreakdownAnchorScope,
  cells: RecordValue, clean: Clean) {
  const display = (key: string) => reportDisplay(roi2DimensionsText(cells, key, clean));
  const displayId = text(anchor.displayId, clean);
  const bindings: [string, string][] = [];

  if (group === 'anchor') {
    return { bindings, materialIdentity: null,
      fields: { kind: group, display_id: displayId, anchor_id: text(anchor.id, clean), name: display('anchor_name'),
        avatar_url: qianchuanDimensionImage(cells, 'anchor_icon', clean) } };
  }
  if (group === 'plan') {
    const id = dimensionId(cells, 'ad_id', clean);
    bindings.push(['ad_id', id]);
    return { bindings, materialIdentity: null,
      fields: { kind: group, plan_id: id, name: display('ad_name'), anchor_display_id: displayId } };
  }
  const id = productReportId({}, cells, materialIdFields, clean, true);
  if (!id) throw new CdpPageError('PAGE_READ_FAILED');
  const dynamic = id === '-2';
  const content = object(embeddedQianchuanJson(cells, 'material_content_v2'));
  const carousel = content?.agg_image_info;
  const firstCarousel = Array.isArray(carousel) ? object(carousel[0])?.image_url : object(carousel)?.image_url;
  const carouselPreview = materialType === 'carousel' && Array.isArray(carousel)
    ? carousel.map(image => object(image)?.image_url).find(image => typeof image === 'string' && image.length) : firstCarousel;
  const defaultPreview = object(content?.video_info)?.video_cover_image ?? object(content?.image_info)?.image_url ?? firstCarousel ??
    content?.image_url ?? content?.image ?? content?.poster ?? content?.video_cover ?? content?.url;
  const name = display('material_name_v2');
  const created_at_text = display('material_create_time_v2');
  const preview_url = publicThumbnail(text(materialType === 'carousel' ? carouselPreview ?? defaultPreview : defaultPreview, clean, 2_048), clean);
  const fields = dynamic ? { kind: 'aigc_dynamic' as const, material_id: null, name, created_at_text, preview_url } :
    { kind: group, material_id: id, name, created_at_text, preview_url };
  return { bindings, materialIdentity: id, fields };
}

export async function readQianchuanRoi2ProductBreakdown(page: PageProbe, scope: Scope, clean: Clean, args: ProductBreakdownArgs) {
  const { product_id, material_type = 'all', granularity = 'day', anchor_ids = [] } = args;
  const group_by = args.group_by ?? (material_type === 'image' ? 'plan' : 'anchor');
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 20;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize) || (args.sort_order && !args.sort_field) ||
      (args.sort_field && (!isQianchuanMetricCode(args.sort_field) || clean(args.sort_field) !== args.sort_field)) ||
      (material_type === 'all' && group_by === 'material') || (material_type === 'image' && group_by === 'anchor')) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const tab = breakdownTabs[group_by];
  const includePlanAnchor = group_by === 'plan' && (material_type === 'video' || material_type === 'carousel');
  const excludeProductCard = material_type === 'all' && (group_by === 'anchor' || (group_by === 'plan' && anchor_ids.length > 0));
  const { moduleId, filters, verifyIdentity } = productDetailFilters(scope, clean, args, excludeProductCard);
  const window = await roi2Window(page, scope, args, productWindow);
  const flags = await readQianchuanFlags(page, [...productFlags, 'uniPromProductSupportAtlas']);
  if (material_type === 'carousel' && !flags.uniPromProductSupportAtlas) throw new CdpPageError('PERMISSION_DENIED');
  const configParams = { ...productParameters(flags, true), tab: [tab.code] };
  const configuration = await roi2MetricConfig(page, scope, clean, moduleId, breakdownSource, configParams, 'product', 'all');
  const { dataset } = configuration;
  const catalog = configuration.catalog.filter(metric => metric.definitionType === 1);
  if (!catalog.length) throw new CdpPageError('PERMISSION_DENIED');
  const allowedSort = (name: string) => (group_by === 'material' && name === 'material_create_time_v2') ||
    catalog.some(metric => metric.code === name && metric.sortable);
  if (args.sort_field && !allowedSort(args.sort_field)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const sort_field = args.sort_field ?? (catalog.some(metric => metric.code === costMetric) ? costMetric : null);
  const sort_order = sort_field ? args.sort_order ?? 'desc' : null;
  const drill = granularity === 'total' ? [] : granularity === 'day' ? [['stat_time_day']] : [['stat_time_day'], ['range_stat_time_hour']];
  const extra = { product_id, product_name: '', tab_name: tab.name };
  const query = {
    DataSetKey: dataset, Metrics: catalog.map(metric => metric.code),
    Dimensions: group_by === 'plan' && !includePlanAnchor ? tab.dimensions.filter(key => key !== 'anchor_show_id') : tab.dimensions,
    ...(drill.length > 0 && { DrillDimensions: drill }),
    Filters: { ConditionRelationshipType: 1, Conditions: granularity === 'hour' ? [...filters, condition('fill_stat_time', 'off')] : filters },
    ...(sort_field && { OrderBy: [{ Field: sort_field, Type: sort_order === 'asc' ? 1 : 2 }] }),
    Extra: extra, refer: `ecp,${module},${moduleId}`, reqFrom: breakdownSource,
  };
  const metricsFor = (values: RecordValue) => readMetrics(values, catalog, clean)
    .map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) }));
  const seen = new Set<string>();
  async function readPage(start: number, limit: number, resultLimit?: number): Promise<{
    total_count: number; rows: (ReturnType<typeof unpackRow> & { verify: VerifyBreakdown })[];
    summary: ReturnType<typeof metricsFor> | null;
  }> {
    const pagination = { Offset: String(start), Limit: String(limit) };
    const verify: VerifyBreakdown = (context, cells = object(context.Dimensions), bindings = []) => {
      verifyPagedReport(context, dataset, window.wire, pagination);
      verifyQianchuanReportScope(context, scope, cells);
      verifyIdentity(context, cells);
      verifyReportBindings(context, bindings, cells);
      const material = productReportId(context, cells, materialIdFields, clean, true);
      if (context.DrillDimensions !== undefined && JSON.stringify(context.DrillDimensions) !== JSON.stringify(drill)) {
        throw new CdpPageError('PAGE_CHANGED');
      }
      if (context.Extra !== undefined) {
        const echoed = object(context.Extra);
        if (!echoed || (echoed.tab_name !== undefined && echoed.tab_name !== tab.name)) throw new CdpPageError('PAGE_CHANGED');
        const extraCells = object(echoed.Dimensions);
        verifyQianchuanReportScope(echoed, scope, extraCells);
        verifyIdentity(echoed, extraCells);
        verifyReportBindings(echoed, bindings, extraCells);
        const extraMaterial = productReportId(echoed, extraCells, materialIdFields, clean, true);
        if (material && extraMaterial && material !== extraMaterial) throw new CdpPageError('IDENTITY_MISMATCH');
        return material ?? extraMaterial;
      }
      return material;
    };
    let pageMaterial: string | null = null;
    function verifyPage(context: RecordValue) {
      const material = verify(context);
      if (pageMaterial && material && material !== pageMaterial) throw new CdpPageError('IDENTITY_MISMATCH');
      pageMaterial ??= material;
    }
    let result: Awaited<ReturnType<typeof requestStats>>;
    try {
      result = await requestStats(page, scope, window.wire, { ...query, PageParams: pagination }, breakdownSource, 'product', verifyPage, resultLimit);
    } catch (error) {
      if (!(error instanceof CdpPageError) || error.code !== 'PAGE_RESULT_TOO_LARGE' || resultLimit) throw error;
      if (limit === 1) return readPage(start, limit, MAX_BOUNDED_RESULT_CHARS);
      const middle = Math.ceil(limit / 2);
      const first = await readPage(start, middle);
      if (first.total_count <= start + middle) return first;
      const second = await readPage(start + middle, limit - middle);
      if (first.total_count !== second.total_count || (first.summary && second.summary && JSON.stringify(first.summary) !== JSON.stringify(second.summary))) {
        throw new CdpPageError('PAGE_CHANGED');
      }
      return { total_count: first.total_count, rows: [...first.rows, ...second.rows], summary: first.summary ?? second.summary };
    }
    const total_count = exactPageTotal(result.stats, result.rows, start, limit);
    const verifyRow: VerifyBreakdown = (context, cells, bindings) => {
      const material = verify(context, cells, bindings);
      if (group_by === 'material' && pageMaterial && material && material !== pageMaterial) throw new CdpPageError('IDENTITY_MISMATCH');
      return material;
    };
    const rows = result.rows.map(raw => ({ ...unpackRow(raw, scope), verify: verifyRow }));
    const summaryMetrics = result.summary ? metricsFor(result.summary) : [];
    return { total_count, rows, summary: summaryMetrics.some(metric => metric.value !== null || metric.value_text !== null) ? summaryMetrics : null };
  }

  const { total_count, rows, summary } = await readPage(offset, pageSize);
  const records = rows.map(({ row, dimensions, metrics, verify }) => {
    let anchor = breakdownAnchorScope(row, dimensions, group_by, includePlanAnchor);
    const { bindings, materialIdentity, fields } = breakdownIdentity(group_by, material_type, anchor, dimensions, clean);
    const rootMaterial = verify(row, dimensions, bindings);
    const scopedMaterial = materialIdentity ?? rootMaterial;
    const childRows = entries(row.Rows);
    if ((granularity === 'total' && childRows.length) || Object.hasOwn(dimensions, 'stat_time_day') ||
        Object.hasOwn(dimensions, 'range_stat_time_hour')) throw new CdpPageError('PAGE_CHANGED');
    const dateFor = (value: string | null) => qianchuanCalendarTime(value, false) ?? qianchuanTimeBucket(value, 'day');
    const daysSeen = new Set<string>();
    function readChild(raw: unknown) {
      const child = unpackRow(raw, scope);
      const childMaterial = verify(child.row, child.dimensions, bindings);
      if (scopedMaterial && childMaterial && scopedMaterial !== childMaterial) {
        throw new CdpPageError('IDENTITY_MISMATCH');
      }
      anchor = mergeBreakdownAnchorScope(anchor, breakdownAnchorScope(child.row, child.dimensions, group_by, includePlanAnchor));
      return child;
    }
    const days = childRows.map(raw => {
      const day = readChild(raw);
      const date = readTimeCell(day.dimensions.stat_time_day, clean, dateFor);
      if (date < window.dates.start_date || date > window.dates.end_date || daysSeen.has(date) ||
          Object.hasOwn(day.dimensions, 'range_stat_time_hour')) throw new CdpPageError('PAGE_CHANGED');
      daysSeen.add(date);
      const hourRows = entries(day.row.Rows);
      if (granularity !== 'hour' && hourRows.length) throw new CdpPageError('PAGE_CHANGED');
      const hoursSeen = new Set<string>();
      const hours = hourRows.map(value => {
        const hour = readChild(value);
        const time = readTimeCell(hour.dimensions.range_stat_time_hour, clean,
          value => qianchuanDetailHour(value, date) ?? qianchuanTimeBucket(value, 'hour'));
        if (time.slice(0, 10) !== date || time > window.wire.EndTime.slice(0, 16) || hoursSeen.has(time) || entries(hour.row.Rows).length ||
            (Object.hasOwn(hour.dimensions, 'stat_time_day') && readTimeCell(hour.dimensions.stat_time_day, clean, dateFor) !== date)) {
          throw new CdpPageError('PAGE_CHANGED');
        }
        hoursSeen.add(time);
        return { time, time_text: reportDisplay(roi2DimensionsText(hour.dimensions, 'range_stat_time_hour', clean)),
          metrics: metricsFor(hour.metrics) };
      });
      return { date, metrics: metricsFor(day.metrics), hours };
    });
    const key = fields.kind === 'plan' ? JSON.stringify([fields.plan_id, anchor.displayId]) : fields.kind === 'anchor' ?
      (anchor.displayId || anchor.id ? JSON.stringify([anchor.displayId, anchor.id]) : null) : fields.material_id;
    if (key !== null) {
      if (seen.has(key)) throw new CdpPageError('PAGE_CHANGED');
      seen.add(key);
    }
    return { ...fields, metrics: metricsFor(metrics), days };
  });
  return { ...window.dates, marketing_goal: 'product' as const, product_id, material_type, granularity, anchor_ids, group_by,
    page: currentPage, page_size: pageSize, total_count, has_more: offset + pageSize < total_count, sort_field, sort_order,
    status: records.length ? 'results' as const : 'empty' as const, summary_metrics: summary, records };
}

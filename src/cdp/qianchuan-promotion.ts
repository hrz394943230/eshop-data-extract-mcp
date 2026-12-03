import { CdpPageError } from './page-errors.js';
import type { PageProbe } from './page-session.js';
import {
  condition, dimensionId, entries, hasComparisonMetricValue, metricConfiguration, object, readComparisonMetrics,
  qianchuanCalendarTime, qianchuanDetailHour as detailHour,
  readMetrics, readTimeCell, reportDisplay, request, requestStats, roi2DimensionsText, rowCount, scopedData, unpackRow,
} from './qianchuan-material.js';
import type { Clean, RecordValue, Scope } from './qianchuan-material.js';

const pagePath = '/dataV3/overall-promotion';
const frame = '7578525015927177262';
const planModule = '7620286132042874906';
const planRefer = 'ecp,7340216120470716425,7309827575411458086';
const effectModules = { product: '7580269471328272430', live: '7580267836992536614' } as const;
const planEffectModules = { account: '7580267836992552998', anchor: '7581454977944535066', product: '7612946473113616434' } as const;
export const promotionPeriods = ['today', 'yesterday', 'last_7_days', 'last_30_days'] as const;
export const promotionGranularities = ['total', 'day', 'hour'] as const;
export const promotionPartitions = ['overall', 'roi2', 'all'] as const;
type Goal = keyof typeof effectModules;
type Partition = typeof promotionPartitions[number];
type Granularity = typeof promotionGranularities[number];
type Dates = { period?: typeof promotionPeriods[number]; start_date?: string; end_date?: string };
type EffectArgs = Dates & { marketing_goal: Goal; data_scope?: Partition; granularity?: Granularity };
type PlanArgs = Dates & { keyword?: string; page?: number; page_size?: number; product_id?: string; anchor_id?: string };
type PlanEffectArgs = PlanArgs & {
  data_scope?: Partition; granularity?: Granularity; sort_metric?: string; sort_order?: 'asc' | 'desc';
};
const dayMs = 86_400_000;
const timezone = 'Asia/Shanghai' as const;
const isoDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);

/** V2 calendar dimensions carry epoch milliseconds in Value and a date label in ValueStr. */
export function promotionBucketTime(value: string | null, hourly: boolean) {
  const calendar = qianchuanCalendarTime(value, hourly);
  if (calendar || !/^\d{13}$/.test(value ?? '')) return calendar;
  const date = new Date(Number(value) + 8 * 3_600_000);
  if (!Number.isFinite(date.getTime()) || date.getUTCMinutes() || date.getUTCSeconds() || date.getUTCMilliseconds() || (!hourly && date.getUTCHours())) return null;
  return hourly ? date.toISOString().slice(0, 16).replace('T', ' ') : isoDay(date.getTime());
}

function promotionWindow(args: Dates) {
  const now = Date.now() + 8 * 3_600_000;
  const today = isoDay(now);
  const period = args.period ?? 'last_7_days';
  const last = now - (period === 'yesterday' ? dayMs : 0);
  const length = period === 'last_7_days' ? 7 : period === 'last_30_days' ? 30 : 1;
  const start_date = args.start_date ?? isoDay(last - (length - 1) * dayMs);
  const end_date = args.end_date ?? isoDay(last);
  const days = (Date.parse(end_date) - Date.parse(start_date)) / dayMs + 1;
  if (end_date > today) throw new CdpPageError('DATE_IN_FUTURE');
  if (!Number.isInteger(days) || days < 1 || days > 180 || start_date < isoDay(now - 180 * dayMs)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const compare_start_date = isoDay(Date.parse(start_date) - days * dayMs);
  const compare_end_date = isoDay(Date.parse(end_date) - days * dayMs);
  return { start_date, end_date, compare_start_date, compare_end_date, days,
    wire: { StartTime: `${start_date} 00:00:00`, EndTime: `${end_date} 23:59:59` },
    comparison: { RatioStartTime: `${compare_start_date} 00:00:00`, RatioEndTime: `${compare_end_date} 23:59:59` },
  };
}

const promotionFlags = ['inSmartInstallmentWhiteList', 'isHitLiveCofundedAdWhiteList', 'hitCommissionFreeUpgrade',
  'inOverallMarketingWhiteList', 'inStarOrAllianceWhiteList', 'inFrozenStarOrAllianceWhiteList', 'inFrozenStarWhiteList',
  'Hit24PurPayROI', 'overall_partition', 'overallAssistKey51', 'inSmartShippingInsuranceWhiteList', 'chengfang_data_revamp',
  'overall_partition_dea', 'inGoodsPaymentQcpx'];

async function readPromotionFlags(page: PageProbe) {
  const flags = object(await page.evaluate(`(() => {
    const source = window.whiteList;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
    return Object.fromEntries(${JSON.stringify(promotionFlags)}.map(key => [key, Object.hasOwn(source, key) && source[key] === true]));
  })()`, 'main'));
  if (!flags) throw new CdpPageError('PAGE_UNSUPPORTED');
  return flags;
}

function effectFilterParams(flags: RecordValue, goal: Goal, partition: Partition, detail = false) {
  const product = goal === 'product';
  const upgraded = flags.hitCommissionFreeUpgrade || flags.Hit24PurPayROI;
  const overall = flags.inOverallMarketingWhiteList;
  const alliance = flags.inStarOrAllianceWhiteList;
  const frozenAlliance = flags.inFrozenStarOrAllianceWhiteList;
  const params: Record<string, string[]> = {
    live_cofunded_metrics_enabled: [flags.isHitLiveCofundedAdWhiteList ? '1' : '0'],
    is_live_scene: [product ? '0' : '1'],
  };
  if (flags.inSmartInstallmentWhiteList) params.smart_installment = ['1'];
  if (!overall && (product ? !frozenAlliance : !flags.inFrozenStarWhiteList)) {
    params.not_in_whitelist = ['talent_roi_and_overall'];
    params.include_talent_roi = ['0'];
  }
  if (product && (overall ? alliance : frozenAlliance)) {
    params[upgraded ? 'free_policy_upgrade_whitelist_text' : 'whitelist_text'] = ['shop_estimated_comission_cost'];
  }
  if (overall && !alliance) {
    params.not_in_whitelist = ['talent_roi'];
    params[upgraded ? 'free_policy_upgrade_include_talent_roi_metric_desc_for_mar_goal' : 'include_talent_roi_metric_desc_for_mar_goal'] = ['2'];
  }
  if (upgraded) params.free_policy_upgrade_common = ['1'];
  if (flags.Hit24PurPayROI) params.net_settlement_24h = ['true'];
  if (flags.hitCommissionFreeUpgrade || partition !== 'roi2') params.metric_platform_service_fee = ['1'];
  if (flags.overall_partition) params.data_with_partition = [partition === 'all' ? 'total' : partition];
  if (flags.overallAssistKey51 && partition !== 'all') params.ea_filter = ['1'];
  if (flags.inSmartShippingInsuranceWhiteList && (detail || !flags.chengfang_data_revamp) && partition === 'overall') {
    params.smart_free_shopping_insurance = ['1'];
  }
  return params;
}

const promotionSources = { effect: 'overview_effect', plan: 'filter_plan', detail: 'table_detail-ad' } as const;
type PromotionKind = keyof typeof promotionSources;
async function promotionSource(page: PageProbe, kind: PromotionKind, module: string, dataset?: string) {
  const path = await page.evaluate('location.pathname');
  if (path === '/dataV2/overall-promotion' || path === '/dataV2/overall-promotion/') {
    if (kind === 'plan') return 'overall-product-ad-plans';
    return dataset ? kind === 'effect' ? 'overall-effect-data' : 'overall-detail-table' : undefined;
  }
  if (path !== pagePath && path !== pagePath + '/') throw new CdpPageError('PAGE_UNSUPPORTED');
  const prefix = promotionSources[kind];
  return `${prefix}_${module}_${dataset ? `data_${dataset}` : 'config'}_${pagePath}`;
}

async function promotionConfig(page: PageProbe, scope: Scope, clean: Clean, kind: PromotionKind, module: string,
  params: Record<string, string[]>) {
  const source = await promotionSource(page, kind, module);
  const response = await request(page, 'config', scope.advertiserId, { ModuleId: module, FilterParams: params },
    source ? { reqFrom: source } : {}, 'promotion');
  const data = scopedData(response, scope);
  const { candidates, dataset } = metricConfiguration(data, { module }, clean,
    { selectedOnly: kind !== 'plan', useFrozen: true, authoritative: true });
  if (typeof dataset !== 'string' || !/^[A-Za-z0-9_.-]{1,120}$/.test(dataset) || clean(dataset) !== dataset) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  return { dataset, catalog: candidates.filter(item => !item.dimension) };
}

function scalarText(value: unknown) {
  return typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value)) ? String(value) : undefined;
}

function verifyPromotion(context: RecordValue, dataset: string, bindings: ReadonlyArray<readonly [string, string]>,
  dimensions?: RecordValue) {
  if (context.DataSetKey !== undefined && context.DataSetKey !== dataset) throw new CdpPageError('PAGE_CHANGED');
  for (const [field, value] of bindings) {
    if (context[field] !== undefined && scalarText(context[field]) !== value) throw new CdpPageError('IDENTITY_MISMATCH');
    if (!dimensions || !Object.hasOwn(dimensions, field)) continue;
    const cell = object(dimensions[field]);
    const provided = [cell?.Value, cell?.ValueStr].filter(part => part != null);
    if (!provided.length || provided.some(part => scalarText(part) !== value)) throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

function verifyPromotionWindow(context: RecordValue, dates: ReturnType<typeof promotionWindow>,
  extra: 'ComparisonParams' | 'PageParams', expected: Record<string, string>) {
  for (const [key, value] of Object.entries(dates.wire)) {
    if (context[key] !== undefined && context[key] !== value) throw new CdpPageError('PAGE_CHANGED');
  }
  if (context[extra] === undefined) return;
  const echoed = object(context[extra]);
  if (!echoed || Object.entries(expected).some(([key, value]) => echoed[key] !== undefined && echoed[key] !== value)) {
    throw new CdpPageError('PAGE_CHANGED');
  }
}

function verifyPartition(context: RecordValue, dimensions: RecordValue | undefined, dataScope: Partition) {
  if (dataScope !== 'all') return;
  const partition = object(dimensions?.is_overall_roi);
  if ([context.is_overall_roi, partition?.Value, partition?.ValueStr].some(value => ['0', '1'].includes(scalarText(value) ?? ''))) {
    throw new CdpPageError('IDENTITY_MISMATCH');
  }
}

function promotionPartition(flags: RecordValue, requested?: Partition) {
  if (!flags.overall_partition && requested && requested !== 'all') throw new CdpPageError('PERMISSION_DENIED');
  const period = flags.overall_partition ? requested ?? 'overall' : 'overall';
  return { period, dataScope: flags.overall_partition ? period : 'all' as const };
}

export async function readQianchuanPromotionEffect(page: PageProbe, scope: Scope, clean: Clean, args: EffectArgs) {
  const { marketing_goal } = args;
  const granularity = args.granularity ?? 'day';
  const dates = promotionWindow(args);
  if (granularity === 'hour' && dates.days > 7) throw new CdpPageError('REPORT_FILTER_INVALID');
  const flags = await readPromotionFlags(page);
  const { period, dataScope: data_scope } = promotionPartition(flags, args.data_scope);
  const module = effectModules[marketing_goal];
  const { dataset, catalog } = await promotionConfig(page, scope, clean, 'effect', module, effectFilterParams(flags, marketing_goal, period));
  if (!catalog.length) throw new CdpPageError('PERMISSION_DENIED');
  const goal = marketing_goal === 'product' ? '1' : '2';
  const timeDimension = granularity === 'hour' ? 'stat_time_hour' : 'stat_time_day';
  const bindings = [['marketing_goal', goal], ['marketingGoal', goal], ['adlab_mode_fork', '1'], ['adlab_scene_fork', '1'],
    ...(data_scope === 'all' ? [] : [['is_overall_roi', data_scope === 'overall' ? '1' : '0']] as const),
  ] as const;
  function verifyEffectScope(context: RecordValue, dimensions?: RecordValue) {
    verifyPromotion(context, dataset, bindings, dimensions);
    verifyPromotionWindow(context, dates, 'ComparisonParams', dates.comparison);
    verifyPartition(context, dimensions, data_scope);
  }
  const { rows, summary } = await requestStats(page, scope, dates.wire, {
    DataSetKey: dataset, Metrics: catalog.map(item => item.code), Dimensions: [timeDimension],
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('adlab_mode_fork', '1'), condition('adlab_scene_fork', '1'), condition('fill_stat_time', 'on'),
      condition('marketing_goal', goal), ...(data_scope === 'all' ? [] : [condition('is_overall_roi', data_scope === 'overall' ? '1' : '0')]),
    ] }, ComparisonParams: dates.comparison, refer: `ecp,${frame},${module}`,
  }, await promotionSource(page, 'effect', module, dataset), 'promotion', verifyEffectScope);
  const buckets = new Set<string>();
  const points = rows.flatMap(raw => {
    const { row, dimensions, metrics } = unpackRow(raw, scope);
    verifyEffectScope(row, dimensions);
    const time = readTimeCell(dimensions[timeDimension], clean, value => promotionBucketTime(value, granularity === 'hour'));
    const date = time.slice(0, 10);
    if (date < dates.start_date || date > dates.end_date || buckets.has(time)) throw new CdpPageError('PAGE_CHANGED');
    buckets.add(time);
    return granularity === 'total' ? [] : [{ time, metrics: readComparisonMetrics(metrics, catalog, clean) }];
  });
  const summaryMetrics = summary ? readComparisonMetrics(summary, catalog, clean) : [];
  const totals = summaryMetrics.some(hasComparisonMetricValue) ? summaryMetrics : null;
  const hasResults = totals !== null || points.some(point => point.metrics.some(hasComparisonMetricValue));
  return { marketing_goal, data_scope, granularity, start_date: dates.start_date, end_date: dates.end_date,
    compare_start_date: dates.compare_start_date, compare_end_date: dates.compare_end_date, timezone,
    status: hasResults ? 'results' as const : 'empty' as const, totals, points: hasResults ? points : [] };
}

export async function readQianchuanPromotionPlans(page: PageProbe, scope: Scope, clean: Clean, args: PlanArgs) {
  const dates = promotionWindow(args);
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if (!Number.isSafeInteger(offset + pageSize) || [args.product_id, args.anchor_id].some(id => id && clean(id) !== id)) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  const { dataset, catalog } = await promotionConfig(page, scope, clean, 'plan', planModule, {});
  const metric = catalog.find(item => entries(item.attributes).some(attr => object(attr)?.Key === 'default_sort')) ?? catalog[0];
  if (!metric) throw new CdpPageError('PERMISSION_DENIED');
  const bindings = [['marketing_goal', '1'], ['marketingGoal', '1'], ['adlab_mode_fork', '1'], ['adlab_scene_fork', '1'], ['ecp_app_id', '1'],
    ...(args.product_id ? [['qianchuan_product_id', args.product_id]] as const : []),
    ...(args.anchor_id ? [['anchor_id', args.anchor_id]] as const : []),
  ] as const;
  const pagination = { Offset: String(offset), Limit: String(pageSize) };
  function verifyPlanScope(context: RecordValue, dimensions?: RecordValue) {
    verifyPromotion(context, dataset, bindings, dimensions);
    verifyPromotionWindow(context, dates, 'PageParams', pagination);
  }
  const { rows, stats } = await requestStats(page, scope, dates.wire, {
    DataSetKey: dataset, Metrics: [metric.code], Dimensions: ['ad_name', 'ad_id'],
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('marketing_goal', '1'), condition('adlab_mode_fork', '1'), condition('adlab_scene_fork', '1'),
      ...(args.keyword ? [condition('ad_name', args.keyword)] : []),
      ...(args.anchor_id ? [condition('anchor_id', args.anchor_id)] : []),
      ...(args.product_id ? [condition('qianchuan_product_id', args.product_id)] : []), condition('ecp_app_id', '1'),
    ] }, OrderBy: [{ Field: metric.code, Type: 2 }], PageParams: pagination, refer: planRefer,
  }, await promotionSource(page, 'plan', planModule, dataset), 'promotion', verifyPlanScope);
  const total = stats.TotalCount == null && rows.length === 0 ? 0 : rowCount(stats.TotalCount);
  if (total === null || rows.length !== Math.min(pageSize, Math.max(0, total - offset))) throw new CdpPageError('PAGE_READ_FAILED');
  const planIds = new Set<string>();
  const plans = rows.map(raw => {
    const { row, dimensions, metrics } = unpackRow(raw, scope);
    verifyPlanScope(row, dimensions);
    const plan_id = dimensionId(dimensions, 'ad_id', clean);
    if (row.ad_id !== undefined && scalarText(row.ad_id) !== plan_id) throw new CdpPageError('IDENTITY_MISMATCH');
    if (planIds.has(plan_id)) throw new CdpPageError('PAGE_CHANGED');
    planIds.add(plan_id);
    const [value] = readMetrics(metrics, [metric], clean);
    return { plan_id, name: reportDisplay(roi2DimensionsText(dimensions, 'ad_name', clean)),
      metric: { ...value, value_text: reportDisplay(value.value_text) } };
  });
  return { marketing_goal: 'product' as const, start_date: dates.start_date, end_date: dates.end_date, timezone,
    page: currentPage, page_size: pageSize, total_count: total, has_more: offset + pageSize < total, sort_metric: metric.code,
    status: plans.length ? 'results' as const : 'empty' as const, plans };
}

function detailMetrics(values: RecordValue, catalog: Parameters<typeof readMetrics>[1], clean: Clean) {
  return readMetrics(values, catalog, clean).map(metric => ({ ...metric, value_text: reportDisplay(metric.value_text) }));
}

export async function readQianchuanPromotionPlanEffects(page: PageProbe, scope: Scope, clean: Clean, args: PlanEffectArgs) {
  const dates = promotionWindow(args);
  const granularity = args.granularity ?? 'total';
  const currentPage = args.page ?? 1;
  const pageSize = args.page_size ?? 10;
  const offset = (currentPage - 1) * pageSize;
  if ((granularity === 'hour' && dates.days > 7) || !Number.isSafeInteger(offset + pageSize) ||
      [args.product_id, args.anchor_id, args.sort_metric].some(value => value && clean(value) !== value) ||
      (args.sort_order && !args.sort_metric)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const flags = await readPromotionFlags(page);
  const { period, dataScope: data_scope } = promotionPartition(flags, args.data_scope);
  const module = args.product_id ? planEffectModules.product : args.anchor_id ? planEffectModules.anchor : planEffectModules.account;
  const params = effectFilterParams(flags, 'product', period, true);
  params.material_type = ['video'];
  if (args.product_id || period !== 'all') params.interaction_metric_support = ['not_support'];
  if (flags.inGoodsPaymentQcpx) {
    params.qcpx_smart_coupon_spe = ['1'];
    if (period !== 'roi2') {
      params.qcpx_smart_coupon_shop = ['1'];
      params.qcpx_smart_coupon_desc = ['1'];
    }
  }
  const { dataset, catalog } = await promotionConfig(page, scope, clean, 'detail', module, params);
  if (!catalog.length) throw new CdpPageError('PERMISSION_DENIED');
  const sort_metric = args.sort_metric ?? null;
  if (sort_metric && !catalog.some(metric => metric.code === sort_metric && metric.sortable)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const sort_order = sort_metric ? args.sort_order ?? 'desc' : null;
  const bindings = [['marketing_goal', '1'], ['marketingGoal', '1'], ['adlab_mode_fork', '1'], ['adlab_scene_fork', '1'],
    ...(args.product_id ? [['qianchuan_product_id', args.product_id]] as const : []),
    ...(args.anchor_id ? [['anchor_id', args.anchor_id], ['is_product_card_fork', '0']] as const : []),
    ...(data_scope === 'all' ? [] : [['is_overall_roi', data_scope === 'overall' ? '1' : '0']] as const),
  ] as const;
  const pagination = { Offset: String(offset), Limit: String(pageSize) };
  const drill = granularity === 'total' ? [] : granularity === 'day' ? [['stat_time_day']] : [['stat_time_day'], ['range_stat_time_hour']];
  function verifyDetailScope(context: RecordValue, dimensions?: RecordValue) {
    verifyPromotion(context, dataset, bindings, dimensions);
    verifyPromotionWindow(context, dates, 'PageParams', pagination);
    verifyPartition(context, dimensions, data_scope);
    if (context.DrillDimensions !== undefined && JSON.stringify(context.DrillDimensions) !== JSON.stringify(drill)) {
      throw new CdpPageError('PAGE_CHANGED');
    }
  }
  const kindDimension = flags.overall_partition && flags.overall_partition_dea ? ['dynamic_external_action'] : [];
  const { rows, stats, summary } = await requestStats(page, scope, dates.wire, {
    DataSetKey: dataset, Metrics: catalog.map(metric => metric.code), Dimensions: ['ad_id', 'ad_name', ...kindDimension],
    DrillDimensions: drill,
    Filters: { ConditionRelationshipType: 1, Conditions: [condition('advertiser_id', scope.advertiserId),
      condition('adlab_mode_fork', '1'), condition('adlab_scene_fork', '1'), condition('fill_stat_time', 'off'),
      ...(args.anchor_id ? [condition('is_product_card_fork', '0')] : []),
      condition('ignore_zero_dimension', 'on'), condition('ignore_all_metric_are_zero', 'on'), condition('marketing_goal', '1'),
      ...(data_scope === 'all' ? [] : [condition('is_overall_roi', data_scope === 'overall' ? '1' : '0')]),
      ...(args.anchor_id ? [condition('anchor_id', args.anchor_id)] : []),
      ...(args.product_id ? [condition('qianchuan_product_id', args.product_id)] : []),
      ...(args.keyword ? [condition('ad_name', args.keyword)] : []),
    ] }, ...(sort_metric && { OrderBy: [{ Field: sort_metric, Type: sort_order === 'asc' ? 1 : 2 }] }),
    PageParams: pagination, refer: `ecp,${frame},${module}`,
  }, await promotionSource(page, 'detail', module, dataset), 'promotion', verifyDetailScope);
  const total_count = stats.TotalCount == null && rows.length === 0 ? 0 : rowCount(stats.TotalCount);
  if (total_count === null || rows.length !== Math.min(pageSize, Math.max(0, total_count - offset))) {
    throw new CdpPageError('PAGE_READ_FAILED');
  }
  const planIds = new Set<string>();
  const plans = rows.map(raw => {
    const { row, dimensions, metrics } = unpackRow(raw, scope);
    verifyDetailScope(row, dimensions);
    const plan_id = dimensionId(dimensions, 'ad_id', clean);
    if (row.ad_id !== undefined && scalarText(row.ad_id) !== plan_id) throw new CdpPageError('IDENTITY_MISMATCH');
    if (planIds.has(plan_id)) throw new CdpPageError('PAGE_CHANGED');
    planIds.add(plan_id);
    const childRows = entries(row.Rows);
    if (granularity === 'total' && childRows.length) throw new CdpPageError('PAGE_CHANGED');
    const daysSeen = new Set<string>();
    const verifyChild = (child: ReturnType<typeof unpackRow>) => {
      verifyDetailScope(child.row, child.dimensions);
      verifyPromotion(child.row, dataset, [['ad_id', plan_id]], child.dimensions);
    };
    const days = childRows.map(dayRow => {
      const day = unpackRow(dayRow, scope);
      verifyChild(day);
      const date = readTimeCell(day.dimensions.stat_time_day, clean, value => promotionBucketTime(value, false));
      if (date < dates.start_date || date > dates.end_date || daysSeen.has(date)) throw new CdpPageError('PAGE_CHANGED');
      daysSeen.add(date);
      const hourRows = entries(day.row.Rows);
      if (granularity !== 'hour' && hourRows.length) throw new CdpPageError('PAGE_CHANGED');
      const hoursSeen = new Set<string>();
      const hours = hourRows.map(rawHour => {
        const hour = unpackRow(rawHour, scope);
        verifyChild(hour);
        const time = readTimeCell(hour.dimensions.range_stat_time_hour, clean, value => detailHour(value, date));
        if (time.slice(0, 10) !== date || hoursSeen.has(time) || entries(hour.row.Rows).length) throw new CdpPageError('PAGE_CHANGED');
        if (Object.hasOwn(hour.dimensions, 'stat_time_day') &&
            readTimeCell(hour.dimensions.stat_time_day, clean, value => promotionBucketTime(value, false)) !== date) {
          throw new CdpPageError('PAGE_CHANGED');
        }
        hoursSeen.add(time);
        return { time, time_text: roi2DimensionsText(hour.dimensions, 'range_stat_time_hour', clean),
          metrics: detailMetrics(hour.metrics, catalog, clean) };
      });
      return { date, metrics: detailMetrics(day.metrics, catalog, clean), hours };
    });
    return { plan_id, name: reportDisplay(roi2DimensionsText(dimensions, 'ad_name', clean)),
      delivery_type: kindDimension.length ? reportDisplay(roi2DimensionsText(dimensions, 'dynamic_external_action', clean)) : null,
      metrics: detailMetrics(metrics, catalog, clean), days };
  });
  const aggregate = summary ? detailMetrics(summary, catalog, clean) : [];
  const totals = aggregate.some(metric => metric.value !== null || metric.value_text !== null) ? aggregate : null;
  return { marketing_goal: 'product' as const, data_scope, granularity, start_date: dates.start_date, end_date: dates.end_date, timezone,
    page: currentPage, page_size: pageSize, total_count, has_more: offset + pageSize < total_count, sort_metric, sort_order,
    status: plans.length ? 'results' as const : 'empty' as const, totals, plans };
}

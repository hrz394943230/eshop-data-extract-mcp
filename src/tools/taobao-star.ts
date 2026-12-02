import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { sanitizeStarContentLink } from '../cdp/taobao-star-content-links.js';
import { starCreatorInfoMaxPage, starCreatorInfoPageSize, type StarCreatorCell } from '../cdp/taobao-star-creator-info.js';
import { starAnalysisLimit, type StarAnalysisSelection } from '../cdp/taobao-star-analysis.js';
import { starGoodsTabs, type StarGoodsSelection } from '../cdp/taobao-star-goods-conversion.js';
import type { StarFormattedColumn, StarReportFilters } from '../cdp/taobao-star-report-columns.js';
import type { StarCrowdFunnelResult, StarCrowdFunnelSelection, StarCrowdSearchResult } from '../cdp/taobao-star-crowd-funnel.js';
import { starPortraitDays, starPortraitMedia, type StarCrowdPortraitSelection } from '../cdp/taobao-star-crowd-portrait.js';
import { isTaobaoStarOrderDetail, isTaobaoStarOrderList, readTaobaoStarContentLinks, readTaobaoStarConversion, readTaobaoStarCreatorInfo,
  readTaobaoStarCrowdFunnel, readTaobaoStarCrowdPortrait, readTaobaoStarCrowdSearch,
  readTaobaoStarEffect, readTaobaoStarEffectDetails,
  readTaobaoStarFeedProducts, readTaobaoStarGoodsConversion, readTaobaoStarOrders, readTaobaoStarSearchWords, readTaobaoStarTalents, readTaobaoStarTopItems,
  taobaoStarIdPattern, taobaoStarPageSizes,
  taobaoStarRoleTypes } from '../cdp/taobao-star.js';
import { starTalentPageSizes, starTalentsFen, starTalentsYuanToFen } from '../cdp/taobao-star-talents.js';
import { starEffectVariants, type StarEffectFilter } from '../cdp/taobao-star-effect.js';
import { starNamedIdentifiers } from '../cdp/taobao-star-effect-details.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'taobao_star';
const tabId = z.string().min(1).max(128).optional();
const id = z.string().regex(taobaoStarIdPattern);
const text = z.string().max(240).nullable();
const code = z.string().regex(/^[A-Za-z0-9_.:-]{1,32}$/);
const timestamp = z.string().regex(/^\d{4}-\d{2}-\d{2}(?: (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/)
  .refine(value => !value.startsWith('0000-') && z.iso.date().safeParse(value.slice(0, 10)).success);
const money = z.int().nonnegative().nullable();
const page = z.int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / Math.max(...taobaoStarPageSizes)));
const pageSize = z.literal(taobaoStarPageSizes);
const searchBy = z.enum(['order_id', 'order_name']);
const input = z.strictObject({
  tab_id: tabId,
  page: page.default(1), page_size: pageSize.default(20),
  search_by: searchBy.optional(), keyword: z.string().trim().min(1).max(240).optional(),
  order_status: code.optional().describe('官网订单状态字典中的编码'),
  member_type: code.optional().describe('品牌身份可用的投放方式编码'),
}).refine(args => args.search_by === undefined || (args.keyword !== undefined &&
  (args.search_by !== 'order_id' || id.safeParse(args.keyword).success)), {
  path: ['keyword'], message: '指定搜索字段时需提供关键词，订单编号使用数字字符串',
});
const rowOutput = z.strictObject({
  order_id: id.nullable(), display_order_id: id.nullable(), order_name: text, project_id: id.nullable(), project_name: text,
  proposal_id: id.nullable(), proposal_name: text, proposal_brief_number: text,
  member_id: id.nullable(), member_name: text, service_provider_name: text,
  status_code: code.nullable(), status_label: text, business_mode: text, media: text, resource_mode: text, payment_type: text,
  delivery_start: timestamp.nullable(), delivery_end: timestamp.nullable(),
  budget_fen: money, service_fee_fen: money, total_fen: money,
});
const output = z.strictObject({
  platform: z.literal(platform), tab_id: z.string(), account_id: id, asset_member_id: id,
  role_type: z.literal(taobaoStarRoleTypes),
  status: z.enum(['results', 'empty']), page, page_size: pageSize,
  search_by: searchBy.nullable(), keyword: text, order_status: code.nullable(), member_type: code.nullable(),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
  rows: z.array(rowOutput).max(Math.max(...taobaoStarPageSizes)),
});
const metricKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/);
const metricValue = z.string().max(96).regex(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d{1,4})?$/i).nullable();
const effectFilterValue = z.union([text, z.number(), z.boolean()]);
const effectDay = z.iso.date();
const effectOwner = {
  platform: z.literal(platform), tab_id: z.string(), account_id: id, asset_member_id: id,
  status: z.enum(['results', 'empty', 'unrecognized']),
};
const effectOrder = {
  order_id: id.nullable(), display_order_id: id.nullable(), variant: z.enum(starEffectVariants), media: code.nullable(),
  last_update_time: text, filters: z.record(metricKey, effectFilterValue),
};
const columnSchema = z.strictObject({ key: metricKey, label: z.string().max(240), group: text,
  display_type: code.nullable(), definition: z.string().max(1024).nullable() });
const effectOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    ...effectOrder, content_id: z.string().max(128).nullable(),
    start_date: effectDay.nullable(), end_date: effectDay.nullable(),
    metrics: z.array(columnSchema.extend({ value: metricValue })).max(150),
    trend: z.array(z.strictObject({ date: effectDay.nullable(), values: z.record(metricKey, metricValue) })).max(3660),
  }).nullable(),
});
const effectDetailsInput = z.strictObject({
  tab_id: tabId,
  page: page.default(1).describe('页码从 1 起，省略时查询第一页'),
  page_size: pageSize.optional().describe('每页条数为 10、20、30 或 50，省略时使用当前明细表条数'),
});
const effectDetailsOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    ...effectOrder,
    dimension: z.strictObject({ key: code, label: text }),
    start_time: timestamp.nullable(), end_time: timestamp.nullable(),
    content_search: z.strictObject({ key: z.enum(['contentId', 'subEventId']), value: z.string().max(128) }).nullable(),
    sort: z.strictObject({ key: metricKey, direction: z.enum(['asc', 'desc']) }).nullable(),
    page, page_size: pageSize, total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
    columns: z.array(columnSchema).max(150),
    rows: z.array(z.strictObject({
      values: z.record(metricKey, z.union([z.string().max(2048), z.boolean(), z.null()])),
      identifiers: z.partialRecord(z.enum(['campaignId', 'unitId', 'creativeId', 'eventId']), z.string().max(128)),
    })).max(Math.max(...taobaoStarPageSizes)),
  }).nullable(),
});
const contentLinksInput = z.strictObject({
  tab_id: tabId,
  page: page.optional().describe('页码从 1 起，省略时使用当前抽屉的页码'),
  page_size: pageSize.optional().describe('每页条数为 10、20、30 或 50，省略时使用当前抽屉的条数'),
});
const contentIdentifier = z.string().max(128).nullable();
const contentUrl = z.string().max(2048).nullable();
const contentLinksOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(),
    page, page_size: pageSize, total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
    rows: z.array(z.strictObject({
      task_name: text, content_id: contentIdentifier, creator_pid: contentIdentifier, content_url: contentUrl,
      product: z.strictObject({
        item_id: id.nullable(), title: text, url: contentUrl, image_url: contentUrl,
        price_yuan: z.string().regex(/^\d{1,32}(?:\.\d{1,2})?$/).nullable(), sales_text: text,
      }).nullable(),
    })).max(Math.max(...taobaoStarPageSizes)),
  }).nullable(),
});
const detailListInput = z.strictObject({
  tab_id: tabId,
  page: page.optional().describe('页码从 1 起，省略时使用当前列表的页码'),
  page_size: pageSize.optional().describe('每页条数为 10、20、30 或 50，省略时使用当前页面的条数'),
});
const selectedTaskStatus = z.strictObject({ value: z.union([z.string().max(120), z.int()]), label: text }).nullable();
const feedProductsOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(),
    status_filter: selectedTaskStatus,
    page, page_size: pageSize, total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
    rows: z.array(z.strictObject({
      name: text, property_name: text, status_label: text,
      budget_amount_text: text, target_delivery_amount_text: text,
    })).max(Math.max(...taobaoStarPageSizes)),
  }).nullable(),
});
const fenText = z.string().regex(/^-?\d{1,35}$/).nullable();
const yuanText = z.string().regex(/^[+-]?\d{1,32}(?:\.\d{1,16})?$/).nullable();
const talentPage = z.int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / Math.max(...starTalentPageSizes)));
const talentPageSize = z.literal(starTalentPageSizes);
const talentInput = detailListInput.extend({
  page: talentPage.optional().describe('页码从 1 起，省略时使用当前列表的页码'),
  page_size: talentPageSize.optional().describe('每页条数为 10、20 或 40，省略时使用当前页面的条数'),
});
const talentOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(),
    status_filter: selectedTaskStatus, media_order_search: text,
    page: talentPage, page_size: talentPageSize, total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
    fee_summary: z.strictObject({
      order_total_fen: fenText, content_budget_fen: fenText, occupied_budget_fen: fenText,
      service_fee_budget_fen: fenText, settled_service_fee_fen: fenText,
    }),
    rows: z.array(z.strictObject({
      media_order_id: contentIdentifier, media_order_name: text, nickname: text, media_name: text,
      media_order_amount_yuan: yuanText, status_label: text, platform_service_fee_yuan: yuanText,
      service_fee_discount_disabled: z.boolean(), content_url: contentUrl,
    })).max(Math.max(...starTalentPageSizes)),
  }).nullable(),
});
const creatorPage = z.int().min(1).max(starCreatorInfoMaxPage);
const creatorInput = z.strictObject({ tab_id: tabId,
  page: creatorPage.optional().describe('页码从 1 起，省略时使用达人信息当前页，每页固定 50 条'),
});
const creatorCellText = z.string().max(2048);
const creatorCell = z.union([creatorCellText, z.boolean(), z.array(creatorCellText).max(32),
  z.strictObject({ item_id: id.nullable(), item_name: text, expired: z.boolean() }),
  z.array(z.strictObject({ label: z.string().max(240), value: z.union([creatorCellText, z.boolean()]) })).max(32),
]).nullable();
const creatorOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(), filters: z.record(metricKey, effectFilterValue),
    page: creatorPage, page_size: z.literal(starCreatorInfoPageSize), total_count: z.int().nonnegative().nullable(), has_more: z.boolean(),
    columns: z.array(columnSchema).max(150), rows: z.array(z.record(metricKey, creatorCell)).max(starCreatorInfoPageSize),
  }).nullable(),
});
const searchWordsOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(), content_id: contentIdentifier,
    rows: z.array(z.strictObject({ rank: z.int().min(1).max(starAnalysisLimit), keyword: text, weight: metricValue }))
      .max(starAnalysisLimit),
  }).nullable(),
});
const topItemsOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(),
    rows: z.array(z.strictObject({ rank: z.int().min(1).max(starAnalysisLimit), item_id: contentIdentifier, item_title: text,
      item_type: z.enum(['任务商品', '其他商品']).nullable(), item_url: contentUrl, image_url: contentUrl })).max(starAnalysisLimit),
  }).nullable(),
});
const formattedColumnSchema = columnSchema.extend({ definition: z.string().max(3074).nullable(),
  display_type: z.union([code, z.literal('YYYY-MM-DD HH:mm:ss')]).nullable(), display_unit: text,
  fraction_digits: z.int().min(0).max(100).nullable(), display_format: z.string().max(120).nullable() });
const formattedCell = z.union([creatorCellText, z.boolean()]).nullable();
const formattedRow = z.record(metricKey, formattedCell);
const conversionOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(), content_id: contentIdentifier,
    owner_type: z.union([z.string().max(120), z.int()]), owner_type_label: text,
    columns: z.array(formattedColumnSchema).max(150), rows: z.array(formattedRow).max(starAnalysisLimit),
  }).nullable(),
});
const reportFilter = z.union([z.string().max(240), z.number(), z.boolean()]).nullable();
const reportFilters = z.record(metricKey, z.union([reportFilter, z.array(reportFilter).max(128)]));
const goodsConversionOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    order_id: id, display_order_id: id, media: code.nullable(), view: z.enum(starGoodsTabs),
    start_date: z.iso.date().nullable(), end_date: z.iso.date().nullable(),
    filters: reportFilters,
    page: z.int().positive(), page_size: z.int().min(1).max(starAnalysisLimit), total: z.int().nonnegative(), has_next: z.boolean(),
    columns: z.array(formattedColumnSchema).max(150), rows: z.array(formattedRow).max(starAnalysisLimit),
    trend: z.strictObject({ columns: z.array(formattedColumnSchema).max(150),
      rows: z.array(z.strictObject({ date: z.iso.date(), values: formattedRow })).max(starAnalysisLimit) }).nullable(),
  }).nullable(),
});
const crowdDetailOutput = z.strictObject({
  dimension: z.union([code, z.int()]), dimension_label: z.string().max(240), start_time: timestamp, end_time: timestamp,
  filters: reportFilters, page: z.int().positive(), page_size: z.int().min(1).max(starAnalysisLimit), total: z.int().nonnegative(),
  has_next: z.boolean(), sort: z.strictObject({ key: metricKey, direction: z.enum(['asc', 'desc']) }).nullable(),
  columns: z.array(formattedColumnSchema).max(150), rows: z.array(formattedRow).max(starAnalysisLimit),
});
const crowdBase = { order_id: id, display_order_id: id, media: code.nullable(), filters: reportFilters };
const crowdFunnelOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    ...crowdBase,
    stages: z.array(formattedColumnSchema.extend({ count: metricValue, conversion_rate_percent: metricValue })).max(150),
    detail: crowdDetailOutput.nullable(),
  }).nullable(),
});
const crowdSearchOutput = z.strictObject({
  ...effectOwner,
  report: z.strictObject({
    ...crowdBase,
    words: z.array(z.strictObject({ rank: z.int().positive(), keyword: text, search_pv: metricValue })).max(starAnalysisLimit),
    detail: crowdDetailOutput.extend({ end_time: z.null() }).nullable(),
  }).nullable(),
});
const portraitScalar = z.union([metricValue, z.number()]);
const portraitCoverageOutput = z.strictObject({ status: z.enum(['available', 'suppressed', 'unavailable']), value: portraitScalar, note: text });
const portraitReport = z.strictObject({
  order_id: id, display_order_id: id, media: code.nullable(),
  target: z.string().max(240), comparison_target: text, exclude_unknown: z.boolean(), sort_by: z.enum(['rate', 'tgi']),
  coverage: portraitCoverageOutput, comparison_coverage: portraitCoverageOutput.nullable(),
  distributions: z.array(z.strictObject({ tag_id: code, label: z.string().max(240), direction: z.enum(['asc', 'desc']),
    status: z.enum(['results', 'empty', 'unavailable']), rows: z.array(z.strictObject({ bucket: z.string().max(240),
      rate: portraitScalar, comparison_rate: portraitScalar, tgi: portraitScalar })).max(2000) })).max(100),
});
const crowdPortraitOutput = z.strictObject({
  ...effectOwner,
  report: z.discriminatedUnion('view', [
    portraitReport.extend({ view: z.literal('order_crowd'), media_filters: z.array(z.enum(starPortraitMedia)).max(starPortraitMedia.length),
      lookback_days: z.literal(starPortraitDays), scene_type: z.literal([2, 3, 5, 6]) }),
    portraitReport.extend({ view: z.literal('legacy_event'), start_date: z.iso.date(), end_date: z.iso.date(), portrait_media_type: code }),
  ]).nullable(),
});

const starLinkText = /^\s*(?:https?:|\/\/)/i;

function starSanitizer(cookies: Parameters<typeof createReportSanitizer>[0], checkStructuredText = false) {
  const tokenVariants = cookies.flatMap(({ name, value }) => {
    if (name !== '_tb_token_' || !value.includes('+')) return [];
    try { return [decodeURIComponent(value.replaceAll('+', ' '))]; }
    catch { return []; }
  });
  const { textWithJson: sanitize, json: sanitizeJson } = createReportSanitizer(cookies, tokenVariants);
  const clean = (value: string | null) => value !== null && sanitize(value) === value ? value : null;
  if (!checkStructuredText) return clean;
  const isSafeLink = (value: string) => !starLinkText.test(value) || sanitizeStarContentLink(value, clean) === value;
  return (value: string | null) => {
    if (value === null || clean(value) === null || !isSafeLink(value)) return null;
    if (!/^\s*[{[]/.test(value)) return value;
    if (sanitizeJson(value) !== value) return null;
    let safe = true;
    try {
      JSON.parse(value, (_key, entry: unknown) => {
        if (typeof entry === 'string' && !isSafeLink(entry)) safe = false;
        return entry;
      });
    } catch { /* A visible title may start with a bracket without being JSON. */ }
    return safe ? value : null;
  };
}
type StarCleaner = ReturnType<typeof starSanitizer>;

function allowedAnalysisSelection(selection: StarAnalysisSelection, clean: StarCleaner): boolean {
  return !!clean(selection.orderId) && !!clean(selection.displayOrderId) && !!clean(selection.media) &&
    (selection.contentId === null || clean(selection.contentId) !== null) &&
    (selection.ownerType === undefined || clean(String(selection.ownerType)) !== null) &&
    (selection.goods === undefined || allowedGoodsSelection(selection.goods, clean)) &&
    (selection.crowd === undefined || allowedCrowdSelection(selection.crowd, clean)) &&
    (selection.portrait === undefined || allowedPortraitSelection(selection.portrait, clean));
}

function allowedPortraitSelection(selection: StarCrowdPortraitSelection, clean: StarCleaner): boolean {
  const range = selection.view === 'legacy_event' ? [selection.start, selection.end, selection.mediaType] :
    [...selection.mediaKeys, String(selection.scene), String(selection.days)];
  return [selection.target, selection.comparison, ...range].every(value => value === null || clean(value) !== null);
}

function allowedReportValues(values: Array<string | number | boolean | null>, filters: StarReportFilters, clean: StarCleaner): boolean {
  return values.every(value => value === null || clean(String(value)) !== null) &&
    Object.entries(filters).every(([key, value]) => clean(key) !== null &&
      [value].flat().every(entry => entry === null || clean(String(entry)) !== null));
}

function allowedGoodsSelection(selection: StarGoodsSelection, clean: StarCleaner): boolean {
  return allowedReportValues([selection.start, selection.end, selection.page, selection.pageSize], selection.filters, clean);
}

function allowedCrowdSelection(selection: StarCrowdFunnelSelection, clean: StarCleaner): boolean {
  const { detail } = selection;
  return allowedReportValues([selection.annual, selection.businessMode, selection.saleType], selection.filters, clean) &&
    (!detail || allowedReportValues([detail.dimension, detail.label, detail.start, detail.end, detail.page, detail.pageSize,
      detail.orderByColumn, detail.orderByDirection], detail.filters, clean));
}

function safeEffectFilters(filters: Record<string, StarEffectFilter>, clean: StarCleaner) {
  return Object.fromEntries(Object.entries(filters).filter(([key]) => clean(key)).map(([key, value]) =>
    [key, value !== null && clean(String(value)) !== null ? value : null]));
}

function visibleColumns<T extends { key: string; title: string }>(columns: T[], clean: StarCleaner) {
  return columns.flatMap((column, index) => clean(column.key) && clean(column.title) ? [{ column, index }] : []);
}

function effectColumn(column: { key: string; title: string; group: string | null; displayType: string | null; definition: string | null },
  clean: StarCleaner) {
  return { key: column.key, label: column.title, group: clean(column.group),
    display_type: clean(column.displayType), definition: clean(column.definition) };
}

function formattedColumn(column: StarFormattedColumn, clean: StarCleaner) {
  return { ...effectColumn(column, clean), display_unit: clean(column.displayUnit),
    fraction_digits: column.fractionDigits !== null && clean(String(column.fractionDigits)) !== null ? column.fractionDigits : null,
    display_format: clean(column.displayFormat) };
}

function formattedReportCells(row: Array<string | boolean | null>, columns: ReturnType<typeof visibleColumns<StarFormattedColumn>>, clean: StarCleaner) {
  return Object.fromEntries(columns.map(({ column, index }) => {
    const cell = row[index];
    const link = column.displayType === 'url' || column.displayType === 'shortUrl';
    return [column.key, typeof cell === 'string' ? cleanCreatorText(cell, clean, link) :
      typeof cell === 'boolean' && clean(String(cell)) !== null ? cell : null];
  }));
}

function projectCrowdDetail(result: StarCrowdFunnelResult | StarCrowdSearchResult, clean: StarCleaner) {
  const { detail: selection, detailReport: data } = result;
  if (!selection || !data) return selection === null && data === null ? null : undefined;
  const columns = visibleColumns(data.columns, clean), label = clean(data.label);
  if (!label || !columns.length || clean(String(data.total)) === null) return undefined;
  return { dimension: selection.dimension, dimension_label: label, start_time: selection.start, end_time: selection.end,
    page: selection.page, page_size: selection.pageSize, total: data.total, has_next: selection.page * selection.pageSize < data.total,
    filters: selection.filters, sort: selection.orderByColumn && selection.orderByDirection ?
      { key: selection.orderByColumn, direction: selection.orderByDirection } : null,
    columns: columns.map(({ column }) => formattedColumn(column, clean)), rows: data.rows.map(row => formattedReportCells(row, columns, clean)) };
}

function cleanPortraitMetric(value: string | number | null, clean: StarCleaner) {
  return value !== null && clean(String(value)) !== null ? value : null;
}

function cleanCreatorText(value: string, clean: StarCleaner, link = false): string | null {
  return link || starLinkText.test(value) ? sanitizeStarContentLink(value, clean) : clean(value);
}

function cleanCreatorCell(value: StarCreatorCell, displayType: string | null, clean: StarCleaner): StarCreatorCell {
  if (typeof value === 'string') {
    return cleanCreatorText(value, clean, displayType === 'url' || displayType === 'shortUrl');
  }
  if (typeof value === 'boolean') return clean(String(value)) !== null ? value : null;
  if (Array.isArray(value)) {
    if (value.every(entry => typeof entry === 'string')) {
      return value.map(entry => sanitizeStarContentLink(entry, clean)).filter(entry => entry !== null);
    }
    return value.flatMap(entry => {
      if (typeof entry === 'string' || !clean(entry.label)) return [];
      const cell = typeof entry.value === 'string' ? cleanCreatorText(entry.value, clean) :
        clean(String(entry.value)) !== null ? entry.value : null;
      return cell === null ? [] : [{ label: entry.label, value: cell }];
    });
  }
  return value === null ? null : { item_id: clean(value.item_id), item_name: clean(value.item_name), expired: value.expired };
}

function amountFen(value: string | null): number | null {
  if (value === null) return null;
  const [yuan, fraction = ''] = value.split('.');
  const fen = BigInt(yuan) * 100n + BigInt(fraction.padEnd(2, '0'));
  return fen <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(fen) : null;
}

export function registerTaobaoStarTools(server: McpServer): void {
  server.registerTool('taobao_star_list_orders', {
    description: '在淘宝星河订单管理页按页码、订单名称或编号和可用的订单状态查询当前资产账号的订单。',
    inputSchema: input, outputSchema: output, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withRegisteredMerchantPage(platform, args.tab_id, async (pageProbe, tab_id, identity, stored) => {
    if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
    const clean = starSanitizer(stored.cookies);
    const cleanMetric = (value: number | null) => value !== null && clean(String(value)) !== null ? value : null;
    const cleanTime = (value: string | null) => timestamp.safeParse(value).success ? clean(value) : null;
    if ([args.keyword, args.order_status, args.member_type].some(value => value !== undefined && clean(value) === null)) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
    const appliedSearch = args.keyword ? args.search_by ?? 'order_name' : null;
    const { roleType, memberType, total, rows } = await readTaobaoStarOrders(pageProbe, identity, {
      page: args.page, pageSize: args.page_size, searchBy: appliedSearch ?? undefined, keyword: args.keyword, status: args.order_status,
      memberType: args.member_type,
    });
    return {
      platform, tab_id, account_id: identity.accountId, asset_member_id: identity.businessId, role_type: roleType,
      status: rows.length ? 'results' : 'empty', page: args.page, page_size: args.page_size,
      search_by: appliedSearch, keyword: args.keyword ?? null, order_status: args.order_status ?? null, member_type: clean(memberType),
      total_count: cleanMetric(total), has_more: args.page * args.page_size < total,
      rows: rows.map(row => {
        const budget = amountFen(clean(row.budget));
        const serviceFee = amountFen(clean(row.serviceFee));
        const total = budget === null || (serviceFee === null && !row.serviceFeeMissing) ? null : budget + (serviceFee ?? 0);
        return {
          order_id: clean(row.orderId), display_order_id: clean(row.displayOrderId), order_name: clean(row.orderName),
          project_id: clean(row.projectId), project_name: clean(row.projectName),
          proposal_id: clean(row.proposalId), proposal_name: clean(row.proposalName), proposal_brief_number: clean(row.proposalBriefNumber),
          member_id: clean(row.memberId), member_name: clean(row.memberName), service_provider_name: clean(row.serviceProviderName),
          status_code: clean(row.statusCode), status_label: clean(row.statusLabel), business_mode: clean(row.businessMode),
          media: clean(row.media), resource_mode: clean(row.resourceMode), payment_type: clean(row.paymentType),
          delivery_start: cleanTime(row.startTime), delivery_end: cleanTime(row.endTime),
          budget_fen: cleanMetric(budget), service_fee_fen: cleanMetric(serviceFee),
          total_fen: total !== null && Number.isSafeInteger(total) ? cleanMetric(total) : null,
        };
      }),
    };
  }, isTaobaoStarOrderList)));

  server.registerTool('taobao_star_read_current_order_effect', {
    description: '读取淘宝星河订单详情当前推广效果的汇总和逐日趋势，沿用页面选中的报表、日期和已生效筛选。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: effectOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
    if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
    const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
    const result = await readTaobaoStarEffect(pageProbe, identity);
    if (!result) return { ...scope, status: 'unrecognized', report: null };
    const clean = starSanitizer(stored.cookies);
    const columns = visibleColumns(result.metrics, clean);
    const metrics = columns.map(({ column }) => ({ ...effectColumn(column, clean), value: clean(column.value) }));
    const trend = result.trend.map(row => ({ date: clean(row.date), values: Object.fromEntries(columns.map(({ column, index }) =>
      [column.key, clean(row.values[index])])) }));
    const hasValues = metrics.some(metric => metric.value !== null) ||
      trend.some(row => Object.values(row.values).some(value => value !== null));
    return { ...scope, status: hasValues ? 'results' : 'empty', report: {
      order_id: clean(result.orderId), display_order_id: clean(result.displayOrderId), variant: result.variant, media: clean(result.media),
      content_id: clean(result.contentId), start_date: clean(result.start), end_date: clean(result.end), last_update_time: clean(result.updatedAt),
      filters: safeEffectFilters(result.filters, clean), metrics, trend,
    } };
  }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_effect_details', {
    description: '分页读取淘宝星河订单推广效果当前明细表，使用页面已选维度、日期、筛选和排序。',
    inputSchema: effectDetailsInput, outputSchema: effectDetailsOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withRegisteredMerchantPage(platform, args.tab_id, async (pageProbe, selected, identity, stored) => {
    if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
    const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
    const result = await readTaobaoStarEffectDetails(pageProbe, identity, { page: args.page, pageSize: args.page_size });
    if (!result) return { ...scope, status: 'unrecognized', report: null };
    const clean = starSanitizer(stored.cookies);
    const dimensionKey = clean(result.dimension.key);
    if (!dimensionKey) return { ...scope, status: 'unrecognized', report: null };
    const columns = visibleColumns(result.columns, clean);
    const visibleKeys = new Set(columns.map(({ column }) => column.key));
    const rows = result.rows.map(row => ({
      values: Object.fromEntries(columns.map(({ column, index }) => {
        const value = row.cells[index];
        return [column.key, typeof value === 'boolean' && clean(String(value)) ? value : typeof value === 'string' ? clean(value) : null];
      })),
      identifiers: Object.fromEntries(Object.entries(starNamedIdentifiers).flatMap(([name, key]) =>
        visibleKeys.has(name) && clean(row.identifiers[key] ?? null) ? [[key, row.identifiers[key]]] : [])),
    }));
    return { ...scope, status: rows.length ? 'results' : 'empty', report: {
      order_id: clean(result.orderId), display_order_id: clean(result.displayOrderId), variant: result.variant, media: clean(result.media),
      dimension: { key: dimensionKey, label: clean(result.dimension.label) },
      start_time: clean(result.startTime), end_time: clean(result.endTime), last_update_time: clean(result.updatedAt),
      filters: safeEffectFilters(result.filters, clean),
      content_search: result.contentSearch && clean(result.contentSearch.value) ? result.contentSearch : null,
      sort: result.sort && clean(result.sort.key) ? result.sort : null,
      page: result.page, page_size: result.pageSize, total_count: clean(String(result.totalCount)) ? result.totalCount : null,
      has_more: result.page * result.pageSize < result.totalCount,
      columns: columns.map(({ column }) => effectColumn(column, clean)), rows,
    } };
  }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_content_links', {
    description: '分页读取淘宝星河普通推广订单已打开的「解析明细」，返回内容挂链、达人 PID 和关联商品。',
    inputSchema: contentLinksInput, outputSchema: contentLinksOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, page, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const result = await readTaobaoStarContentLinks(pageProbe, identity, { page, pageSize: page_size });
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const clean = starSanitizer(stored.cookies);
      const cleanLink = (value: string | null) => sanitizeStarContentLink(value, clean);
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      if (!orderId || !displayOrderId) return { ...scope, status: 'unrecognized', report: null };
      const rows = result.rows.map(({ taskName, contentId, creatorPid, contentUrl, product }) => {
        const item = product && { item_id: clean(product.id), title: clean(product.title), url: cleanLink(product.url),
          image_url: cleanLink(product.imageUrl), price_yuan: clean(product.priceYuan), sales_text: clean(product.salesText) };
        return { task_name: clean(taskName), content_id: clean(contentId), creator_pid: clean(creatorPid), content_url: cleanLink(contentUrl),
          product: item && Object.values(item).some(value => value !== null) ? item : null };
      });
      return { ...scope, status: rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media),
        page: result.page, page_size: result.pageSize, total_count: clean(String(result.totalCount)) ? result.totalCount : null,
        has_more: result.page * result.pageSize < result.totalCount, rows,
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_feed_products', {
    description: '分页读取淘宝星河订单详情当前「投流产品」，沿用页面已选任务状态，返回产品属性、状态、预算和目标交付金额。',
    inputSchema: detailListInput, outputSchema: feedProductsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, page, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const result = await readTaobaoStarFeedProducts(pageProbe, identity, { page, pageSize: page_size });
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const clean = starSanitizer(stored.cookies);
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      if (!orderId || !displayOrderId) return { ...scope, status: 'unrecognized', report: null };
      const filter = result.statusFilter;
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media),
        status_filter: filter && clean(String(filter.value)) !== null ? { value: filter.value, label: clean(filter.label) } : null,
        page: result.page, page_size: result.pageSize, total_count: clean(String(result.totalCount)) ? result.totalCount : null,
        has_more: result.page * result.pageSize < result.totalCount,
        rows: result.rows.map(row => ({
          name: clean(row.name), property_name: clean(row.propertyName), status_label: clean(row.statusLabel),
          budget_amount_text: clean(row.budgetAmountText), target_delivery_amount_text: clean(row.targetDeliveryAmountText),
        })),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_talents', {
    description: '读取淘宝星河订单当前「达人列表」的费用汇总和逐达人明细，沿用已选媒体任务状态及已提交的媒体订单 ID 搜索。',
    inputSchema: talentInput, outputSchema: talentOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, page, page_size }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const result = await readTaobaoStarTalents(pageProbe, identity, { page, pageSize: page_size });
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const clean = starSanitizer(stored.cookies);
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      if (!orderId || !displayOrderId) return { ...scope, status: 'unrecognized', report: null };
      const filter = result.statusFilter;
      const contentBudget = clean(starTalentsFen(clean(result.fee.contentBudgetFen)));
      const serviceBudget = clean(starTalentsYuanToFen(clean(result.fee.serviceFeeBudgetYuan)));
      const orderTotal = contentBudget === null || serviceBudget === null ? null :
        clean((BigInt(contentBudget) + BigInt(serviceBudget)).toString());
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media),
        status_filter: filter && clean(String(filter.value)) !== null ? { value: filter.value, label: clean(filter.label) } : null,
        media_order_search: clean(result.mediaOrderSearch), page: result.page, page_size: result.pageSize,
        total_count: clean(String(result.totalCount)) !== null ? result.totalCount : null,
        has_more: result.page * result.pageSize < result.totalCount,
        fee_summary: { order_total_fen: orderTotal, content_budget_fen: contentBudget, service_fee_budget_fen: serviceBudget,
          occupied_budget_fen: clean(starTalentsFen(clean(result.fee.occupiedBudgetFen))),
          settled_service_fee_fen: clean(starTalentsFen(clean(result.fee.settledServiceFeeFen))) },
        rows: result.rows.map(row => ({
          media_order_id: clean(row.mediaOrderId), media_order_name: clean(row.mediaOrderName), nickname: clean(row.nickname),
          media_name: clean(row.mediaName), media_order_amount_yuan: clean(row.mediaOrderAmountYuan),
          status_label: clean(row.statusLabel), platform_service_fee_yuan: clean(row.platformServiceFeeYuan),
          service_fee_discount_disabled: row.serviceFeeDiscountDisabled, content_url: sanitizeStarContentLink(row.contentUrl, clean),
        })),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_creator_info', {
    description: '分页读取淘宝星河订单「达人信息」页可见的达人、状态及作品列，沿用已提交的搜索和筛选。',
    inputSchema: creatorInput, outputSchema: creatorOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id, page }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const result = await readTaobaoStarCreatorInfo(pageProbe, identity, { page });
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const clean = starSanitizer(stored.cookies, true);
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      const columns = visibleColumns(result.columns, clean);
      if (!orderId || !displayOrderId || !columns.length) return { ...scope, status: 'unrecognized', report: null };
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), filters: safeEffectFilters(result.filters, clean),
        page: result.page, page_size: starCreatorInfoPageSize,
        total_count: clean(String(result.totalCount)) !== null ? result.totalCount : null,
        has_more: result.page * starCreatorInfoPageSize < result.totalCount,
        columns: columns.map(({ column }) => effectColumn(column, clean)),
        rows: result.rows.map(row => Object.fromEntries(columns.map(({ column, index }) =>
          [column.key, cleanCreatorCell(row[index], column.displayType, clean)]))),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_search_words', {
    description: '读取淘宝星河订单「多维分析」当前搜索词分析，沿用页面选中的内容，返回官网顺序和词云权重。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: searchWordsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const result = await readTaobaoStarSearchWords(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      const contentId = clean(result.contentId);
      if (!orderId || !displayOrderId || (result.contentId !== null && contentId === null))
        return { ...scope, status: 'unrecognized', report: null };
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), content_id: contentId,
        rows: result.rows.map((row, index) => ({ rank: index + 1, keyword: clean(row.keyword), weight: clean(row.weight) })),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_list_current_order_top_items', {
    description: '读取淘宝星河订单「多维分析」当前 TOP 商品分析，返回成交排名、商品类型和可见商品信息。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: topItemsOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const result = await readTaobaoStarTopItems(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      if (!orderId || !displayOrderId) return { ...scope, status: 'unrecognized', report: null };
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media),
        rows: result.rows.map((row, index) => ({
          rank: index + 1, item_id: clean(row.itemId), item_title: clean(row.itemTitle), item_type: row.itemType,
          item_url: sanitizeStarContentLink(row.itemUrl, clean), image_url: sanitizeStarContentLink(row.imageUrl, clean),
        })),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_read_current_order_conversion', {
    description: '读取淘宝星河订单当前「转化分析」的人群画像维度数据，沿用已选内容和人群，按官网配置返回指标列。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: conversionOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const result = await readTaobaoStarConversion(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result) return { ...scope, status: 'unrecognized', report: null };
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId), contentId = clean(result.contentId);
      const columns = visibleColumns(result.columns, clean);
      if (!orderId || !displayOrderId || (result.contentId !== null && contentId === null) ||
          clean(String(result.ownerType)) === null || !columns.length) return { ...scope, status: 'unrecognized', report: null };
      return { ...scope, status: result.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), content_id: contentId,
        owner_type: result.ownerType, owner_type_label: clean(result.ownerTypeLabel),
        columns: columns.map(({ column }) => formattedColumn(column, clean)),
        rows: result.rows.map(row => formattedReportCells(row, columns, clean)),
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_read_current_order_goods_conversion', {
    description: '读取淘宝星河订单「货品转化效率分析」当前子页，沿用已选筛选和页码，返回分天任务趋势与明细、任务商品汇总或全店成交 TOP 单品。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: goodsConversionOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const result = await readTaobaoStarGoodsConversion(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      const unrecognized = { ...scope, status: 'unrecognized' as const, report: null };
      if (!result || !allowedGoodsSelection(result, clean)) return unrecognized;
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      const columns = visibleColumns(result.columns, clean);
      const trendColumns = result.trend ? visibleColumns(result.trend.columns, clean) : [];
      if (!orderId || !displayOrderId || !columns.length || (result.trend && (!trendColumns.length ||
          result.trend.rows.some(row => clean(row.date) === null))) || clean(String(result.total)) === null) return unrecognized;
      return { ...scope, status: result.rows.length || result.trend?.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), view: result.tab,
        start_date: result.start, end_date: result.end, filters: result.filters, page: result.page, page_size: result.pageSize,
        total: result.total, has_next: result.page * result.pageSize < result.total,
        columns: columns.map(({ column }) => formattedColumn(column, clean)), rows: result.rows.map(row => formattedReportCells(row, columns, clean)),
        trend: result.trend ? { columns: trendColumns.map(({ column }) => formattedColumn(column, clean)),
          rows: result.trend.rows.map(row => ({ date: row.date, values: formattedReportCells(row.values, trendColumns, clean) })) } : null,
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_read_current_order_crowd_funnel', {
    description: '读取淘宝星河订单「人群分析 → 人群漏斗图」的漏斗人数、转化率及当前维度分页明细，分别沿用两个区域的筛选。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: crowdFunnelOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const unrecognized = { ...scope, status: 'unrecognized' as const, report: null };
      const result = await readTaobaoStarCrowdFunnel(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result || !allowedCrowdSelection(result, clean)) return unrecognized;
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      if (!orderId || !displayOrderId) return unrecognized;
      const stages = result.stages.filter(({ column }) => clean(column.key) && clean(column.title)).map(stage => ({
        ...formattedColumn(stage.column, clean), count: clean(stage.count), conversion_rate_percent: clean(stage.ratePercent),
      }));
      const detail = projectCrowdDetail(result, clean);
      if (detail === undefined || (detail && detail.end_time === null)) return unrecognized;
      return { ...scope, status: stages.length || detail?.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), filters: result.filters, stages, detail,
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_read_current_order_crowd_search', {
    description: '读取淘宝星河订单「人群分析 → 人群搜索词分析」的词云搜索 PV 和当前维度明细，分别沿用两个区域的筛选。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: crowdSearchOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const unrecognized = { ...scope, status: 'unrecognized' as const, report: null };
      const result = await readTaobaoStarCrowdSearch(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result || !allowedCrowdSelection(result, clean)) return unrecognized;
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      const detail = projectCrowdDetail(result, clean);
      if (!orderId || !displayOrderId || detail === undefined || (detail && detail.end_time !== null)) return unrecognized;
      const words = result.words.map((row, index) => ({ rank: index + 1, keyword: clean(row.word), search_pv: clean(row.searchPv) }));
      return { ...scope, status: words.length || detail?.rows.length ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), filters: result.filters, words, detail,
      } };
    }, isTaobaoStarOrderDetail)));

  server.registerTool('taobao_star_read_current_order_crowd_portrait', {
    description: '读取淘宝星河订单当前「人群画像分析」或旧版「人群分析」中选中的分析与对比人群的覆盖量和标签分布。',
    inputSchema: z.strictObject({ tab_id: tabId }), outputSchema: crowdPortraitOutput, annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() =>
    withRegisteredMerchantPage(platform, tab_id, async (pageProbe, selected, identity, stored) => {
      if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
      const scope = { platform, tab_id: selected, account_id: identity.accountId, asset_member_id: identity.businessId };
      const clean = starSanitizer(stored.cookies, true);
      const unrecognized = { ...scope, status: 'unrecognized' as const, report: null };
      const result = await readTaobaoStarCrowdPortrait(pageProbe, identity, selection => allowedAnalysisSelection(selection, clean));
      if (!result) return unrecognized;
      const orderId = clean(result.orderId), displayOrderId = clean(result.displayOrderId);
      const target = clean(result.target), comparison = clean(result.comparison);
      if (!orderId || !displayOrderId || !target || (result.comparison !== null && comparison === null)) return unrecognized;
      const projectCoverage = (coverage: typeof result.coverage) => {
        const value = cleanPortraitMetric(coverage.value, clean);
        return { status: coverage.status === 'available' && value === null ? 'unavailable' as const : coverage.status,
          value, note: clean(coverage.note) };
      };
      const coverage = projectCoverage(result.coverage), comparisonCoverage = result.comparisonCoverage && projectCoverage(result.comparisonCoverage);
      const distributions = result.distributions.flatMap(tag => {
        const tagId = clean(tag.id), label = clean(tag.label);
        if (!tagId || !label) return [];
        const rows = tag.rows.flatMap(row => {
          const bucket = clean(row.bucket);
          return bucket ? [{ bucket, rate: cleanPortraitMetric(row.rate, clean),
            comparison_rate: cleanPortraitMetric(row.comparisonRate, clean), tgi: cleanPortraitMetric(row.tgi, clean) }] : [];
        });
        return [{ tag_id: tagId, label, direction: tag.direction, status: rows.length || tag.status !== 'results' ? tag.status : 'empty' as const, rows }];
      });
      const hasData = coverage.status === 'available' || comparisonCoverage?.status === 'available' || distributions.some(tag => tag.rows.length);
      const range = result.view === 'legacy_event' ?
        { view: result.view, start_date: result.start, end_date: result.end, portrait_media_type: result.mediaType } :
        { view: result.view, media_filters: result.mediaKeys, lookback_days: result.days, scene_type: result.scene };
      return { ...scope, status: hasData ? 'results' : 'empty', report: {
        order_id: orderId, display_order_id: displayOrderId, media: clean(result.media), ...range,
        target, comparison_target: comparison, exclude_unknown: result.excludeUnknown,
        sort_by: result.sortBy, coverage, comparison_coverage: comparisonCoverage, distributions,
      } };
    }, isTaobaoStarOrderDetail)));
}

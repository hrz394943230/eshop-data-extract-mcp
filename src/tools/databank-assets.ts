import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  databankCalendarLimit, databankCommodityReportCycles, databankCommodityReportFilters,
  databankCommodityReportItemTypes, databankCommodityReportPageSize, databankCommodityReportSearchFields,
  databankCommodityReportSortDirections, databankCommodityReportSortFields, databankContentReportStates,
  databankItemSetPageSize, readDatabankBrands, readDatabankCommodityReports, readDatabankItemSets,
  readDatabankPurchasedMemberReports, type CommodityReportRow,
} from '../cdp/databank-page.js';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import type { CookieEntry } from '../cookie/types.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'taobao_databank';
const input = z.strictObject({
  tab_id: z.string().min(1).max(128).optional().describe('天猫品牌数据引擎标签 ID'),
});
const brandIdSchema = z.string().regex(/^(?!0+$)\d{1,32}$/);
const identitySchema = z.strictObject({
  platform: z.literal(platform), tab_id: z.string(), account_id: z.string(), brand_id: brandIdSchema,
});
const brandList = z.strictObject({
  ...identitySchema.shape,
  brands: z.array(z.strictObject({
    brand_id: brandIdSchema, brand_name: z.string().max(240).nullable(), status_code: z.int().nullable(),
  })).max(9999),
});
const selectedDate = z.iso.date();
const purchasedMemberReportRow = z.strictObject({ report_id: brandIdSchema.nullable(), report_name: z.string().max(240).nullable() });
const purchasedMemberReportList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  offset: z.int().nonnegative(), total_count: z.int().nonnegative().nullable(), next_offset: z.int().nonnegative().nullable(),
  rows: z.array(purchasedMemberReportRow).max(100),
});
const contentReportMetadata = z.strictObject({
  report_id: brandIdSchema.nullable(), report_name: z.string().max(240).nullable(),
  analysis_start_date: selectedDate.nullable(), analysis_end_date: selectedDate.nullable(), created_date: selectedDate.nullable(),
});
const contentReportStates = Object.keys(databankContentReportStates) as Array<keyof typeof databankContentReportStates>;
const contentReportListRow = contentReportMetadata.extend({ report_status: z.enum(contentReportStates), can_view: z.boolean() });

const commodityQuery = input.extend({
  page: z.int().positive().max(Math.floor(Number.MAX_SAFE_INTEGER / databankCommodityReportPageSize)).default(1),
  item_type: z.enum(databankCommodityReportItemTypes).optional(),
  cycle: z.enum(databankCommodityReportCycles).optional(),
  report_status: z.enum(databankCommodityReportFilters).optional(),
  keyword: z.string().max(240).refine(keyword => keyword.trim().length > 0).optional(),
  search_by: z.enum(databankCommodityReportSearchFields).optional(),
  sort_by: z.enum(databankCommodityReportSortFields).default('CREATE_TIME'),
  sort_direction: z.enum(databankCommodityReportSortDirections).default('DESC'),
});
const commodityId = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u);
const commodityReportRow = contentReportListRow.extend({
  report_id: commodityId.nullable(),
  item_id: commodityId.nullable(), item_name: z.string().max(240).nullable(),
  item_type: z.enum(databankCommodityReportItemTypes), cycle: z.enum(databankCommodityReportCycles), updated_date: selectedDate.nullable(),
});
const commodityReportList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  page: z.int().positive(), page_size: z.literal(databankCommodityReportPageSize),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean().nullable(),
  item_type: z.enum(databankCommodityReportItemTypes).nullable(),
  cycle: z.enum(databankCommodityReportCycles).nullable(),
  report_status: z.enum(databankCommodityReportFilters).nullable(),
  keyword: z.string().max(240).nullable(), search_by: z.enum(databankCommodityReportSearchFields).nullable(),
  sort_by: z.enum(databankCommodityReportSortFields), sort_direction: z.enum(databankCommodityReportSortDirections),
  rows: z.array(commodityReportRow).max(databankCommodityReportPageSize),
});

const itemSetQuery = input.extend({
  page: z.int().positive().max(Math.floor(Number.MAX_SAFE_INTEGER / databankItemSetPageSize)).default(1),
  keyword: z.string().max(240).trim().default(''),
});
const itemSetList = z.strictObject({
  ...identitySchema.shape,
  status: z.enum(['results', 'empty', 'unrecognized']),
  keyword: z.string().max(240).nullable(), page: z.int().positive(), page_size: z.literal(databankItemSetPageSize),
  total_count: z.int().nonnegative().nullable(), has_more: z.boolean().nullable(),
  rows: z.array(z.strictObject({
    item_set_id: commodityId.nullable(), item_set_name: z.string().max(240).nullable(),
    source: commodityId.nullable(), item_set_status: commodityId.nullable(),
    item_count: z.union([z.int().min(0).max(10_000), z.literal('10,000+')]).nullable(), created_date: selectedDate.nullable(),
  })).max(databankItemSetPageSize),
});

function safeReportValue(value: string | null | undefined, safeText: (value: string) => string) {
  return value != null && safeText(value) === value ? value : null;
}

function contentReportRow(row: {
  id: string | null; name: string | null; startDate: string | null; endDate: string | null; createdDate: string | null;
}, safeText: (value: string) => string) {
  return { report_id: safeReportValue(row.id, safeText), report_name: safeReportValue(row.name, safeText),
    analysis_start_date: databankDate(row.startDate, safeText) ?? null, analysis_end_date: databankDate(row.endDate, safeText) ?? null,
    created_date: databankDate(row.createdDate, safeText) ?? null };
}

function commodityRow(row: CommodityReportRow, safeText: (value: string) => string) {
  return { ...contentReportRow(row, safeText), item_type: row.itemType, item_id: safeReportValue(row.itemId, safeText),
    item_name: safeReportValue(row.itemName, safeText), cycle: row.cycle,
    report_status: row.state, updated_date: databankDate(row.updatedDate, safeText) ?? null, can_view: row.canView };
}

function databankDate(raw: number | string | null, safeText: (value: string) => string): string | undefined {
  const display = String(raw);
  if (safeText(display) !== display || display.startsWith('0000')) return;
  const iso = display.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  return safeText(iso) === iso ? selectedDate.safeParse(iso).data : undefined;
}

function databankMetric(raw: number | null, safeText: (value: string) => string, allowNegative = false): number | null {
  if (typeof raw !== 'number' || Math.abs(raw) > Number.MAX_SAFE_INTEGER || safeText(String(raw)) !== String(raw)) return null;
  return raw >= 0 || allowNegative ? raw : null;
}

function withDatabankPage<T>(tabId: string | undefined, read: (
  page: PageProbe,
  identity: z.infer<typeof identitySchema>,
  safeText: (text: string) => string,
  safeJson: (data: unknown) => unknown,
  cookies: readonly CookieEntry[],
) => Promise<T>, route = '/') {
  return withRegisteredMerchantSession(platform, tabId, (page, tab_id, identity, stored) => {
    if (!identity.brandId) throw new CdpPageError('AUTH_UNVERIFIED');
    const scopedIdentity = { platform, tab_id, account_id: identity.accountId, brand_id: identity.brandId } as const;
    const sanitizer = createReportSanitizer(stored.redactionCookies);
    return read(page, scopedIdentity, sanitizer.textWithJson, sanitizer.json, stored.redactionCookies);
  }, undefined, new URL(route, 'https://databank.tmall.com'));
}

export function registerDatabankTools(server: McpServer): void {
  server.registerTool('taobao_databank_list_brands', {
    description: '通过天猫品牌数据引擎接口读取已登记账号的品牌目录，并核对已登记品牌。',
    inputSchema: input, outputSchema: brandList, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const brands = await readDatabankBrands(page);
    const current = brands.find(brand => brand.brandId === identity.brand_id);
    if (!current) throw new CdpPageError('IDENTITY_MISMATCH');
    if (current.statusCode === 1) throw new CdpPageError('PERMISSION_DENIED');
    return {
      ...identity,
      brands: brands.filter(brand => safeText(brand.brandId) === brand.brandId).map(brand => {
        const name = brand.brandName === null ? '' : safeText(brand.brandName).trim();
        return {
          brand_id: brand.brandId,
          brand_name: name && name !== '[redacted]' && name.length <= 240 ? name : null,
          status_code: brand.statusCode !== null && safeText(String(brand.statusCode)) === String(brand.statusCode)
            ? brand.statusCode : null,
        };
      }),
    };
  })));

  server.registerTool('taobao_databank_list_purchased_member_reports', {
    description: '列出数据银行当前品牌粉丝会员分析的已购应用报告。',
    inputSchema: input.extend({ offset: z.int().min(0).max(databankCalendarLimit).default(0), limit: z.int().min(1).max(100).default(50) }),
    outputSchema: purchasedMemberReportList, annotations: { readOnlyHint: true },
  }, ({ tab_id, offset, limit }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankPurchasedMemberReports(page, identity.brand_id, { offset, limit });
    if (observed?.kind !== 'list') return { ...identity, status: 'unrecognized', offset,
      total_count: null, next_offset: null, rows: [] };
    const safeValue = (value: string | null) => value !== null && safeText(value) === value ? value : null;
    const rows = observed.rows.map(row => ({ report_id: safeValue(row.reportId), report_name: safeValue(row.reportName) }));
    const next = offset + rows.length;
    return { ...identity, status: observed.total ? 'results' : 'empty',
      offset, total_count: observed.total, next_offset: next < observed.total ? next : null, rows };
  }, "#/memberFans/purchasedReports")));

  server.registerTool('taobao_databank_list_commodity_analysis_reports', {
    description: '通过数据银行自定义商品分析接口查询报告，支持指定页码、分类、类型、状态、搜索字段和排序。',
    inputSchema: commodityQuery, outputSchema: commodityReportList, annotations: { readOnlyHint: true },
  }, (args) => pageToolResponse(() => withDatabankPage(args.tab_id, async (page, identity, safeText) => {
    const search_by = args.keyword ? args.search_by ?? 'Report' : null;
    const observed = await readDatabankCommodityReports(page, identity.brand_id, { page: args.page,
      itemType: args.item_type, cycle: args.cycle, status: args.report_status, keyword: args.keyword, searchBy: search_by ?? undefined,
      sortBy: args.sort_by, sortDirection: args.sort_direction });
    const request = { ...identity, page: args.page, page_size: databankCommodityReportPageSize,
      item_type: args.item_type ?? null, cycle: args.cycle ?? null, report_status: args.report_status ?? null,
      keyword: safeReportValue(args.keyword, safeText), search_by, sort_by: args.sort_by, sort_direction: args.sort_direction };
    if (observed?.kind !== 'list') return { ...request, status: 'unrecognized', total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => commodityRow(row, safeText));
    return { ...request, status: rows.length ? 'results' : 'empty',
      total_count: databankMetric(observed.total, safeText), has_more: observed.hasMore, rows };
  }, "#/commodityAnalysisReport")));

  server.registerTool('taobao_databank_list_item_sets', {
    description: '通过数据银行商品集接口按商品集名称和页码查询目录，返回来源、状态、可见商品数量和创建日期。',
    inputSchema: itemSetQuery, outputSchema: itemSetList, annotations: { readOnlyHint: true },
  }, ({ tab_id, page: pageNumber, keyword }) => pageToolResponse(() => withDatabankPage(tab_id, async (page, identity, safeText) => {
    const observed = await readDatabankItemSets(page, identity.brand_id, { page: pageNumber, keyword });
    const scope = { ...identity, keyword: safeReportValue(keyword, safeText), page: pageNumber, page_size: databankItemSetPageSize };
    if (observed?.kind !== 'list') return { ...scope, status: 'unrecognized', total_count: null, has_more: null, rows: [] };
    const rows = observed.rows.map(row => ({
      item_set_id: safeReportValue(row.id, safeText), item_set_name: safeReportValue(row.name, safeText),
      source: safeReportValue(row.source, safeText), item_set_status: safeReportValue(row.state, safeText),
      item_count: typeof row.itemCount === 'string' ? safeReportValue(row.itemCount, safeText) : databankMetric(row.itemCount, safeText),
      created_date: databankDate(row.createdDate, safeText) ?? null,
    }));
    return { ...scope, status: rows.length ? 'results' : 'empty', total_count: databankMetric(observed.total, safeText),
      has_more: observed.hasMore, rows };
  }, "#/commodityAssetsList")));
}

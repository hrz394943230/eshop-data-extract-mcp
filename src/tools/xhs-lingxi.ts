import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { isLingxiSearchPage, readLingxiDemandAttributes, readLingxiRelatedWords, readLingxiSearchContext, readLingxiSearchWords } from '../cdp/xhs-lingxi.js';
import { xhsCredentialFields } from '../cdp/xhs-note-page.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'xhs_lingxi';
const tab_id = z.string().min(1).max(128).optional().describe('灵犀搜索洞察页的 Chrome 标签 ID');
const id = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u);
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const result = { platform: z.literal(platform), tab_id: z.string(), account_id: id, brand_id: id.nullable(), status: z.enum(['results', 'empty']) };
const option = { code: id, name: z.string().nullable() };
const category = z.strictObject({ ...option, parent_code: id.nullable(), selectable: z.boolean() });
const details = z.array(z.strictObject({ label: z.string(), value_text: z.string().nullable() }));
const rankedRow = z.strictObject({ rank: z.number().int().positive(), keyword: z.string(), value_text: z.string().nullable(), details });
const attributeRow = z.strictObject({ attribute_code: id.nullable(), parent_attribute_code: id.nullable(), label: z.string(), value_text: z.string().nullable(), details });
const trendPoint = z.strictObject({ axis_label: z.string().nullable(), value_text: z.string().nullable(), peak_flag: z.boolean().nullable() });
const chartTitle = z.string().nullable();
const ranking = z.enum(['popular', 'rising']);
const attributeLevel = z.enum(['1', '2']);
const category_codes = z.array(id).min(1).max(50).refine(items => new Set(items).size === items.length)
  .describe('从搜索洞察上下文取得的不同可选类目，同一次最多跨三个一级行业');
const keywords = z.array(z.string().trim().min(1).max(200).regex(/^[^\r\n]+$/)).max(20)
  .refine(items => new Set(items).size === items.length).optional();
const searchInput = { tab_id, category_codes, keywords, start_date: date.optional(), end_date: date.optional() };
const validDates = ({ start_date, end_date }: { start_date?: string; end_date?: string }) =>
  (!start_date && !end_date) || (Boolean(start_date) && Boolean(end_date) && start_date! <= end_date!);
const invalidDates = 'start_date 和 end_date 需要成对提供且按升序排列';
const searchOutput = { ...result, available_date: date, start_date: date, end_date: date, timezone: z.literal('Asia/Shanghai'),
  category_codes: z.array(id), keywords: z.array(z.string()) };

function readLingxi<T extends object>(tabId: string | undefined,
  read: (page: PageProbe, identity: PageIdentity, clean: (text: string) => string) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, selected, identity, stored) => {
    const sanitizer = createReportSanitizer(stored.cookies, [], xhsCredentialFields);
    const report = await read(page, identity, sanitizer.textWithJson);
    if (JSON.stringify(sanitizer.json(report)) !== JSON.stringify(report)) throw new CdpPageError('PAGE_READ_FAILED');
    return { platform, tab_id: selected, account_id: identity.accountId, brand_id: identity.brandId ?? null, ...report };
  }, isLingxiSearchPage));
}

export function registerXhsLingxiTools(server: McpServer): void {
  server.registerTool('xhs_lingxi_get_search_context', {
    description: '读取灵犀搜索洞察当前账号的授权类目、日查询日期边界及上下游词榜的排序和条数选项。',
    inputSchema: z.strictObject({ tab_id }),
    outputSchema: z.strictObject({ ...result, available_date: date.nullable(), earliest_daily_date: date.nullable(), max_day_window: z.number().int().positive(),
      categories: z.array(category), sort_indexes: z.array(z.strictObject(option)), top_sizes: z.array(z.strictObject(option)) }),
    annotations: { readOnlyHint: true },
  }, args => readLingxi(args.tab_id, readLingxiSearchContext));

  server.registerTool('xhs_lingxi_get_related_search_words', {
    description: '按授权类目或关键词读取灵犀的搜索上游词和下游词，默认截止到平台最新可用日。',
    inputSchema: z.strictObject({ ...searchInput, sort_index: id.optional(), top_size: id.optional(), brand_words_only: z.boolean().optional(),
    }).refine(validDates, invalidDates),
    outputSchema: z.strictObject({ ...searchOutput, sort_index: id, top_size: id, brand_words_only: z.boolean(),
      upstream: z.array(rankedRow), downstream: z.array(rankedRow) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...args }) => readLingxi(tab_id, (page, identity, clean) =>
    readLingxiRelatedWords(page, identity, clean, args)));

  server.registerTool('xhs_lingxi_list_search_words', {
    description: '读取灵犀授权类目的热门或飙升搜索词和长尾词，支持在有权限的类目按词属性筛选。',
    inputSchema: z.strictObject({ ...searchInput, ranking: ranking.optional(), top_size: id.optional(), structured: z.boolean().optional(),
      attribute_codes: z.array(id).min(1).max(50).refine(items => new Set(items).size === items.length).optional(),
    }).refine(validDates, invalidDates),
    outputSchema: z.strictObject({ ...searchOutput, ranking, structured: z.boolean(), top_size: id, top_sizes: z.array(z.strictObject(option)),
      attribute_codes: z.array(id), attributes: z.array(category), rows: z.array(rankedRow) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...args }) => readLingxi(tab_id, (page, identity, clean) => readLingxiSearchWords(page, identity, clean, args)));

  server.registerTool('xhs_lingxi_get_demand_attributes', {
    description: '读取灵犀需求属性的热度占比和趋势，可选择指标、一级或二级属性、指定属性和去年同期对照。',
    inputSchema: z.strictObject({ ...searchInput, dimension_index: id.optional(), attribute_level: attributeLevel.optional(),
      attribute_code: id.optional(), compare_last_year: z.boolean().optional() }).refine(validDates, invalidDates),
    outputSchema: z.strictObject({ ...searchOutput, dimension_index: id, attribute_level: attributeLevel, attribute_code: id.nullable(),
      compare_last_year: z.boolean(), proportions: z.strictObject({ title: chartTitle,
        groups: z.array(z.strictObject({ label: z.string().nullable(), rows: z.array(attributeRow) })) }),
      trends: z.strictObject({ title: chartTitle,
        series: z.array(z.strictObject({ label: z.string(), axis_name: z.string().nullable(), points: z.array(trendPoint) })) }) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...args }) => readLingxi(tab_id, (page, identity, clean) => readLingxiDemandAttributes(page, identity, clean, args)));
}

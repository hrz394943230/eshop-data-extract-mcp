import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { xhsCredentialFields, xhsNoteId } from '../cdp/xhs-note-page.js';
import { listPgyNotes, pgyCategoryFields, pgyMaxPage, pgyRole, readPgyKeywordHeat, readPgyNoteInteractions } from '../cdp/xhs-pgy.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'xhs_pgy';
const tab_id = z.string().min(1).max(128).optional();
const code = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_.:#-]{0,127}$/u);
const word = z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001f\u007f]+$/);
const date = z.iso.date();
const period = z.literal([7, 15, 30, 60, 90]);
const role = z.enum(['brand', 'agent']);
const note_id = z.string().regex(xhsNoteId);
const status = z.enum(['results', 'empty']);
const result = { platform: z.literal(platform), tab_id: z.string(), account_id: code, brand_id: code.nullable(), role, status };
const value = z.string().nullable();
const totals = { search_index: value, impressions: value, reads: value, engagements: value, notes: value, authors: value };
const noteMetrics = z.strictObject({ impressions: value, reads: value, likes: value, favorites: value, comments: value, shares: value, follows: value });
const masked_metrics = z.array(z.enum(['impressions', 'reads', 'likes', 'favorites', 'comments', 'shares', 'follows']));
const note = { note_id, title: z.string().nullable(), note_url: z.string().nullable(), metrics: noteMetrics, masked_metrics };
const option = z.strictObject({ code, label: z.string().nullable() });
const category = z.strictObject({ field: z.enum(pgyCategoryFields), code });

function readPgy<T extends object>(tabId: string | undefined, action: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, selectedTab, identity, stored) => {
    const sanitizer = createReportSanitizer(stored.cookies, [], xhsCredentialFields);
    const report = await action(page, identity, sanitizer.textWithJson);
    if (JSON.stringify(sanitizer.json(report)) !== JSON.stringify(report)) throw new CdpPageError('PAGE_READ_FAILED');
    return { platform, tab_id: selectedTab, account_id: identity.accountId, brand_id: identity.brandId ?? null, role: pgyRole(identity),
      ...report };
  }));
}

export function registerXhsPgyTools(server: McpServer): void {
  server.registerTool('xhs_pgy_get_keyword_heat', {
    description: '读取蒲公英内容广场单个关键词的搜索指数、关联传播和内容规模，以及日序列及其数据截止日。',
    inputSchema: z.strictObject({ tab_id, keyword: word.regex(/^[^,，]+$/), period_days: period.optional() }),
    outputSchema: z.strictObject({ ...result, keyword: z.string(), period_days: period, available_date: date.nullable(), timezone: z.literal('Asia/Shanghai'),
      totals: z.strictObject({ ...totals, likes: value, favorites: value, comments: value, shares: value, follows: value }),
      change_30d: z.strictObject(totals), daily_status: z.enum(['results', 'empty', 'unavailable', 'permission_denied']),
      daily: z.array(z.strictObject({ date, ...totals })) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, keyword, period_days = 90 }) => readPgy(tab_id, (page, identity, clean) =>
    readPgyKeywordHeat(page, identity, clean, keyword, period_days)));

  server.registerTool('xhs_pgy_list_notes', {
    description: '按内容广场可用榜型、类目、周期和排序分页读取蒲公英笔记及卡片互动指标。',
    inputSchema: z.strictObject({ tab_id, keyword: word.optional(), board: code.optional(), sort: code.optional(), period: code.optional(),
      category: category.optional(), page: z.number().int().positive().max(pgyMaxPage).optional() }),
    outputSchema: z.strictObject({ ...result, keyword: z.string(), board: code, sort: code, period: code, category: category.nullable(),
      boards: z.array(option), sorts: z.array(option), periods: z.array(option),
      categories: z.array(category.extend({ label: z.string().nullable(), parent_code: code.nullable() })),
      pagination: z.strictObject({ page: z.number().int().positive(), page_size: z.literal(34), total: z.number().int().nonnegative().nullable(),
        coverage: z.enum(['complete', 'partial', 'unknown']), has_next: z.boolean(), next_page: z.number().int().positive().nullable() }),
      rows: z.array(z.strictObject({ ...note, rank: z.number().int().positive(), note_type: z.enum(['image', 'video']).nullable(),
        author_name: z.string().nullable(), follower_count: value })) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...args }) => readPgy(tab_id, (page, identity, clean) => listPgyNotes(page, identity, clean, args)));

  server.registerTool('xhs_pgy_get_note_interactions', {
    description: '读取蒲公英有权限的单篇笔记曝光、阅读、点赞、收藏、评论、分享与关注指标。',
    inputSchema: z.strictObject({ tab_id, note_id }),
    outputSchema: z.strictObject({ ...result, ...note }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, note_id }) => readPgy(tab_id, (page, identity, clean) => readPgyNoteInteractions(page, identity, clean, note_id)));
}

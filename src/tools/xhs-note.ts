import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mapXhsComments, mapXhsNote, readXhsNote, xhsNoteId } from '../cdp/xhs-note-page.js';
import { pageToolResponse } from './browser-page.js';

const tabId = z.string().min(1).max(128);
const scope = { tab_id: tabId, note_id: z.string().regex(xhsNoteId), note_url: z.url(), platform: z.literal('xiaohongshu') };
const author = z.strictObject({ name: z.string().nullable(), user_id: z.string().regex(xhsNoteId).nullable() });
const date = z.string().nullable();
const count = z.string().nullable();

export function registerXhsNoteTools(server: McpServer): void {
  server.registerTool('xhs_read_current_note', {
    description: '读取本机 Chrome 已打开的小红书笔记，返回可见标题、正文、作者、图片及互动数。',
    inputSchema: z.strictObject({ tab_id: tabId.optional().describe('从 browser_list_tabs 获得的笔记标签 ID') }),
    outputSchema: z.strictObject({ ...scope, title: z.string().nullable(), body: z.string().nullable(), body_truncated: z.boolean(),
      note_type: z.enum(['image', 'video']).nullable(), author, published_at_text: date, image_urls: z.array(z.url()), images_truncated: z.boolean(),
      like_count_text: count, collect_count_text: count, comment_count_text: count }),
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => ({ platform: 'xiaohongshu' as const, ...await readXhsNote(args.tab_id, undefined, mapXhsNote) })));

  server.registerTool('xhs_read_current_note_comments', {
    description: '读取当前小红书笔记已加载的可见评论和已展开回复，并标记是否仍有更多内容。',
    inputSchema: z.strictObject({ tab_id: tabId.optional().describe('从 browser_list_tabs 获得的笔记标签 ID'),
      max_comments: z.number().int().min(1).max(100).default(30).describe('最多返回的评论及回复总数，默认 30') }),
    outputSchema: z.strictObject({ ...scope, status: z.enum(['results', 'empty', 'loading', 'login_required']), login_required: z.boolean(),
      truncated: z.boolean(), has_more: z.boolean().nullable(), comments: z.array(z.strictObject({ comment_id: z.string().regex(xhsNoteId),
        parent_comment_id: z.string().regex(xhsNoteId).nullable(), body: z.string().nullable(), body_truncated: z.boolean(), author,
        published_at_text: date, like_count_text: count })) }),
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => ({ platform: 'xiaohongshu' as const, ...await readXhsNote(args.tab_id, args.max_comments, mapXhsComments) })));
}

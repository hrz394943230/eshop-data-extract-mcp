import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { sanitizeStarContentLink } from '../cdp/taobao-star-content-links.js';
import { isTaobaoStarOrderList, readTaobaoStarOrders, taobaoStarIdPattern,
  taobaoStarPageSizes, taobaoStarRoleTypes } from '../cdp/taobao-star.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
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

function amountFen(value: string | null): number | null {
  if (value === null) return null;
  const [yuan, fraction = ''] = value.split('.');
  const fen = BigInt(yuan) * 100n + BigInt(fraction.padEnd(2, '0'));
  return fen <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(fen) : null;
}

export function registerTaobaoStarTools(server: McpServer): void {
  server.registerTool('taobao_star_list_orders', {
    description: '通过淘宝星河订单接口按页码、订单名称或编号和订单状态查询已登记资产账号的订单。',
    inputSchema: input, outputSchema: output, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withRegisteredMerchantSession(platform, args.tab_id, async (pageProbe, tab_id, identity, stored) => {
    if (!identity.businessId) throw new CdpPageError('AUTH_UNVERIFIED');
    const clean = starSanitizer(stored.redactionCookies);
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
}

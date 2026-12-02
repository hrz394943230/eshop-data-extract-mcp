import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readMerchantReport } from '../cdp/merchant-page.js';
import { merchantPlatforms } from '../cdp/merchant-platforms.js';
import { readReportPeriod, reportPeriodLabels } from '../cdp/report-period.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { parseSycmMetric } from '../cdp/sycm-metrics.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'taobao_affiliate_merchant';
const accountTitle = '账户明细';
const orderTitle = '结算订单明细';
const refundTitle = '维权退款订单明细';
const ownershipTitles = [...merchantPlatforms[platform].reportTitles, orderTitle, refundTitle];
const day = z.iso.date().refine(value => !value.startsWith('0000-'));
const fen = z.int().nullable();

export const affiliateSettlementInput = z.strictObject({
  tab_id: z.string().min(1).max(128).optional().describe('已登记的淘宝联盟商家中心 Chrome 标签 ID'),
  max_rows: z.int().min(1).max(200).optional().describe('当前页最多返回的可识别行数，默认 50'),
});
const reportOutput = z.strictObject({
  platform: z.literal(platform), tab_id: z.string(), account_id: z.string(), store_id: z.string().nullable(),
  report_title: z.string().nullable(), status: z.enum(['results', 'empty', 'unrecognized']),
  period_text: z.string().nullable(), start_date: day.nullable(), end_date: day.nullable(),
  skipped_rows: z.int().nonnegative(), truncated: z.boolean(),
  pagination: z.strictObject({ page: z.int().positive().nullable(), has_next: z.boolean().nullable() }).nullable(),
});
const accountOutput = reportOutput.extend({
  rows: z.array(z.strictObject({ settled_date: day, expense_fen: fen, commission_expense_fen: fen })),
});
const orderId = /^(?!0+$)\d{1,32}$/;
const ordersOutput = reportOutput.extend({
  rows: z.array(z.strictObject({
    settled_date: day, order_created_date: day.nullable(), order_id: z.string().regex(orderId).nullable(),
    plan_name: z.string().nullable(), item_name: z.string().nullable(), trade_fen: fen, commission_fen: fen,
    transaction_count: z.int().nonnegative().nullable(), commission_rate: z.number().min(0).max(1).nullable(),
  })),
});
const refundsOutput = reportOutput.extend({
  rows: z.array(z.strictObject({
    settled_date: day, order_id: z.string().regex(orderId).nullable(), trade_fen: fen,
    returned_commission_fen: fen, refund_status: z.string().nullable(),
  })),
});

const accountColumns = ['日期', '支出金额', '佣金支出'];
const tradeColumns = ['实际成交价格', '实际成交金额'];
const orderColumns = ['结算时间', '创建时间', '淘宝订单编号', '计划名称', '商品名称', ...tradeColumns, '成交笔数', '佣金比例', '佣金金额'];
const refundColumns = ['结算时间', '淘宝订单编号', '成交金额', '退回佣金', '退款状态'];
type TableCells = Record<string, string | undefined>;
type CleanText = (value: string) => string;
const money = /^(?:([+-])\s*[¥￥]?|[¥￥]\s*([+-])?)?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?\s*元?$/;
const maxFen = BigInt(Number.MAX_SAFE_INTEGER);

function readFen(display: string | undefined, clean: CleanText): number | null {
  if (!display || clean(display) !== display) return null;
  const match = money.exec(display);
  if (!match) return null;
  const [, leadingSign, currencySign, yuan, fraction = ''] = match;
  const magnitude = BigInt(yuan.replaceAll(',', '')) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (magnitude > maxFen) return null;
  const cents = Number((leadingSign ?? currencySign) === '-' ? -magnitude : magnitude);
  return clean(String(cents)) === String(cents) && clean(String(cents / 100)) === String(cents / 100) ? cents : null;
}

function safeDay(display: string | undefined, clean: CleanText): string | null {
  return display && clean(display) === display && day.safeParse(display).success ? display : null;
}

function businessText(display: string | undefined, clean: CleanText): string | null {
  const safe = display ? clean(display) : '';
  return safe && !/^(?:--|[—–-]|暂无数据|无数据|\[redacted\])$/.test(safe) ? safe : null;
}

function exactMetric(display: string | undefined, unit: 'orders' | 'ratio', clean: CleanText): number | null {
  if (!display || clean(display) !== display) return null;
  const amount = parseSycmMetric(display, unit);
  return amount !== null && clean(String(amount)) === String(amount) ? amount : null;
}

function readAccountRow(cells: TableCells, clean: CleanText) {
  const settled_date = safeDay(cells['日期'], clean);
  const expense_fen = readFen(cells['支出金额'], clean);
  const commission_expense_fen = readFen(cells['佣金支出'], clean);
  return settled_date && (expense_fen !== null || commission_expense_fen !== null)
    ? { settled_date, expense_fen, commission_expense_fen } : null;
}

function readOrderId(display: string | undefined, clean: CleanText): string | null {
  return display && clean(display) === display && orderId.test(display) ? display : null;
}

function readOrderRow(cells: TableCells, clean: CleanText) {
  const settled_date = safeDay(cells['结算时间'], clean);
  const order_id = readOrderId(cells['淘宝订单编号'], clean);
  const item_name = businessText(cells['商品名称'], clean);
  const tradeValues = tradeColumns.flatMap(label => cells[label] ? [readFen(cells[label], clean)] : []);
  const trade_fen = tradeValues.every(value => value === tradeValues[0]) ? tradeValues[0] ?? null : null;
  const commission_fen = readFen(cells['佣金金额'], clean);
  if (!settled_date || [order_id, item_name, trade_fen, commission_fen].every(value => value === null)) return null;
  return {
    settled_date, order_id, item_name, trade_fen, commission_fen,
    order_created_date: safeDay(cells['创建时间'], clean), plan_name: businessText(cells['计划名称'], clean),
    transaction_count: exactMetric(cells['成交笔数'], 'orders', clean),
    commission_rate: exactMetric(cells['佣金比例'], 'ratio', clean),
  };
}

function readRefundRow(cells: TableCells, clean: CleanText) {
  const settled_date = safeDay(cells['结算时间'], clean);
  const order_id = readOrderId(cells['淘宝订单编号'], clean);
  const trade_fen = readFen(cells['成交金额'], clean);
  const returned_commission_fen = readFen(cells['退回佣金'], clean);
  if (!settled_date || [order_id, trade_fen, returned_commission_fen].every(value => value === null)) return null;
  return { settled_date, order_id, trade_fen, returned_commission_fen,
    refund_status: businessText(cells['退款状态'], clean) };
}

async function readSettlementTable<Row extends { settled_date: string }>(
  args: z.infer<typeof affiliateSettlementInput>, title: string, columns: string[],
  project: (cells: TableCells, clean: CleanText) => Row | null,
) {
  return withRegisteredMerchantPage(platform, args.tab_id, async (page, tab_id, identity, stored) => {
    const report = await readMerchantReport(page, identity, [title], title, 200, false, {
      columns, includeDefaultColumns: false, contextLabels: reportPeriodLabels, strictContext: true, ownershipTitles, auditClippedText: true,
      checkDeclaredStore: true, declaredReportAccountAttributes: ['data-report-account-id', 'data-owner-account-id'],
    });
    const text = createReportSanitizer(stored.cookies).forClippedText(report.clippedText);
    const context = report.context ?? {};
    const period = readReportPeriod(Object.values(context).some(display => text(display) !== display) ? {} : context);
    const eligibleRows = report.rows.flatMap(cells => {
      const row = project(Object.fromEntries(report.columns.map((column, index) => [column, cells[index]])), text);
      if (row === null || (period.start_date !== null && row.settled_date < period.start_date) ||
          (period.end_date !== null && row.settled_date > period.end_date)) return [];
      return [row];
    });
    const rows = eligibleRows.slice(0, args.max_rows ?? 50);
    let pagination = report.pagination;
    if (pagination?.page != null && text(String(pagination.page)) !== String(pagination.page)) {
      pagination = pagination.has_next === null ? null : { page: null, has_next: pagination.has_next };
    }
    return {
      platform, tab_id, account_id: identity.accountId, store_id: identity.storeId ?? null,
      report_title: report.report_title, status: report.status === 'results' && !rows.length ? 'unrecognized' as const : report.status,
      ...period, rows, skipped_rows: report.rows.length - eligibleRows.length,
      truncated: report.truncated || rows.length < eligibleRows.length, pagination,
    };
  });
}

export function registerAffiliateSettlementTools(server: McpServer): void {
  server.registerTool('taobao_affiliate_merchant_read_current_account_detail', {
    description: '读取淘宝联盟商家中心当前页的账户明细，按日返回账户支出及佣金支出，以分为单位。',
    inputSchema: affiliateSettlementInput, outputSchema: accountOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => readSettlementTable(args, accountTitle, accountColumns, readAccountRow)));

  server.registerTool('taobao_affiliate_merchant_read_current_settled_orders', {
    description: '读取淘宝联盟商家中心当前页的结算订单明细，包含结算日期、订单、计划、商品、成交金额和佣金。',
    inputSchema: affiliateSettlementInput, outputSchema: ordersOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => readSettlementTable(args, orderTitle, orderColumns, readOrderRow)));

  server.registerTool('taobao_affiliate_merchant_read_current_refund_orders', {
    description: '读取淘宝联盟商家中心当前页的维权退款订单，返回结算日期、订单、成交金额、退回佣金和退款状态。',
    inputSchema: affiliateSettlementInput, outputSchema: refundsOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => readSettlementTable(args, refundTitle, refundColumns, readRefundRow)));
}

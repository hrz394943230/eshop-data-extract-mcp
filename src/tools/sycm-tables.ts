import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CdpPageError } from '../cdp/page-errors.js';
import { readMerchantReport } from '../cdp/merchant-page.js';
import { readReportPeriod, reportPeriodDisplayLabels } from '../cdp/report-period.js';
import { createReportSanitizer, sanitizeReportPagination } from '../cdp/report-sanitizer.js';
import { readSycmTableMetric } from '../cdp/sycm-metrics.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const trafficTitles = ['流量来源', '店铺来源', '商品来源'] as const;
const rankingTitle = ['商品排行'] as const;
const productIdLabels = ['商品ID', '商品 ID'];
const extraColumns = ['商品 ID', '商品浏览量', '支付买家数', '支付转化率', '支付件数', '商品加购人数'];
const totalLabel = /^(合计|总计|汇总)$/;
const emptyLabel = /^(?:--|[—–-]|暂无数据|无数据|没有数据|\[redacted\])[。！]?$/;
const numericItemId = /^(?!0+$)\d{1,32}$/;

const commonInput = z.strictObject({
  tab_id: z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的生意参谋标签 ID'),
  max_rows: z.int().min(1).max(200).optional().describe('最多返回多少个可识别的当前页数据行，默认 50'),
});
const trafficInput = commonInput.extend({
  report_title: z.enum(trafficTitles).optional().describe('多个流量来源报表同时可见时，指定页面标题'),
});

const value = z.union([z.number(), z.string()]).nullable();
const sharedMetrics = {
  visitor_count: value, page_views: value, product_views: value, paid_amount: value, paid_buyers: value,
  payment_conversion_rate: z.number().min(0).max(1).nullable(),
};
const commonOutput = z.strictObject({
  tab_id: z.string(), account_id: z.string(), store_id: z.string(), report_title: z.string().nullable(),
  status: z.enum(['results', 'empty', 'unrecognized']),
  period_text: z.string().nullable(), start_date: z.iso.date().nullable(), end_date: z.iso.date().nullable(),
  truncated: z.boolean(),
  pagination: z.strictObject({ page: z.int().positive().nullable(), has_next: z.boolean().nullable() }).nullable(),
});
const trafficOutput = commonOutput.extend({
  scope: z.enum(['store', 'item']).nullable(), item_id: z.string().regex(numericItemId).nullable(),
  rows: z.array(z.strictObject({ row_type: z.enum(['source', 'total']), source: z.string().nullable(), ...sharedMetrics })),
});
const rankingOutput = commonOutput.extend({
  rows: z.array(z.strictObject({
    rank: z.int().positive().nullable(), item_id: z.string().regex(numericItemId).nullable(), item_name: z.string().nullable(),
    ...sharedMetrics, paid_items: value, cart_people: value,
  })),
});

function oneValue(values: Record<string, string>, labels: readonly string[]): string | null {
  const observed = new Set(labels.map(label => values[label]).filter(value => value && !emptyLabel.test(value)));
  return observed.size === 1 ? [...observed][0] : null;
}

function productId(values: Record<string, string>): string | null {
  const itemId = oneValue(values, productIdLabels);
  return itemId && numericItemId.test(itemId) ? itemId : null;
}

function rowMetrics(row: Record<string, string>, clean: CleanText) {
  const paymentRate = readSycmTableMetric(row['支付转化率'], 'ratio', clean);
  return {
    visitor_count: readSycmTableMetric(row['访客数'], 'people', clean),
    page_views: readSycmTableMetric(row['浏览量'], 'views', clean),
    product_views: readSycmTableMetric(row['商品浏览量'], 'views', clean),
    paid_amount: readSycmTableMetric(row['支付金额'], 'CNY', clean),
    paid_buyers: readSycmTableMetric(row['支付买家数'], 'people', clean),
    payment_conversion_rate: typeof paymentRate === 'number' ? paymentRate : null,
  };
}

type ReportRow = Record<string, string>;
type CleanText = (value: string) => string;

function trafficRow(row: ReportRow, verified: ReportRow, clean: CleanText) {
  const hasSourceColumn = Object.hasOwn(row, '来源') || Object.hasOwn(row, '流量来源');
  const source = oneValue(row, hasSourceColumn ? ['来源', '流量来源'] : ['渠道']);
  if (!source) return null;
  const total = totalLabel.test(source);
  const label = clean(source);
  if (!total && (!label || emptyLabel.test(label) || totalLabel.test(label))) return null;
  return { row_type: total ? 'total' as const : 'source' as const, source: total ? null : label, ...rowMetrics(verified, clean) };
}

function rankingRow(row: ReportRow, verified: ReportRow, clean: CleanText) {
  const id = productId(row);
  const item_id = id && clean(id) === id ? id : null;
  const name = oneValue(row, ['商品名称', '商品']);
  const label = name ? clean(name) : '';
  const item_name = label && !emptyLabel.test(label) ? label : null;
  if (!item_id && (!item_name || totalLabel.test(item_name))) return null;
  const rank = Number(/^(?:第\s*)?(\d+)(?:\s*名)?$/.exec(verified['排名'] ?? '')?.[1]);
  return {
    rank: Number.isSafeInteger(rank) && rank > 0 && clean(String(rank)) === String(rank) ? rank : null,
    item_id, item_name, ...rowMetrics(verified, clean),
    paid_items: readSycmTableMetric(verified['支付件数'], 'items', clean),
    cart_people: readSycmTableMetric(oneValue(verified, ['商品加购人数', '加购人数']) ?? undefined, 'people', clean),
  };
}

async function readSycmTable<Row>(
  args: z.infer<typeof trafficInput>, titles: readonly string[], project: (row: ReportRow, verified: ReportRow, clean: CleanText) => Row | null,
) {
  return withRegisteredMerchantPage('sycm', args.tab_id, async (page, tab_id, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    // The DOM reader bounds the candidate scan. The caller's limit applies after identity checks and projection.
    const table = await readMerchantReport(page, identity, titles, args.report_title, 200, true, {
      columns: extraColumns,
      contextLabels: [...reportPeriodDisplayLabels, ...productIdLabels],
      shellOnly: true,
      checkDeclaredStore: true,
    });
    const { text } = createReportSanitizer(stored.cookies);
    const rawContext = table.context ?? {};
    const context = Object.values(rawContext).some(display => text(display) !== display) ? {} : rawContext;
    const eligibleRows = table.rows.flatMap(row => {
      const cells = table.columns.map((column, index) => [column, row[index]] as const);
      const projected = project(Object.fromEntries(cells),
        Object.fromEntries(cells.filter(([, display]) => text(display) === display)), text);
      return projected === null ? [] : [projected];
    });
    const rows = eligibleRows.slice(0, args.max_rows ?? 50);
    return {
      context,
      result: {
        tab_id, account_id: identity.accountId, store_id: identity.storeId, report_title: table.report_title,
        status: table.status === 'results' && !rows.length ? 'unrecognized' as const : table.status,
        ...readReportPeriod(context), rows, truncated: table.truncated || rows.length < table.rows.length,
        pagination: sanitizeReportPagination(table.pagination, text),
      },
    };
  });
}

export function registerSycmTableTools(server: McpServer): void {
  server.registerTool('sycm_read_current_traffic_sources', {
    description: '读取生意参谋当前流量来源表中已加载的渠道、指标、统计周期和分页。',
    inputSchema: trafficInput, outputSchema: trafficOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => {
    const { result, context } = await readSycmTable(args, trafficTitles, trafficRow);
    const scope = result.report_title === '店铺来源' ? 'store' : result.report_title === '商品来源' ? 'item' : null;
    return { ...result, scope, item_id: scope === 'store' ? null : productId(context) };
  }));

  server.registerTool('sycm_read_current_product_ranking', {
    description: '读取生意参谋当前商品排行的可见排名、商品指标、统计周期和分页。',
    inputSchema: commonInput, outputSchema: rankingOutput, annotations: { readOnlyHint: true },
  }, args => pageToolResponse(async () => (await readSycmTable(args, rankingTitle, rankingRow)).result));
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readMerchantMetricCards } from '../cdp/merchant-page.js';
import { readReportPeriod, reportPeriodDisplayLabels } from '../cdp/report-period.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { readSycmMetricQuantity, safeSycmMetricQuantity } from '../cdp/sycm-metrics.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const overviewTitles = {
  realtime: ['实时概况'],
  overview: ['整体看板', '经营概况'],
  transactions: ['交易总览'],
} as const;
const aliasesByTitle = { 交易总览: ['交易概况'], 整体看板: ['经营概况'], 经营概况: ['整体看板'] } as const;
const views = Object.keys(overviewTitles) as Array<keyof typeof overviewTitles>;
const metricDefinitions = [
  ['支付金额', 'paid_amount', 'CNY'],
  ['访客数', 'visitor_count', 'people'],
  ['浏览量', 'page_views', 'views'],
  ['支付订单数', 'paid_orders', 'orders'],
  ['支付买家数', 'paid_buyers', 'people'],
  ['支付转化率', 'payment_conversion_rate', 'ratio'],
  ['客单价', 'paid_per_buyer', 'CNY'],
  ['成功退款金额', 'successful_refund_amount', 'CNY'],
] as const;
const labelsByTitle = Object.fromEntries(views.flatMap(view => overviewTitles[view].map(title => [title,
  metricDefinitions.filter(([label]) => label !== '成功退款金额' || view === 'overview').map(([label]) => label),
] as const)));
const unavailableMetricText = /^(?:暂无数据|--|—|–)$/;

const input = z.strictObject({
  tab_id: z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的生意参谋标签 ID'),
  view: z.enum(views).optional().describe('选择实时概况、经营看板或交易总览。页面只有一个时可省略'),
});

const output = z.strictObject({
  tab_id: z.string(),
  account_id: z.string(),
  store_id: z.string().nullable(),
  view: z.enum(views).nullable(),
  report_title: z.string().nullable(),
  status: z.enum(['results', 'empty', 'unrecognized']),
  period_text: z.string().nullable(),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
  metrics: z.array(z.strictObject({
    metric: z.enum(metricDefinitions.map(([, metric]) => metric)),
    value: z.number().nullable(),
    unit: z.enum(['CNY', 'people', 'views', 'orders', 'ratio']),
    display: z.string(),
  })),
});

export function registerSycmOverviewTool(server: McpServer): void {
  server.registerTool('sycm_read_current_shop_overview', {
    description: '读取当前生意参谋页面的实时概况、经营看板或交易总览指标卡。',
    inputSchema: input,
    outputSchema: output,
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => withRegisteredMerchantPage('sycm', args.tab_id, async (page, tab_id, identity, stored) => {
    const titles = args.view ? overviewTitles[args.view] : Object.values(overviewTitles).flat();
    const cards = await readMerchantMetricCards(page, identity, titles, labelsByTitle, reportPeriodDisplayLabels, aliasesByTitle);
    const { text } = createReportSanitizer(stored.cookies);
    const values = Object.fromEntries(Object.entries(cards.values).filter(([, value]) => text(value) === value));
    const periodChanged = reportPeriodDisplayLabels.some(label => Object.hasOwn(cards.values, label) && !Object.hasOwn(values, label));
    const view = views.find(key => overviewTitles[key].some(title => title === cards.reportTitle)) ?? null;
    const metrics = metricDefinitions.flatMap(([label, metric, unit]) => {
      const display = values[label];
      if (!display) return [];
      const quantity = readSycmMetricQuantity(display, unit);
      if (!quantity) return unavailableMetricText.test(display) ? [{ metric, unit, display, value: null }] : [];
      if (!safeSycmMetricQuantity(quantity, text)) return [];
      return [{ metric, unit, display, value: quantity.value }];
    });
    const empty = cards.hasEmptyState && metrics.every(({ display }) => unavailableMetricText.test(display));
    return {
      tab_id, account_id: identity.accountId, store_id: identity.storeId ?? null, view,
      report_title: cards.reportTitle,
      status: empty ? 'empty' : metrics.length ? 'results' : 'unrecognized',
      ...readReportPeriod(periodChanged || cards.contextAmbiguous ? {} : values), metrics: empty ? [] : metrics,
    };
  })));
}

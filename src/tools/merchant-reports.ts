import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { sycmSpec } from '../cdp/merchant-platforms.js';
import { readMerchantReport } from '../cdp/merchant-page.js';
import { readReportPeriod, reportPeriodLabels } from '../cdp/report-period.js';
import { createReportSanitizer, sanitizeReportPagination } from '../cdp/report-sanitizer.js';
import { captureMerchantPlatformSession, withRegisteredMerchantPage } from '../cookie/manager.js';
import { withOutputFormat } from '../output-format.js';
import { pageToolResponse } from './browser-page.js';

const tabId = z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的商家标签 ID');
const reportInput = z.strictObject({
  tab_id: tabId,
  report_title: z.string().trim().min(1).max(240).optional().describe('当前页有多张报表时填写页面上的报表标题'),
  max_rows: z.int().min(1).max(200).optional().describe('最多返回多少行，默认 50'),
});
const reportOutput = z.strictObject({
  platform: z.literal('sycm'),
  tab_id: z.string(),
  account_id: z.string(),
  store_id: z.string().nullable(),
  report_title: z.string().nullable(),
  status: z.enum(['results', 'empty', 'unrecognized']),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  truncated: z.boolean(),
  pagination: z.strictObject({ page: z.int().positive().nullable(), has_next: z.boolean().nullable() }).nullable(),
  period_text: z.string().optional().describe('从所选报表区域明确读取的统计周期'),
  start_date: z.iso.date().nullable().optional().describe('明确的开始日期，统计周期仅显示相对日期时为 null'),
  end_date: z.iso.date().nullable().optional().describe('明确的结束日期，统计周期仅显示相对日期时为 null'),
});

async function currentReport(platform: 'sycm', args: z.infer<typeof reportInput>) {
  return withRegisteredMerchantPage(platform, args.tab_id,
    async (page, tab_id, identity, stored) => {
      const spec = sycmSpec;
      const { context = {}, pagination, ...report } = await readMerchantReport(
        page, identity, spec.reportTitles, args.report_title, args.max_rows ?? 50, platform === 'sycm',
        { columns: [], contextLabels: reportPeriodLabels, strictContext: false,
          shellOnly: true, checkDeclaredStore: true, entityStoreReports: spec.entityStoreReports,
          columnsByReport: spec.columnsByReport },
      );
      const { text } = createReportSanitizer(stored.cookies);
      const period = readReportPeriod(Object.values(context).some(display => text(display) !== display) ? {} : context);
      return { platform, tab_id, account_id: identity.accountId, store_id: identity.storeId ?? null,
        ...report, pagination: sanitizeReportPagination(pagination, text), rows: report.rows.map(row => row.map(text)),
        ...(period.period_text !== null ? period : {}) };
    });
}

export function registerMerchantReportTools(server: McpServer): void {
  server.registerTool('merchant_platform_login', {
    description: '登记已在 Chrome 登录的商家平台页面。凭据由本机统一 Cookie 管理器保存。',
    inputSchema: z.strictObject({ platform: z.literal('sycm'), tab_id: tabId }),
  }, withOutputFormat(args => captureMerchantPlatformSession(args.platform, args.tab_id), { module: 'cookie' }));

  server.registerTool('sycm_read_current_report', {
    description: '读取生意参谋当前页可见报表。',
    inputSchema: reportInput,
    outputSchema: reportOutput,
    annotations: { readOnlyHint: true },
  }, args => pageToolResponse(() => currentReport('sycm', args)));
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { merchantPlatformIds, merchantPlatforms, type MerchantPlatformId } from '../cdp/merchant-platforms.js';
import { readMerchantReport } from '../cdp/merchant-page.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { readReportPeriod, reportPeriodLabels } from '../cdp/report-period.js';
import { createReportSanitizer, sanitizeReportPagination } from '../cdp/report-sanitizer.js';
import { canReadLingxiSearchReport, isLingxiSearchPage } from '../cdp/xhs-lingxi.js';
import { xhsCredentialFields } from '../cdp/xhs-note-page.js';
import { captureMerchantPlatformSession, withRegisteredMerchantPage } from '../cookie/manager.js';
import { withOutputFormat } from '../output-format.js';
import { pageToolResponse } from './browser-page.js';

import { groupPlatformIds, loginGroups, loginMerchantGroup } from '../cookie/group-login.js';

const tabId = z.string().min(1).max(128).optional().describe('从 browser_list_tabs 获取的商家标签 ID');
const reportInput = z.strictObject({
  tab_id: tabId,
  report_title: z.string().trim().min(1).max(240).optional().describe('当前页有多张报表时填写页面上的报表标题'),
  max_rows: z.int().min(1).max(200).optional().describe('最多返回多少行，默认 50'),
});
const reportOutput = z.strictObject({
  platform: z.enum(merchantPlatformIds),
  tab_id: z.string(),
  account_id: z.string(),
  store_id: z.string().nullable(),
  brand_id: z.string().nullable().optional(),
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

async function currentReport(platform: MerchantPlatformId, args: z.infer<typeof reportInput>) {
  return withRegisteredMerchantPage(platform, args.tab_id,
    async (page, tab_id, identity, stored) => {
      const spec = merchantPlatforms[platform];
      const douyin = platform === 'douyin_compass' || platform === 'douyin_shop' || platform === 'douyin_qianchuan';
      const xiaohongshu = platform === 'xhs_pgy' || platform === 'xhs_lingxi';
      const brandScoped = xiaohongshu || platform === 'taobao_databank';
      const affiliatePartner = platform === 'taobao_affiliate_partner';
      const taobaoSeller = platform === 'taobao_affiliate_merchant' || platform === 'taobao_live';
      const protectRenderedText = brandScoped || affiliatePartner || taobaoSeller;
      if (platform === 'douyin_shop' && identity.authorizationScope === 'self') throw new CdpPageError('PERMISSION_DENIED');
      if (platform === 'xhs_lingxi' && !canReadLingxiSearchReport(identity)) throw new CdpPageError('PERMISSION_DENIED');
      if (platform === 'taobao_databank' && !identity.brandId) throw new CdpPageError('AUTH_UNVERIFIED');
      const { context = {}, pagination, clippedText, ...report } = await readMerchantReport(
        page, identity, spec.reportTitles, args.report_title, args.max_rows ?? 50, platform === 'sycm',
        { columns: [], contextLabels: reportPeriodLabels, strictContext: 'strictReportContext' in spec && spec.strictReportContext,
          platformVerifiedStore: douyin || platform === 'pdd_shop' || platform === 'jd_shop' || platform === 'pdd_ads',
          platformVerifiedBusiness: platform === 'jd_shop',
          platformVerifiedIdentity: (platform === 'jd_shangzhi' && !!identity.authorizationScope) ||
            (platform === 'jd_jzt' && !!identity.masterAccountId) || (platform === 'jd_shop' && !!identity.businessId) ||
            (platform === 'pdd_ads' && identity.authorizationScope === 'promotion_mall') || brandScoped,
          shellOnly: platform === 'sycm' ? true : undefined,
          checkDeclaredStore: douyin || platform === 'sycm' || platform === 'jd_shangzhi' || platform === 'jd_shop' ||
            platform === 'pdd_shop' || platform === 'pdd_ads' || taobaoSeller,
          checkDeclaredBusiness: platform === 'jd_shangzhi' || platform === 'jd_shop',
          checkReportBrand: brandScoped,
          auditClippedText: protectRenderedText,
          declaredReportAccountAttributes: platform === 'jd_jzt' ? ['data-report-account-id', 'data-owner-advertiser-id'] :
            protectRenderedText ? ['data-report-account-id','data-owner-account-id'] : undefined,
          reportAccountAttribute: platform === 'douyin_qianchuan' ? 'data-advertiser-id' :
            affiliatePartner || (xiaohongshu && !identity.brandId) ? 'data-report-account-id' : undefined,
          entityStoreReports: 'entityStoreReports' in spec ? spec.entityStoreReports : undefined,
          columnsByReport: 'columnsByReport' in spec ? spec.columnsByReport : undefined },
      );
      const sanitizer = createReportSanitizer(stored.cookies, [], xiaohongshu ? xhsCredentialFields : []);
      const text = protectRenderedText ? sanitizer.forClippedText(clippedText) :
        platform === 'pdd_ads' || platform === 'pdd_shop' ? sanitizer.textWithJson : sanitizer.text;
      const period = readReportPeriod(Object.values(context).some(display => text(display) !== display) ? {} : context);
      const data = { ...report, pagination: sanitizeReportPagination(pagination, text), rows: report.rows.map(row => row.map(text)),
        ...(period.period_text !== null ? period : {}) };
      if (protectRenderedText && JSON.stringify(sanitizer.json(data)) !== JSON.stringify(data)) throw new CdpPageError('PAGE_READ_FAILED');
      return { platform, tab_id, account_id: identity.accountId, store_id: identity.storeId ?? null,
        ...(brandScoped ? { brand_id: identity.brandId ?? null } : {}), ...data };
    }, platform === 'xhs_lingxi' ? isLingxiSearchPage : undefined);
}

export function registerMerchantReportTools(server: McpServer): void {
  server.registerTool('merchant_group_login', {
    outputSchema: z.strictObject({
      group: z.enum(loginGroups), success: z.boolean(), status: z.enum(['ready', 'partial', 'action_required']), message: z.string(),
      platforms: z.array(z.strictObject({
        platform: z.enum(groupPlatformIds), tab_id: z.string().optional(),
        status: z.enum(['ready', 'needs_login', 'needs_verification', 'permission_denied', 'needs_selection', 'unverified', 'error']),
        identity: z.strictObject({ accountId: z.string(), masterAccountId: z.string().optional(), businessId: z.string().optional(),
          storeId: z.string().optional(), brandId: z.string().optional(), authorizationScope: z.string().optional() }).optional(),
        code: z.string().optional(), message: z.string(),
      })),
      pending_platforms: z.array(z.enum(groupPlatformIds)), tab_ids: z.record(z.string(), z.string()),
    }),
    description: '统一商家登录：抖店/罗盘/千川或淘宝天猫后台在同一 Chrome 中复用官方登录态，各自核验并登记。首次打开扫码页后返回，扫码完成用相同参数重试。支持部分成功，不包含淘宝买家账号。',
    inputSchema: z.strictObject({
      group: z.enum(loginGroups),
      primary_platform: z.enum(groupPlatformIds).optional().describe('首先登录的平台，默认抖店或生意参谋'),
      platforms: z.array(z.enum(groupPlatformIds)).min(1).max(12).optional().describe('要联动的平台，默认当前体系全部已接入后台'),
      tab_ids: z.partialRecord(z.enum(groupPlatformIds), z.string().min(1).max(128)).optional().describe('指定各平台标签；可回传上次结果以继续登录'),
    }),
  }, args => pageToolResponse(() => loginMerchantGroup(args)));

  server.registerTool('merchant_platform_login', {
    description: '登记已在 Chrome 登录的商家平台页面。凭据由本机统一 Cookie 管理器保存。',
    inputSchema: z.strictObject({ platform: z.enum(merchantPlatformIds), tab_id: tabId }),
  }, withOutputFormat(args => captureMerchantPlatformSession(args.platform, args.tab_id), { module: 'cookie' }));

  for (const platform of merchantPlatformIds) {
    if (!merchantPlatforms[platform].reportTitles.length) continue;
    server.registerTool(`${platform}_read_current_report`, {
      description: `读取${merchantPlatforms[platform].name}当前页可见报表，保留列名、已加载行，以及可以明确归属的统计周期和分页。`,
      inputSchema: reportInput,
      outputSchema: reportOutput,
      annotations: { readOnlyHint: true },
    }, args => pageToolResponse(() => currentReport(platform, args)));
  }
}

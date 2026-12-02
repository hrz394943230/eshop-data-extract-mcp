import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { isJztHome, jztIdentityOutput, jztSpendAmountPattern, jztSpendPresets, readJztSpend } from '../cdp/jd-jzt.js';
import { isJztFinance, jztReportDimension, jztStorePromotionPage } from '../cdp/jd-jzt-report-page.js';
import { jztKuaicheOrdersOutput, jztReportInputs, jztReportOutput, listJztKuaicheOrders, readJztReport } from '../cdp/jd-jzt-report.js';
import { jztConsumptionDetailInput, jztConsumptionDetailOutput, jztConsumptionOutput, jztConsumptionPagination,
  readJztConsumption, readJztConsumptionDetail } from '../cdp/jd-jzt-consumption.js';
import { jztSwaReportPage } from '../cdp/jd-jzt-swa-page.js';
import { jztOffsitePage } from '../cdp/jd-jzt-offsite-page.js';
import { listOffsiteAttributedOrders, offsiteOrderOutput, offsitePerformanceOutput, offsiteReportScope,
  readOffsitePerformance } from '../cdp/jd-jzt-offsite.js';
import { listSwaAttributedOrders, readSwaPerformance, swaOrderOutput, swaPerformanceOutput,
  swaReportInput, swaReportScope, type SwaReportType } from '../cdp/jd-jzt-swa.js';
import { listStorePromotionDetails, readStorePromotionOverview, readStorePromotionTrend, storePromotionInput,
  storePromotionListOutput, storePromotionOverviewOutput, storePromotionScope, storePromotionTrendOutput } from '../cdp/jd-jzt-store-promotion.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantPage } from '../cookie/manager.js';
import { getPlatform } from '../cookie/platform-registry.js';
import { requireMerchantCookieScope } from '../cookie/platforms/merchant-report.js';
import { storedAccountIdPattern } from '../cookie/types.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'jd_jzt';
const tab_id = z.string().min(1).max(128).optional();
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const account = z.string().regex(storedAccountIdPattern);
const context = { platform: z.literal(platform), tab_id: z.string(), account_id: account, master_account_id: account };
const amount = z.string().regex(jztSpendAmountPattern).nullable();
const currentReports = {
  account: '账户', plan: '推广计划', unit: '推广单元', creative: '创意', keyword: '关键词',
  crowd: '人群', product_targeting: '商品定向', traffic_package: '流量包', store: '门店',
} as const;
const swaReports: Record<SwaReportType, string> = { account: '账户', single: '单品推广', new_product: '新品推广', whole_shop: '全店推广' };

function readJzt<T extends object>(tabId: string | undefined, action: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity), ...await action(page, identity, createReportSanitizer(stored.cookies).text),
  }), isJztHome));
}

function readStorePromotion<T extends object>(tabId: string | undefined,
  action: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string) => Promise<T>) {
  return pageToolResponse(() => withRegisteredMerchantPage(platform, tabId, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity), ...await action(page, identity, createReportSanitizer(stored.cookies).text),
  }), url => jztStorePromotionPage(url) !== undefined));
}

export function registerJdJztTools(server: McpServer): void {
  server.registerTool('jd_jzt_get_account_context', {
    description: '核对京准通首页、消费记录、快车、全站营销或站外广告报表的当前广告账号及其所属主账号。需已通过 merchant_platform_login 登记。',
    inputSchema: z.strictObject({ tab_id }),
    outputSchema: z.strictObject(context),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (_page, selectedTab, identity) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
  }), url => isJztHome(url) || isJztFinance(url) || jztReportDimension(url) !== undefined ||
    jztSwaReportPage(url) !== undefined || jztOffsitePage(url) !== undefined || jztStorePromotionPage(url) !== undefined)));

  server.registerTool('jd_jzt_get_spend_overview', {
    description: '读取京准通首页所选广告账号的总花费及快车、全站营销、站外广告花费，默认取北京时间当天。',
    inputSchema: z.strictObject({ tab_id, period: z.enum(jztSpendPresets).optional(), start_date: date.optional(), end_date: date.optional() })
      .refine(({ period, start_date, end_date }) => Boolean(start_date) === Boolean(end_date) && !(period && start_date),
        '传入 period，或同时传入 start_date 和 end_date'),
    outputSchema: z.strictObject({ ...context, start_date: date, end_date: date, requested_through: z.iso.datetime({ offset: true }),
      timezone: z.literal('Asia/Shanghai'), currency: z.literal('CNY'), status: z.enum(['results', 'empty']), total_spend: amount,
      product_spend: z.strictObject({ kuaiche: amount, whole_site_marketing: amount, offsite_ads: amount }) }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => readJzt(tab_id, (page, identity, clean) => readJztSpend(page, identity, input, clean)));

  server.registerTool('jd_jzt_list_consumption_records', {
    description: '读取京准通财务记录中当前消费记录的明细和筛选合计。沿用页面选择的产品线、资金类型、账号、日期口径及其他筛选，可指定分页。',
    inputSchema: z.strictObject(jztConsumptionPagination).partial().extend({ tab_id }),
    outputSchema: z.strictObject({ ...context, ...jztConsumptionOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await readJztConsumption(page, identity, input, createReportSanitizer(stored.cookies).text),
  }), isJztFinance)));

  server.registerTool('jd_jzt_get_consumption_record_detail', {
    description: '在京准通消费记录当前筛选中核验指定流水，并读取广告计费明细或消息营销订单号。需页面有查看详情入口。',
    inputSchema: z.strictObject({ tab_id, ...jztConsumptionDetailInput }),
    outputSchema: z.strictObject({ ...context, ...jztConsumptionDetailOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await readJztConsumptionDetail(page, identity, input, createReportSanitizer(stored.cookies).text,
      () => requireMerchantCookieScope(getPlatform(platform), page, selectedTab, identity, stored)),
  }), isJztFinance)));

  for (const dimension of Object.keys(currentReports) as Array<keyof typeof currentReports>) {
    server.registerTool(`jd_jzt_read_kuaiche_${dimension}_report`, {
      description: `读取京准通快车${currentReports[dimension]}报表。沿用当前标签的日期、归因、筛选、指标和排序，可指定页码。`,
      inputSchema: z.strictObject({ tab_id, ...jztReportInputs }),
      outputSchema: z.strictObject({ ...context, dimension: z.literal(dimension), ...jztReportOutput(dimension) }),
      annotations: { readOnlyHint: true },
    }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
      platform, tab_id: selectedTab, ...jztIdentityOutput(identity), dimension,
      ...await readJztReport(page, identity, dimension, input, createReportSanitizer(stored.cookies).text),
    }), url => jztReportDimension(url) === dimension)));
  }

  server.registerTool('jd_jzt_list_kuaiche_attributed_orders', {
    description: '读取京准通快车订单明细报表的逐 SKU 归因订单。沿用页面选择的广告账号、日期、归因及订单筛选，可指定页码。',
    inputSchema: z.strictObject({ tab_id, ...jztReportInputs }),
    outputSchema: z.strictObject({ ...context, ...jztKuaicheOrdersOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await listJztKuaicheOrders(page, identity, input, createReportSanitizer(stored.cookies).text),
  }), url => jztReportDimension(url) === 'orderEffect')));

  server.registerTool('jd_jzt_get_store_promotion_overview', {
    description: '读取京准通门店推广报表的汇总指标，沿用页面日期、城市或门店、推广产品、资金和账户范围。',
    inputSchema: z.strictObject({ tab_id }),
    outputSchema: z.strictObject({ ...context, ...storePromotionScope, ...storePromotionOverviewOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => readStorePromotion(tab_id, readStorePromotionOverview));

  server.registerTool('jd_jzt_get_store_promotion_trend', {
    description: '读取京准通门店推广报表的原始趋势点。单日按小时，多日按天，沿用页面筛选。',
    inputSchema: z.strictObject({ tab_id }),
    outputSchema: z.strictObject({ ...context, ...storePromotionScope, ...storePromotionTrendOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id }) => readStorePromotion(tab_id, readStorePromotionTrend));

  server.registerTool('jd_jzt_list_store_promotion_details', {
    description: '沿用京准通门店推广报表当前的按天、按计划或按门店分组与筛选，读取平台明细分页。',
    inputSchema: z.strictObject({ tab_id, ...storePromotionInput }),
    outputSchema: z.strictObject({ ...context, ...storePromotionScope, ...storePromotionListOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => readStorePromotion(tab_id, (page, identity, clean) => listStorePromotionDetails(page, identity, input, clean)));

  for (const reportType of Object.keys(swaReports) as SwaReportType[]) {
    server.registerTool(`jd_jzt_read_swa_${reportType}_report`, {
      description: `读取京准通全站营销${swaReports[reportType]}报表，沿用当前页面的日期、归因和业务筛选，可指定页码。`,
      inputSchema: z.strictObject({ tab_id, ...swaReportInput }),
      outputSchema: z.strictObject({ ...context, report_type: z.literal(reportType), ...swaReportScope, ...swaPerformanceOutput }),
      annotations: { readOnlyHint: true },
    }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
      platform, tab_id: selectedTab, ...jztIdentityOutput(identity), report_type: reportType,
      ...await readSwaPerformance(page, identity, reportType, input, createReportSanitizer(stored.cookies).text),
    }), url => jztSwaReportPage(url) === 'account')));
  }

  server.registerTool('jd_jzt_list_swa_attributed_orders', {
    description: '读取京准通全站营销效果报表的当前推广归因订单行，沿用页面的单品、新品或全店推广及日期、归因、SKU 或 SPU 筛选。',
    inputSchema: z.strictObject({ tab_id, ...swaReportInput }),
    outputSchema: z.strictObject({ ...context, ...swaReportScope, ...swaOrderOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await listSwaAttributedOrders(page, identity, input, createReportSanitizer(stored.cookies).text),
  }), url => jztSwaReportPage(url) === 'effect')));

  server.registerTool('jd_jzt_read_offsite_account_report', {
    description: '读取京准通站外广告账户报表当前维度的明细和平台汇总，沿用媒体、日期、对比期和筛选。',
    inputSchema: z.strictObject({ tab_id, ...jztReportInputs }),
    outputSchema: z.strictObject({ ...context, ...offsiteReportScope, ...offsitePerformanceOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await readOffsitePerformance(page, identity, input, createReportSanitizer(stored.cookies).text),
  }), url => jztOffsitePage(url)?.view === 'account')));

  server.registerTool('jd_jzt_list_offsite_attributed_orders', {
    description: '读取京准通站外广告效果报表的逐 SKU 归因订单行，沿用当前媒体、日期和归因口径。',
    inputSchema: z.strictObject({ tab_id, ...jztReportInputs }),
    outputSchema: z.strictObject({ ...context, ...offsiteReportScope, ...offsiteOrderOutput }),
    annotations: { readOnlyHint: true },
  }, ({ tab_id, ...input }) => pageToolResponse(() => withRegisteredMerchantPage(platform, tab_id, async (page, selectedTab, identity, stored) => ({
    platform, tab_id: selectedTab, ...jztIdentityOutput(identity),
    ...await listOffsiteAttributedOrders(page, identity, input, createReportSanitizer(stored.cookies).text),
  }), url => jztOffsitePage(url)?.view === 'effect')));
}

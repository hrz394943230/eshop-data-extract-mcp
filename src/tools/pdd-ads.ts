import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { isPddAdsGoodsPromotion, isPddAdsLedger, isPddAdsLiveManagement, isPddAdsLivePromotion, isPddAdsPromotionDetail, isPddAdsReport, pddAdsDailyLedgerOutput,
  pddAdsDetailOutput, pddAdsIdentitySchema, pddAdsMonthlyLedgerOutput, pddAdsOverviewOutput, pddAdsReportInput, pddAdsUnitInput,
  pddAdsLiveDetailSessionsInput, pddAdsLiveDetailSessionsOutput, pddAdsLiveDiagnosisOutput, pddAdsLiveManagementDetailOutput, pddAdsLiveManagementInput,
  pddAdsLiveLogsInput, pddAdsLiveLogsOutput, pddAdsLiveManagementOutput, pddAdsLiveOverviewOutput, pddAdsLivePerformanceOutput,
  pddAdsLiveSessionOutput, pddAdsLiveUnitOutput, pddAdsUnitOutput,
  readPddAdsAccount, readPddAdsDailyLedger, readPddAdsLiveDetailSessions, readPddAdsLiveDiagnosis, readPddAdsLiveManagementDetail,
  readPddAdsLiveLogs, readPddAdsLivePerformance, readPddAdsLivePromotion,
  readPddAdsMonthlyLedger, readPddAdsPromotion } from '../cdp/pdd-ads.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { readPddReport } from './pdd-report.js';

const platform = 'pdd_ads';
const tab_id = z.string().min(1).max(128).optional();
const context = { platform: z.literal(platform), tab_id: z.string() };
const annotations = { readOnlyHint: true };
const fullDatePair = ({start_date, end_date}: {start_date?: string; end_date?: string}) => Boolean(start_date) === Boolean(end_date);

function read<T extends object>(tabId: string | undefined,
  report: (page: PageProbe, identity: PageIdentity, clean: (value: string) => string, cleanJson: (value: unknown) => unknown) => Promise<T>,
  acceptsPage = isPddAdsGoodsPromotion) {
  return readPddReport(platform, tabId, report, acceptsPage);
}

export function registerPddAdsTools(server: McpServer): void {
  server.registerTool('pdd_ads_get_account_context', {
    description: '在拼多多商品推广、直播推广管理及报表或账户报表页核对当前已登记的推广店铺。',
    inputSchema: z.strictObject({ tab_id }), outputSchema: z.strictObject({ ...context, ...pddAdsIdentitySchema }), annotations,
  }, ({tab_id}) => read(tab_id, readPddAdsAccount, isPddAdsReport));

  server.registerTool('pdd_ads_get_goods_promotion_overview', {
    description: '读取拼多多商品推广的当前店铺汇总和分日、分时数据。沿用页面投放范围，可同时指定开始和结束日期。',
    inputSchema: z.strictObject({ tab_id, ...pddAdsReportInput }).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({ ...context, ...pddAdsOverviewOutput }), annotations,
  }, ({tab_id, ...options}) => read(tab_id, (page, identity, clean) => readPddAdsPromotion(page, identity, 'overview', options, clean)));

  server.registerTool('pdd_ads_list_goods_promotion_units', {
    description: '在拼多多商品推广概览页按当前筛选、搜索及排序读取推广单元明细，可覆盖日期和页码。',
    inputSchema: z.strictObject({ tab_id, ...pddAdsReportInput, ...pddAdsUnitInput }).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({ ...context, ...pddAdsUnitOutput }), annotations,
  }, ({tab_id, ...options}) => read(tab_id, (page, identity, clean) => readPddAdsPromotion(page, identity, 'units', options, clean)));

  server.registerTool('pdd_ads_get_goods_promotion_detail', {
    description: '在拼多多商品推广详情页核对已打开的推广单元，读取商品信息、效果汇总、分日及分时数据。可同时指定开始和结束日期。',
    inputSchema: z.strictObject({ tab_id, ...pddAdsReportInput }).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({ ...context, ...pddAdsDetailOutput }), annotations,
  }, ({tab_id, ...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsPromotion(page, identity, 'detail', options, clean), isPddAdsPromotionDetail));

  server.registerTool('pdd_ads_get_live_promotion_overview', {
    description: '读取拼多多直播推广概览的店铺汇总、分日及分时指标，可同时指定开始和结束日期。',
    inputSchema: z.strictObject({tab_id,...pddAdsReportInput}).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({...context,...pddAdsLiveOverviewOutput}), annotations,
  }, ({tab_id,...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsLivePromotion(page, identity, 'liveOverview', options, clean), isPddAdsLivePromotion));

  server.registerTool('pdd_ads_list_live_promotion_units', {
    description: '在拼多多直播推广概览的推广直播间页按当前筛选和排序分页读取推广明细，可指定日期和页码。',
    inputSchema: z.strictObject({tab_id,...pddAdsReportInput,...pddAdsUnitInput}).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({...context,...pddAdsLiveUnitOutput}), annotations,
  }, ({tab_id,...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsLivePromotion(page, identity, 'liveUnits', options, clean), isPddAdsLivePromotion));

  server.registerTool('pdd_ads_list_live_promotion_sessions', {
    description: '在拼多多直播推广概览的直播场次页分页读取本店场次、直播时间及推广指标，可指定日期和页码。',
    inputSchema: z.strictObject({tab_id,...pddAdsReportInput,...pddAdsUnitInput}).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({...context,...pddAdsLiveSessionOutput}), annotations,
  }, ({tab_id,...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsLivePromotion(page, identity, 'liveSessions', options, clean), isPddAdsLivePromotion));

  server.registerTool('pdd_ads_list_live_promotions', {
    description: '在拼多多直播推广管理页分页读取本店推广状态、预算、出价和效果指标，沿用页面搜索和筛选，可指定日期和页码。',
    inputSchema: z.strictObject({tab_id,...pddAdsReportInput,...pddAdsLiveManagementInput}).refine(fullDatePair, '开始和结束日期需同时提供'),
    outputSchema: z.strictObject({...context,...pddAdsLiveManagementOutput}), annotations,
  }, ({tab_id,...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsLivePromotion(page, identity, 'liveManagement', options, clean), isPddAdsLiveManagement));

  server.registerTool('pdd_ads_get_live_promotion_settings', {
    description: '在拼多多直播推广管理页读取当前打开并加载完成的推广详情，包括预算、出价、净成交和极速起量设置。',
    inputSchema: z.strictObject({tab_id}), outputSchema: z.strictObject({...context,...pddAdsLiveManagementDetailOutput}), annotations,
  }, ({tab_id}) => read(tab_id, readPddAdsLiveManagementDetail, isPddAdsLiveManagement));

  server.registerTool('pdd_ads_get_live_promotion_performance', {
    description: '读取拼多多直播推广详情抽屉中当前推广的效果汇总与趋势。沿用页面对比开关，可同时指定开始和结束日期。',
    inputSchema:z.strictObject({tab_id,...pddAdsReportInput}).refine(fullDatePair,'开始和结束日期需同时提供'),
    outputSchema:z.strictObject({...context,...pddAdsLivePerformanceOutput}), annotations,
  }, ({tab_id,...options}) => read(tab_id, (page,identity,clean) =>
    readPddAdsLivePerformance(page,identity,options,clean),isPddAdsLiveManagement));

  server.registerTool('pdd_ads_list_live_promotion_detail_sessions', {
    description: '读取拼多多直播推广管理页当前推广的直播场次、时间、状态和指标。支持按标题搜索、指定日期及页码。',
    inputSchema:z.strictObject({tab_id,...pddAdsReportInput,...pddAdsLiveDetailSessionsInput}).refine(fullDatePair,'开始和结束日期需同时提供'),
    outputSchema:z.strictObject({...context,...pddAdsLiveDetailSessionsOutput}),annotations,
  }, ({tab_id,...options}) => read(tab_id, (page,identity,clean) =>
    readPddAdsLiveDetailSessions(page,identity,options,clean),isPddAdsLiveManagement));

  server.registerTool('pdd_ads_get_live_promotion_diagnosis', {
    description: '读取拼多多直播推广管理页当前推广的今日诊断，包括出价、预算和曝光竞争力及平台建议。',
    inputSchema:z.strictObject({tab_id}),outputSchema:z.strictObject({...context,...pddAdsLiveDiagnosisOutput}),annotations,
  }, ({tab_id}) => read(tab_id,readPddAdsLiveDiagnosis,isPddAdsLiveManagement));

  server.registerTool('pdd_ads_list_live_promotion_operation_logs', {
    description: '读取拼多多直播推广管理页当前推广的操作记录，沿用页面的操作类型和操作人筛选，可同时指定日期或覆盖分页。',
    inputSchema:z.strictObject({tab_id,...pddAdsReportInput,...pddAdsLiveLogsInput}).refine(fullDatePair,'开始和结束日期需同时提供'),
    outputSchema:z.strictObject({...context,...pddAdsLiveLogsOutput}),annotations,
  }, ({tab_id,...options}) => read(tab_id,(page,identity,clean,cleanJson) =>
    readPddAdsLiveLogs(page,identity,options,clean,cleanJson),isPddAdsLiveManagement));

  server.registerTool('pdd_ads_list_daily_account_flows', {
    description: '在拼多多推广中心账户报表页按当前日期、资金、金额和流水筛选读取每日账户流水及平台汇总，可指定页码和每页条数。',
    inputSchema: z.strictObject({ tab_id, ...pddAdsUnitInput }),
    outputSchema: z.strictObject({ ...context, ...pddAdsDailyLedgerOutput }), annotations,
  }, ({tab_id, ...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsDailyLedger(page, identity, options, clean), isPddAdsLedger));

  server.registerTool('pdd_ads_list_monthly_account_bills', {
    description: '在拼多多推广中心账户报表的月账单读取上月余额、本月收入、支出和余额，以及各资金类型的明细。可指定页码及每页条数。',
    inputSchema: z.strictObject({ tab_id, ...pddAdsUnitInput }),
    outputSchema: z.strictObject({ ...context, ...pddAdsMonthlyLedgerOutput }), annotations,
  }, ({tab_id, ...options}) => read(tab_id, (page, identity, clean) =>
    readPddAdsMonthlyLedger(page, identity, options, clean), isPddAdsLedger));
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  withFeigeReportAccess, feigeIdentifier, feigeMetricUnits, feigeOverviewGroups, feigeReportPeriods, feigeStaffMetricKey, feigeStaffPerformanceViews, feigeStaffStatuses,
  isFeigeShopDataPage, isFeigeStaffDataPage, readFeigeShopDaily, readFeigeShopHourly, readFeigeShopOverview,
  readFeigeStaffCore, readFeigeStaffGroups, readFeigeStaffPerformance, type FeigePeriodArgs,
} from '../cdp/douyin-feige.js';
import { CdpPageError } from '../cdp/page-errors.js';
import type { PageIdentity, PageProbe } from '../cdp/page-session.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const platform = 'douyin_shop';
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
const tabId = z.string().min(1).max(128).optional();
const periodFields = {
  start_date: date.optional().describe('北京时间起始日，与 end_date 同传'),
  end_date: date.optional().describe('北京时间结束日，与 start_date 同传'),
};
const validPeriod = ({ start_date, end_date, period }: FeigePeriodArgs) => (!start_date && !end_date) ||
  (start_date !== undefined && end_date !== undefined && !period && start_date <= end_date);
const periodMessage = 'start_date 和 end_date 须成对提供并按升序排列，与 period 二选一';
const inputSchema = z.strictObject({
  tab_id: tabId.describe('飞鸽店铺数据页的 Chrome 标签 ID'),
  period: z.enum(feigeReportPeriods).optional().describe('统计周期，默认最近七个完整日'),
  ...periodFields,
}).refine(validPeriod, periodMessage);
const id = z.string().regex(feigeIdentifier);
const scopeFields = { platform: z.literal(platform), tab_id: z.string(), account_id: id, shop_id: id, status: z.enum(['results', 'empty']) };
const reportFields = { ...scopeFields, start_date: date, end_date: date, mode: z.enum(['historical', 'today']), timezone: z.literal('Asia/Shanghai') };
const metricFields = { code: z.string(), label: z.string(), value: z.number().nullable(), value_text: z.string().nullable() };
const staffTab = tabId.describe('飞鸽客服数据页的 Chrome 标签 ID');
const staffStatus = z.enum(feigeStaffStatuses);
const groupAlert = z.enum(['below_target', 'meets_target']);
const staffAlert = z.enum(['below_target', 'meets_target', 'not_served']);
const sortBy = z.string().regex(feigeStaffMetricKey);
const sortOrder = z.enum(['asc', 'desc']);
const staffScopeInputFields = {
  tab_id: staffTab,
  period: z.enum(feigeReportPeriods).optional().describe('统计周期，默认北京时间当天'),
  ...periodFields,
  group_id: id.optional().describe('飞鸽客服分组 ID，可从分组目录取得'),
};
const staffInputFields = {
  ...staffScopeInputFields,
  page: z.number().int().min(1).max(100_000).optional().describe('页码，从 1 起'),
  page_size: z.number().int().min(1).max(100).optional().describe('每页行数，默认 20'),
  sort_by: sortBy.optional().describe('飞鸽客服绩效指标 code'),
  sort_order: sortOrder.optional().describe('排序方向，指定指标后默认降序'),
};
const staffNickname = z.string().min(1).max(120).refine(value => value.trim().length > 0);
const staffMetrics = z.array(z.strictObject({ ...metricFields, below_target: z.boolean().nullable() }));
const accessScope = z.enum(['shop', 'self']);
const staffView = z.enum(feigeStaffPerformanceViews);
const chartValue = { value: z.number().nullable(), value_text: z.string().nullable() };
const durationCard = z.strictObject({ code: sortBy.nullable(), label: z.string().nullable(), unit: z.enum(feigeMetricUnits).nullable(),
  ...chartValue, trend: z.array(z.strictObject({ date, ...chartValue })) });
const staffReportFields = {
  ...reportFields, access_scope: accessScope, page: z.number().int().positive(), page_size: z.number().int().positive(),
  total_count: z.number().int().nonnegative(), has_more: z.boolean(), nickname: z.string().nullable(), group_id: id.nullable(),
  staff_status: staffStatus.nullable(), sort_by: sortBy.nullable(), sort_order: sortOrder.nullable(),
  shop_total: staffMetrics.nullable(), shop_average: staffMetrics.nullable(),
};
const rank = z.number().int().positive().nullable();
const validSort = ({ sort_order, sort_by }: { sort_order?: string; sort_by?: string }) => !sort_order || Boolean(sort_by);

function readFeige<A extends { tab_id?: string }, T extends object>(args: A,
  read: (page: PageProbe, shopId: string, clean: (text: string) => string, args: A, identity: PageIdentity) => Promise<T>,
  acceptsPage = isFeigeShopDataPage) {
  return pageToolResponse(() => withRegisteredMerchantSession('douyin_feige', args.tab_id, async (page, tab_id, identity, stored) => {
    if (!identity.storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const { text } = createReportSanitizer(stored.redactionCookies);
    const result = await withFeigeReportAccess(page, identity, acceptsPage === isFeigeStaffDataPage,
      authorized => read(page, identity.storeId!, text, args, authorized));
    return { platform, tab_id, account_id: identity.accountId, shop_id: identity.storeId, ...result };
  }, acceptsPage));
}

export function registerDouyinFeigeTools(server: McpServer): void {
  server.registerTool('douyin_shop_get_customer_service_overview', {
    description: '读取抖店飞鸽店铺数据的咨询接待、服务响应和销售转化指标卡。',
    inputSchema,
    outputSchema: z.strictObject({ ...reportFields, groups: z.array(z.strictObject({ group: z.enum(feigeOverviewGroups),
      indicators: z.array(z.strictObject({ ...metricFields, unit: z.enum(feigeMetricUnits).nullable() })) })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, readFeigeShopOverview));

  server.registerTool('douyin_shop_get_customer_service_daily', {
    description: '读取抖店飞鸽店铺数据逐日明细，保留飞鸽显示值及完整日期范围内的报表行。',
    inputSchema,
    outputSchema: z.strictObject({ ...reportFields, rows: z.array(z.strictObject({ date, metrics: z.array(z.strictObject(metricFields)) })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, readFeigeShopDaily));

  server.registerTool('douyin_shop_get_customer_service_hourly', {
    description: '读取抖店飞鸽店铺数据的逐小时指标，保留北京时间、平台时间标签和指标显示值。今天的数据需当前店铺开通。',
    inputSchema,
    outputSchema: z.strictObject({ ...reportFields, rows: z.array(z.strictObject({
      time: z.string().regex(/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):00$/), time_text: z.string(), metrics: z.array(z.strictObject(metricFields)),
    })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, readFeigeShopHourly));

  server.registerTool('douyin_shop_list_customer_service_groups', {
    description: '读取飞鸽客服数据页的可见分组目录，返回可用于绩效查询的分组 ID。',
    inputSchema: z.strictObject({ tab_id: staffTab }),
    outputSchema: z.strictObject({ ...scopeFields, access_scope: accessScope,
      rows: z.array(z.strictObject({ group_id: id, name: z.string().nullable() })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, (page, shop, clean, _args, identity) =>
    readFeigeStaffGroups(page, shop, clean, identity), isFeigeStaffDataPage));

  server.registerTool('douyin_shop_get_customer_service_performance_overview', {
    description: '读取飞鸽客服数据页的绩效总览，含接待漏斗、平均在线和小休时长及有数据的多日趋势。须有全店客服数据权限。',
    inputSchema: z.strictObject({ ...staffScopeInputFields, view: staffView.optional().describe('按客服人员或分组查看，默认 staff') })
      .refine(validPeriod, periodMessage),
    outputSchema: z.strictObject({ ...reportFields, access_scope: z.literal('shop'), view: staffView, group_id: id.nullable(),
      funnel: z.array(z.strictObject({ code: sortBy, label: z.string().nullable(), ...chartValue })),
      average_online: durationCard.nullable(), average_break: durationCard.nullable() }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, readFeigeStaffCore, isFeigeStaffDataPage));

  server.registerTool('douyin_shop_get_customer_service_staff_performance', {
    description: '按客服人员读取飞鸽绩效，可查询今天或历史周期。仅本人权限时自动限定为当前登记客服。',
    inputSchema: z.strictObject({ ...staffInputFields,
      nickname: staffNickname.optional().describe('平台的客服昵称筛选'),
      staff_status: staffStatus.optional().describe('当天客服状态，休息、在线或离线'),
      alert: staffAlert.optional().describe('筛选未达标、已达标或未接待的客服'),
    }).refine(validPeriod, periodMessage).refine(validSort, 'sort_order 须和 sort_by 同传'),
    outputSchema: z.strictObject({ ...staffReportFields, alert: staffAlert.nullable(), rows: z.array(z.strictObject({
      kind: z.literal('staff'), staff_id: id, nickname: z.string().nullable(), rank,
      staff_status: staffStatus.nullable(), account_status: z.number().nullable(), online_days: z.number().int().nonnegative().nullable(),
      online_duration_text: z.string().nullable(), break_duration_text: z.string().nullable(), metrics: staffMetrics,
    })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, (page, shop, clean, args, identity) =>
    readFeigeStaffPerformance(page, shop, clean, args, identity, 'staff'), isFeigeStaffDataPage));

  server.registerTool('douyin_shop_get_customer_service_group_performance', {
    description: '按客服分组读取飞鸽绩效和平台返回的组内客服，须有全店客服数据权限。',
    inputSchema: z.strictObject({ ...staffInputFields, alert: groupAlert.optional().describe('筛选未达标或已达标的分组') })
      .refine(validPeriod, periodMessage).refine(validSort, 'sort_order 须和 sort_by 同传'),
    outputSchema: z.strictObject({ ...staffReportFields, access_scope: z.literal('shop'), nickname: z.null(), staff_status: z.null(),
      alert: groupAlert.nullable(), shop_total: z.null(), shop_average: z.null(), rows: z.array(z.strictObject({
        kind: z.literal('group'), group_id: id.nullable(), rank, name: z.string().nullable(), member_count: z.number().int().nonnegative().nullable(),
        members: z.array(z.strictObject({ staff_id: id.nullable(), nickname: z.string().nullable() })), metrics: staffMetrics,
      })) }),
    annotations: { readOnlyHint: true },
  }, args => readFeige(args, (page, shop, clean, args, identity) =>
    readFeigeStaffPerformance(page, shop, clean, args, identity, 'group'), isFeigeStaffDataPage));
}

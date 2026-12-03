import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readDatabankNative, type DatabankNativeEndpoint, type DatabankNativeParams } from '../cdp/databank-native.js';
import { CdpPageError } from '../cdp/page-errors.js';
import { createReportSanitizer } from '../cdp/report-sanitizer.js';
import { withRegisteredMerchantSession } from '../cookie/manager.js';
import { pageToolResponse } from './browser-page.js';

const id = z.string().regex(/^(?!0+$)\d{1,32}$/);
const entity = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u);
const day = z.iso.date();
const base = { brand_id: id.describe('已登记会话的品牌编号，从品牌目录取得') };
const dated = { ...base, date: day.describe('明确统计截止日，YYYY-MM-DD；平台原始日期口径在 data 中保留') };
const category = { ...dated, category_id: id };
const pagination = {offset:z.int().min(0).default(0),limit:z.int().min(1).max(100).default(50)};
function paginate(value: unknown, args: {offset:number;limit:number}) {
  const rows=z.array(z.json()).parse(value);
  return {total:rows.length,has_more:args.offset+args.limit<rows.length,rows:rows.slice(args.offset,args.offset+args.limit)};
}
const compact = (date: string) => date.replaceAll('-', '');
const output = z.strictObject({ platform: z.literal('taobao_databank'), account_id: z.string(), brand_id: id,
  status: z.enum(['results', 'empty']), query: z.record(z.string(), z.json()), data: z.json() });
const flow = z.strictObject({ ...base, start_date: day, end_date: day, category_id: id.optional() })
  .refine(a => a.start_date <= a.end_date, '起始日不得晚于结束日');
type Reader = (endpoint: DatabankNativeEndpoint, params: DatabankNativeParams) => Promise<unknown>;
function register<S extends z.ZodType<{ brand_id: string }>>(server: McpServer, name: string, description: string,
  schema: S, run: (args: z.infer<S>, read: Reader) => Promise<unknown>) {
  server.registerTool(name, { description: description + '。显式业务参数查询原生接口，data 保留平台字段及单位，不依赖已打开的报表。',
    inputSchema: schema as z.ZodType<{ brand_id: string }>, outputSchema: output, annotations: { readOnlyHint: true } }, (raw: unknown) => {
    const args = schema.parse(raw);
    return pageToolResponse(() => withRegisteredMerchantSession('taobao_databank', undefined, async (page, _tab, identity, stored) => {
      if (identity.brandId !== args.brand_id) throw new CdpPageError('IDENTITY_MISMATCH');
      const sanitizer = createReportSanitizer(stored.redactionCookies);
      const data = z.json().parse(sanitizer.json(await run(args, (endpoint, params) => readDatabankNative(page, args.brand_id, endpoint, params))));
      return { platform: 'taobao_databank' as const, account_id: identity.accountId, brand_id: args.brand_id,
        status: data === null || (Array.isArray(data) && data.length === 0) || (typeof data==='object'&&!Array.isArray(data)&&data!==null&&((Array.isArray(data.rows)&&data.rows.length===0)||(Array.isArray(data.items)&&data.items.length===0)||(Array.isArray(data.list)&&data.list.length===0))) ? 'empty' as const : 'results' as const,
        query: z.record(z.string(), z.json()).parse(sanitizer.json(args)), data };
    }));
  });
}
const flowParams = (a: z.infer<typeof flow>) => ({ beginTheDate: compact(a.start_date), endTheDate: compact(a.end_date),
  ...(a.category_id ? { cateId: a.category_id } : {}) });
export function registerDatabankNativeTools(server: McpServer): void {
  register(server, 'taobao_databank_get_consumer_assets', '查询品牌消费者资产分层快照', z.strictObject(dated),
    (a,r) => r('assets', {date:compact(a.date)}));
  register(server, 'taobao_databank_get_consumer_asset_trend', '查询品牌消费者资产趋势，返回平台截止该日的完整趋势点', z.strictObject(dated),
    (a,r) => r('trend', {date:compact(a.date)}));
  register(server, 'taobao_databank_list_category_assets', '查询品牌二级类目资产及增长指标',
    z.strictObject({...dated, ...pagination, keyword:z.string().trim().max(240).optional()}),
    async (a,r) => paginate(await r('categories', {date:compact(a.date),...(a.keyword?{cateName:a.keyword}:{})}),a));
  register(server, 'taobao_databank_get_category_asset_detail', '查询指定类目的资产概况、同行对标和趋势', z.strictObject(category),
    (a,r) => r('category_detail', {date:compact(a.date),cateId:a.category_id}));
  register(server, 'taobao_databank_get_category_consumer_overlap', '查询指定类目与其他类目的活跃消费者重合度，分母为指定类目活跃人数', z.strictObject(category),
    (a,r) => r('overlap', {thedate:compact(a.date),cateId:a.category_id}));
  register(server, 'taobao_databank_get_opportunity_audiences', '查询高潜、内容及流失购买与忠诚机会人群', z.strictObject(dated),
    (a,r) => r('opportunities', {ds:compact(a.date)}));
  register(server, 'taobao_databank_list_industry_rankings', '查询品牌消费者资产行业排名', z.strictObject({...dated,...pagination}),
    async (a,r) => paginate(await r('industry', {ds:compact(a.date)}),a));
  register(server, 'taobao_databank_get_journey_trend', '查询 AIPL 指定阶段的变化趋势',
    z.strictObject({...dated,category_id:id.optional(),stage_id:z.enum(['1010','1020','1030','1040'])}),
    (a,r) => r('journey', {thedate:compact(a.date),statusId:a.stage_id,...(a.category_id?{cateId:a.category_id}:{})}));
  register(server, 'taobao_databank_get_asset_flow_cohorts', '查询指定区间期初、期末 AIPL 人群规模及人群标识', flow,
    (a,r) => r('cohorts', flowParams(a)));
  register(server, 'taobao_databank_get_asset_flow_transitions', '查询指定区间的 AIPL 阶段流转结果；平台尚未计算完成时返回错误，不主动轮询', flow,
    async (a,r) => {
      const params=flowParams(a), cohorts=await r('cohorts',params);
      const rows=z.array(z.object({cat:z.number().int(),crowdId:z.union([z.string(),z.number().int().safe()])}).passthrough()).parse(cohorts);
      const ids=rows.filter(row=>row.cat===1).map(row=>String(row.crowdId));
      if (!ids.length) return [];
      const current=await r('transitions',{...params,toCrowdIdList:ids});
      const start=Date.parse(a.start_date), end=Date.parse(a.end_date);
      const previousStart=new Date(start-(end-start)).toISOString().slice(0,10);
      const previous=await r('transitions',{...params,beginTheDate:compact(previousStart),endTheDate:compact(a.start_date),toCrowdIdList:ids});
      return {cohorts,current,previous,previous_start_date:previousStart,previous_end_date:a.start_date};
    });
  register(server, 'taobao_databank_list_campaign_crowds', '分页查询营销活动沉淀人群及计算状态',
    z.strictObject({...base,keyword:z.string().trim().max(240).default(''),page:z.int().positive().max(100000).default(1)}),
    (a,r) => r('crowds',{page:a.page,pageSize:10,keyword:a.keyword}));
  const crowd=z.strictObject({...base,crowd_id:entity});
  register(server, 'taobao_databank_get_marketing_crowd_availability', '查询活动人群覆盖、活动日期及可分析状态，不宣称完整效果报告', crowd,
    async (a,r) => {
      await r('crowd_permission',{crowdId:a.crowd_id,operation:'REPORT'});
      return {activity:await r('crowd_dates',{crowdId:a.crowd_id}), customers:await r('crowd_customers',{crowdId:a.crowd_id}),
        availability:await r('crowd_availability',{crowdId:a.crowd_id,scenarioName:'ANALYSIS'})};
    });
  register(server, 'taobao_databank_get_campaign_crowd_source', '查询活动人群圈选日期、来源及规则', crowd,
    (a,r) => r('crowd_source',{crowdId:a.crowd_id}));
  register(server, 'taobao_databank_list_campaign_calendar', '查询指定年份和数据截止日的活动日历与报告编号',
    z.strictObject({...dated,...pagination,year:z.int().min(2000).max(2100),keyword:z.string().trim().max(240).default('')}),
    async (a,r) => {
      const raw=await r('calendar',{year:a.year,ds:compact(a.date)});
      const rows=raw===null||raw===''||(typeof raw==='object'&&Object.keys(raw).length===0)?[]:z.array(z.json()).parse(raw);
      const selected=rows.filter(row=>!a.keyword || (row!==null&&typeof row==='object'&&!Array.isArray(row)&&typeof row.activityName==='string'&&row.activityName.includes(a.keyword)));
      return paginate(selected,a);
    });
  register(server, 'taobao_databank_list_commodity_report_items', '分页查询自定义商品集报告包含的商品及可用详情；cycle 指一次性或追踪报告',
    z.strictObject({...base,report_id:entity,item_set_id:entity,cycle:z.enum(['ONCE','CYCLE']),date:day.optional(),offset:z.int().min(0).default(0),limit:z.int().min(1).max(100).default(50)})
      .refine(a=>a.cycle!=='CYCLE'||!!a.date,'追踪报告需要明确产出日期'),
    async (a,r) => {
      const values=await r('report_items',{reportId:a.report_id,itemId:a.item_set_id,cycle:a.cycle==='ONCE'?'0':'1',...(a.date?{ds:compact(a.date)}:{})});
      const ids=z.array(z.union([id,z.number().int().safe().positive()]).transform(String)).parse(values);
      if (new Set(ids).size!==ids.length) throw new CdpPageError('PAGE_READ_FAILED');
      const selected=ids.slice(a.offset,a.offset+a.limit);
      const details=selected.length ? z.array(z.object({id:z.union([id,z.number().int().safe().positive()]).transform(String),brandId:z.union([id,z.number().int().safe().positive()]).transform(String).optional()}).passthrough())
        .parse(await r('item_dimensions',{type:'ITEM',id:'',childIds:selected.join(','),pageSize:'1000',pageNum:'1'})) : [];
      if (details.some(row=>!selected.includes(row.id)||(row.brandId!==undefined&&row.brandId!==a.brand_id)) || new Set(details.map(row=>row.id)).size!==details.length) throw new CdpPageError('IDENTITY_MISMATCH');
      return {total:ids.length,has_more:a.offset+selected.length<ids.length,items:selected.map(item_id=>({item_id,details:details.find(row=>row.id===item_id)??null}))};
    });
  register(server, 'taobao_databank_get_item_set_rules', '查询商品集已保存的分类、交并差及参数规则', z.strictObject({...base,item_set_id:entity}),
    (a,r) => r('item_rules',{id:a.item_set_id}));
}

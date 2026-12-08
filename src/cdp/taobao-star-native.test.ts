import { createServer, type Server } from 'node:http';
import { runInNewContext, Script } from 'node:vm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readStarNativeReport, starNativeInputs, type StarNativeArgs, type StarNativeKind } from './taobao-star-native.js';
import { starCreatorInfoBrowserFunctions } from './taobao-star-creator-info.js';
import { selectTaobaoStarRoleExpression, taobaoStarPageDefinition } from './taobao-star.js';
import type { PageProbe } from './page-session.js';

it('distinguishes the official Star role picker from its sign-in page', () => {
  const definition = taobaoStarPageDefinition({
    classify: () => 'supported',
    identify: async () => ({ accountId: 'fixture' }),
  });
  expect(definition.classify(new URL('https://adstar.alimama.com/portal/v2/pages/role/picker/index.htm')))
    .toBe('role_selection');
  expect(definition.classify(new URL('https://adstar.alimama.com/portal/v2/pages/login/index.htm')))
    .toBe('login');
});

it.each([
  { name: 'single role', previous: [false], choice: 0 },
  { name: 'first available role', previous: [false, false], choice: 0 },
  { name: 'previous role', previous: [false, true], choice: 1 },
])('selects the $name only through the official picker button', async ({ previous, choice }) => {
  const clicked: number[] = [];
  const cards = previous.map((selected, index) => ({
    classList: { contains: (name: string) => name === 'checked' && selected },
    querySelectorAll: () => [{
      textContent: '员工登录', getClientRects: () => [1], disabled: false,
      getAttribute: () => null, click: () => clicked.push(index),
    }],
  }));
  const location = new URL('https://adstar.alimama.com/portal/v2/pages/role/picker/index.htm');
  const document = {
    documentElement: {},
    querySelectorAll: (selector: string) => selector.includes('RoleCardPicker') ? cards : [],
  };
  const scope = { location, document, setTimeout, clearTimeout, MutationObserver: class {
    observe() {}
    disconnect() {}
  } };
  expect(await runInNewContext(selectTaobaoStarRoleExpression, scope)).toBe(true);
  expect(clicked).toEqual([choice]);
  location.pathname = '/portal/v2/pages/home/index.htm';
  expect(await runInNewContext(selectTaobaoStarRoleExpression, scope)).toBe(false);
  expect(clicked).toEqual([choice]);
});

const identity = { accountId:'101', businessId:'202', authorizationScope:'5|asset-fixture|' };
const role = { roleType:5, assetAccountId:'asset-fixture' };
const order = { orderId:'301', settleSeqId:'401', eventId:'401', projectId:'501', productUniqueKey:'product-fixture', media:'RED_BOOK', businessMode:1,
  buttonDetail:Object.fromEntries(['orderDataTab','orderFeedTab','orderFinalDataTab','orderSubEventTab','orderSeedTab'].map(key => [key,{status:1}])) };
const analysisTabs = Object.fromEntries(['topSearchKeywordData','topPurchaseItemData','effectConversionAnalysisData','goodsConversionAnalysisData','crowdAnalysisData','personaData'].map(key => [key,true]));
type Request = { path:string; params:URLSearchParams; body:Record<string,unknown>; host:string };
const requests: Request[] = [];
let responder: (request:Request) => unknown;
let server:Server, port:number;
function fixture(request:Request): unknown {
  const {path,params} = request;
  if (path.endsWith('union.adstar.userinfo.get.json')) return {success:true,model:{memberId:'101',oaAssetAccountMemberId:'202'}};
  if (path.endsWith('union.oa.login.assetaccount.check')) return {success:true,model:{checkResult:true}};
  if (path === '/api/one/order/get') return {success:true,model:order};
  if (path === '/api/report/multiscene/effect/tab/get') return {success:true,model:analysisTabs};
  if (path === '/api/order/annual/framework/get') return {success:true,model:{hasAnnualFramework:true,orderId:'301'}};
  if (path === '/api/cpa/event/info/detail') return {success:true,model:{basicInfo:{eventId:'401',sponsorRoleType:5},eventFee:{totalFee:'200.00'}}};
  if (path.endsWith('union.adstar.media.seed.status.list.json')) return {success:true,data:[{value:'paid',label:'已支付'}]};
  if (path.endsWith('union.adstar.event.advanced.data.filter.json')) return {success:true,data:{dataSource:[{value:'601',label:'作品'}]}};
  if (path.endsWith('tab.data.json') || path.endsWith('tab.display.json')) return {success:true,model:[{value:'content',label:'内容'}]};
  if (path.endsWith('/render/filter/get')) return {success:true,model:{filters:[{dataKey:'statusName',dataSource:[{value:'active'}]},{dataKey:'conversionType',dataSource:[{value:'paid'}]}]}};
  if (path.endsWith('/render/config/get')) return {success:true,model:{columns:[{dataIndex:'gmv',title:'成交金额'}],filters:[{dataKey:'ownerType',dataSource:[{value:'all',label:'全部'}]}]}};
  if (path.endsWith('/dmp/insight/targets')) return {info:{ok:true},data:{result:{targets:[{displayName:'种草人群',selectTagOptionSetDTO:{id:'audience-fixture'}}],compareTargets:[{displayName:'店铺人群',selectTagOptionSetDTO:{id:'comparison-fixture'}}]}}};
  if (path.endsWith('/dmp/v2/analysis/coverage')) return {info:{ok:true},data:{result:{coverage:100}}};
  if (path.endsWith('/dmp/insight/tag/chart')) return {info:{ok:true},data:{result:{tagId:request.body.tagId,chartDataFull:[{optionValue:'female',optionName:'女性',rate:0.6}]}}};
  if (path.includes('gateway.unionpub/')) return {success:true,data:path.endsWith('cps.info.list') ? {result:[{eventId:'401',itemId:'701'}],totalCount:1} : [{eventId:'401',searchWord:'运动鞋',value:12}]};
  if (path.includes('summary/data') || params.get('bizType')?.endsWith('_summary') && !path.includes('detail/data')) return {success:true,model:{orderId:'301',gmv:'123.00'}};
  if (path.includes('list/data')) return {success:true,model:[{orderId:'301',date:'2026-11-01',gmv:'123.00'}]};
  return {success:true,model:{orderId:'301',result:[{orderId:'301',gmv:'123.00'}],totalCount:1,pageNo:Number(params.get('pageNo') || 1)}};
}
const page: PageProbe = {
  readCookies:async () => [],
  evaluate:async expression => runInNewContext(expression,{
    URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,
    location:new URL('https://adstar.alimama.com/portal/v2/pages/myAdstar/order/list.htm'),
    localStorage:{getItem:() => JSON.stringify(role)},
    document:{cookie:'_tb_token_=fixture-csrf',documentElement:{},querySelectorAll:() => []},
    MutationObserver:class { observe() {} disconnect() {} },
    fetch:async (input: URL,init:RequestInit) => {
      const url = new URL(input); const forwarded = new URL(url.pathname + url.search,`http://127.0.0.1:${port}`);
      return fetch(forwarded,{...init,headers:{...init.headers,'x-fixture-host':url.hostname}});
    },
  }),
};
const dates = {start_date:'2026-11-01',end_date:'2026-11-02'};
const cases: Array<{kind:StarNativeKind;args:StarNativeArgs;path:string}> = [
  {kind:'content_links',args:{order_id:'301',page:2,page_size:10},path:'union.adstar.event.media.cps.info.list'},
  {kind:'feed_products',args:{order_id:'301',status:'active'},path:'/api/one/feed/list'},
  {kind:'search_words',args:{order_id:'301',content_id:'601'},path:'union.adstar.event.effect.searchwords.json'},
  {kind:'top_items',args:{order_id:'301'},path:'union.adstar.event.effect.top.items.json'},
  {kind:'effect',args:{order_id:'301',...dates,variant:'promotion'},path:'/api/report/multiscene/query/list/data'},
  {kind:'effect_details',args:{order_id:'301',...dates,variant:'promotion',dimension:'content'},path:'/api/report/multiscene/query/detail/data'},
  {kind:'talents',args:{order_id:'301',status:'paid'},path:'/api/cpa/media/seed/event/sponsor/list'},
  {kind:'creator_info',args:{order_id:'301'},path:'/api/report/multiscene/query/detail/data'},
  {kind:'conversion',args:{order_id:'301',owner_type:'all',content_id:'601'},path:'union.adstar.event.advanced.persona.conversion.json'},
  {kind:'goods_conversion',args:{order_id:'301',...dates,view:'daily'},path:'/api/report/multiscene/list/data/get'},
  {kind:'shop_top_items',args:{order_id:'301',...dates},path:'/api/report/multiscene/detail/data/get'},
  {kind:'crowd_funnel',args:{order_id:'301',...dates,detail:{...dates,dimension:'content'}},path:'/api/report/multiscene/detail/data/get'},
  {kind:'crowd_search',args:{order_id:'301',...dates,detail:{...dates,dimension:'content'}},path:'/api/report/multiscene/list/data/get'},
  {kind:'crowd_portrait',args:{order_id:'301',days:30,media:['red_book'],target:'种草人群',comparison:'店铺人群',tag_ids:['gender']},path:'/api/dmp/insight/tag/chart'},
];
beforeAll(async () => {
  server = createServer(async (req,res) => {
    const url = new URL(req.url!, 'http://localhost'); let raw=''; for await (const chunk of req) raw+=chunk;
    const body = raw ? req.headers['content-type']?.includes('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw)) : {};
    const request = {path:url.pathname,params:url.searchParams,body,host:String(req.headers['x-fixture-host'])}; requests.push(request);
    res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(responder(request)));
  });
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  port = (server.address() as {port:number}).port;
});
afterAll(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { requests.length=0; responder=fixture; role.roleType=5; });

describe('Star native reports using actual HTTP fixtures, no business DOM', () => {
  it.each(cases)('$kind sends the explicit scope through its native protocol', async ({kind,args,path}) => {
    const result = await readStarNativeReport(page,identity,kind,args);
    expect(result.order_id).toBe('301'); expect(result.report).toBeTruthy();
    expect(requests.some(request => request.path.endsWith(path))).toBe(true);
    expect(requests.find(request => request.path === '/api/one/order/get')?.params.get('orderId')).toBe('301');
    expect(requests[0].path).toContain('userinfo'); expect(requests[1].path).toContain('assetaccount.check');
  });
  it('never sends a report after a mismatched authenticated operator', async () => {
    await expect(readStarNativeReport(page,{...identity,accountId:'999'},'top_items',{order_id:'301'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
    expect(requests).toHaveLength(1);
  });
  it('honors the official role validation flag while preserving explicit legacy denial', async () => {
    responder = request => request.path.endsWith('assetaccount.check')
      ? { success: true, model: { valid: true } }
      : fixture(request);
    await expect(readStarNativeReport(page, identity, 'top_items', { order_id: '301' }))
      .resolves.toMatchObject({ order_id: '301' });
    responder = request => request.path.endsWith('assetaccount.check')
      ? { success: true, model: { valid: true, checkResult: false } }
      : fixture(request);
    await expect(readStarNativeReport(page, identity, 'top_items', { order_id: '301' }))
      .rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });
  it('enforces the selected account role scope before any request', async () => {
    await expect(readStarNativeReport(page,{...identity,authorizationScope:'6|other|'},'top_items',{order_id:'301'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
    expect(requests).toHaveLength(0);
  });
  it('rejects an unowned order before requesting data', async () => {
    await expect(readStarNativeReport(page,identity,'top_items',{order_id:'999'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
    expect(requests).toHaveLength(3);
  });
  it('separates logged-in report permission from authentication', async () => {
    responder=request => request.path.endsWith('/effect/tab/get') ? {success:true,model:{topPurchaseItemData:false}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'top_items',{order_id:'301'})).rejects.toMatchObject({code:'PERMISSION_DENIED'});
    expect(requests.some(request => request.path.endsWith('top.items.json'))).toBe(false);
  });
  it('does not request data for an unknown content or dimension', async () => {
    await expect(readStarNativeReport(page,identity,'search_words',{order_id:'301',content_id:'999'})).rejects.toMatchObject({code:'REPORT_FILTER_INVALID'});
    expect(requests.some(request => request.path.endsWith('searchwords.json'))).toBe(false);
    await expect(readStarNativeReport(page,identity,'effect_details',{order_id:'301',...dates,variant:'promotion',dimension:'unknown'})).rejects.toMatchObject({code:'REPORT_FILTER_INVALID'});
  });
  it('rejects a scope mismatch nested in a returned row', async () => {
    responder=request => request.path.endsWith('top.items.json') ? {success:true,data:[{eventId:'999'}]} : fixture(request);
    await expect(readStarNativeReport(page,identity,'top_items',{order_id:'301'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
  });
  it('propagates native security verification and stops remaining requests', async () => {
    responder=request => request.path.includes('summary/data') ? {success:false,message:'请完成人机验证'} : fixture(request);
    await expect(readStarNativeReport(page,identity,'effect',{order_id:'301',...dates,variant:'promotion'})).rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(requests.some(request => request.path.endsWith('/query/list/data'))).toBe(false);
  });
  it('uses scope-bound native audience descriptors and never forwards Star credentials to DMP', async () => {
    await readStarNativeReport(page,identity,'crowd_portrait',cases.at(-1)!.args);
    const gateway=requests.filter(request => request.host === 'dmp-gateway.alimama.com');
    expect(gateway).toHaveLength(5);
    expect(gateway[0].body.contextParams).toMatchObject({orderId:'301',time:30,media:'red_book'});
    expect(gateway[1].body.selectTagOptionSetDTO).toBe('{"id":"audience-fixture"}');
    expect(gateway.at(-1)!.params.has('moduleInstanceId')).toBe(false);
    expect(JSON.stringify(gateway)).not.toContain('fixture-csrf');
  });

  it.each(['feed_delivery','feed_effect'] as const)('uses the native %s summary and trend scopes', async variant => {
    responder=request=>request.path==='/api/one/order/get' ? {success:true,model:{...order,deliveryMode:88,resourceModeCode:'feed'}} : fixture(request);
    await readStarNativeReport(page,identity,'effect',{order_id:'301',...dates,variant});
    const prefix=variant==='feed_delivery'?'feed_eventMediaData':'feed_eventEffectData';
    const summary=requests.find(request=>request.path==='/api/report/multiscene/summary/data/get')!;
    expect(Object.fromEntries(summary.params)).toMatchObject({bizType:prefix+'_summary',eventId:'401',mediaType:'RED_BOOK',startTime:'2026-11-01 00:00:00',endTime:'2026-11-02 23:59:59',ext:'{}'});
    const config=requests.find(request=>request.path==='/api/report/render/config/get')!;
    expect(config.params.get('bizType')).toBe(prefix+'_summary');expect(config.params.has('eventId')).toBe(false);
    expect(requests.find(request=>request.path==='/api/report/multiscene/list/data/get')?.params.get('bizType')).toBe(prefix+'_list');
  });
  it.each(['feed_delivery','feed_effect'] as const)('preserves numeric dimension zero for %s detail', async variant => {
    responder=request=>request.path==='/api/one/order/get' ? {success:true,model:{...order,deliveryMode:'88',resourceModeCode:'feed'}}
      : request.path.endsWith('databatch.tab.display.json') ? {success:true,model:[{value:0,label:'全部'}]} : fixture(request);
    await readStarNativeReport(page,identity,'effect_details',{order_id:'301',...dates,variant,dimension:0,page:2,page_size:10});
    const rows=requests.find(request=>request.path==='/api/report/multiscene/detail/data/get')!;
    expect(Object.fromEntries(rows.params)).toMatchObject({dataBatch:'0',eventId:'401',pageNo:'2',pageSize:'10',ext:'{}'});
    expect(requests.find(request=>request.path==='/api/report/render/config/get')?.params.has('eventId')).toBe(false);
  });
  it('uses the service-provider creator endpoint and splits explicit creator IDs', async () => {
    role.roleType=6;
    responder=request=>request.path==='/api/kox/status/list' ? {success:true,model:{orderId:'301',koxStatusList:[{statusCode:'pending'}]}} : fixture(request);
    await readStarNativeReport(page,{...identity,authorizationScope:'6|asset-fixture|'},'creator_info',{order_id:'301',page:2,filters:{koxId:'601, 602',koxStatusCode:'pending'}});
    const rows=requests.find(request=>request.path==='/api/report/multiscene/query/detail/data')!;
    expect(rows.params.get('bizType')).toBe('selfOfficial_oneSPKoxInfo_detail');expect(rows.params.get('pageSize')).toBe('50');
    const ext=JSON.parse(rows.params.get('ext')!);expect(ext).toMatchObject({orderId:'301',projectId:'501',koxIds:['601','602'],koxStatusCode:'pending'});expect(ext).not.toHaveProperty('koxId');
    expect(requests.find(request=>request.path==='/api/kox/status/list')?.params.getAll('statusTypeList')).toEqual(['0']);
  });
  it('rejects an unavailable creator delivery status before querying rows', async () => {
    responder=request=>request.path==='/api/kox/status/list' ? {success:true,model:{koxStatusList:[{statusCode:'pending'}]}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'creator_info',{order_id:'301',filters:{koxStatusCode:'unknown'}})).rejects.toMatchObject({code:'REPORT_FILTER_INVALID'});
    expect(requests.some(request=>request.path==='/api/report/multiscene/query/detail/data')).toBe(false);
  });
  it.each([{page:1,total:0,rows:[]},{page:2,total:21,rows:[{orderId:'301',budget:'10'}]}])('preserves empty and final product pages %#', async sample => {
    responder=request=>request.path==='/api/one/feed/list' ? {success:true,model:{result:sample.rows,totalCount:sample.total,pageNo:sample.page,pageSize:20}} : fixture(request);
    const result=await readStarNativeReport(page,identity,'feed_products',{order_id:'301',page:sample.page,page_size:20});
    expect(result.report).toMatchObject({result:sample.rows,totalCount:sample.total,pageNo:sample.page});
  });
  it.each(['envelope','row'])('rejects a conversion owner mismatch in the %s', async location => {
    responder=request=>request.path.endsWith('persona.conversion.json') ? {success:true,...(location==='envelope'?{ownerType:'other'}:{}),data:[{eventId:'401',ownerType:location==='row'?'other':'all',uv:1}]} : fixture(request);
    await expect(readStarNativeReport(page,identity,'conversion',{order_id:'301',owner_type:'all'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
  });
  it.each([null,'',undefined])('accepts native empty/all conversion owner echo %j', async echo => {
    responder=request=>request.path.endsWith('/render/config/get') ? {success:true,model:{columns:[],filters:[]}}
      : request.path.endsWith('persona.conversion.json') ? {success:true,...(echo===undefined?{}:{ownerType:echo}),data:[{eventId:'401',...(echo===undefined?{}:{ownerType:echo}),uv:1}]} : fixture(request);
    await expect(readStarNativeReport(page,identity,'conversion',{order_id:'301',owner_type:''})).resolves.toMatchObject({order_id:'301'});
  });
  it('rejects a null owner echo for a named population', async () => {
    responder=request=>request.path.endsWith('persona.conversion.json') ? {success:true,data:[{eventId:'401',ownerType:null,uv:1}]} : fixture(request);
    await expect(readStarNativeReport(page,identity,'conversion',{order_id:'301',owner_type:'all'})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
  });
  it('does not silently use a configured nonempty owner default for an explicit all request', async () => {
    responder=request=>request.path.endsWith('/render/config/get') ? {success:true,model:{columns:[],filters:[{dataSource:[{value:'buyers'}],defaultValue:'buyers'}]}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'conversion',{order_id:'301',owner_type:''})).rejects.toMatchObject({code:'REPORT_FILTER_INVALID'});
    expect(requests.some(request=>request.path.endsWith('persona.conversion.json'))).toBe(false);
  });
  it('keeps the legacy creator script syntactically valid after sharing filter keys', () => {
    expect(() => new Script('(function(){' + starCreatorInfoBrowserFunctions() + '})')).not.toThrow();
    expect(starNativeInputs.creator_info.safeParse({order_id:'301',filters:{nick:'达人'}}).success).toBe(true);
  });
  it('makes portrait date controls conditional instead of silently ignoring them', async () => {
    const modern=cases.at(-1)!.args;
    expect(starNativeInputs.crowd_portrait.safeParse({...modern,...dates}).success).toBe(false);
    expect(starNativeInputs.crowd_portrait.safeParse({...modern,days:undefined}).success).toBe(false);
    expect(starNativeInputs.crowd_portrait.safeParse({...modern,media:undefined}).success).toBe(false);
    const legacy={order_id:'301',view:'legacy_event',...dates,target:'种草人群',tag_ids:['gender']};
    expect(starNativeInputs.crowd_portrait.safeParse(legacy).success).toBe(true);
    expect(starNativeInputs.crowd_portrait.safeParse({...legacy,days:30}).success).toBe(false);
    expect(starNativeInputs.crowd_portrait.safeParse({...legacy,media:[]}).success).toBe(false);
    const result=await readStarNativeReport(page,identity,'crowd_portrait',legacy);
    expect(result.query).toMatchObject({start_date:dates.start_date,end_date:dates.end_date});
    expect(requests.find(request=>request.path.endsWith('/insight/targets'))?.body.contextParams).toMatchObject({startDate:'20261101',endDate:'20261102',mediaType:'red_book_seed'});
  });
  it.each(['goods_conversion','shop_top_items','crowd_funnel','crowd_search'] as const)('%s rejects unknown filters', kind => {
    const args={order_id:'301',...dates,...(kind==='goods_conversion'?{view:'daily'}:{}),filters:{nonexistentFilter:'ignored'}};
    expect(starNativeInputs[kind].safeParse(args).success).toBe(false);
  });
  it.each(['crowd_funnel','crowd_search'] as const)('%s sends independently specified chart and detail periods', async kind => {
    await readStarNativeReport(page,identity,kind,{order_id:'301',...dates,filters:{target:[0,'new']},detail:{dimension:'content',start_date:'2026-10-01',end_date:'2026-10-02',filters:{grade:0}}});
    const chart=requests.find(request=>request.params.get('bizType')===(kind==='crowd_funnel'?'selfOfficial_businessOrderBuyerFunnel_detail':'selfOfficial_umpOrderFinalCrowdSearch_list')&&request.params.has('ext'))!;
    expect(JSON.parse(chart.params.get('ext')!)).toMatchObject({startTime:'2026-11-01',endTime:'2026-11-02',target:[0,'new']});
    const detail=requests.find(request=>request.params.get('dataBatch')==='content'&&request.params.has('pageNo'))!;
    expect(detail.params.get('startTime')).toBe('2026-10-01');expect(detail.params.get('endTime')).toBe('2026-10-02');
  });
  it.each([{startTime:'2026-10-01'},{endTime:'2026-10-02'},{dataBatch:'summary'},{pageNo:1},{pageSize:50},{bizType:'wrong_business'}])('rejects a conflicting returned scope %j', async mismatch => {
    responder=request=>request.path=== '/api/report/multiscene/detail/data/get' ? {success:true,model:{result:[],totalCount:0,...mismatch}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'goods_conversion',{order_id:'301',...dates,view:'daily',page:2,page_size:10})).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
  });
  it('does not confuse a filtered business row with outer scope echoes', async () => {
    responder=request=>request.path==='/api/report/multiscene/detail/data/get' ? {success:true,model:{result:[{orderId:'301',saleStatus:'PAY',startTime:'2026-11-02'}],totalCount:1,pageNo:1,pageSize:20}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'goods_conversion',{order_id:'301',...dates,view:'daily',filters:{saleStatus:[0,'PAY']}})).resolves.toMatchObject({order_id:'301'});
  });
  it('accepts explicit matching date, grouping and pagination echoes', async () => {
    responder=request=>request.path==='/api/report/multiscene/detail/data/get' ? {success:true,model:{result:[],totalCount:0,startTime:'2026-11-01',endTime:'2026-11-02',dataBatch:'day',pageNo:2,pageSize:10,bizType:'selfOfficial_umpOrderEventItemData_detail'}} : fixture(request);
    await expect(readStarNativeReport(page,identity,'goods_conversion',{order_id:'301',...dates,view:'daily',page:2,page_size:10})).resolves.toMatchObject({order_id:'301'});
  });
  it('preserves a legitimate empty summary and trend as successful scoped data', async () => {
    responder=request=>request.path.includes('/query/summary/data')||request.path.includes('/query/list/data') ? {success:true,model:null} : fixture(request);
    const result=await readStarNativeReport(page,identity,'effect',{order_id:'301',...dates,variant:'promotion'});
    expect(result.report).toMatchObject({summary:null,trend:null});
  });
  it('rejects window handles, scope overrides and reversed dates at the boundary', () => {
    expect(starNativeInputs.top_items.safeParse({order_id:'301',tab_id:'any'}).success).toBe(false);
    expect(starNativeInputs.effect.safeParse({order_id:'301',...dates,variant:'promotion',filters:{orderId:'999'}}).success).toBe(false);
    expect(starNativeInputs.effect.safeParse({order_id:'301',start_date:'2026-11-02',end_date:'2026-11-01',variant:'promotion'}).success).toBe(false);
  });
});

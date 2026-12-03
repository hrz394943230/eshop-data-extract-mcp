import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import CDP from 'chrome-remote-interface';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BusinessMcpServer } from '../business-server.js';
import type { PageProbe } from './page-session.js';
import { readDatabankNative } from './databank-native.js';
import { registerDatabankNativeTools } from '../tools/databank-native.js';

// Only selected-account dispatch is supplied by the fixture. MCP validation,
// native request expressions, browser fetch, HTTPS and response decoding are real.
const session = vi.hoisted(() => ({page: null as PageProbe | null}));
vi.mock('../cookie/manager.js', () => ({withRegisteredMerchantSession: async (_platform: string, tab: unknown, run: Function) => {
  expect(tab).toBeUndefined();
  return run(session.page, 'internal-test-target', {accountId:'fixture-merchant',brandId:'77'}, {redactionCookies:[]});
}}));
const executable = process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome';
const fixtureTls = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgZLEyVGDtH4IDtLB0
tRY3j2fpjQN6vfuNs/jyaODuTyyhRANCAAQbOHvSteGIVXXKJL2L8UcskyyaNIYm
lfFOQumsIAwmxQfFnSxO63Dwv5Q0TjlPaL7FGJb14mTWk0rR3w1UROXA
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBhDCCASqgAwIBAgIUAl5R51ItHjfvQI9RAjTlfJihA1UwCgYIKoZIzj0EAwIw
KDEmMCQGA1UEAwwdZXNob3AtY2RwLWludGVncmF0aW9uLmludmFsaWQwHhcNMjYx
MTI4MTQwMTAwWhcNMzYxMTI1MTQwMTAwWjAoMSYwJAYDVQQDDB1lc2hvcC1jZHAt
aW50ZWdyYXRpb24uaW52YWxpZDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABBs4
e9K14YhVdcokvYvxRyyTLJo0hiaV8U5C6awgDCbFB8WdLE7rcPC/lDROOU9ovsUY
lvXiZNaTStHfDVRE5cCjMjAwMB0GA1UdDgQWBBTStAmKfYBUcY5+nbl8nsgn5+k0
WTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCIHyejXFwRjtiDA8Z
SVlxgY9EiOeRrladDEV/uxKAhEFRAiEAtYhhnh579EWTTe/xEVuKalRGa9Nbm2ZT
yOTgV1LsORk=
-----END CERTIFICATE-----`,
};

describe.skipIf(!existsSync(executable))('DataBank native MCP requests through real Chrome HTTPS fixtures', {timeout:25_000}, () => {
  let profile: string, chrome: ChildProcess, browser: CDP.Client, page: CDP.Client, http: https.Server;
  let client: Client, server: BusinessMcpServer;
  const requests: Array<{path:string; method:string; params:Record<string,unknown>; router:string|undefined; csrf:string|undefined}> = [];
  let mode = 'normal';
  const fixtures: Record<string,unknown> = {
    '/quick/v1/asset/customerOverview': {customerTotal:'1234',purchase:200},
    '/quick/v1/asset/customerTrend': [{date:'20261101',customerTotal:'1234'}],
    '/quick/v1/asset/cateCustomerList': [{cateId:'3',cateName:'示例类目',customerTotal:100}],
    '/quick/v1/asset/customerOverviewByCate': {overview:{customerTotal:100},trend:[{date:'20261101',customerTotal:100}]},
    '/asset/cate/overlap': [{cateId:'4',customerOverlapRatio:0.2}],
    '/api/v1/brand/chance/customer': {highPotential:12},
    '/ranking/clv/brand/industry': [{rank:2,industryName:'示例行业'}],
    '/datatable/fulllink/trend': [{thedate:'20261101',statusId:1030,uv:'20',addUv:3,subUv:2}],
    '/databank/crowdFullLink/detail': [{cat:0,crowdId:'111',cnt:10},{cat:1,crowdId:'222',cnt:12}],
    '/databank/crowdFullLink/flowInfoForPost': [{fromCrowdId:'111',toCrowdId:'222',cnt:3}],
    '/crowd/marketing/list': {total:1,list:[{crowdId:'555',name:'活动'}]},
    '/api/v1/crowd/touchCheck': null,
    '/crowd/marketing/activityDate': {startDate:'20261101',endDate:'20261102'},
    '/crowd/marketing/report/customer/get': [{customerType:0,customerCount:20}],
    '/v1/smart/api/crowd/count/limit': {count:20,limit:10},
    '/api/v1/marketing': {crowdId:'555',crowdName:'活动',startTime:'20261101'},
    '/marketActivity/v1/report/activity/list': [{id:'88',name:'活动',reportId:'99'}],
    '/api/item/report/itemList': ['101','102','103'],
    '/api/dimension/listChildDimension': [{id:'102',brandId:'77',name:'示例商品'}],
    '/api/item/condition': {id:'88',operator:'AND',conditions:[{type:'CATEGORY',value:'3'}]},
  };
  beforeAll(async () => {
    http=https.createServer(fixtureTls, async (req,res) => {
      const url=new URL(req.url!, 'https://databank.tmall.com');
      if (!url.pathname.startsWith('/api/')) {
        res.setHeader('Content-Type','text/html');
        return res.end('<!doctype html><head><meta name="_csrf" token="fixture-local-csrf"></head><body><script>window.baseConfig={currentBrandId:"77"};window.getNVCVal=()=>"fixture-local-captcha";</script>');
      }
      const chunks=[];for await(const chunk of req) chunks.push(chunk);
      const params=req.method==='POST'?JSON.parse(Buffer.concat(chunks).toString()):Object.fromEntries(url.searchParams);
      requests.push({path:params.path,method:req.method!,params,router:req.headers['x-custom-router'] as string,csrf:req.headers['x-csrf-token'] as string});
      res.setHeader('Content-Type','application/json');
      if(mode==='http-denied') return res.writeHead(403).end('{}');
      if(mode==='http-explicit-denied') return res.writeHead(403).end(JSON.stringify({errCode:477021001003,errMsg:'read-only group'}));
      if(mode==='expired') return res.end(JSON.stringify({errCode:1,errMsg:'登录已过期'}));
      if(mode==='permission') return res.end(JSON.stringify({errCode:1,errMsg:'没有权限'}));
      if(mode==='touch-denied'&&params.path==='/api/v1/crowd/touchCheck') return res.end(JSON.stringify({errCode:2,data:['restricted-touch']}));
      if(mode==='verify') return res.end(JSON.stringify({errCode:1,errMsg:'请完成安全验证'}));
      if(mode==='empty-crowds') return res.end(JSON.stringify({errCode:0,data:{total:0,list:[]}}));
      if(mode==='wrong-brand') return res.end(JSON.stringify({errCode:0,data:{brandId:'78',customerTotal:1}}));
      if(mode==='wrong-crowd') return res.end(JSON.stringify({errCode:0,data:{crowdId:'556'}}));
      if(mode==='wrong-rule') return res.end(JSON.stringify({errCode:0,data:{id:'89'}}));
      if(mode==='wrong-date') return res.end(JSON.stringify({errCode:0,query:{date:'20261102'},data:{customerTotal:1}}));
      if(mode==='matching-date') return res.end(JSON.stringify({errCode:0,query:{date:'2026-11-01'},data:{brandId:77,customerTotal:1}}));
      if(mode==='historical-trend') return res.end(JSON.stringify({errCode:0,data:[{date:'20261001',customerTotal:1}]}));
      if(mode==='other-brand-ranking') return res.end(JSON.stringify({errCode:0,data:[{brandId:'78',rank:1}]}));
      if(mode==='precision') return res.end('{"errCode":0,"data":{"count":9007199254740993123}}');
      if(mode==='echo') return res.end('{"errCode":0,"data":{"leak":"fixture-local-csrf"}}');
      if(!Object.hasOwn(fixtures,params.path)) return res.writeHead(404).end('{}');
      return res.end(JSON.stringify({errCode:0,data:fixtures[params.path]}));
    });
    await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));
    const fixturePort=(http.address() as import('node:net').AddressInfo).port;
    const spki=createHash('sha256').update(new X509Certificate(fixtureTls.cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
    profile=await fs.mkdtemp(path.join(os.tmpdir(),'eshop-databank-native-'));
    chrome=spawn(executable,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-proxy-server',
      `--host-resolver-rules=MAP databank.tmall.com 127.0.0.1:${fixturePort}`,`--ignore-certificate-errors-spki-list=${spki}`,
      '--no-first-run','--no-default-browser-check','--disable-default-apps','about:blank'],{stdio:['ignore','ignore','pipe']});
    const endpoint=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Chrome startup timeout')),15000);let stderr='';
      chrome.stderr!.on('data',chunk=>{stderr+=String(chunk);const match=/DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);if(match){clearTimeout(timer);resolve(match[1]);}});
      chrome.once('error',error=>{clearTimeout(timer);reject(error);});
    });
    browser=await CDP({target:endpoint});
    const {targetId}=await browser.Target.createTarget({url:'about:blank'});
    page=await CDP({port:Number(new URL(endpoint).port),target:targetId});
    await page.Page.enable();const loaded=page.Page.loadEventFired();await page.Page.navigate({url:'https://databank.tmall.com/'});await loaded;
    session.page={evaluate:async expression=>{const result=await page.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);return result.result.value;},readCookies:async()=>[]};
    server=new BusinessMcpServer({name:'databank-fixture',version:'1'});registerDatabankNativeTools(server);
    client=new Client({name:'fixture-client',version:'1'});const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  });
  afterAll(async()=>{
    await client?.close();await server?.close();await page?.close();await browser?.Browser.close().catch(()=>{});await browser?.close().catch(()=>{});
    if(chrome&&chrome.exitCode===null&&chrome.signalCode===null) await new Promise<void>(resolve=>{const timer=setTimeout(()=>{chrome.kill('SIGKILL');resolve();},5000);chrome.once('exit',()=>{clearTimeout(timer);resolve();});});
    await new Promise<void>(resolve=>http?.close(()=>resolve())??resolve());if(profile)await fs.rm(profile,{recursive:true,force:true});
  });
  const call=(suffix:string,args:Record<string,unknown>)=>client.callTool({name:'taobao_databank_'+suffix,arguments:{brand_id:'77',...args}});
  it('exposes only strict business schemas and queries all 16 restored capabilities without report DOM',async()=>{
    const tools=await client.listTools();expect(tools.tools).toHaveLength(16);
    for(const tool of tools.tools){expect(tool.inputSchema.additionalProperties).toBe(false);expect(JSON.stringify(tool.inputSchema)).not.toMatch(/tab_id|browser_id|window_id|cdp_port/);}
    const cases:Array<[string,Record<string,unknown>]>= [
      ['get_consumer_assets',{date:'2026-11-01'}],['get_consumer_asset_trend',{date:'2026-11-01'}],['list_category_assets',{date:'2026-11-01',keyword:'示例'}],
      ['get_category_asset_detail',{date:'2026-11-01',category_id:'3'}],['get_category_consumer_overlap',{date:'2026-11-01',category_id:'3'}],
      ['get_opportunity_audiences',{date:'2026-11-01'}],['list_industry_rankings',{date:'2026-11-01'}],['get_journey_trend',{date:'2026-11-01',stage_id:'1030'}],
      ['get_asset_flow_cohorts',{start_date:'2026-11-01',end_date:'2026-11-02'}],['get_asset_flow_transitions',{start_date:'2026-11-01',end_date:'2026-11-02'}],
      ['list_campaign_crowds',{}],['get_marketing_crowd_availability',{crowd_id:'555'}],['get_campaign_crowd_source',{crowd_id:'555'}],
      ['list_campaign_calendar',{date:'2026-11-01',year:2026}],['list_commodity_report_items',{report_id:'99',item_set_id:'88',cycle:'ONCE',offset:1,limit:1}],['get_item_set_rules',{item_set_id:'88'}],
    ];
    for(const [name,args] of cases){const result=await call(name,args);expect(result.isError,name).not.toBe(true);expect(result.structuredContent,name).toMatchObject({platform:'taobao_databank',brand_id:'77',status:'results'});}
    expect(requests.find(r=>r.path.includes('cateCustomerList'))?.params).toMatchObject({date:'20261101',cateName:'示例'});
    expect(requests.find(r=>r.path.includes('listChildDimension'))?.params).toMatchObject({childIds:'102',pageSize:'1000',pageNum:'1'});
    expect(requests.filter(r=>r.path.includes('flowInfoForPost'))).toMatchObject([
      {method:'POST',params:{beginTheDate:'20261101',endTheDate:'20261102',toCrowdIdList:['222'],captcha:'fixture-local-captcha'},csrf:'fixture-local-csrf'},
      {method:'POST',params:{beginTheDate:'20261031',endTheDate:'20261101',toCrowdIdList:['222']},router:'databank-linkflow'},
    ]);
  });
  it('rejects invalid dates and a wrong business identity before requesting data',async()=>{
    const count=requests.length;
    expect((await call('get_consumer_assets',{date:'2026-02-30'})).isError).toBe(true);
    expect((await call('get_consumer_assets',{brand_id:'78',date:'2026-11-01'})).isError).toBe(true);
    expect((await call('get_asset_flow_cohorts',{start_date:'2026-11-02',end_date:'2026-11-01'})).isError).toBe(true);
    expect(requests).toHaveLength(count);
  });
  it('marks an empty campaign-crowd page as empty without dropping its native pagination',async()=>{
    try {
      mode='empty-crowds';
      expect((await call('list_campaign_crowds',{})).structuredContent).toMatchObject({status:'empty',data:{total:0,list:[]}});
    } finally { mode='normal'; }
  });
  it('rejects contradictory entity/query echoes without rejecting comparison rows or historical dates',async()=>{
    try {
      for (const [value,endpoint,params] of [
        ['wrong-brand','assets',{date:'20261101'}],
        ['wrong-crowd','crowd_source',{crowdId:'555'}],
        ['wrong-rule','item_rules',{id:'88'}],
        ['wrong-date','assets',{date:'20261101'}],
      ] as const) {
        mode=value;
        await expect(readDatabankNative(session.page!,'77',endpoint,params)).rejects.toMatchObject({code:'IDENTITY_MISMATCH'});
      }
      mode='matching-date';expect(await readDatabankNative(session.page!,'77','assets',{date:'20261101'})).toMatchObject({brandId:77});
      mode='historical-trend';expect(await readDatabankNative(session.page!,'77','trend',{date:'20261101'})).toEqual([{date:'20261001',customerTotal:1}]);
      mode='other-brand-ranking';expect(await readDatabankNative(session.page!,'77','industry',{ds:'20261101'})).toEqual([{brandId:'78',rank:1}]);
    } finally { mode='normal'; }
  });
  it('preserves exact integer values and distinguishes auth, permissions and manual verification',async()=>{
    try{
      mode='precision';expect(await readDatabankNative(session.page!,'77','assets',{date:'20261101'})).toEqual({count:'9007199254740993123'});
      for(const [value,code] of [['http-denied','AUTH_UNVERIFIED'],['http-explicit-denied','PERMISSION_DENIED'],['permission','PERMISSION_DENIED'],['expired','AUTH_EXPIRED'],['verify','PLATFORM_VERIFICATION'],['echo','PAGE_READ_FAILED']]){
        mode=value;await expect(readDatabankNative(session.page!,'77',value==='echo'?'industry':'assets',{date:'20261101'})).rejects.toMatchObject({code});
      }
      mode='touch-denied';const count=requests.length;const result=await call('get_marketing_crowd_availability',{crowd_id:'555'});
      expect(result.isError).toBe(true);expect(JSON.stringify(result)).toContain('PERMISSION_DENIED');expect(requests.length-count).toBe(1);
    }finally{mode='normal';}
  });
});

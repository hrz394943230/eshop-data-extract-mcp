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
import { registerTaobaoStarTools } from '../tools/taobao-star.js';
const session = vi.hoisted(() => ({page:null as PageProbe|null}));
vi.mock('../cookie/manager.js', () => ({withRegisteredMerchantSession:async (_platform:string,tab:unknown,run:Function) => {
  expect(tab).toBeUndefined();
  return run(session.page,'internal-target',{accountId:'101',businessId:'202',authorizationScope:'5|fixture-asset|'},
    {redactionCookies:[{name:'_tb_token_',value:'star-fixture-csrf'}]});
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

// Only selected-session dispatch is supplied by the fixture. Public MCP schemas,
// tool handlers, browser fetch, native identity checks and HTTPS are exercised.
describe.skipIf(!existsSync(executable))('Star native MCP tools through real Chrome HTTPS fixtures', {timeout:25_000}, () => {
  let profile:string, chrome:ChildProcess, browser:CDP.Client, page:CDP.Client, http:https.Server;
  let client:Client, server:BusinessMcpServer;
  let mode='normal';
  const requests:Array<{path:string;params:Record<string,string>;body:Record<string,unknown>;cookie:string}> = [];
  beforeAll(async () => {
    http=https.createServer(fixtureTls,async(req,res) => {
      const url=new URL(req.url!,'https://'+req.headers.host);
      res.setHeader('Access-Control-Allow-Origin','https://adstar.alimama.com');res.setHeader('Access-Control-Allow-Credentials','true');
      res.setHeader('Access-Control-Allow-Headers','Content-Type');
      if(req.method==='OPTIONS') return res.writeHead(204).end();
      if(url.pathname.includes('/portal/')) {
        res.setHeader('Content-Type','text/html');
        return res.end('<!doctype html><body><script>localStorage.setItem("__role__",JSON.stringify({roleType:5,assetAccountId:"fixture-asset"}));document.cookie="_tb_token_=star-fixture-csrf;path=/;Secure";</script>');
      }
      let raw='';for await(const chunk of req)raw+=chunk;
      const body=raw?(req.headers['content-type']?.includes('application/json')?JSON.parse(raw):Object.fromEntries(new URLSearchParams(raw))):{};
      requests.push({path:url.pathname,params:Object.fromEntries(url.searchParams),body,cookie:req.headers.cookie??''});
      let result:unknown;
      if(url.pathname.includes('userinfo')) result={success:true,model:{memberId:'101',oaAssetAccountMemberId:'202'}};
      else if(url.pathname.includes('assetaccount.check')) result={success:true,model:{checkResult:true}};
      else if(url.pathname==='/api/one/order/get') result={success:true,model:{orderId:'301',settleSeqId:'401',eventId:'401',businessMode:1,media:'RED_BOOK',buttonDetail:{orderDataTab:{status:1},orderFinalDataTab:{status:1}}}};
      else if(url.pathname.includes('/effect/tab/get')) result={success:true,model:{topSearchKeywordData:mode!=='permission',crowdAnalysisData:true,effectConversionAnalysisData:true}};
      else if(url.pathname.includes('/render/config/get')) result={success:true,model:{columns:[{dataIndex:'gmv',title:'成交金额'}],filters:mode==='empty_owner'?[]:[{dataSource:[{value:'all',label:'全部'}]}]}};
      else if(url.pathname.includes('/query/summary/data')) result={success:true,model:{gmv:'120.00'}};
      else if(url.pathname.includes('/query/list/data')) result={success:true,model:[{date:'2026-11-01',gmv:'120.00'}]};
      else if(url.pathname.endsWith('persona.conversion.json')) result={success:true,data:[{eventId:'401',ownerType:mode==='wrong_owner'?'other':mode==='empty_owner'?null:'all',uv:12}]};
      else if(url.pathname.includes('searchwords')) result={success:true,data:[{eventId:'401',searchWord:'运动鞋',value:12,_tb_token_:'star-fixture-csrf'}]};
      else if(url.pathname.endsWith('/insight/targets')) result={info:{ok:true},data:{result:{targets:[{displayName:'种草人群',selectTagOptionSetDTO:{id:'fixture-audience'}}]}}};
      else if(url.pathname.endsWith('/analysis/coverage')) result={info:{ok:true},data:{result:{coverage:100,echo:'gateway-only'}}};
      else if(url.pathname.endsWith('/tag/chart')) result={info:{ok:true},data:{result:{tagId:'gender',chartDataFull:[{optionName:'女性',rate:0.6}]}}};
      else return res.writeHead(404).end('{}');
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
    });
    await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));
    const port=(http.address() as import('node:net').AddressInfo).port;
    const spki=createHash('sha256').update(new X509Certificate(fixtureTls.cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
    profile=await fs.mkdtemp(path.join(os.tmpdir(),'eshop-star-native-'));
    chrome=spawn(executable,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-proxy-server',
      `--host-resolver-rules=MAP adstar.alimama.com 127.0.0.1:${port}, MAP dmp-gateway.alimama.com 127.0.0.1:${port}`,
      `--ignore-certificate-errors-spki-list=${spki}`,'--no-first-run','--no-default-browser-check','--disable-default-apps','about:blank'],{stdio:['ignore','ignore','pipe']});
    const endpoint=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Chrome startup timeout')),15000);let stderr='';
      chrome.stderr!.on('data',chunk=>{stderr+=String(chunk);const match=/DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);if(match){clearTimeout(timer);resolve(match[1]);}});
      chrome.once('error',error=>{clearTimeout(timer);reject(error);});
    });
    browser=await CDP({target:endpoint});const {targetId}=await browser.Target.createTarget({url:'about:blank'});
    page=await CDP({port:Number(new URL(endpoint).port),target:targetId});
    await page.Network.setCookie({name:'dmp_fixture',value:'gateway-only',url:'https://dmp-gateway.alimama.com/',secure:true,sameSite:'None'});
    await page.Page.enable();const loaded=page.Page.loadEventFired();await page.Page.navigate({url:'https://adstar.alimama.com/portal/v2/pages/myAdstar/order/list.htm'});await loaded;
    session.page={evaluate:async expression=>{const result=await page.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;},readCookies:async urls=>(await page.Network.getCookies({urls})).cookies};
    server=new BusinessMcpServer({name:'star-fixture',version:'1'});registerTaobaoStarTools(server);
    client=new Client({name:'fixture-client',version:'1'});const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  });
  afterAll(async()=>{
    await client?.close();await server?.close();await page?.close();await browser?.Browser.close().catch(()=>{});await browser?.close().catch(()=>{});
    if(chrome&&chrome.exitCode===null&&chrome.signalCode===null) await new Promise<void>(resolve=>{const timer=setTimeout(()=>{chrome.kill('SIGKILL');resolve();},5000);chrome.once('exit',()=>{clearTimeout(timer);resolve();});});
    http?.closeAllConnections();await new Promise<void>(resolve=>http?.close(()=>resolve())??resolve());if(profile)await fs.rm(profile,{recursive:true,force:true});
  });
  const call=(name:string,args:Record<string,unknown>)=>client.callTool({name:'taobao_star_'+name,arguments:{order_id:'301',...args}});
  it('exposes 14 restored business tools and no browser handles',async()=>{
    const tools=(await client.listTools()).tools;expect(tools).toHaveLength(15);
    for(const tool of tools){expect(tool.inputSchema.additionalProperties).toBe(false);expect(JSON.stringify(tool.inputSchema)).not.toMatch(/tab_id|browser_id|window_id|cdp_port/);}
    const result=await call('get_order_effect',{start_date:'2026-11-01',end_date:'2026-11-02',variant:'promotion'});
    expect(result.isError).not.toBe(true);expect(result.structuredContent).toMatchObject({order_id:'301',report:{summary:{gmv:'120.00'},trend:[{gmv:'120.00'}]}});
  });
  it('reads content search statistics through MCP and redacts native credential echoes',async()=>{
    const result=await call('list_order_search_words',{});expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({report:[{searchWord:'运动鞋',value:12}]});expect(JSON.stringify(result)).not.toContain('star-fixture-csrf');expect(JSON.stringify(result)).not.toContain('_tb_token_');
  });
  it('queries explicit audiences cross-origin with native cookie isolation',async()=>{
    const result=await call('get_order_crowd_portrait',{days:30,media:['red_book'],target:'种草人群',tag_ids:['gender']});
    expect(result.isError,JSON.stringify(result)).not.toBe(true);expect(result.structuredContent).toMatchObject({report:{audiences:[{coverage:{coverage:100}}]}});
    const gateway=requests.filter(request=>request.path.startsWith('/api/dmp/'));expect(gateway).toHaveLength(3);
    for(const request of gateway){expect(request.cookie).toContain('dmp_fixture=gateway-only');expect(request.cookie).not.toContain('_tb_token_');expect(JSON.stringify(request.params)).not.toContain('star-fixture-csrf');}
    expect(JSON.stringify(result)).not.toContain('gateway-only');
    expect(gateway[0].body.contextParams).toMatchObject({orderId:'301',time:30,media:'red_book'});
  });
  it('checks the conversion population on every row, including the native empty/all convention',async()=>{
    const positive=await call('get_order_conversion',{owner_type:'all'});expect(positive.isError).not.toBe(true);
    try {
      mode='wrong_owner';const mismatch=await call('get_order_conversion',{owner_type:'all'});expect(mismatch.isError).toBe(true);expect(JSON.stringify(mismatch)).toContain('IDENTITY_MISMATCH');
      mode='empty_owner';const empty=await call('get_order_conversion',{owner_type:''});expect(empty.isError).not.toBe(true);expect(empty.structuredContent).toMatchObject({report:{rows:[{ownerType:null,uv:12}]}});
    } finally {mode='normal';}
  });
  it('reports native permission denial without asking for another login',async()=>{
    mode='permission';try{const count=requests.filter(request=>request.path.includes('searchwords')).length;const result=await call('list_order_search_words',{});
      expect(result.isError).toBe(true);expect(JSON.stringify(result)).toContain('PERMISSION_DENIED');expect(requests.filter(request=>request.path.includes('searchwords'))).toHaveLength(count);
    }finally{mode='normal';}
  });
});

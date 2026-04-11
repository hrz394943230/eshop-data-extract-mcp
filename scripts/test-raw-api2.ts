import fs from 'node:fs/promises';
import { HEADERS_BASE, API_BASE } from '../src/config.js';

const cookie = JSON.parse(await fs.readFile(
  `${process.env.HOME}/.eshop-mcp/cookies/default.json`, 'utf-8',
));

const { cookieString, csrfId } = cookie;
const today = new Date().toISOString().slice(0, 10);

// 1. findPage - 看第一个计划的完整字段
console.log('=== findPage 第一个计划完整结构 ===');
const findRes = await fetch(
  `${API_BASE}/campaign/horizontal/findPage.json?csrfId=${csrfId}&bizCode=onebpSite`,
  {
    method: 'POST',
    headers: { ...HEADERS_BASE, Cookie: cookieString },
    body: JSON.stringify({
      bizCode: 'onebpSite',
      offset: 0,
      pageSize: 2,
      statusList: ['start'],
      adgroupRequired: false,
      csrfId,
      rptQuery: {
        fields: 'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum',
        conditionList: [{
          sourceList: ['scene', 'campaign_list'],
          effectEqual: '15',
          unifyType: 'last_click_by_effect_time',
          startTime: today,
          endTime: today,
          isRt: true,
        }],
      },
    }),
  },
);
const findData = await findRes.json() as any;
console.log('count:', findData.data?.count);
console.log('list length:', findData.data?.list?.length);
if (findData.data?.list?.[0]) {
  const first = findData.data.list[0];
  console.log('\n计划字段 (顶层):', Object.keys(first));
  console.log('campaignId:', first.campaignId);
  console.log('campaignName:', first.campaignName);
  console.log('reportInfoList:', JSON.stringify(first.reportInfoList, null, 2));
  // 也看 rptInfo / report 等变体
  console.log('rptInfo:', first.rptInfo);
  console.log('report:', first.report);
}

// 2. report/query - 修正请求格式
console.log('\n=== report/query (修正格式) ===');
const rptRes = await fetch(
  `${API_BASE}/report/query.json?csrfId=${csrfId}&bizCode=onebpSite`,
  {
    method: 'POST',
    headers: { ...HEADERS_BASE, Cookie: cookieString },
    body: JSON.stringify({
      bizCode: 'onebpSite',
      csrfId,
      fields: 'roi,charge,alipayInshopAmt',
      startTime: today,
      endTime: today,
      conditionList: [{
        sourceList: ['scene'],
        effectEqual: '15',
        unifyType: 'last_click_by_effect_time',
        startTime: today,
        endTime: today,
        isRt: true,
      }],
    }),
  },
);
const rptData = await rptRes.json();
console.log(JSON.stringify(rptData, null, 2));

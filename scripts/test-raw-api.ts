import fs from 'node:fs/promises';
import { HEADERS_BASE, API_BASE } from '../src/config.js';

const cookie = JSON.parse(await fs.readFile(
  `${process.env.HOME}/.eshop-mcp/cookies/default.json`, 'utf-8',
));

const { cookieString, csrfId } = cookie;
const today = new Date().toISOString().slice(0, 10);

// 1. checkAccess
console.log('=== checkAccess ===');
const checkRes = await fetch(
  `${API_BASE}/member/checkAccess.json?csrfId=${csrfId}&bizCode=universalBP`,
  {
    method: 'POST',
    headers: { ...HEADERS_BASE, Cookie: cookieString },
    body: JSON.stringify({ bizCode: 'universalBP', csrfId }),
  },
);
const checkData = await checkRes.json();
console.log(JSON.stringify(checkData, null, 2));

// 2. findPage for onesite
console.log('\n=== findPage (onesite, 无状态过滤) ===');
const findRes = await fetch(
  `${API_BASE}/campaign/horizontal/findPage.json?csrfId=${csrfId}&bizCode=onebpSite`,
  {
    method: 'POST',
    headers: { ...HEADERS_BASE, Cookie: cookieString },
    body: JSON.stringify({
      bizCode: 'onebpSite',
      offset: 0,
      pageSize: 5,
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
const findData = await findRes.json();
console.log(JSON.stringify(findData, null, 2).slice(0, 1000));

// 3. report/query for onesite
console.log('\n=== report/query (onesite) ===');
const rptRes = await fetch(
  `${API_BASE}/report/query.json?csrfId=${csrfId}&bizCode=onebpSite`,
  {
    method: 'POST',
    headers: { ...HEADERS_BASE, Cookie: cookieString },
    body: JSON.stringify({
      bizCode: 'onebpSite',
      csrfId,
      fields: 'roi,charge,alipayInshopAmt',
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

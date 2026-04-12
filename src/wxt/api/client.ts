import { REQUEST_TIMEOUT, MAX_CONCURRENCY } from '../../config.js';
import {
  API_BASE,
  HEADERS_BASE,
  PAGE_SIZE,
  SCENE_CONFIG,
  type SceneKey,
} from '../config.js';
import { RateLimiter } from './rate-limiter.js';
import type {
  CheckAccessResponse,
  FindPageResponse,
  CampaignItem,
  ReportQueryResponse,
  ReportSummaryItem,
} from './types.js';

const limiter = new RateLimiter(MAX_CONCURRENCY);

function randomDelay(): Promise<void> {
  const ms = 300 + Math.random() * 200;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiPost<T>(
  endpoint: string,
  csrfId: string,
  bizCode: string,
  body: Record<string, unknown>,
  cookieString: string,
): Promise<T> {
  const url = `${API_BASE}${endpoint}?csrfId=${csrfId}&bizCode=${bizCode}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await limiter.run(() =>
      fetch(url, {
        method: 'POST',
        headers: { ...HEADERS_BASE, Cookie: cookieString },
        body: JSON.stringify(body),
        signal: controller.signal,
      }),
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function apiPostWithRetry<T>(
  endpoint: string,
  csrfId: string,
  bizCode: string,
  body: Record<string, unknown>,
  cookieString: string,
): Promise<T> {
  try {
    return await apiPost<T>(endpoint, csrfId, bizCode, body, cookieString);
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
    return await apiPost<T>(endpoint, csrfId, bizCode, body, cookieString);
  }
}

export async function checkAccess(
  cookieString: string,
  csrfId: string,
): Promise<CheckAccessResponse> {
  return apiPostWithRetry<CheckAccessResponse>(
    '/member/checkAccess.json',
    csrfId,
    'universalBP',
    { bizCode: 'universalBP', csrfId },
    cookieString,
  );
}

export async function fetchPlans(
  scene: SceneKey,
  cookieString: string,
  csrfId: string,
  startDate: string,
  endDate: string,
  statusList: string[],
  maxPlans: number,
): Promise<{ items: CampaignItem[]; totalCount: number }> {
  const { bizCode } = SCENE_CONFIG[scene];
  const allItems: CampaignItem[] = [];
  let totalCount = 0;
  let offset = 0;

  while (allItems.length < maxPlans) {
    if (offset > 0) await randomDelay();

    const body = {
      bizCode,
      offset,
      pageSize: PAGE_SIZE,
      statusList,
      adgroupRequired: false,
      csrfId,
      rptQuery: {
        fields:
          'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum',
        conditionList: [
          {
            sourceList: ['scene', 'campaign_list'],
            effectEqual: '15',
            unifyType: 'last_click_by_effect_time',
            startTime: startDate,
            endTime: endDate,
            isRt: true,
          },
        ],
      },
    };

    const res = await apiPostWithRetry<FindPageResponse>(
      '/campaign/horizontal/findPage.json',
      csrfId,
      bizCode,
      body,
      cookieString,
    );

    // API 返回 data.list + data.count（非 data.result + data.totalCount）
    const list = res.data?.list ?? res.data?.result ?? [];
    if (list.length === 0) break;

    totalCount = res.data?.count ?? res.data?.totalCount ?? 0;
    allItems.push(...list);

    if (list.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { items: allItems.slice(0, maxPlans), totalCount };
}

export async function fetchSummary(
  scene: SceneKey,
  cookieString: string,
  csrfId: string,
  startDate: string,
  endDate: string,
): Promise<ReportSummaryItem> {
  const { bizCode } = SCENE_CONFIG[scene];

  const body = {
    bizCode,
    csrfId,
    fields:
      'roi,charge,click,alipayInshopAmt,alipayInshopNum,adPv,ctr,cvr,ecpc,cartInshopNum',
    conditionList: [
      {
        sourceList: ['scene'],
        effectEqual: '15',
        unifyType: 'last_click_by_effect_time',
        startTime: startDate,
        endTime: endDate,
        isRt: true,
      },
    ],
  };

  const res = await apiPostWithRetry<ReportQueryResponse>(
    '/report/query.json',
    csrfId,
    bizCode,
    body,
    cookieString,
  );

  return res.data?.list?.[0] ?? res.data?.result?.[0] ?? {};
}

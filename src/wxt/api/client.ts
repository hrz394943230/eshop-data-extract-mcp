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

export function isAuthHttpError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /\bHTTP (401|403)\b/.test(err.message);
}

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
  if (!csrfId.trim()) {
    return { info: { ok: false, message: 'WXT csrfId is empty' } };
  }

  return apiPostWithRetry<CheckAccessResponse>(
    '/member/checkAccess.json',
    csrfId,
    'universalBP',
    { bizCode: 'universalBP', csrfId },
    cookieString,
  );
}

export async function probeBusinessAccess(
  cookieString: string,
  csrfId: string,
): Promise<boolean> {
  if (!csrfId.trim()) return false;

  const today = new Date().toISOString().slice(0, 10);
  const { bizCode } = SCENE_CONFIG.onesite;

  try {
    await apiPostWithRetry<FindPageResponse>(
      '/campaign/horizontal/findPage.json',
      csrfId,
      bizCode,
      {
        bizCode,
        offset: 0,
        pageSize: 1,
        statusList: ['start'],
        adgroupRequired: false,
        csrfId,
        rptQuery: {
          fields: 'charge',
          conditionList: [
            {
              sourceList: ['scene', 'campaign_list'],
              effectEqual: '15',
              unifyType: 'last_click_by_effect_time',
              startTime: today,
              endTime: today,
              isRt: true,
            },
          ],
        },
      },
      cookieString,
    );
    return true;
  } catch {
    return false;
  }
}

export async function fetchPlans(
  scene: SceneKey,
  cookieString: string,
  csrfId: string,
  startDate: string,
  endDate: string,
  statusList: string[],
): Promise<{ items: CampaignItem[]; totalCount: number }> {
  const { bizCode } = SCENE_CONFIG[scene];
  const allItems: CampaignItem[] = [];
  let totalCount = 0;
  let offset = 0;

  while (true) {
    if (offset > 0) await randomDelay();

    const body = {
      bizCode,
      offset,
      pageSize: PAGE_SIZE,
      statusList,
      adgroupRequired: true,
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

  return { items: allItems, totalCount };
}

export async function fetchSummary(
  scene: SceneKey,
  cookieString: string,
  csrfId: string,
  startDate: string,
  endDate: string,
): Promise<ReportSummaryItem> {
  const { bizCode } = SCENE_CONFIG[scene];

  // /report/query.json 的 body 是完全扁平结构（不像 /campaign/horizontal/findPage.json
  // 那样把查询条件包在 rptQuery.conditionList 里）。关键字段：
  //   - startTime/endTime 顶层
  //   - sourceList/effectEqual/unifyType 顶层（不是 conditionList）
  //   - queryFieldIn 是数组（不是逗号字符串）
  //   - fromRealTime: true 才能拿到今天的实时数据；false 仅返回已结算的历史数据
  //     经验证 true 对历史日期也有效，只比 false 多 ~0.16% 的未结算增量，
  //     对分析场景更有意义，故一律 true。
  const body = {
    bizCode,
    itemSelectedMode: 'all',
    mx_bizCode: bizCode,
    startTime: startDate,
    endTime: endDate,
    effectEqual: '15',
    unifyType: 'last_click_by_effect_time',
    sourceList: ['scene'],
    queryFieldIn: [
      'roi',
      'charge',
      'click',
      'adPv',
      'ctr',
      'cvr',
      'ecpc',
      'cartInshopNum',
      'alipayInshopAmt',
      'alipayInshopNum',
    ],
    fromRealTime: true,
    allDay: false,
    fromHourTable: true,
    splitType: 'sum',
    queryDomains: [],
    needEffHour: false,
    csrfId,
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

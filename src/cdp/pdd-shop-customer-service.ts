import { z } from 'zod';
import { readCurrentPddDashboard, readPddDashboardCount, readPddDashboardRate, readPddDashboardUpdatedAt } from './pdd-shop-dashboard.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import type { CleanPddText } from './pdd-shop-values.js';
import { readReportPeriod, reportPeriodLabels } from './report-period.js';

const realtimeLabels = {
  reply_rate: ['3分钟回复率(08-23点)', '3分钟回复率(8-23点)'],
  awaiting_reply_people: ['当前待回复人数'],
} as const;
const historyLabels = {
  consulted_people: ['咨询人数'],
  manual_reply_required_people: ['需人工回复的咨询人数'],
  handled_people: ['人工接待人数'],
  manual_reply_rate: ['3分钟人工回复率'],
  average_response_seconds: ['平均人工响应时长'],
} as const;

const people = z.int().nonnegative().nullable();
const rate = z.number().min(0).max(1).nullable();
export const pddShopCustomerServiceOutput = z.strictObject({
  status: z.enum(['results', 'unrecognized']),
  realtime: z.strictObject({
    updated_at_text: z.string().nullable(),
    reply_rate: rate,
    awaiting_reply_people: people,
  }).nullable(),
  history: z.strictObject({
    period_text: z.string().nullable(),
    start_date: z.iso.date().nullable(),
    end_date: z.iso.date().nullable(),
    consulted_people: people,
    manual_reply_required_people: people,
    handled_people: people,
    manual_reply_rate: rate,
    average_response_seconds: z.int().nonnegative().nullable(),
  }).nullable(),
});

function readDuration(display: string | undefined) {
  const match = /^(?:(\d{1,8})\s*分(?:钟)?\s*)?(?:(\d{1,8})\s*秒)?$/.exec(display ?? '');
  if (!match || (match[1] === undefined && match[2] === undefined)) return null;
  const seconds = Number(match[2] ?? 0);
  return match[1] !== undefined && seconds >= 60 ? null : Number(match[1] ?? 0) * 60 + seconds;
}

export async function readPddShopCurrentCustomerService(page: PageProbe, identity: PageIdentity, clean: CleanPddText) {
  const { realtime, history } = await readCurrentPddDashboard(page,identity,clean,{
    heading:'客服数据',
    activeTab:'服务数据',
    realtime:{heading:'实时数据',labels:realtimeLabels,context:['更新时间']},
    history:{heading:'数据总览',labels:historyLabels,context:reportPeriodLabels},
    descriptionActions:['未回复明细'],
  });
  return pddShopCustomerServiceOutput.parse({
    status: realtime || history ? 'results' : 'unrecognized',
    realtime: realtime && {
      updated_at_text: readPddDashboardUpdatedAt(realtime.context['更新时间']),
      reply_rate: readPddDashboardRate(realtime.values.reply_rate),
      awaiting_reply_people: readPddDashboardCount(realtime.values.awaiting_reply_people),
    },
    history: history && {
      ...readReportPeriod(history.context),
      consulted_people: readPddDashboardCount(history.values.consulted_people),
      manual_reply_required_people: readPddDashboardCount(history.values.manual_reply_required_people),
      handled_people: readPddDashboardCount(history.values.handled_people),
      manual_reply_rate: readPddDashboardRate(history.values.manual_reply_rate),
      average_response_seconds: readDuration(history.values.average_response_seconds),
    },
  });
}

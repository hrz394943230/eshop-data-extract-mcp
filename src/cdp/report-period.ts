import { z } from 'zod';

export const reportPeriodDisplayLabels = ['统计周期', '统计时间', '数据日期'] as const;
const rangeLabels = [...reportPeriodDisplayLabels, '日期范围'] as const;
export const reportPeriodLabels = [...rangeLabels, '开始日期', '结束日期'] as const;

const reportDate = z.iso.date().refine(value => !value.startsWith('0000-'));

export const reportDayLabel = z.string().regex(/^(?:\d{4}-\d{2}-\d{2}|\d{8}|\d{2}-\d{2})$/).refine(label => {
  if (/^\d{8}$/.test(label)) {
    return reportDate.safeParse(`${label.slice(0, 4)}-${label.slice(4, 6)}-${label.slice(6)}`).success;
  }
  if (/^\d{2}-\d{2}$/.test(label)) return reportDate.safeParse(`2000-${label}`).success;
  return reportDate.safeParse(label).success;
}, '平台日期标签使用 YYYY-MM-DD、YYYYMMDD 或 MM-DD');

function readRange(first: unknown, last: unknown) {
  const start = reportDate.safeParse(first);
  const end = reportDate.safeParse(last);
  return start.success && end.success && start.data <= end.data
    ? { start_date: start.data, end_date: end.data } : null;
}

export function readReportPeriod(values: Record<string, string>) {
  const unavailable = { period_text: null, start_date: null, end_date: null };
  const displayedPeriods = rangeLabels.filter(label => Object.hasOwn(values, label)).map(label => values[label]);
  if (displayedPeriods.some(value => value === '')) return unavailable;
  const periods = new Set(displayedPeriods);
  if (periods.size > 1) return unavailable;

  const hasBounds = Object.hasOwn(values, '开始日期') || Object.hasOwn(values, '结束日期');
  const bounds = hasBounds ? readRange(values['开始日期'], values['结束日期']) : null;
  if (hasBounds && !bounds) return unavailable;

  const [text] = periods;
  if (!text) {
    if (!bounds) return unavailable;
    const { start_date, end_date } = bounds;
    const period_text = start_date === end_date ? start_date : `${start_date} 至 ${end_date}`;
    return { period_text, ...bounds };
  }

  const dates = /^(\d{4}-\d{2}-\d{2})(?:\s*(?:至|~|～|—)\s*(\d{4}-\d{2}-\d{2}))?$/.exec(text);
  const range = dates ? readRange(dates[1], dates[2] ?? dates[1]) : null;
  if (range && (!bounds || (range.start_date === bounds.start_date && range.end_date === bounds.end_date))) {
    return { period_text: text, ...range };
  }
  return !bounds && /^(?:今天|今日|昨天|昨日|最?近\s*\d{1,3}\s*天)$/.test(text)
    ? { ...unavailable, period_text: text } : unavailable;
}

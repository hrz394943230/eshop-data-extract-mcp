import { z } from 'zod';

export type CleanPddText = (text: string) => string;

export const pddOrderId = /^\d{6}-\d{8,30}$/;
export const pddTimestampPattern = String.raw`\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?`;
export const pddTimestamp = new RegExp('^' + pddTimestampPattern + '$');
export const pddTimeRange = new RegExp('^(' + pddTimestampPattern + ')\\s*(?:~|～|至)\\s*(' + pddTimestampPattern + ')$');
export const validPddDisplayDate = (value: string) => z.iso.date().safeParse(value.slice(0,10)).success;

export function safePddText(value: string | undefined, clean: CleanPddText): string | null {
  return value && value.length <= 240 && !/^[-–—]+$/.test(value) && clean(value) === value ? value : null;
}

const money = /^(?:([+-])\s*[¥￥]?|[¥￥]\s*([+-])?)?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?\s*元?$/;

export function pddMoneyFen(display: string, clean: CleanPddText): number | null {
  if (clean(display) !== display) return null;
  const parsed = money.exec(display);
  if (!parsed) return null;
  const [,sign,currencySign,yuan,fraction = ''] = parsed;
  const cents = BigInt(yuan.replaceAll(',','')) * 100n + BigInt(fraction.padEnd(2,'0'));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const value = Number((sign ?? currencySign) === '-' ? -cents : cents);
  return clean(String(value)) === String(value) ? value : null;
}

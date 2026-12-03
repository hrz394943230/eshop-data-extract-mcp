import { CdpPageError } from '../../cdp/page-errors.js';

export function readDmpReportDate(value: unknown) {
  const reported = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof reported !== 'string') return null;
  const date = reported.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) && parsed.getUTCFullYear() >= 1 && parsed.toISOString().slice(0, 10) === date
    ? { date, reported } : null;
}

export function readSpuReportId(value: unknown): string | null {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^(?!0+$)\d{1,32}$/.test(id) ? id.replace(/^0+/, '') : null;
}

export function assertDmpReportScopeId(reported: unknown, expectedId: string) {
  if (reported === null || reported === undefined) return;
  const reportedId = readSpuReportId(reported);
  if (!reportedId) throw new CdpPageError('PAGE_READ_FAILED');
  if (reportedId !== expectedId) throw new CdpPageError('IDENTITY_MISMATCH');
}

export function readDmpReportFlag(value: unknown) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

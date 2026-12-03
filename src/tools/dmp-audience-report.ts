import { z } from 'zod';
import { isCdpPermissionDenied } from '../cdp/page-errors.js';
import { getLeafAudienceTags, readDmpReportValue, type LeafAudienceTagBucket, type LeafAudienceTagChart } from '../dmp/index.js';

const categoryId = z.string().regex(/^(?!0+$)\d{1,32}$/);
const value = z.union([z.number(), z.string()]).nullable();

function reportLabel(value: unknown): string | null {
  return typeof value === 'string' && readDmpReportValue(value) !== null ? value.trim() : null;
}

function listStatus(list: unknown[] | null, hasResults: boolean): 'results' | 'empty' | 'unavailable' {
  return hasResults ? 'results' : list?.length === 0 ? 'empty' : 'unavailable';
}

export const audienceTag = z.strictObject({ id: categoryId, name: z.string().min(1) });
export const audienceBucket = z.strictObject({ option_id: value, option_name: z.string(), option_group_id: value, share: value });
export const tagChartStatus = z.enum(['results', 'empty', 'unavailable', 'configuration_required']);
export async function readAudienceReport<T>(read: () => Promise<T>, allowPermissionDenied = false) {
  try {
    return { data: await read(), permissionDenied: false } as const;
  } catch (error) {
    if (!allowPermissionDenied || !isCdpPermissionDenied(error)) throw error;
    return { data: null, permissionDenied: true } as const;
  }
}

export async function readAudienceTags(seed: Record<string, unknown>) {
  const tagList = await getLeafAudienceTags(seed);
  const tags = (tagList ?? []).flatMap(tag => {
    const id = categoryId.safeParse(Number.isSafeInteger(tag?.id) ? String(tag?.id) : tag?.id);
    const name = reportLabel(tag?.tagName);
    return id.success && name ? [{ id: id.data, name }] : [];
  });
  const tag_status = listStatus(tagList, tags.length > 0);
  return { tag_status, tags };
}

export function readAudienceChart(payload: LeafAudienceTagChart) {
  const buckets = payload.kind === 'chart' ? payload.buckets : null;
  const matchable = new Set<z.infer<typeof audienceBucket>>();
  const rows = (buckets ?? []).flatMap(bucket => {
    if (!bucket) return [];
    const name = reportLabel(bucket.optionName);
    const row = readAudienceBucket(bucket, name ?? '');
    const groupRepresented = row.option_group_id !== null || bucket.optionGroupId === undefined || bucket.optionGroupId === null;
    if (bucket.identityIntact && groupRepresented) matchable.add(row);
    return name === null ? [] : [row];
  });
  const status = payload.kind === 'chart' ? listStatus(buckets, rows.some(row => row.share !== null))
    : payload.kind === 'permission_denied' ? 'unavailable' : payload.kind;
  const notice = payload.kind === 'chart' ? reportLabel(payload.notice) : null;
  return { status, notice, skipped_rows: (buckets?.length ?? 0) - rows.length, rows, matchable, permissionDenied: payload.kind === 'permission_denied' };
}

function readAudienceBucket(row: LeafAudienceTagBucket, option_name: string): z.infer<typeof audienceBucket> {
  return { option_name, option_id: readDmpReportValue(row.optionValue), option_group_id: readDmpReportValue(row.optionGroupId),
    share: readDmpReportValue(row.rate) };
}

type AudienceBucket = z.infer<typeof audienceBucket>;
export type AudienceChart = ReturnType<typeof readAudienceChart>;

type AudienceMatch = { coerceOption: boolean; coerceGroup: boolean };
type BucketIndex = Map<string, AudienceBucket | null>;

function bucketKeys(id: AudienceBucket['option_id'], coerce: boolean, search: boolean): string[] {
  if (id === null) return [];
  const type = typeof id;
  const keys = [type + ':' + id];
  if (coerce) {
    const number = Number(id);
    if (Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number))) {
      const compatibleType = search ? (type === 'number' ? 'string' : 'number') : type;
      // Coercion applies only to opposite types, so two distinct string IDs keep separate identities.
      keys.push('alias:' + compatibleType + ':' + number);
    }
  }
  return keys;
}

function groupedBucketKeys(options: string[], groups: string[]): string[] {
  return options.flatMap(option => groups.map(group => JSON.stringify([option, group])));
}

function indexAudienceBuckets(rows: AudienceBucket[], mode: AudienceMatch) {
  const options: BucketIndex = new Map();
  const groups: BucketIndex = new Map();
  for (const row of rows) {
    const optionKeys = bucketKeys(row.option_id, mode.coerceOption, false);
    const groupKeys = bucketKeys(row.option_group_id, mode.coerceGroup, false);
    for (const key of optionKeys) options.set(key, options.has(key) ? null : row);
    for (const key of groupedBucketKeys(optionKeys, groupKeys)) groups.set(key, groups.has(key) ? null : row);
  }
  return { options, groups };
}

function uniqueAudienceBucket(index: BucketIndex, keys: string[]): AudienceBucket | null | undefined {
  let result: AudienceBucket | undefined;
  for (const key of keys) {
    const row = index.get(key);
    if (row === undefined) continue;
    if (row === null || (result && result !== row)) return null;
    result = row;
  }
  return result;
}

function audienceBucketCounterpart(row: AudienceBucket, index: ReturnType<typeof indexAudienceBuckets>, mode: AudienceMatch) {
  const optionKeys = bucketKeys(row.option_id, mode.coerceOption, true);
  const groupKeys = bucketKeys(row.option_group_id, mode.coerceGroup, true);
  const grouped = uniqueAudienceBucket(index.groups, groupedBucketKeys(optionKeys, groupKeys));
  if (grouped !== undefined) return grouped;
  const ungrouped = uniqueAudienceBucket(index.options, optionKeys);
  return ungrouped && (row.option_group_id === null || ungrouped.option_group_id === null) ? ungrouped : null;
}

function displayShare(share: AudienceBucket['share']): number | null {
  if (share === null || (typeof share === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(share.trim()))) return null;
  const ratio = Number(share);
  return ratio >= 0 && ratio <= 1 ? Number((ratio * 100).toFixed(2)) : null;
}

function audienceTgi(analysis: AudienceBucket, comparison: AudienceBucket): number | null {
  const first = displayShare(analysis.share);
  const second = displayShare(comparison.share);
  if (first === null || second === null) return null;
  return second === 0 ? 0 : Number((first / second * 100).toFixed(2));
}

function audienceRowPairs(analysis: AudienceBucket[], comparison: AudienceBucket[], mode: AudienceMatch) {
  const analysisIndex = indexAudienceBuckets(analysis, mode);
  const comparisonIndex = indexAudienceBuckets(comparison, mode);
  const pairs = new Map<AudienceBucket, AudienceBucket>();
  for (const row of analysis) {
    const candidate = audienceBucketCounterpart(row, comparisonIndex, mode);
    if (candidate && audienceBucketCounterpart(candidate, analysisIndex, mode) === row) pairs.set(row, candidate);
  }
  return pairs;
}

export function matchAudienceRows(analysis: AudienceChart | null, comparison: AudienceChart | null) {
  const modes = [
    { coerceOption: false, coerceGroup: false },
    { coerceOption: false, coerceGroup: true },
    { coerceOption: true, coerceGroup: true },
  ];
  const matched = new Map<AudienceBucket, AudienceBucket>();
  const included = new Set<AudienceBucket>();
  const analysisCandidates = [...(analysis?.matchable ?? [])];
  const comparisonCandidates = [...(comparison?.matchable ?? [])];
  const analysisRows = new Set(analysis?.rows ?? []);
  const comparisonRows = new Set(comparison?.rows ?? []);
  for (const mode of modes) {
    const pairs = audienceRowPairs(analysisCandidates.filter(row => !matched.has(row)),
      comparisonCandidates.filter(row => !included.has(row)), mode);
    for (const [row, counterpart] of pairs) {
      if (!analysisRows.has(row) || !comparisonRows.has(counterpart)) continue;
      matched.set(row, counterpart);
      included.add(counterpart);
    }
  }
  return [
    ...(analysis?.rows ?? []).map(row => {
      const match = matched.get(row) ?? null;
      return { analysis: row, comparison: match, tgi: match ? audienceTgi(row, match) : null };
    }),
    ...(comparison?.rows ?? []).filter(row => !included.has(row)).map(row => ({ analysis: null, comparison: row, tgi: null })),
  ];
}

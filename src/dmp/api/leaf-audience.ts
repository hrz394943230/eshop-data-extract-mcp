import { createHash } from 'node:crypto';
import { CdpPageError, isCdpPermissionDenied } from '../../cdp/page-errors.js';
import { DMP_API_BASE } from '../config.js';
import { fetchDmpPage, withDmpReportPage } from './cdp-session.js';
import { listShopCategories } from './client.js';

const portraitPath = '/api_2/goods/insight/portrait';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function reportList(value: unknown): unknown[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) throw new CdpPageError('PAGE_READ_FAILED');
  return value;
}

function reportRecord(value: unknown): Record<string, unknown> | null {
  if (value === null) return null;
  const result = record(value);
  if (!result) throw new CdpPageError('PAGE_READ_FAILED');
  return result;
}

function optionFields(value: unknown) {
  const row = record(value);
  return row && {
    value: row.value, name: row.name, isDefault: Boolean(row.isDefault), isDefaultCompare: Boolean(row.isDefaultCompare),
    valueChecksum: checksum([row.value ?? null]), nameChecksum: checksum([row.name ?? null]),
  };
}

function verifyAudienceOption(option: ReturnType<typeof optionFields>) {
  if (!option) return null;
  const { valueChecksum, nameChecksum, ...fields } = option;
  return {
    ...fields,
    valueIntact: checksum([fields.value ?? null]) === valueChecksum,
    nameIntact: checksum([fields.name ?? null]) === nameChecksum,
  };
}

export type AudienceSubjectKind = 'category' | 'item';
const subjectTypes = { category: '1', item: '3' } as const;

export async function getLeafAudienceChannels(kind: AudienceSubjectKind = 'category') {
  const channels = await fetchDmpPage<Array<{
    option: ReturnType<typeof optionFields>; behaviors: Array<ReturnType<typeof optionFields>>;
  }> | null>({
    base: DMP_API_BASE, path: portraitPath + '/channel', method: 'GET', params: { type: subjectTypes[kind] },
    projectData: data => reportList(reportRecord(data)?.channelList)?.map(row => ({
      option: optionFields(row), behaviors: (reportList(record(row)?.behaviorList) ?? []).map(optionFields),
    })) ?? null,
  });
  return channels?.map(({ option, behaviors }) => ({
    option: verifyAudienceOption(option), behaviors: (behaviors ?? []).map(verifyAudienceOption),
  })) ?? null;
}

type FilterValue = number | string;
export type AudienceSubject = { kind: AudienceSubjectKind; id: FilterValue };
export type AudienceBehavior = {
  channelValue: FilterValue; channelName: string; behaviorValue: FilterValue; behaviorName: string;
};

function canonicalId(value: unknown): string | null {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^(?!0+$)\d{1,32}$/.test(id) ? id.replace(/^0+/, '') : null;
}

type VerifiedAudienceSubject = { id: FilterValue; canonicalId: string; name: unknown };

function hasCategoryValue(value: unknown) {
  return value !== null && value !== undefined && value !== '' && value !== 0 &&
    (typeof value !== 'string' || !/^0+$/.test(value));
}

function projectLeafAudienceCategories(data: unknown, categoryIds: string[]): VerifiedAudienceSubject[] {
  const catalog = reportList(data);
  if (catalog === null) throw new CdpPageError('PAGE_READ_FAILED');
  const categories = new Map<string, VerifiedAudienceSubject>();
  const parents = new Set<string>();
  const remember = (normalized: string | null, id: unknown, name: unknown) => {
    if (normalized && ((name !== undefined && name !== null) || !categories.has(normalized))) {
      categories.set(normalized, { id: id as FilterValue, canonicalId: normalized, name });
    }
  };
  const addLowerCategory = (parent: string, id: unknown, name: unknown) => {
    if (!hasCategoryValue(id)) return null;
    const normalized = canonicalId(id);
    if (normalized !== parent) {
      parents.add(parent);
      remember(normalized, id, name);
    }
    return normalized;
  };
  // Flat paths declare all levels in one row. Nested leaf rows need a verified second-level node.
  for (const entry of catalog) {
    const row = record(entry);
    if (!row) continue;
    const first = canonicalId(row.cate1Id);
    if (!first) continue;
    remember(first, row.cate1Id, row.cate1Name);
    const inlineSecond = addLowerCategory(first, row.cate2Id, row.cate2Name);
    if (inlineSecond) addLowerCategory(inlineSecond, row.leafCateId, row.leafCateName);
    for (const child of reportList(row.children) ?? []) {
      const lower = record(child);
      if (!lower) continue;
      const second = addLowerCategory(first, lower.cate2Id, lower.cate2Name);
      if (second) {
        addLowerCategory(second, lower.leafCateId, lower.leafCateName);
        for (const descendant of reportList(lower.children) ?? []) {
          const leaf = record(descendant);
          addLowerCategory(second, leaf?.leafCateId, leaf?.leafCateName);
        }
      } else if (inlineSecond && (lower.cate2Id === undefined || lower.cate2Id === null)) {
        addLowerCategory(inlineSecond, lower.leafCateId, lower.leafCateName);
      }
    }
  }
  return categoryIds.map(categoryId => {
    const id = canonicalId(categoryId);
    const category = id === null || parents.has(id) ? undefined : categories.get(id);
    if (!category) throw new CdpPageError('REPORT_FILTER_INVALID');
    return category;
  });
}

export async function findLeafAudienceCategories(categoryIds: string[]): Promise<VerifiedAudienceSubject[]> {
  // Establish the hierarchy before credential filtering can remove any child IDs.
  const selected = await listShopCategories(data => projectLeafAudienceCategories(data, categoryIds));
  if (selected.some((category, index) => canonicalId(category.id) !== canonicalId(categoryIds[index]) ||
      category.canonicalId !== canonicalId(categoryIds[index]))) throw new CdpPageError('PAGE_READ_FAILED');
  return selected;
}

export async function findLeafAudienceItem(itemId: string, keyword?: string) {
  const expectedId = canonicalId(itemId);
  if (expectedId === null) throw new CdpPageError('REPORT_FILTER_INVALID');
  const item = await fetchDmpPage<{ id: FilterValue; name: unknown } | null>({
    base: DMP_API_BASE, path: '/api_2/goods/item/list', method: 'GET', params: { keyword: keyword ?? expectedId, pageSize: 100 },
    projectData(data) {
      const list = reportList(reportRecord(data)?.list);
      if (list === null) throw new CdpPageError('PAGE_READ_FAILED');
      const matches = list.map(record).filter(row => row && canonicalId(row.id) === expectedId);
      const first = matches[0];
      if (!first) return null;
      if (matches.some(row => row?.id !== first.id || row?.name !== first.name)) throw new CdpPageError('REPORT_FILTER_INVALID');
      return { id: first.id, name: first.name };
    },
  });
  if (item === null) throw new CdpPageError('REPORT_FILTER_INVALID');
  if (canonicalId(item.id) !== expectedId) throw new CdpPageError('PAGE_READ_FAILED');
  return { ...item, canonicalId: expectedId };
}

function checksum(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function keepForNextRequest<T extends Record<string, unknown> | string>(value: T) {
  return { value, checksum: checksum(value) };
}

function readForNextRequest<T extends Record<string, unknown> | string>(entry: { value: T; checksum: string }): T {
  // Opaque values can be reused only if the shared credential sanitizer left the full wire value intact.
  if (!entry?.value || checksum(entry.value) !== entry.checksum) throw new CdpPageError('PAGE_READ_FAILED');
  return entry.value;
}

async function fetchAudienceSelection(path: string, body: Record<string, unknown>) {
  const selection = await fetchDmpPage<ReturnType<typeof keepForNextRequest<Record<string, unknown>>> | null>({
    base: DMP_API_BASE, path: portraitPath + path, method: 'POST', body,
    projectData(data) {
      const value = reportRecord(reportRecord(data)?.selectTagOptionSet ?? null);
      return value && Object.keys(value).length > 0 ? keepForNextRequest(value) : null;
    },
  });
  return selection && readForNextRequest(selection);
}

export function getLeafAudienceSelection(subject: AudienceSubject, period: number, behaviors: AudienceBehavior[]) {
  return fetchAudienceSelection('/crowd', {
    type: subjectTypes[subject.kind], subjectId: subject.id, period: String(period),
    channelBehaviorList: behaviors.map(row => ({ ...row, text: row.channelName + '-' + row.behaviorName,
      value: row.channelValue + '-' + row.behaviorValue })),
  });
}

export function getSpuAudienceSelection(spuId: string, statusIds: readonly number[]) {
  return fetchAudienceSelection('/spu/crowd', { subjectId: spuId, statusIdList: statusIds });
}

export function getLeafAudienceCoverage(selection: Record<string, unknown>): Promise<{
  coverage: unknown; hint: unknown; showChart: unknown; suppressed: boolean;
} | null> {
  return fetchDmpPage({ base: DMP_API_BASE, path: portraitPath + '/coverage', method: 'POST',
    body: { selectTagOptionSet: selection },
    projectData(data) {
      const report = reportRecord(data);
      return report && { coverage: report.hintDataSecurityInfo ? null : report.coverage,
        hint: report.hintDataSecurityInfo, showChart: report.showChart, suppressed: Boolean(report.hintDataSecurityInfo) };
    },
  });
}

function crowdId(selection: Record<string, unknown>): FilterValue | undefined {
  const source = selection.selectTagOptionSet;
  // A live crowd definition nests its own nodes here and carries no crowd id;
  // the platform accepts tag/list without crowdId in that case.
  if (!Array.isArray(source)) return undefined;
  const value = record(source?.[0])?.id;
  if ((typeof value === 'string' && value.trim().length > 0) ||
      (typeof value === 'number' && Number.isSafeInteger(value))) return value;
  return undefined;
}

export function getLeafAudienceTags(selection: Record<string, unknown>): Promise<Array<{
  id: unknown; tagName: unknown;
} | null> | null> {
  const id = crowdId(selection);
  return fetchDmpPage({ base: DMP_API_BASE, path: '/api_2/analysis/insight/tag/list', method: 'POST',
    body: { tagGroupIds: ['6851'], ...(id === undefined ? {} : { crowdId: id }) },
    projectData: data => reportList(data)?.map(row => {
      const tag = record(row);
      return tag && { id: canonicalId(tag.id) ? tag.id : null, tagName: tag.tagName };
    }) ?? null,
  });
}

type AudienceTagBucketFields = { optionValue: unknown; optionName: unknown; rate: unknown; optionGroupId: unknown };
export type LeafAudienceTagBucket = AudienceTagBucketFields & { identityIntact: boolean };

function audienceBucketIdentity(row: AudienceTagBucketFields) {
  return checksum([row.optionValue ?? null, row.optionGroupId ?? null]);
}

async function getAudienceTagConfiguration(tagId: string) {
  if (!/^(?!0+$)\d{1,32}$/.test(tagId)) throw new CdpPageError('REPORT_FILTER_INVALID');
  const metadata = await fetchDmpPage<{ multiGroup: boolean; defaults: { value: string; checksum: string } | null } | null>({
    base: DMP_API_BASE, path: '/api_2/tag/' + tagId, method: 'GET', params: { appCode: 'dmpBase' },
    projectData(data) {
      const report = reportRecord(data);
      const tag = record(report?.result ?? report?.tag);
      if (!tag) return null;
      const groups = reportList(tag.tagOptionGroupDTOs ?? tag.optionGroups) ?? [];
      const visible = groups.filter(group => {
        const ext = record(record(group)?.ext);
        return !ext?.hideInFront && !ext?.forceHideInFront;
      });
      const additions = reportList(tag.tagAdditionsDTOs ?? tag.tagAdditions) ?? [];
      const defaults = record(additions.find(item => record(item)?.dataKey === 'tag_insight_defalut_value'))?.dataValue;
      return { multiGroup: visible.length > 1, defaults: typeof defaults === 'string' ? keepForNextRequest(defaults) : null };
    },
  });
  if (!metadata) return { kind: 'unavailable' } as const;
  const multiGroupOptions: unknown = metadata.defaults ? JSON.parse(readForNextRequest(metadata.defaults)) : undefined;
  if (multiGroupOptions !== undefined && !Array.isArray(multiGroupOptions)) throw new CdpPageError('PAGE_READ_FAILED');
  if (metadata.multiGroup && !multiGroupOptions?.some(option => {
    const type = record(option)?.optionType;
    return type === 1 || type === '1';
  })) {
    return { kind: 'configuration_required' } as const;
  }
  return { kind: 'ready', multiGroupOptions } as const;
}

async function fetchAudienceTagChart(
  selection: Record<string, unknown>, tagId: string, isComparison: boolean, multiGroupOptions: unknown[] | undefined,
) {
  const extra = isComparison ? null : record(reportList(selection.selectTagOptionSet)?.[1]);
  const extraOptions = reportList(extra?.selectTagOptionSet);
  const ext = record(selection.ext);
  const chart = await fetchDmpPage<{
    buckets: Array<(AudienceTagBucketFields & { identityChecksum: string }) | null> | null;
    notice: unknown;
  }>({
    base: DMP_API_BASE, path: '/api_2/analysis/tag/' + tagId, method: 'POST',
    body: {
      version: '2.0', needUnknown: false, crowdId: crowdId(selection), ext: ext ?? {},
      ...(ext ? {} : { selectTagOptionSet: selection }),
      ...(extraOptions?.length ? { extraSelectTagOptionSet: extra } : {}),
      ...(multiGroupOptions ? { multiGroupOptions } : {}),
    },
    projectData(data) {
      if (Array.isArray(data) && data.length === 0) return { buckets: [], notice: null };
      const report = reportRecord(data);
      if (report && Object.keys(report).length === 0) return { buckets: [], notice: null };
      const buckets = reportList(report?.chartDataFull)?.map(row => {
        const entry = record(row);
        if (!entry) return null;
        const fields = { optionValue: entry.optionValue, optionName: entry.optionName, rate: entry.rate, optionGroupId: entry.tagOptionGroupId };
        return { ...fields, identityChecksum: audienceBucketIdentity(fields) };
      }) ?? null;
      return { buckets, notice: report?.errorMsg ?? null };
    },
  });
  const buckets = chart.buckets?.map(row => {
    if (!row) return null;
    const { identityChecksum, ...fields } = row;
    return { ...fields, identityIntact: audienceBucketIdentity(fields) === identityChecksum };
  }) ?? null;
  return { buckets, notice: chart.notice };
}

type ChartRequest = { selection: Record<string, unknown>; isComparison: boolean };
export type LeafAudienceTagChart =
  { kind: 'configuration_required' | 'unavailable' | 'permission_denied' } |
  { kind: 'chart'; buckets: Array<LeafAudienceTagBucket | null> | null; notice: unknown };

export async function getLeafAudienceTagCharts(tagId: string, requests: ChartRequest[]): Promise<LeafAudienceTagChart[]> {
  if (requests.length === 0) return [];
  return withDmpReportPage(async () => {
    const config = await getAudienceTagConfiguration(tagId).catch(error => {
      if (!isCdpPermissionDenied(error)) throw error;
      return { kind: 'permission_denied' } as const;
    });
    if (config.kind !== 'ready') return requests.map(() => config);
    const results = await Promise.allSettled(requests.map(async ({ selection, isComparison }) => ({
      kind: 'chart' as const, ...await fetchAudienceTagChart(selection, tagId, isComparison, config.multiGroupOptions),
    })));
    return results.map(result => {
      if (result.status === 'rejected') {
        if (!isCdpPermissionDenied(result.reason)) throw result.reason;
        return { kind: 'permission_denied' };
      }
      return result.value;
    });
  });
}

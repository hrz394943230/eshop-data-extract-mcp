import { CdpPageError, isCdpPermissionDenied } from '../../cdp/page-errors.js';
import { DMP_API_BASE, DMP_GW_BASE } from '../config.js';
import { fetchDmpPage, getDmpReportIdentity, withDmpReportPage } from './cdp-session.js';
import { getVerifiedInsightItemInfo } from './insight-raw.js';
import { assertDmpReportScopeId, readDmpReportFlag, readSpuReportId } from './report-values.js';
import { getSpuSubject } from './spu-asset-flow.js';

const catalogs = {
  item: { base: DMP_GW_BASE, path: '/api/goods/benchmark/list', subjectField: 'itemId' },
  spu: { base: DMP_API_BASE, path: '/api_2/goods/spu/benchmark/list', subjectField: 'spuId' },
} as const;

type CatalogKind = keyof typeof catalogs;
type PoolRow = {
  benchmarkId: unknown;
  benchmarkName: unknown;
  cateName: unknown;
  type: unknown;
  createtime: unknown;
  disable: unknown;
  locked: unknown;
};
type PoolCatalog = { list: Array<PoolRow | null> | null; quotaInfo: { usedCount: unknown; totalQuota: unknown; leftCount: unknown } };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readPoolInteger(value: unknown) {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function preserveValid(value: unknown, read: (value: unknown) => number | boolean | string | null): unknown {
  return read(value) === null ? null : value;
}

async function readItemCategory(itemId: string) {
  const item = await getVerifiedInsightItemInfo(itemId, data => {
    const row = record(data);
    return row && { id: row.id, itemId: row.itemId, cateId: preserveValid(row.cateId, readSpuReportId) };
  });
  return readSpuReportId(item.cateId);
}

export async function getDmpBenchmarkPools(kind: CatalogKind, requestedId: string) {
  const subjectId = readSpuReportId(requestedId.trim());
  if (!subjectId) throw new CdpPageError('REPORT_FILTER_INVALID');
  return withDmpReportPage(async () => {
    if (!getDmpReportIdentity().storeId) throw new CdpPageError('AUTH_UNVERIFIED');
    const categoryId = kind === 'item' ? await readItemCategory(subjectId)
      : (await getSpuSubject(subjectId)).categoryId;
    if (!categoryId) throw new CdpPageError('PAGE_READ_FAILED');
    const { base, path, subjectField } = catalogs[kind];
    try {
      const sanitized = await fetchDmpPage<PoolCatalog>({
        base, path, method: 'GET', params: { [subjectField]: subjectId, cateId: categoryId },
        projectData(data): PoolCatalog {
          const scope = record(data);
          if (data !== null && !scope) throw new CdpPageError('PAGE_READ_FAILED');
          assertDmpReportScopeId(scope?.[subjectField], subjectId);
          assertDmpReportScopeId(scope?.cateId, categoryId);
          const rawList = scope?.list ?? null;
          if (rawList !== null && !Array.isArray(rawList)) throw new CdpPageError('PAGE_READ_FAILED');
          const list = rawList?.map((entry: unknown) => {
            const row = record(entry);
            if (!row) return null;
            assertDmpReportScopeId(row.cateId, categoryId);
            const { benchmarkId, benchmarkName, cateName, type, createtime, locked } = row;
            return { benchmarkId: preserveValid(benchmarkId, readSpuReportId), benchmarkName, cateName,
              type: preserveValid(type, readPoolInteger), createtime, locked: preserveValid(locked, readDmpReportFlag),
              disable: kind === 'item' ? preserveValid(row.disable, readDmpReportFlag) : null };
          }) ?? null;
          const quota = record(scope?.quotaInfo);
          return { list, quotaInfo: { usedCount: preserveValid(quota?.usedCount, readPoolInteger),
            totalQuota: preserveValid(quota?.totalQuota, readPoolInteger), leftCount: preserveValid(quota?.leftCount, readPoolInteger) } };
        },
      });
      const quota = sanitized.quotaInfo;
      const catalog = {
        list: sanitized.list?.map(row => row && { ...row, type: readPoolInteger(row.type),
          locked: readDmpReportFlag(row.locked), disable: readDmpReportFlag(row.disable) }) ?? null,
        quota: { used: readPoolInteger(quota?.usedCount), total: readPoolInteger(quota?.totalQuota), remaining: readPoolInteger(quota?.leftCount) },
      };
      return { subjectId, categoryId, catalog, permissionDenied: false };
    } catch (error) {
      if (!isCdpPermissionDenied(error)) throw error;
      return { subjectId, categoryId, catalog: null, permissionDenied: true };
    }
  });
}

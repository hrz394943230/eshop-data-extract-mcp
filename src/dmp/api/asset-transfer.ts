import { CdpPageError } from '../../cdp/page-errors.js';
import { DMP_API_BASE } from '../config.js';
import { fetchDmpPage } from './cdp-session.js';
import { assertDmpReportScopeId, readSpuReportId } from './report-values.js';

type AssetTransferScope = {
  subjectType: 1 | 2;
  subjectId: string;
  endDate: string;
  period: number;
  benchmarkId?: number | string;
};

const assetTransferPath = '/api_2/goods/view/compete';

type TransferFilters = AssetTransferScope & { transferType?: number; statusId?: number; page?: number; pageSize?: number };

function checkTransferScope(data: unknown, filters: TransferFilters) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const report = data as Record<string, unknown>;
  assertDmpReportScopeId(report.subjectId, readSpuReportId(filters.subjectId) ?? filters.subjectId);
  const { benchmarkId, endDate } = report;
  if ((benchmarkId != null && (filters.benchmarkId === undefined ? ![0, '0', ''].includes(benchmarkId as string | number)
    : !readSpuReportId(benchmarkId) || String(benchmarkId) !== String(filters.benchmarkId))) ||
      (endDate != null && String(endDate).replaceAll('-', '') !== filters.endDate.replaceAll('-', ''))) {
    throw new CdpPageError('REPORT_FILTER_INVALID');
  }
  for (const field of ['subjectType', 'period', 'transferType', 'statusId', 'page', 'pageSize'] as const) {
    if (filters[field] !== undefined && report[field] != null && String(report[field]) !== String(filters[field])) {
      throw new CdpPageError('REPORT_FILTER_INVALID');
    }
  }
}

function fetchAssetTransfer<T>(path: string, scope: TransferFilters, projectData?: (data: unknown) => T) {
  return fetchDmpPage<T>({ base: DMP_API_BASE, path: assetTransferPath + path, method: 'GET', params: scope,
    projectData(data) {
      checkTransferScope(data, scope);
      return projectData ? projectData(data) : data;
    },
  });
}

export function fetchAssetTransferOverview<T = unknown>(scope: AssetTransferScope, projectData?: (data: unknown) => T): Promise<T> {
  return fetchAssetTransfer('/transfer/overview', scope, projectData);
}

export function fetchAssetTransferChannels<T = unknown>(
  scope: AssetTransferScope & { transferType: 1 | 2 | 3 }, projectData?: (data: unknown) => T,
): Promise<T> {
  return fetchAssetTransfer('/transfer/channel', scope, projectData);
}

export function fetchAssetTransferSubjects<T = unknown>(
  scope: AssetTransferScope & { statusId: number; transferType: number; page?: number; pageSize?: number },
  projectData?: (data: unknown) => T,
): Promise<T> {
  return fetchAssetTransfer('/subject/list', scope, projectData);
}

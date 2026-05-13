/**
 * 达摩盘报表查询 — compare 三件套
 *
 * 通用接口: POST /dataplatform/dataset/report/query.json
 * 通过不同 datasetId + filterCondition 实现不同维度对比：
 *   - ds=156: 关键指标对比（INDEX_CARD）
 *   - ds=160: 推广场景/出价方式对比（TABLE）
 *   - ds=175: 人群结构对比（TABLE）
 *
 * ⚠ 此端点必须通过 CDP 代理在浏览器上下文中执行（需要完整 session cookie），
 *   服务端直连会返回"系统异常"。当 CDP 不可用时 fallback 到直连（可能失败）。
 */

import { DMP_GW_BASE } from '../config.js';
import { apiPost, getDmpAuth } from './client.js';
import { cdpPost, isCdpReportProxyAvailable } from './cdp-proxy.js';
import type {
  ReportQueryResult,
  ReportCell,
  KeyMetricsCompareResult,
  TableCompareResult,
  PromoSceneCompareResult,
} from './types.js';
import {
  KEY_METRICS_FIELD_MAP,
  PROMO_SCENE_FIELD_MAP,
  CROWD_FIELD_MAP,
} from './types.js';

// ─── Filter Builders ───
// 这些元数据结构是 DMP 报表 API 的硬性要求，从实际抓包中提取

function buildFilter156(startDate: string, endDate: string, itemId: string) {
  return [
    { gmtModified: '2026-03-18', displayRules: '{"range":600}', description: 'thedate', type: 'dim', shown: 'Y', conditionRequired: 1, alias: null, datasetId: 156, expressionType: null, id: 6794, mainbody: '', hasAuth: null, expression: 'thedate', dataFormat: 'yyyyMMdd', changeType: '', dataType: 'date', format: null, check: null, gmtCreate: '2025-10-14', displayType: 'DATE_RANGE', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: 'thedate', secLevel: null, categoryId: null, status: 1, fieldId: 6794, values: [startDate, endDate] },
    { gmtModified: '2026-03-18', displayRules: null, description: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 1, datasetId: 156, alias: null, expressionType: null, id: 6797, mainbody: null, hasAuth: null, expression: 'item_id', dataFormat: 'yyyyMMdd', changeType: null, dataType: 'number', format: null, check: null, gmtCreate: '2025-10-14', displayType: 'MULTI_SELECTOR', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: '宝贝ID', secLevel: null, categoryId: null, status: 1, fieldId: 6797, values: [itemId] },
  ];
}

function buildFilter160(startDate: string, endDate: string, itemId: string) {
  return [
    { gmtModified: '2026-04-09', displayRules: null, description: '宝贝ID', type: 'dim', shown: 'Y', conditionRequired: 0, alias: null, datasetId: 160, expressionType: null, id: 6902, mainbody: null, hasAuth: null, expression: 'item_id', dataFormat: 'yyyyMMdd', changeType: null, dataType: 'number', format: null, check: null, gmtCreate: '2025-11-04', displayType: 'MULTI_SELECTOR', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: '宝贝ID', secLevel: null, categoryId: null, status: 1, fieldId: 6902, values: [itemId] },
    { gmtModified: '2026-04-09', displayRules: '{"range":400}', description: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, datasetId: 160, alias: null, expressionType: null, id: 6914, mainbody: '', hasAuth: null, expression: 'ds', dataFormat: 'yyyyMMdd', changeType: '', dataType: 'date', format: null, check: null, gmtCreate: '2025-11-04', displayType: 'DATE_RANGE', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: '分区', secLevel: null, categoryId: null, status: 1, fieldId: 6914, values: [startDate, endDate] },
  ];
}

function buildFilter175(startDate: string, endDate: string, itemId: string) {
  return [
    { gmtModified: '2025-12-11', displayRules: null, description: '商品ID', type: 'dim', shown: 'Y', conditionRequired: 0, alias: null, datasetId: 175, expressionType: null, id: 7460, mainbody: null, hasAuth: null, expression: 'item_id', dataFormat: 'yyyyMMdd', changeType: null, dataType: 'number', format: null, check: null, gmtCreate: '2025-12-11', displayType: 'MULTI_SELECTOR', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: '商品ID', secLevel: null, categoryId: null, status: 1, fieldId: 7460, values: [itemId] },
    { gmtModified: '2025-12-11', displayRules: '{"range":600}', description: '分区', type: 'dim', shown: 'Y', conditionRequired: 0, datasetId: 175, alias: null, expressionType: null, id: 7463, mainbody: null, hasAuth: null, expression: 'ds', dataFormat: 'yyyyMMdd', changeType: null, dataType: 'string', format: null, check: null, gmtCreate: '2025-12-11', displayType: 'DATE_RANGE', checkTime: null, aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]', name: '分区', secLevel: null, categoryId: null, status: 1, fieldId: 7463, values: [startDate, endDate] },
  ];
}

// ─── 通用报表查询 ───

async function queryReport(opts: {
  datasetId: number;
  type: string;
  conf: string;
  chartConf: string;
  filterCondition: string;
  filterCompareCondition?: string;
}): Promise<ReportQueryResult> {
  const body: Record<string, unknown> = {
    datasetId: opts.datasetId,
    type: opts.type,
    conf: opts.conf,
    chartConf: opts.chartConf,
    filterCondition: opts.filterCondition,
  };
  if (opts.filterCompareCondition) {
    body.filterCompareCondition = opts.filterCompareCondition;
  }

  // 优先使用 CDP 代理（在浏览器上下文中执行 fetch）
  // 此端点服务端直连会返回"系统异常"，必须通过浏览器 session 调用
  const cdpAvailable = await isCdpReportProxyAvailable();
  if (cdpAvailable) {
    const { tbToken, csrfId } = await getDmpAuth();
    const authParams: Record<string, string> = { bizCode: 'dmp' };
    if (tbToken) authParams._tb_token_ = tbToken;
    if (csrfId) {
      authParams._csrf = csrfId;
      authParams.csrfId = csrfId;
    }
    const qs = new URLSearchParams(authParams).toString();
    const url = `${DMP_GW_BASE}/dataplatform/dataset/report/query.json?${qs}`;
    return cdpPost<ReportQueryResult>(url, body);
  }

  // Fallback: 服务端直连（大概率失败，但保留作为兜底）
  return apiPost<ReportQueryResult>(
    DMP_GW_BASE,
    '/dataplatform/dataset/report/query.json',
    body,
  );
}

// ─── 数值解析 ───

function parseNumeric(val: string | number | undefined): string | number {
  if (val === undefined || val === null || val === '-') return '-';
  const s = String(val);
  if (s.startsWith('<') || s.startsWith('>') || s.includes('-') || s.includes('~')) return s;
  const n = parseFloat(s);
  return isNaN(n) ? s : n;
}

// ─── TABLE 解析 ───

function parseTableResult(
  result: ReportQueryResult,
  fieldMap: Record<number, string>,
): TableCompareResult & { _rawValues?: ReportCell[][] } | null {
  if (!result?.TABLE) return null;
  const { columns, rows, values } = result.TABLE;

  const colNames = columns?.length
    ? columns.map((c) => {
        const field = c.cells?.[0]?.field;
        if (!field) return '';
        return fieldMap[field.id] || field.name;
      })
    : Object.values(fieldMap);

  const rowNames =
    rows?.map((r) => r.cells?.map((c) => c.value).join(' | ') || '') || [];

  const data =
    values?.map((row: ReportCell[], ri: number) => {
      const entry: Record<string, string | number> = {
        _row: rowNames[ri] || `row${ri}`,
      };
      row.forEach((cell: ReportCell, ci: number) => {
        const name = colNames[ci] || `col${ci}`;
        entry[name] = parseNumeric(cell.value);
        if (cell.c_value !== undefined) entry[name + '_comp'] = parseNumeric(cell.c_value);
        if (cell.trend) entry[name + '_trend'] = cell.trend;
      });
      return entry;
    }) || [];

  return { colNames, rowNames, data, _rawValues: values };
}

// ─── 公开接口 ───

/**
 * 关键指标对比（本品 vs 竞品）
 * datasetId=156, type=INDEX_CARD
 * 指标: IPV, 推广IPV, 非推广IPV, 成交笔数, 支付转化率, 笔单价, 加购率
 */
export async function queryKeyMetricsCompare(
  myItemId: string,
  compItemId: string,
  startDate: string,
  endDate: string,
): Promise<KeyMetricsCompareResult | null> {
  const result = await queryReport({
    datasetId: 156,
    type: 'INDEX_CARD',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      fuzzyConfig: { compare: true },
      displayTotal: true,
      mergeRowCell: false,
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 6794 }, { fieldId: 6797 }],
      indexList: [
        { aggr: 'SUM', fieldId: 6813, format: '', fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6894, fuzzy: 'fineGrainedDataGeneralization', format: null },
        { aggr: 'SUM', fieldId: 6893, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { fieldId: '6986', aggr: 'SUM', format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6896, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6895, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6897, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [],
      userPageSize: 10,
    }),
    filterCondition: JSON.stringify(buildFilter156(startDate, endDate, myItemId)),
    filterCompareCondition: JSON.stringify(buildFilter156(startDate, endDate, String(compItemId))),
  });

  if (!result?.INDEX_CARD) return null;
  const my: Record<string, string | number> = {};
  const comp: Record<string, string | number> = {};
  const fields = result.INDEX_CARD.fields || [];
  const values = result.INDEX_CARD.values || [];
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    const v = values[i];
    const key = KEY_METRICS_FIELD_MAP[f.id] || f.name;
    const myRaw = v?.value ?? '-';
    const compRaw = v?.c_value ?? '-';
    my[key] = parseNumeric(myRaw);
    comp[key] = parseNumeric(compRaw);
  }
  return { my, comp };
}

/**
 * 推广场景对比（本品 vs 竞品）
 * datasetId=160, type=TABLE
 * 注意: ds=160 filter 传竞品 ID，compare 传本品 ID（和 156/175 相反）
 */
export async function queryPromoSceneCompare(
  myItemId: string,
  compItemId: string,
  startDate: string,
  endDate: string,
): Promise<PromoSceneCompareResult | null> {
  const result = await queryReport({
    datasetId: 160,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: true },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 6902 }, { fieldId: 6914 }],
      indexList: [
        { aggr: 'SUM', fieldId: 6911, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6985, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6910, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6909, format: 'ROUND_OFF_1', fuzzy: 'smallScaleDataGeneralization' },
        { aggr: 'SUM', fieldId: 6984, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6908, format: 'ROUND_OFF_2', fuzzy: 'smallScaleDataGeneralization' },
      ],
      rowList: [{ fieldId: 6907, format: null }],
      userPageSize: 10,
    }),
    // ds=160: filter=竞品, compare=本品
    filterCondition: JSON.stringify(buildFilter160(startDate, endDate, String(compItemId))),
    filterCompareCondition: JSON.stringify(buildFilter160(startDate, endDate, myItemId)),
  });

  const base = parseTableResult(result, PROMO_SCENE_FIELD_MAP);
  if (!base) return null;

  // 派生计算
  const { colNames, rowNames, data, _rawValues } = base;
  const enhanced: PromoSceneCompareResult = { colNames, rowNames, data };

  // stat_days
  const start = new Date(startDate);
  const end = new Date(endDate);
  const statDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
  enhanced.stat_days = statDays;

  // confidence — 根据 c_value 内容判断精度
  const clicksIdx = colNames.indexOf('clicks');
  const cpcIdx = colNames.indexOf('cpc');
  if (_rawValues) {
    const confidence: Record<string, 'exact' | 'range' | 'fuzzy' | 'hidden'> = {};
    for (let ci = 0; ci < colNames.length; ci++) {
      for (const row of _rawValues) {
        const cv = String(row[ci]?.c_value ?? '');
        if (cv === '-' || cv === '<10') {
          confidence[colNames[ci]] = 'hidden';
        } else if (cv.includes('<') || cv.includes('>') || cv.includes('~')) {
          confidence[colNames[ci]] = 'range';
        } else {
          confidence[colNames[ci]] = 'exact';
        }
        break;
      }
    }
    enhanced.confidence = confidence;
  }

  // spend = clicks × cpc（汇总所有行）
  let myClicks = 0, myCpc = 0, compClicks = 0, compCpc = 0;
  if (clicksIdx >= 0 && cpcIdx >= 0) {
    for (const row of data) {
      const c = Number(row.clicks) || 0;
      const p = Number(row.cpc) || 0;
      const cc = Number(row.clicks_comp) || 0;
      const cp = Number(row.cpc_comp) || 0;
      if (!isNaN(c) && !isNaN(p)) { myClicks += c; myCpc += c * p; }
      if (!isNaN(cc) && !isNaN(cp)) { compClicks += cc; compCpc += cc * cp; }
    }
    const mySpend = myClicks > 0 ? myCpc : null;
    const compSpend = compClicks > 0 ? compCpc : null;
    enhanced.spend = { my: mySpend, comp: compSpend };
    enhanced.avg_daily_spend = {
      my: mySpend !== null ? mySpend / statDays : null,
      comp: compSpend !== null ? compSpend / statDays : null,
    };
  }

  // cvr — 自动调 key_metrics 取 pay_cvr
  try {
    const metrics = await queryKeyMetricsCompare(myItemId, compItemId, startDate, endDate);
    if (metrics) {
      enhanced.cvr = {
        my: metrics.my.pay_cvr != null ? Number(metrics.my.pay_cvr) || null : null,
        comp: metrics.comp.pay_cvr != null ? Number(metrics.comp.pay_cvr) || null : null,
      };
    }
  } catch {
    // key_metrics 不可用时跳过
  }

  return enhanced;
}

/**
 * 人群对比（本品 vs 竞品）
 * datasetId=175, type=TABLE
 * 按人群结构分行: 宝贝新客且店铺老客, 宝贝老客, 店铺新客且类目老客, 类目新客
 */
export async function queryCrowdCompare(
  myItemId: string,
  compItemId: string,
  startDate: string,
  endDate: string,
): Promise<TableCompareResult | null> {
  const result = await queryReport({
    datasetId: 175,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: false, compare: true },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: [{ fieldId: 7460 }, { fieldId: 7463 }],
      indexList: [
        { aggr: 'SUM', fieldId: 7469, format: null, fuzzy: 'coarseGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7468, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 7465, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 7464, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
      ],
      rowList: [{ fieldId: 7459, format: null }],
      userPageSize: 10,
    }),
    // ds=175: filter=本品, compare=竞品
    filterCondition: JSON.stringify(buildFilter175(startDate, endDate, myItemId)),
    filterCompareCondition: JSON.stringify(buildFilter175(startDate, endDate, String(compItemId))),
  });

  return parseTableResult(result, CROWD_FIELD_MAP);
}

// ─── 推广场景策略明细（按解决方案拆分） ───

/** 场景ID → 场景名称映射 */
export const SCENE_ID_MAP: Record<string, string> = {
  '370': '人群推广',
  '371': '关键词推广',
  '372': '全站推广',
  '373': '推荐推广',
};

/** 解决方案名称字段 (fieldId=6900) → 英文名映射 */
const PROMO_DETAIL_FIELD_MAP: Record<number, string> = {
  ...PROMO_SCENE_FIELD_MAP,
  6912: 'spend',
};

/**
 * 推广场景策略明细（按解决方案拆分）
 * datasetId=160, type=TABLE
 * 与 queryPromoSceneCompare 的区别：
 *   - rowList 增加 fieldId=6900（解决方案名称），按出价方式/解决方案分行
 *   - filterCondition 增加 fieldId=6903（一级场景ID），可指定具体场景
 */
export async function queryPromoSceneDetail(
  myItemId: string,
  compItemId: string,
  startDate: string,
  endDate: string,
  sceneId?: string,
): Promise<TableCompareResult | null> {
  // 构建 filter — 基础 filter 与 queryPromoSceneCompare 相同
  const baseFilter = buildFilter160(startDate, endDate, String(compItemId));

  // 如果指定了 sceneId，追加一级场景ID筛选
  if (sceneId) {
    baseFilter.push({
      gmtModified: '2026-04-09', displayRules: null, description: '一级场景ID',
      type: 'dim', shown: 'Y', conditionRequired: 0, datasetId: 160, alias: null,
      expressionType: null, id: 6903, mainbody: null, hasAuth: null,
      expression: 'scene_level1_id', dataFormat: 'yyyyMMdd', changeType: null,
      dataType: 'number', format: null, check: null, gmtCreate: '2025-11-04',
      displayType: 'MULTI_SELECTOR', checkTime: null,
      aggrMethod: '["SUM","AVG","MAX","MIN","DISTINCT_COUNT","COUNT"]',
      name: '一级场景ID', secLevel: null, categoryId: null, status: 1,
      fieldId: 6903, values: [sceneId],
    });
  }

  const result = await queryReport({
    datasetId: 160,
    type: 'TABLE',
    chartConf: JSON.stringify({
      alignType: 'left',
      displayType: 'tile',
      displayTotal: false,
      mergeRowCell: false,
      fuzzyConfig: { base: true },
    }),
    conf: JSON.stringify({
      columnList: [],
      conditionList: sceneId
        ? [{ fieldId: 6902 }, { fieldId: 6903 }, { fieldId: 6914 }]
        : [{ fieldId: 6902 }, { fieldId: 6914 }],
      indexList: [
        { aggr: 'SUM', fieldId: 6911, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6985, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6910, format: 'ROUND_OFF_1_PERCENT', fuzzy: 'percentageGeneralization' },
        { aggr: 'SUM', fieldId: 6909, format: 'ROUND_OFF_1', fuzzy: 'smallScaleDataGeneralization' },
        { aggr: 'SUM', fieldId: 6984, format: null, fuzzy: 'fineGrainedDataGeneralization' },
        { aggr: 'SUM', fieldId: 6908, format: 'ROUND_OFF_2', fuzzy: 'smallScaleDataGeneralization' },
      ],
      rowList: [
        { fieldId: 6907, format: null },
        { fieldId: 6900, format: null },
      ],
      userPageSize: 50,
    }),
    filterCondition: JSON.stringify(baseFilter),
    filterCompareCondition: JSON.stringify(buildFilter160(startDate, endDate, myItemId)),
  });

  return parseTableResult(result, PROMO_DETAIL_FIELD_MAP);
}

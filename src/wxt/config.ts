// 万相台（阿里妈妈）私有配置常量

export const SOURCE = 'wxt' as const;

export const PAGE_SIZE = 40;

export const PREVIEW_ROWS = 5;

/** 计划状态枚举 — 对应万相台"状态"筛选下拉 */
export const PLAN_STATUS = {
  start:     { label: '正在推广', desc: '投放中的计划' },
  pause:     { label: '暂停推广', desc: '手动暂停的计划' },
  terminate: { label: '结束推广', desc: '已终止的计划' },
  wait_pay:  { label: '待付款',   desc: '创建但未付款的计划' },
} as const;

export type PlanStatusKey = keyof typeof PLAN_STATUS;

export const ALL_STATUS_KEYS: PlanStatusKey[] = ['start', 'pause', 'terminate', 'wait_pay'];

/** 有效推广 = start + pause + wait_pay（万相台 UI 的预设组合） */
export const EFFECTIVE_STATUS: PlanStatusKey[] = ['start', 'pause', 'wait_pay'];

export const SCENE_CONFIG = {
  onesite: { bizCode: 'onebpSite', name: '货品全站推广' },
  search:  { bizCode: 'onebpSearch', name: '关键词推广' },
  display: { bizCode: 'onebpDisplay', name: '人群推广' },
} as const;

export type SceneKey = keyof typeof SCENE_CONFIG;

export const ALL_SCENES: SceneKey[] = ['onesite', 'search', 'display'];

export const API_BASE = 'https://one.alimama.com';

export const HEADERS_BASE = {
  'Content-Type': 'application/json',
  'Referer': 'https://one.alimama.com/index.html',
  'X-Requested-With': 'XMLHttpRequest',
  'bx-v': '2.5.36',
} as const;

export const TOOL_VERSION = '0.2.0';

import type { ColumnMeta } from './api/types.js';

/** 计划明细 rows 的列描述 — 供 LLM 生成正确的 pandas 代码 */
export const PLAN_COLUMNS: ColumnMeta[] = [
  { name: 'scene',         type: 'string', desc: '场景标识: onesite/search/display' },
  { name: 'campaign_id',   type: 'string', desc: '计划ID' },
  { name: 'campaign_name', type: 'string', desc: '计划名称（原始）' },
  { name: 'item_id',       type: 'string', desc: '宝贝ID（商品ID）' },
  { name: 'product',       type: 'string', desc: '商品名（从计划名解析）' },
  { name: 'plan',          type: 'string', desc: '计划名（商品_计划组）' },
  { name: 'group',         type: 'string', desc: '计划组名' },
  { name: 'spend',         type: 'number', desc: '花费(元)' },
  { name: 'roi',           type: 'number', desc: '投产比' },
  { name: 'gmv',           type: 'number', desc: '成交金额(元)' },
  { name: 'clicks',        type: 'number', desc: '点击量' },
  { name: 'impressions',   type: 'number', desc: '展现量' },
  { name: 'ctr',           type: 'number', desc: '点击率(小数)' },
  { name: 'cvr',           type: 'number', desc: '转化率(小数)' },
  { name: 'cpc',           type: 'number', desc: '平均点击花费(元)' },
  { name: 'cart_count',    type: 'number', desc: '加购数' },
  { name: 'order_count',   type: 'number', desc: '成交笔数' },
];

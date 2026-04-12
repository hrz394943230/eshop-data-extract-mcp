// 万相台（阿里妈妈）私有配置常量

export const SOURCE = 'wxt' as const;

export const MAX_PLANS = parseInt(process.env.MAX_PLANS || '200', 10);

export const PAGE_SIZE = 40;

export const MAX_PLANS_UPPER_BOUND = 500;

export const MAX_PREVIEW_ROWS = 20;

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

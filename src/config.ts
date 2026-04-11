import os from 'node:os';
import path from 'node:path';

export const DATA_DIR = process.env.ESHOP_MCP_DATA_DIR
  || path.join(os.homedir(), '.eshop-mcp');

export const CDP_PORT = parseInt(process.env.CDP_PORT || '9222', 10);

export const CHROME_USER_DATA_DIR = process.env.CHROME_USER_DATA_DIR
  || path.join(os.homedir(), 'ChromeDebug');

export const MAX_PLANS = parseInt(process.env.MAX_PLANS || '200', 10);

export const PAGE_SIZE = 40;

export const REQUEST_TIMEOUT = 15_000;

export const MAX_CONCURRENCY = 3;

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

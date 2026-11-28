// 淘宝 C 端配置常量

export const SOURCE = 'taobao' as const;
export const TAOBAO_WORKER_TAB_URL = 'https://www.taobao.com/#eshop-mcp-taobao-worker';
export const TAOBAO_USER_PROBE_API = 'mtop.user.getUserSimple';

/** mtop H5 API 入口 */
export const MTOP_BASE = 'https://h5api.m.taobao.com/h5';

/** H5 通用 appKey */
export const APP_KEY = '12574478';

/** H5 请求头模板 */
export const MTOP_HEADERS = {
  'Referer': 'https://s.taobao.com/',
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Accept': 'application/json',
} as const;

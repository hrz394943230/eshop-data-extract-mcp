// 达摩盘（DMP）私有配置常量

export const SOURCE = 'dmp' as const;

/** dmp.taobao.com — api_2/* 端点（用户信息、资产概览、竞争分析） */
export const DMP_API_BASE = 'https://dmp.taobao.com';

/** dmp.advgateway.taobao.com — api/* 端点（商品数据、打爆路径、报表） */
export const DMP_GW_BASE = 'https://dmp.advgateway.taobao.com';

export const DMP_HEADERS_BASE = {
  'Referer': 'https://dmp.taobao.com/index_new.html',
  'X-Requested-With': 'XMLHttpRequest',
} as const;

export const TOOL_VERSION = '0.1.0';

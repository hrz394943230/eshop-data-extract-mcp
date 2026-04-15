// 达摩盘（DMP）私有配置常量

export const SOURCE = 'dmp' as const;

export const DMP_API_BASE = 'https://dmp.taobao.com';

export const DMP_HEADERS_BASE = {
  'Content-Type': 'application/json',
  'Referer': 'https://dmp.taobao.com/',
  'X-Requested-With': 'XMLHttpRequest',
} as const;

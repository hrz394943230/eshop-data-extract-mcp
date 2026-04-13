import os from 'node:os';
import path from 'node:path';

// 顶层通用配置：跨数据源共用

export const DATA_DIR = process.env.ESHOP_MCP_DATA_DIR
  || path.join(os.homedir(), '.eshop-mcp');

export const CDP_PORT = parseInt(process.env.CDP_PORT || '9222', 10);

export const CHROME_USER_DATA_DIR = process.env.CHROME_USER_DATA_DIR
  || path.join(os.homedir(), 'ChromeDebug');

/** 计划明细数据默认落盘目录 */
export const DEFAULT_PLANS_DIR = path.join(DATA_DIR, 'plans');

export const REQUEST_TIMEOUT = 15_000;

export const MAX_CONCURRENCY = 3;

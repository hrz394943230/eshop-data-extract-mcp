import os from 'node:os';
import path from 'node:path';

// 顶层通用配置：跨数据源共用

export const DATA_DIR = process.env.ESHOP_MCP_DATA_DIR
  || path.join(os.homedir(), '.eshop-mcp');

export const CDP_PORT = parseInt(process.env.CDP_PORT || '9222', 10);

export const CHROME_USER_DATA_DIR = process.env.CHROME_USER_DATA_DIR
  || path.join(os.homedir(), 'ChromeDebug');

export const REQUEST_TIMEOUT = 15_000;

export const MAX_CONCURRENCY = 3;

/** 是否启用输出截断（withOutputFormat 的 maxChars 限制）。默认 false（不截断） */
export const TRUNCATE_OUTPUT = process.env.ESHOP_MCP_TRUNCATE === 'true';

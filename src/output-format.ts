import fs from 'node:fs/promises';
import { withoutBrowserHandles } from './business-data.js';
import path from 'node:path';
import { DATA_DIR, TRUNCATE_OUTPUT } from './config.js';
import { CdpPageError } from './cdp/page-errors.js';

// ── Types ────────────────────────────────────────────────

export interface OutputFormatConfig<TParams = Record<string, unknown>> {
  /** 数据源模块名，用于目录路径：DATA_DIR/{module}/ */
  module: string;

  /** 是否保存全文到磁盘。默认 false */
  save?: boolean;

  /** 自定义文件名生成函数（不含时间戳和扩展名） */
  fileNameFn?: (params: TParams) => string;

  /** 截断阈值（字符数）。默认 4000 */
  maxChars?: number;
}

interface McpToolResponse {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

// ── Constants ────────────────────────────────────────────

const DEFAULT_MAX_CHARS = 4000;

// ── Helpers ──────────────────────────────────────────────

function buildTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${ymd}_${hms}`;
}

/**
 * 行级截断：逐行累加字符数，超过阈值后停止。
 * 返回截断后的行数组和截断信息。
 */
function truncateRows(
  rows: unknown[],
  maxChars: number,
): { truncatedRows: unknown[]; totalRows: number; shownRows: number } {
  const totalRows = rows.length;
  let charCount = 0;
  let shownRows = 0;

  for (const row of rows) {
    const rowStr = JSON.stringify(row, null, 2);
    charCount += rowStr.length;
    if (charCount > maxChars && shownRows > 0) break;
    shownRows++;
  }

  return { truncatedRows: rows.slice(0, shownRows), totalRows, shownRows };
}

/**
 * 将结果保存到磁盘。返回保存的绝对路径。
 */
async function saveToDisk(
  module: string,
  fileName: string,
  fullJson: string,
): Promise<string> {
  const dir = path.join(DATA_DIR, module);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${fileName}_${buildTimestamp()}.json`);
  await fs.writeFile(filePath, fullJson, 'utf-8');
  return filePath;
}

// ── Core ─────────────────────────────────────────────────

/**
 * 高阶函数：为 MCP 工具 handler 统一添加截断、保存、错误捕获和 MCP content 格式化。
 *
 * - 超过 maxChars 的输出自动截断（数组行级截断 / 对象字符截断）
 * - save=true 时全文保存到 DATA_DIR/{module}/
 * - 错误自动捕获并返回 isError=true
 */
export function withOutputFormat<TParams>(
  handler: (params: TParams) => Promise<unknown>,
  config: OutputFormatConfig<TParams>,
): (params: TParams) => Promise<McpToolResponse> {
  const { module, save = false, fileNameFn, maxChars = DEFAULT_MAX_CHARS } = config;

  return async (params: TParams): Promise<McpToolResponse> => {
    let result: unknown;
    try {
      result = withoutBrowserHandles(await handler(params));
    } catch (err) {
      const errObj: Record<string, unknown> = {
        error: err instanceof Error ? err.message : String(err),
      };
      if (err instanceof CdpPageError) errObj.code = err.code;
      // 鸭子类型检测 TaobaoError，输出结构化 { error, code, ret }
      // 避免 output-format.ts 跨模块依赖 taobao 类型。
      if (err instanceof Error && err.name === 'TaobaoError' && 'code' in err) {
        const code = (err as Error & { code?: unknown }).code;
        if (typeof code === 'string') errObj.code = code;
        const retCode = (err as Error & { retCode?: unknown }).retCode;
        if (typeof retCode === 'string' && retCode) errObj.ret = retCode;
      }
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify(errObj) },
        ],
        isError: true,
      };
    }

    const fullJson = JSON.stringify(result, null, 2);

    // 截断未启用 → 直接返回完整内容，不保存
    if (!TRUNCATE_OUTPUT) {
      return { content: [{ type: 'text' as const, text: fullJson }] };
    }

    const needsTruncation = fullJson.length > maxChars;

    // 不截断 且 不保存 → 直接返回
    if (!needsTruncation && !save) {
      return { content: [{ type: 'text' as const, text: fullJson }] };
    }

    // 保存全文
    let savedPath: string | undefined;
    if (save) {
      const baseName = fileNameFn ? fileNameFn(params) : module;
      savedPath = await saveToDisk(module, baseName, fullJson);
    }

    // 不截断 但需保存 → 返回完整内容 + 保存路径提示
    if (!needsTruncation) {
      const text = fullJson + `\n\n📁 Full data saved to: ${savedPath}`;
      return { content: [{ type: 'text' as const, text }] };
    }

    // 需要截断
    let truncatedText: string;

    // 判断结果的核心数据是否为数组（支持 { rows: [...] } 和纯数组两种形态）
    const rows = extractRows(result);

    if (rows) {
      // 数组型：行级截断
      const { truncatedRows, totalRows, shownRows } = truncateRows(rows, maxChars);
      const preview = isWrappedResult(result)
        ? JSON.stringify({ ...result, rows: truncatedRows }, null, 2)
        : JSON.stringify(truncatedRows, null, 2);
      truncatedText = preview
        + `\n\n[TRUNCATED] 共 ${totalRows} 条数据，已展示前 ${shownRows} 条。`
        + (savedPath ? `完整数据已保存至: ${savedPath}` : '');
    } else {
      // 非数组型：字符截断
      truncatedText = fullJson.slice(0, maxChars)
        + '\n\n[TRUNCATED]'
        + (savedPath ? ` Full data saved to: ${savedPath}` : '');
    }

    return { content: [{ type: 'text' as const, text: truncatedText }] };
  };
}

// ── Result shape detection ───────────────────────────────

/** 检测 { rows: unknown[] } 形态 */
function isWrappedResult(v: unknown): v is { rows: unknown[] } {
  return (
    typeof v === 'object'
    && v !== null
    && 'rows' in v
    && Array.isArray((v as Record<string, unknown>).rows)
  );
}

/** 从结果中提取数组部分（支持 { rows: [...] } 或纯数组） */
function extractRows(result: unknown): unknown[] | null {
  if (Array.isArray(result)) return result;
  if (isWrappedResult(result)) return result.rows;
  return null;
}

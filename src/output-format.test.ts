import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// ── Mock DATA_DIR to use a temp directory ────────────────

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eshop-of-test-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

vi.mock('./config.js', async () => {
  // We need a dynamic getter because tmpDir changes per test
  return {
    get DATA_DIR() {
      // tmpDir is set in beforeEach
      return tmpDir;
    },
    TRUNCATE_OUTPUT: true,
  };
});

import { withOutputFormat } from './output-format.js';

// ── Helpers ──────────────────────────────────────────────

function text(res: { content: Array<{ text: string }> }): string {
  return res.content[0].text;
}

// ── Tests ────────────────────────────────────────────────

describe('withOutputFormat — 错误捕获', () => {
  it('handler 抛出 Error 时返回 isError=true + error 消息', async () => {
    const wrapped = withOutputFormat(
      async () => { throw new Error('boom'); },
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(res.isError).toBe(true);
    expect(JSON.parse(text(res))).toEqual({ error: 'boom' });
  });

  it('handler 抛出非 Error 值时返回字符串化的 error', async () => {
    const wrapped = withOutputFormat(
      async () => { throw 'string error'; },
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(res.isError).toBe(true);
    expect(JSON.parse(text(res)).error).toBe('string error');
  });
});

describe('withOutputFormat — TaobaoError 结构化输出', () => {
  // 复现 TaobaoError 的形状，避免 test 文件跨 src/ 导入 taobao 模块。
  class FakeTaobaoError extends Error {
    constructor(
      public code: string,
      message: string,
      public retCode?: string,
    ) {
      super(message);
      this.name = 'TaobaoError';
    }
  }

  it('TaobaoError 输出 { error, code, ret } 三字段', async () => {
    const wrapped = withOutputFormat(
      async () => {
        throw new FakeTaobaoError('ITEM_NOT_FOUND', '商品不存在', 'FAIL_BIZ_ITEM_NOT_FOUND');
      },
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(res.isError).toBe(true);
    expect(JSON.parse(text(res))).toEqual({
      error: '商品不存在',
      code: 'ITEM_NOT_FOUND',
      ret: 'FAIL_BIZ_ITEM_NOT_FOUND',
    });
  });

  it('TaobaoError 无 retCode 时不输出 ret 字段', async () => {
    const wrapped = withOutputFormat(
      async () => {
        throw new FakeTaobaoError('NETWORK', 'HTTP 500');
      },
      { module: 'test' },
    );

    const res = await wrapped({});
    const parsed = JSON.parse(text(res));
    expect(parsed).toEqual({ error: 'HTTP 500', code: 'NETWORK' });
    expect('ret' in parsed).toBe(false);
  });

  it('普通 Error 不增加 code/ret 字段（向后兼容）', async () => {
    const wrapped = withOutputFormat(
      async () => { throw new Error('plain'); },
      { module: 'test' },
    );

    const res = await wrapped({});
    const parsed = JSON.parse(text(res));
    expect(parsed).toEqual({ error: 'plain' });
    expect('code' in parsed).toBe(false);
  });
});

describe('withOutputFormat — 不截断 且 不保存', () => {
  it('小数据直接返回完整 JSON', async () => {
    const data = { foo: 'bar', num: 42 };
    const wrapped = withOutputFormat(
      async () => data,
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(text(res))).toEqual(data);
  });

  it('不包含 isError 字段', async () => {
    const wrapped = withOutputFormat(
      async () => ({ ok: true }),
      { module: 'test' },
    );

    const res = await wrapped({});
    expect('isError' in res).toBe(false);
  });
});

describe('withOutputFormat — 不截断 但保存', () => {
  it('返回完整 JSON + 保存路径提示', async () => {
    const data = { small: 'data' };
    const wrapped = withOutputFormat(
      async () => data,
      { module: 'mymod', save: true },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('"small": "data"');
    expect(output).toContain('📁 Full data saved to:');
    expect(output).toContain(path.join(tmpDir, 'mymod'));
  });

  it('文件实际写入磁盘且内容正确', async () => {
    const data = { key: 'value' };
    const wrapped = withOutputFormat(
      async () => data,
      { module: 'smod', save: true },
    );

    await wrapped({});

    const files = await fs.readdir(path.join(tmpDir, 'smod'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^smod_\d{8}_\d{6}\.json$/);

    const content = JSON.parse(
      await fs.readFile(path.join(tmpDir, 'smod', files[0]), 'utf-8'),
    );
    expect(content).toEqual(data);
  });

  it('fileNameFn 自定义文件名', async () => {
    const wrapped = withOutputFormat(
      async () => ({ x: 1 }),
      {
        module: 'mod',
        save: true,
        fileNameFn: (p) => `custom_${(p as { id: string }).id}`,
      },
    );

    await wrapped({ id: '42' });

    const files = await fs.readdir(path.join(tmpDir, 'mod'));
    expect(files[0]).toMatch(/^custom_42_\d{8}_\d{6}\.json$/);
  });
});

describe('withOutputFormat — 数组型截断', () => {
  const bigRows = Array.from({ length: 200 }, (_, i) => ({
    id: i,
    name: `item-${i}`,
    desc: 'x'.repeat(100),
  }));

  it('纯数组：行级截断 + [TRUNCATED] 标识', async () => {
    const wrapped = withOutputFormat(
      async () => bigRows,
      { module: 'test', maxChars: 500 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).toContain('共 200 条数据');
    expect(output).toMatch(/已展示前 \d+ 条/);
  });

  it('{ rows: [...] } 形态：保留外层结构，截断 rows', async () => {
    const wrapped = withOutputFormat(
      async () => ({ meta: { source: 'test' }, rows: bigRows }),
      { module: 'test', maxChars: 500 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).toContain('"meta"');
    expect(output).toContain('"source": "test"');
    expect(output).toContain('共 200 条数据');
  });

  it('至少展示 1 行（即使单行超过阈值）', async () => {
    const hugeRow = [{ data: 'x'.repeat(10000) }];
    const wrapped = withOutputFormat(
      async () => hugeRow,
      { module: 'test', maxChars: 100 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).toContain('已展示前 1 条');
  });

  it('截断 + save=true 时包含文件路径', async () => {
    const wrapped = withOutputFormat(
      async () => bigRows,
      { module: 'arr', save: true, maxChars: 500 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).toContain('完整数据已保存至:');
    expect(output).toContain(path.join(tmpDir, 'arr'));
  });

  it('截断 + save=false 时不包含文件路径', async () => {
    const wrapped = withOutputFormat(
      async () => bigRows,
      { module: 'test', save: false, maxChars: 500 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).not.toContain('保存至');
  });
});

describe('withOutputFormat — 非数组型截断', () => {
  it('大对象按字符截断 + [TRUNCATED] 标识', async () => {
    const bigObj = { data: 'x'.repeat(5000), nested: { deep: true } };
    const wrapped = withOutputFormat(
      async () => bigObj,
      { module: 'test', maxChars: 200 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    const beforeTruncated = output.split('\n\n[TRUNCATED]')[0];
    expect(beforeTruncated.length).toBeLessThanOrEqual(200);
  });

  it('非数组 + save=true 时包含文件路径', async () => {
    const bigObj = { content: 'y'.repeat(5000) };
    const wrapped = withOutputFormat(
      async () => bigObj,
      { module: 'obj', save: true, maxChars: 200 },
    );

    const res = await wrapped({});
    const output = text(res);
    expect(output).toContain('[TRUNCATED]');
    expect(output).toContain('Full data saved to:');
    expect(output).toContain(path.join(tmpDir, 'obj'));
  });
});

describe('withOutputFormat — maxChars 可配置', () => {
  it('自定义阈值生效', async () => {
    const data = { msg: 'a'.repeat(100) };

    const small = withOutputFormat(
      async () => data,
      { module: 'test', maxChars: 50 },
    );
    const large = withOutputFormat(
      async () => data,
      { module: 'test', maxChars: 10000 },
    );

    const resSmall = await small({});
    const resLarge = await large({});

    expect(text(resSmall)).toContain('[TRUNCATED]');
    expect(text(resLarge)).not.toContain('[TRUNCATED]');
  });
});

describe('withOutputFormat — 保存文件结构', () => {
  it('多次调用生成不同文件（不覆盖）', async () => {
    const wrapped = withOutputFormat(
      async () => ({ v: 1 }),
      { module: 'multi', save: true },
    );

    await wrapped({});
    await new Promise((r) => setTimeout(r, 1100));
    await wrapped({});

    const files = await fs.readdir(path.join(tmpDir, 'multi'));
    expect(files.length).toBeGreaterThanOrEqual(2);
  });

  it('目录按 module 组织', async () => {
    const w1 = withOutputFormat(async () => ({}), { module: 'aaa', save: true });
    const w2 = withOutputFormat(async () => ({}), { module: 'bbb', save: true });

    await w1({});
    await w2({});

    const dirs = await fs.readdir(tmpDir);
    expect(dirs).toContain('aaa');
    expect(dirs).toContain('bbb');
  });
});

describe('withOutputFormat — 边界情况', () => {
  it('handler 返回 null', async () => {
    const wrapped = withOutputFormat(
      async () => null,
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(text(res)).toBe('null');
  });

  it('handler 返回空数组', async () => {
    const wrapped = withOutputFormat(
      async () => [],
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(JSON.parse(text(res))).toEqual([]);
  });

  it('handler 返回空对象', async () => {
    const wrapped = withOutputFormat(
      async () => ({}),
      { module: 'test' },
    );

    const res = await wrapped({});
    expect(JSON.parse(text(res))).toEqual({});
  });

  it('恰好等于 maxChars 不截断', async () => {
    const wrapped = withOutputFormat(
      async () => 'x',
      { module: 'test', maxChars: 100 },
    );

    const res = await wrapped({});
    expect(text(res)).not.toContain('[TRUNCATED]');
  });

  it('params 正确传递给 handler 和 fileNameFn', async () => {
    let receivedParams: unknown;
    let receivedFileNameParams: unknown;

    const wrapped = withOutputFormat(
      async (p: { id: number }) => { receivedParams = p; return {}; },
      {
        module: 'test',
        save: true,
        fileNameFn: (p) => { receivedFileNameParams = p; return 'test'; },
      },
    );

    await wrapped({ id: 99 });
    expect(receivedParams).toEqual({ id: 99 });
    expect(receivedFileNameParams).toEqual({ id: 99 });
  });
});

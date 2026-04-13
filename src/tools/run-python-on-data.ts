import { z } from 'zod';
import { runPythonOnData } from '../e2b/run-python-on-data.js';

export { RunPythonOnDataInputError } from '../e2b/run-python-on-data.js';

export const runPythonOnDataSchema = {
  code: z
    .string()
    .describe('要在 E2B 沙箱里执行的 Python 代码，相当于一个 Jupyter cell。'),
  files: z
    .array(
      z.object({
        local_path: z
          .string()
          .describe('本地绝对路径，tool 会读取后上传到沙箱。'),
        remote_path: z
          .string()
          .describe("沙箱内目标绝对路径，必须以 /home/user/ 或 /tmp/ 开头。"),
      }),
    )
    .optional()
    .describe('可选的上传文件列表，默认空。'),
  output_dir: z
    .string()
    .optional()
    .describe(
      '可选：matplotlib 产出的 PNG 会写到这个目录，默认 os.tmpdir()。目录必须已存在。',
    ),
  timeout_ms: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('同时作用于 sandbox 生命周期和 runCode 执行，默认 60000，上限 300000。'),
};

export async function runPythonOnDataTool(params: {
  code: string;
  files?: Array<{ local_path: string; remote_path: string }>;
  output_dir?: string;
  timeout_ms?: number;
}) {
  return await runPythonOnData(params);
}

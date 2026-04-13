// Integration test for run_python_on_data. Hits the real E2B API.
//
// Gated on E2B_API_KEY — skipped entirely otherwise, so `npm test` (unit)
// never needs the key and CI never accidentally burns API credits.
//
// Run with: `npm run test:integration`
//
// The first run builds the template (~1-2 minutes). Subsequent runs reuse
// the cached template.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPythonOnData } from './run-python-on-data.js';

const HAS_KEY = Boolean((process.env.E2B_API_KEY ?? '').trim());
const describeIf = HAS_KEY ? describe : describe.skip;

describeIf('run_python_on_data — integration (real E2B)', () => {
  // Generous timeout: first run may build the template (1-2 min), a plot
  // call may take another 30-60s.
  const TIMEOUT = 5 * 60 * 1000;

  it(
    'runs print(1+1) and returns stdout containing "2"',
    async () => {
      const res = await runPythonOnData({
        code: 'print(1 + 1)',
        timeout_ms: 120_000,
      });
      expect(res.error).toBeNull();
      expect(res.stdout).toContain('2');
    },
    TIMEOUT,
  );

  it(
    'uploads a JSON file and reads it back via json.load',
    async () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-integ-'));
      const local = path.join(tmp, 'x.json');
      fs.writeFileSync(local, JSON.stringify({ items: [1, 2, 3, 4] }));
      try {
        const res = await runPythonOnData({
          code: `import json
with open('/home/user/x.json') as f:
    data = json.load(f)
print(len(data['items']))`,
          files: [{ local_path: local, remote_path: '/home/user/x.json' }],
          timeout_ms: 120_000,
        });
        expect(res.error).toBeNull();
        expect(res.stdout.trim()).toBe('4');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    TIMEOUT,
  );

  it(
    'uploads JSON and runs pandas describe()',
    async () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-integ-'));
      const local = path.join(tmp, 'sales.json');
      fs.writeFileSync(
        local,
        JSON.stringify([
          { product: '键盘', price: 299, quantity: 10 },
          { product: '鼠标', price: 99, quantity: 25 },
          { product: '显示器', price: 1999, quantity: 3 },
          { product: '耳机', price: 459, quantity: 8 },
        ]),
      );
      try {
        const res = await runPythonOnData({
          code: `import pandas as pd
df = pd.read_json('/home/user/sales.json')
print(df.describe().to_string())`,
          files: [{ local_path: local, remote_path: '/home/user/sales.json' }],
          timeout_ms: 120_000,
        });
        console.log('[pandas describe] stdout:\n' + res.stdout);
        if (res.stderr) console.log('[pandas describe] stderr:\n' + res.stderr);
        if (res.error) console.log('[pandas describe] error:', res.error);
        expect(res.error).toBeNull();
        expect(res.stdout).toContain('mean');
        expect(res.stdout).toContain('price');
        expect(res.stdout).toContain('quantity');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    TIMEOUT,
  );

  it(
    'plots a bar chart with a Chinese label and writes a non-empty PNG',
    async () => {
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eshop-integ-out-'));
      try {
        const code = `
import matplotlib.pyplot as plt
plt.figure()
plt.bar(['\u5546\u54c1A', '\u5546\u54c1B', '\u5546\u54c1C'], [3, 1, 4])
plt.title('\u9500\u91cf')
plt.show()
`;
        const res = await runPythonOnData({
          code,
          output_dir: outDir,
          timeout_ms: 180_000,
        });
        expect(res.error).toBeNull();
        const withPng = res.results.find((r) => r.png_path);
        expect(withPng).toBeDefined();
        const stat = fs.statSync(withPng!.png_path!);
        expect(stat.size).toBeGreaterThan(0);
      } finally {
        fs.rmSync(outDir, { recursive: true, force: true });
      }
    },
    TIMEOUT,
  );
});

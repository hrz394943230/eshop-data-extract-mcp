// Manual preheat for the E2B template used by run_python_on_data.
//
// Usage: `npm run build:e2b-template`
//
// Reads E2B_API_KEY from the environment (via src/env.ts → .env file) and
// triggers ensureTemplate(). On first run this builds the custom template;
// on subsequent runs Template.exists() returns true and we exit fast.
//
// Kept out of `src/` so `tsc` doesn't try to emit it as library code.

import '../src/env.js';
import { ensureTemplate, __resetEnsureTemplateCache } from '../src/e2b/ensure-template.js';

async function main() {
  const apiKey = (process.env.E2B_API_KEY ?? '').trim();
  if (!apiKey) {
    console.error(
      '[build-e2b-template] Missing E2B_API_KEY. Set it in .env or your shell.',
    );
    process.exit(1);
  }

  __resetEnsureTemplateCache();
  try {
    await ensureTemplate({ apiKey });
    console.error('[build-e2b-template] Done.');
  } catch (err) {
    console.error(
      `[build-e2b-template] Failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
}

main();

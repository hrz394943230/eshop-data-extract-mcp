// Load environment variables from a local `.env` file if one exists.
//
// Rationale:
// - Production (Claude Desktop, etc.) passes env via MCP server config; no
//   .env needed there.
// - Local dev, unit tests and integration tests benefit from a project-root
//   `.env` file so secrets like E2B_API_KEY don't have to be in shell rc.
//
// Implementation uses Node 20.12+'s built-in `process.loadEnvFile()` so we
// don't add a `dotenv` dependency. Silently no-ops if the file is absent or
// the runtime is too old.
//
// Existing `process.env` values are NOT overwritten by loadEnvFile — vars set
// by the parent shell / MCP client config win, which is what we want.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

function tryLoad(file: string): boolean {
  try {
    // @ts-ignore — available in Node 20.12+
    process.loadEnvFile(file);
    return true;
  } catch {
    return false;
  }
}

// 1) cwd/.env — normal `npm run dev`, vitest, `node dist/index.js` from repo root.
// 2) <repo>/.env resolved via import.meta.url — covers the case where the
//    process is launched from a different working directory (e.g. Claude
//    Desktop launching the compiled binary).
const cwdEnv = path.resolve(process.cwd(), '.env');
if (!tryLoad(cwdEnv)) {
  // Walk up from this source file to find a sibling .env. In src/ we're one
  // level deep; in dist/ we're also one level deep. Try both.
  const here = fileURLToPath(import.meta.url);
  const candidates = [
    path.resolve(path.dirname(here), '..', '.env'),
    path.resolve(path.dirname(here), '..', '..', '.env'),
  ];
  for (const p of candidates) {
    if (tryLoad(p)) break;
  }
}

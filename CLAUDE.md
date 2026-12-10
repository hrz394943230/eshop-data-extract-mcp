# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**eshop-data-extract-mcp** — A TypeScript MCP (Model Context Protocol) server for e-commerce data extraction.

## Tech Stack

- TypeScript, Node.js (ES2022, ESM)
- MCP SDK (`@modelcontextprotocol/sdk`)
- Zod for input validation
- Remote: https://github.com/hrz394943230/eshop-data-extract-mcp

## Commands

- `npm run build` — Compile TypeScript to `dist/`
- `npm run dev` — Run in dev mode with hot reload (tsx watch)
- `npm start` — Run compiled server

## Architecture

- `src/index.ts` — MCP server entry point, tool definitions
- Transport: stdio (for use with Claude Desktop, Claude Code, etc.)
- Tools are registered via `BusinessMcpServer.registerTool()` with Zod schemas. The shared boundary preserves business validation and hides browser target handles from public inputs and outputs.

### Merchant platform sessions

- All existing and new platform integrations MUST follow the [official SSO authentication policy](docs/authentication.md), including buyer/merchant isolation, independent identity and permission checks, and clean-profile acceptance evidence.

- Define each merchant platform's login entry, Cookie domains, token extraction, and access check in a `PlatformDef` adapter and register it in `src/cookie/platform-registry.ts`.
- Reuse `src/cookie/manager.ts` for account-scoped storage, validation, and refresh, and `src/cookie/cdp.ts` for Chrome-based capture. Extend these shared modules when a platform needs a new session capability.
- Keep buyer and merchant accounts isolated. Data tools use the selected account's browser session, with credentials kept on the local machine.

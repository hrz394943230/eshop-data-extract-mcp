import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ErrorCode, McpError, SubscribeRequestSchema, UnsubscribeRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const namespace = 'io.github.hrz394943230.eshop-mcp';
const mimeType = 'text/markdown';
const skillsDirectory = new URL('../skills/', import.meta.url);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const frontmatterSchema = z.object({ name: z.string(), description: z.string().trim().min(1) });

const skillPackages = {
  'product-diagnosis': ["references/taobao-product.md"],
  'competitor-analysis': ["references/taobao-comparison.md"],
  'ad-performance-diagnosis': [],
  'business-anomaly-diagnosis': [],
  'business-review': [],
  'keyword-analysis': [],
  'audience-analysis': [],
  'market-opportunity-analysis': [],
  'creative-content-evaluation': [],
  'pre-sales-inquiry-diagnosis': [],
  'product-operations-risk': [],
};

async function readSkillFile(name: string, relativePath: string) {
  const uri = `skill://${namespace}/${name}/${relativePath}`;
  const path = new URL(`${name}/${relativePath}`, skillsDirectory);
  const text = utf8.decode(await readFile(path));
  return { uri, text, mimeType };
}

function readDescription(name: string, text: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!frontmatter) throw new Error(`Missing frontmatter in ${name}/SKILL.md`);
  const metadata = frontmatterSchema.parse(parseYaml(frontmatter[1]));
  if (metadata.name !== name) {
    throw new Error(`Expected name "${name}" in ${name}/SKILL.md, got "${metadata.name}"`);
  }
  return metadata.description;
}

export async function registerSkillResources(server: McpServer): Promise<void> {
  const publishedUris = new Set<string>();
  server.server.registerCapabilities({ resources: { subscribe: true } });

  for (const [name, references] of Object.entries(skillPackages)) {
    const rootUri = `skill://${namespace}/${name}`;
    const entry = await readSkillFile(name, 'SKILL.md');
    publishedUris.add(rootUri);
    server.registerResource(name, rootUri, {
      description: readDescription(name, entry.text),
      mimeType,
      annotations: { audience: ['assistant'] },
      _meta: { source: 'resources' },
    }, () => ({ contents: [{ ...entry, uri: rootUri }] }));

    for (const relativePath of ['SKILL.md', ...references]) {
      const file = relativePath === 'SKILL.md' ? entry : await readSkillFile(name, relativePath);
      publishedUris.add(file.uri);
      server.registerResource(relativePath, file.uri, { mimeType }, () => ({ contents: [file] }));
    }
  }

  // Packaged resources are immutable for the lifetime of this stdio connection.
  server.server.setRequestHandler(SubscribeRequestSchema, ({ params: { uri } }) => {
    if (!publishedUris.has(uri)) {
      throw new McpError(ErrorCode.InvalidParams, `Resource ${uri} not found`);
    }
    return {};
  });
  server.server.setRequestHandler(UnsubscribeRequestSchema, () => ({}));
}

import { McpServer, type RegisteredTool, type ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AnySchema, ZodRawShapeCompat } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { internalFields, withoutBrowserHandles } from './business-data.js';
export { withoutBrowserHandles } from './business-data.js';

function objectSchema(schema: AnySchema | ZodRawShapeCompat) {
  if (schema instanceof z.ZodObject) return schema;
  if (schema instanceof z.ZodType) throw new Error('Business tool contracts must be object schemas');
  return z.object(schema as z.ZodRawShape);
}

function publicInput(schema: AnySchema | ZodRawShapeCompat) {
  const original = objectSchema(schema);
  const shape = Object.fromEntries(Object.entries(original.shape).filter(([name]) => !internalFields.has(name))) as z.ZodRawShape;
  return z.strictObject(shape).superRefine(async (value, ctx) => {
    const parsed = await original.safeParseAsync(value);
    if (!parsed.success) for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
  });
}

function publicOutput(schema: AnySchema | ZodRawShapeCompat) {
  return projectOutput(objectSchema(schema));
}

export function projectOutput(schema: z.ZodType): z.ZodType {
  // Clone the existing definition to retain limits, strictness, checks and metadata.
  // The internal schema is also validated before projection so browser fields cannot
  // weaken business validation at the transport boundary.
  const parent = { parent: true };
  if (schema instanceof z.ZodObject) return schema.clone({ ...schema.def, shape: Object.fromEntries(Object.entries(schema.shape)
    .filter(([name]) => !internalFields.has(name)).map(([name, child]) => [name, projectOutput(child as z.ZodType)])),
    ...(schema.def.catchall && { catchall: projectOutput(schema.def.catchall as z.ZodType) }) }, parent);
  if (schema instanceof z.ZodArray) return schema.clone({ ...schema.def, element: projectOutput(schema.element as z.ZodType) }, parent);
  if (schema instanceof z.ZodOptional) return schema.clone({ ...schema.def, innerType: projectOutput(schema.unwrap() as z.ZodType) }, parent);
  if (schema instanceof z.ZodNullable) return schema.clone({ ...schema.def, innerType: projectOutput(schema.unwrap() as z.ZodType) }, parent);
  if (schema instanceof z.ZodDefault) return schema.clone({ ...schema.def, innerType: projectOutput(schema.def.innerType as z.ZodType) }, parent);
  if (schema instanceof z.ZodPrefault) return schema.clone({ ...schema.def, innerType: projectOutput(schema.def.innerType as z.ZodType) }, parent);
  if (schema instanceof z.ZodReadonly) return schema.clone({ ...schema.def, innerType: projectOutput(schema.def.innerType as z.ZodType) }, parent);
  if (schema instanceof z.ZodCatch) return schema.clone({ ...schema.def, innerType: projectOutput(schema.def.innerType as z.ZodType) }, parent);
  if (schema instanceof z.ZodUnion) return schema.clone({ ...schema.def,
    options: schema.options.map(option => projectOutput(option as z.ZodType)) }, parent);
  if (schema instanceof z.ZodRecord) return schema.clone({ ...schema.def, valueType: projectOutput(schema.valueType as z.ZodType) }, parent);
  return schema;
}

function cleanResult(result: CallToolResult): CallToolResult {
  return {
    ...result,
    ...(result.structuredContent && { structuredContent: withoutBrowserHandles(result.structuredContent) as Record<string, unknown> }),
    content: result.content.map(block => {
      if (block.type !== 'text') return block;
      try { return { ...block, text: JSON.stringify(withoutBrowserHandles(JSON.parse(block.text))) }; }
      catch { return block; }
    }),
  };
}

/** Centralizes the public boundary; adapters retain internal target handles for request guards. */
export class BusinessMcpServer extends McpServer {
  override registerTool<Output extends ZodRawShapeCompat | AnySchema, Input extends undefined | ZodRawShapeCompat | AnySchema = undefined>(
    name: string,
    config: { title?: string; description?: string; inputSchema?: Input; outputSchema?: Output;
      annotations?: ToolAnnotations; _meta?: Record<string, unknown> },
    callback: ToolCallback<Input>,
  ): RegisteredTool {
    const call = callback as (...args: unknown[]) => CallToolResult | Promise<CallToolResult>;
    return super.registerTool(name, {
      ...config,
      inputSchema: config.inputSchema ? publicInput(config.inputSchema) : z.strictObject({}),
      outputSchema: config.outputSchema ? publicOutput(config.outputSchema) : undefined,
    }, async (args, extra) => {
      const original = config.inputSchema ? await objectSchema(config.inputSchema).parseAsync(args) : undefined;
      const result = await (config.inputSchema ? call(original, extra) : call(extra));
      // Validate the complete internal result before removing transport-only fields.
      if (!result.isError && config.outputSchema && result.structuredContent) {
        await objectSchema(config.outputSchema).parseAsync(result.structuredContent);
      }
      return cleanResult(result);
    });
  }
}

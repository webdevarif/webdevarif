/**
 * Regression: MCP `tools/list` converts every tool's input schema to JSON
 * Schema. A Date (z.coerce.date) in any schema makes that throw ("Date cannot
 * be represented in JSON Schema"), and clients then see no tools at all.
 * Run: pnpm exec tsx --test tests/mcp-tools-list.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import { CRM_TOOL_SCOPES, registerCrmTools } from "../lib/mcp/crm";

type Reg = { name: string; schema: unknown };

function collect(): Reg[] {
  const out: Reg[] = [];
  const server = {
    registerTool: (name: string, cfg: { inputSchema?: unknown }) => {
      out.push({ name, schema: cfg.inputSchema });
    },
  };
  registerCrmTools(server as never, { userId: "00000000-0000-0000-0000-000000000000", scopes: ["crm:read", "crm:write"] } as never);
  return out;
}

test("every CRM tool is registered and has a scope", () => {
  const tools = collect().map((t) => t.name).sort();
  assert.deepEqual(tools, Object.keys(CRM_TOOL_SCOPES).sort());
});

test("every input schema converts to JSON Schema (no Date, no throw)", () => {
  for (const t of collect()) {
    assert.doesNotThrow(() => z.toJSONSchema(t.schema as z.ZodType, { io: "input" }), `tool ${t.name}`);
  }
});

test("publishedAt and scheduledAt are plain strings in the schema", () => {
  const add = collect().find((t) => t.name === "update_item")!;
  const js = z.toJSONSchema(add.schema as z.ZodType, { io: "input" }) as { properties: Record<string, { type?: string; anyOf?: { type?: string }[] }> };
  for (const k of ["publishedAt", "scheduledAt"]) {
    const p = js.properties[k]!;
    assert.ok(p.type === "string" || p.anyOf?.some((a) => a.type === "string"), k);
  }
});

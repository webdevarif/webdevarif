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
import { ROADMAP_TOOL_SCOPES, registerRoadmapTools } from "../lib/mcp/roadmap";

type Reg = { name: string; schema: unknown };

function collect(): Reg[] {
  const out: Reg[] = [];
  const server = {
    registerTool: (name: string, cfg: { inputSchema?: unknown }) => {
      out.push({ name, schema: cfg.inputSchema });
    },
  };
  const key = { userId: "00000000-0000-0000-0000-000000000000", scopes: ["crm:read", "crm:write", "roadmap:read", "roadmap:write"] } as never;
  registerCrmTools(server as never, key);
  registerRoadmapTools(server as never, key);
  return out;
}

test("every CRM tool is registered and has a scope", () => {
  const tools = collect().map((t) => t.name).sort();
  assert.deepEqual(tools, [...Object.keys(CRM_TOOL_SCOPES), ...Object.keys(ROADMAP_TOOL_SCOPES)].sort());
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

test("changelog parser reads GoFitment headings and skips the template", async () => {
  const { parseChangelog } = await import("../lib/crm/roadmap");
  const md = [
    "Format:",
    "",
    "    ## v2026.12.08 (d5c39d44, code 9c6ce5ae)",
    "## vYYYY.MM.DD (sha7)",
    "    Cards: CC-NNN",
    "## v2026.12.13 (190e1c40)",
    "Cards: #669 (compliance webhook failure logging)",
    "Merchants see: Behind-the-scenes reliability.",
    "Migrations to apply before promote: none.",
    "## v2026.12.05f (f091973e) - Guide button in the customizer",
    "Migrations to apply before promote: a.sql, b.sql.",
  ].join("\n");
  const r = parseChangelog(md);
  assert.deepEqual(r.map((x) => x.version), ["v2026.12.13", "v2026.12.05f"]);
  assert.equal(r[0]!.sha, "190e1c40");
  assert.equal(r[0]!.releasedOn, "2026-12-13");
  assert.equal(r[0]!.migrations, "none");
  assert.equal(r[0]!.links?.[0]?.label, "#669");
  assert.equal(r[1]!.title, "Guide button in the customizer");
  assert.equal(r[1]!.migrations, "a.sql, b.sql");
});

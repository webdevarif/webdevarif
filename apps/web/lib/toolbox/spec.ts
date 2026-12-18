import "server-only";

import { z } from "zod";

import { TOOL_GROUPS, type ToolDef } from "./types";
import { TOOLS } from "./registry";

/**
 * Serialisable description of a tool for the docs page, the markdown export
 * and the `toolbox_docs` MCP tool. Everything here is derived from the
 * registry entry, so it can never disagree with what the endpoint does.
 */

export type ToolField = {
  name: string;
  type: string;
  required: boolean;
  defaultValue: string | null;
  description: string;
  constraints: string | null;
};

export type ToolRequirement = { label: string; envVar: string | null; configured: boolean | null };

export type ToolSpec = {
  name: string;
  group: string;
  groupLabel: string;
  title: string;
  summary: string;
  howItWorks: string[];
  scope: string;
  fields: ToolField[];
  inputExample: unknown;
  output: string[];
  outputExample: unknown;
  requires: ToolRequirement[];
  cost: string;
  speed: string;
  notes: string[];
  restPath: string;
  legacyPath: string | null;
};

type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  default?: unknown;
  description?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minItems?: number;
  maxItems?: number;
  format?: string;
  anyOf?: JsonSchema[];
};

function typeLabel(s: JsonSchema): string {
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
  if (s.anyOf) return s.anyOf.map(typeLabel).join(" | ");
  if (s.type === "array" && s.items) {
    const inner = s.items.properties
      ? `{ ${Object.keys(s.items.properties).join(", ")} }`
      : typeLabel(s.items);
    return `${inner}[]`;
  }
  if (s.type === "integer") return "integer";
  return Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "any");
}

function constraintsOf(s: JsonSchema): string | null {
  const out: string[] = [];
  if (s.minLength != null) out.push(`min ${s.minLength} chars`);
  if (s.maxLength != null) out.push(`max ${s.maxLength.toLocaleString("en-US")} chars`);
  if (s.minimum != null) out.push(`≥ ${s.minimum}`);
  if (s.exclusiveMinimum != null) out.push(`> ${s.exclusiveMinimum}`);
  if (s.maximum != null) out.push(`≤ ${s.maximum}`);
  if (s.exclusiveMaximum != null) out.push(`< ${s.exclusiveMaximum}`);
  if (s.minItems != null) out.push(`min ${s.minItems} items`);
  if (s.maxItems != null) out.push(`max ${s.maxItems} items`);
  if (s.format) out.push(s.format);
  return out.length ? out.join(", ") : null;
}

export function fieldsOf(schema: z.ZodObject): ToolField[] {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties ?? {}).map(([name, s]) => ({
    name,
    type: typeLabel(s),
    required: required.has(name) && s.default === undefined,
    defaultValue: s.default === undefined ? null : JSON.stringify(s.default),
    description: s.description ?? "",
    constraints: constraintsOf(s),
  }));
}

/** "OPENROUTER_API_KEY (summary only)" → env var + whether it is set. */
function requirementOf(label: string, withStatus: boolean): ToolRequirement {
  const envVar = label.match(/^[A-Z][A-Z0-9_]+/)?.[0] ?? null;
  return {
    label,
    envVar,
    configured: withStatus && envVar ? Boolean(process.env[envVar]) : null,
  };
}

export function toolSpec(tool: ToolDef, opts: { withEnvStatus?: boolean } = {}): ToolSpec {
  const group = TOOL_GROUPS.find((g) => g.id === tool.group);
  return {
    name: tool.name,
    group: tool.group,
    groupLabel: group?.label ?? tool.group,
    title: tool.title,
    summary: tool.summary,
    howItWorks: tool.howItWorks,
    scope: tool.scope,
    fields: fieldsOf(tool.input),
    inputExample: tool.inputExample,
    output: tool.output,
    outputExample: tool.outputExample,
    requires: tool.requires.map((r) => requirementOf(r, opts.withEnvStatus ?? false)),
    cost: tool.cost,
    speed: tool.speed,
    notes: tool.notes ?? [],
    restPath: `/api/v1/tools/${tool.name}`,
    legacyPath: tool.legacyPath ?? null,
  };
}

export function allToolSpecs(opts: { withEnvStatus?: boolean } = {}): ToolSpec[] {
  return TOOLS.map((t) => toolSpec(t, opts));
}

// ─── Markdown ─────────────────────────────────────────────────────────

/** One tool as markdown: what the MCP `toolbox_docs` tool and the export return. */
export function toolMarkdown(spec: ToolSpec, baseUrl: string): string {
  const L: string[] = [];
  L.push(`### ${spec.title} — \`${spec.name}\``, "");
  L.push(spec.summary, "");
  L.push(`- **Scope:** \`${spec.scope}\`  ·  **Time:** ${spec.speed}  ·  **Cost:** ${spec.cost}`);
  L.push(`- **MCP tool:** \`${spec.name}\`  ·  **REST:** \`POST ${spec.restPath}\`${spec.legacyPath ? ` (also \`${spec.legacyPath}\`)` : ""}`);
  if (spec.requires.length) L.push(`- **Needs:** ${spec.requires.map((r) => `\`${r.label}\``).join(", ")}`);
  L.push("", "**How it works**", "");
  for (const s of spec.howItWorks) L.push(`1. ${s}`);
  L.push("", "**Input**", "");
  if (spec.fields.length) {
    L.push("| Field | Type | Required | Default | Notes |", "|---|---|---|---|---|");
    for (const f of spec.fields) {
      const notes = [f.description, f.constraints].filter(Boolean).join(" ");
      L.push(`| \`${f.name}\` | ${f.type.replace(/\|/g, "\\|")} | ${f.required ? "yes" : "no"} | ${f.defaultValue ?? ""} | ${notes.replace(/\|/g, "\\|")} |`);
    }
  } else {
    L.push("No input.");
  }
  L.push("", "**Output**", "");
  for (const o of spec.output) L.push(`- ${o}`);
  if (spec.notes.length) {
    L.push("", "**Notes**", "");
    for (const n of spec.notes) L.push(`- ${n}`);
  }
  L.push("", "Example call:", "", "```bash");
  L.push(`curl -X POST ${baseUrl}${spec.restPath} \\`);
  L.push(`  -H "Authorization: Bearer $WEBDEVARIF_API_KEY" -H "Content-Type: application/json" \\`);
  L.push(`  -d '${JSON.stringify(spec.inputExample)}'`);
  L.push("```", "", "Example `data` (shortened):", "", "```json");
  L.push(JSON.stringify(spec.outputExample, null, 2));
  L.push("```", "");
  return L.join("\n");
}

export function toolboxMarkdown(baseUrl: string, specs = allToolSpecs()): string {
  const L: string[] = [];
  L.push("# webdevarif toolbox", "");
  L.push(
    "Reusable tools (scrapers, validators, audits, AI analysers, calculators). Use them from an MCP client (Hermes, Claude Code, Claude Desktop) or over REST.",
    "",
  );
  L.push("## Connect", "");
  L.push(`- MCP (streamable HTTP): \`${baseUrl}/api/mcp\` with header \`Authorization: Bearer <api key>\``);
  L.push(`- Claude Code: \`claude mcp add --transport http webdevarif ${baseUrl}/api/mcp --header "Authorization: Bearer <api key>"\``);
  L.push(`- REST: \`POST ${baseUrl}/api/v1/tools/<name>\` with a JSON body. Success: \`{ ok: true, data }\`. Failure: \`{ ok: false, error: { code, message } }\`.`);
  L.push(`- Tool list as JSON: \`GET ${baseUrl}/api/v1/tools\``);
  L.push("- Each tool needs the API key to carry its scope. Create keys in the dashboard: Projects → API Keys.", "");
  for (const g of TOOL_GROUPS) {
    const inGroup = specs.filter((s) => s.group === g.id);
    if (!inGroup.length) continue;
    L.push(`## ${g.label}`, "", g.blurb, "");
    for (const s of inGroup) L.push(toolMarkdown(s, baseUrl));
  }
  return L.join("\n");
}

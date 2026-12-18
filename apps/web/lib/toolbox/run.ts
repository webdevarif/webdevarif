import "server-only";

import type { ApiKeyRow } from "@kit/database";

import { authenticateApiKey, readJsonBody } from "@/lib/api/auth";
import { jsonError, jsonOk, preflight } from "@/lib/api/respond";

import { getTool } from "./registry";
import { ToolError, type ToolDef } from "./types";

export type ToolRunResult =
  | { ok: true; data: unknown; ms: number }
  | { ok: false; code: string; message: string; status: number; ms: number };

/**
 * Validate + execute one tool. The single code path shared by MCP and REST,
 * so both behave identically (same validation, same errors).
 */
export async function runTool(
  tool: ToolDef,
  rawInput: unknown,
  ctx: { userId: string },
): Promise<ToolRunResult> {
  const started = Date.now();
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return {
      ok: false,
      code: "VALIDATION_FAILED",
      message: `${where}${issue?.message ?? "Invalid input."}`,
      status: 400,
      ms: Date.now() - started,
    };
  }
  try {
    const data = await tool.run(parsed.data, ctx);
    return { ok: true, data, ms: Date.now() - started };
  } catch (err) {
    if (err instanceof ToolError) {
      return { ok: false, code: err.code, message: err.message, status: err.status, ms: Date.now() - started };
    }
    const message = err instanceof Error ? err.message : "Tool failed.";
    console.error(`[toolbox] ${tool.name} failed`, err);
    return { ok: false, code: "INTERNAL", message, status: 500, ms: Date.now() - started };
  }
}

/** True when the key may call this tool. */
export function keyCanUse(key: Pick<ApiKeyRow, "scopes">, tool: ToolDef): boolean {
  return key.scopes.includes(tool.scope);
}

// ─── MCP output shaping ───────────────────────────────────────────────

const MAX_MCP_CHARS = 60_000;

/**
 * Agents read tool output as text, so: drop huge base64 blobs (PageSpeed
 * screenshots, captured data URIs) and cap the total size. The REST API is
 * NOT trimmed — it returns the full object.
 */
export function toMcpText(data: unknown): string {
  const json = JSON.stringify(
    data,
    (_k, v) =>
      typeof v === "string" && v.startsWith("data:") && v.length > 500
        ? `[${v.slice(5, v.indexOf(";")) || "binary"} data URI, ${Math.round(v.length / 1024)} KB, omitted]`
        : v,
    2,
  );
  if (json.length <= MAX_MCP_CHARS) return json;
  return `${json.slice(0, MAX_MCP_CHARS)}\n\n[truncated: output was ${json.length} chars. Call the REST endpoint /api/v1/tools/<name> for the full JSON.]`;
}

// ─── REST ─────────────────────────────────────────────────────────────

/**
 * Build a POST handler for one tool. Used by the generic
 * /api/v1/tools/[name] route and by the legacy /api/v1/* paths, which keep
 * working unchanged for anything already calling them.
 */
export function toolRestHandler(name: string) {
  return async function POST(req: Request): Promise<Response> {
    const tool = getTool(name);
    if (!tool) return jsonError("NOT_FOUND", `No tool named '${name}'.`, 404);
    return handleToolRequest(tool, req);
  };
}

export async function handleToolRequest(tool: ToolDef, req: Request): Promise<Response> {
  const auth = await authenticateApiKey(req, tool.scope);
  if (!auth.ok) return auth.response;

  // Images (data URIs) can be large; everything else stays small.
  const maxBytes = tool.group === "media" || tool.group === "social" ? 8_500_000 : 64 * 1024;
  const body = await readJsonBody(req, maxBytes);
  if (!body.ok) return body.response;

  const r = await runTool(tool, body.value, { userId: auth.key.userId });
  if (!r.ok) return jsonError(r.code, r.message, r.status);
  return jsonOk(r.data);
}

export { preflight };

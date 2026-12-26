import "server-only";

import { env } from "@kit/shared/env";

/**
 * Calls a tool on the GoFitment admin MCP (mcp.gofitment.com) with the
 * CRM's admin token. Used for template rendering and store previews.
 */
export async function adminTool<T>(name: string, args: Record<string, unknown>, timeoutMs = 30_000): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  if (!env.GOFITMENT_ADMIN_MCP_URL || !env.GOFITMENT_ADMIN_MCP_TOKEN) return { ok: false, error: "GoFitment admin is not connected (GOFITMENT_ADMIN_MCP_URL/TOKEN)." };
  try {
    const res = await fetch(env.GOFITMENT_ADMIN_MCP_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GOFITMENT_ADMIN_MCP_TOKEN}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const raw = await res.text();
    const line = raw.split("\n").find((l) => l.startsWith("data:"))?.slice(5) ?? raw;
    const msg = JSON.parse(line) as { result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message?: string } };
    const text = msg.result?.content?.[0]?.text ?? "";
    if (msg.error || msg.result?.isError) return { ok: false, error: (msg.error?.message ?? text).slice(0, 300) };
    return { ok: true, data: JSON.parse(text) as T };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e).slice(0, 300) };
  }
}

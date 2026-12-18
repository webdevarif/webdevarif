import { jsonOk, preflight } from "@/lib/api/respond";
import { allToolSpecs, toolboxMarkdown } from "@/lib/toolbox/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/v1/tools: every toolbox tool with its docs (no key needed; it is
 * documentation, not data). `?format=md` returns the same as markdown, ready
 * to hand to an assistant.
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const baseUrl = `${proto}://${host}`;
  if (url.searchParams.get("format") === "md") {
    return new Response(toolboxMarkdown(baseUrl), {
      headers: { "content-type": "text/markdown; charset=utf-8", "access-control-allow-origin": "*" },
    });
  }
  return jsonOk({ tools: allToolSpecs() });
}

export function OPTIONS(): Response {
  return preflight();
}

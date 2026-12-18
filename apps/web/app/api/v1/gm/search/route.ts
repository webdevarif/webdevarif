import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/gm/search: legacy path for the `gm_search` toolbox tool.
 * Same as POST /api/v1/tools/gm_search. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("gm_search");

export function OPTIONS(): Response {
  return preflight();
}

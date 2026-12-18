import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/gm/place: legacy path for the `gm_place` toolbox tool.
 * Same as POST /api/v1/tools/gm_place. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("gm_place");

export function OPTIONS(): Response {
  return preflight();
}

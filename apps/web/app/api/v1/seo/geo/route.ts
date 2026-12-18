import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/seo/geo: legacy path for the `seo_geo` toolbox tool.
 * Same as POST /api/v1/tools/seo_geo. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("seo_geo");

export function OPTIONS(): Response {
  return preflight();
}

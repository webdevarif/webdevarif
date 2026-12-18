import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/seo/semantic: legacy path for the `seo_semantic` toolbox tool.
 * Same as POST /api/v1/tools/seo_semantic. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("seo_semantic");

export function OPTIONS(): Response {
  return preflight();
}

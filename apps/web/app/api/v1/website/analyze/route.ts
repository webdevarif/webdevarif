import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/website/analyze: legacy path for the `website_analyze` toolbox tool.
 * Same as POST /api/v1/tools/website_analyze. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("website_analyze");

export function OPTIONS(): Response {
  return preflight();
}

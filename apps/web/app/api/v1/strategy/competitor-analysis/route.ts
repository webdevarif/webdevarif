import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/strategy/competitor-analysis: legacy path for the `competitor_analysis` toolbox tool.
 * Same as POST /api/v1/tools/competitor_analysis. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("competitor_analysis");

export function OPTIONS(): Response {
  return preflight();
}

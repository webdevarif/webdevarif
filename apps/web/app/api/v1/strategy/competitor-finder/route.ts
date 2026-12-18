import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/strategy/competitor-finder: legacy path for the `competitor_finder` toolbox tool.
 * Same as POST /api/v1/tools/competitor_finder. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("competitor_finder");

export function OPTIONS(): Response {
  return preflight();
}

import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/strategy/buyer-persona: legacy path for the `buyer_persona` toolbox tool.
 * Same as POST /api/v1/tools/buyer_persona. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("buyer_persona");

export function OPTIONS(): Response {
  return preflight();
}

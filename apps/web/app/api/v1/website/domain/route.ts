import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/website/domain: legacy path for the `website_domain` toolbox tool.
 * Same as POST /api/v1/tools/website_domain. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("website_domain");

export function OPTIONS(): Response {
  return preflight();
}

import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/website/cms: legacy path for the `website_cms` toolbox tool.
 * Same as POST /api/v1/tools/website_cms. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("website_cms");

export function OPTIONS(): Response {
  return preflight();
}

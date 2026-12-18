import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/leads/shopify-hunter: legacy path for the `shopify_store_hunter` toolbox tool.
 * Same as POST /api/v1/tools/shopify_store_hunter. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("shopify_store_hunter");

export function OPTIONS(): Response {
  return preflight();
}

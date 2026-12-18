import { preflight, toolRestHandler } from "@/lib/toolbox/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/leads/email-validator: legacy path for the `email_validator` toolbox tool.
 * Same as POST /api/v1/tools/email_validator. Definition, docs and input schema
 * live in lib/toolbox/registry.ts.
 */
export const POST = toolRestHandler("email_validator");

export function OPTIONS(): Response {
  return preflight();
}

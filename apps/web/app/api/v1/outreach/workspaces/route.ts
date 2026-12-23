import { listWorkspaces } from "@kit/database";

import { authenticateApiKey } from "@/lib/api/auth";
import { jsonOk, preflight } from "@/lib/api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/v1/outreach/workspaces — the workspaces the extension can send
 * collected reviews to. Also proves the key works. Scope: outreach:import.
 */
export async function GET(req: Request): Promise<Response> {
  const auth = await authenticateApiKey(req, "outreach:import");
  if (!auth.ok) return auth.response;
  const rows = await listWorkspaces(auth.key.userId);
  return jsonOk({
    key: auth.key.name,
    workspaces: rows.map((w) => ({ slug: w.slug, name: w.name, type: w.type })),
  });
}

export function OPTIONS(): Response {
  return preflight();
}

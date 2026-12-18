import { jsonError, jsonOk } from "@/lib/api/respond";
import { getTool } from "@/lib/toolbox/registry";
import { handleToolRequest, preflight } from "@/lib/toolbox/run";
import { toolSpec } from "@/lib/toolbox/spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ name: string }> };

/** POST /api/v1/tools/<name>: run one toolbox tool. Needs the tool's scope. */
export async function POST(req: Request, { params }: Ctx): Promise<Response> {
  const { name } = await params;
  const tool = getTool(name);
  if (!tool) return jsonError("NOT_FOUND", `No tool named '${name}'. GET /api/v1/tools lists them.`, 404);
  return handleToolRequest(tool, req);
}

/** GET /api/v1/tools/<name>: the tool's documentation as JSON (no key needed). */
export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { name } = await params;
  const tool = getTool(name);
  if (!tool) return jsonError("NOT_FOUND", `No tool named '${name}'.`, 404);
  return jsonOk(toolSpec(tool));
}

export function OPTIONS(): Response {
  return preflight();
}

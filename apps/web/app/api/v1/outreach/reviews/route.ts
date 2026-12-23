import { after } from "next/server";

import { findWorkspace, importAppStoreReviews, listCollectedApps, logActivity } from "@kit/database";

import { authenticateApiKey, readJsonBody } from "@/lib/api/auth";
import { jsonError, jsonOk, preflight } from "@/lib/api/respond";
import { cleanReviewBatch } from "@/lib/crm/review-import";
import { runLeadFinder } from "@/lib/leads/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/v1/outreach/reviews — one page of App Store reviews from the
 * browser extension. Each review's store joins or becomes a prospect in the
 * chosen workspace's outreach (lead stage "collected"). Idempotent: a review
 * sent twice is stored once. Scope: outreach:import.
 */
export async function POST(req: Request): Promise<Response> {
  const auth = await authenticateApiKey(req, "outreach:import");
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(req, 256 * 1024);
  if (!body.ok) return body.response;

  const clean = cleanReviewBatch(body.value);
  if (!clean.ok) return jsonError("INVALID_BODY", clean.message, 400);
  const b = clean.batch;
  const userId = auth.key.userId;

  const ws = await findWorkspace(userId, b.workspace);
  if (!ws) return jsonError("NOT_FOUND", `No workspace "${b.workspace}".`, 404);

  const result = await importAppStoreReviews({ userId, workspaceId: ws.id, app: b.app, reviews: b.reviews });

  if (b.last || result.prospectsCreated > 0) {
    const name = b.app.name ?? b.app.handle;
    await logActivity({
      userId,
      workspaceId: ws.id,
      kind: "outreach_step",
      summary: b.last
        ? `Finished collecting reviews of ${name}${b.page ? ` (${b.page} pages)` : ""}`
        : `Collected ${result.inserted} reviews of ${name}: ${result.prospectsCreated} new prospects`,
      source: "system",
    });
  }
  // Start finding the new stores right away, after this response is sent.
  if (result.prospectsCreated > 0) after(() => runLeadFinder({ limit: 15, budgetMs: 240_000 }).then(() => undefined));
  return jsonOk({ ...result, dropped: b.dropped, workspace: ws.slug });
}

/** GET /api/v1/outreach/reviews — apps collected so far, with counts. */
export async function GET(req: Request): Promise<Response> {
  const auth = await authenticateApiKey(req, "outreach:import");
  if (!auth.ok) return auth.response;
  const apps = await listCollectedApps(auth.key.userId);
  return jsonOk({ apps });
}

export function OPTIONS(): Response {
  return preflight();
}

import "server-only";

import { NextResponse } from "next/server";

import { env } from "@kit/shared/env";

import { runLeadFinder } from "@/lib/leads/run";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Lead finder safety net: the review import already starts it, this
 * schedule picks up whatever is left (after a restart, or the next day's
 * web searches for prospects waiting at "needs_search").
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://webdevarif.com/api/cron/leads?limit=10"
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  const limit = Math.min(30, Math.max(1, Number(new URL(req.url).searchParams.get("limit") ?? "10") || 10));
  const r = await runLeadFinder({ limit, budgetMs: 240_000 });
  return NextResponse.json({ ok: true, ...r, costUsd: Math.round(r.costUsd * 1000) / 1000 });
}

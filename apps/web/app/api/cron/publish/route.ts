import "server-only";

import { NextResponse } from "next/server";

import { env } from "@kit/shared/env";

import { publishDuePosts } from "@/lib/crm/connections";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Publish scheduled social posts whose time has come. Also runs on every
 * /api/cron/health tick; this route exists to trigger it on its own.
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://webdevarif.com/api/cron/publish
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  const started = Date.now();
  const result = await publishDuePosts();
  return NextResponse.json({ ok: true, elapsed_ms: Date.now() - started, ...result });
}

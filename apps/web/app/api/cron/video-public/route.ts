import "server-only";

import { NextResponse } from "next/server";

import { env } from "@kit/shared/env";

import { checkWentPublic } from "@/lib/crm/auto-public";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Marks scheduled YouTube videos as public once YouTube lists them. Run every
 * 30 minutes:
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://webdevarif.com/api/cron/video-public
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  return NextResponse.json({ ok: true, ...(await checkWentPublic()) });
}

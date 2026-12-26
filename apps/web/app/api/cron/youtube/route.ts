import "server-only";

import { NextResponse } from "next/server";

import { listAllConnectionsOf } from "@kit/database";
import { env } from "@kit/shared/env";

import { loadFacebookPage } from "@/lib/crm/facebook";
import { loadChannel } from "@/lib/crm/youtube";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Keep today's subscriber/view totals for every connected YouTube channel
 * and Facebook Page (followers, video plays), so
 * growth charts have a point even on days nobody opened the dashboard. Run
 * once a day.
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://webdevarif.com/api/cron/youtube
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  const conns = await listAllConnectionsOf("youtube");
  let saved = 0;
  let failed = 0;
  for (const c of conns) {
    const r = await loadChannel(c);
    if (r.ok) saved += 1;
    else failed += 1;
  }
  const pages = await listAllConnectionsOf("facebook");
  let pagesSaved = 0;
  let pagesFailed = 0;
  for (const c of pages) {
    const r = await loadFacebookPage(c);
    if (r.ok) pagesSaved += 1;
    else pagesFailed += 1;
  }
  return NextResponse.json({ ok: true, channels: conns.length, saved, failed, pages: pages.length, pagesSaved, pagesFailed });
}

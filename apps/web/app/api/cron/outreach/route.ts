import "server-only";

import { NextResponse } from "next/server";

import { env } from "@kit/shared/env";

import { runReplySync } from "@/lib/outreach/replies";
import { runAutomation } from "@/lib/outreach/send";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Outreach mail, every 10 minutes: the automatic sender (one mail per
 * workspace at most, weekdays in US hours, under the cap, only for
 * workspaces whose mode is not "off") and, once a day per workspace, the
 * Composio Gmail reply check. ?replies=1 forces the reply check,
 * ?replies=0 and ?send=0 skip a part.
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://webdevarif.com/api/cron/outreach"
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  const q = new URL(req.url).searchParams;
  const send = q.get("send") === "0" ? null : await runAutomation();
  const replies = q.get("replies") === "0" ? null : await runReplySync({ force: q.get("replies") === "1" });
  return NextResponse.json({ ok: true, send, replies });
}

import "server-only";

import { NextResponse } from "next/server";

import { listAllConnectionsOf } from "@kit/database";
import { env } from "@kit/shared/env";

import { engineOf, runPaletteEngine } from "@/lib/pins/engine";
import { extractBearerToken } from "@/lib/tracker/api-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Keep every Pinterest account whose pin engine is on filled for the next
 * days (palette pins: AI photo, colours from it, fixed layout). Run daily.
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://webdevarif.com/api/cron/pin-engine
 */
export async function POST(req: Request) {
  if (!env.CRON_SECRET) return new NextResponse("CRON_SECRET not configured", { status: 500 });
  if (extractBearerToken(req) !== env.CRON_SECRET) return new NextResponse("unauthorized", { status: 401 });
  const conns = (await listAllConnectionsOf("pinterest")).filter((c) => engineOf(c)?.enabled);
  const runs = [];
  for (const c of conns) {
    const r = await runPaletteEngine(c).catch((err: unknown) => ({ made: 0, failed: 0, spentUsd: 0, skipped: null, errors: [err instanceof Error ? err.message : String(err)], items: [] }));
    runs.push({ connection: c.id, made: r.made, failed: r.failed, spentUsd: r.spentUsd, skipped: r.skipped, errors: r.errors.slice(0, 3) });
  }
  return NextResponse.json({ ok: true, accounts: conns.length, runs });
}

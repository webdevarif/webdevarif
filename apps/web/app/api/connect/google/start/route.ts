import "server-only";

import { NextResponse } from "next/server";

import { findWorkspace } from "@kit/database";

import { getCurrentUser } from "@/lib/auth/session";
import { googleAuthorizeUrl, googleConfigured, googleRedirectUri, newGoogleState, YT_SCOPES } from "@/lib/crm/google";
import { publicOrigin } from "@/lib/crm/pinterest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = await publicOrigin();
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", origin));
  const params = new URL(req.url).searchParams;
  const ref = params.get("workspace") ?? "";
  // flow=yt: YouTube Analytics for this workspace's channel (otherwise GA4 + Search Console).
  const flow = params.get("flow") === "yt" ? "yt" : "ga";
  const ws = ref ? await findWorkspace(user.id, ref) : null;
  if (!ws) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  if (!googleConfigured())
    return NextResponse.redirect(new URL(`/dashboard/workspaces/${ws.slug}/analytics?connect=google&google_error=${encodeURIComponent("Google sign-in is not set up on this server yet.")}`, origin));
  const state = await newGoogleState(ws.id, ws.slug, flow);
  return NextResponse.redirect(googleAuthorizeUrl(await googleRedirectUri(), state, flow === "yt" ? YT_SCOPES : undefined));
}

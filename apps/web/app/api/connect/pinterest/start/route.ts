import "server-only";

import { NextResponse } from "next/server";

import { findWorkspace } from "@kit/database";

import { getCurrentUser } from "@/lib/auth/session";
import { authorizeUrl, newState, pinterestConfigured, publicOrigin, redirectUri } from "@/lib/crm/pinterest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Continue with Pinterest": send the signed-in user to Pinterest's own consent page. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", await publicOrigin()));

  const ref = new URL(req.url).searchParams.get("workspace") ?? "";
  const ws = ref ? await findWorkspace(user.id, ref) : null;
  if (!ws) return NextResponse.redirect(new URL("/dashboard/workspaces", await publicOrigin()));

  const origin = await publicOrigin();
  const back = (error: string) =>
    NextResponse.redirect(new URL(`/dashboard/workspaces/${ws.slug}?connect=pinterest&pinterest_error=${encodeURIComponent(error)}`, origin));
  if (!pinterestConfigured()) return back("Pinterest sign-in is not set up on this server yet.");

  const state = await newState(ws.id, ws.slug);
  return NextResponse.redirect(authorizeUrl(await redirectUri(), state));
}

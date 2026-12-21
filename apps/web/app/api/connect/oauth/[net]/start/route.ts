import "server-only";

import { NextResponse } from "next/server";

import { findWorkspace } from "@kit/database";

import { getCurrentUser } from "@/lib/auth/session";
import { publicOrigin } from "@/lib/crm/pinterest";
import { authorizeUrl, NETS, netOf, newState, oauthConfigured, redirectUri, type Net } from "@/lib/crm/social-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Continue with Facebook / LinkedIn": send the signed-in user to the network's own consent popup. */
export async function GET(req: Request, ctx: { params: Promise<{ net: string }> }) {
  const { net: raw } = await ctx.params;
  const origin = await publicOrigin();
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", origin));
  if (!NETS.includes(raw as Net)) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  const net = raw as Net;

  const q = new URL(req.url).searchParams;
  const provider = q.get("provider") ?? (net === "meta" ? "facebook" : "linkedin");
  if (netOf(provider) !== net) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  const ref = q.get("workspace") ?? "";
  const ws = ref ? await findWorkspace(user.id, ref) : null;
  if (!ws) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));

  if (!oauthConfigured(net)) {
    const msg = `${net === "meta" ? "Facebook" : net === "x" ? "X" : "LinkedIn"} sign-in is not set up on this server yet.`;
    return NextResponse.redirect(new URL(`/dashboard/workspaces/${ws.slug}?connect=${provider}&oauth_error=${encodeURIComponent(msg)}`, origin));
  }
  const { state, challenge } = await newState(net, provider, ws.id, ws.slug);
  return NextResponse.redirect(authorizeUrl(net, provider, await redirectUri(net), state, challenge));
}

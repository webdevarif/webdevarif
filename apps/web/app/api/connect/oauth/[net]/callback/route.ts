import "server-only";

import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { publicOrigin } from "@/lib/crm/pinterest";
import { exchangeCode, NETS, OAuthError, redirectUri, setPending, takeState, type Net } from "@/lib/crm/social-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The network sends the user back here with a one-time code. Trade it for a
 * token, keep it in an encrypted cookie, and return to the workspace, where
 * the user picks the Page or account to post as.
 */
export async function GET(req: Request, ctx: { params: Promise<{ net: string }> }) {
  const { net: raw } = await ctx.params;
  const url = new URL(req.url);
  const origin = await publicOrigin();
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", origin));
  if (!NETS.includes(raw as Net)) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  const net = raw as Net;

  const flow = await takeState(net, url.searchParams.get("state"));
  if (!flow) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  const back = (error?: string) =>
    NextResponse.redirect(
      new URL(`/dashboard/workspaces/${flow.slug}?connect=${flow.provider}${error ? `&oauth_error=${encodeURIComponent(error)}` : ""}`, origin),
    );

  const denied = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (denied || !code) {
    return back(/denied|cancel/i.test(denied ?? "") ? "Access was not given." : "The network did not return a code.");
  }
  try {
    await setPending(await exchangeCode(net, flow.provider, code, await redirectUri(net), flow.verifier));
  } catch (err) {
    return back(err instanceof OAuthError ? err.message : "Could not finish the sign-in.");
  }
  return back();
}

import "server-only";

import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { exchangeGoogleCode, GoogleError, googleRedirectUri, setGooglePending, takeGoogleState } from "@/lib/crm/google";
import { publicOrigin } from "@/lib/crm/pinterest";
import { attachAnalyticsGrant } from "@/lib/crm/youtube-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = await publicOrigin();
  const url = new URL(req.url);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", origin));
  const flow = await takeGoogleState(url.searchParams.get("state"));
  if (!flow) return NextResponse.redirect(new URL("/dashboard/workspaces", origin));
  const back = (error?: string) =>
    NextResponse.redirect(
      new URL(`/dashboard/workspaces/${flow.slug}/analytics?connect=${flow.flow === "yt" ? "yt" : "google"}${error ? `&${flow.flow === "yt" ? "yt_error" : "google_error"}=${encodeURIComponent(error)}` : ""}`, origin),
    );
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return back("Access was not given on Google's page.");
  if (flow.flow === "yt") {
    try {
      await attachAnalyticsGrant(user.id, flow.workspaceId, await exchangeGoogleCode(code, await googleRedirectUri(), "yt"));
    } catch (err) {
      return back(err instanceof GoogleError ? err.message : "Could not finish the YouTube Analytics sign-in.");
    }
    return back();
  }
  try {
    await setGooglePending(await exchangeGoogleCode(code, await googleRedirectUri()));
  } catch (err) {
    return back(err instanceof GoogleError ? err.message : "Could not finish the Google sign-in.");
  }
  return back();
}

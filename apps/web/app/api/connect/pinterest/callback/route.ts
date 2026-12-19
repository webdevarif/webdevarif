import "server-only";

import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { exchangeCode, PinterestError, publicOrigin, redirectUri, setPending, takeState } from "@/lib/crm/pinterest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pinterest sends the user back here with a one-time code. Trade it for
 * tokens, park them in an encrypted cookie, and return to the workspace where
 * the user picks the board to pin to.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in", await publicOrigin()));

  const flow = await takeState(url.searchParams.get("state"));
  if (!flow) return NextResponse.redirect(new URL("/dashboard/workspaces", await publicOrigin()));

  const origin = await publicOrigin();
  const back = (error?: string) =>
    NextResponse.redirect(
      new URL(`/dashboard/workspaces/${flow.slug}?connect=pinterest${error ? `&pinterest_error=${encodeURIComponent(error)}` : ""}`, origin),
    );

  const denied = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (denied || !code) return back(denied === "access_denied" ? "Access was not given on Pinterest." : "Pinterest did not return a code.");

  try {
    await setPending(await exchangeCode(code, await redirectUri()));
  } catch (err) {
    return back(err instanceof PinterestError ? err.message : "Could not finish the Pinterest sign-in.");
  }
  return back();
}

import "server-only";

import { randomBytes } from "node:crypto";

import { cookies } from "next/headers";

import { env } from "@kit/shared/env";

import { decryptSecret, encryptSecret } from "@/lib/shopify/crypto";

import { publicOrigin } from "./pinterest";

/**
 * "Continue with Google" for read-only Google Analytics 4 and Search Console.
 * The refresh token never reaches the browser: it waits in an encrypted
 * httpOnly cookie until the user picks a property and a site, then lives
 * encrypted in the database. Access tokens are fetched on demand.
 */

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/webmasters.readonly",
].join(" ");

/**
 * YouTube Analytics for a channel: read its numbers, and (only on an explicit
 * owner action) write title translations. Picked per channel on Google's
 * account chooser (Brand Accounts show there).
 */
export const YT_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
].join(" ");
export type GoogleFlow = "ga" | "yt";

const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";

const TIMEOUT_MS = 15_000;
export class GoogleError extends Error {}

export const googleConfigured = () => Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);

export type GoogleGrant = { v: 1; refresh: string; email: string | null; scopes: string };

export async function googleRedirectUri(): Promise<string> {
  return `${await publicOrigin()}/api/connect/google/callback`;
}

export function googleAuthorizeUrl(redirect: string, state: string, scopes: string = GOOGLE_SCOPES): string {
  const q = new URLSearchParams({
    client_id: env.GOOGLE_OAUTH_CLIENT_ID ?? "",
    redirect_uri: redirect,
    response_type: "code",
    scope: scopes,
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenCall(body: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in: number; scope?: string; id_token?: string }> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID ?? "", client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? "", ...body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new GoogleError("Could not reach Google. Try again.");
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !json?.access_token) {
    const code = typeof json?.error === "string" ? json.error : `HTTP ${res.status}`;
    throw new GoogleError(code === "invalid_grant" ? "Google access was revoked or expired. Connect again." : `Google did not give a token (${code}).`);
  }
  return json as never;
}

export async function exchangeGoogleCode(code: string, redirect: string, flow: GoogleFlow = "ga"): Promise<GoogleGrant> {
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirect });
  if (!t.refresh_token) throw new GoogleError("Google gave no long-lived access. Remove this app at myaccount.google.com/permissions and connect again.");
  const scopes = t.scope ?? "";
  if (flow === "yt") {
    if (!scopes.includes("yt-analytics.readonly")) throw new GoogleError("YouTube Analytics access was not ticked on Google's page.");
  } else if (!scopes.includes("analytics.readonly") && !scopes.includes("webmasters.readonly")) throw new GoogleError("Neither Analytics nor Search Console access was ticked on Google's page.");
  let email: string | null = null;
  try {
    const me = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    email = ((await me.json()) as { email?: string }).email ?? null;
  } catch {
    /* the email is only a label */
  }
  return { v: 1, refresh: t.refresh_token, email, scopes };
}

export async function accessTokenFor(grant: GoogleGrant): Promise<string> {
  return (await tokenCall({ grant_type: "refresh_token", refresh_token: grant.refresh })).access_token;
}

export const sealGrant = (g: GoogleGrant) => encryptSecret(JSON.stringify(g));
export function openGrant(secret: string): GoogleGrant {
  try {
    const g = JSON.parse(decryptSecret(secret)) as GoogleGrant;
    if (g.v === 1 && g.refresh) return g;
  } catch {
    /* fall through */
  }
  throw new GoogleError("The saved Google connection is unreadable. Connect again.");
}

// ─── cookies ──────────────────────────────────────────────────────────

const STATE = "g_oauth_state";
const PENDING = "g_oauth_pending";
const opts = (path: string) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path, maxAge: 900 });

export async function newGoogleState(workspaceId: string, slug: string, flow: GoogleFlow = "ga"): Promise<string> {
  const state = randomBytes(24).toString("hex");
  (await cookies()).set(STATE, encryptSecret(JSON.stringify({ state, workspaceId, slug, flow })), opts("/api/connect/google"));
  return state;
}

export async function takeGoogleState(given: string | null): Promise<{ workspaceId: string; slug: string; flow: GoogleFlow } | null> {
  const jar = await cookies();
  const raw = jar.get(STATE)?.value;
  jar.delete({ name: STATE, path: "/api/connect/google" });
  if (!raw || !given) return null;
  try {
    const v = JSON.parse(decryptSecret(raw)) as { state: string; workspaceId: string; slug: string; flow?: GoogleFlow };
    return v.state === given ? { workspaceId: v.workspaceId, slug: v.slug, flow: v.flow === "yt" ? "yt" : "ga" } : null;
  } catch {
    return null;
  }
}

export async function setGooglePending(g: GoogleGrant): Promise<void> {
  (await cookies()).set(PENDING, encryptSecret(JSON.stringify(g)), opts("/dashboard"));
}
export async function readGooglePending(): Promise<GoogleGrant | null> {
  const raw = (await cookies()).get(PENDING)?.value;
  if (!raw) return null;
  try {
    return JSON.parse(decryptSecret(raw)) as GoogleGrant;
  } catch {
    return null;
  }
}
export async function clearGooglePending(): Promise<void> {
  (await cookies()).delete({ name: PENDING, path: "/dashboard" });
}

// ─── what the account can see ─────────────────────────────────────────

async function gget<T>(url: string, token: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GoogleError("Could not reach Google. Try again.");
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new GoogleError(body?.error?.message?.slice(0, 200) ?? `Google answered ${res.status}.`);
  return body as T;
}

export type GoogleOption = { id: string; label: string; hint?: string };

export async function listGa4Properties(token: string): Promise<GoogleOption[]> {
  const d = await gget<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName: string }[] }[] }>(
    "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200",
    token,
  );
  return (d.accountSummaries ?? []).flatMap((a) =>
    (a.propertySummaries ?? []).map((p) => ({ id: p.property.replace("properties/", ""), label: p.displayName, hint: a.displayName })),
  );
}

export async function listSearchConsoleSites(token: string): Promise<GoogleOption[]> {
  const d = await gget<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>("https://www.googleapis.com/webmasters/v3/sites", token);
  return (d.siteEntry ?? [])
    .filter((s) => s.permissionLevel !== "siteUnverifiedUser")
    .map((s) => ({ id: s.siteUrl, label: s.siteUrl.replace(/^sc-domain:/, ""), hint: s.siteUrl.startsWith("sc-domain:") ? "domain property" : "URL prefix" }));
}

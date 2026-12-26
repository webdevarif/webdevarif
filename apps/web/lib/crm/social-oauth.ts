import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { cookies } from "next/headers";

import { env } from "@kit/shared/env";

import { decryptSecret, encryptSecret } from "@/lib/shopify/crypto";

import { publicOrigin } from "./pinterest";

/**
 * "Continue with Facebook" and "Continue with LinkedIn".
 *
 * One developer app per network (its id and secret live in the server env,
 * set once). Each workspace signs in through that app in the network's own
 * popup, picks the Page or account there, and comes back here; nobody copies
 * a token. Flow: /api/connect/oauth/<net>/start -> network consent ->
 * /api/connect/oauth/<net>/callback trades the code for a token, parks it in
 * a short-lived encrypted cookie, and sends the user back to the workspace,
 * where the dialog lists what the token can post to.
 *
 * Meta: the short user token is swapped for a long-lived one (about 60
 * days); Page tokens read with it do not expire, so a connected Page keeps
 * working. LinkedIn: member tokens last 60 days; reconnect is one click.
 */

export type Net = "meta" | "linkedin" | "x";
export const NETS: Net[] = ["meta", "linkedin", "x"];
export class OAuthError extends Error {}

const GRAPH_VERSION = "v21.0";
const TIMEOUT_MS = 15_000;

const META_SCOPES: Record<string, string[]> = {
  // pages_read_user_content + read_insights: Page analytics (every post with reactions/comments/shares, post views).
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_read_user_content", "read_insights"],
  instagram: ["pages_show_list", "pages_read_engagement", "instagram_basic", "instagram_content_publish", "business_management"],
};

/**
 * LINKEDIN_SCOPES (space separated) must match the products on the LinkedIn
 * app. Company Page posting needs the Community Management API, which
 * LinkedIn approves per app and allows as the app's only product:
 * "r_organization_admin w_organization_social". Without it, member posting:
 * "openid profile w_member_social" (Sign In with OpenID Connect + Share on LinkedIn).
 */
function linkedinScopes(): string[] {
  const v = env.LINKEDIN_SCOPES?.trim();
  return v ? v.split(/[ ,]+/).filter(Boolean) : ["openid", "profile", "w_member_social"];
}

export function oauthConfigured(net: Net): boolean {
  if (net === "meta") return Boolean(env.META_APP_ID && env.META_APP_SECRET);
  if (net === "x") return Boolean(env.X_CLIENT_ID && env.X_CLIENT_SECRET);
  return Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET);
}

export const netOf = (provider: string): Net | null =>
  provider === "facebook" || provider === "instagram" ? "meta" : provider === "linkedin" ? "linkedin" : provider === "x" ? "x" : null;

export async function redirectUri(net: Net): Promise<string> {
  return `${await publicOrigin()}/api/connect/oauth/${net}/callback`;
}

const X_SCOPES = "tweet.read tweet.write users.read media.write offline.access";

export function authorizeUrl(net: Net, provider: string, redirect: string, state: string, challenge?: string): string {
  if (net === "x") {
    const q = new URLSearchParams({
      response_type: "code",
      client_id: env.X_CLIENT_ID ?? "",
      redirect_uri: redirect,
      scope: X_SCOPES,
      state,
      code_challenge: challenge ?? "",
      code_challenge_method: "S256",
    });
    return `https://x.com/i/oauth2/authorize?${q}`;
  }
  if (net === "meta") {
    const q = new URLSearchParams({
      client_id: env.META_APP_ID ?? "",
      redirect_uri: redirect,
      state,
      response_type: "code",
      scope: (META_SCOPES[provider] ?? META_SCOPES.facebook!).join(","),
    });
    return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${q}`;
  }
  const q = new URLSearchParams({
    response_type: "code",
    client_id: env.LINKEDIN_CLIENT_ID ?? "",
    redirect_uri: redirect,
    state,
    scope: linkedinScopes().join(" "),
  });
  return `https://www.linkedin.com/oauth/v2/authorization?${q}`;
}

async function getJson(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new OAuthError("Could not reach the network. Try again.");
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !json) {
    const e = json?.error as { message?: string } | string | undefined;
    const msg = (typeof e === "object" ? e?.message : undefined) ?? (typeof json?.error_description === "string" ? json.error_description : undefined) ?? `HTTP ${res.status}`;
    throw new OAuthError(`The network did not give a token: ${msg}`);
  }
  return json;
}

/** What waits in the cookie until the user picks a Page or account. */
export type Pending = { v: 1; net: Net; provider: string; token: string; expiresAt: number | null; scopes: string[]; refresh?: string | null };

export async function exchangeCode(net: Net, provider: string, code: string, redirect: string, verifier?: string): Promise<Pending> {
  const now = Date.now();
  if (net === "x") {
    const basic = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64");
    const t = await getJson("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier ?? "", client_id: env.X_CLIENT_ID ?? "" }),
    });
    const ttl = typeof t.expires_in === "number" ? t.expires_in : 7200;
    return { v: 1, net, provider, token: String(t.access_token), refresh: typeof t.refresh_token === "string" ? t.refresh_token : null, expiresAt: now + ttl * 1000, scopes: X_SCOPES.split(" ") };
  }
  if (net === "meta") {
    const graph = `https://graph.facebook.com/${GRAPH_VERSION}`;
    const short = await getJson(
      `${graph}/oauth/access_token?${new URLSearchParams({ client_id: env.META_APP_ID ?? "", client_secret: env.META_APP_SECRET ?? "", redirect_uri: redirect, code })}`,
    );
    const long = await getJson(
      `${graph}/oauth/access_token?${new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: env.META_APP_ID ?? "",
        client_secret: env.META_APP_SECRET ?? "",
        fb_exchange_token: String(short.access_token),
      })}`,
    );
    const ttl = typeof long.expires_in === "number" ? long.expires_in : null;
    return { v: 1, net, provider, token: String(long.access_token), expiresAt: ttl ? now + ttl * 1000 : null, scopes: META_SCOPES[provider] ?? [] };
  }
  const t = await getJson("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
      client_id: env.LINKEDIN_CLIENT_ID ?? "",
      client_secret: env.LINKEDIN_CLIENT_SECRET ?? "",
    }),
  });
  const ttl = typeof t.expires_in === "number" ? t.expires_in : 5_184_000;
  const scopes = typeof t.scope === "string" ? t.scope.split(/[ ,]+/).filter(Boolean) : linkedinScopes();
  return { v: 1, net, provider, token: String(t.access_token), expiresAt: now + ttl * 1000, scopes };
}

// ─── Cookies ──────────────────────────────────────────────────────────

const stateCookie = (net: Net) => `soc_${net}_state`;
const pendingCookie = (net: Net) => `soc_${net}_pending`;
const opts = (path: string) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path, maxAge: 600 });

export async function newState(net: Net, provider: string, workspaceId: string, slug: string): Promise<{ state: string; challenge: string }> {
  const state = randomBytes(24).toString("hex");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  (await cookies()).set(stateCookie(net), encryptSecret(JSON.stringify({ state, provider, workspaceId, slug, verifier })), opts(`/api/connect/oauth/${net}`));
  return { state, challenge };
}

export async function takeState(net: Net, given: string | null): Promise<{ provider: string; workspaceId: string; slug: string; verifier: string } | null> {
  const jar = await cookies();
  const raw = jar.get(stateCookie(net))?.value;
  jar.delete({ name: stateCookie(net), path: `/api/connect/oauth/${net}` });
  if (!raw || !given) return null;
  try {
    const v = JSON.parse(decryptSecret(raw)) as { state: string; provider: string; workspaceId: string; slug: string; verifier: string };
    return v.state === given ? { provider: v.provider, workspaceId: v.workspaceId, slug: v.slug, verifier: v.verifier } : null;
  } catch {
    return null;
  }
}

export async function setPending(p: Pending): Promise<void> {
  (await cookies()).set(pendingCookie(p.net), encryptSecret(JSON.stringify(p)), opts("/dashboard"));
}

export async function readPending(net: Net): Promise<Pending | null> {
  const raw = (await cookies()).get(pendingCookie(net))?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(decryptSecret(raw)) as Pending;
    return v.v === 1 && v.net === net ? v : null;
  } catch {
    return null;
  }
}

export async function clearPending(net: Net): Promise<void> {
  (await cookies()).delete({ name: pendingCookie(net), path: "/dashboard" });
}

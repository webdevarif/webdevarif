import "server-only";

import { randomBytes } from "node:crypto";

import { cookies, headers } from "next/headers";

import { env } from "@kit/shared/env";

import { decryptSecret, encryptSecret } from "@/lib/shopify/crypto";

/**
 * Pinterest OAuth ("Continue with Pinterest") and token upkeep.
 *
 * Flow: /api/connect/pinterest/start sends the user to Pinterest, Pinterest
 * returns to /api/connect/pinterest/callback with a code, the code is traded
 * for tokens here, and the tokens wait in a short-lived encrypted cookie
 * until the user picks a board. They are never sent to the browser in the
 * clear. A saved connection keeps the tokens encrypted in the database and
 * refreshes the access token on its own before it expires.
 *
 * Trial-access apps work against Pinterest's Sandbox host: pins and boards
 * made there are visible only to the account that made them. PINTEREST_ENV
 * switches to the production host once Standard access is granted.
 */

export type PinEnv = "sandbox" | "production";

// PINTEREST_API_BASE: staging stand-in only; unset in production.
const HOSTS: Record<PinEnv, string> = {
  sandbox: process.env.PINTEREST_API_BASE || "https://api-sandbox.pinterest.com",
  production: process.env.PINTEREST_API_BASE || "https://api.pinterest.com",
};

export const PIN_SCOPES = "boards:read,boards:write,pins:read,pins:write,user_accounts:read";
const AUTHORIZE = "https://www.pinterest.com/oauth/";
const TIMEOUT_MS = 15_000;

export class PinterestError extends Error {}

export const pinterestConfigured = () => Boolean(env.PINTEREST_APP_ID && env.PINTEREST_APP_SECRET);
export const pinEnv = (): PinEnv => (env.PINTEREST_ENV === "production" ? "production" : "sandbox");
export const pinHost = (e: PinEnv) => HOSTS[e];

export type PinTokens = {
  v: 1;
  access: string;
  refresh: string | null;
  accessExpiresAt: number;
  refreshExpiresAt: number | null;
  env: PinEnv;
  username: string | null;
};

// ─── OAuth ────────────────────────────────────────────────────────────

/**
 * The address the browser used (not the server's own 0.0.0.0:3000, which is
 * what `req.url` shows behind the proxy), so redirects land where the user is.
 */
export async function publicOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** The callback address Pinterest must send the user back to (it has to match a redirect link on the Pinterest app). */
export async function redirectUri(): Promise<string> {
  return `${await publicOrigin()}/api/connect/pinterest/callback`;
}

export function authorizeUrl(redirect: string, state: string): string {
  const q = new URLSearchParams({
    client_id: env.PINTEREST_APP_ID ?? "",
    redirect_uri: redirect,
    response_type: "code",
    scope: PIN_SCOPES,
    state,
  });
  return `${AUTHORIZE}?${q}`;
}

async function tokenRequest(host: string, body: Record<string, string>): Promise<{
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  refresh_token_expires_in?: number;
}> {
  const basic = Buffer.from(`${env.PINTEREST_APP_ID}:${env.PINTEREST_APP_SECRET}`).toString("base64");
  let res: Response;
  try {
    res = await fetch(`${host}/v5/oauth/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new PinterestError("Could not reach Pinterest. Try again.");
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !json?.access_token) {
    const msg = typeof json?.message === "string" ? json.message : `Pinterest answered ${res.status}.`;
    throw new PinterestError(`Pinterest did not give a token: ${msg}`);
  }
  return json as never;
}

export async function exchangeCode(code: string, redirect: string): Promise<PinTokens> {
  const e = pinEnv();
  const t = await tokenRequest(pinHost(e), { grant_type: "authorization_code", code, redirect_uri: redirect });
  const now = Date.now();
  let username: string | null = null;
  try {
    const me = await fetch(`${pinHost(e)}/v5/user_account`, {
      headers: { Authorization: `Bearer ${t.access_token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    username = ((await me.json()) as { username?: string }).username ?? null;
  } catch {
    /* the username is only a label */
  }
  return {
    v: 1,
    access: t.access_token,
    refresh: t.refresh_token ?? null,
    accessExpiresAt: now + (t.expires_in ?? 2_592_000) * 1000,
    refreshExpiresAt: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : null,
    env: e,
    username,
  };
}

async function refreshTokens(old: PinTokens): Promise<PinTokens> {
  if (!old.refresh) throw new PinterestError("The Pinterest connection expired. Reconnect it.");
  const t = await tokenRequest(pinHost(old.env), { grant_type: "refresh_token", refresh_token: old.refresh });
  const now = Date.now();
  return {
    ...old,
    access: t.access_token,
    refresh: t.refresh_token ?? old.refresh,
    accessExpiresAt: now + (t.expires_in ?? 2_592_000) * 1000,
    refreshExpiresAt: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : old.refreshExpiresAt,
  };
}

// ─── Cookies (state check + tokens waiting for a board choice) ────────

const STATE_COOKIE = "pin_oauth_state";
const PENDING_COOKIE = "pin_oauth_pending";

function cookieOpts(path: string) {
  return { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path, maxAge: 600 };
}

export async function newState(workspaceId: string, slug: string): Promise<string> {
  const state = randomBytes(24).toString("hex");
  (await cookies()).set(STATE_COOKIE, encryptSecret(JSON.stringify({ state, workspaceId, slug })), cookieOpts("/api/connect/pinterest"));
  return state;
}

export async function takeState(given: string | null): Promise<{ workspaceId: string; slug: string } | null> {
  const jar = await cookies();
  const raw = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: "/api/connect/pinterest" });
  if (!raw || !given) return null;
  try {
    const v = JSON.parse(decryptSecret(raw)) as { state: string; workspaceId: string; slug: string };
    return v.state === given ? { workspaceId: v.workspaceId, slug: v.slug } : null;
  } catch {
    return null;
  }
}

export async function setPending(t: PinTokens): Promise<void> {
  (await cookies()).set(PENDING_COOKIE, encryptSecret(JSON.stringify(t)), cookieOpts("/dashboard"));
}

export async function readPending(): Promise<PinTokens | null> {
  const raw = (await cookies()).get(PENDING_COOKIE)?.value;
  if (!raw) return null;
  try {
    return JSON.parse(decryptSecret(raw)) as PinTokens;
  } catch {
    return null;
  }
}

export async function clearPending(): Promise<void> {
  (await cookies()).delete({ name: PENDING_COOKIE, path: "/dashboard" });
}

// ─── A saved connection ───────────────────────────────────────────────

/** What is stored for a connection: OAuth tokens (JSON) or, for an older pasted token, the bare token. */
export function sealTokens(t: PinTokens): string {
  return encryptSecret(JSON.stringify(t));
}

export function openSecret(secret: string): PinTokens | { bare: string } {
  const plain = decryptSecret(secret);
  if (plain.startsWith("{")) {
    try {
      const v = JSON.parse(plain) as PinTokens;
      if (v.v === 1 && v.access) return v;
    } catch {
      /* fall through: a bare token */
    }
  }
  return { bare: plain };
}

/**
 * A working access token and the host to call it on. Refreshes the token a
 * day before it runs out and hands the new secret to `save`.
 */
export async function accessFor(
  secret: string,
  save: (sealed: string) => Promise<void>,
): Promise<{ token: string; host: string; env: PinEnv }> {
  const s = openSecret(secret);
  if ("bare" in s) return { token: s.bare, host: pinHost("production"), env: "production" };
  let t = s;
  if (t.accessExpiresAt - Date.now() < 86_400_000) {
    t = await refreshTokens(t);
    await save(sealTokens(t));
  }
  return { token: t.access, host: pinHost(t.env), env: t.env };
}

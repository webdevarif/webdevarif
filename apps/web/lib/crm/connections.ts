import "server-only";

import {
  claimDuePosts,
  findConnection,
  listShopifyPartnerApps,
  listTrackedProjects,
  logActivity,
  updateConnection,
  updateWorkItem,
  type ConnectionRow,
  type WorkItemRow,
} from "@kit/database";

import { decryptSecret, encryptSecret, isEncryptionConfigured } from "@/lib/shopify/crypto";
import { getObject, ownsPostImageKey } from "@/lib/storage/r2";

import { composeText, providerOf, type ProviderId } from "./channels";
import {
  accessFor,
  clearPending,
  PinterestError,
  pinHost,
  readPending,
  sealTokens,
  type PinTokens,
} from "./pinterest";
import {
  accessTokenFor,
  clearGooglePending,
  GoogleError,
  listGa4Properties,
  listSearchConsoleSites,
  openGrant,
  readGooglePending,
  sealGrant,
} from "./google";
import { clearPending as clearSocialPending, readPending as readSocialPending } from "./social-oauth";
import { env } from "@kit/shared/env";
import { resolveChannel, YoutubeError } from "./youtube";
import { publicOrigin } from "./pinterest";
import { composioCreatePin, composioOf } from "./pinterest-composio";
import { ComposioError, createGmailConnectLink, listGmailAccounts } from "@/lib/outreach/composio";
import { SmtpError, smtpConfigFrom, verifySmtp } from "@/lib/outreach/smtp";

/**
 * Talking to the networks: check a token, list the accounts it can post
 * to, and publish a post. Every call has a timeout and turns the network's
 * error into one readable sentence. Tokens are decrypted only inside this
 * file and never returned to the browser.
 */

const GRAPH = "https://graph.facebook.com/v21.0";
const TIMEOUT_MS = 15_000;

export type AccountOption = { id: string; label: string; hint?: string; /** Profile picture (a public CDN link) for the picker card. */ image?: string };

export type Verified = {
  externalId: string;
  label: string;
  secret: string | null;
  config: Record<string, unknown>;
};

export class ChannelError extends Error {}

async function call<T>(url: string, init: RequestInit = {}): Promise<{ data: T; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    const timeout = err instanceof Error && err.name === "TimeoutError";
    throw new ChannelError(timeout ? "The network did not answer in 15 seconds. Try again." : "Could not reach the network.");
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw new ChannelError(errorText(res.status, body));
  return { data: body as T, headers: res.headers };
}

/** Pull the human part out of each network's error shape. */
function errorText(status: number, body: unknown): string {
  const b = body as Record<string, unknown> | null;
  const graph = (b?.error as { message?: string } | undefined)?.message;
  const msg =
    graph ??
    (typeof b?.message === "string" ? b.message : undefined) ??
    (typeof b?.error_description === "string" ? b.error_description : undefined) ??
    (typeof body === "string" && body.length < 200 ? body : undefined);
  if (status === 401 || status === 403 || /token|OAuth|expired|permission/i.test(msg ?? "")) {
    return `The network refused the token${msg ? `: ${msg}` : "."} Make a new token with the listed permissions.`;
  }
  return msg ? `${msg} (HTTP ${status})` : `The network answered HTTP ${status}.`;
}

function need(fields: Record<string, string>, name: string, label: string): string {
  const v = (fields[name] ?? "").trim();
  if (!v) throw new ChannelError(`${label} is required.`);
  return v;
}

function seal(secret: string | null): string | null {
  if (!secret) return null;
  if (!isEncryptionConfigured()) {
    throw new ChannelError("This server has no SHOPIFY_ENCRYPTION_KEY, so tokens cannot be stored safely. Set it first.");
  }
  return encryptSecret(secret);
}

// ─── Pinterest ────────────────────────────────────────────────────────

type PinAuth = { token: string; host: string; tokens: PinTokens | null };
type PinBoard = { id: string; name: string; privacy?: string };

/** A pasted token, or the tokens Pinterest just handed over ("Continue with Pinterest"), read from their cookie. */
async function pinterestAuth(fields: Record<string, string>): Promise<PinAuth> {
  if (fields.oauth === "pending") {
    const t = await readPending();
    if (!t) throw new ChannelError("The Pinterest sign-in timed out. Press Continue with Pinterest again.");
    return { token: t.access, host: pinHost(t.env), tokens: t };
  }
  return { token: need(fields, "token", "The access token"), host: pinHost("production"), tokens: null };
}

/** Boards of the account. Sandbox can answer with empty pages, so follow the bookmark. */
async function pinterestBoards(a: PinAuth): Promise<PinBoard[]> {
  const out: PinBoard[] = [];
  let bookmark: string | undefined;
  for (let i = 0; i < 6; i++) {
    const q = new URLSearchParams({ page_size: "100", ...(bookmark ? { bookmark } : {}) });
    const { data } = await call<{ items?: PinBoard[]; bookmark?: string | null }>(`${a.host}/v5/boards?${q}`, {
      headers: { Authorization: `Bearer ${a.token}` },
    });
    out.push(...(data.items ?? []));
    if (out.length || !data.bookmark) break;
    bookmark = data.bookmark;
  }
  return out;
}

export async function pinterestAccess(conn: ConnectionRow): Promise<{ token: string; host: string }> {
  if (!conn.secret) throw new ChannelError("This Pinterest connection has no token. Reconnect it.");
  try {
    return await accessFor(conn.secret, (sealed) => updateConnection(conn.id, { secret: sealed }));
  } catch (err) {
    if (err instanceof PinterestError) throw new ChannelError(err.message);
    throw err;
  }
}

// ─── Meta (Facebook Pages, Instagram) ─────────────────────────────────

type MetaPage = {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string; username?: string; profile_picture_url?: string };
  picture?: { data?: { url?: string } };
  fan_count?: number;
};

/** A pasted Meta user token, or the one "Continue with Facebook" just handed over (read from its cookie). */
async function metaUserToken(fields: Record<string, string>): Promise<string> {
  if (fields.oauth === "pending") {
    const p = await readSocialPending("meta");
    if (!p) throw new ChannelError("The Facebook sign-in timed out. Press Continue with Facebook again.");
    return p.token;
  }
  return need(fields, "userToken", "The Meta token");
}

// ─── X ────────────────────────────────────────────────────────────────

type XTokens = { a: string; r: string | null; e: number };
const X_API = "https://api.x.com/2";

async function xToken(body: Record<string, string>): Promise<XTokens> {
  const basic = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64");
  const { data } = await call<{ access_token: string; refresh_token?: string; expires_in?: number }>(`${X_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
    body: new URLSearchParams({ ...body, client_id: env.X_CLIENT_ID ?? "" }),
  });
  return { a: data.access_token, r: data.refresh_token ?? null, e: Date.now() + (data.expires_in ?? 7200) * 1000 };
}

/** The stored X tokens; the 2-hour access token is renewed (and the new pair saved) a few minutes before it lapses. */
async function xAccess(conn: ConnectionRow): Promise<string> {
  if (!conn.secret) throw new ChannelError("This X connection has no token. Reconnect it.");
  let t = JSON.parse(decryptSecret(conn.secret)) as XTokens;
  if (t.e - Date.now() < 5 * 60_000) {
    if (!t.r) throw new ChannelError("The X sign-in expired. Reconnect X.");
    try {
      t = await xToken({ grant_type: "refresh_token", refresh_token: t.r });
    } catch {
      throw new ChannelError("X would not renew the sign-in. Reconnect X.");
    }
    await updateConnection(conn.id, { secret: seal(JSON.stringify(t)) });
  }
  return t.a;
}

async function xMe(token: string): Promise<{ id: string; username: string; name: string; image?: string }> {
  const { data } = await call<{ data: { id: string; username: string; name: string; profile_image_url?: string } }>(
    `${X_API}/users/me?user.fields=profile_image_url`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return { id: data.data.id, username: data.data.username, name: data.data.name, image: data.data.profile_image_url?.replace("_normal", "_400x400") };
}

// ─── LinkedIn ─────────────────────────────────────────────────────────

const LI_HEADERS = (token: string) => ({ Authorization: `Bearer ${token}`, "LinkedIn-Version": "202611", "X-Restli-Protocol-Version": "2.0.0" });

/** Who a LinkedIn sign-in can post as: the member, plus Company Pages they admin when the app has the organization scopes. */
async function linkedinAuthors(token: string, scopes: string[]): Promise<{ id: string; label: string; hint: string; person: string | null; image?: string }[]> {
  const me = scopes.includes("openid")
    ? (await call<{ sub: string; name?: string; picture?: string }>("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${token}` } })).data
    : null;
  const out: { id: string; label: string; hint: string; person: string | null; image?: string }[] = [];
  if (scopes.includes("r_organization_admin")) {
    const { data } = await call<{ elements?: { organization?: string }[] }>(
      "https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=50",
      { headers: LI_HEADERS(token) },
    );
    for (const el of data.elements ?? []) {
      const urn = el.organization;
      if (!urn) continue;
      const id = urn.split(":").pop()!;
      const name = await call<{ localizedName?: string }>(`https://api.linkedin.com/rest/organizations/${id}`, { headers: LI_HEADERS(token) })
        .then((r) => r.data.localizedName ?? `Company page ${id}`)
        .catch(() => `Company page ${id}`);
      out.push({ id: urn, label: name, hint: "Company page", person: me?.name ?? null });
    }
  }
  if (me && scopes.includes("w_member_social")) out.push({ id: `urn:li:person:${me.sub}`, label: me.name ?? "LinkedIn profile", hint: "Your profile", person: me.name ?? null, image: me.picture });
  return out;
}

async function metaPages(userToken: string): Promise<MetaPage[]> {
  const q = new URLSearchParams({
    fields: "id,name,access_token,fan_count,picture.type(large){url},instagram_business_account{id,username,profile_picture_url}",
    limit: "100",
    access_token: userToken,
  });
  const { data } = await call<{ data: MetaPage[] }>(`${GRAPH}/me/accounts?${q}`);
  return data.data ?? [];
}

// ─── Step 1: what can this token reach? ───────────────────────────────

/**
 * For providers where you pick an account (Pages, boards, tracked sites),
 * the list to pick from. For the rest, null: the account is checked on save.
 */
export async function listAccounts(
  userId: string,
  provider: ProviderId,
  fields: Record<string, string>,
): Promise<AccountOption[] | null> {
  switch (provider) {
    case "facebook": {
      const pages = await metaPages(await metaUserToken(fields));
      if (!pages.length) throw new ChannelError("This token manages no Facebook Pages. Check pages_show_list and that you are a Page admin.");
      return pages.map((p) => ({ id: p.id, label: p.name, hint: p.fan_count != null ? `${p.fan_count.toLocaleString("en-US")} followers` : "Facebook Page", image: p.picture?.data?.url }));
    }
    case "instagram": {
      const pages = (await metaPages(await metaUserToken(fields))).filter((p) => p.instagram_business_account);
      if (!pages.length) throw new ChannelError("None of your Pages has an Instagram business account linked.");
      return pages.map((p) => ({
        id: p.instagram_business_account!.id,
        label: `@${p.instagram_business_account!.username ?? p.instagram_business_account!.id}`,
        hint: `via ${p.name}`,
        image: p.instagram_business_account!.profile_picture_url ?? p.picture?.data?.url,
      }));
    }
    case "x": {
      const p = await readSocialPending("x");
      if (!p) throw new ChannelError("The X sign-in timed out. Press Continue with X again.");
      const me = await xMe(p.token);
      return [{ id: me.id, label: me.name, hint: `@${me.username}`, image: me.image }];
    }
    case "linkedin": {
      if (fields.oauth !== "pending") return null;
      const p = await readSocialPending("linkedin");
      if (!p) throw new ChannelError("The LinkedIn sign-in timed out. Press Continue with LinkedIn again.");
      return (await linkedinAuthors(p.token, p.scopes)).map((a) => ({ id: a.id, label: a.label, hint: a.hint, image: a.image }));
    }
    case "pinterest": {
      const a = await pinterestAuth(fields);
      let boards = await pinterestBoards(a);
      if (!boards.length) {
        if (!a.tokens) throw new ChannelError("This account has no boards yet. Create one on Pinterest first.");
        // Signed in through Pinterest and nothing to pick (a fresh account, or an empty Sandbox): make one board to pin to.
        const { data } = await call<PinBoard>(`${a.host}/v5/boards`, {
          method: "POST",
          headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: "WebDevArif CRM", description: "Pins scheduled from the WebDevArif CRM.", privacy: "PUBLIC" }),
        });
        boards = [data];
      }
      return boards.map((b) => ({ id: b.id, label: b.name, hint: b.privacy?.toLowerCase() }));
    }
    case "google": {
      const grant = await readGooglePending();
      if (!grant) throw new ChannelError("The Google sign-in timed out. Press Continue with Google again.");
      try {
        const token = await accessTokenFor(grant);
        const [ga4, gsc] = await Promise.all([
          grant.scopes.includes("analytics.readonly") ? listGa4Properties(token) : [],
          grant.scopes.includes("webmasters.readonly") ? listSearchConsoleSites(token).catch(() => []) : [],
        ]);
        if (!ga4.length && !gsc.length) throw new ChannelError("This Google account has no Analytics properties or Search Console sites.");
        return [
          ...ga4.map((o) => ({ id: `ga4:${o.id}`, label: o.label, hint: `GA4 · ${o.hint ?? ""}`.trim() })),
          ...gsc.map((o) => ({ id: `gsc:${o.id}`, label: o.label, hint: `Search Console · ${o.hint ?? ""}`.trim() })),
        ];
      } catch (err) {
        if (err instanceof GoogleError) throw new ChannelError(err.message);
        throw err;
      }
    }
    case "website": {
      // An empty list is fine: the connect dialog offers "Add a new website".
      const projects = await listTrackedProjects(userId);
      return projects.map((p) => ({ id: p.id, label: p.name, hint: p.domain ?? undefined }));
    }
    case "shopify_app": {
      const apps = await listShopifyPartnerApps(userId);
      if (!apps.length) throw new ChannelError("No Shopify apps yet. Add one with your Partner API credentials first.");
      return apps.map((a) => ({ id: a.appGid, label: a.appName, hint: a.lastSyncedAt ? "synced" : "not synced yet" }));
    }
    case "composio": {
      const accounts = await composioCall(() => listGmailAccounts(composioKey(fields)));
      return accounts.map((a) => ({ id: a.id, label: a.email, hint: a.alias ?? undefined }));
    }
    default:
      return null;
  }
}

/** One-click Gmail: Composio's hosted Google sign-in, back to our close-the-popup page. */
export async function composioGmailLink(): Promise<{ url: string }> {
  const key = composioKey({});
  const back = `${await publicOrigin()}/api/connect/composio/callback`;
  return composioCall(() => createGmailConnectLink(key, back));
}

/** A key pasted in the form, else the server's COMPOSIO_API_KEY. */
export function composioKey(fields: Record<string, string>): string {
  const k = (fields.apiKey ?? "").trim() || env.COMPOSIO_API_KEY;
  if (!k) throw new ChannelError("Composio is not set up on this server (COMPOSIO_API_KEY).");
  return k;
}

async function composioCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ComposioError) throw new ChannelError(err.message);
    throw err;
  }
}

// ─── Step 2: check it and build the row ───────────────────────────────

export async function verifyAccount(
  userId: string,
  provider: ProviderId,
  fields: Record<string, string>,
  selectedId: string | null,
): Promise<Verified> {
  switch (provider) {
    case "facebook": {
      const page = (await metaPages(await metaUserToken(fields))).find((p) => p.id === selectedId);
      if (!page) throw new ChannelError("Pick one of your Pages.");
      const { data } = await call<{ name: string; followers_count?: number }>(
        `${GRAPH}/${page.id}?fields=name,followers_count&access_token=${encodeURIComponent(page.access_token)}`,
      );
      const oauth = fields.oauth === "pending";
      if (oauth) await clearSocialPending("meta");
      return { externalId: page.id, label: data.name, secret: seal(page.access_token), config: { followers: data.followers_count ?? null, oauth } };
    }
    case "instagram": {
      const page = (await metaPages(await metaUserToken(fields))).find(
        (p) => p.instagram_business_account?.id === selectedId,
      );
      if (!page) throw new ChannelError("Pick one of your Instagram accounts.");
      if (fields.oauth === "pending") await clearSocialPending("meta");
      const ig = page.instagram_business_account!;
      return { externalId: ig.id, label: `@${ig.username ?? ig.id}`, secret: seal(page.access_token), config: { pageId: page.id, pageName: page.name } };
    }
    case "linkedin": {
      if (fields.oauth === "pending") {
        const p = await readSocialPending("linkedin");
        if (!p) throw new ChannelError("The LinkedIn sign-in timed out. Press Continue with LinkedIn again.");
        const a = (await linkedinAuthors(p.token, p.scopes)).find((x) => x.id === selectedId);
        if (!a) throw new ChannelError("Pick who to post as.");
        await clearSocialPending("linkedin");
        return {
          externalId: a.id,
          label: a.label,
          secret: seal(p.token),
          config: { author: a.id, person: a.person, oauth: true, expiresAt: p.expiresAt ? new Date(p.expiresAt).toISOString() : null },
        };
      }
      const token = need(fields, "token", "The access token");
      const { data } = await call<{ sub: string; name?: string }>("https://api.linkedin.com/v2/userinfo", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const org = (fields.organization ?? "").trim().replace(/\D/g, "");
      const author = org ? `urn:li:organization:${org}` : `urn:li:person:${data.sub}`;
      return {
        externalId: author,
        label: org ? `Company page ${org}` : (data.name ?? "LinkedIn profile"),
        secret: seal(token),
        config: { author, person: data.name ?? null },
      };
    }
    case "youtube": {
      const channel = need(fields, "channel", "The channel");
      const apiKey = need(fields, "apiKey", "The API key");
      try {
        const ch = await resolveChannel(apiKey, channel);
        return {
          externalId: ch.channelId,
          label: ch.title,
          secret: seal(apiKey),
          config: { handle: ch.handle, subscribers: ch.subscribers, videos: ch.videos, views: ch.views },
        };
      } catch (err) {
        if (err instanceof YoutubeError) throw new ChannelError(err.message);
        throw err;
      }
    }
    case "pinterest": {
      const a = await pinterestAuth(fields);
      const boards = (await listAccounts(userId, "pinterest", fields)) ?? [];
      const board = boards.find((b) => b.id === selectedId);
      if (!board) throw new ChannelError("Pick a board.");
      const username =
        a.tokens?.username ??
        (await call<{ username: string }>(`${a.host}/v5/user_account`, { headers: { Authorization: `Bearer ${a.token}` } })).data.username;
      const sandbox = a.tokens?.env === "sandbox";
      if (a.tokens) {
        if (!isEncryptionConfigured()) throw new ChannelError("This server has no SHOPIFY_ENCRYPTION_KEY, so tokens cannot be stored safely. Set it first.");
        await clearPending();
      }
      return {
        externalId: board.id,
        label: `${board.label} · @${username}${sandbox ? " (sandbox)" : ""}`,
        secret: a.tokens ? sealTokens(a.tokens) : seal(a.token),
        config: { board: board.label, username, env: a.tokens?.env ?? "production", oauth: Boolean(a.tokens) },
      };
    }
    case "google": {
      const grant = await readGooglePending();
      if (!grant) throw new ChannelError("The Google sign-in timed out. Press Continue with Google again.");
      if (!isEncryptionConfigured()) throw new ChannelError("This server has no SHOPIFY_ENCRYPTION_KEY, so tokens cannot be stored safely.");
      const picks = String(selectedId ?? "").split("|").filter(Boolean);
      const ga4 = picks.find((p) => p.startsWith("ga4:"))?.slice(4) ?? null;
      const gsc = picks.find((p) => p.startsWith("gsc:"))?.slice(4) ?? null;
      if (!ga4 && !gsc) throw new ChannelError("Pick a Google Analytics property, a Search Console site, or both.");
      const options = (await listAccounts(userId, "google", fields)) ?? [];
      const name = (k: string, id: string | null) => options.find((o) => o.id === `${k}:${id}`)?.label ?? id;
      await clearGooglePending();
      const parts = [ga4 ? `GA4 ${name("ga4", ga4)}` : null, gsc ? `Search Console ${name("gsc", gsc)}` : null].filter(Boolean);
      return { externalId: `${ga4 ?? ""}|${gsc ?? ""}`, label: parts.join(" + "), secret: sealGrant(grant), config: { ga4, gsc, email: grant.email } };
    }
    case "x": {
      const p = await readSocialPending("x");
      if (!p) throw new ChannelError("The X sign-in timed out. Press Continue with X again.");
      const me = await xMe(p.token);
      if (selectedId && selectedId !== me.id) throw new ChannelError("Sign in again.");
      await clearSocialPending("x");
      const tokens: XTokens = { a: p.token, r: p.refresh ?? null, e: p.expiresAt ?? Date.now() + 7_200_000 };
      return { externalId: me.id, label: `@${me.username}`, secret: seal(JSON.stringify(tokens)), config: { name: me.name, username: me.username, image: me.image ?? null, oauth: true } };
    }
    case "tiktok": {
      const handle = `@${need(fields, "handle", "Your handle").replace(/^@/, "")}`;
      if (!/^@[A-Za-z0-9_.]{1,30}$/.test(handle)) throw new ChannelError("That does not look like a handle.");
      return { externalId: handle.toLowerCase(), label: handle, secret: null, config: {} };
    }
    case "smtp": {
      let cfg;
      try {
        cfg = smtpConfigFrom(fields);
        await verifySmtp(cfg, need(fields, "password", "The app password"));
      } catch (err) {
        if (err instanceof SmtpError) throw new ChannelError(err.message);
        throw err;
      }
      return {
        externalId: cfg.email,
        label: cfg.email,
        secret: seal(need(fields, "password", "The app password").replace(/\s+/g, "")),
        config: { ...cfg, dailyCap: 5, auto: "off" },
      };
    }
    case "composio": {
      const pasted = (fields.apiKey ?? "").trim();
      const pick = (await composioCall(() => listGmailAccounts(composioKey(fields)))).find((a) => a.id === selectedId);
      if (!pick) throw new ChannelError("Pick a Gmail account.");
      // With the server's own Composio key nothing secret is stored on the row.
      return { externalId: pick.id, label: pick.email, secret: pasted ? seal(pasted) : null, config: { accountId: pick.id, userId: pick.userId, email: pick.email, dailyCap: 5, auto: "off" } };
    }
    case "website":
    case "shopify_app": {
      const options = (await listAccounts(userId, provider, fields)) ?? [];
      const pick = options.find((o) => o.id === selectedId);
      if (!pick) throw new ChannelError(provider === "website" ? "Pick a website." : "Pick an app.");
      return { externalId: pick.id, label: pick.label, secret: null, config: { hint: pick.hint ?? null } };
    }
  }
}

/** Re-check a saved connection (the "Test" button). */
export async function recheckConnection(conn: ConnectionRow): Promise<{ ok: boolean; message: string }> {
  try {
    const token = conn.secret ? decryptSecret(conn.secret) : null;
    switch (conn.provider) {
      case "facebook":
        await call(`${GRAPH}/${conn.externalId}?fields=name&access_token=${encodeURIComponent(token ?? "")}`);
        break;
      case "instagram":
        await call(`${GRAPH}/${conn.externalId}?fields=username&access_token=${encodeURIComponent(token ?? "")}`);
        break;
      case "linkedin":
        await call("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${token}` } });
        break;
      case "youtube":
        await call(`https://www.googleapis.com/youtube/v3/channels?part=id&id=${conn.externalId}&key=${token}`);
        break;
      case "google": {
        if (!conn.secret) throw new ChannelError("This connection has no Google access. Reconnect it.");
        try {
          await accessTokenFor(openGrant(conn.secret));
        } catch (err) {
          if (err instanceof GoogleError) throw new ChannelError(err.message);
          throw err;
        }
        break;
      }
      case "pinterest": {
        const a = await pinterestAccess(conn);
        await call(`${a.host}/v5/user_account`, { headers: { Authorization: `Bearer ${a.token}` } });
        break;
      }
      case "x":
        await xMe(await xAccess(conn));
        break;
      case "smtp": {
        const c = conn.config as { email: string; fromName: string | null; host: string; port: number };
        try {
          await verifySmtp({ email: c.email, fromName: c.fromName, host: c.host, port: c.port }, token ?? "");
        } catch (err) {
          throw new ChannelError(err instanceof Error ? err.message : "SMTP check failed.");
        }
        break;
      }
      case "composio": {
        const list = await composioCall(() => listGmailAccounts(token ?? composioKey({})));
        if (!list.some((a) => a.id === conn.externalId)) throw new ChannelError("This Gmail account is no longer connected in Composio. Reconnect it there.");
        break;
      }
      default:
        break;
    }
    await updateConnection(conn.id, { status: "connected", lastError: null, lastCheckedAt: new Date() });
    return { ok: true, message: "Connection works." };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Check failed.";
    await updateConnection(conn.id, { status: "error", lastError: message, lastCheckedAt: new Date() });
    return { ok: false, message };
  }
}

// ─── Publishing ───────────────────────────────────────────────────────

type Published = { externalId: string; url: string | null };

async function publishTo(conn: ConnectionRow, payload: Record<string, unknown>): Promise<Published> {
  const token = conn.secret ? decryptSecret(conn.secret) : "";
  const text = composeText(payload);
  const link = typeof payload.link === "string" && payload.link ? payload.link : undefined;
  const imageUrl = typeof payload.imageUrl === "string" && payload.imageUrl ? payload.imageUrl : undefined;
  // An image dropped into the composer lives in private R2: read its bytes here and send them to the network.
  const imageKey = typeof payload.imageKey === "string" && payload.imageKey ? payload.imageKey : undefined;
  const stored = imageKey && ownsPostImageKey(conn.userId, imageKey) ? await getObject(imageKey) : null;
  if (imageKey && !stored) throw new ChannelError("The uploaded image is gone from storage. Upload it again.");

  switch (conn.provider) {
    case "facebook": {
      const body = new URLSearchParams({ access_token: token });
      let endpoint = "feed";
      if (stored) {
        const form = new FormData();
        form.set("access_token", token);
        form.set("caption", [text, link].filter(Boolean).join("\n\n"));
        form.set("source", new Blob([Buffer.from(stored.body)], { type: stored.contentType }), "post-image");
        const { data } = await call<{ id?: string; post_id?: string }>(`${GRAPH}/${conn.externalId}/photos`, { method: "POST", body: form });
        const id = data.post_id ?? data.id ?? "";
        return { externalId: id, url: id ? `https://www.facebook.com/${id}` : null };
      }
      if (imageUrl) {
        endpoint = "photos";
        body.set("url", imageUrl);
        body.set("caption", [text, link].filter(Boolean).join("\n\n"));
      } else {
        body.set("message", text);
        if (link) body.set("link", link);
      }
      const { data } = await call<{ id?: string; post_id?: string }>(`${GRAPH}/${conn.externalId}/${endpoint}`, { method: "POST", body });
      const id = data.post_id ?? data.id ?? "";
      return { externalId: id, url: id ? `https://www.facebook.com/${id}` : null };
    }
    case "instagram": {
      if (!imageUrl) throw new ChannelError("Instagram needs an image URL.");
      const create = new URLSearchParams({ image_url: imageUrl, caption: text, access_token: token });
      const { data: media } = await call<{ id: string }>(`${GRAPH}/${conn.externalId}/media`, { method: "POST", body: create });
      const pub = new URLSearchParams({ creation_id: media.id, access_token: token });
      const { data } = await call<{ id: string }>(`${GRAPH}/${conn.externalId}/media_publish`, { method: "POST", body: pub });
      return { externalId: data.id, url: null };
    }
    case "linkedin": {
      const author = String((conn.config as { author?: string }).author ?? conn.externalId);
      // A dropped image: ask LinkedIn for an upload slot, send the bytes, then attach the image urn to the post.
      let media: { id: string } | null = null;
      if (stored) {
        const li = { Authorization: `Bearer ${token}`, "LinkedIn-Version": "202611", "X-Restli-Protocol-Version": "2.0.0" };
        const { data: slot } = await call<{ value: { uploadUrl: string; image: string } }>("https://api.linkedin.com/rest/images?action=initializeUpload", {
          method: "POST",
          headers: { ...li, "Content-Type": "application/json" },
          body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
        });
        await call(slot.value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": stored.contentType }, body: new Blob([Buffer.from(stored.body)], { type: stored.contentType }) });
        media = { id: slot.value.image };
      }
      const { headers } = await call<unknown>("https://api.linkedin.com/rest/posts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "LinkedIn-Version": "202611",
          "X-Restli-Protocol-Version": "2.0.0",
        },
        body: JSON.stringify({
          author,
          commentary: [text, link].filter(Boolean).join("\n\n"),
          ...(media ? { content: { media: { id: media.id, altText: text.slice(0, 120) } } } : {}),
          visibility: "PUBLIC",
          distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
        }),
      });
      const id = headers.get("x-restli-id") ?? "";
      return { externalId: id, url: id ? `https://www.linkedin.com/feed/update/${id}` : null };
    }
    case "x": {
      const at = await xAccess(conn);
      let mediaId: string | null = null;
      let pic: { body: Uint8Array | Buffer; contentType: string } | null = stored;
      if (!pic && imageUrl) {
        const r = await fetch(imageUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
        const ct = r?.headers.get("content-type")?.split(";")[0] ?? "";
        if (!r?.ok || !/^image\/(png|jpeg|webp)$/.test(ct)) throw new ChannelError("The image link did not give a PNG, JPG or WebP picture.");
        pic = { body: new Uint8Array(await r.arrayBuffer()), contentType: ct };
      }
      if (pic) {
        const form = new FormData();
        form.set("media", new Blob([Buffer.from(pic.body)], { type: pic.contentType }), "post-image");
        form.set("media_category", "tweet_image");
        const { data } = await call<{ data?: { id?: string } }>(`${X_API}/media/upload`, { method: "POST", headers: { Authorization: `Bearer ${at}` }, body: form });
        mediaId = data.data?.id ?? null;
        if (!mediaId) throw new ChannelError("X did not accept the image.");
      }
      const { data } = await call<{ data?: { id?: string } }>(`${X_API}/tweets`, {
        method: "POST",
        headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: [text, link].filter(Boolean).join("\n\n"), ...(mediaId ? { media: { media_ids: [mediaId] } } : {}) }),
      });
      const id = data.data?.id ?? "";
      const user = String((conn.config as { username?: string }).username ?? "i");
      return { externalId: id, url: id ? `https://x.com/${user}/status/${id}` : null };
    }
    case "pinterest": {
      if (!imageUrl && !stored) throw new ChannelError("A pin needs an image.");
      const via = composioOf(conn);
      if (via) {
        // Composio's Pinterest app posts publicly while ours is on Trial.
        const cfg = conn.config as { engines?: Record<string, { boardId?: string | null }>; engine?: { boardId?: string | null } };
        const cat = (payload.engine as { category?: string } | undefined)?.category ?? "palette";
        const engineBoard = (cfg.engines ?? (cfg.engine ? { palette: cfg.engine } : {}))[cat]?.boardId;
        const picked = typeof payload.boardId === "string" && payload.boardId && (via.boards ?? []).some((b) => b.id === payload.boardId) ? payload.boardId : null;
        const boardId = payload.engine ? (engineBoard ?? picked ?? via.boardId) : (picked ?? via.boardId);
        if (!boardId) throw new ChannelError("No board picked for this Pinterest account. Run pinterest_use_composio again.");
        try {
          const r = await composioCreatePin(via, {
            boardId,
            title: typeof payload.title === "string" ? payload.title : undefined,
            description: text,
            link: link || undefined,
            altText: typeof payload.altText === "string" ? payload.altText : undefined,
            image: stored ? { contentType: stored.contentType, base64: Buffer.from(stored.body).toString("base64") } : { url: imageUrl ?? "" },
            aiModified: !!payload.engine,
          });
          return { externalId: r.id, url: r.url };
        } catch (err) {
          if (err instanceof ComposioError) throw new ChannelError(`Pinterest via Composio: ${err.message}`);
          throw err;
        }
      }
      const a = await pinterestAccess(conn);
      const { data } = await call<{ id: string }>(`${a.host}/v5/pins`, {
        method: "POST",
        headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          // the pin engine posts to its own board; everything else to the connected board
          board_id: typeof payload.boardId === "string" && payload.boardId ? payload.boardId : conn.externalId,
          title: typeof payload.title === "string" ? payload.title.slice(0, 100) : undefined,
          description: text.slice(0, 500),
          link,
          ...(typeof payload.altText === "string" && payload.altText ? { alt_text: payload.altText.slice(0, 500) } : {}),
          media_source: stored
            ? { source_type: "image_base64", content_type: stored.contentType, data: Buffer.from(stored.body).toString("base64") }
            : { source_type: "image_url", url: imageUrl },
        }),
      });
      return { externalId: data.id, url: `https://www.pinterest.com/pin/${data.id}/` };
    }
    default:
      throw new ChannelError(`${providerOf(conn.provider)?.name ?? conn.provider} posts are reminders; post it yourself and mark it posted.`);
  }
}

/** Publish one claimed post and record the outcome on the item and in the diary. */
export async function publishItem(item: WorkItemRow): Promise<{ ok: boolean; message: string }> {
  const conn = item.connectionId ? await findConnection(item.userId, item.connectionId) : null;
  if (!conn) {
    await updateWorkItem(item.userId, item.id, { publishStatus: "failed", publishError: "Its connection was removed." });
    return { ok: false, message: "Its connection was removed." };
  }
  try {
    const out = await publishTo(conn, item.payload ?? {});
    await updateWorkItem(item.userId, item.id, {
      publishStatus: "published",
      publishedAt: new Date(),
      publishError: null,
      externalId: out.externalId,
      externalUrl: out.url ?? item.externalUrl,
      status: "done",
      completedAt: new Date(),
    });
    await logActivity({
      userId: item.userId,
      workspaceId: item.workspaceId,
      itemId: item.id,
      kind: "post_published",
      summary: `Posted on ${conn.label}: ${item.title}`,
      detail: { provider: conn.provider, url: out.url },
      source: "system",
    });
    return { ok: true, message: `Posted on ${conn.label}.` };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Publishing failed.";
    await updateWorkItem(item.userId, item.id, { publishStatus: "failed", publishError: message });
    await logActivity({
      userId: item.userId,
      workspaceId: item.workspaceId,
      itemId: item.id,
      kind: "post_failed",
      summary: `Post failed on ${conn.label}: ${item.title}`,
      detail: { provider: conn.provider, error: message },
      source: "system",
    });
    return { ok: false, message };
  }
}

/** The cron entry: publish everything that is due. */
export async function publishDuePosts(): Promise<{ claimed: number; published: number; failed: number }> {
  const due = await claimDuePosts(10);
  let published = 0;
  let failed = 0;
  for (const item of due) {
    const r = await publishItem(item);
    if (r.ok) published++;
    else failed++;
  }
  return { claimed: due.length, published, failed };
}

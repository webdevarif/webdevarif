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

import { composeText, providerOf, type ProviderId } from "./channels";

/**
 * Talking to the networks: check a token, list the accounts it can post
 * to, and publish a post. Every call has a timeout and turns the network's
 * error into one readable sentence. Tokens are decrypted only inside this
 * file and never returned to the browser.
 */

const GRAPH = "https://graph.facebook.com/v21.0";
const TIMEOUT_MS = 15_000;

export type AccountOption = { id: string; label: string; hint?: string };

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

// ─── Meta (Facebook Pages, Instagram) ─────────────────────────────────

type MetaPage = {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string; username?: string };
};

async function metaPages(userToken: string): Promise<MetaPage[]> {
  const q = new URLSearchParams({
    fields: "id,name,access_token,instagram_business_account{id,username}",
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
      const pages = await metaPages(need(fields, "userToken", "The Meta token"));
      if (!pages.length) throw new ChannelError("This token manages no Facebook Pages. Check pages_show_list and that you are a Page admin.");
      return pages.map((p) => ({ id: p.id, label: p.name, hint: `Page ${p.id}` }));
    }
    case "instagram": {
      const pages = (await metaPages(need(fields, "userToken", "The Meta token"))).filter((p) => p.instagram_business_account);
      if (!pages.length) throw new ChannelError("None of your Pages has an Instagram business account linked.");
      return pages.map((p) => ({
        id: p.instagram_business_account!.id,
        label: `@${p.instagram_business_account!.username ?? p.instagram_business_account!.id}`,
        hint: `via ${p.name}`,
      }));
    }
    case "pinterest": {
      const token = need(fields, "token", "The access token");
      const { data } = await call<{ items: { id: string; name: string; privacy?: string }[] }>(
        "https://api.pinterest.com/v5/boards?page_size=100",
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!data.items?.length) throw new ChannelError("This account has no boards yet. Create one on Pinterest first.");
      return data.items.map((b) => ({ id: b.id, label: b.name, hint: b.privacy?.toLowerCase() }));
    }
    case "website": {
      const projects = await listTrackedProjects(userId);
      if (!projects.length) throw new ChannelError("No tracked websites yet. Add one under Site analytics first.");
      return projects.map((p) => ({ id: p.id, label: p.name, hint: p.domain ?? undefined }));
    }
    case "shopify_app": {
      const apps = await listShopifyPartnerApps(userId);
      if (!apps.length) throw new ChannelError("No Shopify apps yet. Add one with your Partner API credentials first.");
      return apps.map((a) => ({ id: a.appGid, label: a.appName, hint: a.lastSyncedAt ? "synced" : "not synced yet" }));
    }
    default:
      return null;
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
      const page = (await metaPages(need(fields, "userToken", "The Meta token"))).find((p) => p.id === selectedId);
      if (!page) throw new ChannelError("Pick one of your Pages.");
      const { data } = await call<{ name: string; followers_count?: number }>(
        `${GRAPH}/${page.id}?fields=name,followers_count&access_token=${encodeURIComponent(page.access_token)}`,
      );
      return { externalId: page.id, label: data.name, secret: seal(page.access_token), config: { followers: data.followers_count ?? null } };
    }
    case "instagram": {
      const page = (await metaPages(need(fields, "userToken", "The Meta token"))).find(
        (p) => p.instagram_business_account?.id === selectedId,
      );
      if (!page) throw new ChannelError("Pick one of your Instagram accounts.");
      const ig = page.instagram_business_account!;
      return { externalId: ig.id, label: `@${ig.username ?? ig.id}`, secret: seal(page.access_token), config: { pageId: page.id, pageName: page.name } };
    }
    case "linkedin": {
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
      const channelId = need(fields, "channelId", "The channel id");
      const apiKey = need(fields, "apiKey", "The API key");
      const q = new URLSearchParams({ part: "snippet,statistics", id: channelId, key: apiKey });
      const { data } = await call<{
        items?: { id: string; snippet: { title: string; customUrl?: string }; statistics: { subscriberCount?: string; videoCount?: string } }[];
      }>(`https://www.googleapis.com/youtube/v3/channels?${q}`);
      const ch = data.items?.[0];
      if (!ch) throw new ChannelError("No channel with that id. It starts with UC and is 24 characters.");
      return {
        externalId: ch.id,
        label: ch.snippet.title,
        secret: seal(apiKey),
        config: {
          handle: ch.snippet.customUrl ?? null,
          subscribers: Number(ch.statistics.subscriberCount ?? 0),
          videos: Number(ch.statistics.videoCount ?? 0),
        },
      };
    }
    case "pinterest": {
      const token = need(fields, "token", "The access token");
      const boards = (await listAccounts(userId, "pinterest", fields)) ?? [];
      const board = boards.find((b) => b.id === selectedId);
      if (!board) throw new ChannelError("Pick a board.");
      const { data } = await call<{ username: string }>("https://api.pinterest.com/v5/user_account", {
        headers: { Authorization: `Bearer ${token}` },
      });
      return { externalId: board.id, label: `${board.label} · @${data.username}`, secret: seal(token), config: { board: board.label, username: data.username } };
    }
    case "x":
    case "tiktok": {
      const handle = `@${need(fields, "handle", "Your handle").replace(/^@/, "")}`;
      if (!/^@[A-Za-z0-9_.]{1,30}$/.test(handle)) throw new ChannelError("That does not look like a handle.");
      return { externalId: handle.toLowerCase(), label: handle, secret: null, config: {} };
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
      case "pinterest":
        await call("https://api.pinterest.com/v5/user_account", { headers: { Authorization: `Bearer ${token}` } });
        break;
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

  switch (conn.provider) {
    case "facebook": {
      const body = new URLSearchParams({ access_token: token });
      let endpoint = "feed";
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
      const { headers } = await call<unknown>("https://api.linkedin.com/rest/posts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "LinkedIn-Version": "202411",
          "X-Restli-Protocol-Version": "2.0.0",
        },
        body: JSON.stringify({
          author,
          commentary: [text, link].filter(Boolean).join("\n\n"),
          visibility: "PUBLIC",
          distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
        }),
      });
      const id = headers.get("x-restli-id") ?? "";
      return { externalId: id, url: id ? `https://www.linkedin.com/feed/update/${id}` : null };
    }
    case "pinterest": {
      if (!imageUrl) throw new ChannelError("A pin needs an image URL.");
      const { data } = await call<{ id: string }>("https://api.pinterest.com/v5/pins", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          board_id: conn.externalId,
          title: typeof payload.title === "string" ? payload.title.slice(0, 100) : undefined,
          description: text.slice(0, 500),
          link,
          media_source: { source_type: "image_url", url: imageUrl },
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

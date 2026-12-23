import "server-only";

/**
 * Composio over REST (no SDK): list the Gmail accounts connected in a
 * Composio project and run Gmail tools on one of them.
 *
 * Two kinds of key work:
 *   ak_…  a project API key → header x-api-key
 *   uak_… a user key (the one the Composio CLI and MCP use) → header
 *         x-user-api-key plus the org and the user's "consumer" project,
 *         which are looked up once per call chain.
 */

const BASE = "https://backend.composio.dev/api/v3.1";
const TIMEOUT_MS = 60_000;

export class ComposioError extends Error {}

export type GmailAccount = { id: string; email: string; alias: string | null; userId: string; status: string };

type Headers = Record<string, string>;

async function req<T>(path: string, headers: Headers, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    throw new ComposioError(err instanceof Error && err.name === "TimeoutError" ? "Composio did not answer in time." : "Could not reach Composio.");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } } | null)?.error?.message ?? (typeof data === "string" ? data.slice(0, 200) : "");
    if (res.status === 401 || res.status === 403) throw new ComposioError("Composio refused the API key. Copy a fresh one from Composio → Settings → API keys.");
    throw new ComposioError(`${msg || "Composio error"} (HTTP ${res.status})`);
  }
  return data as T;
}

/** Headers for a key, resolving the org and consumer project for user keys. */
export async function composioHeaders(apiKey: string): Promise<Headers> {
  return (await composioContext(apiKey)).headers;
}

/** Headers plus the user id new connections belong to (the consumer user for uak_ keys). */
async function composioContext(apiKey: string): Promise<{ headers: Headers; userId: string }> {
  const key = apiKey.trim();
  if (!key.startsWith("uak_")) return { headers: { "x-api-key": key }, userId: "webdevarif-crm" };
  const h: Headers = { "x-user-api-key": key };
  const info = await req<{ project?: { org?: { id?: string } } }>("/auth/session/info", h);
  const org = info.project?.org?.id;
  if (!org) throw new ComposioError("Composio did not say which organisation this key belongs to.");
  h["x-org-id"] = org;
  const p = await req<{ project_nano_id?: string; consumer_user_id?: string }>("/org/consumer/project/resolve", h, {});
  if (p.project_nano_id) h["x-project-id"] = p.project_nano_id;
  return { headers: h, userId: p.consumer_user_id ?? "webdevarif-crm" };
}

/**
 * A Composio-hosted page where the owner signs in to Google and allows
 * Gmail; Composio then sends the browser to callbackUrl. Uses the project's
 * Composio-managed Gmail auth config (no Google app of our own).
 */
export async function createGmailConnectLink(apiKey: string, callbackUrl: string): Promise<{ url: string }> {
  const { headers, userId } = await composioContext(apiKey);
  const configs = await req<{ items?: { id: string; status?: string; is_composio_managed?: boolean }[] }>("/auth_configs?toolkit_slug=gmail&limit=20", headers);
  const usable = (configs.items ?? []).filter((c) => (c.status ?? "ENABLED") === "ENABLED");
  let configId = (usable.find((c) => c.is_composio_managed) ?? usable[0])?.id;
  if (!configId) {
    const made = await req<{ auth_config?: { id?: string } }>("/auth_configs", headers, { toolkit: { slug: "gmail" }, auth_config: { type: "use_composio_managed_auth" } });
    configId = made.auth_config?.id;
  }
  if (!configId) throw new ComposioError("Composio has no Gmail sign-in set up for this project.");
  const r = await req<{ redirect_url?: string }>("/connected_accounts/link", headers, { auth_config_id: configId, user_id: userId, callback_url: callbackUrl, allow_multiple: true });
  if (!r.redirect_url) throw new ComposioError("Composio did not return a sign-in link.");
  return { url: r.redirect_url };
}

/** Active Gmail accounts connected in Composio for this key. */
export async function listGmailAccounts(apiKey: string): Promise<GmailAccount[]> {
  const h = await composioHeaders(apiKey);
  const r = await req<{ items?: { id: string; alias?: string | null; user_id?: string; status?: string; data?: { displayName?: string; email?: string } }[] }>(
    "/connected_accounts?toolkit_slugs=gmail&limit=50",
    h,
  );
  return (r.items ?? [])
    .filter((i) => i.status === "ACTIVE")
    .map((i) => ({ id: i.id, email: i.data?.displayName ?? i.data?.email ?? i.alias ?? i.id, alias: i.alias ?? null, userId: i.user_id ?? "default", status: i.status ?? "" }));
}

/** Runs one Composio tool on a connected account. Returns its `data`. */
export async function runTool<T>(apiKey: string, account: { id: string; userId: string }, slug: string, args: Record<string, unknown>): Promise<T> {
  const h = await composioHeaders(apiKey);
  const r = await req<{ successful?: boolean; data?: T; error?: string | null }>(`/tools/execute/${slug}`, h, {
    connected_account_id: account.id,
    user_id: account.userId,
    arguments: args,
  });
  if (!r.successful) throw new ComposioError(r.error ? String(r.error).slice(0, 300) : `${slug} failed.`);
  return r.data as T;
}

export type GmailMessage = { messageId: string; threadId: string; sender: string; to: string; subject: string; messageText: string; messageTimestamp: string; labelIds?: string[]; preview?: { body?: string } | string };

/** The message text; without verbose Composio leaves messageText empty and only fills a short preview. */
export const textOf = (m: GmailMessage): string => m.messageText || (typeof m.preview === "object" ? (m.preview?.body ?? "") : (m.preview ?? ""));

/** Gmail search (Gmail query syntax), newest first. */
export async function fetchGmail(apiKey: string, account: { id: string; userId: string }, query: string, max = 50): Promise<GmailMessage[]> {
  const d = await runTool<{ messages?: GmailMessage[] }>(apiKey, account, "GMAIL_FETCH_EMAILS", { query, max_results: max, verbose: true, include_payload: false });
  return d.messages ?? [];
}

type GmailSent = { id?: string; threadId?: string; labelIds?: string[]; response_data?: { id?: string; threadId?: string; labelIds?: string[] } };
const sentOf = (d: GmailSent | null | undefined) => {
  const r = d?.response_data ?? d ?? {};
  return { id: r.id ?? null, threadId: r.threadId ?? null, labelIds: r.labelIds ?? [] };
};

export async function sendGmail(apiKey: string, account: { id: string; userId: string }, m: { to: string; subject: string; html: string }): Promise<{ id: string | null; threadId: string | null; labelIds: string[] }> {
  const d = await runTool<GmailSent>(apiKey, account, "GMAIL_SEND_EMAIL", { recipient_email: m.to, subject: m.subject, body: m.html, is_html: true });
  return sentOf(d);
}

/** A reply inside an existing thread (plain text), for follow-ups. */
export async function replyGmail(apiKey: string, account: { id: string; userId: string }, m: { to: string; threadId: string; text: string }): Promise<{ id: string | null; threadId: string | null; labelIds: string[] }> {
  const d = await runTool<GmailSent>(apiKey, account, "GMAIL_REPLY_TO_THREAD", { thread_id: m.threadId, recipient_email: m.to, message_body: m.text, is_html: false });
  return sentOf(d);
}

/** "Name <a@b.com>" → "a@b.com", lower case. */
export function addressOf(header: string): string {
  const m = header.match(/<([^>]+)>/);
  return (m ? m[1]! : header).trim().toLowerCase();
}

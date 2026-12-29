import "server-only";

import { updateConnection, type ConnectionRow } from "@kit/database";
import { env } from "@kit/shared/env";

import { ComposioError, composioHeaders, runTool } from "@/lib/outreach/composio";

/**
 * Pinterest through Composio. Our own Pinterest app is stuck on Trial
 * (pins visible only to the owner), while Composio's managed Pinterest app
 * posts publicly. A Pinterest connection with `config.composio` set sends
 * its pins, boards and profile reads through the owner's Composio account
 * instead of our token.
 */

export type ComposioPin = { accountId: string; userId: string; username: string; boardId?: string | null; boards?: { id: string; name: string }[] };

export const composioOf = (conn: ConnectionRow): ComposioPin | null => {
  const c = (conn.config as { composio?: ComposioPin }).composio;
  return c?.accountId && c.userId ? c : null;
};

function key(): string {
  if (!env.COMPOSIO_API_KEY) throw new ComposioError("COMPOSIO_API_KEY is not set on this server.");
  return env.COMPOSIO_API_KEY;
}

/** Composio wraps some answers in `response_data`. */
const unwrap = <T,>(d: unknown): T => ((d && typeof d === "object" && "response_data" in d ? (d as { response_data: unknown }).response_data : d) as T);

export type ComposioProfile = { username: string; follower_count?: number; following_count?: number; monthly_views?: number; pin_count?: number; board_count?: number; profile_image?: string; website_url?: string };

export async function composioProfile(c: { accountId: string; userId: string }): Promise<ComposioProfile> {
  return unwrap<ComposioProfile>(await runTool(key(), { id: c.accountId, userId: c.userId }, "PINTEREST_GET_PROFILE", {}));
}

/** Every active Pinterest account in the owner's Composio project, with its username. */
export async function listComposioPinterest(): Promise<{ accountId: string; userId: string; username: string }[]> {
  const h = await composioHeaders(key());
  const res = await fetch("https://backend.composio.dev/api/v3.1/connected_accounts?toolkit_slugs=pinterest&limit=50", { headers: h, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!res.ok) throw new ComposioError(`Composio answered ${res.status}.`);
  const items = ((await res.json()) as { items?: { id: string; user_id?: string; status?: string }[] }).items ?? [];
  const out = [];
  for (const i of items.filter((x) => x.status === "ACTIVE")) {
    const p = await composioProfile({ accountId: i.id, userId: i.user_id ?? "default" }).catch(() => null);
    if (p?.username) out.push({ accountId: i.id, userId: i.user_id ?? "default", username: p.username });
  }
  return out;
}

export async function composioBoards(c: ComposioPin): Promise<{ id: string; name: string }[]> {
  const d = unwrap<{ items?: { id: string; name: string }[] }>(await runTool(key(), { id: c.accountId, userId: c.userId }, "PINTEREST_LIST_BOARDS", { page_size: 250 }));
  return d.items ?? [];
}

export async function composioCreateBoard(c: ComposioPin, name: string, description: string): Promise<string> {
  const d = unwrap<{ id?: string }>(await runTool(key(), { id: c.accountId, userId: c.userId }, "PINTEREST_CREATE_BOARD", { name, description, privacy: "PUBLIC" }));
  if (!d.id) throw new ComposioError("Composio created no board.");
  return d.id;
}

export async function composioCreatePin(
  c: ComposioPin,
  pin: { boardId: string; title?: string; description?: string; link?: string; altText?: string; image: { contentType: string; base64: string } | { url: string }; aiModified?: boolean },
): Promise<{ id: string; url: string }> {
  const d = unwrap<{ id?: string }>(
    await runTool(key(), { id: c.accountId, userId: c.userId }, "PINTEREST_CREATE_PIN", {
      board_id: pin.boardId,
      ...(pin.title ? { title: pin.title.slice(0, 100) } : {}),
      ...(pin.description ? { description: pin.description.slice(0, 800) } : {}),
      ...(pin.link ? { link: pin.link } : {}),
      ...(pin.altText ? { alt_text: pin.altText.slice(0, 500) } : {}),
      media_source: "url" in pin.image ? { source_type: "image_url", url: pin.image.url } : { source_type: "image_base64", content_type: pin.image.contentType, data: pin.image.base64 },
      ...(pin.aiModified ? { ai_disclosure_values: ["AI_MODIFIED"] } : {}),
    }),
  );
  if (!d.id) throw new ComposioError("Pinterest (via Composio) returned no pin id.");
  return { id: d.id, url: `https://www.pinterest.com/pin/${d.id}/` };
}

/**
 * Route a Pinterest connection through the Composio account with this
 * username. Picks the board for ordinary posts by the connection's board
 * name (else the first board), and finds or creates the pin engine's board
 * on the real account.
 */
export async function useComposioFor(conn: ConnectionRow, username: string): Promise<ComposioPin & { boardName: string | null }> {
  const accounts = await listComposioPinterest();
  const a = accounts.find((x) => x.username.toLowerCase() === username.replace(/^@/, "").toLowerCase());
  if (!a) throw new ComposioError(`No active Pinterest account @${username} in Composio. Found: ${accounts.map((x) => "@" + x.username).join(", ") || "none"}.`);
  const boards = await composioBoards({ ...a, boardId: null });
  const want = String((conn.config as { board?: string }).board ?? "").toLowerCase();
  const board = boards.find((b) => b.name.toLowerCase() === want) ?? boards[0] ?? null;
  // Each pin engine category gets its board on the real account: found by name, else created now.
  const raw = conn.config as { engines?: Record<string, { boardName?: string; boardId?: string | null }>; engine?: { boardName?: string; boardId?: string | null } };
  const engines = { ...(raw.engines ?? (raw.engine ? { palette: raw.engine } : {})) };
  for (const [cat, e] of Object.entries(engines)) {
    const name = e.boardName ?? "Website Color Palette Ideas";
    let id = boards.find((b) => b.name.trim().toLowerCase() === name.trim().toLowerCase())?.id;
    if (!id) {
      id = await composioCreateBoard({ ...a }, name, "Website color palettes and font pairings for small business websites, brand kits and Shopify stores.");
      boards.push({ id, name });
    }
    engines[cat] = { ...e, boardId: id };
  }
  const composio: ComposioPin = { ...a, boardId: board?.id ?? null, boards: boards.map((b) => ({ id: b.id, name: b.name })) };
  const rest = Object.fromEntries(Object.entries(conn.config as Record<string, unknown>).filter(([k]) => k !== "engine"));
  await updateConnection(conn.id, {
    config: { ...rest, composio, ...(Object.keys(engines).length ? { engines } : {}) },
    label: `${board?.name ?? "Pinterest"} · @${a.username} (via Composio)`,
  });
  return { ...composio, boardName: board?.name ?? null };
}

/** Re-read the account's boards into the connection (the composer's board picker reads them). */
export async function refreshComposioBoards(conn: ConnectionRow): Promise<{ id: string; name: string }[]> {
  const via = composioOf(conn);
  if (!via) throw new ComposioError("This Pinterest account is not connected through Composio.");
  const boards = (await composioBoards(via)).map((b) => ({ id: b.id, name: b.name }));
  await updateConnection(conn.id, { config: { ...(conn.config as object), composio: { ...via, boards } } });
  (conn as { config: unknown }).config = { ...(conn.config as object), composio: { ...via, boards } };
  return boards;
}

/** A new category board on the account (or the existing one with that name). */
export async function addComposioBoard(conn: ConnectionRow, name: string, description: string): Promise<{ id: string; name: string; created: boolean }> {
  const boards = await refreshComposioBoards(conn);
  const hit = boards.find((b) => b.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (hit) return { ...hit, created: false };
  const id = await composioCreateBoard(composioOf(conn)!, name, description);
  await refreshComposioBoards(conn);
  return { id, name, created: true };
}

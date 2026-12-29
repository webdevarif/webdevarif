import "server-only";

import { listConnections, listWorkItems, updateConnection, type ConnectionRow, type WorkItemRow, type WorkspaceRow } from "@kit/database";

import { accessFor, PinterestError } from "./pinterest";
import { composioOf, composioProfile } from "./pinterest-composio";

/**
 * A Pinterest workspace at a glance: the account (followers, monthly views,
 * pins) from the API, and every pin the CRM made for it: upcoming ones in
 * the order they go out, then the ones already posted or failed.
 */

export type PinAccount = {
  username: string;
  profileImage: string | null;
  followers: number | null;
  following: number | null;
  monthlyViews: number | null;
  pins: number | null;
  boards: number | null;
  website: string | null;
  sandbox: boolean;
};

export type PinCard = {
  id: string;
  title: string;
  image: string | null;
  link: string | null;
  status: "scheduled" | "publishing" | "published" | "failed" | "draft" | "dropped";
  at: string | null;
  pinUrl: string | null;
  error: string | null;
  board: string | null;
};

export type PinterestOverview = {
  connection: { id: string; label: string | null; board: string | null; sandbox: boolean } | null;
  /** Pin engine categories set up on this account. */
  engines: { category: string; enabled: boolean; board: string; perDay: number; capUsd: number }[];
  account: PinAccount | null;
  accountError: string | null;
  upcoming: PinCard[];
  done: PinCard[];
  counts: { scheduled: number; published: number; failed: number; next7: number };
};

type EngineLite = { enabled?: boolean; boardName?: string; boardId?: string | null; times?: string[]; capUsd?: number };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function fetchAccount(conn: ConnectionRow): Promise<PinAccount> {
  const via = composioOf(conn);
  if (via) {
    const d = await composioProfile(via);
    return {
      username: d.username,
      profileImage: d.profile_image ?? null,
      followers: num(d.follower_count),
      following: num(d.following_count),
      monthlyViews: num(d.monthly_views),
      pins: num(d.pin_count),
      boards: num(d.board_count),
      website: d.website_url || null,
      sandbox: false,
    };
  }
  if (!conn.secret) throw new PinterestError("No token. Reconnect Pinterest.");
  const a = await accessFor(conn.secret, (sealed) => updateConnection(conn.id, { secret: sealed }));
  const res = await fetch(`${a.host}/v5/user_account`, { headers: { Authorization: `Bearer ${a.token}` }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
  const d = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new PinterestError(typeof d.message === "string" ? d.message : `Pinterest answered ${res.status}.`);
  return {
    username: String(d.username ?? ""),
    profileImage: typeof d.profile_image === "string" ? d.profile_image : null,
    followers: num(d.follower_count),
    following: num(d.following_count),
    monthlyViews: num(d.monthly_views),
    pins: num(d.pin_count),
    boards: num(d.board_count),
    website: typeof d.website_url === "string" && d.website_url ? d.website_url : null,
    sandbox: a.env === "sandbox",
  };
}

const imageOf = (p: Record<string, unknown> | null): string | null => {
  if (!p) return null;
  if (typeof p.imageKey === "string" && p.imageKey) return `/api/crm/post-image?key=${encodeURIComponent(p.imageKey)}`;
  if (typeof p.imageUrl === "string" && p.imageUrl) return p.imageUrl;
  return null;
};

function cardOf(it: WorkItemRow, board: string | null): PinCard {
  const p = (it.payload ?? null) as Record<string, unknown> | null;
  const status: PinCard["status"] =
    it.status === "dropped" ? "dropped" : it.publishStatus === "published" ? "published" : it.publishStatus === "failed" ? "failed" : it.publishStatus === "publishing" ? "publishing" : it.publishStatus === "scheduled" ? "scheduled" : "draft";
  return {
    id: it.id,
    title: typeof p?.title === "string" && p.title ? p.title : it.title,
    image: imageOf(p),
    link: typeof p?.link === "string" && p.link ? p.link : null,
    status,
    at: (status === "published" ? (it.publishedAt ?? it.scheduledAt) : it.scheduledAt)?.toISOString() ?? null,
    pinUrl: status === "published" ? it.externalUrl : null,
    error: status === "failed" ? it.publishError : null,
    board,
  };
}

export async function loadPinterestOverview(userId: string, ws: WorkspaceRow, connections?: ConnectionRow[]): Promise<PinterestOverview> {
  const conns = connections ?? (await listConnections(userId, { workspaceId: ws.id }));
  const conn = conns.find((c) => c.provider === "pinterest") ?? null;
  const board = conn ? ((conn.config as { board?: string }).board ?? null) : null;
  const cfg = (conn?.config ?? {}) as { composio?: { boards?: { id: string; name: string }[] }; engines?: Record<string, EngineLite>; engine?: EngineLite };
  const boardNames = new Map((cfg.composio?.boards ?? []).map((b) => [b.id, b.name]));
  const engineBoards = cfg.engines ?? (cfg.engine ? { palette: cfg.engine } : {});
  const boardOf = (it: WorkItemRow): string | null => {
    const p = (it.payload ?? {}) as { boardId?: string; engine?: { category?: string } };
    if (p.engine) return engineBoards[p.engine.category ?? "palette"]?.boardName ?? board;
    return (p.boardId && boardNames.get(p.boardId)) || board;
  };
  let account: PinAccount | null = null;
  let accountError: string | null = null;
  if (conn) {
    try {
      account = await fetchAccount(conn);
    } catch (err) {
      accountError = err instanceof Error ? err.message : String(err);
    }
  }
  const items = await listWorkItems(userId, { workspaceId: ws.id, channel: "pinterest", limit: 300 });
  const cards = items.filter((i) => i.status !== "dropped").map((i) => cardOf(i, boardOf(i)));
  const upcoming = cards.filter((c) => c.status === "scheduled" || c.status === "publishing" || c.status === "draft").sort((a, b) => (a.at ?? "9") < (b.at ?? "9") ? -1 : 1);
  const done = cards.filter((c) => c.status === "published" || c.status === "failed").sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  const week = Date.now() + 7 * 86_400_000;
  return {
    connection: conn ? { id: conn.id, label: conn.label, board, sandbox: !composioOf(conn) && (conn.config as { env?: string }).env === "sandbox" } : null,
    engines: conn
      ? Object.entries(
          ((c) => c.engines ?? (c.engine ? { palette: c.engine } : {}))(conn.config as { engines?: Record<string, EngineLite>; engine?: EngineLite }),
        ).map(([category, e]) => ({ category, enabled: !!e.enabled, board: e.boardName ?? "Website Color Palette Ideas", perDay: e.times?.length ?? 3, capUsd: e.capUsd ?? 5 }))
      : [],
    account,
    accountError,
    upcoming,
    done: done.slice(0, 24),
    counts: {
      scheduled: upcoming.filter((c) => c.status === "scheduled").length,
      published: done.filter((c) => c.status === "published").length,
      failed: done.filter((c) => c.status === "failed").length,
      next7: upcoming.filter((c) => c.at && Date.parse(c.at) <= week).length,
    },
  };
}

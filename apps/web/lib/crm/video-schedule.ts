import "server-only";

import { listConnections, listWorkItems, type ConnectionRow, type WorkItemRow, type WorkspaceRow } from "@kit/database";

import { TZ } from "./dates";
import { accessTokenFor, openGrant } from "./google";
import { analyticsLink } from "./youtube-analytics";

/**
 * A channel workspace's upload schedule: every video and reel planned in the
 * calendar (YouTube, Facebook, Instagram), soonest first, with what YouTube
 * itself says about the uploaded ones (scheduled time, public or private),
 * read with the owner's YouTube Analytics sign-in.
 */

export type ScheduleState = "planned" | "uploaded" | "scheduled" | "live" | "failed";

export type ScheduleCard = {
  id: string;
  title: string;
  platform: "youtube" | "facebook" | "instagram" | "other";
  format: "short" | "long" | "reel" | "video";
  at: string | null;
  state: ScheduleState;
  url: string | null;
  thumb: string | null;
  /** YouTube's own publish time when it differs from the calendar by more than 10 minutes. */
  youtubeAt: string | null;
  note: string | null;
};

export type VideoSchedule = { upcoming: ScheduleCard[]; recent: ScheduleCard[]; later: number; checkedYoutube: boolean; youtubeError: string | null };

/** YouTube video id from a watch, shorts or youtu.be link. */
export function youtubeIdOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1]! : null;
}

export function platformOf(it: Pick<WorkItemRow, "channel" | "title">): ScheduleCard["platform"] {
  const c = (it.channel ?? "").toLowerCase();
  if (c === "youtube" || c === "facebook" || c === "instagram") return c;
  if (/^YT\b/i.test(it.title)) return "youtube";
  if (/^FB\b/i.test(it.title)) return "facebook";
  if (/^IG\b/i.test(it.title)) return "instagram";
  return "other";
}

export function formatOf(title: string, platform: ScheduleCard["platform"]): ScheduleCard["format"] {
  if (/\b(short|shorts)\b/i.test(title)) return "short";
  if (/\breels?\b/i.test(title)) return "reel";
  return platform === "youtube" ? "long" : "video";
}

/** "YT Short · EP01-S5 · How 911 finds a cell phone" -> "How 911 finds a cell phone" (keeps the episode code in `note`). */
export function cleanTitle(title: string): { title: string; code: string | null } {
  const parts = title.split(" · ").map((p) => p.trim());
  if (parts.length >= 3 && /^(YT|FB|IG)\b/i.test(parts[0]!)) return { title: parts.slice(2).join(" · "), code: parts[1]! };
  if (parts.length === 2 && /^(YT|FB|IG)\b/i.test(parts[0]!)) return { title: parts[1]!, code: null };
  return { title, code: null };
}

type YtStatus = { privacy: string; publishAt: string | null; uploadStatus: string | null };

async function youtubeStatuses(conn: ConnectionRow, ids: string[]): Promise<Map<string, YtStatus>> {
  const out = new Map<string, YtStatus>();
  const link = analyticsLink(conn);
  if (!link || !ids.length) return out;
  const token = await accessTokenFor(openGrant(link.grant));
  const base = process.env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3";
  for (let i = 0; i < ids.length; i += 50) {
    const q = new URLSearchParams({ part: "status", id: ids.slice(i, i + 50).join(","), maxResults: "50" });
    const res = await fetch(`${base}/videos?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!res.ok) throw new Error(`YouTube answered ${res.status}.`);
    const d = (await res.json()) as { items?: { id: string; status?: { privacyStatus?: string; publishAt?: string; uploadStatus?: string } }[] };
    for (const v of d.items ?? []) out.set(v.id, { privacy: v.status?.privacyStatus ?? "", publishAt: v.status?.publishAt ?? null, uploadStatus: v.status?.uploadStatus ?? null });
  }
  return out;
}

export function stateOf(it: WorkItemRow, yt: YtStatus | undefined, now: number): ScheduleState {
  if (it.publishStatus === "failed") return "failed";
  if (yt) {
    if (yt.privacy === "public") return "live";
    if (yt.publishAt) return "scheduled";
    return "uploaded";
  }
  if (it.publishStatus === "published" || it.status === "done") return "live";
  if (it.publishStatus === "scheduled") return "scheduled";
  if (it.externalUrl) return it.scheduledAt && it.scheduledAt.getTime() < now ? "live" : "uploaded";
  return "planned";
}

const DAY = 86_400_000;

export async function loadVideoSchedule(userId: string, ws: WorkspaceRow, opts: { days?: number; connections?: ConnectionRow[]; now?: Date } = {}): Promise<VideoSchedule> {
  const now = (opts.now ?? new Date()).getTime();
  const days = opts.days ?? 14;
  const conns = opts.connections ?? (await listConnections(userId, { workspaceId: ws.id }));
  const ytConn = conns.find((c) => c.provider === "youtube") ?? null;
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
  const items = (await listWorkItems(userId, { workspaceId: ws.id, from: fmt(new Date(now - 7 * DAY)), to: fmt(new Date(now + 120 * DAY)), limit: 1000 })).filter(
    (i) => i.kind === "video" && i.status !== "dropped" && i.scheduledAt,
  );
  const ids = [...new Set(items.map((i) => youtubeIdOf(i.externalUrl)).filter((x): x is string => !!x))];
  let yt = new Map<string, YtStatus>();
  let youtubeError: string | null = null;
  if (ytConn && analyticsLink(ytConn)) {
    try {
      yt = await youtubeStatuses(ytConn, ids);
    } catch (err) {
      youtubeError = err instanceof Error ? err.message : String(err);
    }
  }
  const cards = items.map((it): ScheduleCard => {
    const platform = platformOf(it);
    const vid = youtubeIdOf(it.externalUrl);
    const s = vid ? yt.get(vid) : undefined;
    const state = stateOf(it, s, now);
    const { title, code } = cleanTitle(it.title);
    const at = it.scheduledAt!.toISOString();
    const ytAt = s?.publishAt && Math.abs(Date.parse(s.publishAt) - Date.parse(at)) > 10 * 60_000 ? s.publishAt : null;
    return {
      id: it.id,
      title,
      platform,
      format: formatOf(it.title, platform),
      at,
      state,
      url: it.externalUrl,
      thumb: vid ? `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` : null,
      youtubeAt: ytAt,
      note: [code, it.publishError && state === "failed" ? it.publishError : null, vid && yt.size && !s ? "not found on YouTube (deleted or another channel)" : null].filter(Boolean).join(" · ") || null,
    };
  });
  const horizon = now + days * DAY;
  const future = cards.filter((c) => Date.parse(c.at!) >= now - 3 * 3_600_000 && c.state !== "live").sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!));
  return {
    upcoming: future.filter((c) => Date.parse(c.at!) <= horizon),
    later: future.filter((c) => Date.parse(c.at!) > horizon).length,
    recent: cards
      .filter((c) => (c.state === "live" || c.state === "failed") && Date.parse(c.at!) >= now - 7 * DAY && Date.parse(c.at!) <= now + 3_600_000)
      .sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!))
      .slice(0, 12),
    checkedYoutube: yt.size > 0,
    youtubeError,
  };
}

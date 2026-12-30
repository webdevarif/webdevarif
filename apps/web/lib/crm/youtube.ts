import "server-only";

import { listYoutubeSnapshots, saveVideoDay, saveYoutubeSnapshot, type ConnectionRow } from "@kit/database";

import { decryptSecret } from "@/lib/shopify/crypto";

/**
 * Live YouTube numbers through the free YouTube Data API v3 (an API key, no
 * sign-in, 10,000 free units a day; a full channel load costs about 4).
 *
 * What the API gives: subscribers (rounded by YouTube to 3 significant
 * figures once a channel passes 1,000), total views, video count, and each
 * public video's views, likes and comments. What it does NOT give without
 * the channel owner's sign-in (YouTube Analytics API): watch hours,
 * impressions, traffic sources. Growth over time is built here by keeping
 * one snapshot of the totals per day.
 */

// YOUTUBE_API_BASE is a staging/test hook (a local stand-in server); unset in production.
const API = process.env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3";
const TIMEOUT_MS = 15_000;

export class YoutubeError extends Error {
  constructor(
    message: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

export type ChannelInfo = {
  channelId: string;
  title: string;
  handle: string | null;
  thumb: string | null;
  subscribers: number;
  hiddenSubs: boolean;
  views: number;
  videos: number;
  uploadsPlaylist: string | null;
};

export type VideoStat = {
  id: string;
  title: string;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  durationSec: number;
  /** Player taller than wide: a Short (YouTube allows Shorts up to 3 minutes, so length alone is not enough). */
  vertical: boolean | null;
  thumb: string | null;
};

export type Delta = { value: number; sinceDay: string } | null;

export type ChannelLive = {
  info: ChannelInfo;
  videos: VideoStat[];
  history: { day: string; subscribers: number; views: number }[];
  subsGain7: Delta;
  subsGain28: Delta;
  viewsGain7: Delta;
  viewsGain28: Delta;
  fetchedAt: number;
};

async function yt<T>(path: string, params: Record<string, string>, key: string): Promise<T> {
  const url = `${API}/${path}?${new URLSearchParams({ ...params, key })}`;
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    const timeout = err instanceof Error && err.name === "TimeoutError";
    throw new YoutubeError(timeout ? "YouTube did not answer in 15 seconds. Try again." : "Could not reach YouTube.");
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason;
    if (reason === "quotaExceeded") throw new YoutubeError("The free daily YouTube quota is used up. It resets at midnight Pacific time.");
    if (reason === "keyInvalid" || reason === "badRequest") throw new YoutubeError("YouTube did not accept that API key. Check it and that YouTube Data API v3 is enabled.");
    if (reason === "accessNotConfigured" || res.status === 403) throw new YoutubeError("YouTube Data API v3 is not enabled for that key. Enable it in Google Cloud, then try again.");
    throw new YoutubeError(body?.error?.message?.slice(0, 160) ?? `YouTube answered ${res.status}.`, reason);
  }
  return body as T;
}

type RawChannel = {
  id: string;
  snippet: { title: string; customUrl?: string; thumbnails?: Record<string, { url: string }> };
  statistics: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
};

function toInfo(c: RawChannel): ChannelInfo {
  return {
    channelId: c.id,
    title: c.snippet.title,
    handle: c.snippet.customUrl ?? null,
    thumb: c.snippet.thumbnails?.default?.url ?? c.snippet.thumbnails?.medium?.url ?? null,
    subscribers: Number(c.statistics.subscriberCount ?? 0),
    hiddenSubs: Boolean(c.statistics.hiddenSubscriberCount),
    views: Number(c.statistics.viewCount ?? 0),
    videos: Number(c.statistics.videoCount ?? 0),
    uploadsPlaylist: c.contentDetails?.relatedPlaylists?.uploads ?? null,
  };
}

/** Accepts a UC… id, an @handle, or a channel link (/@handle, /channel/UC…). */
/** The video id from a stored id or a watch / youtu.be / shorts link. */
export function videoIdOf(externalId: string | null, externalUrl: string | null): string | null {
  const ok = (s: string | null | undefined) => (s && /^[A-Za-z0-9_-]{11}$/.test(s) ? s : null);
  if (ok(externalId)) return externalId;
  if (!externalUrl) return null;
  try {
    const u = new URL(externalUrl);
    if (u.hostname === "youtu.be") return ok(u.pathname.slice(1));
    return ok(u.searchParams.get("v")) ?? ok(u.pathname.split("/").filter(Boolean).at(-1));
  } catch {
    return null;
  }
}

export function decryptSecretSafe(secret: string): string | null {
  try {
    return decryptSecret(secret);
  } catch {
    return null;
  }
}

/** A video seen by API key. null = the API lists nothing (private, scheduled or unknown: not public yet). */
export async function fetchVideoStatus(apiKey: string, id: string): Promise<{ privacyStatus: string; publishedAt: Date | null } | null> {
  const d = await yt<{ items?: { snippet?: { publishedAt?: string }; status?: { privacyStatus?: string } }[] }>("videos", { part: "snippet,status", id }, apiKey);
  const v = d.items?.[0];
  if (!v) return null;
  return { privacyStatus: v.status?.privacyStatus ?? "unknown", publishedAt: v.snippet?.publishedAt ? new Date(v.snippet.publishedAt) : null };
}

export async function resolveChannel(apiKey: string, input: string): Promise<ChannelInfo> {
  const raw = input.trim();
  if (!raw) throw new YoutubeError("Enter the channel's @handle, link or id.");
  let id: string | null = null;
  let handle: string | null = null;
  const idMatch = raw.match(/UC[\w-]{22}/);
  if (idMatch) id = idMatch[0];
  else {
    const h = raw.match(/@([\w.\-]{3,30})/) ?? raw.match(/^([\w.\-]{3,30})$/);
    if (h) handle = `@${h[1]}`;
  }
  if (!id && !handle) throw new YoutubeError("That does not look like a channel. Use its @handle, link or id (UC…).");
  const params: Record<string, string> = { part: "snippet,statistics,contentDetails", ...(id ? { id } : { forHandle: handle! }) };
  const data = await yt<{ items?: RawChannel[] }>("channels", params, apiKey);
  const ch = data.items?.[0];
  if (!ch) throw new YoutubeError("No channel found for that. Check the @handle, or paste the channel link.");
  return toInfo(ch);
}

function seconds(iso: string): number {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

function aspectVertical(p?: { embedWidth?: string | number; embedHeight?: string | number }): boolean | null {
  const w = Number(p?.embedWidth), h = Number(p?.embedHeight);
  return w > 0 && h > 0 ? h > w : null;
}

export async function latestVideos(apiKey: string, uploads: string, max = 50): Promise<VideoStat[]> {
  let list: { items?: { contentDetails: { videoId: string } }[] };
  try {
    list = await yt("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: String(Math.min(50, max)) }, apiKey);
  } catch (err) {
    // A channel with no uploads has no uploads playlist yet: YouTube answers 404. That is "no videos", not a failure.
    if (err instanceof YoutubeError && err.reason === "playlistNotFound") return [];
    throw err;
  }
  const ids = (list.items ?? []).map((i) => i.contentDetails.videoId);
  if (!ids.length) return [];
  const data = await yt<{
    items?: {
      id: string;
      snippet: { title: string; publishedAt: string; thumbnails?: Record<string, { url: string }> };
      statistics: { viewCount?: string; likeCount?: string; commentCount?: string };
      contentDetails: { duration: string };
      player?: { embedWidth?: string | number; embedHeight?: string | number };
    }[];
    // part=player with maxHeight gives the embed size in the video's own aspect (Shorts 9:16); no extra quota cost.
  }>("videos", { part: "snippet,statistics,contentDetails,player", maxHeight: "8192", id: ids.join(",") }, apiKey);
  return (data.items ?? [])
    .map((v) => ({
      id: v.id,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      views: Number(v.statistics.viewCount ?? 0),
      likes: Number(v.statistics.likeCount ?? 0),
      comments: Number(v.statistics.commentCount ?? 0),
      durationSec: seconds(v.contentDetails.duration),
      vertical: aspectVertical(v.player),
      thumb: v.snippet.thumbnails?.medium?.url ?? v.snippet.thumbnails?.default?.url ?? null,
    }))
    .sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1));
}

/** Today in Dhaka as YYYY-MM-DD (the owner's day, same as the rest of the CRM). */
export function dayKey(offsetDays = 0): string {
  const d = new Date(Date.now() - offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
}

function deltaFrom(
  history: { day: string; subscribers: number; views: number }[],
  field: "subscribers" | "views",
  now: number,
  daysBack: number,
): Delta {
  const target = dayKey(daysBack);
  // the newest snapshot that is at least `daysBack` days old
  const base = [...history].reverse().find((h) => h.day <= target);
  return base ? { value: now - base[field], sinceDay: base.day } : null;
}

const cache = new Map<string, { at: number; value: ChannelLive }>();
const CACHE_MS = 60_000;

export function youtubeKey(conn: ConnectionRow): string | null {
  return conn.secret ? decryptSecret(conn.secret) : null;
}

/**
 * Fetch the channel now, keep today's snapshot, and work out the growth.
 * Cached for a minute so the Overview and Analytics pages do not each spend quota.
 */
export async function loadChannel(conn: ConnectionRow): Promise<{ ok: true; data: ChannelLive } | { ok: false; error: string }> {
  const hit = cache.get(conn.id);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, data: hit.value };
  try {
    const key = youtubeKey(conn);
    if (!key || !conn.externalId) return { ok: false, error: "This connection has no API key. Reconnect the channel." };
    const info = await resolveChannel(key, conn.externalId);
    const videos = info.uploadsPlaylist ? await latestVideos(key, info.uploadsPlaylist) : [];
    await saveYoutubeSnapshot({ connectionId: conn.id, day: dayKey(), subscribers: info.subscribers, views: info.views, videos: info.videos });
    // Per-video daily points, so 48-hour and 7-day views can be read later (no extra quota: the same call).
    await saveVideoDay(
      conn.id,
      dayKey(),
      videos.map((v) => ({ videoId: v.id, title: v.title, publishedAt: v.publishedAt, durationSec: v.durationSec, vertical: v.vertical, views: v.views, likes: v.likes, comments: v.comments })),
    ).catch(() => undefined);
    const rows = await listYoutubeSnapshots(conn.id, dayKey(120));
    const history = rows.map((r) => ({ day: r.day, subscribers: r.subscribers, views: r.views }));
    const value: ChannelLive = {
      info,
      videos,
      history,
      subsGain7: deltaFrom(history, "subscribers", info.subscribers, 7),
      subsGain28: deltaFrom(history, "subscribers", info.subscribers, 28),
      viewsGain7: deltaFrom(history, "views", info.views, 7),
      viewsGain28: deltaFrom(history, "views", info.views, 28),
      fetchedAt: Date.now(),
    };
    cache.set(conn.id, { at: Date.now(), value });
    return { ok: true, data: value };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not load the channel." };
  }
}

import "server-only";

import { z } from "zod";

import {
  findWorkspace,
  getChannelProfile,
  listChannelVideos,
  listConnections,
  logActivity,
  saveIdeas,
  saveVideoAnalytics,
  updateConnection,
  type ConnectionRow,
  type WorkspaceRow,
} from "@kit/database";

import { askJson } from "@/lib/leads/qualify";
import { ytOutliers } from "@/lib/youtube-tools/sources";

import { accessTokenFor, GoogleError, openGrant, sealGrant, type GoogleGrant } from "./google";
import { CrmError } from "./service";

/**
 * YouTube Analytics (owner's OAuth, per channel): retention, watch time and
 * subscribers per video, traffic sources; competitor outliers into the idea
 * list; and title/description translations written only on an explicit
 * owner action.
 */

const DATA_API = process.env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3";
const ANALYTICS_API = process.env.YT_ANALYTICS_BASE || "https://youtubeanalytics.googleapis.com/v2";
const TIMEOUT = 20_000;

export type AnalyticsLink = { grant: string; email: string | null; channelTitle: string; connectedAt: string; syncedAt?: string; lastError?: string | null };
export type TrafficRow = { source: string; views: number; minutes: number };
export type AnalyticsSummary = { at: string; from: string; to: string; traffic: TrafficRow[]; views: number; minutes: number; subsGained: number; subsLost: number };

export const analyticsLink = (c: ConnectionRow): AnalyticsLink | null => {
  const a = (c.config as { analytics?: AnalyticsLink }).analytics;
  return a?.grant ? a : null;
};
export const analyticsSummary = (c: ConnectionRow): AnalyticsSummary | null => (c.config as { analyticsSummary?: AnalyticsSummary }).analyticsSummary ?? null;

async function call<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT), cache: "no-store" });
  } catch {
    throw new GoogleError("Could not reach YouTube. Try again.");
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason ?? "";
    if (reason === "accessNotConfigured" || /has not been used|is disabled/i.test(body?.error?.message ?? ""))
      throw new GoogleError("The YouTube Analytics API (or Data API) is not turned on in the Google Cloud project of the sign-in app.");
    if (res.status === 401) throw new GoogleError("Google access expired. Connect YouTube Analytics again.");
    if (reason === "quotaExceeded") throw new GoogleError("Today's YouTube quota is used up. It resets at midnight Pacific time.");
    throw new GoogleError(body?.error?.message?.slice(0, 200) ?? `YouTube answered ${res.status}.`);
  }
  return body as T;
}

const ytConn = async (userId: string, ws: WorkspaceRow) => {
  const c = (await listConnections(userId, { workspaceId: ws.id })).find((x) => x.provider === "youtube");
  if (!c) throw new CrmError("Connect the YouTube channel to this workspace first.");
  return c;
};

/**
 * After Google's page: checks that the account picked owns THIS workspace's
 * channel, then keeps the grant (encrypted) on the channel connection.
 */
export async function attachAnalyticsGrant(userId: string, workspaceId: string, g: GoogleGrant): Promise<string> {
  const ws = await findWorkspace(userId, workspaceId);
  if (!ws) throw new GoogleError("Workspace not found.");
  const conn = await ytConn(userId, ws).catch(() => {
    throw new GoogleError("Connect the YouTube channel to this workspace first.");
  });
  const token = await accessTokenFor(g);
  const me = await call<{ items?: { id: string; snippet?: { title?: string } }[] }>(`${DATA_API}/channels?part=id,snippet&mine=true`, token);
  const mine = me.items ?? [];
  const hit = mine.find((c) => c.id === conn.externalId);
  if (!hit)
    throw new GoogleError(
      mine.length
        ? `You picked "${mine[0]!.snippet?.title ?? mine[0]!.id}", but this workspace is "${conn.label ?? conn.externalId}". Connect again and choose that channel on Google's account page.`
        : "The Google account you picked has no YouTube channel. Connect again and choose the channel's account (Brand Accounts are listed on Google's page).",
    );
  const link: AnalyticsLink = { grant: sealGrant(g), email: g.email, channelTitle: hit.snippet?.title ?? conn.label ?? "", connectedAt: new Date().toISOString(), lastError: null };
  await updateConnection(conn.id, { config: { ...conn.config, analytics: link } });
  await logActivity({ userId, workspaceId: ws.id, kind: "connection", summary: `YouTube Analytics connected for ${link.channelTitle}`, source: "manual" });
  syncAnalytics({ ...conn, config: { ...conn.config, analytics: link } }).catch(() => undefined);
  return ws.slug;
}

export async function disconnectAnalytics(userId: string, ws: WorkspaceRow): Promise<void> {
  const conn = await ytConn(userId, ws);
  const rest = Object.fromEntries(Object.entries(conn.config).filter(([k]) => k !== "analytics" && k !== "analyticsSummary"));
  await updateConnection(conn.id, { config: rest });
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

type Report = { columnHeaders: { name: string }[]; rows?: (string | number)[][] };
const rowsOf = (r: Report) => (r.rows ?? []).map((row) => Object.fromEntries(r.columnHeaders.map((h, i) => [h.name, row[i]])) as Record<string, string | number>);

/** Pulls per-video retention/watch time (lifetime) and 28-day traffic sources; stores them. */
export async function syncAnalytics(conn: ConnectionRow): Promise<{ ok: true; videos: number } | { ok: false; error: string }> {
  const link = analyticsLink(conn);
  if (!link) return { ok: false, error: "not connected" };
  try {
    const token = await accessTokenFor(openGrant(link.grant));
    const to = day(-1);
    const q = (p: Record<string, string>) => `${ANALYTICS_API}/reports?${new URLSearchParams({ ids: "channel==MINE", endDate: to, ...p })}`;
    const perVideo = rowsOf(
      await call<Report>(
        q({ startDate: "2015-01-01", metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained", dimensions: "video", sort: "-views", maxResults: "200" }),
        token,
      ),
    );
    const n = await saveVideoAnalytics(
      conn.id,
      perVideo.map((r) => ({
        videoId: String(r.video),
        avgViewPct: r.averageViewPercentage != null ? Math.round(Number(r.averageViewPercentage) * 10) / 10 : null,
        avgViewSec: r.averageViewDuration != null ? Math.round(Number(r.averageViewDuration)) : null,
        watchMinutes: r.estimatedMinutesWatched != null ? Math.round(Number(r.estimatedMinutesWatched)) : null,
        subsGained: r.subscribersGained != null ? Number(r.subscribersGained) : null,
      })),
    );
    const from = day(-28);
    const traffic = rowsOf(await call<Report>(q({ startDate: from, metrics: "views,estimatedMinutesWatched", dimensions: "insightTrafficSourceType", sort: "-views" }), token)).map((r) => ({
      source: String(r.insightTrafficSourceType),
      views: Number(r.views ?? 0),
      minutes: Math.round(Number(r.estimatedMinutesWatched ?? 0)),
    }));
    const tot = rowsOf(await call<Report>(q({ startDate: from, metrics: "views,estimatedMinutesWatched,subscribersGained,subscribersLost" }), token))[0] ?? {};
    const summary: AnalyticsSummary = {
      at: new Date().toISOString(),
      from,
      to,
      traffic,
      views: Number(tot.views ?? 0),
      minutes: Math.round(Number(tot.estimatedMinutesWatched ?? 0)),
      subsGained: Number(tot.subscribersGained ?? 0),
      subsLost: Number(tot.subscribersLost ?? 0),
    };
    await updateConnection(conn.id, { config: { ...conn.config, analytics: { ...link, syncedAt: summary.at, lastError: null }, analyticsSummary: summary } });
    return { ok: true, videos: n };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateConnection(conn.id, { config: { ...conn.config, analytics: { ...link, lastError: msg } } }).catch(() => undefined);
    return { ok: false, error: msg };
  }
}

export const TRAFFIC_LABEL: Record<string, string> = {
  YT_SEARCH: "YouTube search",
  SUBSCRIBER: "Subscribers / home",
  RELATED_VIDEO: "Suggested videos",
  YT_CHANNEL: "Channel page",
  SHORTS: "Shorts feed",
  EXT_URL: "Outside websites",
  NO_LINK_OTHER: "Direct / unknown",
  PLAYLIST: "Playlists",
  NOTIFICATION: "Notifications",
  YT_OTHER_PAGE: "Other YouTube pages",
  HASHTAGS: "Hashtags",
  SOUND_PAGE: "Sound pages",
  END_SCREEN: "End screens",
  ANNOTATION: "Cards",
  YT_PLAYLIST_PAGE: "Playlist page",
  CAMPAIGN_CARD: "Campaign cards",
  ADVERTISING: "Ads",
};

// ─── Competitor outliers → ideas ──────────────────────────────────────

/** Scans each competitor's latest 50 videos; outliers of the last 120 days become ideas. About 3 units per competitor. */
export async function scanCompetitors(userId: string, ws: WorkspaceRow): Promise<{ scanned: number; newIdeas: number; errors: string[] }> {
  const profile = await getChannelProfile(userId, ws.id);
  const comps = profile?.competitors ?? [];
  const errors: string[] = [];
  let newIdeas = 0;
  const since = Date.now() - 120 * 86_400_000;
  for (const c of comps.slice(0, 15)) {
    try {
      const r = await ytOutliers(userId, { channel: c.id, videos: 50, threshold: 3 });
      newIdeas += await saveIdeas(
        r.outliers
          .filter((v) => Date.parse(v.published) >= since)
          .map((v) => ({ workspaceId: ws.id, userId, source: "outlier", videoId: v.videoId, title: v.title, channelId: r.channelId, channelTitle: r.channel, format: v.format, views: v.views, ratio: v.ratio, publishedAt: new Date(v.published) })),
      );
    } catch (err) {
      errors.push(`${c.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { scanned: comps.length, newIdeas, errors };
}

// ─── Translations (written only on an explicit action) ────────────────

type Snippet = { title: string; description?: string; categoryId: string; tags?: string[]; defaultLanguage?: string; defaultAudioLanguage?: string };
type Loc = Record<string, { title: string; description?: string }>;

async function ownVideo(userId: string, ws: WorkspaceRow, videoId: string) {
  const conn = await ytConn(userId, ws);
  const link = analyticsLink(conn);
  if (!link) throw new CrmError("Connect YouTube Analytics for this channel first (Channel plan → Connect YouTube Analytics).");
  const token = await accessTokenFor(openGrant(link.grant));
  const r = await call<{ items?: { id: string; snippet: Snippet; localizations?: Loc }[] }>(`${DATA_API}/videos?part=snippet,localizations&id=${encodeURIComponent(videoId)}`, token);
  const v = r.items?.[0];
  if (!v) throw new CrmError("No such video on YouTube.");
  if (!(await listChannelVideos(conn.id)).some((x) => x.videoId === videoId)) throw new CrmError("That video is not on this workspace's channel.");
  return { token, video: v };
}

export const LANG_NAMES: Record<string, string> = { en: "English", bn: "Bangla", hi: "Hindi", ur: "Urdu", ar: "Arabic", es: "Spanish", pt: "Portuguese", fr: "French", de: "German", id: "Indonesian", tr: "Turkish", ms: "Malay" };
const TrSchema = z.object({ title: z.string().min(1), description: z.string() });

/** Drafts translations of a video's title and description; nothing is written. */
export async function translateDraft(userId: string, ws: WorkspaceRow, videoId: string, languages: string[]) {
  const { video } = await ownVideo(userId, ws, videoId);
  const out: Record<string, { title: string; description: string; warning?: string }> = {};
  for (const lang of languages) {
    const r = await askJson(
      `Translate a YouTube video's title and description into ${LANG_NAMES[lang] ?? lang} (language code ${lang}) for native viewers. Keep numbers, prices, names and links exactly. Keep it natural, not word by word; no added claims, no clickbait. Title under 100 characters. Answer JSON: {"title": string, "description": string}`,
      `Title: ${video.snippet.title}\n\nDescription:\n${(video.snippet.description ?? "").slice(0, 4500)}`,
      TrSchema,
      0.2,
    );
    if (!r.ok) {
      out[lang] = { title: "", description: "", warning: "The free AI did not answer; try again." };
      continue;
    }
    const title = [...r.data.title.trim()].slice(0, 100).join("");
    out[lang] = { title, description: r.data.description.slice(0, 5000), ...([...r.data.title.trim()].length > 100 ? { warning: "Title was cut to 100 characters." } : {}) };
  }
  return { videoId, original: { title: video.snippet.title, language: video.snippet.defaultLanguage ?? null }, existing: Object.keys(video.localizations ?? {}), drafts: out };
}

/**
 * Writes translations onto the video (50 quota units). The snippet is sent
 * back exactly as YouTube returned it, plus a default language when the
 * video has none (YouTube requires one before translations).
 */
export async function translateApply(userId: string, ws: WorkspaceRow, videoId: string, translations: Loc, source: "manual" | "mcp") {
  const { token, video } = await ownVideo(userId, ws, videoId);
  const profile = await getChannelProfile(userId, ws.id);
  const s = video.snippet;
  const defaultLanguage = s.defaultLanguage || profile?.language || "en";
  const clean: Loc = {};
  for (const [lang, t] of Object.entries(translations)) {
    if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang) || lang === defaultLanguage || !t.title?.trim()) continue;
    clean[lang] = { title: [...t.title.trim()].slice(0, 100).join(""), description: (t.description ?? "").slice(0, 5000) };
  }
  if (!Object.keys(clean).length) throw new CrmError("Nothing to write: give at least one translation in a language other than the video's own.");
  const snippet: Snippet = { title: s.title, description: s.description ?? "", categoryId: s.categoryId, defaultLanguage, ...(s.tags ? { tags: s.tags } : {}), ...(s.defaultAudioLanguage ? { defaultAudioLanguage: s.defaultAudioLanguage } : {}) };
  await call(`${DATA_API}/videos?part=snippet,localizations`, token, {
    method: "PUT",
    body: JSON.stringify({ id: videoId, snippet, localizations: { ...(video.localizations ?? {}), ...clean } }),
  });
  await logActivity({ userId, workspaceId: ws.id, kind: "channel_plan", summary: `Title translations written on ${videoId}: ${Object.keys(clean).join(", ")}`, source });
  return { videoId, written: Object.keys(clean), defaultLanguage };
}

import "server-only";

import { listAllConnectionsOf } from "@kit/database";

import { askJson } from "@/lib/leads/qualify";
import { latestVideos, resolveChannel, youtubeKey, YoutubeError } from "@/lib/crm/youtube";
import { z } from "zod";

import { ToolError } from "../toolbox/types";
import { checkTitle, expandQueries, mergeSuggestions, NOT_A_TOPIC, outliers, parseChannelFeed, parseSuggest, wikiDay, wikiTrend, type DailyViews } from "./rules";

/**
 * Fetchers behind the YouTube research tools. Free sources only:
 * YouTube's suggest endpoint (unofficial: throttled, cached, capped per day),
 * public channel feeds (no quota), the Wikimedia pageviews API (official,
 * needs a contact User-Agent) and the Data API with the owner's own key.
 */

const UA = "webdevarif-crm/1.0 (https://webdevarif.com; arifcpam@gmail.com)";
const TIMEOUT = 12_000;
const DAY = 86_400_000;

// Staging hooks (stand-in servers); unset in production.
const SUGGEST_BASE = process.env.YT_SUGGEST_BASE || "https://suggestqueries-clients6.youtube.com/complete/search";
const FEED_BASE = process.env.YT_FEED_BASE || "https://www.youtube.com/feeds/videos.xml";
const WIKI_BASE = process.env.WIKI_API_BASE || "https://wikimedia.org/api/rest_v1/metrics/pageviews";

async function get(url: string, what: string): Promise<Response> {
  try {
    return await fetch(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(TIMEOUT), cache: "no-store" });
  } catch (err) {
    throw new ToolError("FETCH_FAILED", `${what} did not answer${err instanceof Error && err.name === "TimeoutError" ? " in 12 seconds" : ""}.`, 502);
  }
}

// ─── Autocomplete (cached a day, at most 300 upstream calls a day) ────

const SUGGEST_CACHE = new Map<string, { at: number; items: string[] }>();
const SUGGEST_DAILY_CAP = 300;
let suggestDay = "";
let suggestCalls = 0;

async function suggestOnce(q: string, gl: string, hl: string): Promise<string[]> {
  const key = `${gl}|${hl}|${q.toLowerCase()}`;
  const hit = SUGGEST_CACHE.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.items;
  const today = new Date().toISOString().slice(0, 10);
  if (today !== suggestDay) {
    suggestDay = today;
    suggestCalls = 0;
  }
  if (suggestCalls >= SUGGEST_DAILY_CAP) throw new ToolError("DAILY_LIMIT", `Autocomplete is limited to ${SUGGEST_DAILY_CAP} lookups a day to stay polite to YouTube. Try again tomorrow; cached phrases still work.`, 429);
  suggestCalls += 1;
  const res = await get(`${SUGGEST_BASE}?${new URLSearchParams({ client: "youtube", ds: "yt", hl, gl, q })}`, "YouTube suggestions");
  if (res.status === 429 || res.status === 403) throw new ToolError("RATE_LIMITED", "YouTube asked us to slow down. Try again later.", 429);
  if (!res.ok) throw new ToolError("FETCH_FAILED", `YouTube suggestions answered ${res.status}.`, 502);
  const items = parseSuggest(await res.text());
  if (SUGGEST_CACHE.size > 5000) SUGGEST_CACHE.clear();
  SUGGEST_CACHE.set(key, { at: Date.now(), items });
  return items;
}

export async function ytAutocomplete(input: { query: string; country: string; language: string; expand: "none" | "letters" | "questions" | "both" }) {
  const queries = expandQueries(input.query, input.expand);
  const lists: { query: string; items: string[] }[] = [];
  for (const q of queries) {
    lists.push({ query: q, items: await suggestOnce(q, input.country, input.language) });
    if (queries.length > 1) await new Promise((r) => setTimeout(r, 150));
  }
  const phrases = mergeSuggestions(lists, input.query);
  return { query: input.query, country: input.country, language: input.language, lookups: queries.length, count: phrases.length, phrases };
}

// ─── Channel feeds (no quota) ─────────────────────────────────────────

/** The user's own Data API key, from any of their connected YouTube channels. */
export async function ownKey(userId: string): Promise<string> {
  const conns = (await listAllConnectionsOf("youtube")).filter((c) => c.userId === userId && c.secret);
  for (const c of conns) {
    try {
      const k = youtubeKey(c);
      if (k) return k;
    } catch {
      /* try the next one */
    }
  }
  throw new ToolError("NO_KEY", "Connect a YouTube channel in the CRM first: these tools use that channel's API key.", 400);
}

const UC = /^UC[A-Za-z0-9_-]{22}$/;

/** UC… ids pass straight; @handles and links are resolved with the user's key (1 unit each). */
async function channelIdOf(userId: string, ref: string): Promise<string> {
  const r = ref.trim();
  const m = r.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
  if (UC.test(r)) return r;
  if (m) return m[1]!;
  try {
    return (await resolveChannel(await ownKey(userId), r)).channelId;
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError("CHANNEL_NOT_FOUND", err instanceof YoutubeError ? err.message : `Could not find the channel "${r}".`, 404);
  }
}

export async function ytNewUploads(userId: string, input: { channels: string[]; sinceDays: number }) {
  const since = Date.now() - input.sinceDays * DAY;
  const out: { channel: string; channelId: string; error?: string; videos: { videoId: string; title: string; published: string; views: number | null; url: string }[] }[] = [];
  for (const ref of input.channels) {
    try {
      const id = await channelIdOf(userId, ref);
      const res = await get(`${FEED_BASE}?channel_id=${id}`, "The channel feed");
      if (!res.ok) throw new ToolError("FETCH_FAILED", `The feed answered ${res.status}.`, 502);
      const feed = parseChannelFeed(await res.text());
      out.push({
        channel: feed.channel ?? ref,
        channelId: id,
        videos: feed.entries.filter((e) => Date.parse(e.published) >= since).map((e) => ({ videoId: e.videoId, title: e.title, published: e.published, views: e.views, url: e.link })),
      });
    } catch (err) {
      out.push({ channel: ref, channelId: "", error: err instanceof Error ? err.message : String(err), videos: [] });
    }
  }
  const all = out.flatMap((c) => c.videos.map((v) => ({ ...v, channel: c.channel }))).sort((a, b) => (a.published < b.published ? 1 : -1));
  return { sinceDays: input.sinceDays, channels: out.map(({ videos, ...c }) => ({ ...c, newVideos: videos.length })), videos: all };
}

// ─── Wikipedia ────────────────────────────────────────────────────────

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

export async function wikiPageviews(input: { articles: string[]; project: string; days: number }) {
  const end = new Date(Date.now() - DAY);
  const start = new Date(end.getTime() - (input.days - 1) * DAY);
  const results = [];
  for (const raw of input.articles) {
    const title = raw.trim().replace(/ /g, "_");
    const res = await get(`${WIKI_BASE}/per-article/${input.project}/all-access/user/${encodeURIComponent(title)}/daily/${ymd(start)}00/${ymd(end)}00`, "Wikipedia");
    if (res.status === 404) {
      results.push({ article: raw, error: "No such article (check the exact title, it is case sensitive)." });
      continue;
    }
    if (!res.ok) {
      results.push({ article: raw, error: `Wikipedia answered ${res.status}.` });
      continue;
    }
    const body = (await res.json()) as { items?: { timestamp: string; views: number }[] };
    const points: DailyViews[] = (body.items ?? []).map((i) => ({ day: wikiDay(i.timestamp), views: i.views }));
    results.push({ article: raw, ...wikiTrend(points), daily: points.slice(-14) });
  }
  results.sort((a, b) => ("ratio" in a && "ratio" in b ? (b.ratio ?? 0) - (a.ratio ?? 0) : "ratio" in a ? -1 : 1));
  return { project: input.project, days: input.days, articles: results };
}

export async function wikiTop(input: { project: string; date?: string; limit: number; contains?: string }) {
  const d = input.date ? new Date(`${input.date}T00:00:00Z`) : new Date(Date.now() - DAY);
  if (Number.isNaN(d.getTime())) throw new ToolError("INVALID_DATE", "Use a date like 2026-12-28.", 400);
  const [y, m, day] = d.toISOString().slice(0, 10).split("-");
  const res = await get(`${WIKI_BASE}/top/${input.project}/all-access/${y}/${m}/${day}`, "Wikipedia");
  if (res.status === 404) throw new ToolError("NOT_READY", "That day's list is not out yet (it comes a day later). Try an earlier date.", 404);
  if (!res.ok) throw new ToolError("FETCH_FAILED", `Wikipedia answered ${res.status}.`, 502);
  const body = (await res.json()) as { items?: { articles?: { article: string; views: number; rank: number }[] }[] };
  const word = input.contains?.trim().toLowerCase();
  const list = (body.items?.[0]?.articles ?? [])
    .filter((a) => !NOT_A_TOPIC.test(a.article))
    .filter((a) => !word || a.article.toLowerCase().replace(/_/g, " ").includes(word))
    .slice(0, input.limit)
    .map((a) => ({ article: a.article.replace(/_/g, " "), views: a.views, rank: a.rank }));
  return { project: input.project, date: `${y}-${m}-${day}`, count: list.length, articles: list };
}

// ─── Title check (+ optional free-LLM ideas) ──────────────────────────

const IdeaSchema = z.object({ verdict: z.string().max(300), alternatives: z.array(z.string().max(100)).max(5) });

export async function titleCheck(input: { titles: string[]; keyword?: string; previous?: string[]; ai: boolean; audience?: string }) {
  const results = input.titles.map((t) => checkTitle(t, { keyword: input.keyword, previous: input.previous }));
  let ai: { verdict: string; alternatives: string[]; model: string } | null = null;
  if (input.ai) {
    const r = await askJson(
      `You help a YouTube creator pick a title. Judge clarity and honest curiosity for ${input.audience || "the channel's viewers"}. Never suggest misleading, shocking or clickbait wording, all caps, or claims the video may not support. Keep the language of the titles. Answer JSON: {"verdict": "one or two sentences on which title is strongest and why", "alternatives": ["up to 3 better titles, under 60 characters"]}`,
      `Titles:\n${input.titles.map((t, i) => `${i + 1}. ${t}`).join("\n")}${input.keyword ? `\nMain keyword: ${input.keyword}` : ""}`,
      IdeaSchema,
      0.4,
    );
    if (r.ok) ai = { ...r.data, alternatives: r.data.alternatives.filter((a) => checkTitle(a).checks.find((c) => c.id === "bait")!.ok), model: r.model };
  }
  return { results: [...results].sort((a, b) => b.score - a.score), ai };
}

// ─── Outliers (Data API: about 3 units per channel) ───────────────────

export async function ytOutliers(userId: string, input: { channel: string; videos: number; threshold: number }) {
  const key = await ownKey(userId);
  try {
    const info = await resolveChannel(key, input.channel);
    if (!info.uploadsPlaylist) return { channel: info.title, channelId: info.channelId, subscribers: info.subscribers, median: { short: null, long: null }, outliers: [], videos: [] };
    const vids = await latestVideos(key, info.uploadsPlaylist, input.videos);
    const r = outliers(vids.map((v) => ({ id: v.id, title: v.title, publishedAt: v.publishedAt, views: v.views, durationSec: v.durationSec, vertical: v.vertical })), new Date(), input.threshold);
    const row = (v: (typeof r.videos)[number]) => ({ videoId: v.id, title: v.title, format: v.format, published: v.publishedAt.slice(0, 10), views: v.views, ratio: v.ratio, url: `https://www.youtube.com/watch?v=${v.id}` });
    return {
      channel: info.title,
      channelId: info.channelId,
      subscribers: info.hiddenSubs ? null : info.subscribers,
      median: r.median,
      outliers: r.videos.filter((v) => v.outlier).map(row),
      videos: r.videos.map(row),
    };
  } catch (err) {
    if (err instanceof YoutubeError) throw new ToolError("YOUTUBE_ERROR", err.message, 502);
    throw err;
  }
}

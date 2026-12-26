import "server-only";

import { listYoutubeSnapshots, saveYoutubeSnapshot, type ConnectionRow } from "@kit/database";

import { decryptSecret } from "@/lib/shopify/crypto";

/**
 * Live Facebook Page numbers through the Graph API, with the Page token the
 * Connect > Facebook popup stored (it never expires).
 *
 * What a Page token gives (checked on the real GoFitment Page, 26 Dec 2026):
 * - Page: followers, likes, number of published posts.
 * - Videos and Reels: views, likes, comments (pages_read_engagement).
 * - Photos: likes, comments (pages_read_engagement).
 * - Every post with reactions, comments and shares: needs pages_read_user_content,
 *   granted only to Pages connected after it was added (26 Dec 2026); older
 *   connections fall back to photos + videos until they are reconnected.
 * - Views of non-video posts (post_media_view) and Page views come from Page
 *   Insights (read_insights), which Meta fills only for Pages with 100+ likes,
 *   about once a day. Below that the API answers with empty data, shown as "–".
 *
 * Growth: the API only returns "now", so one snapshot per day is kept in the
 * shared daily snapshot table (subscribers = followers, views = total video
 * views seen, videos = published posts).
 */

// FACEBOOK_GRAPH_BASE is a staging/test hook (a local stand-in server); unset in production.
const GRAPH = process.env.FACEBOOK_GRAPH_BASE || "https://graph.facebook.com/v21.0";
const TIMEOUT_MS = 15_000;

export class FacebookError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

export type PageInfo = {
  pageId: string;
  name: string;
  link: string;
  picture: string | null;
  followers: number;
  likes: number;
  posts: number | null;
};

export type PostKind = "reel" | "video" | "photo" | "link" | "post";

export type PostStat = {
  id: string;
  kind: PostKind;
  text: string;
  createdAt: string;
  url: string;
  thumb: string | null;
  /** Video plays, or Page Insights views for other posts; null when Meta gives none. */
  views: number | null;
  reactions: number;
  comments: number;
  shares: number | null;
};

export type Delta = { value: number; sinceDay: string } | null;

export type PageLive = {
  info: PageInfo;
  posts: PostStat[];
  /** false = an older connection without pages_read_user_content: only photos and videos are listed. */
  allPosts: boolean;
  /** Videos and Reels uploaded but not public yet (scheduled in Meta Business Suite, or drafts). Not in posts or totals. */
  scheduled: number;
  /** true when Meta returned any Insights number (Pages with 100+ likes). */
  insights: boolean;
  history: { day: string; followers: number; views: number }[];
  followersGain7: Delta;
  followersGain28: Delta;
  viewsGain7: Delta;
  viewsGain28: Delta;
  fetchedAt: number;
};

async function graph<T>(path: string, token: string): Promise<T> {
  const sep = path.includes("?") ? "&" : "?";
  let res: Response;
  try {
    res = await fetch(`${GRAPH}/${path}${sep}access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (err) {
    const timeout = err instanceof Error && err.name === "TimeoutError";
    throw new FacebookError(timeout ? "Facebook did not answer in 15 seconds. Try again." : "Could not reach Facebook.");
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
  if (!res.ok || body?.error) {
    const code = body?.error?.code;
    if (code === 190) throw new FacebookError("Facebook no longer accepts this Page's sign-in. Reconnect the Page from the header.", code);
    throw new FacebookError((body?.error?.message ?? `Facebook answered ${res.status}.`).replace(/access_token=[^&\s]+/g, "access_token=***").slice(0, 200), code);
  }
  return body as T;
}

type Summary = { summary?: { total_count?: number } };
type RawVideo = {
  id: string;
  title?: string;
  description?: string;
  created_time: string;
  permalink_url?: string;
  length?: number;
  views?: number;
  /** false = uploaded and scheduled (Meta Business Suite) or a draft: not public yet. */
  published?: boolean;
  picture?: string;
  likes?: Summary;
  comments?: Summary;
};
type RawPhoto = { id: string; created_time: string; link?: string; name?: string; images?: { source: string; width: number }[]; likes?: Summary; comments?: Summary };
type RawInsight = { name: string; values?: { value?: number | Record<string, number> }[] };
type RawPost = {
  id: string;
  message?: string;
  created_time: string;
  permalink_url?: string;
  full_picture?: string;
  status_type?: string;
  shares?: { count?: number };
  reactions?: Summary;
  comments?: Summary;
  attachments?: { data?: { media_type?: string; type?: string; target?: { id?: string }; title?: string }[] };
  insights?: { data?: RawInsight[] };
};

const fbUrl = (u: string | undefined, fallback: string) => (!u ? fallback : u.startsWith("http") ? u : `https://www.facebook.com${u}`);
const total = (s?: Summary) => s?.summary?.total_count ?? 0;

/** A Reel is a short vertical video posted through Reels; the API shows it as /reel/ in its link. */
function videoKind(v: RawVideo): PostKind {
  return (v.permalink_url ?? "").includes("/reel/") ? "reel" : "video";
}

export function insightValue(ins: RawInsight[] | undefined, name: string): number | null {
  const v = ins?.find((i) => i.name === name)?.values?.[0]?.value;
  return typeof v === "number" ? v : null;
}

/**
 * Join the Page's posts with its videos: a video post carries the video id in
 * its attachment, which is where the play count lives. Videos that are not in
 * the post list (Reels often are not) are added as their own rows.
 */
export function mergePosts(posts: RawPost[], videos: RawVideo[], photos: RawPhoto[]): { rows: PostStat[]; insights: boolean } {
  const byVideo = new Map(videos.map((v) => [v.id, v]));
  const used = new Set<string>();
  let insights = false;
  const rows: PostStat[] = posts.map((p) => {
    const att = p.attachments?.data?.[0];
    const vid = att?.target?.id ? byVideo.get(att.target.id) : undefined;
    if (vid) used.add(vid.id);
    const seen = insightValue(p.insights?.data, "post_media_view");
    if (seen != null) insights = true;
    const kind: PostKind = vid ? videoKind(vid) : att?.media_type === "photo" || p.status_type === "added_photos" ? "photo" : att?.media_type === "link" || p.status_type === "shared_story" ? "link" : "post";
    return {
      id: p.id,
      kind,
      text: (p.message ?? att?.title ?? vid?.description ?? "").trim(),
      createdAt: p.created_time,
      url: fbUrl(p.permalink_url, `https://www.facebook.com/${p.id}`),
      thumb: p.full_picture ?? vid?.picture ?? null,
      views: vid?.views ?? seen,
      reactions: total(p.reactions),
      comments: total(p.comments),
      shares: p.shares?.count ?? 0,
    };
  });
  for (const v of videos) {
    if (used.has(v.id)) continue;
    rows.push({
      id: v.id,
      kind: videoKind(v),
      text: (v.description ?? v.title ?? "").trim(),
      createdAt: v.created_time,
      url: fbUrl(v.permalink_url, `https://www.facebook.com/${v.id}`),
      thumb: v.picture ?? null,
      views: v.views ?? null,
      reactions: total(v.likes),
      comments: total(v.comments),
      shares: null,
    });
  }
  // Photos only when the full post list was not readable (older connection).
  if (!posts.length) {
    for (const ph of photos) {
      rows.push({
        id: ph.id,
        kind: "photo",
        text: (ph.name ?? "").trim(),
        createdAt: ph.created_time,
        url: ph.link ?? `https://www.facebook.com/${ph.id}`,
        thumb: [...(ph.images ?? [])].sort((a, b) => a.width - b.width).find((i) => i.width >= 160)?.source ?? null,
        views: null,
        reactions: total(ph.likes),
        comments: total(ph.comments),
        shares: null,
      });
    }
  }
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return { rows, insights };
}

/** Public videos vs ones uploaded for later (published: false). A missing flag counts as public. */
export function splitScheduled<T extends { published?: boolean }>(videos: T[]): { live: T[]; later: T[] } {
  return { live: videos.filter((v) => v.published !== false), later: videos.filter((v) => v.published === false) };
}

const POST_FIELDS =
  "id,message,created_time,permalink_url,full_picture,status_type,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),attachments{media_type,type,title,target{id}}";
const VIDEO_FIELDS = "id,title,description,created_time,permalink_url,length,views,published,picture,likes.summary(total_count).limit(0),comments.summary(total_count).limit(0)";
const PHOTO_FIELDS = "id,created_time,link,name,images,likes.summary(total_count).limit(0),comments.summary(total_count).limit(0)";

/** Missing permission (#10 / #200) or an unknown metric (#100): read less instead of failing. */
const isPermission = (e: unknown) => e instanceof FacebookError && (e.code === 10 || e.code === 200 || e.code === 100);

async function readPosts(pageId: string, token: string, limit: number): Promise<RawPost[] | null> {
  try {
    const d = await graph<{ data?: RawPost[] }>(`${pageId}/published_posts?limit=${limit}&fields=${POST_FIELDS},insights.metric(post_media_view)`, token);
    return d.data ?? [];
  } catch (err) {
    if (!isPermission(err)) throw err;
  }
  try {
    const d = await graph<{ data?: RawPost[] }>(`${pageId}/published_posts?limit=${limit}&fields=${POST_FIELDS}`, token);
    return d.data ?? [];
  } catch (err) {
    if (isPermission(err)) return null;
    throw err;
  }
}

export async function fetchPage(pageId: string, token: string, limit = 50): Promise<{ info: PageInfo; posts: PostStat[]; allPosts: boolean; insights: boolean; scheduled: number }> {
  const page = await graph<{ id: string; name: string; link?: string; followers_count?: number; fan_count?: number; picture?: { data?: { url?: string } }; published_posts?: Summary }>(
    `${pageId}?fields=id,name,link,followers_count,fan_count,picture.type(large){url},published_posts.limit(0).summary(total_count)`,
    token,
  ).catch(async (err) => {
    // published_posts summary needs the newer permission: ask without it.
    if (!isPermission(err)) throw err;
    return graph<{ id: string; name: string; link?: string; followers_count?: number; fan_count?: number; picture?: { data?: { url?: string } } }>(
      `${pageId}?fields=id,name,link,followers_count,fan_count,picture.type(large){url}`,
      token,
    );
  });
  const [posts, allVideos] = await Promise.all([
    readPosts(pageId, token, limit),
    graph<{ data?: RawVideo[] }>(`${pageId}/videos?limit=${limit}&fields=${VIDEO_FIELDS}`, token).then((d) => d.data ?? []),
  ]);
  // The video list also holds Reels uploaded for later (created_time = upload day, 0 views): keep them out.
  const { live: videos, later } = splitScheduled(allVideos);
  const photos = posts ? [] : await graph<{ data?: RawPhoto[] }>(`${pageId}/photos?type=uploaded&limit=${limit}&fields=${PHOTO_FIELDS}`, token).then((d) => d.data ?? []);
  const { rows, insights } = mergePosts(posts ?? [], videos, photos);
  return {
    info: {
      pageId: page.id,
      name: page.name,
      link: page.link ?? `https://www.facebook.com/${page.id}`,
      picture: page.picture?.data?.url ?? null,
      followers: page.followers_count ?? 0,
      likes: page.fan_count ?? 0,
      posts: "published_posts" in page ? (page as { published_posts?: Summary }).published_posts?.summary?.total_count ?? null : null,
    },
    posts: rows.slice(0, limit),
    allPosts: posts != null,
    insights,
    scheduled: later.length,
  };
}

/** Today in Dhaka as YYYY-MM-DD (the owner's day, same as the rest of the CRM). */
function dayKey(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(Date.now() - offsetDays * 86_400_000));
}

function deltaFrom(history: { day: string; followers: number; views: number }[], field: "followers" | "views", now: number, daysBack: number): Delta {
  const target = dayKey(daysBack);
  const base = [...history].reverse().find((h) => h.day <= target);
  return base ? { value: now - base[field], sinceDay: base.day } : null;
}

export const videoViews = (posts: PostStat[]) => posts.reduce((a, p) => a + (p.kind === "reel" || p.kind === "video" ? p.views ?? 0 : 0), 0);

const cache = new Map<string, { at: number; value: PageLive }>();
const CACHE_MS = 60_000;

/** Fetch the Page now, keep today's snapshot, and work out the growth. Cached for a minute. */
export async function loadFacebookPage(conn: ConnectionRow): Promise<{ ok: true; data: PageLive } | { ok: false; error: string }> {
  const hit = cache.get(conn.id);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, data: hit.value };
  try {
    const token = conn.secret ? decryptSecret(conn.secret) : null;
    if (!token || !conn.externalId) return { ok: false, error: "This connection has no Page token. Reconnect the Page." };
    const { info, posts, allPosts, insights, scheduled } = await fetchPage(conn.externalId, token);
    const views = videoViews(posts);
    await saveYoutubeSnapshot({ connectionId: conn.id, day: dayKey(), subscribers: info.followers, views, videos: info.posts ?? posts.length });
    const rows = await listYoutubeSnapshots(conn.id, dayKey(120));
    const history = rows.map((r) => ({ day: r.day, followers: r.subscribers, views: r.views }));
    const value: PageLive = {
      info,
      posts,
      allPosts,
      insights,
      scheduled,
      history,
      followersGain7: deltaFrom(history, "followers", info.followers, 7),
      followersGain28: deltaFrom(history, "followers", info.followers, 28),
      viewsGain7: deltaFrom(history, "views", views, 7),
      viewsGain28: deltaFrom(history, "views", views, 28),
      fetchedAt: Date.now(),
    };
    cache.set(conn.id, { at: Date.now(), value });
    return { ok: true, data: value };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not load the Page." };
  }
}

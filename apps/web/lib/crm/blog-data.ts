import "server-only";

import {
  getBlogPlan,
  listBlogContents,
  listBlogImages,
  listBlogResults,
  listBlogStages,
  listBlogTopics,
  listConnections,
  type BlogContentRow,
  type BlogImageRow,
  type BlogResultRow,
  type BlogScope,
  type BlogStageRow,
  type BlogTopicRow,
} from "@kit/database";

import { adminTool } from "@/lib/leads/gofitment-admin";
import { localMonth, monthSlots, nextSlots, progressOf, slugOfBlogUrl, sortTopics, weekCompare, writingStarts, type PlanShape } from "@/lib/crm/blog-rules";
import { planOf } from "@/lib/crm/blog";
import { accessTokenFor, GoogleError, openGrant } from "@/lib/crm/google";

/**
 * Everything the Blog page shows, read by the CRM itself so the page is right
 * while the Mac sleeps. Each outside read (site feed, install clicks, Google)
 * fails on its own and says so; a failed read is never shown as 0.
 */

export type Read<T> = { state: "ok"; value: T; source?: string; at: string } | { state: "failed"; error: string; at: string } | { state: "absent"; why: string };

export type FeedArticle = { slug: string; url: string; title: string; keyword: string | null; published: string | null; minutes: number | null; cover: string | null; links: Partial<Record<"side" | "top" | "mid" | "end", string>> };
export type ClickRow = { code: string; humanClicks: number; totalClicks: number; lastClickedAt: string | null };
export type GoogleRow = { page: string; date: string; impressions: number; clicks: number; position: number };

export type BlogArticle = {
  slug: string;
  title: string;
  topic: BlogTopicRow | null;
  feed: FeedArticle | null;
  stages: BlogStageRow[];
  progress: ReturnType<typeof progressOf>;
  content: Pick<BlogContentRow, "title" | "updatedAt"> | null;
  images: BlogImageRow[];
  results: BlogResultRow[];
  /** The slot this article is planned for (open topics only), and the day its writing starts. */
  plannedFor: string | null;
  writingFrom: string | null;
};

export type BlogData = {
  plan: PlanShape & { exists: boolean };
  topics: BlogTopicRow[];
  articles: BlogArticle[];
  next: { at: string; slug: string | null; title: string | null } | null;
  month: { done: number; planned: number; label: string };
  feed: Read<FeedArticle[]>;
  clicks: Read<ClickRow[]>;
  google: Read<GoogleRow[]>;
  /** The workspace's site, or null when none is connected. */
  site: string | null;
  now: string;
};

const TTL = 15 * 60_000;
const cache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v as T;
  const v = await fn();
  // Failures are kept only a minute, so a fixed source shows up soon.
  cache.set(key, { at: (v as { state?: string })?.state === "failed" ? Date.now() - TTL + 60_000 : Date.now(), v });
  return v;
}

/** The workspace's own site, from its Search Console property: sc-domain:x.com -> https://x.com, a URL prefix as it is. */
export function siteOf(gsc: string | null | undefined): string | null {
  if (!gsc) return null;
  if (gsc.startsWith("sc-domain:")) return `https://${gsc.slice(10).replace(/\/+$/, "")}`;
  const m = gsc.match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1]!.toLowerCase() : null;
}

/** Install clicks come from the GoFitment admin, so they belong to gofitment.com only. */
const CLICKS_SITE = "https://gofitment.com";

export async function siteFor(userId: string, workspaceId: string): Promise<string | null> {
  const conn = (await listConnections(userId, { workspaceId })).find((c) => c.provider === "google");
  return siteOf((conn?.config as { gsc?: string } | null)?.gsc);
}

async function readFeed(SITE: string | null): Promise<Read<FeedArticle[]>> {
  if (!SITE) return { state: "absent", why: "No site is connected to this workspace (connect Search Console)." };
  const at = new Date().toISOString();
  try {
    const r = await fetch(`${SITE}/blog/feed.json`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as unknown;
      const list = (Array.isArray(j) ? j : ((j as { articles?: unknown[] }).articles ?? [])) as Record<string, unknown>[];
      return {
        state: "ok",
        source: "feed.json",
        at,
        value: list
          .filter((a) => typeof a.slug === "string")
          .map((a) => ({
            slug: String(a.slug),
            url: String(a.url ?? `${SITE}/blog/${a.slug}/`),
            title: String(a.title ?? a.slug),
            keyword: typeof a.keyword === "string" ? a.keyword : null,
            published: typeof a.published === "string" ? a.published : null,
            minutes: typeof a.minutes === "number" ? a.minutes : null,
            cover: typeof a.cover === "string" ? a.cover : null,
            links: (a.links ?? {}) as FeedArticle["links"],
          })),
      };
    }
    if (r.status !== 404) return { state: "failed", error: `The site answered ${r.status} for its blog feed.`, at };
    // No feed yet: the sitemap still lists the articles (title from the slug, the rest unknown).
    const sm = await fetch(`${SITE}/sitemap.xml`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!sm.ok) return { state: "failed", error: `The site answered ${sm.status} for its sitemap.`, at };
    const urls = [...(await sm.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!).filter((u) => slugOfBlogUrl(u));
    return {
      state: "ok",
      source: "sitemap.xml",
      at,
      value: urls.map((u) => {
        const slug = slugOfBlogUrl(u)!;
        return { slug, url: u, title: slug.replace(/-/g, " "), keyword: null, published: null, minutes: null, cover: null, links: {} };
      }),
    };
  } catch {
    return { state: "failed", error: "The site did not answer in time.", at };
  }
}

async function readClicks(site: string | null): Promise<Read<ClickRow[]>> {
  if (site !== CLICKS_SITE) return { state: "absent", why: "Install clicks are counted for gofitment.com only." };
  const at = new Date().toISOString();
  const r = await adminTool<{ code: string; humanClicks?: number; totalClicks?: number; lastClickedAt?: string | null; campaign?: string }[]>("campaign_links_list", {}, 20_000);
  if (!r.ok) return { state: "failed", error: r.error.includes("not connected") ? "GoFitment admin is not connected here." : "The GoFitment admin did not answer.", at };
  return {
    state: "ok",
    at,
    value: r.data.filter((l) => l.campaign === "blog_cta").map((l) => ({ code: l.code, humanClicks: l.humanClicks ?? 0, totalClicks: l.totalClicks ?? 0, lastClickedAt: l.lastClickedAt ?? null })),
  };
}

async function readGoogle(userId: string, workspaceId: string): Promise<Read<GoogleRow[]>> {
  const at = new Date().toISOString();
  const conn = (await listConnections(userId, { workspaceId })).find((c) => c.provider === "google");
  const site = (conn?.config as { gsc?: string } | null)?.gsc;
  if (!conn || !site) return { state: "absent", why: "Search Console is not connected to this workspace." };
  if (!conn.secret) return { state: "failed", error: "The Google connection has no grant; connect it again.", at };
  try {
    const token = await accessTokenFor(openGrant(conn.secret));
    const end = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const start = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
    const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: start, endDate: end, dimensions: ["page", "date"], dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "contains", expression: "/blog/" }] }], rowLimit: 5000 }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const j = (await res.json().catch(() => null)) as { rows?: { keys: string[]; clicks: number; impressions: number; position: number }[]; error?: { message?: string } } | null;
    if (!res.ok) return { state: "failed", error: j?.error?.message?.slice(0, 160) ?? `Google answered ${res.status}.`, at };
    return { state: "ok", at, value: (j?.rows ?? []).map((r) => ({ page: r.keys[0] ?? "", date: r.keys[1] ?? "", impressions: r.impressions, clicks: r.clicks, position: r.position })) };
  } catch (e) {
    return { state: "failed", error: e instanceof GoogleError ? e.message : "Google did not answer in time.", at };
  }
}

export async function loadBlog(scope: BlogScope, now = new Date()): Promise<BlogData> {
  const plan = planOf(await getBlogPlan(scope));
  const site = await siteFor(scope.userId, scope.workspaceId);
  const topics = sortTopics(await listBlogTopics(scope));
  const ids = topics.map((t) => t.id);
  const [stages, contents, images, results, feed, clicks, google] = await Promise.all([
    listBlogStages(ids),
    listBlogContents(ids),
    listBlogImages(ids),
    listBlogResults(ids),
    cached(`blog-feed:${site}`, () => readFeed(site)),
    cached(`blog-clicks:${site}`, () => readClicks(site)),
    cached(`blog-gsc:${scope.workspaceId}`, () => readGoogle(scope.userId, scope.workspaceId)),
  ]);

  const feedList = feed.state === "ok" ? feed.value : [];
  // The next slots go to the article closest to done: ready, then being written, then the topic list in its order.
  const rank: Record<string, number> = { ready: 0, writing: 1, next: 2 };
  const open = topics.filter((t) => t.status in rank).sort((a, b) => rank[a.status]! - rank[b.status]!);
  const slots = plan.enabled ? nextSlots(plan, now, open.length + 1) : [];
  const slotOf = new Map(open.map((t, i) => [t.id, slots[i] ?? null]));

  const bySlug = new Map<string, BlogArticle>();
  for (const t of topics) {
    const st = stages.filter((s) => s.topicId === t.id);
    const c = contents.find((x) => x.topicId === t.id);
    const slot = slotOf.get(t.id) ?? null;
    bySlug.set(t.slug, {
      slug: t.slug,
      title: c?.title ?? t.title,
      topic: t,
      feed: feedList.find((f) => f.slug === t.slug) ?? null,
      stages: st,
      progress: progressOf(st),
      content: c ? { title: c.title, updatedAt: c.updatedAt } : null,
      images: images.filter((i) => i.topicId === t.id),
      results: results.filter((r) => r.topicId === t.id),
      plannedFor: slot ? slot.toISOString() : null,
      writingFrom: slot ? writingStarts(slot, plan.timezone) : null,
    });
  }
  // Articles already on the site that the line never tracked (the first nine) are shown as live, read only.
  for (const f of feedList) {
    if (bySlug.has(f.slug)) {
      bySlug.get(f.slug)!.feed = f;
      continue;
    }
    bySlug.set(f.slug, { slug: f.slug, title: f.title, topic: null, feed: f, stages: [], progress: progressOf([]), content: null, images: [], results: [], plannedFor: null, writingFrom: null });
  }

  const nextTopic = open[0] ?? null;
  const month = localMonth(now, plan.timezone);
  const liveThisMonth = [...bySlug.values()].filter((a) => {
    const d = a.topic?.liveAt ? localMonth(a.topic.liveAt, plan.timezone) : a.feed?.published?.slice(0, 7);
    return d === month;
  }).length;
  return {
    plan,
    topics,
    articles: [...bySlug.values()],
    next: slots[0] ? { at: slots[0].toISOString(), slug: nextTopic?.slug ?? null, title: nextTopic ? (bySlug.get(nextTopic.slug)?.title ?? nextTopic.title) : null } : null,
    month: { done: liveThisMonth, planned: plan.enabled ? monthSlots(plan, now).length : 0, label: new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: plan.timezone }).format(now) },
    feed,
    clicks,
    google,
    site,
    now: now.toISOString(),
  };
}

/** Google per article: last 7 days up to Google's last day, and the 7 before. Empty = Google showed it nowhere yet. */
export function googleFor(rows: GoogleRow[], url: string) {
  const path = url.replace(/^https?:\/\/[^/]+/, "").replace(/\/?$/, "/");
  const mine = rows.filter((r) => r.page.replace(/^https?:\/\/[^/]+/, "").replace(/\/?$/, "/") === path);
  return weekCompare(mine);
}

export function lastGoogleDay(rows: GoogleRow[]): string | null {
  return rows.map((r) => r.date).sort().at(-1) ?? null;
}

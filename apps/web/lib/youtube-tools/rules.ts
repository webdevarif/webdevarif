/**
 * YouTube research tools, pure parts (no I/O; tested in
 * tests/youtube-tools.test.ts): autocomplete and RSS parsing, Wikipedia
 * trend maths, the title check and the outlier ratio.
 */

// ─── Autocomplete ─────────────────────────────────────────────────────

/** The suggest endpoint answers JSONP: window.google.ac.h(["q",[["s",0,[512]],…],{…}]). */
export function parseSuggest(body: string): string[] {
  const start = body.indexOf("(");
  const end = body.lastIndexOf(")");
  const json = start >= 0 && end > start ? body.slice(start + 1, end) : body;
  try {
    const data = JSON.parse(json) as unknown[];
    const list = Array.isArray(data[1]) ? (data[1] as unknown[]) : [];
    return list.map((x) => (Array.isArray(x) ? String(x[0]) : String(x))).filter((s) => s.trim().length > 0);
  } catch {
    return [];
  }
}

export const EXPAND_SUFFIXES = "abcdefghijklmnopqrstuvwxyz".split("");
export const QUESTION_PREFIXES = ["how", "why", "what", "is", "can", "does"];

/** Queries to ask for an expanded search: the seed, "seed a".."seed z", and "why seed"…, capped. */
export function expandQueries(seed: string, mode: "none" | "letters" | "questions" | "both", max = 40): string[] {
  const s = seed.trim().replace(/\s+/g, " ");
  const out = [s];
  if (mode === "letters" || mode === "both") out.push(...EXPAND_SUFFIXES.map((l) => `${s} ${l}`));
  if (mode === "questions" || mode === "both") out.push(...QUESTION_PREFIXES.map((q) => `${q} ${s}`));
  return [...new Set(out)].slice(0, max);
}

/** Merges suggestion lists: each phrase once, with how many expansions returned it (more = stronger). */
export function mergeSuggestions(lists: { query: string; items: string[] }[], seed: string): { phrase: string; hits: number; firstRank: number }[] {
  const by = new Map<string, { phrase: string; hits: number; firstRank: number }>();
  const seedL = seed.trim().toLowerCase();
  for (const l of lists) {
    l.items.forEach((p, i) => {
      const k = p.trim().toLowerCase();
      if (!k || k === seedL) return;
      const cur = by.get(k);
      if (cur) {
        cur.hits += 1;
        cur.firstRank = Math.min(cur.firstRank, i);
      } else by.set(k, { phrase: p.trim(), hits: 1, firstRank: i });
    });
  }
  return [...by.values()].sort((a, b) => b.hits - a.hits || a.firstRank - b.firstRank || a.phrase.localeCompare(b.phrase));
}

// ─── RSS ──────────────────────────────────────────────────────────────

export type FeedEntry = { videoId: string; title: string; published: string; views: number | null; link: string };

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1]!.trim()) : null;
};
const attr = (xml: string, name: string, a: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*\\s${a}="([^"]*)"`));
  return m ? decodeXml(m[1]!) : null;
};
export function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

/** A channel's public feed (the latest 15 uploads): title of the channel and each entry. */
export function parseChannelFeed(xml: string): { channel: string | null; entries: FeedEntry[] } {
  const head = xml.split("<entry>")[0] ?? "";
  const entries = xml
    .split("<entry>")
    .slice(1)
    .map((e) => {
      const videoId = tag(e, "yt:videoId") ?? "";
      const views = attr(e, "media:statistics", "views");
      return {
        videoId,
        title: tag(e, "title") ?? "",
        published: tag(e, "published") ?? "",
        views: views != null && views !== "" ? Number(views) : null,
        link: attr(e, "link", "href") ?? `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter((e) => e.videoId);
  return { channel: tag(head, "title"), entries };
}

// ─── Wikipedia ────────────────────────────────────────────────────────

export type DailyViews = { day: string; views: number };

/** Interest trend from daily pageviews: the last 7 days against the 28 before, and the peak. */
export function wikiTrend(points: DailyViews[]): { last7: number; prev28: number; ratio: number | null; peak: DailyViews | null; total: number } {
  const s = [...points].sort((a, b) => (a.day < b.day ? -1 : 1));
  const avg = (xs: DailyViews[]) => (xs.length ? xs.reduce((a, b) => a + b.views, 0) / xs.length : 0);
  const last = s.slice(-7);
  const prev = s.slice(-35, -7);
  const last7 = Math.round(avg(last));
  const prev28 = Math.round(avg(prev));
  const peak = s.reduce<DailyViews | null>((m, p) => (!m || p.views > m.views ? p : m), null);
  return { last7, prev28, ratio: prev.length && prev28 > 0 ? Math.round((avg(last) / avg(prev)) * 100) / 100 : null, peak, total: s.reduce((a, b) => a + b.views, 0) };
}

/** Wikimedia's day key "2026120100" → "2026-12-01". */
export const wikiDay = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;

/** Pages that are never topics (Main Page, Special:, search…). */
export const NOT_A_TOPIC = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Talk:|Template:|Category:|প্রধান_পাতা|বিশেষ:|উইকিপিডিয়া:|-$)/;

// ─── Title check ──────────────────────────────────────────────────────

/** YouTube cuts titles in search and suggestions around here on phones. */
export const MOBILE_TITLE_CHARS = 60;
export const MAX_TITLE_CHARS = 100;
const BAIT = /\b(shocking|shocked|you won'?t believe|insane|gone wrong|must see|unbelievable|destroyed|exposed|terrifying)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;

const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);

export function jaccard(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter += 1;
  return inter / (A.size + B.size - inter);
}

export type TitleCheck = {
  title: string;
  chars: number;
  words: number;
  score: number;
  checks: { id: string; ok: boolean; note: string }[];
  closestPrevious: { title: string; similarity: number } | null;
};

/**
 * Rule checks for one title: length (whole on a phone), a number or a
 * concrete detail, the keyword early, no all-caps shouting, no misleading
 * bait words, not a near-copy of a past title. Score 0-100 = share of
 * checks passed (keyword and previous-title checks only when given).
 */
export function checkTitle(title: string, opts: { keyword?: string; previous?: string[] } = {}): TitleCheck {
  const t = title.trim().replace(/\s+/g, " ");
  const chars = [...t].length;
  const words = t.split(" ").filter(Boolean).length;
  const capsWords = t.split(" ").filter((w) => w.length > 3 && /\p{Lu}/u.test(w) && w === w.toUpperCase()).length;
  const checks: TitleCheck["checks"] = [
    { id: "length", ok: chars >= 15 && chars <= MOBILE_TITLE_CHARS, note: chars > MOBILE_TITLE_CHARS ? `${chars} characters: phones cut it after about ${MOBILE_TITLE_CHARS}` : chars < 15 ? `${chars} characters: too short to say what the video is` : `${chars} characters` },
    { id: "max", ok: chars <= MAX_TITLE_CHARS, note: chars > MAX_TITLE_CHARS ? `YouTube refuses titles over ${MAX_TITLE_CHARS} characters` : "within YouTube's limit" },
    { id: "concrete", ok: /\p{Nd}/u.test(t) || /[$€£৳%]/.test(t), note: /\p{Nd}/u.test(t) ? "has a number" : "no number or price: concrete details usually help" },
    { id: "caps", ok: capsWords <= 1, note: capsWords > 1 ? `${capsWords} all-caps words` : "no shouting" },
    { id: "bait", ok: !BAIT.test(t), note: BAIT.test(t) ? "bait word: YouTube treats misleading titles as spam" : "no bait words" },
    { id: "emoji", ok: !EMOJI.test(t), note: EMOJI.test(t) ? "has an emoji (fine for Shorts, distracting in search)" : "no emoji" },
  ];
  if (opts.keyword?.trim()) {
    const k = opts.keyword.trim().toLowerCase();
    const at = t.toLowerCase().indexOf(k);
    checks.push({ id: "keyword", ok: at >= 0 && at < 40, note: at < 0 ? `"${opts.keyword}" is not in the title` : at < 40 ? "keyword early" : "keyword appears late (after 40 characters)" });
  }
  let closestPrevious: TitleCheck["closestPrevious"] = null;
  if (opts.previous?.length) {
    for (const p of opts.previous) {
      const sim = jaccard(t, p);
      if (!closestPrevious || sim > closestPrevious.similarity) closestPrevious = { title: p, similarity: Math.round(sim * 100) / 100 };
    }
    const close = (closestPrevious?.similarity ?? 0) >= 0.6;
    checks.push({ id: "fresh", ok: !close, note: close ? `very close to "${closestPrevious!.title}"` : "not a copy of a past title" });
  }
  const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);
  return { title: t, chars, words, score, checks, closestPrevious };
}

// ─── Outliers ─────────────────────────────────────────────────────────

export type OutlierInput = { id: string; title: string; publishedAt: string; views: number; durationSec: number; vertical?: boolean | null };
export type Outlier = OutlierInput & { format: "short" | "long"; ageDays: number; ratio: number | null; outlier: boolean };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Views against the channel's own median for the same format (Shorts apart).
 * Videos younger than `minAgeDays` are listed but not judged (they are
 * still climbing). Outlier = at least `threshold` times the median.
 */
export function outliers(videos: OutlierInput[], now: Date, threshold = 3, minAgeDays = 3): { videos: Outlier[]; median: { short: number | null; long: number | null } } {
  const rows = videos.map((v) => ({
    ...v,
    format: (v.durationSec > 0 && (v.vertical === true ? v.durationSec <= 180 : v.vertical === false ? false : v.durationSec <= 60) ? "short" : "long") as "short" | "long",
    ageDays: Math.max(0, Math.floor((now.getTime() - Date.parse(v.publishedAt)) / 86_400_000)),
  }));
  const med = {
    short: median(rows.filter((r) => r.format === "short" && r.ageDays >= minAgeDays).map((r) => r.views)),
    long: median(rows.filter((r) => r.format === "long" && r.ageDays >= minAgeDays).map((r) => r.views)),
  };
  const out = rows.map((r) => {
    const m = med[r.format];
    const ratio = r.ageDays >= minAgeDays && m ? Math.round((r.views / m) * 100) / 100 : null;
    return { ...r, ratio, outlier: ratio != null && ratio >= threshold };
  });
  out.sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
  return { videos: out, median: med };
}

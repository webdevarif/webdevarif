/**
 * Channel growth rules, pure (no I/O; tested in tests/channel-growth.test.ts).
 *
 * - Views at 48 hours and 7 days come from the daily points the CRM keeps
 *   per video (the API only gives "now"). Videos published before tracking
 *   started have no early points: they fall back to lifetime views, marked.
 * - The micro-niche verdict compares each micro-niche with the channel's own
 *   median, Shorts and long videos apart (their view counts differ by an
 *   order of magnitude), and says grow / keep / test more / drop.
 * - The phone ledger follows YouTube's rule that one number verifies at most
 *   2 channels a year.
 */

export const SHORT_MAX_SEC = 60;
/** YouTube Shorts can run up to 3 minutes (since Oct 2024). */
export const SHORT_MAX_VERTICAL_SEC = 180;
export type Format = "short" | "long";
/** A vertical video up to 3 minutes is a Short; without the aspect (older rows), up to 60 s. */
export const formatOf = (durationSec: number, vertical?: boolean | null): Format =>
  durationSec > 0 && (vertical === true ? durationSec <= SHORT_MAX_VERTICAL_SEC : vertical === false ? false : durationSec <= SHORT_MAX_SEC) ? "short" : "long";

export type Point = { day: string; views: number };

const DAY_MS = 86_400_000;
const dayStr = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Calendar day (UTC date of the CRM's day key) plus n days. */
export const addDays = (day: string, n: number) => dayStr(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS);

/**
 * Views a video had about `days` days after it went up: the first daily
 * point on or after that day, if the tracking started early enough (the
 * first point is no later than that day + 1). Null when it is not old
 * enough yet or tracking started too late.
 */
export function viewsAfter(points: Point[], publishedDay: string, days: number, today: string): number | null {
  const target = addDays(publishedDay, days);
  if (target > today) return null;
  const sorted = [...points].sort((a, b) => (a.day < b.day ? -1 : 1));
  if (!sorted.length || sorted[0]!.day > addDays(target, 1)) return null;
  const hit = sorted.find((p) => p.day >= target);
  return hit ? hit.views : null;
}

export type VideoGrowth = {
  videoId: string;
  title: string;
  publishedDay: string;
  format: Format;
  microNiche: string | null;
  views: number;
  views48h: number | null;
  views7d: number | null;
  ageDays: number;
  /** Average % of the video watched (YouTube Analytics), when connected. */
  avgViewPct: number | null;
};

export function videoGrowth(
  v: { videoId: string; title: string; publishedAt: string; durationSec: number; vertical?: boolean | null; microNiche: string | null; views: number; avgViewPct?: number | null },
  points: Point[],
  today: string,
): VideoGrowth {
  const publishedDay = v.publishedAt.slice(0, 10);
  return {
    videoId: v.videoId,
    title: v.title,
    publishedDay,
    format: formatOf(v.durationSec, v.vertical),
    microNiche: v.microNiche,
    views: v.views,
    views48h: viewsAfter(points, publishedDay, 2, today),
    views7d: viewsAfter(points, publishedDay, 7, today),
    ageDays: Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${publishedDay}T00:00:00Z`)) / DAY_MS)),
    avgViewPct: v.avgViewPct ?? null,
  };
}

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** The number a video is judged by: 7-day views when measured, else lifetime views of a video at least 7 days old. */
export function scoreOf(g: VideoGrowth): { value: number; measured: boolean } | null {
  if (g.views7d != null) return { value: g.views7d, measured: true };
  if (g.ageDays >= 7) return { value: g.views, measured: false };
  return null;
}

export type Verdict = "grow" | "keep" | "test_more" | "drop";
export const VERDICT_LABEL: Record<Verdict, string> = { grow: "Grow it", keep: "Keep going", test_more: "Test more", drop: "Drop it" };

/** Starting thresholds; the owner can tune them later. */
export const MIN_VIDEOS = 3;
export const MIN_VIDEOS_TO_DROP = 5;
export const GROW_RATIO = 1.5;
export const DROP_RATIO = 0.5;

export function verdictOf(n: number, ratio: number | null): Verdict {
  if (n < MIN_VIDEOS || ratio == null) return "test_more";
  if (ratio >= GROW_RATIO) return "grow";
  if (ratio <= DROP_RATIO && n >= MIN_VIDEOS_TO_DROP) return "drop";
  return "keep";
}

export type NicheRow = {
  microNiche: string | null;
  format: Format;
  videos: number;
  median: number | null;
  ratio: number | null;
  /** True when every number in it is a measured 7-day count. */
  measured: boolean;
  /** Median average-%-watched of its videos (YouTube Analytics), null when not connected. */
  retention: number | null;
  verdict: Verdict;
};

/**
 * One row per micro-niche and format: how many judged videos, their median,
 * the ratio to the channel median of the same format, and the verdict.
 * Untagged videos form their own row (microNiche null) and get no verdict
 * beyond "test more".
 */
export function nicheReport(videos: VideoGrowth[]): { rows: NicheRow[]; channelMedian: Record<Format, number | null> } {
  const judged = videos.map((v) => ({ v, s: scoreOf(v) })).filter((x): x is { v: VideoGrowth; s: { value: number; measured: boolean } } => !!x.s);
  const channelMedian: Record<Format, number | null> = {
    short: median(judged.filter((x) => x.v.format === "short").map((x) => x.s.value)),
    long: median(judged.filter((x) => x.v.format === "long").map((x) => x.s.value)),
  };
  const groups = new Map<string, typeof judged>();
  for (const x of judged) {
    const k = `${x.v.microNiche ?? ""}|${x.v.format}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  const rows: NicheRow[] = [...groups.entries()].map(([k, xs]) => {
    const [niche, format] = k.split("|") as [string, Format];
    const m = median(xs.map((x) => x.s.value));
    const base = channelMedian[format];
    const ratio = m != null && base ? m / base : null;
    return {
      microNiche: niche || null,
      format,
      videos: xs.length,
      median: m,
      ratio,
      measured: xs.every((x) => x.s.measured),
      retention: median(xs.map((x) => x.v.avgViewPct).filter((p): p is number => p != null)),
      verdict: niche ? verdictOf(xs.length, ratio) : "test_more",
    };
  });
  rows.sort((a, b) => (a.format === b.format ? (b.ratio ?? -1) - (a.ratio ?? -1) : a.format === "long" ? -1 : 1));
  return { rows, channelMedian };
}

// ─── Phone ledger ─────────────────────────────────────────────────────

export const CHANNELS_PER_NUMBER_PER_YEAR = 2;

/** The label kept for a number: operator or name plus the last 3-4 digits, never the full number. */
export function maskPhone(input: string): string {
  const raw = input.trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 7) {
    const word = raw.replace(/[\d+\-()\s.]/g, " ").replace(/\s+/g, " ").trim();
    return `${word ? `${word} ` : ""}…${digits.slice(-4)}`.slice(0, 60);
  }
  return raw.slice(0, 60);
}

export type LedgerEntry = { phoneLabel: string; channel: string; verifiedOn: string };

/** The same number written two ways ("GP …4521", "…4521") is one number: match on the last 4 digits when there are any. */
export const phoneKey = (label: string) => {
  const d = label.replace(/\D/g, "");
  return d.length >= 3 ? `#${d.slice(-4)}` : label.trim().toLowerCase();
};
export type PhoneUsage = { phoneLabel: string; channels: { channel: string; verifiedOn: string }[]; inLastYear: number; full: boolean; nextFreeOn: string | null };

/** Per number: channels verified in the last 365 days, whether it is full, and when a slot frees up. */
export function phoneLedger(entries: LedgerEntry[], today: string): PhoneUsage[] {
  const by = new Map<string, LedgerEntry[]>();
  for (const e of entries) {
    const k = phoneKey(e.phoneLabel);
    by.set(k, [...(by.get(k) ?? []), e]);
  }
  return [...by.values()].map((es) => {
    const yearAgo = addDays(today, -365);
    const recent = es.filter((e) => e.verifiedOn > yearAgo).sort((a, b) => (a.verifiedOn < b.verifiedOn ? -1 : 1));
    const full = recent.length >= CHANNELS_PER_NUMBER_PER_YEAR;
    return {
      phoneLabel: es[0]!.phoneLabel,
      channels: es.map((e) => ({ channel: e.channel, verifiedOn: e.verifiedOn })),
      inLastYear: recent.length,
      full,
      nextFreeOn: full ? addDays(recent[recent.length - CHANNELS_PER_NUMBER_PER_YEAR]!.verifiedOn, 365) : null,
    };
  });
}

// ─── Micro-niche list ─────────────────────────────────────────────────

export const nicheKey = (label: string) =>
  label
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** "Food prices, Housing, Tech" or one per line → [{ key, label }], de-duplicated, at most 20. */
export function parseNiches(text: string): { key: string; label: string }[] {
  const seen = new Set<string>();
  const out: { key: string; label: string }[] = [];
  for (const raw of text.split(/[\n,]+/)) {
    const label = raw.trim().slice(0, 60);
    const key = nicheKey(label);
    if (!label || !key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label });
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Pure rules of the blog line: no database, no clock, so every rule is tested
 * on its own (tests/blog-rules.test.ts). The service (lib/crm/blog.ts) uses
 * them; the page only shows what they decide.
 */

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const KINDS = ["howto", "comparison", "trend", "data"] as const;
export type Kind = (typeof KINDS)[number];
export const SOURCES = ["gsc", "keyword", "competitor", "trend", "owner"] as const;
export const STATUSES = ["idea", "next", "writing", "ready", "live", "skipped"] as const;
export type TopicStatus = (typeof STATUSES)[number];
export const STAGES = ["topic", "research", "draft", "factcheck", "page", "review", "live", "indexed", "result14"] as const;
export type Stage = (typeof STAGES)[number];
export const STATES = ["running", "done", "failed"] as const;
export type StageState = (typeof STATES)[number];

/** Pictures per article and per workspace month (set by the SEO session; Arif was told and has not answered). */
export const IMAGE_LIMIT_ARTICLE = 4;
export const IMAGE_LIMIT_MONTH = 20;

export const STAGE_LABEL: Record<Stage, string> = {
  topic: "Topic",
  research: "Research",
  draft: "Writing",
  factcheck: "Fact check",
  page: "Page",
  review: "Review",
  live: "Live",
  indexed: "In Google",
  result14: "14 days",
};

export const KIND_LABEL: Record<Kind, string> = { howto: "How-to", comparison: "Comparison", trend: "Trend", data: "Data" };

export type PlanShape = {
  enabled: boolean;
  weekdays: Weekday[];
  time: string;
  timezone: string;
  perWeek: number;
  mode: "auto" | "approve";
  mix: Partial<Record<Kind, number>>;
  startsOn: string | null;
};

/** A plan the tools refuse: says why, or null when it is fine. */
export function planProblem(p: PlanShape): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) return "time must be HH:MM, 24 hours";
  if (new Set(p.weekdays).size !== p.weekdays.length) return "a weekday is listed twice";
  if (p.weekdays.some((d) => !WEEKDAYS.includes(d))) return "weekdays are mon, tue, wed, thu, fri, sat, sun";
  if (!Number.isInteger(p.perWeek) || p.perWeek < 1 || p.perWeek > 7) return "perWeek is 1 to 7";
  if (p.perWeek !== p.weekdays.length) return `perWeek is ${p.perWeek} but ${p.weekdays.length} weekday(s) are set: give one weekday per post`;
  if (p.startsOn && !/^\d{4}-\d{2}-\d{2}$/.test(p.startsOn)) return "startsOn is YYYY-MM-DD";
  if (Object.entries(p.mix).some(([k, n]) => !KINDS.includes(k as Kind) || !Number.isInteger(n) || (n ?? 0) < 0)) return "mix holds howto, comparison, trend, data as whole numbers";
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.timezone });
  } catch {
    return `unknown timezone ${p.timezone}`;
  }
  return null;
}

/** Local wall-clock parts of an instant in a zone. */
function zoned(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, hm: `${g("hour")}:${g("minute")}`, wd: g("weekday").toLowerCase().slice(0, 3) as Weekday };
}

/** The instant of a local date and HH:MM in a zone (offset found by one correction, exact for whole-day zones). */
export function zonedInstant(date: string, hm: string, tz: string): Date {
  const guess = new Date(`${date}T${hm}:00Z`);
  const local = zoned(guess, tz);
  const diff = new Date(`${local.date}T${local.hm}:00Z`).getTime() - guess.getTime();
  return new Date(guess.getTime() - diff);
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(date: string): Weekday {
  return WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
}

/** The next n publish moments from now: plan weekdays at plan time, never before startsOn, never in the past. */
export function nextSlots(p: PlanShape, now: Date, n: number): Date[] {
  if (!p.weekdays.length || n <= 0) return [];
  const today = zoned(now, p.timezone).date;
  let day = p.startsOn && p.startsOn > today ? p.startsOn : today;
  const out: Date[] = [];
  for (let i = 0; i < 400 && out.length < n; i++, day = addDays(day, 1)) {
    if (!p.weekdays.includes(weekdayOf(day))) continue;
    const at = zonedInstant(day, p.time, p.timezone);
    if (at.getTime() > now.getTime()) out.push(at);
  }
  return out;
}

/** Planned posts in the local month of `now` (all slots of the month, past and future, from startsOn). */
export function monthSlots(p: PlanShape, now: Date): Date[] {
  if (!p.weekdays.length) return [];
  const { date } = zoned(now, p.timezone);
  const first = `${date.slice(0, 7)}-01`;
  const out: Date[] = [];
  for (let day = first; day.slice(0, 7) === first.slice(0, 7); day = addDays(day, 1)) {
    if (p.startsOn && day < p.startsOn) continue;
    if (p.weekdays.includes(weekdayOf(day))) out.push(zonedInstant(day, p.time, p.timezone));
  }
  return out;
}

export function localMonth(at: Date, tz: string): string {
  return zoned(at, tz).date.slice(0, 7);
}

export function localDate(at: Date, tz: string): string {
  return zoned(at, tz).date;
}

type Sortable = { ownerPosition: number | null; priority: number | null; createdAt: Date };

/** Owner order first (his up/down), then priority (higher first), then oldest first. */
export function sortTopics<T extends Sortable>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.ownerPosition !== b.ownerPosition) {
      if (a.ownerPosition === null) return 1;
      if (b.ownerPosition === null) return -1;
      return a.ownerPosition - b.ownerPosition;
    }
    const pa = a.priority ?? -Infinity;
    const pb = b.priority ?? -Infinity;
    if (pa !== pb) return pb - pa;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** Facts a worker may change with an upsert; status and the owner's order are never among them. */
export const UPSERT_FIELDS = ["title", "keyword", "volume", "difficulty", "kind", "why", "evidenceUrl", "priority"] as const;
export type UpsertField = (typeof UPSERT_FIELDS)[number];

/** The patch an upsert makes on an existing topic: a field left out keeps its value, an explicit null clears it. */
export function upsertPatch(input: Partial<Record<UpsertField | "source", unknown>>): Partial<Record<UpsertField, unknown>> {
  const out: Partial<Record<UpsertField, unknown>> = {};
  for (const f of UPSERT_FIELDS) if (f in input && input[f] !== undefined) out[f] = input[f];
  return out;
}

/** Status after a stage report; null = leave it. A failed stage never changes the status. */
export function statusAfter(stage: Stage, state: StageState, current: TopicStatus): TopicStatus | null {
  if (current === "skipped") return null;
  if (state === "failed") return null;
  if (stage === "live" && state === "done") return "live";
  if (current === "live") return null;
  if (stage === "review" && state === "done") return "ready";
  if (state === "running" && (current === "idea" || current === "next" || current === "ready")) return "writing";
  return null;
}

/** Approval holds for one PR: a report with another PR number clears it. */
export function approvalAfter(t: { approvedAt: Date | null; approvedPr: number | null }, prNumber: number | null | undefined): { approvedAt: Date | null; approvedPr: number | null } {
  if (!t.approvedAt || prNumber === undefined || prNumber === null || prNumber === t.approvedPr) return { approvedAt: t.approvedAt, approvedPr: t.approvedPr };
  return { approvedAt: null, approvedPr: null };
}

export function isApproved(t: { approvedAt: Date | null; approvedPr: number | null; prNumber: number | null }): boolean {
  return Boolean(t.approvedAt) && (t.approvedPr === null || t.approvedPr === t.prNumber);
}

/** The kind the mix asks for next: the one furthest behind its share among the live posts. */
export function nextKind(mix: Partial<Record<Kind, number>>, live: (Kind | null)[]): Kind | null {
  const total = Object.values(mix).reduce((a, b) => a + (b ?? 0), 0);
  if (!total) return null;
  const n = live.length + 1;
  let best: Kind | null = null;
  let gap = -Infinity;
  for (const k of KINDS) {
    const want = ((mix[k] ?? 0) / total) * n;
    const have = live.filter((x) => x === k).length;
    if ((mix[k] ?? 0) > 0 && want - have > gap) {
      gap = want - have;
      best = k;
    }
  }
  return best;
}

/** The bar runs from Topic to Live; "In Google" and "14 days" come after and are shown as marks, not steps. */
export const BAR_STAGES = ["topic", "research", "draft", "factcheck", "page", "review", "live"] as const satisfies readonly Stage[];

/** Progress of an article from its stages: done count on the bar, the running or failed stage, and the after-live marks. */
export function progressOf(stages: { stage: string; state: string }[]): {
  done: number;
  total: number;
  current: Stage | null;
  failed: boolean;
  running: boolean;
  after: { indexed: StageState | null; result14: StageState | null };
} {
  const by = new Map(stages.map((s) => [s.stage, s.state as StageState]));
  // Live means every step before it happened, even when only "live" was reported (articles older than the line).
  const isLive = by.get("live") === "done";
  let done = 0;
  for (const s of BAR_STAGES) if (isLive || by.get(s) === "done") done++;
  const failed = STAGES.find((s) => by.get(s) === "failed") ?? null;
  const running = STAGES.find((s) => by.get(s) === "running") ?? null;
  const next = isLive ? "live" : (BAR_STAGES.find((s) => by.get(s) !== "done") ?? null);
  return {
    done,
    total: BAR_STAGES.length,
    current: failed ?? running ?? next,
    failed: Boolean(failed),
    running: Boolean(running),
    after: { indexed: by.get("indexed") ?? null, result14: by.get("result14") ?? null },
  };
}

/** The day writing starts for a planned slot: the Wednesday of the week before (the worker's rhythm). */
export function writingStarts(slot: Date, tz: string): string {
  const d = localDate(slot, tz);
  // The last Wednesday before the slot that leaves at least 5 days for the work (Tue -> 6 days back, Thu -> 8).
  let back = (new Date(`${d}T12:00:00Z`).getUTCDay() + 7 - 3) % 7 || 7;
  if (back < 5) back += 7;
  return addDays(d, -back);
}

/** Keyword spans in a text, case-insensitive, longest first, no overlaps; for highlighting. */
export function keywordSpans(text: string, keywords: string[]): { start: number; end: number; keyword: string }[] {
  const lower = text.toLowerCase();
  const words = [...new Set(keywords.map((k) => k.trim()).filter((k) => k.length > 1))].sort((a, b) => b.length - a.length);
  const taken: { start: number; end: number; keyword: string }[] = [];
  for (const k of words) {
    const kl = k.toLowerCase();
    for (let i = lower.indexOf(kl); i !== -1; i = lower.indexOf(kl, i + kl.length)) {
      const before = i === 0 ? " " : lower[i - 1]!;
      const after = lower[i + kl.length] ?? " ";
      if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue;
      if (taken.some((t) => i < t.end && i + kl.length > t.start)) continue;
      taken.push({ start: i, end: i + kl.length, keyword: k });
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}

/** Slug of a blog URL on the site, e.g. https://gofitment.com/blog/aces-and-pies-explained/ -> aces-and-pies-explained. */
export function slugOfBlogUrl(url: string): string | null {
  const m = url.match(/\/blog\/([a-z0-9][a-z0-9-]*)\/?(?:[?#].*)?$/i);
  return m ? m[1]!.toLowerCase() : null;
}

/** Google's 7 days up to its last day against the 7 before; position weighted by impressions. */
export function weekCompare(rows: { date: string; impressions: number; clicks: number; position: number }[]) {
  if (!rows.length) return null;
  const last = rows.map((r) => r.date).sort().at(-1)!;
  const from = addDays(last, -6);
  const prevFrom = addDays(last, -13);
  const sum = (a: string, b: string) => {
    const rs = rows.filter((r) => r.date >= a && r.date <= b);
    const imp = rs.reduce((s, r) => s + r.impressions, 0);
    return {
      impressions: imp,
      clicks: rs.reduce((s, r) => s + r.clicks, 0),
      position: imp ? rs.reduce((s, r) => s + r.position * r.impressions, 0) / imp : null,
      days: rs.length,
    };
  };
  return { lastDay: last, now: sum(from, last), before: sum(prevFrom, addDays(from, -1)) };
}

/** Whether a stored review still holds after a content write: a changed source or cover ends it, a left-out field keeps it. */
export function reviewHolds(old: { source: string | null; coverImageId: string | null } | null, next: { source?: string | null; coverImageId?: string | null }): boolean {
  if (!old) return false;
  if (next.source !== undefined && next.source !== old.source) return false;
  if (next.coverImageId !== undefined && next.coverImageId !== old.coverImageId) return false;
  return true;
}

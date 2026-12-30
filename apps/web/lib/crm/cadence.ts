/**
 * A channel's posting plan (owner-set, per workspace): how many reels and long
 * videos a week and at what Dhaka time. Pure; the publish slot rules, the
 * Production tab, Home, the watcher and the health check all read it.
 */

import { dhakaWeek } from "./youtube-slots";

export type Cadence = { reelsPerWeek: number; longPerWeek: number; reelTime: string; longTime: string };
export const DEFAULT_CADENCE: Cadence = { reelsPerWeek: 3, longPerWeek: 1, reelTime: "22:30", longTime: "22:00" };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const int = (v: unknown, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

/** Stored value (any shape) -> a full cadence; bad or missing fields fall back to the defaults. */
export function cadenceOf(raw: unknown): Cadence {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    reelsPerWeek: int(r.reelsPerWeek, 21) ?? DEFAULT_CADENCE.reelsPerWeek,
    longPerWeek: int(r.longPerWeek, 7) ?? DEFAULT_CADENCE.longPerWeek,
    reelTime: typeof r.reelTime === "string" && HHMM.test(r.reelTime) ? r.reelTime : DEFAULT_CADENCE.reelTime,
    longTime: typeof r.longTime === "string" && HHMM.test(r.longTime) ? r.longTime : DEFAULT_CADENCE.longTime,
  };
}

export const cadenceText = (c: Cadence) =>
  `${c.reelsPerWeek} reel${c.reelsPerWeek === 1 ? "" : "s"} a week at ${c.reelTime}${c.longPerWeek ? ` + ${c.longPerWeek} long at ${c.longTime}` : ", no long videos"} (Dhaka)`;

export type Goal = { done: number; target: number };
export type Progress = { week: { reels: Goal; long: Goal; complete: boolean }; month: { reels: Goal; long: Goal; complete: boolean; label: string } };

const TZ_MS = 6 * 3_600_000;
/** Days of the Dhaka month of `ms`, and the first day key (YYYY-MM-01). */
function monthOf(ms: number) {
  const d = new Date(ms + TZ_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  return { key: `${y}-${String(m + 1).padStart(2, "0")}`, days: new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), label: new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m, 1))) };
}
export const dhakaMonth = (ms: number) => monthOf(ms).key;

/** Month target from the weekly one: per week x days in the month / 7, rounded. */
export function monthTarget(perWeek: number, ms: number): number {
  return Math.round((perWeek * monthOf(ms).days) / 7);
}

/** Week and month progress against the plan. `out` = videos scheduled or live: { at, reel }. A target of 0 counts as met. */
export function progress(out: { at: number; reel: boolean }[], c: Cadence, now = Date.now()): Progress {
  const wk = dhakaWeek(now);
  const mo = dhakaMonth(now);
  const inWeek = out.filter((o) => dhakaWeek(o.at) === wk);
  const inMonth = out.filter((o) => dhakaMonth(o.at) === mo);
  const g = (list: typeof out, reel: boolean, target: number): Goal => ({ done: list.filter((o) => o.reel === reel).length, target });
  const week = { reels: g(inWeek, true, c.reelsPerWeek), long: g(inWeek, false, c.longPerWeek) };
  const month = { reels: g(inMonth, true, monthTarget(c.reelsPerWeek, now)), long: g(inMonth, false, monthTarget(c.longPerWeek, now)) };
  const met = (x: { reels: Goal; long: Goal }) => x.reels.done >= x.reels.target && x.long.done >= x.long.target;
  return { week: { ...week, complete: met(week) }, month: { ...month, complete: met(month), label: monthOf(now).label } };
}

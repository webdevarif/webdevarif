/**
 * Publish-time rules for a channel, kept in code so agents running at the same
 * time cannot double-book a day: one YouTube upload a day, and at most the
 * channel plan's reels and long videos a week (lib/crm/cadence; defaults 3 + 1);
 * weeks run Monday to Sunday, Dhaka time.
 * Pure: the caller passes what is already on the calendar.
 */

export type Slotted = { id: string; at: number; reel: boolean; title?: string };

const TZ_MS = 6 * 3_600_000; // Asia/Dhaka, no DST
export const REELS_PER_WEEK = 3;
export const LONGS_PER_WEEK = 1;
export const SLOT_MIN_LEAD_MS = 2 * 3_600_000;

export const dhakaDay = (ms: number) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
export function dhakaWeek(ms: number): string {
  const d = new Date(ms + TZ_MS);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/** A reel/short is an auto_reel item or one whose title says Short/Reel. */
export const isReelItem = (it: { template: string | null; title: string }) => it.template === "auto_reel" || /\b(short|reel)s?\b/i.test(it.title);

/** Why `at` is not a free slot for item `selfId`, or null. */
export type SlotRules = { reelsPerWeek: number; longPerWeek: number };

export function slotProblem(taken: Slotted[], selfId: string, at: number, reel: boolean, rules: SlotRules = { reelsPerWeek: REELS_PER_WEEK, longPerWeek: LONGS_PER_WEEK }): string | null {
  const others = taken.filter((t) => t.id !== selfId);
  const day = dhakaDay(at);
  // One upload a day; a plan with more uploads than days (e.g. 7 reels + 1 long) lets a long video share a day with one reel.
  const shareDay = rules.reelsPerWeek + rules.longPerWeek > 7;
  const same = others.find((t) => dhakaDay(t.at) === day && (!shareDay || t.reel === reel));
  if (same) return `${day} already has ${shareDay ? `a ${reel ? "reel" : "long video"}` : "a video"} on this channel${same.title ? ` (${same.title.slice(0, 60)})` : ""}; ${shareDay ? "one of each a day" : "one upload a day"}.`;
  const week = dhakaWeek(at);
  const n = others.filter((t) => t.reel === reel && dhakaWeek(t.at) === week).length;
  const cap = reel ? rules.reelsPerWeek : rules.longPerWeek;
  if (n >= cap) return `The week of ${week} already has ${n} ${reel ? "reels" : "long videos"}; the limit is ${cap}.`;
  return null;
}

/** The owner's own move (Move / Swap in the CRM): his choice wins over the plan's day and week limits;
 * only two uploads of this channel closer than an hour apart are refused. */
export const MANUAL_GAP_MS = 60 * 60_000;
export function manualSlotProblem(taken: Slotted[], ignore: string[], at: number): string | null {
  const near = taken.find((t) => !ignore.includes(t.id) && Math.abs(t.at - at) < MANUAL_GAP_MS);
  return near ? `Another upload is within an hour of that time${near.title ? ` (${near.title.slice(0, 60)})` : ""}; pick a time at least an hour apart.` : null;
}

/** First free day at hh:mm Dhaka, at least 2 hours ahead, within `days`. Returns ms or null. */
export function nextFreeSlot(taken: Slotted[], selfId: string, reel: boolean, now = Date.now(), hh = 22, mm = 30, days = 60, rules?: SlotRules): number | null {
  const today = new Date(now + TZ_MS);
  for (let i = 0; i <= days; i++) {
    const at = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + i, hh, mm) - TZ_MS;
    if (at - now < SLOT_MIN_LEAD_MS) continue;
    if (!slotProblem(taken, selfId, at, reel, rules)) return at;
  }
  return null;
}

/** ISO with the Dhaka offset, e.g. 2027-01-03T22:30:00+06:00. */
export const dhakaIso = (ms: number) => `${new Date(ms + TZ_MS).toISOString().slice(0, 19)}+06:00`;

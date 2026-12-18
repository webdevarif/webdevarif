/**
 * Day maths in Arif's time zone. The server runs in UTC; "today" for the
 * planner is Dhaka's today, so every day boundary goes through here.
 */
export const TZ = "Asia/Dhaka";

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD for a moment, in Dhaka. */
export function dayOf(d: Date): string {
  return dayFmt.format(d);
}

export function today(): string {
  return dayOf(new Date());
}

/** Add whole days to a YYYY-MM-DD string. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

/** Start of a Dhaka day as an instant (for timestamp comparisons). */
export function startOfDay(day: string): Date {
  return new Date(`${day}T00:00:00+06:00`);
}

const short = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" });
const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const long = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function fmtDay(day: string): string {
  return short.format(new Date(`${day}T12:00:00+06:00`));
}
export function fmtWeekday(day: string): string {
  return weekday.format(new Date(`${day}T12:00:00+06:00`));
}
export function fmtTime(d: Date): string {
  return time.format(d);
}
export function fmtLongToday(): string {
  return long.format(new Date());
}

/** "today", "tomorrow", "yesterday", "in 3 days", "4 days ago". */
export function relDay(day: string, from = today()): string {
  const n = daysBetween(from, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function ago(d: Date, now = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - d.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

/** Combine a Dhaka day and HH:MM into an instant. */
export function dhakaInstant(day: string, hhmm: string): Date {
  return new Date(`${day}T${hhmm}:00+06:00`);
}

import "server-only";

import type { WorkspaceRow } from "@kit/database";

import { loadProduction, type ProductionEntry } from "./production-data";
import { shortTitle } from "./production";

/**
 * The Production tab's numbers as plain data, for the daily health check and
 * agents: one source for what the owner sees and what the checks report.
 */
export type ProductionSummary = {
  workspace: string;
  plan: { reelsPerWeek: number; longPerWeek: number; reelTime: string; longTime: string };
  week: { reels: string; long: string; complete: boolean };
  month: { label: string; reels: string; long: string; complete: boolean };
  waiting: { count: number; oldestDays: number | null };
  making: number;
  failed: string[];
  queued: number;
  next: { at: string; title: string } | null;
  scheduledNext3Days: number;
  /** YouTube videos whose public time passed over 2 hours ago but YouTube does not show them public yet. */
  overdue: string[];
  alerts: string[];
};

const DAY = 86_400_000;
const ytId = (e: ProductionEntry) =>
  (e.item.externalId && /^[A-Za-z0-9_-]{11}$/.test(e.item.externalId) ? e.item.externalId : null) ?? e.item.externalUrl?.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([A-Za-z0-9_-]{11})/)?.[1] ?? null;
const isYt = (e: ProductionEntry) => e.item.channel === "youtube" || /^YT\b/i.test(e.item.title) || !!e.item.template;

/** Since when the owner's step has been waiting: the latest finished step before it. */
function waitingSince(e: ProductionEntry): number | null {
  const owner = e.steps.filter((s) => s.owner === "arif" && !s.done && !s.na).sort((a, b) => a.position - b.position)[0];
  if (!owner) return null;
  const before = e.steps.filter((s) => s.position < owner.position && s.doneAt).map((s) => s.doneAt!.getTime());
  return before.length ? Math.max(...before) : null;
}

export async function productionSummary(userId: string, ws: WorkspaceRow, now = new Date()): Promise<ProductionSummary> {
  const p = await loadProduction(userId, ws, now);
  const since = p.by.waiting.map(waitingSince).filter((x): x is number => x != null);
  const g = (x: { done: number; target: number }) => `${x.done}/${x.target}`;
  const t = now.getTime();
  return {
    workspace: ws.slug,
    plan: p.cadence,
    week: { reels: g(p.progress.week.reels), long: g(p.progress.week.long), complete: p.progress.week.complete },
    month: { label: p.progress.month.label, reels: g(p.progress.month.reels), long: g(p.progress.month.long), complete: p.progress.month.complete },
    waiting: { count: p.by.waiting.length, oldestDays: since.length ? Math.floor((t - Math.min(...since)) / DAY) : null },
    making: p.by.making.length + p.by.review.length + p.by.publishing.length,
    failed: p.by.failed.map((e) => shortTitle(e.item.title)),
    queued: p.by.queued.length,
    next: p.next?.item.scheduledAt ? { at: p.next.item.scheduledAt.toISOString(), title: shortTitle(p.next.item.title) } : null,
    scheduledNext3Days: p.by.scheduled.filter((e) => isYt(e) && e.item.scheduledAt && e.item.scheduledAt.getTime() < t + 3 * DAY).length,
    overdue: p.by.live
      .filter((e) => isYt(e) && ytId(e) && e.item.publishStatus !== "published" && e.item.scheduledAt && e.item.scheduledAt.getTime() < t - 2 * 3_600_000 && e.item.scheduledAt.getTime() > t - 3 * DAY)
      .map((e) => shortTitle(e.item.title)),
    alerts: p.alerts.map((a) => a.title),
  };
}

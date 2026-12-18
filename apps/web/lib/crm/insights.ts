import "server-only";

import {
  activityByWorkspaceDay,
  lastActivityByWorkspace,
  listActivity,
  listGoals,
  listWorkItems,
  listWorkspaces,
  workItemCounts,
  type ActivityRow,
  type GoalRow,
  type WorkItemRow,
  type WorkspaceRow,
} from "@kit/database";

import { addDays, daysBetween, dayOf, startOfDay, today } from "./dates";
import { goalProgress } from "./format";

/**
 * The numbers behind "where am I and am I drifting?". One pass over a few
 * small, indexed queries; nothing third-party is called on page load.
 */

export type Health = "on-track" | "drifting" | "neglected" | "new";

export type WorkspaceHealth = {
  ws: WorkspaceRow;
  open: number;
  doing: number;
  overdue: number;
  doneWeek: number;
  /** Activity entries in the last 7 days. */
  touches7: number;
  /** This workspace's share of all activity in the last 7 days, 0-100. */
  share7: number;
  lastAt: Date | null;
  daysIdle: number | null;
  health: Health;
  /** One plain sentence explaining `health`. */
  reason: string;
  goals: (GoalRow & { progress: number })[];
};

/** A workspace untouched this many days is "neglected". */
export const NEGLECT_DAYS = 4;

export type Overview = {
  today: string;
  workspaces: WorkspaceHealth[];
  todayItems: WorkItemRow[];
  overdue: WorkItemRow[];
  upcoming: WorkItemRow[];
  goals: (GoalRow & { progress: number })[];
  activity: ActivityRow[];
  /** Last 7 days, oldest first: activity count and items finished. */
  week: { day: string; touches: number; done: number }[];
  totals: { open: number; overdue: number; doneWeek: number; touchesWeek: number; touchesPrevWeek: number };
};

export async function buildOverview(userId: string): Promise<Overview> {
  const t = today();
  const weekStart = addDays(t, -6);
  const prevStart = addDays(t, -13);

  const [workspaces, counts, byDay, lastBy, goals, todayItems, overdue, upcoming, activity, doneItems] =
    await Promise.all([
      listWorkspaces(userId),
      workItemCounts(userId, { doneSince: startOfDay(weekStart), today: t }),
      activityByWorkspaceDay(userId, startOfDay(prevStart)),
      lastActivityByWorkspace(userId),
      listGoals(userId, { status: "active" }),
      listWorkItems(userId, { from: t, to: t, statuses: ["todo", "doing", "done"] }),
      listWorkItems(userId, { overdueBefore: t, limit: 50 }),
      listWorkItems(userId, { from: addDays(t, 1), to: addDays(t, 7), statuses: ["todo", "doing"], limit: 30 }),
      listActivity(userId, { limit: 12 }),
      listWorkItems(userId, { statuses: ["done"], completedSince: startOfDay(weekStart), limit: 1000 }),
    ]);

  const countBy = new Map(counts.map((c) => [c.workspaceId, c]));
  const lastMap = new Map(lastBy.map((l) => [l.workspaceId, l.at]));
  const weekRows = byDay.filter((r) => r.day >= weekStart);
  const touchesWeek = weekRows.reduce((n, r) => n + r.count, 0);
  const touchesPrevWeek = byDay.filter((r) => r.day < weekStart).reduce((n, r) => n + r.count, 0);

  const goalsP = goals.map((g) => ({ ...g, progress: goalProgress(g) }));

  const health: WorkspaceHealth[] = workspaces
    .filter((w) => w.status === "active")
    .map((ws) => {
      const c = countBy.get(ws.id);
      const touches7 = weekRows.filter((r) => r.workspaceId === ws.id).reduce((n, r) => n + r.count, 0);
      const share7 = touchesWeek ? Math.round((touches7 / touchesWeek) * 100) : 0;
      const lastAt = lastMap.get(ws.id) ?? null;
      const daysIdle = lastAt ? daysBetween(dayOf(lastAt), t) : null;
      let h: Health = "on-track";
      let reason = "Getting attention this week.";
      if (!lastAt) {
        h = "new";
        reason = "Nothing logged yet.";
      } else if (daysIdle! >= NEGLECT_DAYS) {
        h = "neglected";
        reason = `Untouched for ${daysIdle} days.`;
      } else if (ws.focusTarget > 0 && share7 < ws.focusTarget * 0.5) {
        h = "drifting";
        reason = `Got ${share7}% of this week; target is ${ws.focusTarget}%.`;
      } else if (ws.focusTarget > 0) {
        reason = `${share7}% of this week against a ${ws.focusTarget}% target.`;
      }
      return {
        ws,
        open: c?.open ?? 0,
        doing: c?.doing ?? 0,
        overdue: c?.overdue ?? 0,
        doneWeek: c?.doneRecent ?? 0,
        touches7,
        share7,
        lastAt,
        daysIdle,
        health: h,
        reason,
        goals: goalsP.filter((g) => g.workspaceId === ws.id),
      };
    });

  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(weekStart, i);
    return {
      day,
      touches: weekRows.filter((r) => r.day === day).reduce((n, r) => n + r.count, 0),
      done: doneItems.filter((it) => it.completedAt && dayOf(it.completedAt) === day).length,
    };
  });

  return {
    today: t,
    workspaces: health,
    todayItems,
    overdue,
    upcoming,
    goals: goalsP,
    activity,
    week,
    totals: {
      open: counts.reduce((n, c) => n + c.open, 0),
      overdue: counts.reduce((n, c) => n + c.overdue, 0),
      doneWeek: counts.reduce((n, c) => n + c.doneRecent, 0),
      touchesWeek,
      touchesPrevWeek,
    },
  };
}

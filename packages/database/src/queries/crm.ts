import "server-only";

import { and, asc, desc, eq, gte, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";

import { db } from "../client";
import {
  activityLog,
  goals,
  workspaceConnections,
  type ConnectionRow,
  type NewConnectionRow,
  workItems,
  workItemSteps,
  workspaces,
  youtubeSnapshots,
  type YoutubeSnapshotRow,
  type ActivityRow,
  type GoalRow,
  type NewActivityRow,
  type NewGoalRow,
  type NewWorkItemRow,
  type NewWorkspaceRow,
  type WorkItemRow,
  type WorkItemStepRow,
  type NewWorkItemStepRow,
  type WorkspaceRow,
} from "../schema/crm";

// ─── Workspaces ───────────────────────────────────────────────────────

export async function listWorkspaces(
  userId: string,
  opts: { includeArchived?: boolean } = {},
): Promise<WorkspaceRow[]> {
  return db
    .select()
    .from(workspaces)
    .where(
      opts.includeArchived
        ? eq(workspaces.userId, userId)
        : and(eq(workspaces.userId, userId), ne(workspaces.status, "archived")),
    )
    .orderBy(asc(workspaces.sortOrder), asc(workspaces.createdAt));
}

/** Look a workspace up by id, slug, or (case-insensitive) name. */
export async function findWorkspace(userId: string, ref: string): Promise<WorkspaceRow | null> {
  const needle = ref.trim();
  if (!needle) return null;
  const isUuid = /^[0-9a-f-]{36}$/i.test(needle);
  const [row] = await db
    .select()
    .from(workspaces)
    .where(
      and(
        eq(workspaces.userId, userId),
        or(
          ...(isUuid ? [eq(workspaces.id, needle)] : []),
          eq(workspaces.slug, needle.toLowerCase()),
          sql`lower(${workspaces.name}) = ${needle.toLowerCase()}`,
        ),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function createWorkspace(input: NewWorkspaceRow): Promise<WorkspaceRow> {
  const [row] = await db.insert(workspaces).values(input).returning();
  if (!row) throw new Error("workspace insert returned no row");
  return row;
}

export async function updateWorkspace(
  userId: string,
  id: string,
  patch: Partial<Omit<NewWorkspaceRow, "id" | "userId" | "createdAt">>,
): Promise<WorkspaceRow | null> {
  const [row] = await db
    .update(workspaces)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(workspaces.userId, userId), eq(workspaces.id, id)))
    .returning();
  return row ?? null;
}

export async function workspaceSlugTaken(userId: string, slug: string): Promise<boolean> {
  const [row] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.userId, userId), eq(workspaces.slug, slug)))
    .limit(1);
  return Boolean(row);
}

// ─── Goals ────────────────────────────────────────────────────────────

export async function listGoals(
  userId: string,
  f: { workspaceId?: string; status?: string } = {},
): Promise<GoalRow[]> {
  const parts = [eq(goals.userId, userId)];
  if (f.workspaceId) parts.push(eq(goals.workspaceId, f.workspaceId));
  if (f.status) parts.push(eq(goals.status, f.status));
  return db
    .select()
    .from(goals)
    .where(and(...parts))
    .orderBy(asc(goals.dueDate), asc(goals.createdAt));
}

export async function findGoal(userId: string, id: string): Promise<GoalRow | null> {
  const [row] = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
    .limit(1);
  return row ?? null;
}

export async function createGoal(input: NewGoalRow): Promise<GoalRow> {
  const [row] = await db.insert(goals).values(input).returning();
  if (!row) throw new Error("goal insert returned no row");
  return row;
}

export async function updateGoal(
  userId: string,
  id: string,
  patch: Partial<Omit<NewGoalRow, "id" | "userId" | "createdAt">>,
): Promise<GoalRow | null> {
  const [row] = await db
    .update(goals)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(goals.userId, userId), eq(goals.id, id)))
    .returning();
  return row ?? null;
}

// ─── Work items ───────────────────────────────────────────────────────

export type WorkItemFilter = {
  workspaceId?: string;
  statuses?: string[];
  kind?: string;
  /** Posts of one network: pinterest, facebook, youtube … */
  channel?: string;
  /** Items whose day (scheduled day, else due day; Dhaka time) is in [from, to]. YYYY-MM-DD. */
  from?: string;
  to?: string;
  /** Open items (todo/doing) due before this date. */
  overdueBefore?: string;
  /** Only items completed at or after this instant. */
  completedSince?: Date;
  limit?: number;
};

/** The one date an item "lives" on: its scheduled day, else its due day. */
export const ITEM_DAY = sql<string>`COALESCE((${workItems.scheduledAt} AT TIME ZONE 'Asia/Dhaka')::date, ${workItems.dueDate})`;

export async function listWorkItems(userId: string, f: WorkItemFilter = {}): Promise<WorkItemRow[]> {
  const parts = [eq(workItems.userId, userId)];
  if (f.workspaceId) parts.push(eq(workItems.workspaceId, f.workspaceId));
  if (f.statuses?.length) parts.push(inArray(workItems.status, f.statuses));
  if (f.kind) parts.push(eq(workItems.kind, f.kind));
  if (f.channel) parts.push(eq(workItems.channel, f.channel));
  if (f.from) parts.push(sql`${ITEM_DAY} >= ${f.from}::date`);
  if (f.to) parts.push(sql`${ITEM_DAY} <= ${f.to}::date`);
  if (f.completedSince) parts.push(gte(workItems.completedAt, f.completedSince));
  if (f.overdueBefore) {
    parts.push(inArray(workItems.status, ["todo", "doing"]));
    parts.push(sql`${ITEM_DAY} < ${f.overdueBefore}::date`);
  }
  return db
    .select()
    .from(workItems)
    .where(and(...parts))
    .orderBy(
      sql`${ITEM_DAY} ASC NULLS LAST`,
      asc(workItems.scheduledAt),
      desc(workItems.createdAt),
    )
    .limit(f.limit ?? 500);
}

export async function findWorkItem(userId: string, id: string): Promise<WorkItemRow | null> {
  const [row] = await db
    .select()
    .from(workItems)
    .where(and(eq(workItems.userId, userId), eq(workItems.id, id)))
    .limit(1);
  return row ?? null;
}

/** Only for signed agent media links (the signature already names the item). */
export async function findWorkItemAnyUser(id: string): Promise<WorkItemRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(workItems).where(eq(workItems.id, id)).limit(1);
  return row ?? null;
}

export async function createWorkItem(input: NewWorkItemRow): Promise<WorkItemRow> {
  const [row] = await db.insert(workItems).values(input).returning();
  if (!row) throw new Error("work item insert returned no row");
  return row;
}

export async function updateWorkItem(
  userId: string,
  id: string,
  patch: Partial<Omit<NewWorkItemRow, "id" | "userId" | "createdAt">>,
): Promise<WorkItemRow | null> {
  const [row] = await db
    .update(workItems)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(workItems.userId, userId), eq(workItems.id, id)))
    .returning();
  return row ?? null;
}

/** Per-workspace open / done-in-window / overdue counts in one query. */
export async function workItemCounts(
  userId: string,
  opts: { doneSince: Date; today: string },
): Promise<
  { workspaceId: string | null; open: number; doing: number; doneRecent: number; overdue: number }[]
> {
  const rows = await db
    .select({
      workspaceId: workItems.workspaceId,
      open: sql<number>`count(*) filter (where ${workItems.status} in ('todo','doing'))::int`,
      doing: sql<number>`count(*) filter (where ${workItems.status} = 'doing')::int`,
      doneRecent: sql<number>`count(*) filter (where ${workItems.status} = 'done' and ${workItems.completedAt} >= ${opts.doneSince.toISOString()}::timestamptz)::int`,
      overdue: sql<number>`count(*) filter (where ${workItems.status} in ('todo','doing') and ${ITEM_DAY} < ${opts.today}::date)::int`,
    })
    .from(workItems)
    .where(eq(workItems.userId, userId))
    .groupBy(workItems.workspaceId);
  return rows;
}

// ─── Activity ─────────────────────────────────────────────────────────

export async function logActivity(input: NewActivityRow): Promise<ActivityRow> {
  const [row] = await db.insert(activityLog).values(input).returning();
  if (!row) throw new Error("activity insert returned no row");
  return row;
}

export async function listActivity(
  userId: string,
  f: { workspaceId?: string; since?: Date; limit?: number } = {},
): Promise<ActivityRow[]> {
  const parts = [eq(activityLog.userId, userId)];
  if (f.workspaceId) parts.push(eq(activityLog.workspaceId, f.workspaceId));
  if (f.since) parts.push(gte(activityLog.occurredAt, f.since));
  return db
    .select()
    .from(activityLog)
    .where(and(...parts))
    .orderBy(desc(activityLog.occurredAt))
    .limit(f.limit ?? 50);
}

/**
 * Activity per workspace per day (Dhaka time) since `since`. Feeds the
 * focus chart and drift detection.
 */
export async function activityByWorkspaceDay(
  userId: string,
  since: Date,
): Promise<{ workspaceId: string | null; day: string; count: number }[]> {
  const day = sql<string>`to_char((${activityLog.occurredAt} AT TIME ZONE 'Asia/Dhaka')::date, 'YYYY-MM-DD')`;
  return db
    .select({ workspaceId: activityLog.workspaceId, day, count: sql<number>`count(*)::int` })
    .from(activityLog)
    .where(and(eq(activityLog.userId, userId), gte(activityLog.occurredAt, since)))
    .groupBy(activityLog.workspaceId, day);
}

/** Most recent activity per workspace (for "untouched for N days"). */
export async function lastActivityByWorkspace(
  userId: string,
): Promise<{ workspaceId: string; at: Date }[]> {
  const rows = await db
    .select({
      workspaceId: activityLog.workspaceId,
      at: sql<Date>`max(${activityLog.occurredAt})`,
    })
    .from(activityLog)
    .where(and(eq(activityLog.userId, userId), isNotNull(activityLog.workspaceId)))
    .groupBy(activityLog.workspaceId);
  return rows
    .filter((r): r is { workspaceId: string; at: Date } => Boolean(r.workspaceId))
    .map((r) => ({ workspaceId: r.workspaceId, at: new Date(r.at) }));
}

export async function countActivitySince(userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(activityLog)
    .where(and(eq(activityLog.userId, userId), gte(activityLog.occurredAt, since), lte(activityLog.occurredAt, new Date())));
  return row?.n ?? 0;
}

// ─── Connections ──────────────────────────────────────────────────────

export async function listConnections(
  userId: string,
  f: { workspaceId?: string; provider?: string } = {},
): Promise<ConnectionRow[]> {
  const parts = [eq(workspaceConnections.userId, userId)];
  if (f.workspaceId) parts.push(eq(workspaceConnections.workspaceId, f.workspaceId));
  if (f.provider) parts.push(eq(workspaceConnections.provider, f.provider));
  return db
    .select()
    .from(workspaceConnections)
    .where(and(...parts))
    .orderBy(asc(workspaceConnections.createdAt));
}

export async function findConnection(userId: string, id: string): Promise<ConnectionRow | null> {
  const [row] = await db
    .select()
    .from(workspaceConnections)
    .where(and(eq(workspaceConnections.userId, userId), eq(workspaceConnections.id, id)))
    .limit(1);
  return row ?? null;
}

/** Insert, or refresh the existing row for the same account in this workspace. */
export async function upsertConnection(input: NewConnectionRow): Promise<ConnectionRow> {
  const [row] = await db
    .insert(workspaceConnections)
    .values(input)
    .onConflictDoUpdate({
      target: [workspaceConnections.workspaceId, workspaceConnections.provider, workspaceConnections.externalId],
      set: {
        label: input.label,
        config: input.config ?? {},
        secret: input.secret ?? null,
        status: input.status ?? "connected",
        lastCheckedAt: input.lastCheckedAt ?? new Date(),
        lastError: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error("connection upsert returned no row");
  return row;
}

export async function updateConnection(
  id: string,
  patch: Partial<Pick<NewConnectionRow, "status" | "lastError" | "lastCheckedAt" | "label" | "config" | "secret">>,
): Promise<void> {
  await db.update(workspaceConnections).set({ ...patch, updatedAt: new Date() }).where(eq(workspaceConnections.id, id));
}

export async function deleteConnection(userId: string, id: string): Promise<void> {
  await db
    .delete(workspaceConnections)
    .where(and(eq(workspaceConnections.userId, userId), eq(workspaceConnections.id, id)));
}

/**
 * Claim posts whose time has come. The UPDATE … RETURNING flips them to
 * "publishing" in one statement, so two overlapping cron runs can never
 * both pick the same post.
 */
export async function claimDuePosts(limit = 10): Promise<WorkItemRow[]> {
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE ${workItems} SET publish_status = 'publishing', updated_at = now()
    WHERE id IN (
      SELECT id FROM ${workItems}
      WHERE publish_status = 'scheduled' AND scheduled_at <= now() AND connection_id IS NOT NULL
        AND status <> 'dropped' -- a post the owner dropped never goes out, even when it still says scheduled
      ORDER BY scheduled_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`);
  const ids = (Array.isArray(rows) ? rows : (rows as { rows: { id: string }[] }).rows).map((r) => r.id);
  if (!ids.length) return [];
  return db.select().from(workItems).where(inArray(workItems.id, ids));
}

// ─── YouTube snapshots ────────────────────────────────────────────────

/** Keep today's totals for a channel (one row per day; later loads the same day overwrite it). */
export async function saveYoutubeSnapshot(input: {
  connectionId: string;
  day: string;
  subscribers: number;
  views: number;
  videos: number;
}): Promise<void> {
  await db
    .insert(youtubeSnapshots)
    .values(input)
    .onConflictDoUpdate({
      target: [youtubeSnapshots.connectionId, youtubeSnapshots.day],
      set: { subscribers: input.subscribers, views: input.views, videos: input.videos },
    });
}

/** Oldest first, the last `days` days. */
export async function listYoutubeSnapshots(connectionId: string, sinceDay: string): Promise<YoutubeSnapshotRow[]> {
  return db
    .select()
    .from(youtubeSnapshots)
    .where(and(eq(youtubeSnapshots.connectionId, connectionId), gte(youtubeSnapshots.day, sinceDay)))
    .orderBy(asc(youtubeSnapshots.day));
}

/** Every connection of one provider, across users (for background jobs). */
export async function listAllConnectionsOf(provider: string): Promise<ConnectionRow[]> {
  return db.select().from(workspaceConnections).where(eq(workspaceConnections.provider, provider));
}

// ─── Item steps ───────────────────────────────────────────────────────

export async function listSteps(userId: string, itemId: string): Promise<WorkItemStepRow[]> {
  return db
    .select()
    .from(workItemSteps)
    .where(and(eq(workItemSteps.userId, userId), eq(workItemSteps.itemId, itemId)))
    .orderBy(asc(workItemSteps.position));
}

/** Insert steps, skipping keys the item already has. Returns how many were new. */
export async function insertSteps(rows: NewWorkItemStepRow[]): Promise<number> {
  if (!rows.length) return 0;
  const made = await db.insert(workItemSteps).values(rows).onConflictDoNothing().returning({ id: workItemSteps.id });
  return made.length;
}

export async function nextStepPosition(itemId: string): Promise<number> {
  const [r] = await db
    .select({ max: sql<number>`coalesce(max(${workItemSteps.position}), 0)` })
    .from(workItemSteps)
    .where(eq(workItemSteps.itemId, itemId));
  return (r?.max ?? 0) + 1;
}

export async function updateStep(
  userId: string,
  itemId: string,
  stepKey: string,
  patch: Partial<Pick<WorkItemStepRow, "done" | "doneAt" | "doneBy" | "note" | "evidenceUrl" | "na" | "owner" | "dueDate" | "startedAt">>,
): Promise<WorkItemStepRow | null> {
  const [row] = await db
    .update(workItemSteps)
    .set(patch)
    .where(and(eq(workItemSteps.userId, userId), eq(workItemSteps.itemId, itemId), eq(workItemSteps.stepKey, stepKey)))
    .returning();
  return row ?? null;
}

/** done / total per item, for the items that have steps. */
export async function stepCounts(userId: string, itemIds: string[]): Promise<Map<string, { done: number; total: number }>> {
  const out = new Map<string, { done: number; total: number }>();
  if (!itemIds.length) return out;
  const rows = await db
    .select({
      itemId: workItemSteps.itemId,
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${workItemSteps.done} or ${workItemSteps.na})::int`,
    })
    .from(workItemSteps)
    .where(and(eq(workItemSteps.userId, userId), inArray(workItemSteps.itemId, itemIds)))
    .groupBy(workItemSteps.itemId);
  for (const r of rows) out.set(r.itemId, { done: r.done, total: r.total });
  return out;
}

/** Items in a workspace that carry a template, newest schedule first. */
export async function listTemplatedItems(userId: string, workspaceId: string, template: string): Promise<WorkItemRow[]> {
  return db
    .select()
    .from(workItems)
    .where(and(eq(workItems.userId, userId), eq(workItems.workspaceId, workspaceId), eq(workItems.template, template)))
    .orderBy(desc(workItems.scheduledAt), desc(workItems.createdAt));
}

/** Scheduled YouTube videos whose time has passed and that are not marked public yet (any user). */
export async function listVideosAwaitingPublic(now: Date, limit = 50): Promise<WorkItemRow[]> {
  return db
    .select()
    .from(workItems)
    .where(
      and(
        eq(workItems.kind, "video"),
        eq(workItems.channel, "youtube"),
        inArray(workItems.status, ["todo", "doing"]),
        or(sql`${workItems.publishStatus} is null`, eq(workItems.publishStatus, "scheduled")),
        sql`(${workItems.externalId} is not null or ${workItems.externalUrl} is not null)`,
        isNotNull(workItems.scheduledAt),
        lte(workItems.scheduledAt, now),
      ),
    )
    .orderBy(asc(workItems.scheduledAt))
    .limit(limit);
}

/** Several step updates in one transaction (all or nothing). */
export async function updateStepsTx(
  userId: string,
  itemId: string,
  updates: { stepKey: string; patch: Partial<Pick<WorkItemStepRow, "done" | "doneAt" | "doneBy" | "note" | "evidenceUrl" | "na" | "owner" | "dueDate" | "startedAt">> }[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const u of updates) {
      await tx
        .update(workItemSteps)
        .set(u.patch)
        .where(and(eq(workItemSteps.userId, userId), eq(workItemSteps.itemId, itemId), eq(workItemSteps.stepKey, u.stepKey)));
    }
  });
}

export type OpenStepRow = {
  itemId: string;
  title: string;
  workspaceId: string | null;
  itemStatus: string;
  scheduledAt: Date | null;
  stepKey: string;
  label: string;
  owner: string;
  dueDate: string | null;
};

/** Steps still to do (not done, not n/a) on live items, with the item they belong to. */
export async function listOpenSteps(
  userId: string,
  f: { workspaceId?: string; owner?: string; dueBefore?: string; from?: string; to?: string; withDueOnly?: boolean; limit?: number } = {},
): Promise<OpenStepRow[]> {
  const parts = [
    eq(workItemSteps.userId, userId),
    eq(workItemSteps.done, false),
    eq(workItemSteps.na, false),
    inArray(workItems.status, ["todo", "doing"]),
  ];
  if (f.workspaceId) parts.push(eq(workItems.workspaceId, f.workspaceId));
  if (f.owner) parts.push(eq(workItemSteps.owner, f.owner));
  if (f.dueBefore) parts.push(sql`${workItemSteps.dueDate} is not null and ${workItemSteps.dueDate} <= ${f.dueBefore}::date`);
  if (f.from) parts.push(sql`${workItemSteps.dueDate} >= ${f.from}::date`);
  if (f.to) parts.push(sql`${workItemSteps.dueDate} <= ${f.to}::date`);
  if (f.withDueOnly) parts.push(sql`${workItemSteps.dueDate} is not null`);
  return db
    .select({
      itemId: workItems.id,
      title: workItems.title,
      workspaceId: workItems.workspaceId,
      itemStatus: workItems.status,
      scheduledAt: workItems.scheduledAt,
      stepKey: workItemSteps.stepKey,
      label: workItemSteps.label,
      owner: workItemSteps.owner,
      dueDate: workItemSteps.dueDate,
    })
    .from(workItemSteps)
    .innerJoin(workItems, eq(workItems.id, workItemSteps.itemId))
    .where(and(...parts))
    .orderBy(sql`${workItemSteps.dueDate} asc nulls last`, asc(workItems.scheduledAt), asc(workItemSteps.position))
    .limit(f.limit ?? 300);
}

/** Every item that carries a step template and is still open (any workspace). */
export async function listActiveTemplatedItems(userId: string): Promise<WorkItemRow[]> {
  return db
    .select()
    .from(workItems)
    .where(and(eq(workItems.userId, userId), isNotNull(workItems.template), inArray(workItems.status, ["todo", "doing"])))
    .orderBy(asc(workItems.scheduledAt));
}

export async function deleteWorkItem(userId: string, id: string): Promise<boolean> {
  const gone = await db.delete(workItems).where(and(eq(workItems.userId, userId), eq(workItems.id, id))).returning({ id: workItems.id });
  return gone.length > 0;
}

import "server-only";

import { and, asc, desc, eq, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "../client";
import {
  outreachEvents,
  type OutreachEventRow,
  type NewOutreachTrackerRow,
  type OutreachTrackerRow,
  outreachTracker,
} from "../schema/outreach-tracker";

/**
 * Which outreach a view covers: every row (undefined), personal outreach
 * only (null: no workspace), or one workspace (its id).
 */
export type OutreachScope = string | null | undefined;

function scopeCond(scope: OutreachScope) {
  if (scope === undefined) return undefined;
  return scope === null ? isNull(outreachTracker.workspaceId) : eq(outreachTracker.workspaceId, scope);
}

// ── CRUD ──────────────────────────────────────────────────────────────

export async function createOutreach(
  input: NewOutreachTrackerRow
): Promise<OutreachTrackerRow> {
  const [row] = await db.insert(outreachTracker).values(input).returning();
  if (!row) throw new Error("createOutreach: insert returned no row");
  return row;
}

export async function getOutreachById(
  id: string,
  userId: string
): Promise<OutreachTrackerRow | null> {
  const rows = await db
    .select()
    .from(outreachTracker)
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listOutreach(
  userId: string,
  filters?: {
    status?: string;
    priority?: string;
    channel?: string;
    scope?: OutreachScope;
  }
): Promise<OutreachTrackerRow[]> {
  const conditions = [eq(outreachTracker.userId, userId)];
  const sc = scopeCond(filters?.scope);
  if (sc) conditions.push(sc);

  if (filters?.status) {
    conditions.push(eq(outreachTracker.status, filters.status));
  }
  if (filters?.priority) {
    conditions.push(eq(outreachTracker.priority, filters.priority));
  }
  if (filters?.channel) {
    conditions.push(eq(outreachTracker.channel, filters.channel));
  }

  return db
    .select()
    .from(outreachTracker)
    .where(and(...conditions))
    .orderBy(desc(outreachTracker.updatedAt));
}

export async function updateOutreach(
  id: string,
  userId: string,
  data: Partial<NewOutreachTrackerRow>
): Promise<void> {
  await db
    .update(outreachTracker)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

export async function deleteOutreach(id: string, userId: string): Promise<void> {
  await db
    .delete(outreachTracker)
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

// ── Follow-up helpers ─────────────────────────────────────────────────

export async function markAsSent(id: string, userId: string): Promise<void> {
  await db
    .update(outreachTracker)
    .set({
      status: "sent",
      sentAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

export async function recordReply(
  id: string,
  userId: string,
  responseNote?: string
): Promise<void> {
  await db
    .update(outreachTracker)
    .set({
      status: "replied",
      repliedAt: new Date(),
      responseNote: responseNote ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

export async function markFollowUp(id: string, userId: string): Promise<void> {
  await db
    .update(outreachTracker)
    .set({
      lastFollowUpAt: new Date(),
      followUpCount: sql`${outreachTracker.followUpCount} + 1`,
      updatedAt: new Date(),
    })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

export async function markWon(
  id: string,
  userId: string,
  actualValue: number
): Promise<void> {
  await db
    .update(outreachTracker)
    .set({
      status: "won",
      actualValue,
      updatedAt: new Date(),
    })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

export async function markLost(id: string, userId: string): Promise<void> {
  await db
    .update(outreachTracker)
    .set({
      status: "lost",
      updatedAt: new Date(),
    })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId)));
}

// ── Dashboard stats ───────────────────────────────────────────────────

export async function getOutreachStats(userId: string, scope?: OutreachScope) {
  const sc = scopeCond(scope);
  const rows = await db
    .select({
      status: outreachTracker.status,
      count: sql<number>`count(*)::int`,
    })
    .from(outreachTracker)
    .where(sc ? and(eq(outreachTracker.userId, userId), sc) : eq(outreachTracker.userId, userId))
    .groupBy(outreachTracker.status);

  const stats: Record<string, number> = {
    draft: 0,
    sent: 0,
    opened: 0,
    replied: 0,
    interested: 0,
    won: 0,
    lost: 0,
    ghosted: 0,
    total: 0,
  };

  for (const row of rows) {
    if (row.status in stats) {
      stats[row.status] = row.count;
    }
    stats.total = (stats.total ?? 0) + row.count;
  }

  return stats;
}

// ── Follow-ups due (today and overdue) ────────────────────────────────

export async function getFollowUpsDue(
  userId: string,
  scope?: OutreachScope,
): Promise<OutreachTrackerRow[]> {
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);
  const sc = scopeCond(scope);

  return db
    .select()
    .from(outreachTracker)
    .where(
      and(
        eq(outreachTracker.userId, userId),
        inArray(outreachTracker.status, ["sent", "opened", "replied", "interested"]),
        lte(outreachTracker.nextFollowUpAt, todayEnd),
        ...(sc ? [sc] : []),
      )
    )
    .orderBy(outreachTracker.nextFollowUpAt);
}

/** Outreach rows per workspace (null = personal), for the scope tabs. */
export async function countOutreachByWorkspace(
  userId: string,
): Promise<{ workspaceId: string | null; count: number }[]> {
  return db
    .select({ workspaceId: outreachTracker.workspaceId, count: sql<number>`count(*)::int` })
    .from(outreachTracker)
    .where(eq(outreachTracker.userId, userId))
    .groupBy(outreachTracker.workspaceId);
}

// ── Table view and history ────────────────────────────────────────────

export const OUTREACH_SORTS = ["recent", "followup", "name", "value"] as const;

/** One page of prospects for the table, with the total for paging. */
export async function listOutreachPage(
  userId: string,
  f: { scope?: OutreachScope; status?: string; q?: string; sort?: (typeof OUTREACH_SORTS)[number]; source?: string; stage?: string; limit?: number; offset?: number },
): Promise<{ rows: OutreachTrackerRow[]; total: number }> {
  const parts = [eq(outreachTracker.userId, userId)];
  const sc = scopeCond(f.scope);
  if (sc) parts.push(sc);
  if (f.source === "none") parts.push(isNull(outreachTracker.source));
  else if (f.source) parts.push(eq(outreachTracker.source, f.source));
  if (f.stage === "none") parts.push(isNull(outreachTracker.leadStage));
  else if (f.stage) parts.push(eq(outreachTracker.leadStage, f.stage));
  if (f.status === "contacted") parts.push(inArray(outreachTracker.status, ["sent", "opened"]));
  else if (f.status) parts.push(eq(outreachTracker.status, f.status));
  if (f.q?.trim()) {
    const like = `%${f.q.trim()}%`;
    parts.push(or(ilike(outreachTracker.companyName, like), ilike(outreachTracker.contactName, like), ilike(outreachTracker.contactEmail, like), ilike(outreachTracker.website, like))!);
  }
  const where = and(...parts);
  const order =
    f.sort === "followup"
      ? [sql`${outreachTracker.nextFollowUpAt} asc nulls last`]
      : f.sort === "name"
        ? [sql`lower(coalesce(${outreachTracker.companyName}, ${outreachTracker.contactName}, ${outreachTracker.contactEmail})) asc`]
        : f.sort === "value"
          ? [sql`coalesce(${outreachTracker.actualValue}, ${outreachTracker.estimatedValue}, 0) desc`]
          : [desc(outreachTracker.updatedAt)];
  const [rows, [c]] = await Promise.all([
    db.select().from(outreachTracker).where(where).orderBy(...order).limit(f.limit ?? 25).offset(f.offset ?? 0),
    db.select({ n: sql<number>`count(*)::int` }).from(outreachTracker).where(where),
  ]);
  return { rows, total: c?.n ?? 0 };
}

export async function listOutreachEvents(userId: string, outreachId: string): Promise<OutreachEventRow[]> {
  return db
    .select()
    .from(outreachEvents)
    .where(and(eq(outreachEvents.userId, userId), eq(outreachEvents.outreachId, outreachId)))
    .orderBy(desc(outreachEvents.occurredAt), desc(outreachEvents.createdAt));
}

/** Last time anything happened with each prospect (for the table column). */
export async function lastOutreachTouch(userId: string, ids: string[]): Promise<Map<string, { at: Date; kind: string; direction: string | null }>> {
  if (!ids.length) return new Map();
  const rows = await db
    .selectDistinctOn([outreachEvents.outreachId], { id: outreachEvents.outreachId, at: outreachEvents.occurredAt, kind: outreachEvents.kind, direction: outreachEvents.direction })
    .from(outreachEvents)
    .where(and(eq(outreachEvents.userId, userId), inArray(outreachEvents.outreachId, ids), sql`${outreachEvents.kind} <> 'status'`))
    .orderBy(asc(outreachEvents.outreachId), desc(outreachEvents.occurredAt));
  return new Map(rows.map((r) => [r.id, { at: r.at, kind: r.kind, direction: r.direction }]));
}

/** Adds a history line. With an externalId, the same message is stored once (returns null on a repeat). */
export async function addOutreachEvent(v: typeof outreachEvents.$inferInsert): Promise<OutreachEventRow | null> {
  const rows = await db.insert(outreachEvents).values(v).onConflictDoNothing().returning();
  return rows[0] ?? null;
}

/** Where prospects came from, with counts (for the Source filter). */
export async function listOutreachSources(userId: string, scope?: OutreachScope): Promise<{ source: string | null; count: number }[]> {
  const sc = scopeCond(scope);
  return db
    .select({ source: outreachTracker.source, count: sql<number>`count(*)::int` })
    .from(outreachTracker)
    .where(sc ? and(eq(outreachTracker.userId, userId), sc) : eq(outreachTracker.userId, userId))
    .groupBy(outreachTracker.source)
    .orderBy(desc(sql`count(*)`));
}

/** Prospects per lead-finder stage (for the Stage filter). */
export async function listOutreachLeadStages(userId: string, scope?: OutreachScope): Promise<{ stage: string | null; count: number }[]> {
  const sc = scopeCond(scope);
  return db
    .select({ stage: outreachTracker.leadStage, count: sql<number>`count(*)::int` })
    .from(outreachTracker)
    .where(sc ? and(eq(outreachTracker.userId, userId), sc) : eq(outreachTracker.userId, userId))
    .groupBy(outreachTracker.leadStage);
}

import "server-only";

import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";

import { db } from "../client";
import {
  roadmapChapters,
  roadmapNotes,
  roadmapReleases,
  roadmapScheduleChanges,
  roadmapTasks,
  roadmapTracks,
  type RoadmapChapterRow,
  type RoadmapChangeRow,
  type RoadmapNoteRow,
  type RoadmapTaskRow,
  type RoadmapReleaseRow,
  type RoadmapTrackRow,
} from "../schema/roadmap";

export type RoadmapScope = { userId: string; workspaceId: string };
type Scope = RoadmapScope;

// ─── Tracks ──────────────────────────────────────────────────────────

export async function listTracks(s: Scope, withArchived = false): Promise<RoadmapTrackRow[]> {
  const parts = [eq(roadmapTracks.userId, s.userId), eq(roadmapTracks.workspaceId, s.workspaceId)];
  if (!withArchived) parts.push(eq(roadmapTracks.archived, false));
  return db.select().from(roadmapTracks).where(and(...parts)).orderBy(asc(roadmapTracks.position), asc(roadmapTracks.name));
}

/** Insert or update by (workspace, name). */
export async function upsertTrack(
  s: Scope,
  v: { name: string; color?: string; icon?: string | null; position?: number; archived?: boolean },
): Promise<{ row: RoadmapTrackRow; created: boolean }> {
  const [cur] = await db
    .select()
    .from(roadmapTracks)
    .where(and(eq(roadmapTracks.userId, s.userId), eq(roadmapTracks.workspaceId, s.workspaceId), sql`lower(${roadmapTracks.name}) = lower(${v.name})`))
    .limit(1);
  if (cur) {
    const patch: Partial<RoadmapTrackRow> = {};
    if (v.color !== undefined) patch.color = v.color;
    if (v.icon !== undefined) patch.icon = v.icon;
    if (v.position !== undefined) patch.position = v.position;
    if (v.archived !== undefined) patch.archived = v.archived;
    if (!Object.keys(patch).length) return { row: cur, created: false };
    const [row] = await db.update(roadmapTracks).set(patch).where(eq(roadmapTracks.id, cur.id)).returning();
    return { row: row!, created: false };
  }
  const [row] = await db
    .insert(roadmapTracks)
    .values({ userId: s.userId, workspaceId: s.workspaceId, name: v.name, color: v.color ?? "orange", icon: v.icon ?? null, position: v.position ?? 0, archived: v.archived ?? false })
    .returning();
  return { row: row!, created: true };
}

export async function findTrack(s: Scope, ref: string): Promise<RoadmapTrackRow | null> {
  const isId = /^[0-9a-f-]{36}$/i.test(ref);
  const [row] = await db
    .select()
    .from(roadmapTracks)
    .where(and(eq(roadmapTracks.userId, s.userId), eq(roadmapTracks.workspaceId, s.workspaceId), isId ? eq(roadmapTracks.id, ref) : sql`lower(${roadmapTracks.name}) = lower(${ref})`))
    .limit(1);
  return row ?? null;
}

// ─── Releases ────────────────────────────────────────────────────────

export async function listReleases(s: Scope, f: { trackId?: string; env?: string; limit?: number } = {}): Promise<RoadmapReleaseRow[]> {
  const parts = [eq(roadmapReleases.userId, s.userId), eq(roadmapReleases.workspaceId, s.workspaceId)];
  if (f.trackId) parts.push(eq(roadmapReleases.trackId, f.trackId));
  if (f.env) parts.push(eq(roadmapReleases.env, f.env));
  return db
    .select()
    .from(roadmapReleases)
    .where(and(...parts))
    .orderBy(sql`${roadmapReleases.releasedOn} desc nulls first`, desc(roadmapReleases.version))
    .limit(f.limit ?? 200);
}

export async function findRelease(s: Scope, ref: string): Promise<RoadmapReleaseRow | null> {
  const isId = /^[0-9a-f-]{36}$/i.test(ref);
  const [row] = await db
    .select()
    .from(roadmapReleases)
    .where(and(eq(roadmapReleases.userId, s.userId), eq(roadmapReleases.workspaceId, s.workspaceId), isId ? eq(roadmapReleases.id, ref) : eq(roadmapReleases.version, ref)))
    .limit(1);
  return row ?? null;
}

export async function insertRelease(s: Scope, v: Omit<typeof roadmapReleases.$inferInsert, "userId" | "workspaceId">): Promise<RoadmapReleaseRow> {
  const [row] = await db.insert(roadmapReleases).values({ ...v, userId: s.userId, workspaceId: s.workspaceId }).returning();
  return row!;
}

export async function updateRelease(s: Scope, id: string, patch: Partial<typeof roadmapReleases.$inferInsert>): Promise<RoadmapReleaseRow | null> {
  const [row] = await db
    .update(roadmapReleases)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(roadmapReleases.userId, s.userId), eq(roadmapReleases.workspaceId, s.workspaceId), eq(roadmapReleases.id, id)))
    .returning();
  return row ?? null;
}

export async function releaseVersions(s: Scope): Promise<Set<string>> {
  const rows = await db
    .select({ v: roadmapReleases.version })
    .from(roadmapReleases)
    .where(and(eq(roadmapReleases.userId, s.userId), eq(roadmapReleases.workspaceId, s.workspaceId)));
  return new Set(rows.map((r) => r.v));
}

// ─── Chapters (read side used by the overview; writes come in step 2) ─

export async function listChapters(s: Scope, f: { statuses?: string[]; trackId?: string } = {}): Promise<RoadmapChapterRow[]> {
  const parts = [eq(roadmapChapters.userId, s.userId), eq(roadmapChapters.workspaceId, s.workspaceId)];
  if (f.statuses?.length) parts.push(inArray(roadmapChapters.status, f.statuses));
  if (f.trackId) parts.push(eq(roadmapChapters.trackId, f.trackId));
  return db.select().from(roadmapChapters).where(and(...parts)).orderBy(asc(roadmapChapters.position), sql`${roadmapChapters.plannedStart} asc nulls last`);
}

export async function chapterTaskCounts(userId: string, chapterIds: string[]): Promise<Map<string, { done: number; total: number }>> {
  if (!chapterIds.length) return new Map();
  const rows = await db
    .select({
      id: roadmapTasks.chapterId,
      total: sql<number>`count(*) filter (where ${roadmapTasks.status} <> 'dropped')::int`,
      done: sql<number>`count(*) filter (where ${roadmapTasks.status} = 'done')::int`,
    })
    .from(roadmapTasks)
    .where(and(eq(roadmapTasks.userId, userId), inArray(roadmapTasks.chapterId, chapterIds)))
    .groupBy(roadmapTasks.chapterId);
  return new Map(rows.map((r) => [r.id, { done: r.done, total: r.total }]));
}

export async function searchNotes(s: Scope, q: string, limit = 30) {
  const like = `%${q}%`;
  return db
    .select()
    .from(roadmapNotes)
    .where(and(eq(roadmapNotes.userId, s.userId), eq(roadmapNotes.workspaceId, s.workspaceId), or(ilike(roadmapNotes.title, like), ilike(roadmapNotes.body, like), sql`${q} = any(${roadmapNotes.tags})`)))
    .orderBy(desc(roadmapNotes.createdAt))
    .limit(limit);
}

export async function listScheduleChanges(s: Scope, limit = 50) {
  return db
    .select()
    .from(roadmapScheduleChanges)
    .where(and(eq(roadmapScheduleChanges.userId, s.userId), eq(roadmapScheduleChanges.workspaceId, s.workspaceId)))
    .orderBy(desc(roadmapScheduleChanges.createdAt))
    .limit(limit);
}


// ─── Chapter writes ──────────────────────────────────────────────────

export async function findChapter(s: Scope, ref: string): Promise<RoadmapChapterRow | null> {
  const isId = /^[0-9a-f-]{36}$/i.test(ref);
  const [row] = await db
    .select()
    .from(roadmapChapters)
    .where(
      and(
        eq(roadmapChapters.userId, s.userId),
        eq(roadmapChapters.workspaceId, s.workspaceId),
        isId ? eq(roadmapChapters.id, ref) : or(sql`lower(${roadmapChapters.code}) = lower(${ref})`, sql`lower(${roadmapChapters.title}) = lower(${ref})`),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function nextChapterPosition(s: Scope): Promise<number> {
  const [r] = await db
    .select({ m: sql<number>`coalesce(max(${roadmapChapters.position}), 0)::int` })
    .from(roadmapChapters)
    .where(and(eq(roadmapChapters.userId, s.userId), eq(roadmapChapters.workspaceId, s.workspaceId)));
  return (r?.m ?? 0) + 1;
}

export async function insertChapter(s: Scope, v: Omit<typeof roadmapChapters.$inferInsert, "userId" | "workspaceId">): Promise<RoadmapChapterRow> {
  const [row] = await db.insert(roadmapChapters).values({ ...v, userId: s.userId, workspaceId: s.workspaceId }).returning();
  return row!;
}

export async function updateChapter(s: Scope, id: string, patch: Partial<typeof roadmapChapters.$inferInsert>): Promise<RoadmapChapterRow | null> {
  const [row] = await db
    .update(roadmapChapters)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(roadmapChapters.userId, s.userId), eq(roadmapChapters.workspaceId, s.workspaceId), eq(roadmapChapters.id, id)))
    .returning();
  return row ?? null;
}

// ─── Tasks ───────────────────────────────────────────────────────────

export async function listChapterTasks(userId: string, chapterIds: string[]): Promise<RoadmapTaskRow[]> {
  if (!chapterIds.length) return [];
  return db
    .select()
    .from(roadmapTasks)
    .where(and(eq(roadmapTasks.userId, userId), inArray(roadmapTasks.chapterId, chapterIds)))
    .orderBy(asc(roadmapTasks.position), asc(roadmapTasks.createdAt));
}

export async function findRoadmapTask(userId: string, chapterId: string, ref: string): Promise<RoadmapTaskRow | null> {
  const isId = /^[0-9a-f-]{36}$/i.test(ref);
  const [row] = await db
    .select()
    .from(roadmapTasks)
    .where(and(eq(roadmapTasks.userId, userId), eq(roadmapTasks.chapterId, chapterId), isId ? eq(roadmapTasks.id, ref) : sql`lower(${roadmapTasks.title}) = lower(${ref})`))
    .limit(1);
  return row ?? null;
}

/** Inserts tasks whose title the chapter does not have yet; returns only the new rows. */
export async function insertTasks(userId: string, chapterId: string, rows: { title: string; assignee?: string | null; status?: string }[]): Promise<RoadmapTaskRow[]> {
  if (!rows.length) return [];
  const [m] = await db.select({ m: sql<number>`coalesce(max(${roadmapTasks.position}), 0)::int` }).from(roadmapTasks).where(eq(roadmapTasks.chapterId, chapterId));
  const start = (m?.m ?? 0) + 1;
  return db
    .insert(roadmapTasks)
    .values(rows.map((r, i) => ({ userId, chapterId, title: r.title, assignee: r.assignee ?? null, status: r.status ?? "pending", position: start + i })))
    .onConflictDoNothing({ target: [roadmapTasks.chapterId, roadmapTasks.title] })
    .returning();
}

export async function updateRoadmapTask(userId: string, id: string, patch: Partial<typeof roadmapTasks.$inferInsert>): Promise<RoadmapTaskRow | null> {
  const [row] = await db.update(roadmapTasks).set(patch).where(and(eq(roadmapTasks.userId, userId), eq(roadmapTasks.id, id))).returning();
  return row ?? null;
}

// ─── Notes and the schedule log ──────────────────────────────────────

export async function insertNote(s: Scope, v: Omit<typeof roadmapNotes.$inferInsert, "userId" | "workspaceId">): Promise<RoadmapNoteRow> {
  const [row] = await db.insert(roadmapNotes).values({ ...v, userId: s.userId, workspaceId: s.workspaceId }).returning();
  return row!;
}

export async function listNotesFor(s: Scope, attachType: string, attachIds: string[]): Promise<RoadmapNoteRow[]> {
  if (!attachIds.length) return [];
  return db
    .select()
    .from(roadmapNotes)
    .where(and(eq(roadmapNotes.userId, s.userId), eq(roadmapNotes.workspaceId, s.workspaceId), eq(roadmapNotes.attachType, attachType), inArray(roadmapNotes.attachId, attachIds)))
    .orderBy(desc(roadmapNotes.createdAt));
}

export async function listAllNotes(s: Scope, limit = 100): Promise<RoadmapNoteRow[]> {
  return db
    .select()
    .from(roadmapNotes)
    .where(and(eq(roadmapNotes.userId, s.userId), eq(roadmapNotes.workspaceId, s.workspaceId)))
    .orderBy(desc(roadmapNotes.createdAt))
    .limit(limit);
}

export async function insertScheduleChanges(s: Scope, rows: Omit<typeof roadmapScheduleChanges.$inferInsert, "userId" | "workspaceId">[]): Promise<RoadmapChangeRow[]> {
  if (!rows.length) return [];
  return db
    .insert(roadmapScheduleChanges)
    .values(rows.map((r) => ({ ...r, userId: s.userId, workspaceId: s.workspaceId })))
    .returning();
}

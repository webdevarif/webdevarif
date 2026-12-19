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


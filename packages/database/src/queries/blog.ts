import "server-only";

import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";

import { db } from "../client";
import {
  blogContents,
  blogImages,
  blogPlans,
  blogResults,
  blogStages,
  blogTopics,
  type BlogContentRow,
  type BlogImageRow,
  type BlogPlanRow,
  type BlogResultRow,
  type BlogStageRow,
  type BlogTopicRow,
} from "../schema/blog";

/** Every blog query is limited to one user's workspace; child rows are reached through a topic found in that scope. */
export type BlogScope = { userId: string; workspaceId: string };

export async function getBlogPlan(s: BlogScope): Promise<BlogPlanRow | null> {
  const [row] = await db.select().from(blogPlans).where(and(eq(blogPlans.workspaceId, s.workspaceId), eq(blogPlans.userId, s.userId))).limit(1);
  return row ?? null;
}

export async function saveBlogPlan(s: BlogScope, v: Omit<typeof blogPlans.$inferInsert, "userId" | "workspaceId" | "updatedAt">): Promise<BlogPlanRow> {
  const [row] = await db
    .insert(blogPlans)
    .values({ ...v, userId: s.userId, workspaceId: s.workspaceId })
    .onConflictDoUpdate({ target: blogPlans.workspaceId, set: { ...v, updatedAt: new Date() } })
    .returning();
  if (!row) throw new Error("blog plan save returned no row");
  return row;
}

export async function listBlogTopics(s: BlogScope): Promise<BlogTopicRow[]> {
  return db
    .select()
    .from(blogTopics)
    .where(and(eq(blogTopics.userId, s.userId), eq(blogTopics.workspaceId, s.workspaceId)))
    .orderBy(asc(blogTopics.createdAt));
}

export async function findBlogTopic(s: BlogScope, slug: string): Promise<BlogTopicRow | null> {
  const [row] = await db
    .select()
    .from(blogTopics)
    .where(and(eq(blogTopics.userId, s.userId), eq(blogTopics.workspaceId, s.workspaceId), eq(blogTopics.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function insertBlogTopic(s: BlogScope, v: Omit<typeof blogTopics.$inferInsert, "userId" | "workspaceId">): Promise<BlogTopicRow> {
  // A second writer with the same slug at the same moment keeps the first row: idempotent by slug.
  const [row] = await db
    .insert(blogTopics)
    .values({ ...v, userId: s.userId, workspaceId: s.workspaceId })
    .onConflictDoNothing({ target: [blogTopics.workspaceId, blogTopics.slug] })
    .returning();
  if (row) return row;
  const found = await findBlogTopic(s, v.slug);
  if (!found) throw new Error("blog topic insert returned no row");
  return found;
}

export async function updateBlogTopic(s: BlogScope, id: string, patch: Partial<typeof blogTopics.$inferInsert>): Promise<BlogTopicRow | null> {
  const [row] = await db
    .update(blogTopics)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(blogTopics.id, id), eq(blogTopics.userId, s.userId), eq(blogTopics.workspaceId, s.workspaceId)))
    .returning();
  return row ?? null;
}

export async function listBlogStages(topicIds: string[]): Promise<BlogStageRow[]> {
  if (!topicIds.length) return [];
  return db.select().from(blogStages).where(inArray(blogStages.topicId, topicIds));
}

export async function saveBlogStage(
  topicId: string,
  stage: string,
  state: string,
  note: string | null,
  at: Date,
): Promise<BlogStageRow> {
  const start = state === "running" ? at : null;
  const finish = state === "running" ? null : at;
  const [row] = await db
    .insert(blogStages)
    .values({ topicId, stage, state, note, startedAt: start ?? at, finishedAt: finish, updatedAt: at })
    .onConflictDoUpdate({
      target: [blogStages.topicId, blogStages.stage],
      set: {
        state,
        note,
        // A stage keeps its first start; a new run of a finished stage starts again.
        startedAt:
          state === "running"
            ? sql`case when ${blogStages.state} = 'running' then ${blogStages.startedAt} else ${at.toISOString()}::timestamptz end`
            : sql`coalesce(${blogStages.startedAt}, ${at.toISOString()}::timestamptz)`,
        finishedAt: finish,
        updatedAt: at,
      },
    })
    .returning();
  if (!row) throw new Error("blog stage save returned no row");
  return row;
}

export async function listBlogResults(topicIds: string[], since?: string): Promise<BlogResultRow[]> {
  if (!topicIds.length) return [];
  return db
    .select()
    .from(blogResults)
    .where(since ? and(inArray(blogResults.topicId, topicIds), gte(blogResults.day, since)) : inArray(blogResults.topicId, topicIds))
    .orderBy(desc(blogResults.day));
}

export async function saveBlogResult(v: typeof blogResults.$inferInsert): Promise<BlogResultRow> {
  const { topicId: _t, day: _d, ...set } = v;
  const [row] = await db
    .insert(blogResults)
    .values(v)
    .onConflictDoUpdate({ target: [blogResults.topicId, blogResults.day], set: { ...set, loggedAt: new Date() } })
    .returning();
  if (!row) throw new Error("blog result save returned no row");
  return row;
}

export async function getBlogContent(topicId: string): Promise<BlogContentRow | null> {
  const [row] = await db.select().from(blogContents).where(eq(blogContents.topicId, topicId)).limit(1);
  return row ?? null;
}

export async function listBlogContents(topicIds: string[]): Promise<BlogContentRow[]> {
  if (!topicIds.length) return [];
  return db.select().from(blogContents).where(inArray(blogContents.topicId, topicIds));
}

export async function saveBlogContent(v: Omit<typeof blogContents.$inferInsert, "updatedAt">): Promise<BlogContentRow> {
  const { topicId: _t, ...rest } = v;
  // A field left undefined keeps its stored value (source, cover and review are optional for older callers).
  const set = Object.fromEntries(Object.entries(rest).filter(([, x]) => x !== undefined));
  const [row] = await db
    .insert(blogContents)
    .values(v)
    .onConflictDoUpdate({ target: blogContents.topicId, set: { ...set, updatedAt: new Date() } })
    .returning();
  if (!row) throw new Error("blog content save returned no row");
  return row;
}

export async function listBlogImages(topicIds: string[]): Promise<BlogImageRow[]> {
  if (!topicIds.length) return [];
  return db.select().from(blogImages).where(inArray(blogImages.topicId, topicIds)).orderBy(asc(blogImages.createdAt));
}

export async function findBlogImage(id: string): Promise<(BlogImageRow & { userId: string }) | null> {
  const [row] = await db
    .select({ img: blogImages, userId: blogTopics.userId })
    .from(blogImages)
    .innerJoin(blogTopics, eq(blogTopics.id, blogImages.topicId))
    .where(eq(blogImages.id, id))
    .limit(1);
  return row ? { ...row.img, userId: row.userId } : null;
}

export async function countBlogImages(where: { topicId?: string; workspaceId?: string; since?: Date }): Promise<number> {
  const conds = [
    where.topicId ? eq(blogImages.topicId, where.topicId) : undefined,
    where.workspaceId ? eq(blogImages.workspaceId, where.workspaceId) : undefined,
    where.since ? gte(blogImages.createdAt, where.since) : undefined,
  ].filter((c): c is NonNullable<typeof c> => Boolean(c));
  const [row] = await db.select({ n: count() }).from(blogImages).where(and(...conds));
  return Number(row?.n ?? 0);
}

export async function insertBlogImage(v: typeof blogImages.$inferInsert): Promise<BlogImageRow> {
  const [row] = await db.insert(blogImages).values(v).returning();
  if (!row) throw new Error("blog image insert returned no row");
  return row;
}

/** Marks the stored source as reviewed (the caller has checked the hash against it). */
export async function setBlogReviewed(topicId: string, sha: string | null): Promise<void> {
  await db.update(blogContents).set({ reviewedSha256: sha }).where(eq(blogContents.topicId, topicId));
}

import "server-only";

import { lt, and, asc, desc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";

import { db } from "../client";
import { workspaceConnections } from "../schema/crm";
import { outreachEvents, outreachTracker, type OutreachTrackerRow } from "../schema/outreach-tracker";

/**
 * Sending outreach mail and reading the replies. Sends are claimed with one
 * conditional UPDATE (never returned to the queue by a timer): a crash after
 * the mail left must not send it twice, so a stuck "sending" waits for the
 * owner.
 */

/** Moves one prospect from an allowed stage to "sending". Null when someone else got there first. */
export async function claimForSend(userId: string, id: string, fromStages: string[]): Promise<OutreachTrackerRow | null> {
  const [row] = await db
    .update(outreachTracker)
    .set({ leadStage: "sending", updatedAt: new Date() })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId), inArray(outreachTracker.leadStage, fromStages), eq(outreachTracker.status, "draft")))
    .returning();
  return row ?? null;
}

/** Mails (first mails and follow-ups) the pipeline sent for this workspace since a time. */
export async function countPipelineSendsSince(userId: string, workspaceId: string, since: Date): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), inArray(outreachEvents.kind, ["sent", "followup"]), sql`${outreachEvents.externalId} like 'send:%'`, gte(outreachEvents.occurredAt, since)));
  return r?.n ?? 0;
}

/** When the pipeline last sent for this workspace. */
export async function lastPipelineSendAt(userId: string, workspaceId: string): Promise<Date | null> {
  const [r] = await db
    .select({ at: outreachEvents.occurredAt })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), inArray(outreachEvents.kind, ["sent", "followup"]), sql`${outreachEvents.externalId} like 'send:%'`))
    .orderBy(desc(outreachEvents.occurredAt))
    .limit(1);
  return r?.at ?? null;
}

/** Host of a store URL without "www.", lower case; null when it is not a URL. */
export function storeHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/**
 * True when another prospect with this address, or for the same store
 * (website host), was already written to, lost, or asked to be left alone:
 * a store that said no is never mailed again from a duplicate prospect.
 */
export async function addressAlreadyUsed(userId: string, email: string, exceptId: string, website?: string | null): Promise<boolean> {
  const host = storeHost(website);
  const sameStore = host
    ? sql`(lower(${outreachTracker.contactEmail}) = ${email.toLowerCase()} or regexp_replace(regexp_replace(lower(coalesce(${outreachTracker.website}, '')), '^https?://', ''), '^www[.]|/.*$', '', 'g') = ${host})`
    : sql`lower(${outreachTracker.contactEmail}) = ${email.toLowerCase()}`;
  const [r] = await db
    .select({ id: outreachTracker.id })
    .from(outreachTracker)
    .where(
      and(
        eq(outreachTracker.userId, userId),
        ne(outreachTracker.id, exceptId),
        sameStore,
        sql`(${outreachTracker.status} <> 'draft' or ${outreachTracker.leadData} ->> 'optOut' = 'true' or ${outreachTracker.leadStage} in ('sending','sent'))`,
      ),
    )
    .limit(1);
  return !!r;
}

/** Prospects waiting to go out, best first: approved before plain drafts, then higher fit score. */
export async function listSendQueue(userId: string, workspaceId: string, stages: string[], limit: number): Promise<OutreachTrackerRow[]> {
  return db
    .select()
    .from(outreachTracker)
    .where(and(eq(outreachTracker.userId, userId), eq(outreachTracker.workspaceId, workspaceId), inArray(outreachTracker.leadStage, stages), eq(outreachTracker.status, "draft"), isNotNull(outreachTracker.contactEmail)))
    .orderBy(sql`case when ${outreachTracker.leadStage} = 'approved' then 0 else 1 end`, sql`coalesce((${outreachTracker.leadData} -> 'fit' ->> 'score')::int, 0) desc`, asc(outreachTracker.createdAt))
    .limit(limit);
}

/** Prospects we wrote to since a time that may answer (for the reply check). */
export async function listAwaitingReplies(userId: string, workspaceId: string, since: Date): Promise<OutreachTrackerRow[]> {
  return db
    .select()
    .from(outreachTracker)
    .where(
      and(
        eq(outreachTracker.userId, userId),
        eq(outreachTracker.workspaceId, workspaceId),
        isNotNull(outreachTracker.contactEmail),
        inArray(outreachTracker.status, ["sent", "replied", "interested", "ghosted"]),
        gte(outreachTracker.sentAt, since),
      ),
    )
    .limit(500);
}

/** Drafts whose stored HTML has a link nested inside another link (old template bug). */
export async function listDraftsWithBrokenLinks(limit: number): Promise<OutreachTrackerRow[]> {
  return db
    .select()
    .from(outreachTracker)
    .where(and(inArray(outreachTracker.leadStage, ["drafted", "approved", "check", "send_failed"]), sql`${outreachTracker.leadData} -> 'draft' ->> 'html' ~ 'href="[^"]*<a '`))
    .limit(limit);
}

/** Moves a contacted prospect to "following_up" for one follow-up; null when it changed meanwhile. */
export async function claimForFollowup(userId: string, id: string, followUps: number): Promise<OutreachTrackerRow | null> {
  const [row] = await db
    .update(outreachTracker)
    .set({ leadStage: "following_up", updatedAt: new Date() })
    .where(and(eq(outreachTracker.id, id), eq(outreachTracker.userId, userId), eq(outreachTracker.leadStage, "sent"), eq(outreachTracker.status, "sent"), eq(outreachTracker.followUpCount, followUps)))
    .returning();
  return row ?? null;
}

/** Contacted prospects of a workspace still in the follow-up sequence (no answer yet). */
export async function listFollowupCandidates(userId: string, workspaceId: string, limit = 200): Promise<OutreachTrackerRow[]> {
  return db
    .select()
    .from(outreachTracker)
    .where(and(eq(outreachTracker.userId, userId), eq(outreachTracker.workspaceId, workspaceId), eq(outreachTracker.leadStage, "sent"), eq(outreachTracker.status, "sent")))
    .orderBy(asc(outreachTracker.sentAt))
    .limit(limit);
}

/** When we last wrote to each prospect (sent or follow-up), and whether they ever wrote back. */
export async function lastTouches(userId: string, ids: string[]): Promise<Map<string, { lastOutAt: Date | null; replied: boolean }>> {
  const out = new Map<string, { lastOutAt: Date | null; replied: boolean }>();
  if (!ids.length) return out;
  const rows = await db
    .select({
      id: outreachEvents.outreachId,
      lastOut: sql<Date | null>`max(case when ${outreachEvents.direction} = 'out' then ${outreachEvents.occurredAt} end)`,
      replies: sql<number>`count(*) filter (where ${outreachEvents.kind} = 'reply')::int`,
    })
    .from(outreachEvents)
    .where(and(eq(outreachEvents.userId, userId), inArray(outreachEvents.outreachId, ids)))
    .groupBy(outreachEvents.outreachId);
  for (const r of rows) out.set(r.id, { lastOutAt: r.lastOut ? new Date(r.lastOut) : null, replied: r.replies > 0 });
  return out;
}

/** The workspace's last first-mail sends, newest first, with how each one ended. */
export async function recentSendOutcomes(userId: string, workspaceId: string, limit = 20): Promise<{ bounced: boolean; unsubscribed: boolean }[]> {
  const rows = await db
    .select({ data: outreachTracker.leadData })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), eq(outreachEvents.kind, "sent"), sql`${outreachEvents.externalId} like 'send:%'`))
    .orderBy(desc(outreachEvents.occurredAt))
    .limit(limit);
  return rows.map((r) => {
    const d = (r.data ?? {}) as { bounced?: boolean; ended?: string };
    return { bounced: d.bounced === true, unsubscribed: d.ended === "unsubscribe" };
  });
}

/** Pipeline counts for a workspace in a time range (daily digest). */
export async function outreachDayCounts(userId: string, workspaceId: string, from: Date, to: Date): Promise<{ sent: number; followups: number; replies: number; bounces: number; holds: number }> {
  const [r] = await db
    .select({
      sent: sql<number>`count(*) filter (where ${outreachEvents.kind} = 'sent' and ${outreachEvents.externalId} like 'send:%')::int`,
      followups: sql<number>`count(*) filter (where ${outreachEvents.kind} = 'followup' and ${outreachEvents.externalId} like 'send:%')::int`,
      replies: sql<number>`count(*) filter (where ${outreachEvents.kind} = 'reply')::int`,
      bounces: sql<number>`count(*) filter (where ${outreachEvents.externalId} like 'bounce:%')::int`,
      holds: sql<number>`count(*) filter (where ${outreachEvents.subject} = 'Held back from auto send')::int`,
    })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), gte(outreachEvents.occurredAt, from), lt(outreachEvents.occurredAt, to)));
  return r ?? { sent: 0, followups: 0, replies: 0, bounces: 0, holds: 0 };
}

/** Merges keys into a connection's config in the database (safe when two jobs touch the same row). */
export async function patchConnectionConfig(id: string, patch: Record<string, unknown>): Promise<void> {
  await db
    .update(workspaceConnections)
    .set({ config: sql`${workspaceConnections.config} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
    .where(eq(workspaceConnections.id, id));
}

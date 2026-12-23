import "server-only";

import { and, asc, desc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";

import { db } from "../client";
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

/** Mails the pipeline sent for this workspace since a time. */
export async function countPipelineSendsSince(userId: string, workspaceId: string, since: Date): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), eq(outreachEvents.kind, "sent"), sql`${outreachEvents.externalId} like 'send:%'`, gte(outreachEvents.occurredAt, since)));
  return r?.n ?? 0;
}

/** When the pipeline last sent for this workspace. */
export async function lastPipelineSendAt(userId: string, workspaceId: string): Promise<Date | null> {
  const [r] = await db
    .select({ at: outreachEvents.occurredAt })
    .from(outreachEvents)
    .innerJoin(outreachTracker, eq(outreachTracker.id, outreachEvents.outreachId))
    .where(and(eq(outreachEvents.userId, userId), eq(outreachTracker.workspaceId, workspaceId), eq(outreachEvents.kind, "sent"), sql`${outreachEvents.externalId} like 'send:%'`))
    .orderBy(desc(outreachEvents.occurredAt))
    .limit(1);
  return r?.at ?? null;
}

/** True when another prospect with this address was already written to, or asked to be left alone. */
export async function addressAlreadyUsed(userId: string, email: string, exceptId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: outreachTracker.id })
    .from(outreachTracker)
    .where(
      and(
        eq(outreachTracker.userId, userId),
        ne(outreachTracker.id, exceptId),
        sql`lower(${outreachTracker.contactEmail}) = ${email.toLowerCase()}`,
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

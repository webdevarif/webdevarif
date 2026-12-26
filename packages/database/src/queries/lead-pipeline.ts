import "server-only";

import { and, eq, inArray, lt, sql } from "drizzle-orm";

import { db } from "../client";
import { workspaceConnections } from "../schema/crm";
import { outreachTracker, type OutreachTrackerRow } from "../schema/outreach-tracker";
import { shopifyShops } from "../schema/shopify-shops";

/**
 * Hands-free lead pipeline: claim prospects waiting at one stage so a job
 * works on each once, even if two runs overlap. A claim older than 30
 * minutes (crashed run) goes back to the queue.
 */
export async function claimLeadsAtStage(from: string, working: string, limit: number, opts: { onlyId?: string } = {}): Promise<OutreachTrackerRow[]> {
  await db
    .update(outreachTracker)
    .set({ leadStage: from })
    .where(and(eq(outreachTracker.leadStage, working), lt(outreachTracker.updatedAt, sql`now() - interval '30 minutes'`)));
  return db.transaction(async (tx) => {
    const picked = await tx
      .select({ id: outreachTracker.id })
      .from(outreachTracker)
      .where(and(eq(outreachTracker.leadStage, from), ...(opts.onlyId ? [eq(outreachTracker.id, opts.onlyId)] : [])))
      .orderBy(outreachTracker.createdAt)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!picked.length) return [];
    return tx
      .update(outreachTracker)
      .set({ leadStage: working, updatedAt: new Date() })
      .where(and(inArray(outreachTracker.id, picked.map((r) => r.id)), eq(outreachTracker.leadStage, from)))
      .returning();
  });
}

/** How many prospects used the paid web-search lookup on this UTC day. */
export async function countLeadLookupsOn(day: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(outreachTracker)
    .where(sql`${outreachTracker.leadData} -> 'enrich' ->> 'searchedOn' = ${day}`);
  return r?.n ?? 0;
}

/** Prospects per lead stage, for the pipeline summary. */
export async function countLeadStages(userId: string, workspaceId?: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ stage: outreachTracker.leadStage, n: sql<number>`count(*)::int` })
    .from(outreachTracker)
    .where(and(eq(outreachTracker.userId, userId), sql`${outreachTracker.leadStage} is not null`, ...(workspaceId ? [eq(outreachTracker.workspaceId, workspaceId)] : [])))
    .groupBy(outreachTracker.leadStage);
  return Object.fromEntries(rows.map((r) => [r.stage ?? "", r.n]));
}

/**
 * Is this store already a merchant of one of the workspace's own Shopify
 * apps? Matches the myshopify domain against the synced Partner shops.
 */
export async function findWorkspaceAppShop(
  userId: string,
  workspaceId: string | null,
  myshopifyDomain: string,
): Promise<{ appGid: string; state: string; shopName: string | null } | null> {
  if (!workspaceId) return null;
  const apps = db
    .select({ gid: workspaceConnections.externalId })
    .from(workspaceConnections)
    .where(and(eq(workspaceConnections.userId, userId), eq(workspaceConnections.workspaceId, workspaceId), eq(workspaceConnections.provider, "shopify_app")));
  const [row] = await db
    .select({ appGid: shopifyShops.appGid, state: shopifyShops.currentState, shopName: shopifyShops.shopName })
    .from(shopifyShops)
    .where(and(sql`lower(${shopifyShops.shopDomain}) = ${myshopifyDomain.toLowerCase()}`, inArray(shopifyShops.appGid, apps)))
    .limit(1);
  return row ?? null;
}

/**
 * Fit checks that failed because the AI service was down: "fit_retry" rows
 * whose wait is over, plus older rows parked at "check" with only an AI
 * error and no result. One at a time, skip locked.
 */
export async function claimFitRetry(): Promise<OutreachTrackerRow | null> {
  return db.transaction(async (tx) => {
    const [picked] = await tx
      .select({ id: outreachTracker.id, stage: outreachTracker.leadStage })
      .from(outreachTracker)
      .where(
        sql`((${outreachTracker.leadStage} = 'fit_retry') or (${outreachTracker.leadStage} = 'check' and ${outreachTracker.leadData} ? 'fitError' and not (${outreachTracker.leadData} ? 'fit')))
          and coalesce((${outreachTracker.leadData} ->> 'fitRetryAfter')::timestamptz, 'epoch'::timestamptz) <= now()`,
      )
      .orderBy(outreachTracker.updatedAt)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!picked) return null;
    const [row] = await tx
      .update(outreachTracker)
      .set({ leadStage: "qualifying", updatedAt: new Date() })
      .where(and(eq(outreachTracker.id, picked.id), eq(outreachTracker.leadStage, picked.stage ?? "")))
      .returning();
    return row ?? null;
  });
}

/**
 * Drafts for stores we write to (no vehicle search now, or unhappy) that were
 * written before store previews existed: back to the fit check, so they are
 * written again around their own preview link. Never owner-edited ones.
 */
export async function requeueDraftsWithoutPreview(limit: number): Promise<number> {
  const rows = await db
    .update(outreachTracker)
    .set({ leadStage: "enriched", updatedAt: new Date() })
    .where(
      sql`${outreachTracker.id} in (select id from ${outreachTracker} where ${outreachTracker.leadStage} in ('drafted', 'check') and ${outreachTracker.status} = 'draft'
        and ${outreachTracker.contactEmail} is not null
        and ${outreachTracker.leadData} -> 'situation' ->> 'action' = 'write'
        and ${outreachTracker.leadData} -> 'situation' ->> 'kind' in ('removed', 'no_ymm', 'unhappy')
        and not (${outreachTracker.leadData} ? 'preview')
        and coalesce(${outreachTracker.leadData} -> 'draft' ->> 'editedByOwner', 'false') <> 'true'
        order by (${outreachTracker.leadData} -> 'situation' ->> 'priority')::int desc nulls last, ${outreachTracker.updatedAt} limit ${limit} for update skip locked)`,
    )
    .returning({ id: outreachTracker.id });
  return rows.length;
}

/** Contacted prospects with a store preview, least recently checked first (for view counts). */
export async function listProspectsWithPreview(limit: number): Promise<OutreachTrackerRow[]> {
  return db
    .select()
    .from(outreachTracker)
    .where(sql`${outreachTracker.status} in ('sent', 'replied', 'interested') and ${outreachTracker.leadData} -> 'preview' ->> 'id' is not null and ${outreachTracker.leadData} -> 'preview' ->> 'url' is not null`)
    .orderBy(sql`${outreachTracker.leadData} -> 'preview' ->> 'viewsAt' asc nulls first`)
    .limit(limit);
}

/**
 * Drafts written before the situation check (no "situation" in lead_data),
 * not approved, not edited by the owner and never sent: back to the fit
 * check so they are judged and written again. A few per run.
 */
export async function requeueDraftsWithoutSituation(limit: number): Promise<number> {
  const rows = await db
    .update(outreachTracker)
    .set({ leadStage: "enriched", updatedAt: new Date() })
    .where(
      sql`${outreachTracker.id} in (select id from ${outreachTracker} where ${outreachTracker.leadStage} in ('drafted', 'fit_no_email', 'check') and ${outreachTracker.status} = 'draft'
        and ${outreachTracker.leadData} ? 'fit' and not (${outreachTracker.leadData} ? 'situation')
        and coalesce(${outreachTracker.leadData} -> 'draft' ->> 'editedByOwner', 'false') <> 'true'
        order by ${outreachTracker.updatedAt} limit ${limit} for update skip locked)`,
    )
    .returning({ id: outreachTracker.id });
  return rows.length;
}

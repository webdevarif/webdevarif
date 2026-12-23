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

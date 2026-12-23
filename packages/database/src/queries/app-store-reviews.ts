import "server-only";

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "../client";
import { appStoreReviews } from "../schema/app-store-reviews";
import { outreachEvents, outreachTracker } from "../schema/outreach-tracker";

export type CollectedReview = {
  reviewId: string;
  storeName: string;
  country: string | null;
  usage: string | null;
  rating: number | null;
  /** YYYY-MM-DD */
  reviewedOn: string | null;
  body: string | null;
  developerReply: string | null;
};

export type ReviewImportResult = {
  received: number;
  inserted: number;
  existing: number;
  prospectsCreated: number;
  prospectsMatched: number;
};

/**
 * Stores one page of collected reviews. A review already stored (same
 * Shopify review id) is skipped. A new review joins the prospect with the
 * same store name in the same workspace, or creates one at lead stage
 * "collected". The review text goes into the prospect's history once.
 */
export async function importAppStoreReviews(input: {
  userId: string;
  workspaceId: string | null;
  app: { handle: string; name: string | null };
  reviews: CollectedReview[];
}): Promise<ReviewImportResult> {
  const { userId, workspaceId, app } = input;
  const res: ReviewImportResult = { received: input.reviews.length, inserted: 0, existing: 0, prospectsCreated: 0, prospectsMatched: 0 };
  if (!input.reviews.length) return res;

  return db.transaction(async (tx) => {
    const ids = input.reviews.map((r) => r.reviewId);
    const known = await tx
      .select({ reviewId: appStoreReviews.reviewId })
      .from(appStoreReviews)
      .where(and(eq(appStoreReviews.userId, userId), inArray(appStoreReviews.reviewId, ids)));
    const seen = new Set(known.map((k) => k.reviewId));

    for (const r of input.reviews) {
      if (seen.has(r.reviewId)) {
        res.existing++;
        continue;
      }
      seen.add(r.reviewId);

      const wsCond = workspaceId ? eq(outreachTracker.workspaceId, workspaceId) : isNull(outreachTracker.workspaceId);
      const [match] = await tx
        .select({ id: outreachTracker.id, leadData: outreachTracker.leadData, country: outreachTracker.country })
        .from(outreachTracker)
        .where(and(eq(outreachTracker.userId, userId), wsCond, sql`lower(${outreachTracker.companyName}) = lower(${r.storeName})`))
        .limit(1);

      const mark = { app: app.handle, rating: r.rating, on: r.reviewedOn };
      let outreachId: string;
      if (match) {
        outreachId = match.id;
        res.prospectsMatched++;
        const data = (match.leadData ?? {}) as { reviews?: unknown[] } & Record<string, unknown>;
        const reviews = Array.isArray(data.reviews) ? data.reviews : [];
        await tx
          .update(outreachTracker)
          .set({ leadData: { ...data, reviews: [...reviews, mark] }, country: match.country ?? r.country, updatedAt: new Date() })
          .where(eq(outreachTracker.id, match.id));
      } else {
        const [row] = await tx
          .insert(outreachTracker)
          .values({
            userId,
            workspaceId,
            companyName: r.storeName,
            country: r.country,
            channel: "email",
            status: "draft",
            priority: "medium",
            source: `review:${app.handle}`.slice(0, 100),
            tags: "app-review",
            leadStage: "collected",
            leadData: { reviews: [mark] },
          })
          .returning({ id: outreachTracker.id });
        if (!row) throw new Error("importAppStoreReviews: prospect insert returned no row");
        outreachId = row.id;
        res.prospectsCreated++;
      }

      await tx.insert(appStoreReviews).values({
        userId,
        workspaceId,
        reviewId: r.reviewId,
        appHandle: app.handle,
        appName: app.name,
        storeName: r.storeName,
        country: r.country,
        usage: r.usage,
        rating: r.rating,
        reviewedOn: r.reviewedOn,
        body: r.body,
        developerReply: r.developerReply,
        outreachId,
      });

      const stars = r.rating != null ? `${r.rating}★ ` : "";
      const meta = [r.country, r.usage].filter(Boolean).join(" · ");
      await tx
        .insert(outreachEvents)
        .values({
          userId,
          outreachId,
          kind: "note",
          subject: `${stars}review of ${app.name ?? app.handle}`.slice(0, 300),
          body: [r.body?.slice(0, 4000), meta].filter(Boolean).join("\n\n") || null,
          occurredAt: r.reviewedOn ? new Date(`${r.reviewedOn}T12:00:00Z`) : new Date(),
          source: "extension",
          externalId: `review:${r.reviewId}`,
        })
        .onConflictDoNothing();
      res.inserted++;
    }
    return res;
  });
}

/** Apps collected so far, with how many reviews each, newest first. */
export async function listCollectedApps(
  userId: string,
): Promise<{ appHandle: string; appName: string | null; reviews: number; stores: number; lastCollectedAt: Date }[]> {
  return db
    .select({
      appHandle: appStoreReviews.appHandle,
      appName: sql<string | null>`max(${appStoreReviews.appName})`,
      reviews: sql<number>`count(*)::int`,
      stores: sql<number>`count(distinct ${appStoreReviews.outreachId})::int`,
      lastCollectedAt: sql<Date>`max(${appStoreReviews.collectedAt})`,
    })
    .from(appStoreReviews)
    .where(eq(appStoreReviews.userId, userId))
    .groupBy(appStoreReviews.appHandle)
    .orderBy(desc(sql`max(${appStoreReviews.collectedAt})`));
}

/** The reviews behind one prospect (for the prospect sheet). */
export async function listReviewsOfProspect(userId: string, outreachId: string) {
  return db
    .select()
    .from(appStoreReviews)
    .where(and(eq(appStoreReviews.userId, userId), eq(appStoreReviews.outreachId, outreachId)))
    .orderBy(desc(appStoreReviews.reviewedOn));
}
